/**
 * Completion challenge admin enhancements:
 *   - normalizeCompletionOptions (string[] & object[] normalization for startEdit/handleSave)
 *   - parseCompletionSurahAndJuz (surah & juz extraction + category formatting)
 *   - splitAyahAtWordIndex (interactive word-level splitter)
 *   - generateSmartCompletionDistractors (3 real Quranic endings matching word count & fāṣilah)
 *   - api/challenges.ts POST/PUT explicit surah & juz persistence and GET mapping
 *
 * Run:
 *   node --import tsx --experimental-test-module-mocks --test tests/completion-admin.test.ts
 */
import { describe, test, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCompletionOptions,
  parseCompletionSurahAndJuz,
  splitAyahAtWordIndex,
  suggestSmartAyahSplitIndex,
  matchesStrictOpeningWord,
  generateSmartCompletionDistractors,
  generateTieredCompletionDistractors,
} from '../src/services/completionHelpers.ts';
import {
  searchGroupedAyahsByStart,
  searchGroupedAyahs,
  findAyahsMatchingPrefix,
  formsValidQuranPrefix,
} from '../src/services/QuranRepository.ts';
import { getAlabbadMutashabihatGroups } from '../src/services/mutashabihatIndex.ts';
import { completionOptionKey } from '../src/services/challengeGenerator.ts';
import { superNormalizeArabic } from '../src/utils/challengeHelpers.ts';
import { isChosenOptionCorrect } from '../api/_lib/optionMatch.ts';
import { judgeChoice } from '../api/_lib/answerJudge.ts';

