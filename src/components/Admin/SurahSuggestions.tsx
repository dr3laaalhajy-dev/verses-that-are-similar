/** "Surah name" questions from the mushaf itself: phrases found in several surahs, to look at and save. */
import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, EyeOff, Info, Loader2, Minus, Plus, Save, Search, X } from 'lucide-react';
import { ALL_QURAN_SURAHS, formatJuzsDescription, JUZ_NAMES_AR } from '../../services/JuzRepository';
import { availableSurah } from '../../services/storedQuestions';
import { questionsWord } from '../../services/completionBank';
import { LEVELS, MAX_IMPORT } from '../../services/completionDraft';
import {
  findPhrase, isSaved, moved, phraseProblem, phraseText, savedLast, savedTexts, searchPhrases, suggest, toSaveSurah,
  type Move, type Phrase, type SavedTexts,
} from '../../services/surahSuggestions';
import { CARD, GOLD, GREEN, INK, MUTED, RED } from './StatsCharts';

const LINE = 'border-[#e7e0cc] dark:border-regalGold-500/20';
const SOFT = `inline-flex items-center justify-center gap-1.5 px-3 min-h-10 rounded-xl border ${LINE} bg-[#faf8f2] dark:bg-obsidian-850 text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-default ${INK}`;
const MAIN = 'inline-flex items-center justify-center gap-2 px-5 min-h-11 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-default';
const FIELD = `w-full rounded-xl bg-white dark:bg-obsidian-900 border ${LINE} focus:border-[#065f46] outline-none ${INK}`;
const PAGE = 20;
const HIDDEN_KEY = 'matin_admin_hidden_surah_phrases';

const readHidden = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
};

const MOVES: [Move, string, typeof Plus][] = [
  ['before', 'كلمة قبلها', Plus], ['notFirst', 'أول كلمة', Minus], ['notLast', 'آخر كلمة', Minus], ['after', 'كلمة بعدها', Plus],
];

