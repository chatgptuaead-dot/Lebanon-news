/** Slices the ranked dataset for the API: scope, sort, source filter, search. */

import { collapseDuplicates } from './rank.js';
import { normalizeArabic } from './text.js';

const SORTS = {
  relevant: 'relevanceScore',
  read: 'readershipScore',
  latest: null,
};

export function queryArticles(dataset, params = {}) {
  const {
    scope = 'lebanon',
    sort = 'relevant',
    source = '',
    q = '',
    limit = 40,
    offset = 0,
  } = params;

  if (!dataset?.articles) return { items: [], total: 0, sort, scope };

  const scoreKey = SORTS[sort] ?? SORTS.relevant;

  let items = dataset.articles;

  if (scope === 'lebanon' || scope === 'international') {
    items = items.filter((a) => a.scope === scope);
  }

  if (source) {
    const wanted = new Set(String(source).split(',').map((s) => s.trim()).filter(Boolean));
    if (wanted.size) items = items.filter((a) => wanted.has(a.sourceId));
  }

  // Collapse after filtering so removing a source promotes another outlet's
  // copy of the same story instead of dropping the story entirely.
  items = collapseDuplicates(items, scoreKey || 'relevanceScore');

  if (q) {
    const needle = normalizeArabic(String(q).trim());
    if (needle) {
      items = items.filter((a) =>
        normalizeArabic(`${a.title} ${a.summary} ${a.sourceNameAr} ${a.sourceName}`).includes(needle)
      );
    }
  }

  if (sort === 'read') {
    // Measured most-read entries lead, in the order the outlets themselves
    // published, before anything ranked by the corroboration proxy.
    items = [...items].sort((a, b) => {
      if (a.mostRead.measured !== b.mostRead.measured) return a.mostRead.measured ? -1 : 1;
      if (a.mostRead.measured && b.mostRead.measured && a.mostRead.rank !== b.mostRead.rank) {
        return a.mostRead.rank - b.mostRead.rank;
      }
      return b.readershipScore - a.readershipScore;
    });
  } else if (sort === 'latest') {
    items = [...items].sort(
      (a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0)
    );
  } else {
    items = [...items].sort((a, b) => b.relevanceScore - a.relevanceScore);
  }

  const total = items.length;
  const start = Math.max(0, Number(offset) || 0);
  const size = Math.min(Math.max(1, Number(limit) || 40), 100);

  return {
    items: items.slice(start, start + size),
    total,
    scope,
    sort,
    hasMore: start + size < total,
  };
}
