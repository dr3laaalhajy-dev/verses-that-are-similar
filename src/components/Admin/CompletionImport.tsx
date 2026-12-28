/** Many "complete the verse" questions at once: paste their numbers, look at each one, save the chosen. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, CheckCircle2, ChevronDown, ClipboardPaste, Copy, Info, Loader2, RefreshCw, Save, Scissors, Trash2 } from 'lucide-react';
import { JUZ_NAMES_AR } from '../../services/JuzRepository';
import { questionsWord } from '../../services/completionBank';
import { takenStartMessage } from '../../services/completionVerses';
import {
  alsoRight, draftProblems, IMPORT_PROMPT, LEVELS, MAX_IMPORT, partsOf, readImport, toSave, wrongOptionsFor, type Draft, type Refused,
} from '../../services/completionDraft';
import { CARD, GOLD, GREEN, INK, MUTED, RED } from './StatsCharts';

const LINE = 'border-[#e7e0cc] dark:border-regalGold-500/20';
const SOFT = `inline-flex items-center justify-center gap-1.5 px-3 min-h-10 rounded-xl border ${LINE} bg-[#faf8f2] dark:bg-obsidian-850 text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-default ${INK}`;
const MAIN = 'inline-flex items-center justify-center gap-2 px-5 min-h-11 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-default';
const FIELD = `w-full rounded-xl bg-white dark:bg-obsidian-900 border ${LINE} focus:border-[#065f46] outline-none ${INK}`;

/** Lets the screen draw before half a second of work. */
const breathe = () => new Promise((done) => setTimeout(done, 30));

/** Enough lines to show the whole option in a narrow card, its marks not counted. */
const linesOf = (text: string) => Math.max(2, Math.ceil(text.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '').length / 24));

interface CardState { draft: Draft; off: boolean; busy: boolean }

