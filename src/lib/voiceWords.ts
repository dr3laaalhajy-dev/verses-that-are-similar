/**
 * Word comparison for the audio challenge: a word of the card (Quranic script) against a word
 * written by the speech recognizer (everyday spelling).
 *
 * Kept apart from normalizeArabicText on purpose: that one is shared with the server and merges
 * words that differ between similar verses (ما / من, يقولون / ليقولن).
 */

/** Spellings of the same spoken word, already folded (see foldHeard). Add pairs here from the dev log. */
export const SPELLING_GROUPS: readonly (readonly string[])[] = [
  ['الرحمن', 'الرحمان'], ['هذا', 'هاذا'], ['هذه', 'هاذه'], ['ذلك', 'ذالك'], ['لكن', 'لاكن'],
  ['اله', 'الاه'], ['الصلاه', 'الصلوه'], ['الزكاه', 'الزكوه'], ['الحياه', 'الحيوه'],
  ['الربا', 'الربو'], ['مشكاه', 'مشكوه'], ['النجاه', 'النجوه'], ['الغداه', 'الغدوه'], ['مناه', 'منوه'],
  ['الليل', 'اليل'], ['داود', 'داوود'], ['ابراهيم', 'ابرهيم'], ['اسرايل', 'اسراييل', 'اسرال'],
  ['راي', 'را'], ['جي', 'جاي'], ['نبا', 'نباي'], ['ايها', 'ايه'], ['يايها', 'يايه'], ['لدي', 'لدا'], ['طغي', 'طغا'],
  ['مايه', 'ماه', 'ميه', 'مه', '100'], ['الايكه', 'ليكه'], ['افان', 'افاين'], ['بايد', 'باييد'],
  ['ساريكم', 'ساوريكم'], ['لشي', 'لشاي'], ['وملاه', 'وملايه', 'ومله'], ['يبسط', 'يبصط'], ['بسطه', 'بصطه'],
  ['المصيطرون', 'المسيطرون'], ['بمصيطر', 'بمسيطر'], ['الن', 'انلن'], ['الا', 'انلا'],
  // Open taa in the Quranic script
  ['رحمت', 'رحمه'], ['نعمت', 'نعمه'], ['سنت', 'سنه'], ['شجرت', 'شجره'], ['قرت', 'قره'], ['جنت', 'جنه'],
  ['فطرت', 'فطره'], ['بقيت', 'بقيه'], ['معصيت', 'معصيه'], ['لعنت', 'لعنه'], ['كلمت', 'كلمه'],
  ['غيابت', 'غيابه'], ['بينت', 'بينه'], ['امرات', 'امراه'], ['ابنت', 'ابنه'], ['مرضات', 'مرضاه'],
  // Numbers the recognizer may write as digits
  ['واحد', '1'], ['واحده', '1'], ['اثنين', '2'], ['اثنان', '2'], ['اثنتين', '2'], ['اثنتان', '2'], ['ثلاثه', '3'], ['ثلاث', '3'], ['اربعه', '4'], ['اربع', '4'],
  ['خمسه', '5'], ['خمس', '5'], ['سته', '6'], ['ست', '6'], ['سبعه', '7'], ['سبع', '7'], ['ثمانيه', '8'], ['ثماني', '8'],
  ['تسعه', '9'], ['تسع', '9'], ['عشره', '10'], ['عشر', '10'], ['عشرون', '20'], ['ثلاثين', '30'], ['ثلاثون', '30'],
  ['اربعين', '40'], ['خمسين', '50'], ['ستين', '60'], ['سبعين', '70'], ['سبعون', '70'], ['ثمانين', '80'], ['الف', '1000'],
  ['عشرين', '20'], ['اربعون', '40'], ['خمسون', '50'], ['ستون', '60'], ['ثمانون', '80'], ['تسعين', '90'], ['تسعون', '90'],
  ['احدعشر', '11'], ['اثناعشر', '12'], ['اثنيعشر', '12'], ['اثنتاعشره', '12'], ['اثنتيعشره', '12'], ['ثلاثهعشر', '13'],
  ['اربعهعشر', '14'], ['خمسهعشر', '15'], ['ستهعشر', '16'], ['سبعهعشر', '17'], ['ثمانيهعشر', '18'], ['تسعهعشر', '19'],
  // Opening letters, spoken by their names
  ['الم', 'الفلامميم'], ['المص', 'الفلامميمصاد'], ['الر', 'الفلامرا'], ['المر', 'الفلامميمرا'],
  ['كهيعص', 'كافهاياعينصاد'], ['طه', 'طاها'], ['طسم', 'طاسينميم', 'طاسيميم'], ['طس', 'طاسين'], ['يس', 'ياسين'],
  ['حم', 'حاميم'], ['عسق', 'عينسينقاف'], ['ص', 'صاد'], ['ق', 'قاف'], ['ن', 'نون'],
];

