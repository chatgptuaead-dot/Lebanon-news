import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, scrapeArticleLinks, scrapeMostRead, stripHtml, parseDate } from '../src/parse.js';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>موقع إخباري</title>
    <item>
      <title><![CDATA[جلسة لمجلس الوزراء في بعبدا]]></title>
      <link>https://example.com/news/12345/جلسة-لمجلس-الوزراء</link>
      <description><![CDATA[<p>عقد مجلس الوزراء جلسة&nbsp;اليوم.</p>]]></description>
      <pubDate>Fri, 31 Jul 2026 08:15:00 +0300</pubDate>
      <category>لبنان</category>
      <category>سياسة</category>
      <media:content url="https://example.com/img/1.jpg" type="image/jpeg"/>
    </item>
    <item>
      <title>عنوان ثانٍ &amp; رمز</title>
      <link>https://example.com/news/12346</link>
      <content:encoded><![CDATA[<img src="https://example.com/img/2.jpg"/> نص المقال]]></content:encoded>
      <pubDate>2026-07-31 07:00:00</pubDate>
    </item>
  </channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Source</title>
  <entry>
    <title>Atom headline about Beirut</title>
    <link rel="alternate" href="https://example.org/a/1"/>
    <summary>Summary text</summary>
    <updated>2026-07-30T22:10:00Z</updated>
  </entry>
</feed>`;

test('parses RSS items with CDATA, entities, media and categories', () => {
  const feed = parseFeed(RSS);
  assert.ok(feed);
  assert.equal(feed.title, 'موقع إخباري');
  assert.equal(feed.items.length, 2);

  const [first, second] = feed.items;
  assert.equal(first.title, 'جلسة لمجلس الوزراء في بعبدا');
  assert.equal(first.summary, 'عقد مجلس الوزراء جلسة اليوم.');
  assert.deepEqual(first.categories, ['لبنان', 'سياسة']);
  assert.equal(first.image, 'https://example.com/img/1.jpg');
  assert.equal(first.publishedAt, '2026-07-31T05:15:00.000Z');

  assert.equal(second.title, 'عنوان ثانٍ & رمز');
  assert.equal(second.image, 'https://example.com/img/2.jpg');
  assert.equal(second.publishedAt, '2026-07-31T07:00:00.000Z');
});

test('parses Atom entries and reads the link from href', () => {
  const feed = parseFeed(ATOM);
  assert.equal(feed.items.length, 1);
  assert.equal(feed.items[0].link, 'https://example.org/a/1');
  assert.equal(feed.items[0].publishedAt, '2026-07-30T22:10:00.000Z');
});

test('rejects non-feed documents', () => {
  assert.equal(parseFeed('<html><body>not a feed</body></html>'), null);
  assert.equal(parseFeed(''), null);
});

test('strips markup and decodes numeric entities', () => {
  assert.equal(stripHtml('<p>مرحبا<script>x=1</script> &#1576;&#1603;</p>'), 'مرحبا بك');
});

test('parses dates without a timezone', () => {
  assert.equal(parseDate('2026-01-05 13:04'), '2026-01-05T13:04:00.000Z');
  assert.equal(parseDate('not a date'), null);
  assert.equal(parseDate(''), null);
});

const LISTING = `<html><body>
  <nav><a href="/about">معلومات عنا</a><a href="/tag/سياسة">سياسة</a></nav>
  <a href="/news/98765/عنوان-خبر-طويل-مفصل">خبر أول عن اجتماع في السرايا الحكومية</a>
  <a href="https://other.com/news/1111">عنوان من موقع آخر لا يجب أن يظهر هنا أبداً</a>
  <a href="/news/98765/عنوان-خبر-طويل-مفصل">نفس الرابط مكرر مع عنوان مختلف تماماً هنا</a>
  <a href="/news/55555/خبر-ثاني-عن-الاقتصاد">خبر ثانٍ عن الوضع الاقتصادي في البلاد</a>
  <a href="/x">قصير</a>
</body></html>`;

test('scrapes article links and skips navigation, foreign hosts and duplicates', () => {
  const items = scrapeArticleLinks(LISTING, 'https://example.com/');
  assert.equal(items.length, 2);
  // URL() percent-encodes the Arabic slug; compare decoded.
  assert.equal(decodeURIComponent(items[0].link), 'https://example.com/news/98765/عنوان-خبر-طويل-مفصل');
  assert.equal(decodeURIComponent(items[1].link), 'https://example.com/news/55555/خبر-ثاني-عن-الاقتصاد');
  assert.ok(items.every((i) => !i.link.includes('other.com')));
});

const MOST_READ_PAGE = `<html><body>
  <main><a href="/news/1/عنوان-عادي-في-الصفحة">خبر عادي في الصفحة الرئيسية هنا</a></main>
  <aside><h3>الأكثر قراءةً</h3>
    <ul>
      <li><a href="/news/700/الخبر-الاول-الاكثر-قراءة">الخبر الأول الأكثر قراءة اليوم</a></li>
      <li><a href="/news/701/الخبر-الثاني-الاكثر-قراءة">الخبر الثاني الأكثر قراءة اليوم</a></li>
      <li><a href="/news/702/الخبر-الثالث-الاكثر-قراءة">الخبر الثالث الأكثر قراءة اليوم</a></li>
    </ul>
  </aside>
</body></html>`;

test('finds the most-read widget and returns its links in order', () => {
  const links = scrapeMostRead(MOST_READ_PAGE, 'https://example.com/');
  assert.equal(links.length, 3);
  assert.match(links[0], /\/news\/700\//);
  assert.match(links[2], /\/news\/702\//);
});

test('returns nothing when no most-read widget exists', () => {
  assert.deepEqual(scrapeMostRead(LISTING, 'https://example.com/'), []);
});