function DraftCard({ state, problems, saving, onChange, onRebuild, onOff, onRemove }: {
  state: CardState; problems: string[]; saving: boolean;
  onChange: (change: Partial<Draft>) => void; onRebuild: (cut: number) => void; onOff: (off: boolean) => void; onRemove: () => void;
}) {
  const { draft, off, busy } = state;
  const [cutting, setCutting] = useState(false);
  const { keyword, correctText, words } = partsOf(draft);
  const locked = busy || saving;
  const chosen = !off && !busy && !problems.length;
  const doubtful = useMemo(() => (busy ? [] : alsoRight(draft)), [draft, busy]);
  const name = `سورة ${draft.surah}، الآية ${draft.verse}`;

  return (
    <li data-draft={draft.id} data-chosen={chosen || undefined}
      className={`rounded-2xl border p-3.5 space-y-3 min-w-0 bg-white dark:bg-obsidian-900 ${chosen ? 'border-[#065f46]/60 dark:border-holyEmerald-400/60' : LINE}`}>
      <div className="flex items-center gap-2">
        <label className="flex-1 min-w-0 flex items-center gap-2.5 min-h-10 cursor-pointer">
          <input type="checkbox" checked={chosen} disabled={locked || problems.length > 0} onChange={(e) => onOff(!e.target.checked)}
            aria-label={`حفظ سؤال ${name}`} className="w-5 h-5 shrink-0 accent-[#064e3b]" />
          <span className={`text-sm font-bold ${INK}`}>{name}</span>
          <span className={`text-[11px] font-bold ${MUTED}`}>الجزء {JUZ_NAMES_AR[draft.juz]}</span>
        </label>
        <button type="button" onClick={onRemove} disabled={locked} aria-label={`إزالة سؤال ${name}`} className={`p-2.5 rounded-xl cursor-pointer disabled:opacity-50 ${RED}`}>
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {problems.map((p) => (
        <p key={p} data-problem className={`flex items-start gap-2 p-2.5 rounded-xl text-xs font-bold leading-relaxed ${RED}`}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />{p}
        </p>
      ))}
      {[...draft.notes, ...doubtful.map((w) => `راجع الخيار "${w}"، فقد يكون تكملة صحيحة في آية أخرى`)].map((n) => (
        <p key={n} data-note className={`flex items-start gap-2 p-2.5 rounded-xl text-xs font-bold leading-relaxed ${GOLD}`}>
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />{n}
        </p>
      ))}

      <p className={`quran-text text-lg leading-loose break-words ${INK}`}>{keyword}</p>

      {cutting && (
        <div className={`p-2.5 rounded-xl border ${LINE} bg-[#faf8f2] dark:bg-obsidian-850 space-y-2`}>
          <p className={`text-[11px] font-bold ${MUTED}`}>اضغط آخر كلمة تظهر للاعب. ما بعدها هو التكملة.</p>
          <div className="flex flex-wrap gap-1.5">
            {words.map((word, i) => (
              <button key={i} type="button" disabled={locked || i === words.length - 1} aria-pressed={i === draft.cut - 1} onClick={() => onRebuild(i + 1)}
                className={`px-2.5 py-1.5 rounded-lg quran-text text-base cursor-pointer disabled:cursor-default ${i < draft.cut ? GREEN : GOLD} ${i === draft.cut - 1 ? 'ring-2 ring-[#065f46] dark:ring-holyEmerald-400' : ''}`}>
                {word}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className={`flex items-start gap-2 p-3 rounded-xl ${GREEN}`}>
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-1.5" aria-label="الجواب الصحيح" />
          <span className="quran-text text-base leading-loose break-words min-w-0">{correctText}</span>
        </div>
        {draft.wrong.map((w, i) => (
          <textarea key={i} value={w} rows={linesOf(w)} disabled={locked} aria-label={`الخيار الخاطئ ${i + 1}`} placeholder="اكتب خياراً خاطئاً"
            onChange={(e) => onChange({ wrong: draft.wrong.map((old, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : old)) })}
            className={`${FIELD} p-3 quran-text text-base leading-loose resize-none disabled:opacity-60`} />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setCutting(!cutting)} aria-expanded={cutting} className={SOFT}>
          <Scissors className="w-4 h-4" aria-hidden="true" />مكان القص
        </button>
        <button type="button" onClick={() => onRebuild(draft.cut)} disabled={locked} className={SOFT}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}خيارات أخرى
        </button>
        <div className="flex gap-1" role="group" aria-label="المستوى">
          {LEVELS.map(([id, label]) => (
            <button key={id} type="button" disabled={saving} aria-pressed={draft.level === id} onClick={() => onChange({ level: id })}
              className={`px-3 min-h-10 rounded-xl text-xs font-bold cursor-pointer ${draft.level === id ? GREEN : MUTED}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </li>
  );
}

export default function CompletionImport({ challenges, token, onSaved, onClose }: {
  challenges: any[]; token: string | null; onSaved: () => void;
  /** `unsaved`: how many questions here would be lost. */
  onClose: (unsaved: number) => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [cards, setCards] = useState<CardState[]>([]);
  const [refused, setRefused] = useState<Refused[]>([]);
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [showPrompt, setShowPrompt] = useState(false);
  const [copied, setCopied] = useState(false);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const run = useRef(0);
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => () => { run.current++; }, []); // leaving stops the work

  const kept = cards.filter((c) => !c.off).map((c) => c.draft);
  const problems = cards.map((c) => (c.busy ? [] : draftProblems(c.draft, challenges, kept)));
  const chosen = cards.filter((c, i) => !c.off && !c.busy && !problems[i].length);
  const started = cards.length > 0 || refused.length > 0 || savedCount > 0;

  const patch = (id: string, change: (c: CardState) => CardState) => setCards((all) => all.map((c) => (c.draft.id === id ? change(c) : c)));

  const check = async () => {
    const read = readImport(text, challenges);
    setSavedCount(0);
    if ('error' in read) { setError(read.error); return; }
    setError('');
    setRefused(read.refused);
    setCards([]);
    const mine = ++run.current;
    setProgress({ done: 0, all: read.drafts.length });
    for (const [i, draft] of read.drafts.entries()) {
      await breathe();
      if (mine !== run.current) return;
      const built = { draft: { ...draft, wrong: wrongOptionsFor(draft, challenges) }, off: false, busy: false };
      setCards((all) => [...all, built]);
      setProgress({ done: i + 1, all: read.drafts.length });
    }
    setProgress(null);
  };

  /** Another cut, or other options for the same one. */
  const rebuild = async (draft: Draft, cut: number) => {
    const next = { ...draft, cut };
    patch(draft.id, (c) => ({ ...c, busy: true, draft: next }));
    await breathe();
    const wrong = wrongOptionsFor(next, challenges, cut === draft.cut ? draft.wrong : []);
    patch(draft.id, (c) => ({ ...c, busy: false, draft: { ...c.draft, wrong } }));
  };

  const save = async () => {
    setSaving(true);
    setError('');
    const sent = chosen.map((c) => c.draft);
    try {
      const res = await fetch('/api/challenges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ import: sent.map(toSave) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(body.results)) throw new Error(body.message || 'تعذر حفظ الأسئلة الآن. حاول مرة أخرى');
      const answered = new Set(sent.map((d) => d.id));
      setCards((all) => all.filter((c) => !answered.has(c.draft.id)));
      setSavedCount((n) => n + body.results.filter((r: any) => r?.saved).length);
      setRefused((all) => [...all, ...sent.flatMap((d, i) => {
        const r = body.results[i];
        if (r?.saved) return [];
        return [{ where: `سورة ${d.surah}، الآية ${d.verse}`, reason: r?.taken ? takenStartMessage(r.taken) : r?.reason || 'لم يُحفظ' }];
      })]);
    } catch (failed: any) {
      setError(failed instanceof TypeError ? 'تعذر الاتصال. تحقق من الإنترنت ثم حاول مرة أخرى' : failed.message);
    } finally {
      setSaving(false);
      // The button is under the cards and the answer above them
      setTimeout(() => answer.current?.scrollIntoView({ block: 'center' }), 50);
      onSaved(); // also after a failure: some may have been saved before it
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(IMPORT_PROMPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      prompt.current?.focus(); // no clipboard here: the text is selected, to copy by hand
      prompt.current?.select();
    }
  };

  return (
    <section dir="rtl" data-completion-import className={`${CARD} p-3.5 sm:p-5 mb-5 space-y-4 min-w-0`}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => onClose(cards.length)} disabled={saving} className={SOFT}>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />رجوع
        </button>
        <h3 className={`text-base font-bold ${INK}`}>استيراد أسئلة تكملة الآية</h3>
      </div>

      <div className={`rounded-xl border ${LINE}`}>
        <button type="button" aria-expanded={showPrompt} onClick={() => setShowPrompt(!showPrompt)} className={`w-full flex items-center gap-2 px-3 min-h-11 text-xs font-bold text-right cursor-pointer ${INK}`}>
          <span className="flex-1">النص الجاهز للذكاء الصناعي</span>
          <ChevronDown className={`w-4 h-4 transition-transform ${showPrompt ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {showPrompt && (
          <div className="p-3 pt-0 space-y-2">
            <p className={`text-[11px] leading-relaxed ${MUTED}`}>اكتب للذكاء الصناعي السورة والآيات التي تريدها، مثل: سورة البقرة، من الآية 17 إلى الآية 29. ثم الصق هذا النص تحتها كما هو.</p>
            <textarea ref={prompt} readOnly value={IMPORT_PROMPT} rows={8} aria-label="النص الجاهز" className={`${FIELD} p-3 text-xs leading-relaxed resize-y [unicode-bidi:plaintext]`} />
            <button type="button" onClick={copyPrompt} className={SOFT}>
              {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}{copied ? 'نُسخ' : 'نسخ النص'}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <label htmlFor="completion-import-code" className={`block text-xs font-bold ${INK}`}>الصق الكود هنا (حتى {MAX_IMPORT} سؤالاً)</label>
        <textarea id="completion-import-code" dir="ltr" value={text} onChange={(e) => { setText(e.target.value); setError(''); }} disabled={saving} spellCheck={false}
          rows={started ? 3 : 7} placeholder='{"version":1,"questions":[{"surah":2,"ayah":3,"level":"easy"}]}'
          className={`${FIELD} p-3 text-sm font-mono text-left resize-y`} />
        <button type="button" onClick={check} disabled={!text.trim() || saving || progress !== null} className={MAIN}>
          <ClipboardPaste className="w-4 h-4" aria-hidden="true" />{cards.length ? 'فحص من جديد' : 'فحص الكود'}
        </button>
      </div>

      <div ref={answer} className="space-y-4 empty:hidden">
      {error && <p role="alert" className={`flex items-start gap-2 p-3 rounded-xl text-xs font-bold leading-relaxed ${RED}`}><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />{error}</p>}

      {savedCount > 0 && <p role="status" data-saved className={`flex items-center gap-2 p-3 rounded-xl text-sm font-bold ${GREEN}`}><CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />المحفوظ: {questionsWord(savedCount)}</p>}

      {refused.length > 0 && (
        <div data-refused className={`rounded-xl border border-[#fecaca] dark:border-rose-500/30 p-3 space-y-2`}>
          <p className={`text-xs font-bold ${INK}`}>المرفوض: {questionsWord(refused.length)}</p>
          <ul className="space-y-1.5">
            {refused.map((r, i) => <li key={i} className={`text-xs leading-relaxed ${MUTED}`}><b className={INK}>{r.where}:</b> {r.reason}</li>)}
          </ul>
        </div>
      )}
      </div>

      {progress && (
        <div role="status" className="space-y-1.5">
          <p className={`text-xs font-bold ${MUTED}`}>جاري بناء الأسئلة: {progress.done} من {progress.all}</p>
          <div className="h-2 rounded-full overflow-hidden bg-[#efeae0] dark:bg-obsidian-800">
            <div className="h-full bg-[#047857] transition-[width]" style={{ width: `${progress.all ? (progress.done / progress.all) * 100 : 0}%` }} />
          </div>
        </div>
      )}

      {cards.length > 0 && (
        <>
          <ul className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
            {cards.map((c, i) => (
              <DraftCard key={c.draft.id} state={c} problems={problems[i]} saving={saving}
                onChange={(change) => patch(c.draft.id, (old) => ({ ...old, draft: { ...old.draft, ...change } }))}
                onRebuild={(cut) => rebuild(c.draft, cut)}
                onOff={(off) => patch(c.draft.id, (old) => ({ ...old, off }))}
                onRemove={() => setCards((all) => all.filter((o) => o.draft.id !== c.draft.id))} />
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={`text-xs font-bold ${MUTED}`}>المحدد {chosen.length} من {cards.length}</p>
            <button type="button" onClick={save} disabled={!chosen.length || saving || progress !== null || cards.some((c) => c.busy)} className={MAIN}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
              {saving ? 'جاري الحفظ' : `حفظ المحدد (${chosen.length})`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
