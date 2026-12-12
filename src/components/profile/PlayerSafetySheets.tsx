/**
 * Report and block, inside the player's profile (PublicProfileModal): bottom sheets drawn over
 * the profile card, never the browser's alert or confirm.
 */
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Ban, CheckCircle2, Flag, Loader2, X } from 'lucide-react';
import {
  REPORT_NOTE_MAX,
  REPORT_REASON_OPTIONS,
  REPORT_SENT_MESSAGE,
  atUsername,
  blockConfirmText,
  blockPlayer,
  reportPlayer,
  unblockPlayer,
  type ReportReason,
} from '../../lib/playerBlocks';

export interface SafetyTarget {
  id: number;
  name?: string | null;
  username?: string | null;
}

function Sheet({ title, icon, onClose, children }: { title: string; icon: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" onClick={onClose} dir="rtl">
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="w-full bg-white dark:bg-[#151518] rounded-t-3xl border-t border-gray-100 dark:border-slate-800 p-4 pb-5 shadow-2xl max-h-[85%] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="w-10 h-1 rounded-full bg-gray-200 dark:bg-slate-700 mx-auto mb-3" />
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-slate-100">
            {icon}
            <span>{title}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-8 h-8 rounded-full bg-gray-100 dark:bg-slate-800 text-gray-500 flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </motion.div>
    </div>
  );
}

function Done({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div className="text-center py-2" data-safety-done>
      <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
      <p className="text-sm font-bold text-gray-800 dark:text-slate-100 mb-4">{text}</p>
      <button type="button" onClick={onClose} className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold cursor-pointer">
        تم
      </button>
    </div>
  );
}

export function ReportSheet({ target, onClose }: { target: SafetyTarget; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const send = async () => {
    if (!reason || sending) return;
    setSending(true);
    setError(null);
    const r = await reportPlayer(target.id, reason, note);
    setSending(false);
    if (r.ok) setDone(true);
    else setError(r.message);
  };

  return (
    <Sheet title={`إبلاغ عن ${atUsername(target.username) || target.name || 'اللاعب'}`} icon={<Flag className="w-4 h-4 text-red-600" />} onClose={onClose}>
      {done ? (
        <Done text={REPORT_SENT_MESSAGE} onClose={onClose} />
      ) : (
        <div data-report-sheet>
          <p className="text-xs font-bold text-gray-500 dark:text-slate-400 mb-2">سبب البلاغ</p>
          <div className="grid grid-cols-2 gap-2 mb-3">
            {REPORT_REASON_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                data-report-reason={o.value}
                onClick={() => setReason(o.value)}
                aria-pressed={reason === o.value}
                className={`py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  reason === o.value
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                    : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <label htmlFor="report-note" className="block text-xs font-bold text-gray-500 dark:text-slate-400 mb-1.5">ملاحظة (اختيارية)</label>
          <textarea
            id="report-note"
            value={note}
            maxLength={REPORT_NOTE_MAX}
            onChange={(e) => setNote(e.target.value.slice(0, REPORT_NOTE_MAX))}
            rows={3}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900 text-sm text-gray-800 dark:text-slate-100 outline-none focus:border-emerald-500 resize-none"
          />
          <div className="text-left text-[11px] text-gray-400 font-mono mb-3" data-report-counter>{note.length}/{REPORT_NOTE_MAX}</div>
          {error && <p className="text-xs font-bold text-red-600 mb-2" data-safety-error>{error}</p>}
          <button
            type="button"
            onClick={send}
            disabled={!reason || sending}
            className="w-full py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flag className="w-4 h-4" />}
            <span>إرسال البلاغ</span>
          </button>
        </div>
      )}
    </Sheet>
  );
}

/** Block (with the confirmation text) or unblock. onChanged runs once the server agreed. */
export function BlockSheet({ target, isBlocked, onClose, onChanged }: {
  target: SafetyTarget;
  isBlocked: boolean;
  onClose: () => void;
  onChanged: (blocked: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => { setError(null); }, [isBlocked]);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = isBlocked ? await unblockPlayer(target.id) : await blockPlayer(target.id);
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setDone(isBlocked ? 'تم إلغاء الحظر' : 'تم الحظر');
    onChanged(!isBlocked);
  };

  const who = atUsername(target.username) || target.name || 'هذا اللاعب';
  return (
    <Sheet title={isBlocked ? 'إلغاء الحظر' : 'حظر اللاعب'} icon={<Ban className="w-4 h-4 text-red-600" />} onClose={onClose}>
      {done ? (
        <Done text={done} onClose={onClose} />
      ) : (
        <div data-block-sheet>
          <p className="text-sm font-bold text-gray-700 dark:text-slate-200 leading-relaxed mb-4">
            {isBlocked ? `إلغاء حظر ${who}؟ سيتمكن من إرسال طلبات صداقة ودعوات لك من جديد.` : blockConfirmText(target.username, target.name)}
          </p>
          {error && <p className="text-xs font-bold text-red-600 mb-2" data-safety-error>{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={run}
              disabled={busy}
              data-block-confirm
              className={`flex-1 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                isBlocked ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-red-600 hover:bg-red-700 text-white'
              }`}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}
              <span>{isBlocked ? 'إلغاء الحظر' : 'حظر'}</span>
            </button>
            <button type="button" onClick={onClose} className="py-3 px-5 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 rounded-xl text-sm font-bold cursor-pointer">
              إلغاء
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
