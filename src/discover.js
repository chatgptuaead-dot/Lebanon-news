/**
 * Works out how to read each source, in decreasing order of quality:
 *
 *   1. A candidate feed URL from sources.js that returns parseable RSS/Atom.
 *   2. A feed advertised by the homepage via <link rel="alternate">.
 *   3. Nothing — the caller falls back to scraping section pages.
 *
 * Results are memoised to data/feeds.json so a restart does not re-probe every
 * candidate. Entries expire after a week in case a site adds or moves a feed.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fetchText, mapLimit } from './http.js';
import { parseFeed, findFeedLinks } from './parse.js';

// Probing is a guessing game — most candidates do not exist — so it runs with a
// short timeout, no retries, and all candidates in flight at once. A slow or
// unreachable site costs one timeout, not one per candidate.
const PROBE_TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS || 8000);
const PROBE_CONCURRENCY = 5;

const CACHE_PATH = path.join(process.cwd(), 'data', 'feeds.json');
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let memo = null;

async function loadMemo() {
  if (memo) return memo;
  try {
    memo = JSON.parse(await readFile(CACHE_PATH, 'utf8'));
  } catch {
    memo = {};
  }
  return memo;
}

async function saveMemo() {
  try {
    await mkdir(path.dirname(CACHE_PATH), { recursive: true });
    await writeFile(CACHE_PATH, JSON.stringify(memo, null, 2));
  } catch {
    // A read-only data dir just means we re-probe next start.
  }
}

async function tryFeed(url) {
  const { body } = await fetchText(url, {
    timeout: PROBE_TIMEOUT_MS,
    retries: 0,
    accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5',
  });
  const feed = parseFeed(body);
  return feed && feed.items.length ? feed : null;
}

/**
 * @returns {Promise<Array<{url: string, scope: string|null}>>} usable feeds.
 */
export async function discoverFeeds(source, { force = false } = {}) {
  const cache = await loadMemo();
  const cached = cache[source.id];

  if (!force && cached && Date.now() - cached.checkedAt < CACHE_TTL_MS) {
    return cached.feeds;
  }

  // Expected outcome for most candidates is a 404 — only one path per site
  // usually exists, and mapLimit swallows the failures.
  const probes = await mapLimit(source.candidates, PROBE_CONCURRENCY, async (candidate) => {
    const feed = await tryFeed(candidate.url);
    return feed ? { url: candidate.url, scope: candidate.scope } : null;
  });

  const working = probes.filter((p) => p.ok && p.value).map((p) => p.value);

  if (!working.length) {
    try {
      const { body, url } = await fetchText(source.home, { timeout: PROBE_TIMEOUT_MS, retries: 0 });
      const advertised = findFeedLinks(body, url).slice(0, 4);

      const discovered = await mapLimit(advertised, PROBE_CONCURRENCY, async (feedUrl) => {
        const feed = await tryFeed(feedUrl);
        return feed ? { url: feedUrl, scope: null } : null;
      });

      working.push(...discovered.filter((d) => d.ok && d.value).map((d) => d.value));
    } catch {
      // Homepage unreachable; the caller will report the source as unavailable.
    }
  }

  cache[source.id] = { checkedAt: Date.now(), feeds: working };
  await saveMemo();
  return working;
}
