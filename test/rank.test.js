import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../src/classify.js';
import { rankArticles, clusterArticles } from '../src/rank.js';
import { queryArticles } from '../src/query.js';
import { normalizeArabic, jaccard, tokenSet } from '../src/text.js';

const article = (over = {}) => ({
  id: Math.random().toString(16).slice(2, 14),
  title: 'عنوان',
  link: 'https://example.com/news/1',
  summary: '',
  categories: [],
  sourceId: 'annahar',
  sourceWeight: 1,
  publishedAt: new Date().toISOString(),
  image: '',
  ...over,
});

test('normalises alef, yaa and taa marbuta variants', () => {
  assert.equal(normalizeArabic('إسرائيل'), normalizeArabic('اسرائيل'));
  assert.equal(normalizeArabic('مصرى'), normalizeArabic('مصري'));
  assert.equal(normalizeArabic('جلسةٌ'), normalizeArabic('جلسه'));
});

test('classifies by URL section before anything else', () => {
  const local = classify(article({ link: 'https://www.lebanonfiles.com/news/lebanese-news/999' }));
  assert.equal(local.scope, 'lebanon');

  const world = classify(article({ link: 'https://www.lebanonfiles.com/news/international-news/999' }));
  assert.equal(world.scope, 'international');
});

test('classifies by Arabic section names in the URL', () => {
  const world = classify(article({ link: 'https://www.nidaalwatan.com/category/12-عربي-ودولي/555' }));
  assert.equal(world.scope, 'international');
});

test('falls back to categories, then to keywords', () => {
  const byCategory = classify(article({ categories: ['دوليات'] }));
  assert.equal(byCategory.scope, 'international');

  const byKeyword = classify(article({ title: 'انفجار في موسكو وتصريحات من الكرملين حول أوكرانيا' }));
  assert.equal(byKeyword.scope, 'international');

  const lebanese = classify(article({ title: 'مجلس النواب يقرّ الموازنة في بيروت' }));
  assert.equal(lebanese.scope, 'lebanon');
});

test('a story touching Lebanon and a foreign state counts as Lebanon news', () => {
  const mixed = classify(article({ title: 'وفد من باريس يزور بيروت ويلتقي رئيس الحكومة اللبنانية' }));
  assert.equal(mixed.scope, 'lebanon');
});

test('unlabelled stories default to Lebanon with low confidence', () => {
  const unknown = classify(article({ title: 'عنوان بلا أي إشارة جغرافية واضحة' }));
  assert.equal(unknown.scope, 'lebanon');
  assert.ok(unknown.confidence < 0.5);
});

test('keywords match whole words, not fragments of unrelated ones', () => {
  // "أمل" (the movement) must not fire inside "بالكامل", and "عمان" must not
  // fire inside "عمّانية"; both would otherwise mislabel ordinary headlines.
  const noSignal = classify(article({ title: 'تقرير بالكامل عن الوضع العام' }), 'international');
  assert.equal(noSignal.scope, 'international', 'no keyword should have matched');

  // The same terms still match when they are the actual word, with clitics.
  assert.equal(classify(article({ title: 'حركة أمل تعقد اجتماعاً' })).scope, 'lebanon');
  assert.equal(classify(article({ title: 'زيارة ولبنان في صلب المحادثات' })).scope, 'lebanon');
  assert.equal(classify(article({ title: 'تصعيد في أوكرانيا وموسكو' })).scope, 'international');
});

test('the feed scope is used when the text carries no signal', () => {
  const fromFeed = classify(article({ title: 'عنوان محايد بالكامل بلا دلالة' }), 'international');
  assert.equal(fromFeed.scope, 'international');
});

test('groups the same story from different outlets and keeps distinct ones apart', () => {
  const items = [
    article({ sourceId: 'annahar', title: 'مجلس الوزراء يقرّ سلسلة إجراءات مالية في جلسة بعبدا' }),
    article({ sourceId: 'tayyar', title: 'جلسة بعبدا: مجلس الوزراء يقرّ إجراءات مالية جديدة' }),
    article({ sourceId: 'lebanonfiles', title: 'انقطاع الكهرباء يتوسّع في مناطق الشمال والبقاع' }),
  ];

  const clusters = clusterArticles(items);
  assert.equal(clusters.length, 2);
  assert.equal(clusters.find((c) => c.members.length === 2).members.length, 2);
});

