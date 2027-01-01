/**
 * Report and block, inside the player's profile (PublicProfileModal): bottom sheets drawn over
 * the profile card, never the browser's alert or confirm.
 */
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Ban, CheckCircle2, Flag, Loader2, X } from 'lucide-react';
import {
  IMAGE_REASON_OPTIONS, VOICE_REASON_OPTIONS,
  REPORT_NOTE_MAX,
  REPORT_REASON_OPTIONS,
  REPORT_SENT_MESSAGE,
  atUsername,
  blockConfirmText,
  blockPlayer,
  reportPlayer,
  type SafetyResult,
  unblockPlayer,
  type ReportReason,
} from '../../lib/playerBlocks';
import { useBackLayer } from '../../lib/backLayers';

export interface SafetyTarget {
  id: number;
  name?: string | null;
  username?: string | null;
}

export function Sheet({ title, icon, onClose, children }: { title: string; icon: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  useBackLayer(true, onClose);
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" onClick={onClose} dir="rtl">
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="w-full bg-white dark:bg-obsidian-900 rounded-t-[20px] border-t-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 pb-5 shadow-xl max-h-[85%] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="w-10 h-1 rounded-full bg-[#e7e0cc] dark:bg-obsidian-700 mx-auto mb-3" />
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
            {icon}
            <span>{title}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] flex items-center justify-center cursor-pointer">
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
      <CheckCircle2 className="w-10 h-10 text-[#064e3b] dark:text-holyEmerald-400 mx-auto mb-2" />
      <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100 mb-4">{text}</p>
      <button type="button" onClick={onClose} className="w-full py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] text-sm font-bold cursor-pointer">
        تم
      </button>
    </div>
  );
}

