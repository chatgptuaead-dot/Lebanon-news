/**
 * Placeholder dataset for `npm run demo` — used to view the interface without
 * network access to the sources.
 *
 * The entries are deliberately non-factual: each one is an explicitly labelled
 * "عيّنة تجريبية" (sample) describing itself as filler, never invented news.
 * Nothing here should ever read as a real report from a real outlet. Several
 * sources share the same placeholder so the clustering and "covered by N
 * outlets" behaviour is visible in the demo.
 */

import { createHash } from 'node:crypto';
import { SOURCES } from './sources.js';
import { rankArticles } from './rank.js';

const BODY = 'هذا نص بديل لعرض واجهة الموقع فقط، ولا يمثّل خبراً حقيقياً ولا محتوى منشوراً في المصدر.';

/** Distinct wording per entry so clustering behaves like it does on real data. */
const PLACEHOLDERS = [
  { scope: 'lebanon', text: 'نموذج أوّل لعرض بطاقة خبر محلي داخل الواجهة' },
  { scope: 'lebanon', text: 'نموذج ثانٍ يوضح شكل العنوان الطويل نسبياً في الشبكة' },
  { scope: 'lebanon', text: 'نموذج ثالث مخصّص لتجربة شارة الأكثر قراءة' },
  { scope: 'lebanon', text: 'نموذج رابع لاختبار ترتيب البطاقات حسب الحداثة' },
  { scope: 'lebanon', text: 'نموذج خامس يعرض ملخّصاً بديلاً تحت العنوان' },
  { scope: 'lebanon', text: 'نموذج سادس لقياس ارتفاع البطاقة بدون صورة' },
  { scope: 'international', text: 'نموذج سابع لعرض بطاقة ضمن قسم أخبار العالم' },
  { scope: 'international', text: 'نموذج ثامن لتجربة شارة تعدّد المصادر المغطّية' },
  { scope: 'international', text: 'نموذج تاسع لفحص التصفية حسب المصدر المختار' },
  { scope: 'international', text: 'نموذج عاشر لتجربة البحث ضمن العناوين المعروضة' },
];

export function demoDataset() {
  const now = Date.now();
  const articles = [];

  for (const [sourceIndex, source] of SOURCES.entries()) {
    for (let i = 0; i < 6; i++) {
      // Overlapping selection: neighbouring sources reuse placeholders, which
      // produces clusters of two or three outlets.
      const placeholder = PLACEHOLDERS[(sourceIndex * 2 + i) % PLACEHOLDERS.length];
      const link = `${source.home}#sample-${sourceIndex}-${i}`;

      articles.push({
        id: createHash('sha1').update(link).digest('hex').slice(0, 12),
        title: `عيّنة تجريبية: ${placeholder.text}`,
        link,
        summary: `${placeholder.text}. ${BODY}`,
        image: '',
        publishedAt: new Date(now - (sourceIndex * 40 + i * 55) * 60000).toISOString(),
        categories: [placeholder.scope === 'lebanon' ? 'لبنان' : 'دولي'],
        sourceId: source.id,
        sourceName: source.name,
        sourceNameAr: source.nameAr,
        sourceWeight: source.weight,
        scope: placeholder.scope,
        scopeConfidence: 0.9,
        mostReadRank: i === 0 ? sourceIndex % 5 : undefined,
      });
    }
  }

  const ranked = rankArticles(articles, { now });

  return {
    generatedAt: new Date(now).toISOString(),
    demo: true,
    sources: SOURCES.map((source) => ({
      id: source.id,
      name: source.name,
      nameAr: source.nameAr,
      home: source.home,
      ok: true,
      method: 'demo',
      feedUrls: [],
      itemCount: 6,
      mostReadCount: 1,
      tookMs: 0,
      error: null,
    })),
    articles: ranked,
    counts: {
      total: ranked.length,
      lebanon: ranked.filter((a) => a.scope === 'lebanon').length,
      international: ranked.filter((a) => a.scope === 'international').length,
      measuredMostRead: ranked.filter((a) => a.mostRead.measured).length,
    },
  };
}
