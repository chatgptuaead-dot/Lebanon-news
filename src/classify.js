/**
 * Splits articles into "lebanon" and "international".
 *
 * Signals, strongest first:
 *   1. The URL/category path — outlets file stories under sections such as
 *      /lebanon/ or /world/, which is a near-certain label when present.
 *   2. The feed's declared scope (from sources.js).
 *   3. Keyword evidence in the title and summary, scored on both sides.
 *
 * A story about a foreign country that also mentions Lebanon (a summit on
 * Lebanon, an ambassador's visit) counts as Lebanon news, which matches how
 * these outlets file them, so Lebanese evidence wins ties.
 */

import { normalizeArabic, buildTermMatcher } from './text.js';

const LEBANON_PATH_HINTS = [
  'lebanon', 'lebanese', 'local', 'mahaliyat', 'lebanon-news', 'lebanese-news',
  'محلي', 'محليات', 'لبنان', 'لبنانية',
];

const INTERNATIONAL_PATH_HINTS = [
  'world', 'international', 'global', 'foreign', 'middle-east', 'middleeast',
  'arab-world', 'arabworld', 'arab-and-world', 'international-news',
  'دولي', 'دوليات', 'عالمي', 'العالم', 'عربي-ودولي', 'عربي', 'خارجية',
];

const LEBANON_TERMS = [
  // Country, capital, governorates and major towns
  'لبنان', 'اللبناني', 'اللبنانية', 'اللبنانيين', 'بيروت', 'طرابلس', 'صيدا', 'صور', 'زحلة',
  'بعلبك', 'جونية', 'النبطية', 'الشوف', 'عاليه', 'كسروان', 'المتن', 'بعبدا', 'جبيل', 'البقاع',
  'عكار', 'الجنوب', 'الضاحية', 'بشري', 'زغرتا', 'البترون', 'حاصبيا', 'مرجعيون', 'راشيا',
  // Institutions
  'مجلس النواب', 'مجلس الوزراء', 'رئاسة الجمهورية', 'بعبدا', 'السرايا', 'الجيش اللبناني',
  'قوى الامن الداخلي', 'مصرف لبنان', 'اليونيفيل', 'بلدية', 'نقابة',
  // Political actors and blocs
  'حزب الله', 'امل', 'القوات اللبنانية', 'التيار الوطني الحر', 'الكتائب', 'المستقبل',
  'الاشتراكي', 'المردة', 'بكركي', 'دار الفتوي', 'البطريرك', 'الطائف',
  // English-language equivalents
  'lebanon', 'lebanese', 'beirut', 'tripoli', 'sidon', 'bekaa', 'baabda', 'unifil',
];

const INTERNATIONAL_TERMS = [
  // States and regions most present in Lebanese coverage
  'سوريا', 'السوري', 'اسرائيل', 'الاسرائيلي', 'فلسطين', 'غزة', 'الضفة', 'ايران', 'الايراني',
  'العراق', 'الاردن', 'مصر', 'السعودية', 'قطر', 'الامارات', 'الكويت', 'البحرين', 'عمان',
  'اليمن', 'ليبيا', 'تونس', 'الجزائر', 'المغرب', 'السودان', 'تركيا', 'التركي', 'روسيا',
  'الروسي', 'اوكرانيا', 'الصين', 'الصيني', 'اميركا', 'امريكا', 'الاميركي', 'الامريكي',
  'واشنطن', 'موسكو', 'باريس', 'لندن', 'برلين', 'انقرة', 'طهران', 'دمشق', 'بغداد', 'الرياض',
  'القاهرة', 'تل ابيب', 'فرنسا', 'بريطانيا', 'المانيا', 'ايطاليا', 'اسبانيا', 'اوروبا',
  'الاتحاد الاوروبي', 'الامم المتحدة', 'مجلس الامن', 'الناتو', 'البيت الابيض', 'الكرملين',
  'الهند', 'باكستان', 'اليابان', 'كوريا', 'افريقيا', 'البرازيل', 'فنزويلا', 'كندا', 'استراليا',
  // English-language equivalents
  'syria', 'israel', 'gaza', 'iran', 'iraq', 'egypt', 'saudi', 'turkey', 'russia', 'ukraine',
  'china', 'washington', 'europe', 'united nations', 'nato', 'white house',
];

// Compiled once at load; classification runs on every article of every cycle.
const matchLebanon = buildTermMatcher(LEBANON_TERMS);
const matchInternational = buildTermMatcher(INTERNATIONAL_TERMS);

function pathHint(url) {
  let path;
  try {
    const parsed = new URL(url);
    path = decodeURIComponent(parsed.pathname + parsed.search).toLowerCase();
  } catch {
    return null;
  }

  const normalized = normalizeArabic(path);
  if (INTERNATIONAL_PATH_HINTS.some((hint) => normalized.includes(normalizeArabic(hint)))) {
    return 'international';
  }
  if (LEBANON_PATH_HINTS.some((hint) => normalized.includes(normalizeArabic(hint)))) {
    return 'lebanon';
  }
  return null;
}

function categoryHint(categories = []) {
  const joined = normalizeArabic(categories.join(' '));
  if (!joined) return null;
  if (INTERNATIONAL_PATH_HINTS.some((hint) => joined.includes(normalizeArabic(hint)))) {
    return 'international';
  }
  if (LEBANON_PATH_HINTS.some((hint) => joined.includes(normalizeArabic(hint)))) {
    return 'lebanon';
  }
  return null;
}

/**
 * @returns {{scope: 'lebanon'|'international', confidence: number}}
 */
export function classify(article, feedScope = null) {
  const fromPath = pathHint(article.link);
  if (fromPath) return { scope: fromPath, confidence: 0.95 };

  const fromCategory = categoryHint(article.categories);
  if (fromCategory) return { scope: fromCategory, confidence: 0.9 };

  const haystack = normalizeArabic(`${article.title} ${article.summary || ''}`);
  const lebanonScore = matchLebanon(haystack);
  const internationalScore = matchInternational(haystack);

  if (lebanonScore || internationalScore) {
    // Ties and near-ties go to Lebanon: these are Lebanese outlets, and a story
    // touching both is local news with a foreign angle.
    const scope = lebanonScore >= internationalScore ? 'lebanon' : 'international';
    const total = lebanonScore + internationalScore;
    const margin = Math.abs(lebanonScore - internationalScore) / total;
    return { scope, confidence: 0.55 + 0.35 * margin };
  }

  if (feedScope) return { scope: feedScope, confidence: 0.6 };

  // Nothing matched: a Lebanese outlet's unlabelled story is local by default.
  return { scope: 'lebanon', confidence: 0.35 };
}
