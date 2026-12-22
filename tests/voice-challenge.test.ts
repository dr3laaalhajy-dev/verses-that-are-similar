/**
 * Audio challenge: matching of the recited words with the cards, and the microphone that restarts
 * by itself. Heard texts are made up; no microphone, no browser.
 *   node --import tsx --test tests/voice-challenge.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VoiceRound, type SpeechSegment, type VoiceVerse } from '../src/lib/voiceMatcher';
import { foldHeard, isTypo, voiceWord } from '../src/lib/voiceWords';
import { MAX_FAILURES, RESTART_MS, createSpeechSession, type Speech } from '../src/lib/speechSession';
import { clearRejected, devVoiceLogger, latestRejected, onRejectedChange, rejectedWords } from '../src/lib/voiceDevLog';

const final = (...texts: string[]): SpeechSegment[] => texts.map((text) => ({ text, isFinal: true }));
const interim = (text: string): SpeechSegment[] => [{ text, isFinal: false }];

/** Says sentences one after the other in one session, as final results; returns the opened cards. */
function say(round: VoiceRound, ...texts: string[]): string[] {
  const opened: string[] = [];
  texts.forEach((_, i) => opened.push(...round.hear(1, final(...texts.slice(0, i + 1)))));
  return opened;
}
const missed = (round: VoiceRound, verse: VoiceVerse): string[] => {
  const words = verse.text.split(' ').filter(Boolean);
  return Object.entries(round.wordStates()[verse.id] || {}).filter(([, s]) => s === 'missed').map(([i]) => words[Number(i)]);
};
const shown = (round: VoiceRound, id: string): number[] => Object.keys(round.wordStates()[id] || {}).map(Number);

const FIL: VoiceVerse = { id: 'fil', text: 'أَلَمۡ تَرَ كَيۡفَ فَعَلَ رَبُّكَ بِأَصۡحَٰبِ ٱلۡفِيلِ' };
const AAD: VoiceVerse = { id: 'aad', text: 'أَلَمۡ تَرَ كَيۡفَ فَعَلَ رَبُّكَ بِعَادٍ' };
const NUH: VoiceVerse = {
  id: 'nuh',
  text: 'وَلَقَدۡ أَرۡسَلۡنَا نُوحًا إِلَىٰ قَوۡمِهِۦ فَلَبِثَ فِيهِمۡ أَلۡفَ سَنَةٍ إِلَّا خَمۡسِينَ عَامٗا',
};
const NUH_HUD: VoiceVerse = { id: 'nuh-hud', text: 'وَلَقَدۡ أَرۡسَلۡنَا نُوحًا إِلَىٰ قَوۡمِهِۦٓ إِنِّي لَكُمۡ نَذِيرٞ مُّبِينٌ' };
const MUSA: VoiceVerse = { id: 'musa', text: 'وَلَقَدۡ أَرۡسَلۡنَا مُوسَىٰ بِـَٔايَٰتِنَآ' };
const fil = (...more: VoiceVerse[]) => new VoiceRound('ألم تر كيف', [FIL, ...more]);
const nuh = (...more: VoiceVerse[]) => new VoiceRound('ولقد أرسلنا', [NUH, ...more]);

describe('reciting', () => {
  test('a right recitation opens the card with no red word', () => {
    const r = fil();
    assert.deepEqual(say(r, 'ألم تر كيف فعل ربك بأصحاب الفيل'), ['fil']);
    assert.deepEqual(missed(r, FIL), []);
  });

  test('the opening words are optional', () => {
    assert.deepEqual(say(fil(), 'فعل ربك بأصحاب الفيل'), ['fil']);
    assert.deepEqual(say(fil(), 'كيف فعل ربك بأصحاب الفيل'), ['fil']);
  });

  test('the word after the opening is also an opening word (4:136)', () => {
    const v = { id: 'v', text: 'يَٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُوٓاْ ءَامِنُواْ بِٱللَّهِ وَرَسُولِهِۦ' };
    const round = () => new VoiceRound('يا أيها الذين آمنوا', [v]);
    assert.deepEqual(say(round(), 'آمنوا بالله ورسوله'), ['v']);
    assert.deepEqual(say(round(), 'يا أيها الذين آمنوا آمنوا بالله ورسوله'), ['v']);
    assert.deepEqual(say(round(), 'يا أيها الذين آمنوا بالله ورسوله'), []);
  });

  test('only the recited words show on a hidden card', () => {
    const r = fil();
    say(r, 'فعل ربك');
    assert.deepEqual(shown(r, 'fil'), [3, 4]);
    assert.deepEqual(missed(r, FIL), []);
  });
});