/** Short words normally written without their long alif: the only short ones accepted without it. */
const SHORT_WITHOUT_ALIF = new Set(['هذا', 'هذه', 'ذلك', 'لكن', 'اله', 'هلا' /* هؤلاء */]);

/** Words that drop their yaa under tanween (هادٍ); the recognizer writes it back (هادي). */
const YAA_UNDER_TANWEEN = new Set([
  'ثان', 'هاد', 'وال', 'واق', 'قاض', 'باق', 'زان', 'ناج', 'باغ', 'عاد', 'حام', 'ات', 'غواش', 'ليال', 'عال', 'هار', 'جاز',
  'كاف', 'واد', 'ايد', 'راق', 'دان', 'فان', 'ان', 'ملاق', 'تراض', 'موص', 'مفتر', 'مهتد', 'معتد', 'مستخف',
]);

const spellings = new Map<string, Set<string>>();
for (const group of SPELLING_GROUPS) {
  for (const word of group) {
    const set = spellings.get(word) ?? new Set<string>();
    group.forEach((g) => set.add(g));
    spellings.set(word, set);
  }
}

/** Same word in other spellings, also behind one joined letter (و ف ب ك ل). */
function sameSpellings(word: string): string[] {
  const direct = spellings.get(word);
  if (direct) return [...direct];
  if (/^[وفبكل]/.test(word)) {
    const rest = spellings.get(word.slice(1));
    if (rest) return [...rest].filter((r) => !/\d/.test(r)).map((r) => word[0] + r);
  }
  return [];
}

/** Two words of a card that the recognizer writes as one: joined, or as a number (أحد عشر / 11). */
export const matchesJoined = (joined: string, heard: string): boolean =>
  joined === heard || (/^\d+$/.test(heard) && sameSpellings(joined).includes(heard));

const westernDigits = (s: string): string =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** Double alif to one, and the silent alif after a final waw. */
const tidy = (w: string): string => w.replace(/اا+/g, 'ا').replace(/وا$/, 'و');

/** One recognized word in the form words are compared in. Empty when it has no letter or digit. */
export function foldHeard(word: string): string {
  return tidy(
    westernDigits(word)
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/[ءؤئ]/g, '')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[^ا-ي0-9]/g, '')
      .replace(/ـ/g, ''),
  );
}

export const heardWords = (text: string): string[] => (text || '').split(/\s+/).map(foldHeard).filter(Boolean);

export const joinHeard = (parts: string[]): string => tidy(parts.join(''));

export interface VoiceWord {
  /** Index of the word in the verse text as the card shows it (split on spaces). */
  display: number;
  text: string;
  /** Everyday spelling, folded. */
  main: string;
  /** Spellings that are surely this word. */
  sure: Set<string>;
  /** Looser spellings: accepted unless they are a word of one of the cards. */
  loose: Set<string>;
}

