/**
 * Thin fetch wrapper: browser-ish headers, timeout, small retry budget.
 * Lebanese news sites are behind CDNs that reject requests without a normal
 * User-Agent and Accept-Language, so those headers are not optional.
 */

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const DEFAULT_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 15000);

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchText(url, { timeout = DEFAULT_TIMEOUT_MS, retries = 1, accept } = {}) {
  let lastError;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': UA,
          Accept: accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ar,en;q=0.8',
          'Cache-Control': 'no-cache',
        },
      });

      if (!res.ok) throw new HttpError(res.status, url);

      const body = await res.text();
      return { body, url: res.url, contentType: res.headers.get('content-type') || '' };
    } catch (err) {
      lastError = err;
      // 4xx other than 429 will not change on retry.
      if (err instanceof HttpError && err.status < 500 && err.status !== 429) break;
      if (attempt < retries) await sleep(500 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError;
}

/** Runs tasks with bounded concurrency; never rejects — returns per-task outcomes. */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = { ok: true, value: await worker(items[index], index) };
      } catch (error) {
        results[index] = { ok: false, error };
      }
    }
  });

  await Promise.all(runners);
  return results;
}
