/** Arabic-aware text normalisation shared by classification and clustering. */

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;

/**
 * Folds the orthographic variation that makes Arabic headlines from different
 * outlets look different to a naive comparison: hamza forms of alef, final yaa
 * vs alef maqsura, taa marbuta vs haa, plus diacritics and tatweel.
 */
export function normalizeArabic(input = '') {
  return input
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[‏‎؜]/g, '')
    .toLowerCase();
}

const STOPWORDS = new Set([
  // Arabic
  'في','من','على','الى','إلى','عن','مع','هذا','هذه','ذلك','التي','الذي','ما','لا','ان','أن','إن',
  'و','او','أو','ثم','قد','كان','كانت','بعد','قبل','بين','خلال','حول','ضد','لكن','هو','هي','هم',
  'كل','عند','اليوم','امس','أمس','غدا','غداً','الى','لدى','منذ','حتى','ايضا','أيضا','بشأن','عبر',
  'اثر','إثر','وسط','نحو','دون','فوق','تحت','عدة','هناك','هنا','له','لها','به','بها','التي','اللذين',
  // English
  'the','a','an','of','in','on','to','for','and','or','with','by','from','at','as','is','are','was',
  'were','be','been','after','before','over','under','into','out','new','says','said','amid','about',
]);

export function tokenize(input = '') {
  return normalizeArabic(input)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

/** Content words only, deduped — the signature used to detect the same story. */
export function tokenSet(input) {
  return new Set(tokenize(input));
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return shared / (a.size + b.size - shared);
}

/**
 * Arabic writes conjunctions, prepositions and the article as prefixes glued to
 * the word (ولبنان، بلبنان، اللبناني), so a keyword list cannot rely on spaces
 * as boundaries. Plain substring matching is not an option either: "أمل" would
 * fire inside "بالكامل" and "عمان" inside "عمانية". These two clusters let a
 * term match its own word with the usual clitics attached, and nothing else.
 */
const PROCLITICS = '(?:وال|فال|بال|كال|لل|ولل|ال|و|ف|ب|ك|ل)?';
const ENCLITICS = '(?:ات|ية|يه|يين|ين|ون|ها|هم|هن|ه|ي|ا)?';

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Compiles a keyword list once into boundary-aware matchers.
 * @returns {(text: string) => number} count of distinct terms present.
 */
export function buildTermMatcher(terms) {
  const patterns = terms.map((term) => {
    const normalized = normalizeArabic(term);
    const escaped = escapeRegex(normalized);
    const isArabic = /[؀-ۿ]/.test(normalized);
    const body = isArabic ? `${PROCLITICS}${escaped}${ENCLITICS}` : escaped;
    return new RegExp(`(?<!\\p{L})${body}(?!\\p{L})`, 'u');
  });

  return (text) => {
    let count = 0;
    for (const pattern of patterns) if (pattern.test(text)) count++;
    return count;
  };
}
