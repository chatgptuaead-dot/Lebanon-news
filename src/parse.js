/**
 * Dependency-free parsing helpers: RSS/Atom feeds and enough HTML handling to
 * scrape article links when a source exposes no feed at all.
 *
 * The regex approach is deliberate. Feeds are machine-generated and shallow, a
 * real DOM parser would be the only dependency in the project, and every parse
 * failure here degrades to "this source contributed nothing" rather than
 * breaking the app.
 */

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
};

export function decodeEntities(input = '') {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match);
}

function safeCodePoint(code) {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function stripHtml(html = '') {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapCdata(value = '') {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

/** Returns the inner text of the first <tag> (any namespace prefix), decoded. */
function tagText(xml, ...names) {
  for (const name of names) {
    const re = new RegExp(`<(?:[a-z0-9]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-z0-9]+:)?${name}>`, 'i');
    const match = xml.match(re);
    if (match) {
      const text = decodeEntities(unwrapCdata(match[1])).trim();
      if (text) return text;
    }
  }
  return '';
}

function allTagTexts(xml, name) {
  const re = new RegExp(`<(?:[a-z0-9]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-z0-9]+:)?${name}>`, 'gi');
  return [...xml.matchAll(re)].map((m) => decodeEntities(unwrapCdata(m[1])).trim()).filter(Boolean);
}

function attr(tagMarkup, name) {
  const match = tagMarkup.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? decodeEntities(match[1]) : '';
}

/** Atom stores the URL in <link href> rather than as element text. */
function extractLink(entryXml) {
  const text = tagText(entryXml, 'link');
  if (text && /^https?:/i.test(text)) return text;

  const linkTags = [...entryXml.matchAll(/<(?:[a-z0-9]+:)?link\b[^>]*>/gi)].map((m) => m[0]);
  const alternate = linkTags.find((tag) => {
    const rel = attr(tag, 'rel');
    return !rel || rel.toLowerCase() === 'alternate';
  });
  const href = alternate ? attr(alternate, 'href') : '';
  if (href) return href;

  return tagText(entryXml, 'guid', 'id');
}

function extractImage(entryXml) {
  const mediaTag = entryXml.match(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/i);
  if (mediaTag) {
    const url = attr(mediaTag[0], 'url');
    const type = attr(mediaTag[0], 'type');
    if (url && (!type || type.startsWith('image/') || /\.(jpe?g|png|webp|gif)/i.test(url))) return url;
  }

  const body = tagText(entryXml, 'encoded', 'description', 'summary', 'content');
  const imgTag = body.match(/<img\b[^>]*>/i);
  if (imgTag) {
    const src = attr(imgTag[0], 'src') || attr(imgTag[0], 'data-src');
    if (src) return src;
  }
  return '';
}

export function parseFeed(xml) {
  if (!xml || !/<(rss|feed|rdf:RDF)\b/i.test(xml.slice(0, 2000))) return null;

  const feedTitle = (() => {
    const head = xml.split(/<(?:item|entry)\b/i)[0];
    return tagText(head, 'title');
  })();

  const blocks = [
    ...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi),
  ].map((m) => m[2]);

  if (!blocks.length) return null;

  const items = blocks
    .map((block) => {
      const title = stripHtml(tagText(block, 'title'));
      const link = extractLink(block).trim();
      if (!title || !/^https?:\/\//i.test(link)) return null;

      const rawSummary = tagText(block, 'description', 'summary', 'encoded', 'content');
      const published =
        tagText(block, 'pubDate', 'published', 'updated', 'date') || '';

      return {
        title,
        link,
        summary: stripHtml(rawSummary).slice(0, 400),
        publishedAt: parseDate(published),
        categories: allTagTexts(block, 'category').map(stripHtml).filter(Boolean).slice(0, 6),
        image: extractImage(block),
      };
    })
    .filter(Boolean);

  return items.length ? { title: stripHtml(feedTitle), items } : null;
}

export function parseDate(value) {
  if (!value) return null;
  const direct = Date.parse(value);
  if (!Number.isNaN(direct)) return new Date(direct).toISOString();

  // Some feeds emit "2026-07-31 09:14:00" without a timezone.
  const loose = value.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (loose) {
    const [, y, mo, d, h, mi, s = '00'] = loose;
    const parsed = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

/** Feed URLs advertised by a page via <link rel="alternate" type="...xml">. */
export function findFeedLinks(html, baseUrl) {
  const links = [];
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = attr(tag, 'rel').toLowerCase();
    const type = attr(tag, 'type').toLowerCase();
    if (!rel.includes('alternate')) continue;
    if (!/(rss|atom|xml)/.test(type)) continue;
    const href = attr(tag, 'href');
    if (href) links.push(absoluteUrl(href, baseUrl));
  }
  return [...new Set(links.filter(Boolean))];
}

export function absoluteUrl(href, baseUrl) {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return '';
  }
}

/**
 * Last-resort extraction: pull plausible article links out of a listing page.
 * Keeps anchors whose text reads like a headline and whose URL looks like an
 * article permalink rather than navigation.
 */
export function scrapeArticleLinks(html, baseUrl, { limit = 40 } = {}) {
  const seen = new Set();
  const out = [];

  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const [, rawAttrs, inner] = match;
    const href = attr(`<a ${rawAttrs}>`, 'href');
    if (!href) continue;

    const url = absoluteUrl(href, baseUrl);
    if (!url || !/^https?:/i.test(url)) continue;

    let host, path;
    try {
      const parsed = new URL(url);
      host = parsed.host.replace(/^www\./, '');
      path = parsed.pathname;
    } catch {
      continue;
    }

    if (host !== new URL(baseUrl).host.replace(/^www\./, '')) continue;
    if (!looksLikeArticlePath(path)) continue;

    const title = stripHtml(inner);
    if (title.length < 18 || title.length > 220) continue;

    const key = url.split('#')[0];
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({ title, link: key, summary: '', publishedAt: null, categories: [], image: '' });
    if (out.length >= limit) break;
  }

  return out;
}

function looksLikeArticlePath(path) {
  if (path === '/' || path.length < 12) return false;
  if (/\.(jpg|jpeg|png|gif|webp|pdf|mp4|css|js)$/i.test(path)) return false;
  if (/\/(tag|tags|author|about|contact|privacy|terms|login|register|search)\b/i.test(path)) return false;
  // Article permalinks almost always carry an id or a multi-word slug.
  return /\d{3,}/.test(path) || path.split('/').filter(Boolean).some((seg) => seg.split('-').length >= 3);
}

/**
 * Finds a "most read" widget on a page and returns the links inside it.
 * Matches the Arabic headings these outlets use plus the English equivalents,
 * then takes the anchors from the markup immediately after the heading.
 */
const MOST_READ_HEADINGS = [
  'الأكثر قراءة',
  'الاكثر قراءة',
  'الأكثر قراءةً',
  'الأكثر مشاهدة',
  'الاكثر مشاهدة',
  'الأكثر رواجاً',
  'الأكثر تداولاً',
  'الأكثر شعبية',
  'most read',
  'most popular',
  'most viewed',
  'trending',
];

export function scrapeMostRead(html, baseUrl, { limit = 12 } = {}) {
  const lower = html.toLowerCase();

  for (const heading of MOST_READ_HEADINGS) {
    const index = lower.indexOf(heading.toLowerCase());
    if (index === -1) continue;

    // A widget's links live close to its heading; 12k chars covers the markup
    // of a typical sidebar list without spilling into the rest of the page.
    const window = html.slice(index, index + 12000);
    const links = scrapeArticleLinks(window, baseUrl, { limit })
      .map((item) => item.link);

    if (links.length >= 3) return links.slice(0, limit);
  }

  return [];
}
