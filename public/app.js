/**
 * Front-end for أخبار لبنان.
 * State lives in the URL query string so any view can be shared or reloaded.
 */

const PAGE_SIZE = 24;

const state = {
  scope: 'lebanon',
  sort: 'relevant',
  sources: new Set(),
  q: '',
  offset: 0,
  items: [],
  total: 0,
  hasMore: false,
  loading: false,
};

const el = {
  results: document.getElementById('results'),
  sourceFilters: document.getElementById('source-filters'),
  sourceStatus: document.getElementById('source-status'),
  statusBar: document.getElementById('status-bar'),
  methodNote: document.getElementById('method-note'),
  generatedAt: document.getElementById('generated-at'),
  moreBtn: document.getElementById('more-btn'),
  searchInput: document.getElementById('search-input'),
  searchForm: document.getElementById('search-form'),
  refreshBtn: document.getElementById('refresh-btn'),
  themeBtn: document.getElementById('theme-btn'),
};

const METHOD_NOTES = {
  relevant:
    'الأكثر أهمية: ترتيب يعتمد على عدد المصادر التي غطّت الخبر نفسه، ثم على حداثة النشر ووجود الخبر ضمن قوائم «الأكثر قراءة» لدى المصادر.',
  read:
    'الأكثر قراءة: تتصدّر الأخبار المأخوذة من قوائم «الأكثر قراءة» المنشورة على مواقع المصادر نفسها، يليها ترتيب تقديري بحسب اتساع التغطية. المصادر لا تنشر أرقام مشاهدات، لذا ما بعد القوائم المعلنة هو تقدير لا قياس.',
  latest: 'الأحدث: ترتيب زمني حسب وقت النشر لدى المصدر.',
};

/* ---------- utilities ---------- */

const rtf = new Intl.RelativeTimeFormat('ar', { numeric: 'auto' });
const dateFmt = new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' });

function timeAgo(iso) {
  if (!iso) return '';
  const diffMs = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diffMs)) return '';

  const minutes = Math.round(diffMs / 60000);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}