/** A word of the verse with the spellings it is accepted in. Null for a lone pause mark. */
export function voiceWord(text: string, display: number): VoiceWord | null {
  const s = text.replace(/[ـ\u200B-\u200F\uFEFF]/g, '');
  const number = westernDigits(s);
  if (/^\d+$/.test(number)) return { display, text, main: number, sure: new Set([number, ...sameSpellings(number)]), loose: new Set() };
  // Each letter gives one or more readings, the everyday spelling first.
  const parts: { options: string[]; alif?: boolean }[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const next = s[i + 1];
    if (ch === 'و' && next === '\u0670') { parts.push({ options: ['ا', 'و'] }); i++; }
    else if (ch === 'ى' && next === '\u0670') {
      const last = !/[ء-ي]/.test(s.slice(i + 2));
      parts.push({ options: last ? ['ي'] : ['ا', 'ي'] });
      i++;
    }
    else if (ch === '\u0670') parts.push({ options: ['ا', ''], alif: true });
    else if (ch === 'ؤ') parts.push({ options: ['', 'و'] });
    else if (ch === 'ئ') parts.push({ options: ['', 'ي'] });
    else if (ch === '\u06E5') parts.push({ options: ['', 'و'] });
    else if (ch === '\u06E6') parts.push({ options: ['', 'ي'] });
    else if (ch === '\u06E7') parts.push({ options: ['ي', ''] });
    else if (ch === '\u06E8') parts.push({ options: ['ن'] });
    else if (ch === 'ا' && /[\u064B\u0657]/.test(s[i - 1] || '') && !/[ء-ي]/.test(s.slice(i + 1))) {
      parts.push({ options: ['ا', ''] }); // tanween alif, dropped when stopping
    } else {
      const f = foldLetter(ch);
      if (f) parts.push({ options: [f] });
    }
  }

  let readings: { w: string; dropped: boolean }[] = [{ w: '', dropped: false }];
  for (const p of parts) {
    const options = readings.length >= 32 ? p.options.slice(0, 1) : p.options;
    readings = options.flatMap((o, k) => readings.map((r) => ({ w: r.w + o, dropped: r.dropped || (!!p.alif && k > 0) })));
  }
  // The first option of every letter comes first.
  const main = tidy(readings[0].w);
  if (!main) return null;

  const sure = new Set([main, ...sameSpellings(main)]);
  const loose = new Set<string>();
  for (const r of readings) {
    const w = tidy(r.w);
    if (!w || (r.dropped && w.length < 4 && !SHORT_WITHOUT_ALIF.has(w))) continue;
    [w, ...sameSpellings(w)].forEach((x) => { if (!sure.has(x)) loose.add(x); });
  }
  if (/[\u064D\u0656][^ء-ي]*$/.test(s) && [0, 1, 2].some((n) => /^[وفبكل]*$/.test(main.slice(0, n)) && YAA_UNDER_TANWEEN.has(main.slice(n)))) {
    loose.add(`${main}ي`);
  }
  return { display, text, main, sure, loose };
}

function foldLetter(ch: string): string {
  if (/[اأإآٱ]/.test(ch)) return 'ا';
  if (ch === 'ة') return 'ه';
  if (ch === 'ى') return 'ي';
  return /[ب-ي]/.test(ch) && ch !== 'ـ' ? ch : '';
}

/** Shortest word in which one different letter is forgiven. */
export const MIN_TYPO_LENGTH = 5;

/**
 * One wrong, missing or extra letter inside the word. Never where a letter changes the word's
 * grammar, which is what similar verses differ by: its first letter (يأتيهم / تأتيهم, فأولئك /
 * أولئك), waw against yaa (الصابئون / الصابئين), the pronouns (عليكم / عليهم), the feminine taa
 * (جاءكم / جاءتكم) and its ending (عليك / عليكم).
 */
export function isTypo(expected: string, heard: string): boolean {
  if (expected.length < MIN_TYPO_LENGTH || Math.abs(expected.length - heard.length) > 1) return false;
  let i = 0;
  while (i < expected.length && i < heard.length && expected[i] === heard[i]) i++;
  let j = 0;
  while (j < expected.length - i && j < heard.length - i
    && expected[expected.length - 1 - j] === heard[heard.length - 1 - j]) j++;
  const a = expected.slice(i, expected.length - j);
  const b = heard.slice(i, heard.length - j);
  if (a.length > 1 || b.length > 1 || a === b) return false;
  if (i === 0 || (i === 1 && /^[وفبلس]/.test(expected))) return false;
  if ((a === 'و' && b === 'ي') || (a === 'ي' && b === 'و')) return false;
  if ((a === 'ك' && b === 'ه') || (a === 'ه' && b === 'ك')) return false;
  if ((a === 'ت' && b === '') || (a === '' && b === 'ت')) return false;
  return j > 0;
}

/** `cardWords`: the words of all the cards, so a word of another card is never taken as a typo. */
export function matchesWord(word: VoiceWord, heard: string, cardWords: ReadonlySet<string>, allowTypo = true): boolean {
  if (word.sure.has(heard)) return true;
  if (cardWords.has(heard)) return false;
  if (word.loose.has(heard)) return true;
  if (!allowTypo) return false;
  if (isTypo(word.main, heard)) return true;
  for (const w of word.loose) if (isTypo(w, heard)) return true;
  return false;
}