/** The reasons, note and send button: in the profile's sheet and in "إبلاغ" on the results screens. */
export function ReportPlayerForm({ target, roomId, reasons = REPORT_REASON_OPTIONS, submit, onClose }: {
  target: SafetyTarget;
  /** The finished room it is sent from. */
  roomId?: string;
  reasons?: ReadonlyArray<{ value: ReportReason; label: string }>;
  /** A report about something else than the player as a whole: a chat message. */
  submit?: (reason: ReportReason, note: string) => Promise<SafetyResult>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const send = async () => {
    if (!reason || sending) return;
    setSending(true);
    setError(null);
    const r = await (submit ? submit(reason, note) : reportPlayer(target.id, reason, note, fetch, roomId));
    setSending(false);
    if (r.ok) setDone(true);
    else setError(r.message);
  };

  if (done) return <Done text={REPORT_SENT_MESSAGE} onClose={onClose} />;
  return (
    <div data-report-sheet>
      <p className="text-xs font-bold text-[#78716c] dark:text-regalGold-300/75 mb-2">سبب البلاغ</p>
      <div className="grid grid-cols-2 gap-2 mb-3">
        {reasons.map((o) => (
          <button
            key={o.value}
            type="button"
            data-report-reason={o.value}
            onClick={() => setReason(o.value)}
            aria-pressed={reason === o.value}
            className={`py-2.5 rounded-[12px] text-xs font-bold border-[0.5px] transition-colors cursor-pointer ${
              reason === o.value
                ? 'bg-[#d1fae5]/70 dark:bg-holyEmerald-500/20 border-[#065f46] text-[#065f46] dark:text-holyEmerald-200'
                : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-200'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <label htmlFor="report-note" className="block text-xs font-bold text-[#78716c] dark:text-regalGold-300/75 mb-1.5">ملاحظة (اختيارية)</label>
      <textarea
        id="report-note"
        value={note}
        maxLength={REPORT_NOTE_MAX}
        onChange={(e) => setNote(e.target.value.slice(0, REPORT_NOTE_MAX))}
        rows={3}
        className="w-full px-3 py-2.5 rounded-[12px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-sm text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46] focus:bg-white resize-none"
      />
      <div className="text-left text-[11px] text-[#a8a29e] font-mono mb-3" data-report-counter>{note.length}/{REPORT_NOTE_MAX}</div>
      {error && <p className="text-xs font-bold text-[#b91c1c] mb-2" data-safety-error>{error}</p>}
      <button
        type="button"
        onClick={send}
        disabled={!reason || sending}
        className="w-full py-2.5 bg-[#b91c1c] hover:bg-[#991b1b] text-white rounded-[12px] text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
      >
        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flag className="w-4 h-4" />}
        <span>إرسال البلاغ</span>
      </button>
    </div>
  );
}

export type MessageAbout = keyof typeof MESSAGE_REPORT_REASONS;
/** What a report of this message is about, by what this player is shown. undefined: as of words. */
export function aboutOf(item: { deleted?: boolean; image?: unknown; voice?: unknown }, images: boolean, voice: boolean): MessageAbout | undefined {
  if (item.deleted) return images && voice ? 'any' : images ? 'either' : voice ? 'eitherVoice' : undefined;
  return images && item.image ? 'image' : voice && item.voice ? 'voice' : undefined;
}
const ABOUT_TITLE: Partial<Record<MessageAbout, string>> = { image: 'إبلاغ عن صورة', voice: 'إبلاغ عن رسالة صوتية' };

/** One message of a conversation. The server copies the message itself. */
export function ReportMessageSheet({ target, text, about = 'text', submit, onClose }: {
  target: SafetyTarget;
  text: string;
  /** either, eitherVoice, any: a deleted one, and the app no longer knows which it was. The three differ by what this player is shown. */
  about?: MessageAbout;
  submit: (reason: ReportReason, note: string) => Promise<SafetyResult>;
  onClose: () => void;
}) {
  return (
    <Sheet title={ABOUT_TITLE[about] ?? 'إبلاغ عن رسالة'} icon={<Flag className="w-4 h-4 text-[#b91c1c]" />} onClose={onClose}>
      <blockquote dir="auto" className="mb-2 max-h-24 overflow-y-auto px-3 py-2 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs leading-relaxed text-[#1c1917] dark:text-regalGold-100 whitespace-pre-wrap break-words">{text}</blockquote>
      <p className="mb-3 text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{about === 'voice' ? 'تسمع' : 'ترى'} الإدارة {about === 'image' ? 'هذه الصورة وحدها' : 'هذه الرسالة وحدها'}، ولا ترى بقية المحادثة. ولا يعرف صاحبها أنك أبلغت.</p>
      <ReportPlayerForm target={target} reasons={MESSAGE_REPORT_REASONS[about]} submit={submit} onClose={onClose} />
    </Sheet>
  );
}
export const MESSAGE_REASONS: ReadonlyArray<{ value: ReportReason; label: string }> = [
  { value: 'offensive_behavior', label: 'كلام مسيء' },
  { value: 'other', label: 'أخرى' },
];
export const MESSAGE_REPORT_REASONS = {
  text: MESSAGE_REASONS,
  image: [...IMAGE_REASON_OPTIONS, MESSAGE_REASONS[1]],
  voice: [...VOICE_REASON_OPTIONS, MESSAGE_REASONS[1]],
  either: [MESSAGE_REASONS[0], ...IMAGE_REASON_OPTIONS, MESSAGE_REASONS[1]],
  eitherVoice: [MESSAGE_REASONS[0], ...VOICE_REASON_OPTIONS, MESSAGE_REASONS[1]],
  any: [MESSAGE_REASONS[0], IMAGE_REASON_OPTIONS[0], ...VOICE_REASON_OPTIONS, MESSAGE_REASONS[1]],
};

export function ReportSheet({ target, onClose }: { target: SafetyTarget; onClose: () => void }) {
  return (
    <Sheet title={`إبلاغ عن ${atUsername(target.username) || target.name || 'اللاعب'}`} icon={<Flag className="w-4 h-4 text-[#b91c1c]" />} onClose={onClose}>
      <ReportPlayerForm target={target} onClose={onClose} />
    </Sheet>
  );
}

/** Block (with the confirmation text) or unblock. onChanged runs once the server agreed. */
export function BlockSheet({ target, isBlocked, note, onClose, onChanged }: {
  target: SafetyTarget;
  isBlocked: boolean;
  /** What else it does, where it is opened from. */
  note?: string;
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
    <Sheet title={isBlocked ? 'إلغاء الحظر' : 'حظر اللاعب'} icon={<Ban className="w-4 h-4 text-[#b91c1c]" />} onClose={onClose}>
      {done ? (
        <Done text={done} onClose={onClose} />
      ) : (
        <div data-block-sheet>
          <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100 leading-relaxed mb-4">
            {isBlocked ? `إلغاء حظر ${who}؟ سيتمكن من إرسال طلبات صداقة ودعوات لك من جديد.` : blockConfirmText(target.username, target.name)}
          </p>
          {note && <p className="-mt-2 mb-4 text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{note}</p>}
          {error && <p className="text-xs font-bold text-[#b91c1c] mb-2" data-safety-error>{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={run}
              disabled={busy}
              data-block-confirm
              className={`flex-1 py-2.5 rounded-[12px] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                isBlocked ? 'bg-[#064e3b] hover:bg-[#053e2f] text-white' : 'bg-[#b91c1c] hover:bg-[#991b1b] text-white'
              }`}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}
              <span>{isBlocked ? 'إلغاء الحظر' : 'حظر'}</span>
            </button>
            <button type="button" onClick={onClose} className="py-2.5 px-5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 rounded-[12px] text-sm font-bold cursor-pointer">
              إلغاء
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