function escapeHtml(value = '') {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Arabic counted nouns take four different forms. Getting this wrong reads as
 * broken Arabic ("٦ خبر"), so every number the UI prints goes through here.
 * Digits are wrapped in <bdi> so they cannot reorder against the surrounding
 * right-to-left text.
 */
function counted(n, forms) {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  const num = `<bdi>${n}</bdi>`;
  if (n >= 3 && n <= 10) return forms.few.replace('%n', num);
  return forms.many.replace('%n', num);
}

/** Only http(s) links are ever rendered as hrefs. */
function safeUrl(url) {
  try {
    const parsed = new URL(url, location.href);
    return /^https?:$/.test(parsed.protocol) ? parsed.toString() : '#';
  } catch {
    return '#';
  }
}

/* ---------- URL state ---------- */

function readUrlState() {
  const params = new URLSearchParams(location.search);
  state.scope = params.get('scope') === 'international' ? 'international' : 'lebanon';
  const sort = params.get('sort');
  state.sort = ['relevant', 'read', 'latest'].includes(sort) ? sort : 'relevant';
  state.q = params.get('q') || '';
  state.sources = new Set((params.get('source') || '').split(',').filter(Boolean));
}

function writeUrlState() {
  const params = new URLSearchParams();
  if (state.scope !== 'lebanon') params.set('scope', state.scope);
  if (state.sort !== 'relevant') params.set('sort', state.sort);
  if (state.q) params.set('q', state.q);
  if (state.sources.size) params.set('source', [...state.sources].join(','));
  const query = params.toString();
  history.replaceState(null, '', query ? `?${query}` : location.pathname);
}

/* ---------- data ---------- */

async function loadNews({ append = false } = {}) {
  if (state.loading) return;
  state.loading = true;
  el.results.setAttribute('aria-busy', 'true');

  if (!append) {
    state.offset = 0;
    el.results.innerHTML = '<div class="skeleton"></div>'.repeat(6);
  }

  const params = new URLSearchParams({
    scope: state.scope,
    sort: state.sort,
    limit: String(PAGE_SIZE),
    offset: String(state.offset),
  });
  if (state.q) params.set('q', state.q);
  if (state.sources.size) params.set('source', [...state.sources].join(','));

  try {
    const res = await fetch(`/api/news?${params}`);
    const data = await res.json();

    if (!res.ok) {
      showStatus(data.error || 'تعذّر تحميل الأخبار', true);
      state.items = append ? state.items : [];
    } else {
      state.items = append ? state.items.concat(data.items) : data.items;
      state.total = data.total;
      state.hasMore = Boolean(data.hasMore);
      if (data.demo) {
        showStatus('وضع العرض التجريبي: المحتوى المعروض نصوص بديلة وليست أخباراً حقيقية.', false);
      }
      if (data.generatedAt) {
        el.generatedAt.textContent = `آخر تحديث: ${dateFmt.format(new Date(data.generatedAt))}`;
      }
    }
  } catch (error) {
    showStatus('تعذّر الاتصال بالخادم.', true);
    if (!append) state.items = [];
  } finally {
    state.loading = false;
    el.results.setAttribute('aria-busy', 'false');
    render();
    if (!append) loadCounts();
  }
}

async function loadSources() {
  try {
    const res = await fetch('/api/sources');
    const { sources } = await res.json();
    renderSourceFilters(sources);
    renderSourceStatus(sources);
  } catch {
    /* filters stay empty; the feed itself still works */
  }
}

/**
 * Tab badges must match the number of cards the tab actually shows, so they
 * come from the same query the list uses (after de-duplication and the current
 * filters) rather than from the raw article count.
 */
async function loadCounts() {
  const base = new URLSearchParams({ limit: '1' });
  if (state.q) base.set('q', state.q);
  if (state.sources.size) base.set('source', [...state.sources].join(','));

  await Promise.all(
    ['lebanon', 'international'].map(async (scope) => {
      const node = document.querySelector(`[data-count="${scope}"]`);
      if (!node) return;
      try {
        const params = new URLSearchParams(base);
        params.set('scope', scope);
        const res = await fetch(`/api/news?${params}`);
        const data = await res.json();
        node.textContent = res.ok ? data.total ?? '' : '';
      } catch {
        node.textContent = '';
      }
    })
  );

  try {
    const status = await (await fetch('/api/status')).json();
    if (status.lastError) showStatus(`تنبيه: ${status.lastError}`, true);
  } catch {
    /* status is advisory */
  }
}

/* ---------- rendering ---------- */

function showStatus(message, isError) {
  el.statusBar.textContent = message;
  el.statusBar.classList.toggle('is-error', Boolean(isError));
  el.statusBar.hidden = false;
}

function renderSourceFilters(sources) {
  el.sourceFilters.innerHTML = sources
    .map((source) => {
      const active = state.sources.has(source.id) ? ' is-active' : '';
      const disabled = source.ok === false ? ' disabled title="المصدر غير متاح حالياً"' : '';
      return `<button type="button" class="chip${active}" data-source="${escapeHtml(source.id)}"${disabled}>${escapeHtml(
        source.nameAr || source.name
      )}</button>`;
    })
    .join('');
}

function renderSourceStatus(sources) {
  el.sourceStatus.innerHTML = sources
    .map((source) => {
      const down = source.ok === false;
      const count = source.itemCount ?? 0;
      const items = counted(count, {
        one: 'خبر واحد',
        two: 'خبران',
        few: '%n أخبار',
        many: '%n خبراً',
      });
      const mostRead = source.mostReadCount
        ? ` — منها <bdi>${source.mostReadCount}</bdi> ضمن «الأكثر قراءة»`
        : '';
      const detail = down ? 'غير متاح' : `${count === 0 ? 'لا أخبار' : items}${mostRead}`;

      return `<li>
        <span class="dot${down ? ' is-down' : ''}" aria-hidden="true"></span>
        <a href="${safeUrl(source.home)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
          source.nameAr || source.name
        )}</a>
        <span>${detail}</span>
      </li>`;
    })
    .join('');
}

function cardHtml(article, index) {
  const lead = index === 0 && article.image ? ' is-lead' : '';
  const published = article.publishedAt
    ? `<time datetime="${escapeHtml(article.publishedAt)}" title="${escapeHtml(
        dateFmt.format(new Date(article.publishedAt))
      )}">${escapeHtml(timeAgo(article.publishedAt))}</time>`
    : '';

  const badges = [];
  if (article.mostRead?.measured) {
    badges.push(
      `<span class="badge is-hot">ضمن «الأكثر قراءة» لدى المصدر — المرتبة <bdi>${article.mostRead.rank}</bdi></span>`
    );
  }
  if (article.coverage?.outlets > 1) {
    const coverage = counted(article.coverage.outlets, {
      one: 'غطّاه مصدر واحد',
      two: 'غطّاه مصدران',
      few: 'غطّته %n مصادر',
      many: 'غطّته %n مصدراً',
    });
    badges.push(`<span class="badge is-coverage">${coverage}</span>`);
  }
  if (article.categories?.length) {
    badges.push(`<span class="badge">${escapeHtml(article.categories[0])}</span>`);
  }

  const related = article.coverage?.related?.length
    ? `<details class="related">
        <summary>تغطيات أخرى (<bdi>${article.coverage.related.length}</bdi>)</summary>
        <ul>${article.coverage.related
          .map(
            (item) =>
              `<li><a href="${safeUrl(item.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                item.title
              )}</a></li>`
          )
          .join('')}</ul>
      </details>`
    : '';

  const media = article.image
    ? `<div class="card-media"><img src="${safeUrl(article.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('.card-media').remove()"></div>`
    : '';

  return `<article class="card${lead}">
    ${media}
    <div class="card-body">
      <div class="card-meta">
        <span class="source-tag">${escapeHtml(article.sourceNameAr || article.sourceName)}</span>
        ${published}
      </div>
      <h3 class="card-title">
        <a href="${safeUrl(article.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title)}</a>
      </h3>
      ${article.summary ? `<p class="card-summary">${escapeHtml(article.summary)}</p>` : ''}
      <div class="badges">${badges.join('')}</div>
      ${related}
    </div>
  </article>`;
}