test('boilerplate summaries do not merge unrelated stories', () => {
  const boilerplate = 'تابعوا آخر الأخبار عبر تطبيق الموقع على الهاتف المحمول واشتركوا في النشرة';
  const items = [
    article({ title: 'ارتفاع سعر صرف الليرة', summary: boilerplate }),
    article({ title: 'حريق في مستودع', summary: boilerplate }),
  ];
  assert.equal(clusterArticles(items).length, 2);
});

test('corroboration by several outlets outranks a single fresh item', () => {
  const now = Date.now();
  const shared = 'اتفاق جديد حول ترسيم الحدود البحرية الجنوبية';
  const items = [
    article({ sourceId: 'annahar', title: shared, publishedAt: new Date(now - 3 * 3600e3).toISOString() }),
    article({ sourceId: 'tayyar', title: shared, publishedAt: new Date(now - 3 * 3600e3).toISOString() }),
    article({ sourceId: 'lebanonfiles', title: shared, publishedAt: new Date(now - 3 * 3600e3).toISOString() }),
    article({ sourceId: 'nidaalwatan', title: 'خبر منفرد جداً عن معرض كتاب', publishedAt: new Date(now).toISOString() }),
  ];

  const ranked = rankArticles(items, { now });
  const top = [...ranked].sort((a, b) => b.relevanceScore - a.relevanceScore)[0];
  assert.equal(top.title, shared);
  assert.equal(top.coverage.outlets, 3);
});

test('a measured most-read placement wins the readership ordering', () => {
  const now = Date.now();
  const items = [
    article({ id: 'aaa', title: 'خبر ضمن قائمة الأكثر قراءة لدى المصدر', mostReadRank: 0 }),
    article({ id: 'bbb', sourceId: 'tayyar', title: 'خبر آخر مختلف تماماً بلا قائمة' }),
    article({ id: 'ccc', sourceId: 'annahar', title: 'خبر ثالث مغاير في الصياغة والمضمون' }),
  ];

  const dataset = { articles: rankArticles(items, { now }).map((a) => ({ ...a, scope: 'lebanon' })) };
  const { items: sorted } = queryArticles(dataset, { scope: 'lebanon', sort: 'read' });

  assert.equal(sorted[0].id, 'aaa');
  assert.equal(sorted[0].mostRead.measured, true);
  assert.equal(sorted[0].mostRead.rank, 1);
  assert.equal(sorted[1].mostRead.measured, false);
});

test('query filters by scope, source and search text, and collapses duplicates', () => {
  const now = Date.now();
  const shared = 'خبر مشترك بين مصدرين اثنين حول الملف نفسه';
  const raw = [
    article({ id: 'l1', sourceId: 'annahar', title: shared }),
    article({ id: 'l2', sourceId: 'tayyar', title: shared }),
    article({ id: 'w1', sourceId: 'annahar', title: 'خبر دولي منفصل عن قمة أوروبية' }),
  ];

  const ranked = rankArticles(raw, { now });
  const dataset = {
    articles: ranked.map((a) => ({ ...a, scope: a.id === 'w1' ? 'international' : 'lebanon' })),
  };

  const lebanon = queryArticles(dataset, { scope: 'lebanon' });
  assert.equal(lebanon.total, 1, 'the two copies collapse into one card');
  assert.equal(lebanon.items[0].coverage.outlets, 2);

  const world = queryArticles(dataset, { scope: 'international' });
  assert.equal(world.total, 1);

  const filtered = queryArticles(dataset, { scope: 'lebanon', source: 'tayyar' });
  assert.equal(filtered.items[0].sourceId, 'tayyar', 'filtering promotes the remaining outlet copy');

  const searched = queryArticles(dataset, { scope: 'lebanon', q: 'الملف' });
  assert.equal(searched.total, 1);
  assert.equal(queryArticles(dataset, { scope: 'lebanon', q: 'لا-يوجد-مطابق' }).total, 0);
});

test('search is insensitive to hamza spelling', () => {
  const now = Date.now();
  const ranked = rankArticles([article({ id: 'x1', title: 'تصريح حول إسرائيل والحدود' })], { now });
  const dataset = { articles: ranked.map((a) => ({ ...a, scope: 'lebanon' })) };
  assert.equal(queryArticles(dataset, { scope: 'lebanon', q: 'اسرائيل' }).total, 1);
});

test('token similarity ignores stopwords', () => {
  const a = tokenSet('الاجتماع في بيروت حول الكهرباء');
  const b = tokenSet('اجتماع بيروت عن الكهرباء');
  assert.ok(jaccard(a, b) > 0.4);
});
