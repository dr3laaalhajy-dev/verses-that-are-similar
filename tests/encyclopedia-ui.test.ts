import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('Encyclopedia UI redesign', () => {
  const src = read('src/components/Encyclopedia.tsx');
  const css = read('src/index.css');

  it('renders required content type as a <select> dropdown with all 6 options', () => {
    assert.match(src, /<label[\s\S]*htmlFor="encyclopedia-content-type"[\s\S]*نوع المحتوى المطلوب/);
    assert.match(src, /<select[\s\S]*id="encyclopedia-content-type"[\s\S]*SECTION_OPTIONS\.map/);
    for (const label of [
      'المتشابهات القرآنية',
      'التفاسير المعتمدة',
      'معاني الكلمات',
      'إعراب الآيات',
      'القراءات القرآنية',
      'أسباب النزول',
    ]) {
      assert.ok(src.includes(label), `missing option: ${label}`);
    }
  });

  it('styles the content-type select via progressive @supports (appearance: base-select)', () => {
    assert.match(css, /@supports \(appearance: base-select\)/);
    assert.match(css, /\.encyclopedia-select::picker\(select\)/);
    assert.match(css, /\.encyclopedia-select option::checkmark/);
  });

  it('enhances Surah selection, keeps ayah only for tafsir, fits card width on mobile/desktop, and locks outer scroll', () => {
    const layout = read('src/components/layout/MainLayout.tsx');
    assert.match(src, /id="encyclopedia-surah-trigger"/);
    assert.match(src, /aria-haspopup="listbox"/);
    assert.match(src, /normalizeArabicText/);
    assert.match(src, /السورة السابقة/);
    assert.match(src, /السورة التالية/);
    assert.match(src, /surahRevelationLabel/);
    assert.match(src, /formatAyahCount/);
    assert.doesNotMatch(src, /تفاصيل السورة والآية المختارة/);
    assert.match(src, /activeType === 'tafsir' && currentVerse\?\.text/);
    assert.doesNotMatch(src, /aria-label="نص الآية للتفسير"[\s\S]{0,120}max-h-/);
    assert.match(src, /source === 'quranpedia-embed' &&/);
    assert.match(src, /scrolling="auto"/);
    assert.match(src, /width="100%"/);
    assert.match(src, /minWidth: '100%'/);
    assert.match(src, /flex-1 min-h-0 w-full overflow-y-auto/);
    assert.doesNotMatch(src, /min-h-screen overflow-y-auto/);
    assert.doesNotMatch(src, /rounded-\[20px\] border overflow-hidden/);
    assert.match(src, /max-w-5xl mx-auto px-3 sm:px-6[\s\S]*<iframe/);
    assert.match(layout, /isEncyclopediaViewport[\s\S]*h-\[100dvh\] max-h-\[100dvh\] w-full flex flex-col overflow-hidden/);
    assert.match(src, /QuranPedia/);
  });

  it('uses crisp UI colors, transparent app background, uniform Hadith clamping, and avoids emojis', () => {
    const hadith = read('src/pages/HadithPage.tsx');
    assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}]/u);
    assert.doesNotMatch(src, /bg-\[#030712\]/);
    assert.match(src, /#faf8f2/);
    assert.match(src, /#e7e0cc/);
    assert.doesNotMatch(hadith, /\bblock\b[^\n"]*line-clamp-2/);
    assert.match(hadith, /h-\[84px\][\s\S]*line-clamp-2 leading-5 h-10 overflow-hidden/);
  });
});
