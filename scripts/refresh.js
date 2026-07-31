/**
 * CLI collection run: `npm run refresh`.
 * Builds the dataset once, writes data/cache.json, and prints what each source
 * returned — the fastest way to see which outlets are reachable from a machine.
 */

import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { buildDataset } from '../src/aggregate.js';

const dataset = await buildDataset();

await mkdir(path.join(process.cwd(), 'data'), { recursive: true });
await writeFile(path.join(process.cwd(), 'data', 'cache.json'), JSON.stringify(dataset));

console.log(`وقت التجميع: ${dataset.generatedAt}`);
console.log(
  `الإجمالي ${dataset.counts.total} | لبنان ${dataset.counts.lebanon} | العالم ${dataset.counts.international} | ` +
    `ضمن «الأكثر قراءة» ${dataset.counts.measuredMostRead}`
);

for (const source of dataset.sources) {
  console.log(
    `${source.ok ? '✓' : '✗'} ${source.nameAr.padEnd(18)} ${String(source.itemCount).padStart(3)} مقال  ` +
      `[${source.method}] ${source.feedUrls.join(', ') || ''}${source.error ? ` — ${source.error}` : ''}`
  );
}

if (!dataset.counts.total) {
  console.error('\nلم يُرجع أي مصدر مقالات. تحقّق من اتصال الشبكة أو من حجب المواقع.');
  process.exitCode = 1;
}