export function PhraseCard({ phrase, saved, chosen, saving, onChoose, onChange, onHide }: {
  phrase: Phrase; saved: SavedTexts; chosen: boolean; saving: boolean;
  onChoose: (on: boolean) => void; onChange: (next: Phrase) => void; onHide?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const text = phraseText(phrase);
  const { places, surahs, joined, otherVowels } = findPhrase(phrase);
  const done = isSaved(phrase, saved);
  const problem = phraseProblem(phrase, saved);
  const on = chosen && !problem;
  const juzs = [...new Set(places.map((p) => p.juz))].sort((a, b) => a - b);
  const notes = [
    joined.length && `في ${joined.join(' و')} جاءت متصلة بحرف قبلها مثل الواو، وهي من الجواب`,
    otherVowels.length && `التشكيل مختلف في ${otherVowels.join(' و')}. راجعها قبل الحفظ`,
    surahs.length === 1 && 'وردت في سورة واحدة',
  ].filter(Boolean) as string[];

  return (
    <li data-phrase={phrase.id} data-chosen={on || undefined}
      className={`rounded-2xl border p-3.5 space-y-3 min-w-0 bg-white dark:bg-obsidian-900 ${on ? 'border-[#065f46]/60 dark:border-holyEmerald-400/60' : LINE} ${done ? 'opacity-70' : ''}`}>
      <div className="flex items-start gap-2.5">
        <label className="flex-1 min-w-0 flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" checked={on} disabled={saving || Boolean(problem)} onChange={(e) => onChoose(e.target.checked)}
            aria-label={`حفظ: ${text}`} className="w-5 h-5 shrink-0 mt-2.5 accent-[#064e3b]" />
          <span className={`quran-text text-lg leading-loose break-words min-w-0 ${INK}`}>{text}</span>
        </label>
        {onHide && !done && (
          <button type="button" onClick={onHide} disabled={saving} aria-label={`إخفاء: ${text}`} className={`p-2.5 rounded-xl cursor-pointer disabled:opacity-50 ${MUTED}`}>
            <EyeOff className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div data-answer className={`p-3 rounded-xl text-xs font-bold leading-relaxed ${GREEN}`}>
        <p>الجواب: {surahs.length > 8 ? `${surahs.slice(0, 8).join('، ')}، وغيرها` : surahs.join('، ')}</p>
        <p className="opacity-80">{formatJuzsDescription(juzs)}</p>
      </div>

      {done
        ? <p data-already className={`flex items-center gap-2 p-2.5 rounded-xl text-xs font-bold ${GOLD}`}><CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />محفوظ من قبل</p>
        : problem && <p data-problem className={`flex items-start gap-2 p-2.5 rounded-xl text-xs font-bold leading-relaxed ${RED}`}><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />{problem}</p>}
      {!done && notes.map((n) => (
        <p key={n} data-note className={`flex items-start gap-2 p-2.5 rounded-xl text-xs font-bold leading-relaxed ${GOLD}`}><Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />{n}</p>
      ))}

      {editing && (
        <div role="group" aria-label="طول العبارة" className="grid grid-cols-2 gap-2">
          {MOVES.map(([move, label, Icon]) => (
            <button key={move} type="button" disabled={saving || moved(phrase, move) === phrase} onClick={() => onChange(moved(phrase, move))}
              aria-label={Icon === Plus ? `أضف ${label}` : `احذف ${label}`} className={SOFT}>
              <Icon className="w-4 h-4" aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setEditing(!editing)} aria-expanded={editing} className={SOFT}>طول العبارة</button>
        <div className="flex gap-1" role="group" aria-label="المستوى">
          {LEVELS.map(([id, label]) => (
            <button key={id} type="button" disabled={saving || done} aria-pressed={phrase.level === id} onClick={() => onChange({ ...phrase, level: id })}
              className={`px-3 min-h-10 rounded-xl text-xs font-bold cursor-pointer disabled:cursor-default ${phrase.level === id ? GREEN : MUTED}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </li>
  );
}

export default function SurahSuggestions({ challenges, token, onSaved, onClose }: {
  challenges: any[]; token: string | null; onSaved: () => void;
  /** `unsaved`: how many chosen here would be lost. */
  onClose: (unsaved: number) => void;
}) {
  const [juz, setJuz] = useState<number | null>(null);
  const [surahId, setSurahId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  /** The chosen ones by the id they were suggested with; and what was changed in a card. */
  const [chosen, setChosen] = useState<Map<string, Phrase>>(new Map());
  const [changed, setChanged] = useState<Record<string, Phrase>>({});
  const [hidden, setHidden] = useState<string[]>(readHidden);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const [refused, setRefused] = useState<{ where: string; reason: string }[]>([]);
  const answer = useRef<HTMLDivElement>(null);

  const saved = useMemo(() => savedTexts(challenges), [challenges]);
  const counts = useMemo(() => Array.from({ length: 30 }, (_, i) => availableSurah(challenges, { scopeMode: 'juz', selectedJuzs: [i + 1] }).length), [challenges]);
  const surahCounts = useMemo(() => new Map(ALL_QURAN_SURAHS.map((s) => [s.id, availableSurah(challenges, { scopeMode: 'surah', selectedSurahs: [s.name] }).length])), [challenges]);
  const searching = query.trim().length > 0;
  const placed = juz !== null || surahId !== null;
  const found = useMemo(() => {
    if (searching) return searchPhrases(query);
    return placed ? suggest({ juz, surahId }).map((s) => s.phrase) : [];
  }, [searching, query, placed, juz, surahId]);
  // Without `changed` in the list: a card does not jump away while its words are being changed
  const visible = useMemo(() => {
    const away = new Set(hidden);
    return savedLast(searching ? found : found.filter((p) => !away.has(p.id)), saved, changed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, found, hidden, saved]);
  const hiddenHere = found.length - visible.length;

  const keepHidden = (list: string[]) => {
    setHidden(list);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(list)); } catch { /* only for this visit then */ }
  };
  const choose = (id: string, phrase: Phrase | null) => setChosen((old) => {
    const next = new Map(old);
    if (phrase) next.set(id, phrase); else next.delete(id);
    return next;
  });
  const go = (where: { juz?: number | null; surahId?: number | null }) => {
    setJuz(where.juz ?? null);
    setSurahId(where.surahId ?? null);
    setQuery('');
    setShown(PAGE);
  };

  // Two cards can be brought to the same words: only one is sent
  const ready = [...new Map([...chosen].filter(([, p]) => !phraseProblem(p, saved)).map(([id, p]) => [phraseText(p), [id, p] as const])).values()];
  const over = ready.length > MAX_IMPORT;

  const save = async () => {
    setSaving(true);
    setError('');
    setRefused([]);
    setSavedCount(0);
    try {
      const res = await fetch('/api/challenges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ type: 'SURAH', import: ready.map(([, p]) => toSaveSurah(p)) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(body.results)) throw new Error(body.message || 'تعذر حفظ الأسئلة الآن. حاول مرة أخرى');
      setSavedCount(body.results.filter((r: any) => r?.saved).length);
      setRefused(ready.flatMap(([, p], i) => (body.results[i]?.saved ? [] : [{ where: phraseText(p), reason: body.results[i]?.reason || 'لم يُحفظ' }])));
      setChosen(new Map());
    } catch (failed: any) {
      setError(failed instanceof TypeError ? 'تعذر الاتصال. تحقق من الإنترنت ثم حاول مرة أخرى' : failed.message);
    } finally {
      setSaving(false);
      setTimeout(() => answer.current?.scrollIntoView({ block: 'center' }), 50);
      onSaved(); // also after a failure: some may have been saved before it
    }
  };

  return (
    <section dir="rtl" data-surah-suggestions className={`${CARD} p-3.5 sm:p-5 mb-5 space-y-4 min-w-0`}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => onClose(ready.length)} disabled={saving} className={SOFT}><ArrowRight className="w-4 h-4" aria-hidden="true" />رجوع</button>
        <h3 className={`text-base font-bold ${INK}`}>مقترحات من المصحف</h3>
      </div>

      <div className="relative">
        <Search className={`absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 ${MUTED}`} aria-hidden="true" />
        <input type="text" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} disabled={saving} aria-label="ابحث عن عبارة في المصحف"
          placeholder="ابحث عن عبارة تعرفها" className={`${FIELD} min-h-11 pr-10 pl-11 text-sm font-bold`} />
        {searching && <button type="button" onClick={() => setQuery('')} aria-label="مسح البحث" className={`absolute left-1 top-1/2 -translate-y-1/2 p-2.5 cursor-pointer ${MUTED}`}><X className="w-4 h-4" aria-hidden="true" /></button>}
      </div>

      {!searching && (
        <div className="space-y-2.5">
          <p className={`text-xs font-bold ${INK}`}>اختر جزءاً. الرقم الصغير عدد أسئلته المحفوظة</p>
          <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5" role="group" aria-label="الأجزاء">
            {counts.map((count, i) => (
              <button key={i} type="button" disabled={saving} aria-pressed={juz === i + 1} onClick={() => go({ juz: i + 1 })} aria-label={`الجزء ${JUZ_NAMES_AR[i + 1]}، المحفوظ ${count}`}
                className={`min-h-12 rounded-xl border text-center cursor-pointer ${juz === i + 1 ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : `${LINE} bg-white dark:bg-obsidian-900 ${INK}`}`}>
                <span className="block text-sm font-bold leading-tight">{i + 1}</span>
                <span className={`block text-[11px] font-bold tabular-nums ${juz === i + 1 ? 'text-white/80' : count ? 'text-[#065f46] dark:text-holyEmerald-300' : 'text-[#b91c1c] dark:text-rose-300'}`}>{count}</span>
              </button>
            ))}
          </div>
          <select value={surahId ?? ''} disabled={saving} onChange={(e) => go({ surahId: Number(e.target.value) || null })} aria-label="أو اختر سورة" className={`${FIELD} min-h-11 px-3 text-sm font-bold cursor-pointer`}>
            <option value="">أو اختر سورة</option>
            {ALL_QURAN_SURAHS.map((s) => <option key={s.id} value={s.id}>{s.id}. {s.name} (المحفوظ {surahCounts.get(s.id)})</option>)}
          </select>
        </div>
      )}

      <div ref={answer} className="space-y-3 empty:hidden">
        {error && <p role="alert" className={`flex items-start gap-2 p-3 rounded-xl text-xs font-bold leading-relaxed ${RED}`}><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />{error}</p>}
        {savedCount > 0 && <p role="status" data-saved className={`flex items-center gap-2 p-3 rounded-xl text-sm font-bold ${GREEN}`}><CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />المحفوظ: {questionsWord(savedCount)}</p>}
        {refused.length > 0 && (
          <div data-refused className="rounded-xl border border-[#fecaca] dark:border-rose-500/30 p-3 space-y-2">
            <p className={`text-xs font-bold ${INK}`}>المرفوض: {questionsWord(refused.length)}</p>
            <ul className="space-y-1.5">{refused.map((r) => <li key={r.where} className={`text-xs leading-relaxed ${MUTED}`}><b className={`quran-text ${INK}`}>{r.where}:</b> {r.reason}</li>)}</ul>
          </div>
        )}
      </div>

      {(searching || placed) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className={`text-xs font-bold ${MUTED}`}>
            {visible.length ? `المقترحات: ${visible.length}` : searching ? (query.trim().length < 4 ? 'اكتب كلمة أو كلمتين' : 'لا توجد هذه العبارة في المصحف') : 'لا توجد مقترحات هنا'}
          </p>
          {!searching && hiddenHere > 0 && (
            <button type="button" onClick={() => { const here = new Set(found.map((p) => p.id)); keepHidden(hidden.filter((id) => !here.has(id))); }} className={SOFT}>إظهار المخفي ({hiddenHere})</button>
          )}
        </div>
      )}

      {visible.length > 0 && (
        <ul className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
          {visible.slice(0, shown).map((suggested) => {
            const phrase = changed[suggested.id] ?? suggested;
            return (
              <PhraseCard key={suggested.id} phrase={phrase} saved={saved} chosen={chosen.has(suggested.id)} saving={saving}
                onChoose={(on) => choose(suggested.id, on ? phrase : null)}
                onChange={(next) => { setChanged((old) => ({ ...old, [suggested.id]: next })); if (chosen.has(suggested.id)) choose(suggested.id, next); }}
                onHide={searching ? undefined : () => { choose(suggested.id, null); keepHidden([...hidden, suggested.id]); }} />
            );
          })}
        </ul>
      )}
      {visible.length > shown && <button type="button" onClick={() => setShown(shown + PAGE)} className={`${SOFT} w-full`}>عرض المزيد ({visible.length - shown})</button>}

      {(visible.length > 0 || ready.length > 0) && (
        <div className={`sticky bottom-0 z-10 -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-t ${LINE} bg-white dark:bg-obsidian-900`}>
          <p className={`text-xs font-bold ${over ? 'text-[#b91c1c] dark:text-rose-300' : MUTED}`}>{over ? `الحد ${MAX_IMPORT} سؤالاً في المرة` : `المحدد ${ready.length}`}</p>
          <button type="button" onClick={save} disabled={!ready.length || over || saving} className={MAIN}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
            {saving ? 'جاري الحفظ' : `حفظ المحدد (${ready.length})`}
          </button>
        </div>
      )}
    </section>
  );
}