describe('completionHelpers', () => {
  test('normalizeCompletionOptions converts object options into string[] and resolves correctIndex/text', () => {
    const res = normalizeCompletionOptions(
      [
        { text: 'خيار أول', isCorrect: false },
        { text: 'غَفُورٌ رَّحِيمٌ', isCorrect: true },
        { text: 'خيار ثالث', isCorrect: false },
        { text: 'خيار رابع', isCorrect: false },
      ],
      'غَفُورٌ رَّحِيمٌ'
    );
    assert.deepEqual(res.options, ['خيار أول', 'غَفُورٌ رَّحِيمٌ', 'خيار ثالث', 'خيار رابع']);
    assert.equal(res.correctIndex, 1);
    assert.equal(res.correctText, 'غَفُورٌ رَّحِيمٌ');
  });

  test('normalizeCompletionOptions resolves plain string[] and missing correctText fallback', () => {
    const res = normalizeCompletionOptions(['الصلاة', 'الزكاة', 'الصيام', 'الحج'], 'الزَّكَاةَ');
    assert.deepEqual(res.options, ['الصلاة', 'الزكاة', 'الصيام', 'الحج']);
    assert.equal(res.correctIndex, 1);
    assert.equal(res.correctText, 'الزكاة');
  });

  test('parseCompletionSurahAndJuz extracts surah and juz from category or fallbacks', () => {
    assert.deepEqual(parseCompletionSurahAndJuz('سورة البقرة - الجزء الثاني'), {
      surah: 'البقرة',
      juz: 2,
      category: 'سورة البقرة - الجزء الثاني',
    });
    assert.deepEqual(parseCompletionSurahAndJuz('', 'سورة الكهف', 15), {
      surah: 'الكهف',
      juz: 15,
      category: 'سورة الكهف - الجزء الخامس عشر',
    });
  });

  test('splitAyahAtWordIndex splits ayah cleanly and clamps boundaries', () => {
    const ayah = 'يَا أَيُّهَا الَّذِينَ آمَنُوا اتَّقُوا اللَّهَ وَقُولُوا قَوْلًا سَدِيدًا';
    const mid = splitAyahAtWordIndex(ayah, 5);
    assert.equal(mid.splitIndex, 5);
    assert.equal(mid.keyword, 'يَا أَيُّهَا الَّذِينَ آمَنُوا اتَّقُوا ...');
    assert.equal(mid.correctText, 'اللَّهَ وَقُولُوا قَوْلًا سَدِيدًا');

    const clampedLow = splitAyahAtWordIndex(ayah, 0);
    assert.equal(clampedLow.splitIndex, 1);
    const clampedHigh = splitAyahAtWordIndex(ayah, 99);
    assert.equal(clampedHigh.splitIndex, mid.words.length - 1);
  });

  test('searchGroupedAyahsByStart includes surahId and juz on occurrences', () => {
    const hits = searchGroupedAyahsByStart('الحمد لله');
    assert.ok(hits.length > 0);
    const first = hits[0].occurrences[0];
    assert.equal(first.surah, 'الفاتحة');
    assert.equal(first.surahId, 1);
    assert.equal(first.juz, 1);
  });

  test('searchGroupedAyahs finds middle-of-verse phrases and Uthmani dagger alifs', () => {
    const hits = searchGroupedAyahs('رب العالمين');
    assert.ok(hits.length > 0);
    assert.ok(hits.some((h) => h.occurrences.some((o) => o.surah === 'الفاتحة' && o.verseNumber === 2)));

    const rahmanHits = searchGroupedAyahs('الرحمن الرحيم');
    assert.ok(rahmanHits.length > 0);
    assert.ok(rahmanHits.some((h) => h.occurrences.some((o) => o.surah === 'الفاتحة' && o.verseNumber === 3)));

    const salahHits = searchGroupedAyahs('أقيموا الصلاة');
    assert.ok(salahHits.length > 0);

    const startsFirst = searchGroupedAyahs('قل هو الله');
    assert.ok(startsFirst.length > 0);
    assert.equal(startsFirst[0].occurrences[0].surah, 'الإخلاص');
    assert.equal(startsFirst[0].occurrences[0].verseNumber, 1);

    const maHits = searchGroupedAyahs('ما ودعك');
    assert.ok(maHits.length > 0);
    assert.equal(maHits[0].occurrences[0].surah, 'الضحى');
  });

  test('generateSmartCompletionDistractors produces 3 non-overlapping Quranic endings matching answer', () => {
    const correct = 'وَهُوَ الْعَلِيمُ الْحَكِيمُ';
    const d1 = generateSmartCompletionDistractors(correct, [], 3);
    assert.equal(d1.length, 3);

    const answerKey = completionOptionKey(correct);
    const keys = d1.map((d) => completionOptionKey(d));
    assert.equal(new Set(keys).size, 3, 'distractors must be unique');
    for (const k of keys) {
      assert.notEqual(k, answerKey);
      assert.ok(!k.includes(answerKey) && !answerKey.includes(k));
    }

    // Compatible with optionMatch and server judgeChoice
    const options = [
      { text: correct, isCorrect: true },
      ...d1.map((t) => ({ text: t, isCorrect: false })),
    ];
    assert.equal(isChosenOptionCorrect(options, options[0], correct), true);
    assert.equal(isChosenOptionCorrect(options, options[1], correct), false);
    assert.equal(judgeChoice({ type: 'COMPLETION', options, correctText: correct }, correct), true);
    assert.equal(judgeChoice({ type: 'COMPLETION', options, correctText: correct }, d1[0]), false);

    // Passing existing distractors yields fresh alternatives
    const d2 = generateSmartCompletionDistractors(correct, d1, 3);
    assert.equal(d2.length, 3);
    assert.ok(d2.some((x) => !d1.includes(x)), 'regenerating should vary suggestions');
  });

  test('Anti-Ambiguity Rule & Tier 1 Mutashabihat: blocks valid sibling completions when keyword matches both', () => {
    const alabbadGroups = getAlabbadMutashabihatGroups();
    assert.ok(alabbadGroups.length > 20, 'should parse mutashabihat groups from alabbadBook');

    // Al-Baqarah 48 vs 123 share the exact beginning:
    // "وَٱتَّقُواْ يَوۡمٗا لَّا تَجۡزِي نَفۡسٌ عَن نَّفۡسٖ شَيۡـٔٗا وَلَا يُقۡبَلُ مِنۡهَا"
    const sharedKw = 'وَاتَّقُوا يَوْمًا لَا تَجْزِي نَفْسٌ عَنْ نَفْسٍ شَيْئًا وَلَا يُقْبَلُ مِنْهَا ...';
    const prefixHits = findAyahsMatchingPrefix(sharedKw);
    assert.ok(prefixHits.length >= 2, `should detect shared prefix between Baqarah 48 and 123, got ${prefixHits.length}`);
    assert.equal(formsValidQuranPrefix(sharedKw, 'عَدْلٌ وَلَا تَنفَعُهَا شَفَاعَةٌ'), true);
    assert.equal(formsValidQuranPrefix(sharedKw, 'فِدْيَةٌ وَلَا تَنْفَعُهَا نُصْرَةٌ'), false);

    // Generator MUST exclude Al-Baqarah 123's valid continuation so there are never two valid answers
    const res1 = generateTieredCompletionDistractors({
      keyword: sharedKw,
      correctText: 'شَفَاعَةٌ وَلَا يُؤْخَذُ مِنْهَا عَدْلٌ وَلَا هُمْ يُنصَرُونَ',
      selectedAyahMeta: { surah: 'البقرة', surahId: 2, verseNumber: 48 },
      count: 3,
    });
    assert.equal(res1.length, 3);
    assert.ok(
      res1.every((d) => !formsValidQuranPrefix(sharedKw, d.text)),
      `must exclude any distractor forming a valid verse with keyword, got ${JSON.stringify(res1)}`
    );

    // When keyword differs (Al-An'am 11 has "ثُمَّ" vs An-Naml 69 "فَ"), Tier 1 extracts sibling safely
    const uniqueKw = 'قُلۡ سِيرُواْ فِي ٱلۡأَرۡضِ ثُمَّ ٱنظُرُواْ كَيۡفَ كَانَ ...';
    const res2 = generateTieredCompletionDistractors({
      keyword: uniqueKw,
      correctText: 'عَٰقِبَةُ ٱلۡمُكَذِّبِينَ',
      selectedAyahMeta: { surah: 'الأنعام', surahId: 6, verseNumber: 11 },
      count: 3,
    });
    assert.equal(res2.length, 3);
    assert.ok(
      res2.some((d) => d.source === 'mutashabihat' && completionOptionKey(d.text).includes(completionOptionKey('المجرمين'))),
      `expected different-start sibling from defaultChallenges, got ${JSON.stringify(res2)}`
    );
    assert.ok(res2.every((d) => !formsValidQuranPrefix(uniqueKw, d.text)));
  });

  test('3-tier generator Tier 2 & Tier 3: template matching, coordinated verb swap, diacritics & uniqueness', () => {
    // Tier 2: Quran template starting with "إِنَّ اللَّهَ"
    const t2 = generateTieredCompletionDistractors({
      keyword: 'فَإِذَا أَمِنتُمْ فَاذْكُرُوا اللَّهَ ...',
      correctText: 'إِنَّ اللَّهَ غَفُورٌ رَّحِيمٌ',
      count: 3,
    });
    assert.equal(t2.length, 3);
    assert.ok(
      t2.some((d) => d.source === 'quran_template' || d.source === 'mutashabihat'),
      `expected real Quranic template match, got ${JSON.stringify(t2)}`
    );

    // Tier 3: Unvocalized input keeps unvocalized mutations & swaps/reorders cleanly
    const t3 = generateTieredCompletionDistractors({
      keyword: 'يا أيها الذين آمنوا لا تقولوا راعنا ...',
      correctText: 'انظرنا واسمعوا وللكافرين عذاب أليم',
      count: 3,
    });
    assert.equal(t3.length, 3);
    for (const d of t3) {
      assert.notEqual(superNormalizeArabic(d.text), superNormalizeArabic('انظرنا واسمعوا وللكافرين عذاب أليم'));
      if (d.source === 'smart_mutation') {
        assert.equal(/[\u064B-\u065F\u0670]/.test(d.text), false, `should match unvocalized style: ${d.text}`);
      }
    }
  });

  test('Mandatory Grammatical & Anchor Match + Smart Ayah Splitter boundaries (Al-Imran 98)', () => {
    // Strict opening word matching checks
    assert.equal(matchesStrictOpeningWord('ٱللَّهِۗ وَمَا ٱللَّهُ', 'اللَّهِ وَاللَّهُ شَهِيدٌ'), true);
    assert.equal(matchesStrictOpeningWord('ٱللَّهُ نُورُ ٱلسَّمَٰوَٰتِ', 'اللَّهِ وَاللَّهُ شَهِيدٌ'), false);
    assert.equal(matchesStrictOpeningWord('وَٱللَّهُ بِمَا تَعۡمَلُونَ', 'اللَّهِ وَاللَّهُ شَهِيدٌ'), false);
    assert.equal(matchesStrictOpeningWord('أَنَّ ٱللَّهَ غَفُورٞ', 'إِنَّ اللَّهَ غَفُورٌ رَّحِيمٌ'), false);
    assert.equal(matchesStrictOpeningWord('إِنَّ ٱللَّهَ غَفُورٞ', 'إِنَّ اللَّهَ غَفُورٌ رَّحِيمٌ'), true);

    // Even when manually cut right before "اللَّهِ" after "بِآيَاتِ", all distractors must start with "اللَّهِ"
    const kwBeforeAllah = 'قُلْ يَا أَهْلَ الْكِتَابِ لِمَ تَكْفُرُونَ بِآيَاتِ ...';
    const corrFromAllah = 'اللَّهِ وَاللَّهُ شَهِيدٌ عَلَى مَا تَعْمَلُونَ';
    const anchored = generateTieredCompletionDistractors({
      keyword: kwBeforeAllah,
      correctText: corrFromAllah,
      selectedAyahMeta: { surah: 'آل عمران', surahId: 3, verseNumber: 98 },
      count: 3,
    });
    assert.equal(anchored.length, 3);
    for (const d of anchored) {
      assert.equal(
        matchesStrictOpeningWord(d.text, corrFromAllah, kwBeforeAllah),
        true,
        `distractor must start grammatically with اللَّهِ, got: ${d.text}`
      );
      assert.equal(formsValidQuranPrefix(kwBeforeAllah, d.text), false);
    }

    // Smart Ayah Splitter avoids cutting inside "بِآيَاتِ | اللَّهِ" and picks the clause boundary after اللَّهِ
    const alImran98 = 'قُلۡ يَـٰٓأَهۡلَ ٱلۡكِتَٰبِ لِمَ تَكۡفُرُونَ بِـَٔايَٰتِ ٱللَّهِ وَٱللَّهُ شَهِيدٌ عَلَىٰ مَا تَعۡمَلُونَ';
    const smartIdx = suggestSmartAyahSplitIndex(alImran98);
    const splitRes = splitAyahAtWordIndex(alImran98, smartIdx);
    assert.equal(smartIdx, 7);
    assert.ok(splitRes.keyword.includes('بِـَٔايَٰتِ ٱللَّهِ'));
    assert.ok(splitRes.correctText.startsWith('وَٱللَّهُ'));
  });
});

