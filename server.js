/**
 * Zero-dependency HTTP server: static files from public/ plus a small JSON API.
 *
 *   GET /api/news?scope=lebanon|international|all&sort=relevant|read|latest
 *                &source=id,id&q=&limit=&offset=
 *   GET /api/sources   — per-source collection status
 *   GET /api/status    — dataset freshness and last error
 *   POST /api/refresh  — force a collection cycle
 */

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, refresh, getDataset, getStatus } from './src/store.js';
import { queryArticles } from './src/query.js';
import { publicSources } from './src/sources.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.join(PUBLIC_DIR, relative);

  // Refuse anything that escapes public/.
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('not a file');

    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': relative === 'index.html' ? 'no-cache' : 'public, max-age=300',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('غير موجود');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname, searchParams } = url;

  try {
    if (pathname === '/api/news') {
      const dataset = getDataset();
      if (!dataset) return sendJson(res, 503, { error: 'البيانات قيد التحميل', items: [], total: 0 });

      const result = queryArticles(dataset, {
        scope: searchParams.get('scope') || 'lebanon',
        sort: searchParams.get('sort') || 'relevant',
        source: searchParams.get('source') || '',
        q: searchParams.get('q') || '',
        limit: searchParams.get('limit') || 40,
        offset: searchParams.get('offset') || 0,
      });

      return sendJson(res, 200, {
        ...result,
        generatedAt: dataset.generatedAt,
        demo: Boolean(dataset.demo),
      });
    }

    if (pathname === '/api/sources') {
      const status = getStatus();
      return sendJson(res, 200, {
        sources: status.sources.length ? status.sources : publicSources(),
        generatedAt: status.generatedAt,
      });
    }

    if (pathname === '/api/status') {
      return sendJson(res, 200, getStatus());
    }

    if (pathname === '/api/refresh') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'استخدم POST' });
      await refresh({ force: true });
      return sendJson(res, 200, getStatus());
    }

    if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'مسار غير معروف' });

    return await serveStatic(req, res, pathname);
  } catch (error) {
    console.error('[server]', error);
    if (!res.headersSent) sendJson(res, 500, { error: 'خطأ داخلي' });
    else res.end();
  }
});

// Listen first: a first collection can take a while behind slow sources, and
// the page handles the "still loading" state on its own.
server.listen(PORT, HOST, () => {
  console.log(`أخبار لبنان — يعمل على http://localhost:${PORT}`);
  console.log('جارٍ جمع الأخبار من المصادر…');
});

start()
  .then(() => {
    const status = getStatus();
    if (status.demo) console.log('وضع العرض التجريبي: المحتوى نصوص بديلة وليس أخباراً حقيقية.');
    console.log(`مقالات محمّلة: ${status.counts?.total ?? 0}`);
    for (const source of status.sources) {
      console.log(
        `  ${source.ok ? '✓' : '✗'} ${source.nameAr} (${source.id}) — ${source.itemCount} مقال` +
          `${source.method !== 'none' ? ` [${source.method}]` : ''}${source.error ? ` — ${source.error}` : ''}`
      );
    }
    if (!status.counts?.total) {
      console.warn('لم يُرجع أي مصدر مقالات. تحقّق من الاتصال بالإنترنت أو من حجب المواقع.');
    }
  })
  .catch((error) => {
    console.error('فشل جمع الأخبار:', error);
  });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
