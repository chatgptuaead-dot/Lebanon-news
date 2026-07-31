/**
 * The six Lebanese outlets this aggregator follows.
 *
 * None of these sites publish a documented feed URL, and several sit behind
 * bot protection that hides them from crawlers, so every source lists a set of
 * *candidate* feed paths. At runtime `discover.js` probes the candidates, then
 * falls back to <link rel="alternate"> autodiscovery on the homepage, then to
 * scraping the homepage HTML. Whatever works first is cached in
 * data/feeds.json so later runs skip the probing.
 *
 * `sections` maps a feed to a scope hint (lebanon | international). The hint is
 * only a prior — classify.js still inspects each article, because most of these
 * outlets mix local and world stories in their main feed.
 */

export const SOURCES = [
  {
    id: 'annahar',
    name: 'An-Nahar',
    nameAr: 'النهار',
    home: 'https://www.annahar.com/',
    // Long-running daily; broad coverage, strong on politics and economy.
    weight: 1.0,
    candidates: [
      { url: 'https://www.annahar.com/rss', scope: null },
      { url: 'https://www.annahar.com/feed', scope: null },
      { url: 'https://www.annahar.com/rss.xml', scope: null },
      { url: 'https://www.annahar.com/arabic/rss', scope: null },
      { url: 'https://www.annahar.com/rss/lebanon.xml', scope: 'lebanon' },
      { url: 'https://www.annahar.com/rss/arab-world.xml', scope: 'international' },
      { url: 'https://www.annahar.com/rss/world.xml', scope: 'international' },
    ],
    sectionPages: [
      { url: 'https://www.annahar.com/arabic/section/75-لبنان', scope: 'lebanon' },
      { url: 'https://www.annahar.com/arabic/section/76-عربي-ودولي', scope: 'international' },
    ],
  },
  {
    id: 'aljoumhouria',
    name: 'Al-Joumhouria',
    nameAr: 'الجمهورية',
    home: 'https://www.aljoumhouria.com/',
    weight: 0.95,
    candidates: [
      { url: 'https://www.aljoumhouria.com/rss', scope: null },
      { url: 'https://www.aljoumhouria.com/feed', scope: null },
      { url: 'https://www.aljoumhouria.com/rss.xml', scope: null },
      { url: 'https://www.aljoumhouria.com/ar/rss', scope: null },
    ],
    sectionPages: [
      { url: 'https://www.aljoumhouria.com/ar/news/lebanon', scope: 'lebanon' },
      { url: 'https://www.aljoumhouria.com/ar/news/world', scope: 'international' },
    ],
  },
  {
    id: 'nidaalwatan',
    name: 'Nidaa Al-Watan',
    nameAr: 'نداء الوطن',
    home: 'https://www.nidaalwatan.com/',
    weight: 0.95,
    candidates: [
      { url: 'https://www.nidaalwatan.com/rss', scope: null },
      { url: 'https://www.nidaalwatan.com/feed', scope: null },
      { url: 'https://www.nidaalwatan.com/rss.xml', scope: null },
      { url: 'https://www.nidaalwatan.com/rss/all', scope: null },
    ],
    sectionPages: [
      { url: 'https://www.nidaalwatan.com/category/9-لبنان', scope: 'lebanon' },
      { url: 'https://www.nidaalwatan.com/category/12-عربي-ودولي', scope: 'international' },
    ],
  },
  {
    id: 'lebanese-forces',
    name: 'Lebanese Forces',
    nameAr: 'القوات اللبنانية',
    home: 'https://www.lebanese-forces.com/',
    weight: 0.85,
    candidates: [
      { url: 'https://www.lebanese-forces.com/feed', scope: null },
      { url: 'https://www.lebanese-forces.com/feed/', scope: null },
      { url: 'https://www.lebanese-forces.com/rss', scope: null },
      { url: 'https://www.lebanese-forces.com/?feed=rss2', scope: null },
    ],
    sectionPages: [{ url: 'https://www.lebanese-forces.com/', scope: null }],
  },
  {
    id: 'tayyar',
    name: 'Tayyar',
    nameAr: 'التيار',
    home: 'https://www.tayyar.org/',
    weight: 0.85,
    candidates: [
      { url: 'https://www.tayyar.org/rss', scope: null },
      { url: 'https://www.tayyar.org/feed', scope: null },
      { url: 'https://www.tayyar.org/rss.xml', scope: null },
      { url: 'https://www.tayyar.org/News/rss', scope: null },
    ],
    sectionPages: [
      { url: 'https://www.tayyar.org/News/Lebanon', scope: 'lebanon' },
      { url: 'https://www.tayyar.org/News/World', scope: 'international' },
    ],
  },
  {
    id: 'lebanonfiles',
    name: 'Lebanon Files',
    nameAr: 'ليبانون فايلز',
    home: 'https://www.lebanonfiles.com/',
    weight: 0.9,
    candidates: [
      { url: 'https://www.lebanonfiles.com/feed', scope: null },
      { url: 'https://www.lebanonfiles.com/feed/', scope: null },
      { url: 'https://www.lebanonfiles.com/rss', scope: null },
      { url: 'https://www.lebanonfiles.com/?feed=rss2', scope: null },
    ],
    sectionPages: [
      { url: 'https://www.lebanonfiles.com/news/lebanese-news/', scope: 'lebanon' },
      { url: 'https://www.lebanonfiles.com/news/international-news/', scope: 'international' },
    ],
  },
];

export const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));

export function publicSources() {
  return SOURCES.map(({ id, name, nameAr, home }) => ({ id, name, nameAr, home }));
}