describe('stumbling, then saying it again', () => {
  test('a wrong word, then going on from it: open, that word is red', () => {
    const r = fil();
    assert.deepEqual(say(r, 'ألم تر كيف فعل ربنا ربك بأصحاب الفيل'), ['fil']);
    assert.deepEqual(missed(r, FIL), ['رَبُّكَ']);
  });

  test('a wrong word, then the verse from its beginning: open, that word is red', () => {
    for (const again of ['ألم تر كيف فعل ربك بأصحاب الفيل', 'فعل ربك بأصحاب الفيل']) {
      const r = fil();
      assert.deepEqual(say(r, 'ألم تر كيف فعل ربنا بأصحاب', again), ['fil'], again);
      assert.deepEqual(missed(r, FIL), ['رَبُّكَ']);
    }
  });

  test('no red while stumbling', () => {
    const r = fil();
    say(r, 'ألم تر كيف فعل ربنا');
    assert.ok(!Object.values(r.wordStates().fil || {}).includes('missed'));
  });

  test('a stumble on the very first word', () => {
    const r = nuh(MUSA);
    assert.deepEqual(say(r, 'ولقد أرسلنا نوح نوحا إلى قومه فلبث فيهم ألف سنة إلا خمسين عاما'), ['nuh']);
  });

  test('a repeated word is not a mistake', () => {
    const r = fil();
    assert.deepEqual(say(r, 'فعل ربك ربك بأصحاب بأصحاب الفيل'), ['fil']);
    assert.deepEqual(missed(r, FIL), []);
  });

  test('starting again never fills the missing word by coincidence', () => {
    // The awaited word (قال) is also an early word of the verse.
    const v = { id: 'v', text: 'قَالَ رَبِّ ٱغۡفِرۡ لِي ثُمَّ قَالَ رَبُّكَ ٱدۡخُلۡ' };
    const r = new VoiceRound('آية أخرى', [v]);
    assert.deepEqual(say(r, 'قال رب اغفر لي ثم كان', 'قال رب اغفر لي ثم', 'ربك ادخل'), []);
    assert.deepEqual(say(r, 'قال رب اغفر لي ثم كان', 'قال رب اغفر لي ثم', 'ربك ادخل', 'قال ربك ادخل'), ['v']);
  });
});

describe('a skipped word', () => {
  test('what follows it does not count; it is needed, then the rest in order', () => {
    const r = fil();
    assert.deepEqual(say(r, 'ألم تر كيف فعل بأصحاب الفيل'), []);
    assert.deepEqual(shown(r, 'fil'), [0, 1, 2, 3]);
    assert.deepEqual(say(r, 'ألم تر كيف فعل بأصحاب الفيل', 'ربك'), []);
    assert.deepEqual(say(r, 'ألم تر كيف فعل بأصحاب الفيل', 'ربك', 'أصحاب الفيل'.replace('أ', 'بأ')), ['fil']);
    assert.deepEqual(missed(r, FIL), ['رَبُّكَ']);
  });

  test('«فلبث ألف سنة» without «فيهم» does not open the card', () => {
    const r = nuh();
    assert.deepEqual(say(r, 'ولقد أرسلنا نوحا إلى قومه فلبث ألف سنة إلا خمسين عاما'), []);
    assert.deepEqual(r.hear(2, final('فيهم ألف سنة إلا خمسين عاما')), ['nuh']);
    assert.deepEqual(missed(r, NUH), ['فِيهِمۡ']);
  });

  test('any one word left out keeps the card closed', () => {
    const words = 'نوحا إلى قومه فلبث فيهم ألف سنة إلا خمسين عاما'.split(' ');
    words.forEach((w, i) => {
      assert.deepEqual(say(nuh(), 'ولقد أرسلنا ' + words.filter((_, k) => k !== i).join(' ')), [], `without ${w}`);
    });
  });
});

