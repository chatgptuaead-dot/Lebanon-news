/**
 * Holds the current dataset in memory, refreshes it on an interval, and mirrors
 * it to data/cache.json so a restart serves the last good result immediately
 * instead of an empty page.
 *
 * Refresh is stale-while-revalidate: readers always get the previous dataset
 * while a new one is being built, and a failed refresh leaves the old data in
 * place rather than blanking the site.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { buildDataset } from './aggregate.js';
import { demoDataset } from './demo.js';

const CACHE_PATH = path.join(process.cwd(), 'data', 'cache.json');
const REFRESH_MS = Number(process.env.REFRESH_MS || 10 * 60 * 1000);
const DEMO = process.env.DEMO === '1';

let dataset = null;
let inFlight = null;
let lastError = null;
let timer = null;

export function getDataset() {
  return dataset;
}

export function getStatus() {
  return {
    demo: DEMO,
    generatedAt: dataset?.generatedAt || null,
    refreshing: Boolean(inFlight),
    refreshIntervalMs: REFRESH_MS,
    lastError: lastError ? String(lastError.message || lastError) : null,
    sources: dataset?.sources || [],
    counts: dataset?.counts || null,
  };
}

async function persist(data) {
  try {
    await mkdir(path.dirname(CACHE_PATH), { recursive: true });
    await writeFile(CACHE_PATH, JSON.stringify(data));
  } catch {
    // Cache mirroring is best-effort.
  }
}

async function loadPersisted() {
  try {
    const raw = await readFile(CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.articles?.length) return parsed;
  } catch {
    /* no usable cache */
  }
  return null;
}

export function refresh({ force = false } = {}) {
  if (DEMO) {
    dataset = demoDataset();
    return Promise.resolve(dataset);
  }

  if (inFlight && !force) return inFlight;

  inFlight = buildDataset()
    .then(async (next) => {
      if (next.articles.length) {
        dataset = next;
        lastError = null;
        await persist(next);
      } else {
        // Every source failed. Keep whatever we had; surface why.
        lastError = new Error('لم تُرجع أي مصدر مقالات في هذه الدورة');
        if (!dataset) dataset = next;
      }
      return dataset;
    })
    .catch((error) => {
      lastError = error;
      return dataset;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

export async function start() {
  if (DEMO) {
    dataset = demoDataset();
    return dataset;
  }

  dataset = await loadPersisted();

  const first = refresh();
  // With no cached data there is nothing to serve, so wait for the first build.
  if (!dataset) await first;

  timer = setInterval(() => refresh(), REFRESH_MS);
  timer.unref?.();

  return dataset;
}

export function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}
