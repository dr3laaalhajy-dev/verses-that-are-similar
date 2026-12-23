/**
 * The words that make the chat warn the sender. A warning only: the message is always sent.
 *
 * To change the list: edit WORDS below, one entry a word or a phrase, in plain spelling (no tashkeel).
 * Hamza forms, final ى/ي and ة/ه, tashkeel, stretched letters and a leading و or ف are all matched
 * by the same entry. Only whole words match: "كلب" inside another word does not.
 *
 * This is an app for the Quran: words found in its verses or their tafsir (كلب، حمار، خنزير، أخرس، زنا، قتل)
 * are never listed alone, only in a phrase that is said to someone ("يا كلب").
 * tests/chat-phase3.test.ts checks the list against the tafsir kept in the app.
 */
export const CHAT_WORDS = {
  /** سب وشتم */
  insult: [
    'يا كلب', 'يا كلبة', 'يا كلاب', 'يا حمار', 'يا حمارة', 'يا حيوان', 'يا حيوانة', 'يا خنزير', 'يا خنزيرة', 'يا قرد', 'يا بقرة', 'يا جحش',
    'يا غبي', 'يا غبية', 'يا تافه', 'يا تافهة', 'يا حقير', 'يا حقيرة', 'يا وسخ', 'يا وسخة', 'يا زبالة', 'يا واطي', 'يا سافل', 'يا سافلة',
    'يا نذل', 'يا قذر', 'يا قذرة', 'يا متخلف', 'يا متخلفة', 'يا معفن', 'ابن الكلب', 'ابن كلب', 'بنت الكلب', 'بنت كلب', 'ولاد الكلب', 'اولاد الكلب',
    'ابن الحرام', 'ابن حرام', 'بنت الحرام', 'بنت حرام', 'كل خرا', 'كلي خرا', 'كس امك', 'كسمك', 'كس اختك', 'يلعن ابوك', 'يلعن امك', 'يلعن دينك',
    'الله يلعنك', 'الله ياخذك', 'انقلع', 'انقلعي', 'يا اخرس', 'سد بوزك', 'fuck', 'fuck you', 'fucking', 'bitch', 'asshole', 'bastard', 'idiot', 'stupid', 'moron',
  ],
  /** ألفاظ خادشة */
  sexual: [
    'شرموط', 'شرموطة', 'شراميط', 'قحبة', 'قحاب', 'عاهرة', 'عاهر', 'منيوك', 'منيوكة', 'متناك', 'متناكة', 'نيك', 'انيك', 'انيكك', 'طيز', 'طيزك', 'زبي', 'زبك',
    'كسك', 'سكس', 'سكسي', 'عرص', 'معرص', 'ديوث', 'لوطي', 'porn', 'sex', 'sexy', 'nudes', 'dick', 'pussy', 'whore', 'slut',
  ],
  /** تهديد */
  threat: [
    'راح اقتلك', 'رح اقتلك', 'هقتلك', 'حقتلك', 'ساقتلك', 'سوف اقتلك', 'والله لاقتلك', 'راح اذبحك', 'رح اذبحك', 'هدبحك', 'ساذبحك', 'راح اضربك', 'هضربك', 'ساضربك',
    'راح افضحك', 'رح افضحك', 'هفضحك', 'سافضحك', 'اعرف وين ساكن', 'بعرف وين ساكن', 'اعرف بيتك', 'kill you', 'kill yourself',
  ],
} as const satisfies Record<string, readonly string[]>;

export type ChatWordKind = keyof typeof CHAT_WORDS;

/** One spelling for the text and for the list: lower case, plain letters, single spaces. */
function plain(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{M}\p{Cf}\u0640]/gu, '') // tashkeel, invisible characters, tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/(\p{L})\1{2,}/gu, '$1') // كلللللب
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const PATTERNS = (Object.entries(CHAT_WORDS) as [ChatWordKind, readonly string[]][]).map(([kind, words]) => ({
  kind,
  // plain() leaves letters, digits and spaces: nothing to escape
  pattern: new RegExp(`(?:^| )[وف]?(?:${words.map(plain).join('|')})(?= |$)`, 'u'),
}));

/** The kind of the first listed word in the text, or null. */
export function chatWordKind(text: string): ChatWordKind | null {
  const s = plain(text);
  return PATTERNS.find((p) => p.pattern.test(s))?.kind ?? null;
}