describe('spelling', () => {
  const reads = (quran: string, heard: string) =>
    say(new VoiceRound('بداية', [{ id: 'v', text: quran }]), heard).length === 1;

  test('Quranic script against everyday spelling', () => {
    for (const [quran, heard] of [
      ['ٱلصَّلَوٰةَ', 'الصلاة'], ['ٱلصَّلَوٰةَ', 'الصلوة'], ['ٱلرَّحۡمَٰنِ', 'الرحمن'], ['ٱلرَّحۡمَٰنِ', 'الرحمان'],
      ['الرحمن', 'الرحمان'], ['ٱلۡكِتَٰبُ', 'الكتاب'], ['ٱلسَّمَٰوَٰتِ', 'السماوات'], ['ٱلسَّمَٰوَٰتِ', 'السموات'],
      ['هَٰذَا', 'هذا'], ['ذَٰلِكَ', 'ذلك'], ['أُوْلَٰٓئِكَ', 'أولئك'], ['هَٰٓؤُلَآءِ', 'هؤلاء'], ['شَيۡءٖ', 'شيء'], ['شَىْءٍ', 'شيء'],
      ['ءَامَنُواْ', 'آمنوا'], ['ٱلَّيۡلَ', 'الليل'], ['إِبۡرَٰهِـۧمَ', 'إبراهيم'], ['ٱلۡأٓخِرَةُ', 'الآخرة'], ['ٱلۡمُؤۡمِنُونَ', 'المومنون'],
      ['هَدَىٰنَا', 'هدانا'], ['رَءَا', 'رأى'], ['دَاوُۥدَ', 'داوود'], ['يُحۡيِۦ', 'يحيي'], ['نِعۡمَتَ', 'نعمة'], ['سَنَةٖ', 'سنه'],
      ['يَٰٓأَيُّهَا', 'يا أيها'], ['يَٰبَنِيٓ', 'يا بني'], ['وَٱلَّذِينَ', 'و الذين'], ['الٓمٓ', 'ألف لام ميم'], ['أَلۡفَ', '١٠٠٠'],
      ['ٱلۡأَرۡضِ ۚ', 'الأرض'], ['سَوَآءٌ عَلَيۡهِمۡ', 'سواء عليهم'], ['إِنَّ مَا', 'إنما'],
    ]) assert.ok(reads(quran, heard), `${quran} <- ${heard}`);
  });

  test('one wrong letter inside a long word is forgiven', () => {
    assert.ok(reads('ٱلۡمُسۡتَقِيمَ', 'المستكيم'));
    assert.ok(reads('بِأَصۡحَٰبِ', 'باسحاب'));
  });

  test('refused: words that similar verses differ by', () => {
    for (const [quran, heard] of [
      ['مَا', 'من'], ['مِن', 'ما'], ['لَن', 'لم'], ['لَمۡ', 'لن'], ['لَا', 'لم'], ['قَالَ', 'قل'], ['قُلۡ', 'قال'], ['قَٰلَ', 'قل'],
      ['يَأۡتِيهِمۡ', 'تأتيهم'], ['تَأۡتِيهِمۡ', 'يأتيهم'], ['يَعۡلَمُونَ', 'تعلمون'], ['يَعۡمَلُونَ', 'يعلمون'],
      ['فَسَيَعۡلَمُونَ', 'وسيعلمون'], ['وَيَعۡلَمُونَ', 'وتعلمون'], ['فَأُوْلَٰٓئِكَ', 'أولئك'], ['أُوْلَٰٓئِكَ', 'فأولئك'],
      ['عَلَيۡكُمۡ', 'عليك'], ['عَلَيۡكُمۡ', 'عليهم'], ['وَٱلصَّٰبِـُٔونَ', 'والصابئين'], ['رَبُّكُمۡ', 'ربك'], ['جَآءَتۡكُم', 'جاءكم'], ['سَيَعۡلَمُونَ', 'ستعلمون'], ['ٱلَّذِينَ', 'الذي'],
      ['يَقُولُونَ', 'ليقولن'],
    ]) assert.ok(!reads(quran, heard), `${quran} <- ${heard}`);
  });

  test('a word of another card is never taken as a typo', () => {
    const a = { id: 'a', text: 'لَا بِظَلَّٰمٖ لِّلۡعَبِيدِ' };
    const b = { id: 'b', text: 'لَا بِظُلۡمٖ لِّلۡعِبَادِ' };
    assert.deepEqual(say(new VoiceRound('لا', [a, b]), 'لا بظلم للعباد'), ['b']);
    assert.deepEqual(say(new VoiceRound('لا', [a, b]), 'لا بظلام للعبيد'), ['a']);
  });

  test('the shared normalizer is not used: it merges ما and من', () => {
    assert.notEqual(foldHeard('ما'), foldHeard('من'));
    assert.doesNotMatch(readFileSync(new URL('../src/lib/voiceWords.ts', import.meta.url), 'utf8'), /import .*arabic/i);
    assert.equal(voiceWord('ۚ', 0), null);
  });
});