function render() {
  el.methodNote.textContent = METHOD_NOTES[state.sort];

  document.querySelectorAll('.scope').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.scope === state.scope);
  });
  document.querySelectorAll('[data-sort]').forEach((btn) => {
    const active = btn.dataset.sort === state.sort;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('[data-source]').forEach((btn) => {
    btn.classList.toggle('is-active', state.sources.has(btn.dataset.source));
  });

  if (!state.items.length) {
    el.results.innerHTML = `<p class="empty">لا توجد أخبار مطابقة${
      state.q ? ` لـ «${escapeHtml(state.q)}»` : ''
    } في هذا القسم حالياً.</p>`;
    el.moreBtn.hidden = true;
    return;
  }

  el.results.innerHTML = state.items.map(cardHtml).join('');
  el.moreBtn.hidden = !state.hasMore;
}

/* ---------- events ---------- */

document.querySelector('.scopes').addEventListener('click', (event) => {
  const button = event.target.closest('.scope');
  if (!button) return;
  state.scope = button.dataset.scope;
  writeUrlState();
  loadNews();
});

document.querySelector('.sorts').addEventListener('click', (event) => {
  const button = event.target.closest('[data-sort]');
  if (!button) return;
  state.sort = button.dataset.sort;
  writeUrlState();
  loadNews();
});

el.sourceFilters.addEventListener('click', (event) => {
  const button = event.target.closest('[data-source]');
  if (!button || button.disabled) return;
  const id = button.dataset.source;
  if (state.sources.has(id)) state.sources.delete(id);
  else state.sources.add(id);
  writeUrlState();
  loadNews();
});

let searchTimer;
el.searchInput.addEventListener('input', (event) => {
  clearTimeout(searchTimer);
  const value = event.target.value.trim();
  searchTimer = setTimeout(() => {
    state.q = value;
    writeUrlState();
    loadNews();
  }, 300);
});

el.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(searchTimer);
  state.q = el.searchInput.value.trim();
  writeUrlState();
  loadNews();
});

el.moreBtn.addEventListener('click', () => {
  state.offset += PAGE_SIZE;
  loadNews({ append: true });
});

el.refreshBtn.addEventListener('click', async () => {
  el.refreshBtn.classList.add('is-busy');
  el.refreshBtn.disabled = true;
  try {
    await fetch('/api/refresh', { method: 'POST' });
    await Promise.all([loadNews(), loadSources()]);
  } finally {
    el.refreshBtn.classList.remove('is-busy');
    el.refreshBtn.disabled = false;
  }
});

/* theme */
const storedTheme = localStorage.getItem('theme');
if (storedTheme) document.documentElement.dataset.theme = storedTheme;

el.themeBtn.addEventListener('click', () => {
  const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const current = document.documentElement.dataset.theme || (prefersDark ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
});

/* ---------- boot ---------- */

readUrlState();
el.searchInput.value = state.q;
loadSources();
loadNews(); // also refreshes the tab counts

// Keep the page current without a manual reload; the server refreshes on its
// own schedule, this just re-reads whatever it has.
setInterval(() => {
  if (!document.hidden && !state.loading && state.offset === 0) loadNews();
}, 5 * 60 * 1000);