describe('api/challenges.ts surah & juz persistence', () => {
  type Row = Record<string, any>;
  const rows: Row[] = [];
  let nextId = 10;

  class MockQuery {
    private filters: ((r: Row) => boolean)[] = [];
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    private payload: any = null;
    constructor(private table: string) {}
    select() { return this; }
    eq(col: string, val: any) { this.filters.push((r) => String(r[col]) === String(val)); return this; }
    not() { return this; }
    order() { return this; }
    limit() { return this; }
    insert(data: any) { this.op = 'insert'; this.payload = data; return this; }
    update(data: any) { this.op = 'update'; this.payload = data; return this; }
    delete() { this.op = 'delete'; return this; }
    private exec() {
      if (this.table === 'system_settings') return { data: [], error: null };
      if (this.op === 'insert') {
        const row = { id: ++nextId, ...this.payload };
        rows.push(row);
        return { data: [row], error: null };
      }
      if (this.op === 'update') {
        const matched = rows.filter((r) => this.filters.every((f) => f(r)));
        matched.forEach((r) => Object.assign(r, this.payload));
        return { data: matched, error: null };
      }
      const matched = rows.filter((r) => this.filters.every((f) => f(r)));
      return { data: matched, error: null };
    }
    single() {
      const r = this.exec();
      return Promise.resolve({ data: r.data[0] || null, error: null });
    }
    maybeSingle() {
      const r = this.exec();
      return Promise.resolve({ data: r.data[0] || null, error: null });
    }
    then(resolve: any, reject: any) {
      return Promise.resolve(this.exec()).then(resolve, reject);
    }
  }

  let handler: any;
  before(async () => {
    mock.module('../api/_lib/supabaseAdmin.js', {
      namedExports: {
        supabaseAdmin: { from: (t: string) => new MockQuery(t) },
      },
    });
    mock.module('../api/_lib/adminAuth.js', {
      namedExports: {
        authenticateAdminRequest: async () => ({
          ok: true,
          admin: { id: 1, name: 'Test Founder', username: 'test-founder', role: 'FOUNDER' },
        }),
      },
    });
    mock.module('../api/_lib/adminActivity.js', {
      namedExports: {
        logAdminActivity: async () => {},
        formatActorPhrase: () => 'المؤسس',
        challengeTypeArabic: () => 'تكملة الآية',
      },
    });
    handler = (await import('../api/challenges.ts')).default;
  });

  beforeEach(() => {
    rows.length = 0;
  });

  const makeRes = () => {
    const out: { statusCode: number; body: any } = { statusCode: 200, body: null };
    return {
      out,
      status(code: number) { out.statusCode = code; return this; },
      json(data: any) { out.body = data; return this; },
    };
  };

  test('POST and PUT store explicit surah and juz columns and GET maps category fallback', async () => {
    const postRes = makeRes();
    await handler(
      {
        method: 'POST',
        query: {},
        body: {
          keyword: 'إِنَّ اللَّهَ يَأْمُرُ بِالْعَدْلِ ...',
          verses: [],
          category: 'سورة النحل - الجزء الرابع عشر',
          level: 'medium',
          type: 'COMPLETION',
          options: [
            { text: 'وَالْإِحْسَانِ', isCorrect: true },
            { text: 'والتقوى', isCorrect: false },
            { text: 'والصبر', isCorrect: false },
            { text: 'والشكر', isCorrect: false },
          ],
          correctText: 'وَالْإِحْسَانِ',
          surah: 'سورة النحل',
          juz: 14,
        },
      } as any,
      postRes as any
    );

    assert.equal(postRes.out.statusCode, 201);
    assert.equal(postRes.out.body.surah, 'النحل');
    assert.equal(postRes.out.body.juz, 14);

    const createdId = postRes.out.body.id;
    const putRes = makeRes();
    await handler(
      {
        method: 'PUT',
        query: { id: String(createdId) },
        body: {
          category: '',
          surah: 'الإسراء',
          juz: 15,
        },
      } as any,
      putRes as any
    );

    assert.equal(putRes.out.statusCode, 200);
    assert.equal(putRes.out.body.surah, 'الإسراء');
    assert.equal(putRes.out.body.juz, 15);

    const getRes = makeRes();
    await handler({ method: 'GET', query: { type: 'COMPLETION' } } as any, getRes as any);
    assert.equal(getRes.out.statusCode, 200);
    assert.equal(getRes.out.body[0].category, 'سورة الإسراء - الجزء 15');
  });
});