describe('cards that begin alike', () => {
  test('nothing shows or opens before the first word of one card only', () => {
    const r = fil(AAD);
    assert.deepEqual(say(r, 'ألم تر كيف فعل ربك'), []);
    assert.deepEqual(r.wordStates(), {});
    assert.deepEqual(say(r, 'ألم تر كيف فعل ربك', 'بعاد'), ['aad']);
    assert.deepEqual(shown(r, 'fil'), []);
  });

  test('a long shared beginning: each opens on its own recitation', () => {
    const r = nuh(NUH_HUD, MUSA);
    const texts = ['ولقد أرسلنا نوحا إلى قومه إني لكم نذير مبين', 'ولقد أرسلنا نوحا إلى قومه فلبث فيهم ألف سنة إلا خمسين عاما'];
    assert.deepEqual(say(r, ...texts), ['nuh-hud', 'nuh']);
    assert.deepEqual(missed(r, NUH), []);
    assert.deepEqual(missed(r, NUH_HUD), []);
  });

  test('a stumble in the shared part, then the right words', () => {
    const r = nuh(NUH_HUD);
    assert.deepEqual(say(r, 'ولقد أرسلنا نوحا على إلى قومه فلبث فيهم ألف سنة إلا خمسين عاما'), ['nuh']);
    assert.deepEqual(missed(r, NUH), ['إِلَىٰ']);
    assert.deepEqual(r.hear(2, final('ولقد أرسلنا نوحا إلى قومه إني لكم نذير مبين')), ['nuh-hud']);
    assert.deepEqual(missed(r, NUH_HUD), []);
  });

  test('a short card is not opened by the end of a longer one', () => {
    const long = { id: 'long', text: 'إِنَّ ٱللَّهَ بِمَا تَعۡمَلُونَ عَلِيمٞ' };
    const short = { id: 'short', text: 'إِنَّ ٱللَّهَ عَلِيمٞ' };
    const round = () => new VoiceRound('إن الله', [long, short]);
    assert.deepEqual(say(round(), 'إن الله بما تعملون عليم'), ['long']);
    assert.deepEqual(say(round(), 'إن الله لما تعملون عليم'), []);
    assert.deepEqual(say(round(), 'إن الله عليم'), ['short']);
  });

  test('a card that is the beginning of another waits for the next word', () => {
    const short = { id: 'short', text: 'إِنَّ ٱللَّهَ عَلِيمٞ' };
    const long = { id: 'long', text: 'إِنَّ ٱللَّهَ عَلِيمٌ حَكِيمٞ' };
    const round = () => new VoiceRound('إن الله', [short, long]);
    assert.deepEqual(round().hear(1, interim('إن الله عليم')), []);
    assert.deepEqual(say(round(), 'إن الله عليم'), ['short']);
    assert.deepEqual(say(round(), 'إن الله عليم حكيم'), ['long']);
    assert.deepEqual(say(round(), 'إن الله عليم', 'إن الله عليم حكيم'), ['short', 'long']);
    assert.deepEqual(say(round(), 'إن الله عليم إن الله عليم حكيم'), ['short', 'long']);
  });

  test('stuck in one card, then another card: the first stays closed', () => {
    const r = fil(AAD);
    assert.deepEqual(say(r, 'ألم تر كيف فعل ربك بأصحاب', 'ألم تر كيف فعل ربك بعاد'), ['aad']);
    assert.deepEqual(missed(r, AAD), []);
    assert.deepEqual(r.hear(2, final('ألم تر كيف فعل ربك بأصحاب الفيل')), ['fil']);
  });
});

