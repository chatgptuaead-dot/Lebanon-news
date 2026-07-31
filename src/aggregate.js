/**
 * The collection pipeline: pull every source, normalise, classify, rank, and
 * hand back one dataset the API can slice.
 *
 * A source that fails is reported in `sources[]` with its error and simply
 * contributes nothing — the site stays useful when two of six outlets are down,
 * which is the normal case for these publishers.
 */

import { createHash } from 'node:crypto';
import { SOURCES } from './sources.js';
import { fetchText, mapLimit } from './http.js';
import { parseFeed, scrapeArticleLinks, scrapeMostRead } from './parse.js';
import { discoverFeeds } from './discover.js';
import { classify } from './classify.js';
import { rankArticles } from './rank.js';

const MAX_ITEMS_PER_SOURCE = Number(process.env.MAX_ITEMS_PER_SOURCE || 60);
const MAX_AGE_HOURS = Number(process.env.MAX_AGE_HOURS || 72);
const CONCURRENCY = Number(process.env.FETCH_CONCURRENCY || 4);

const idOf = (link) => createHash('sha1').update(link).digest('hex').slice(0, 12);

function canonicalLink(link) {
  try {
    const url = new URL(link);
    url.hash = '';
    // Strip campaign parameters so the same story from two entry points dedupes.
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref|source)/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return link;
  }
}

async function collectFromFeeds(source) {
  const feeds = await discoverFeeds(source);
  if (!feeds.length) return { items: [], feedUrls: [] };

  const results = await mapLimit(feeds, 2, async (feed) => {
    const { body } = await fetchText(feed.url, { accept: 'application/rss+xml, application/xml, */*' });
    const parsed = parseFeed(body);
    if (!parsed) return [];
    return parsed.items.map((item) => ({ ...item, feedScope: feed.scope }));
  });

  const items = results.flatMap((r) => (r.ok ? r.value : []));
  return { items, feedUrls: feeds.map((f) => f.url) };
}

async function collectFromPages(source) {
  const pages = source.sectionPages?.length ? source.sectionPages : [{ url: source.home, scope: null }];

  const results = await mapLimit(pages, 2, async (page) => {
    const { body, url } = await fetchText(page.url);
    return scrapeArticleLinks(body, url, { limit: 25 }).map((item) => ({
      ...item,
      feedScope: page.scope,
    }));
  });

  return results.flatMap((r) => (r.ok ? r.value : []));
}

/** The site's own "most read" list, as canonical links in rank order. */
async function collectMostRead(source) {
  try {
    const { body, url } = await fetchText(source.home);
    return scrapeMostRead(body, url).map(canonicalLink);
  } catch {
    return [];
  }
}

async function collectSource(source) {
  const started = Date.now();
  let items = [];
  let method = 'feed';
  let feedUrls = [];

  try {
    const fromFeeds = await collectFromFeeds(source);
    items = fromFeeds.items;
    feedUrls = fromFeeds.feedUrls;
  } catch {
    items = [];
  }

  if (!items.length) {
    method = 'scrape';
    items = await collectFromPages(source);
  }

  const mostReadLinks = await collectMostRead(source);
  const mostReadIndex = new Map(mostReadLinks.map((link, index) => [link, index]));

  const seen = new Set();
  const articles = [];

  for (const item of items) {
    const link = canonicalLink(item.link);
    if (seen.has(link)) continue;
    seen.add(link);

    articles.push({
      id: idOf(link),
      title: item.title,
      link,
      summary: item.summary || '',
      image: item.image || '',
      publishedAt: item.publishedAt,
      categories: item.categories || [],
      sourceId: source.id,
      sourceName: source.name,
      sourceNameAr: source.nameAr,
      sourceWeight: source.weight,
      feedScope: item.feedScope || null,
      mostReadRank: mostReadIndex.get(link),
    });

    if (articles.length >= MAX_ITEMS_PER_SOURCE) break;
  }

  return {
    articles,
    status: {
      id: source.id,
      name: source.name,
      nameAr: source.nameAr,
      home: source.home,
      ok: articles.length > 0,
      method: articles.length ? method : 'none',
      feedUrls,
      itemCount: articles.length,
      mostReadCount: mostReadLinks.length,
      tookMs: Date.now() - started,
      error: null,
    },
  };
}

function withinMaxAge(article, now) {
  if (!article.publishedAt) return true; // Scraped items often carry no date.
  const age = (now - Date.parse(article.publishedAt)) / 3600000;
  return !Number.isFinite(age) || age <= MAX_AGE_HOURS;
}

/**
 * @returns {Promise<{generatedAt: string, sources: object[], articles: object[]}>}
 */
export async function buildDataset() {
  const now = Date.now();

  const results = await mapLimit(SOURCES, CONCURRENCY, collectSource);

  const sourceStatuses = [];
  let pool = [];

  results.forEach((result, index) => {
    const source = SOURCES[index];
    if (result.ok) {
      pool = pool.concat(result.value.articles);
      sourceStatuses.push(result.value.status);
    } else {
      sourceStatuses.push({
        id: source.id,
        name: source.name,
        nameAr: source.nameAr,
        home: source.home,
        ok: false,
        method: 'none',
        feedUrls: [],
        itemCount: 0,
        mostReadCount: 0,
        tookMs: 0,
        error: String(result.error?.message || result.error),
      });
    }
  });

  // Same story syndicated across outlets keeps one entry per outlet here; the
  // ranker groups them and the API collapses them at render time.
  pool = pool.filter((article) => withinMaxAge(article, now));

  const classified = pool.map((article) => {
    const { scope, confidence } = classify(article, article.feedScope);
    return { ...article, scope, scopeConfidence: Number(confidence.toFixed(2)) };
  });

  const articles = rankArticles(classified, { now });

  return {
    generatedAt: new Date(now).toISOString(),
    sources: sourceStatuses,
    articles,
    counts: {
      total: articles.length,
      lebanon: articles.filter((a) => a.scope === 'lebanon').length,
      international: articles.filter((a) => a.scope === 'international').length,
      measuredMostRead: articles.filter((a) => a.mostRead.measured).length,
    },
  };
}
