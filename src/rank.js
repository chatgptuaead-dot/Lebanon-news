/**
 * Clustering and ranking.
 *
 * Two orderings are produced:
 *
 *   relevance — how much the story matters right now. Driven mostly by
 *     corroboration: when several independent outlets run the same story within
 *     hours of each other, that is the strongest available signal that it is the
 *     day's news. Freshness and source weight refine it.
 *
 *   readership — how widely read a story is. These outlets do not publish view
 *     counts, so the only real data is each site's own "الأكثر قراءة" widget,
 *     scraped when present (see parse.js). Articles found there carry a true
 *     readership signal with the position they held; everything else is ordered
 *     by a corroboration-based proxy. The API marks which is which via
 *     `mostRead.measured`, and the UI states it plainly rather than passing the
 *     proxy off as measured traffic.
 */

import { createHash } from 'node:crypto';
import { tokenSet, jaccard } from './text.js';

const HALF_LIFE_HOURS = 10;
const SIMILARITY_THRESHOLD = 0.42;

function hoursSince(iso, now) {
  if (!iso) return 12; // Undated items are treated as mid-day-old, not brand new.
  const age = (now - Date.parse(iso)) / 3600000;
  return Number.isFinite(age) ? Math.max(0, age) : 12;
}

/** 1.0 at publication, halving every HALF_LIFE_HOURS. */
function freshness(iso, now) {
  return Math.pow(0.5, hoursSince(iso, now) / HALF_LIFE_HOURS);
}

/**
 * Groups articles reporting the same event. Greedy single-pass clustering
 * against cluster representatives — O(n·clusters), which is nothing at the few
 * hundred articles these six feeds produce, and avoids the tuning burden of a
 * real clustering algorithm.
 */
/**
 * The signature of a story. Headlines carry the identity: summaries are often
 * boilerplate ("تابعوا آخر الأخبار على…") or a repeat of the lede, and letting
 * them into the signature merges unrelated stories that share stock phrasing.
 * The summary is consulted only when a headline is too short to signify on its
 * own, and then only its first sentence.
 */
function signatureOf(article) {
  const titleTokens = tokenSet(article.title);
  if (titleTokens.size >= 4 || !article.summary) return titleTokens;

  const firstSentence = article.summary.split(/[.!?؟\n]/)[0].slice(0, 160);
  for (const token of tokenSet(firstSentence)) titleTokens.add(token);
  return titleTokens;
}

export function clusterArticles(articles) {
  const clusters = [];

  for (const article of articles) {
    const tokens = signatureOf(article);
    let best = null;
    let bestScore = 0;

    for (const cluster of clusters) {
      const score = jaccard(tokens, cluster.tokens);
      if (score > bestScore) {
        bestScore = score;
        best = cluster;
      }
    }

    if (best && bestScore >= SIMILARITY_THRESHOLD) {
      // Compared against the cluster's seed rather than the union of its
      // members, so a cluster cannot drift onto a different story as it grows.
      best.members.push(article);
    } else {
      clusters.push({ tokens, members: [article] });
    }
  }

  return clusters;
}

/**
 * Scores every article and attaches cluster metadata.
 * Mutates nothing — returns new article objects.
 */
export function rankArticles(articles, { now = Date.now() } = {}) {
  const clusters = clusterArticles(articles);
  const ranked = [];

  for (const cluster of clusters) {
    const outlets = new Set(cluster.members.map((a) => a.sourceId));
    // Derived from the full membership, so every member of a cluster carries
    // the same id no matter how many related items are shown.
    const clusterId = createHash('sha1')
      .update(cluster.members.map((a) => a.id).sort().join('|'))
      .digest('hex')
      .slice(0, 12);
    // Corroboration counts distinct outlets, not articles: one site posting
    // five follow-ups is not the same as five sites leading with a story.
    const corroboration = Math.log2(outlets.size + 1); // 1 outlet → 1.0, 4 → 2.32

    // Every member links to the others so the UI can show "also covered by".
    const related = cluster.members.map((a) => ({
      id: a.id,
      sourceId: a.sourceId,
      title: a.title,
      link: a.link,
    }));

    for (const article of cluster.members) {
      const fresh = freshness(article.publishedAt, now);
      const sourceWeight = article.sourceWeight ?? 1;

      // Position in a site's most-read list, normalised to 0..1.
      const mostReadRank = article.mostReadRank;
      const mostReadBoost =
        typeof mostReadRank === 'number' ? 1 - Math.min(mostReadRank, 10) / 12 : 0;

      const richness = (article.image ? 0.05 : 0) + (article.summary ? 0.05 : 0);

      const relevance =
        2.2 * corroboration +
        1.6 * fresh +
        0.6 * sourceWeight +
        0.8 * mostReadBoost +
        richness;

      // Readership leans on the measured signal when there is one, and on
      // corroboration + reach as a proxy when there is not.
      const readership =
        (typeof mostReadRank === 'number' ? 3.0 + 2.0 * mostReadBoost : 0) +
        1.3 * corroboration +
        0.7 * fresh +
        0.5 * sourceWeight;

      ranked.push({
        ...article,
        clusterId,
        relevanceScore: Number(relevance.toFixed(4)),
        readershipScore: Number(readership.toFixed(4)),
        freshness: Number(fresh.toFixed(4)),
        coverage: {
          outlets: outlets.size,
          articles: cluster.members.length,
          related: related.filter((r) => r.id !== article.id).slice(0, 5),
        },
        mostRead: {
          measured: typeof mostReadRank === 'number',
          rank: typeof mostReadRank === 'number' ? mostReadRank + 1 : null,
        },
      });
    }
  }

  return ranked;
}

/**
 * Keeps the strongest article per cluster so a single story does not occupy the
 * whole page, while leaving the rest reachable through `coverage.related`.
 */
export function collapseDuplicates(ranked, scoreKey) {
  const bestByCluster = new Map();

  for (const article of ranked) {
    const key = article.clusterId || article.id;
    const current = bestByCluster.get(key);
    if (!current || article[scoreKey] > current[scoreKey]) bestByCluster.set(key, article);
  }

  return [...bestByCluster.values()];
}