describe('two cards that begin alike, in one session (reported bug)', () => {
  const A = { id: 'a', text: 'نص تجريبي أول للتحدي ١' };
  const B = { id: 'b', text: 'نص تجريبي ثانٍ للتحدي ١' };
  // The keyword of the test data is not in its verses, so the cards have no opening words.
  const round = () => new VoiceRound('test-keyword-1', [A, B]);
  const a = 'نص تجريبي أول للتحدي ١';

  test('one after the other, as two results', () => {
    const r = round();
    assert.deepEqual(say(r, a, 'نص تجريبي ثانٍ للتحدي ١'), ['a', 'b']);
    assert.deepEqual(missed(r, B), []);
  });

  test('one after the other in one breath, growing word by word', () => {
    const r = round();
    const words = `${a} نص تجريبي ثانٍ للتحدي ١`.split(' ');
    const opened: string[] = [];
    words.forEach((_, i) => opened.push(...r.hear(1, interim(words.slice(0, i + 1).join(' ')))));
    opened.push(...r.hear(1, final(words.join(' '))));
    assert.deepEqual(opened, ['a', 'b']);
    assert.deepEqual(missed(r, B), []);
  });

  test('the second result sent again with the first one (Chrome on Android)', () => {
    assert.deepEqual(say(round(), a, `${a} نص تجريبي ثانٍ للتحدي ١`), ['a', 'b']);
  });

  test('tanween written as yaa, only for the words that end so', () => {
    assert.deepEqual(say(round(), a, 'نص تجريبي ثاني للتحدي ١'), ['a', 'b']);
    const reads = (quran: string, heard: string) => say(new VoiceRound('', [{ id: 'v', text: quran }]), heard).length === 1;
    for (const [quran, heard] of [['هَادٖ', 'هادي'], ['هَادٍ', 'هاد'], ['وَاقٖ', 'واقي'], ['بَاغٖ', 'باغي'], ['لَأٓتٖ', 'لآتي'], ['وَلَيَالٍ', 'وليالي']]) {
      assert.ok(reads(quran, heard), `${quran} <- ${heard}`);
    }
    for (const [quran, heard] of [['عَذَابٖ', 'عذابي'], ['قَوۡمٖ', 'قومي'], ['ٱلۡمُهۡتَدِ', 'المهتدي']]) {
      assert.ok(!reads(quran, heard), `${quran} <- ${heard}`);
    }
  });

  test('numbers: Indic digits, Western digits and words', () => {
    for (const forms of [['١', '1', 'واحد'], ['٢', '2', 'اثنين', 'اثنان'], ['٣', '3', 'ثلاثة'], ['١٠', '10', 'عشرة'], ['١١', '11', 'أحد عشر'], ['١٢', '12', 'اثنا عشر']]) {
      for (const card of forms) for (const heard of forms) {
        if (card.startsWith('اثن') && heard.startsWith('اثن')) continue; // different words when both are written out
        const r = new VoiceRound('', [{ id: 'v', text: `للتحدي ${card}` }]);
        assert.deepEqual(say(r, `للتحدي ${heard}`), ['v'], `${card} <- ${heard}`);
      }
    }
    const r = round();
    assert.deepEqual(say(r, 'نص تجريبي أول للتحدي'), [], 'the number is a word of the card');
    assert.deepEqual(say(new VoiceRound('', [{ id: 'v', text: 'للتحدي ١' }]), 'للتحدي ٢'), []);
    assert.equal(voiceWord('﴿١﴾', 0), null, 'a verse number is not recited');
    assert.equal(voiceWord('۝١', 0), null);
  });

  test('a word that is on no card does not lock the cards that are left', () => {
    const r = fil(AAD);
    assert.deepEqual(say(r, 'فعل ربك بأصحاب الفيل نعم فعل ربك بعاد'), ['fil', 'aad']);
    assert.deepEqual(say(fil(AAD), 'طيب فعل ربك بعاد'), ['aad']);
    assert.deepEqual(say(fil(AAD), 'فعل ربك بأصحاب الفيل', 'فعل ربك بأصحاب الفيل فعل ربك بعاد'), ['fil', 'aad']);
  });
});

describe('cards one after the other', () => {
  test('three in one breath: none lost, none counted twice', () => {
    const r = nuh(NUH_HUD, MUSA);
    const all = 'ولقد أرسلنا موسى بآياتنا ولقد أرسلنا نوحا إلى قومه إني لكم نذير مبين نوحا إلى قومه فلبث فيهم ألف سنة إلا خمسين عاما';
    const words = all.split(' ');
    const opened: string[] = [];
    for (let i = 1; i <= words.length; i++) opened.push(...r.hear(1, interim(words.slice(0, i).join(' '))));
    opened.push(...r.hear(1, final(all)), ...r.hear(1, final(all)));
    assert.deepEqual(opened, ['musa', 'nuh-hud', 'nuh']);
  });

  test('a new question ignores what was heard before it', () => {
    const r = fil();
    r.skipHeard(1, interim('فعل ربك بأصحاب'));
    assert.deepEqual(r.hear(1, final('فعل ربك بأصحاب الفيل')), []);
    assert.deepEqual(r.hear(1, final('فعل ربك بأصحاب الفيل', 'فعل ربك بأصحاب الفيل')), ['fil']);
  });
});

describe('text that changes before it is final', () => {
  test('no red word from it, and the pointer follows the final text', () => {
    const r = fil();
    r.hear(1, interim('فعل'));
    r.hear(1, interim('فعل رب'));
    r.hear(1, interim('فعل ربنا بأس'));
    assert.deepEqual(r.hear(1, interim('فعل ربك بأصحاب الفيل')), ['fil']);
    assert.deepEqual(r.hear(1, final('فعل ربك بأصحاب الفيل')), []);
    assert.deepEqual(missed(r, FIL), []);
  });

  test('a mistake in the same breath turns red once the text is final', () => {
    const r = fil();
    assert.deepEqual(r.hear(1, interim('فعل ربنا ربك بأصحاب الفيل')), ['fil']);
    assert.deepEqual(missed(r, FIL), []);
    r.hear(1, final('فعل ربنا ربك بأصحاب الفيل'));
    assert.deepEqual(missed(r, FIL), ['رَبُّكَ']);
  });

  test('an opened card stays open when the text changes', () => {
    const r = fil();
    assert.deepEqual(r.hear(1, interim('فعل ربك بأصحاب الفيل')), ['fil']);
    assert.deepEqual(r.hear(1, final('فعل ربك بأصحاب')), []);
    assert.ok(shown(r, 'fil').length === 7);
  });

  test('results sent again with the words before them (Chrome on Android)', () => {
    const r = fil();
    assert.deepEqual(r.hear(1, final('فعل', 'فعل ربك', 'فعل ربك بأصحاب', 'فعل ربك بأصحاب الفيل')), ['fil']);
    assert.deepEqual(missed(r, FIL), []);
  });
});

describe('the microphone restarts', () => {
  test('the card goes on where it was', () => {
    const r = fil(AAD);
    assert.deepEqual(r.hear(1, final('ألم تر كيف فعل ربك بأصحاب')), []);
    assert.deepEqual(r.hear(2, final('الفيل')), ['fil']);
  });

  function mic() {
    const made: any[] = [];
    const timers: { fn: () => void; ms: number }[] = [];
    const log = { speech: [] as Speech[], listening: [] as boolean[], stopped: [] as string[], clock: 0, failStart: false };
    const session = createSpeechSession({
      create: () => {
        const rec: any = { stopped: false, start() { if (log.failStart) throw new Error('InvalidStateError'); }, stop() { rec.stopped = true; } };
        made.push(rec);
        return rec;
      },
      onSpeech: (s) => log.speech.push(s),
      onListening: (on) => log.listening.push(on),
      onStopped: (why) => log.stopped.push(why),
      setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
      clearTimer: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
      now: () => log.clock,
    });
    const tick = () => { const t = timers.shift()!; t.fn(); return t.ms; };
    const result = (text: string) => ({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    return { session, made, timers, log, tick, result, last: () => made[made.length - 1] };
  }

  test('after the device ends the session, as long as the player keeps it on', () => {
    const m = mic();
    m.session.start();
    m.last().onresult(m.result('فعل'));
    m.last().onend();
    assert.deepEqual(m.log.listening, [true], 'the switch does not flicker');
    assert.equal(m.tick(), RESTART_MS);
    assert.equal(m.made.length, 2);
    m.last().onresult(m.result('ربك'));
    assert.deepEqual(m.log.speech.map((s) => s.session), [1, 2]);
    m.session.stop();
    assert.ok(m.last().stopped);
    m.last().onend();
    assert.equal(m.timers.length, 0);
    assert.deepEqual(m.log.listening, [true, false]);
  });

  test('a silent session restarts soon; sessions that fail at once wait longer, then stop', () => {
    const m = mic();
    m.session.start();
    m.log.clock = 6000;
    m.last().onerror({ error: 'no-speech' });
    m.last().onend();
    assert.equal(m.tick(), RESTART_MS);
    const waits: number[] = [];
    for (let i = 0; i < MAX_FAILURES; i++) { m.last().onend(); if (m.timers.length) waits.push(m.tick()); }
    assert.deepEqual(waits, [500, 1000, 2000, 4000, 8000]);
    assert.deepEqual(m.log.stopped, ['unavailable']);
    assert.equal(m.session.isWanted(), false);
  });

  test('a start that throws is tried again', () => {
    const m = mic();
    m.log.failStart = true;
    m.session.start();
    m.log.failStart = false;
    m.tick();
    assert.equal(m.made.length, 2);
    assert.equal(m.session.isWanted(), true);
  });

  test('permission refused: off, and no restart', () => {
    const m = mic();
    m.session.start();
    m.last().onerror({ error: 'not-allowed' });
    m.last().onend();
    assert.equal(m.timers.length, 0);
    assert.deepEqual(m.log.listening, [true, false]);
    assert.deepEqual(m.log.stopped, ['denied']);
  });

  test('app in the background: the microphone stops, and comes back with the app', () => {
    const m = mic();
    m.session.start();
    m.session.pause();
    assert.ok(m.last().stopped);
    m.last().onend();
    assert.equal(m.timers.length, 0);
    m.session.resume();
    assert.equal(m.made.length, 2);
    assert.deepEqual(m.log.listening, [true]);
  });
});

describe('development log', () => {
  test('pairs of single words, only in development', () => {
    assert.equal(devVoiceLogger(false), undefined);
    const onRejected = devVoiceLogger(true);
    const r = new VoiceRound('ألم تر كيف', [FIL], { onRejected });
    r.hear(1, interim('فعل ربنا'));
    assert.deepEqual(rejectedWords(), []);
    r.hear(1, final('فعل ربنا'));
    r.hear(1, final('فعل ربنا', 'ربك'));
    assert.deepEqual(rejectedWords(), [{ expected: 'رَبُّكَ', heard: 'ربنا', times: 1 }]);
    delete (globalThis as any).__voiceLog;
  });

  test('a word heard while no card waits is logged too; the panel is told of each change', () => {
    clearRejected();
    let calls = 0;
    const off = onRejectedChange(() => { calls++; });
    const r = new VoiceRound('ألم تر كيف', [FIL], { onRejected: devVoiceLogger(true) });
    r.hear(1, final('طيب'));
    assert.deepEqual(latestRejected(), [{ expected: '', heard: 'طيب', times: 1 }]);
    r.hear(1, final('طيب', 'فعل ربنا'));
    assert.deepEqual(latestRejected().map((p) => p.heard), ['ربنا', 'طيب']);
    assert.equal(calls, 2);
    off();
    clearRejected();
    assert.equal(calls, 2);
    delete (globalThis as any).__voiceLog;
  });

  test('nothing is sent or stored', () => {
    const src = ['voiceDevLog', 'voiceMatcher', 'voiceWords', 'speechSession']
      .map((f) => readFileSync(new URL(`../src/lib/${f}.ts`, import.meta.url), 'utf8')).join('\n');
    assert.doesNotMatch(src, /fetch\(|localStorage|sessionStorage|supabase|sendBeacon/);
  });
});

describe('app (wiring)', () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const ctx = read('src/contexts/AppContext.tsx');

  test('the heard text is not shown, and the points label with no effect is gone', () => {
    assert.doesNotMatch(read('src/pages/ChallengeGamePage.tsx'), /transcript/i);
    assert.doesNotMatch(read('src/components/challenge/VerseCard.tsx'), /يخصم/);
  });

  test('opening a card leaves the microphone alone; leaving the challenge turns it off', () => {
    const from = ctx.indexOf('const opened = round.hear(');
    assert.ok(from > 0);
    assert.doesNotMatch(ctx.slice(from, ctx.indexOf('}, [speech]);', from)), /stopListening|startListening/);
    assert.match(ctx, /if \(isListening && !isAudioQuestion\) stopListening\(\);/);
  });

  test('the logger is asked for in development only', () => {
    assert.match(read('src/components/challenge/AudioChallengeUI.tsx'), /\{import\.meta\.env\.DEV && <VoiceDevPanel \/>\}/);
    assert.match(ctx, /devVoiceLogger\(import\.meta\.env\.DEV\)/);
  });

  test('the level sets the number of cards only', () => {
    assert.doesNotMatch(ctx, /requiredFullRatio/);
    assert.match(ctx, /if \(difficulty === 'easy'\) limit = Math\.min\(3,/);
  });
});
