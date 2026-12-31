import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, ImagePlus, Lock, Mic, Plus, Square, Reply, SendHorizontal, X } from 'lucide-react';
import { ChatMenu, type MenuPoint } from './ChatMenu';
import { PollIcon } from './PollLogo';
import { CHAT_BODY_MAX, chatStore, type ChatQuote } from '../../lib/chatStore';
import { toast } from '../../contexts/AppContext';
import { canRecord, type ReadyVoice } from '../../lib/chatVoice';
import { holdPress, refuseGestures } from '../../lib/holdPress';
import { createVoiceRecorder } from '../../lib/voiceRecorder';
import { stopOtherSounds, voicePlayer } from '../../lib/voicePlayer';
import { TOUCH_LOG } from '../../lib/touchLog';
import { VoiceStrip } from './VoiceStrip';
import { SLOW_TEXT, slowLabel, slowLeftMs, type SlowMode } from '../../lib/slowMode';
import { shortText } from '../../lib/chatChallenge';

const MAX_HEIGHT = 132;
/** Shown when the end is near. */
const COUNT_FROM = CHAT_BODY_MAX - 100;

/** A phone's keyboard has its own send button beside it: there Enter starts a new line. */
const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;

/** For a trial on a phone (npm run dev:test:https): in no build. */
const TouchLog = TOUCH_LOG ? lazy(() => import('./TouchLog')) : null;
/** Tapped twice, the button of stopping would send: it is in the place of "send". */
const SEND_AFTER_MS = 500;
const GREEN = 'bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600';
const ROUND = 'w-11 h-11 shrink-0 rounded-full text-white flex items-center justify-center transition active:scale-95 cursor-pointer';
/** What is left of the wait, counted down on the screen. */
function useSlowLeft(slow: SlowMode | null | undefined): number {
  const [, tick] = useState(0);
  const left = slowLeftMs(slow);
  useEffect(() => {
    if (!left) return;
    // To the next second. Read again after the phone slept
    const timer = setTimeout(() => tick((n) => n + 1), left % 1000 || 1000);
    return () => clearTimeout(timer);
  });
  return left;
}

const RING = 2 * Math.PI * 19;
/** In the place of "send" while the member waits. The seconds are in the field; over a text that was begun they are here. */
const SlowRing: React.FC<{ left: number; seconds: number; written: boolean }> = ({ left, seconds, written }) => (
  <span
    role="timer" data-chat-slow aria-label={left > 0 ? slowLabel(left) : SLOW_TEXT.sending}
    // The field keeps the focus, as with the button that was here
    onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
    className="relative w-11 h-11 shrink-0 flex items-center justify-center text-[#065f46] dark:text-holyEmerald-300"
  >
    <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="3" aria-hidden="true">
      <circle cx="22" cy="22" r="19" className="stroke-[#e7e0cc] dark:stroke-regalGold-500/20" />
      {/* Drawn a second ahead: it gets there while the second passes */}
      <circle
        cx="22" cy="22" r="19" stroke="currentColor" strokeLinecap="round" strokeDasharray={RING}
        strokeDashoffset={left > 0 ? RING * (1 - Math.max(left - 1000, 0) / (seconds * 1000)) : 0}
        className="transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
      />
    </svg>
    {written && left > 0 ? <span className="text-sm font-bold tabular-nums" aria-hidden="true">{Math.ceil(left / 1000)}</span> : <Lock className="w-4 h-4" aria-hidden="true" />}
  </span>
);

/** Give it key={friendId}: each conversation has its own draft. */
export const Composer: React.FC<{
  friendId: number; name: string; onSent: () => void;
  /** Where it is kept and sent: the private chat, or the groups (then friendId is the number of the group). */
  store?: Pick<typeof chatStore, 'getDraft' | 'setDraft'> & { send: (id: number, text: string, reply?: ChatQuote) => unknown };
  /** The message being answered. */
  reply?: ChatQuote | null; onCancelReply?: () => void;
  /** Who wrote it, in a group. */
  replyName?: string;
  onTyping?: () => void;
  /** Opens the chooser of a verse. undefined: no button. */
  onAyah?: () => void;
  /** Opens the making of a poll. undefined: no button. */
  onPoll?: () => void;
  /** Chooses an image. undefined: no button. */
  onImage?: () => void;
  /** Sends a recording. undefined: no microphone. */
  onVoice?: (voice: ReadyVoice) => void;
  /** Asked at the press: false, and it said why. */
  mayRecord?: () => boolean;
  /** The slow mode of a group. pending: a message is on its way, and the wait starts after it. What is written stays; nothing is sent. */
  slow?: SlowMode | null; pending?: boolean;
}> = ({ friendId, name, onSent, store = chatStore, reply, replyName = name, onCancelReply, onTyping, onAyah, onPoll, onImage, onVoice, mayRecord, slow, pending }) => {
  const [text, setText] = useState(() => store.getDraft(friendId));
  const field = useRef<HTMLTextAreaElement>(null);
  /** Three buttons leave no room for the field on a small phone: one that opens them. */
  const inMenu = Boolean(onAyah && onImage && onPoll);
  const [menu, setMenu] = useState<MenuPoint | null>(null);
  const left = useSlowLeft(slow);
  const locked = left > 0 || Boolean(slow && pending);
  const length = [...text.trim()].length;
  const tooLong = length > CHAT_BODY_MAX;

  const [recorder] = useState(() => createVoiceRecorder((words, kind) => (kind === 'hint' ? toast.info(words) : toast.error(words))));
  const { phase, ready, locked: handsFree } = useSyncExternalStore(recorder.subscribe, recorder.getState, recorder.getState);
  const [recordable] = useState(() => canRecord());
  const canSpeak = Boolean(onVoice) && recordable;
  /** The strip is over the row. The field stays under it, so the keyboard of a phone does not jump while the finger is down. */
  const speaking = phase === 'recording' || phase === 'finishing' || phase === 'ready';
  const deleteVoice = () => { voicePlayer.stop(); recorder.clear(); };
  // Leaving the conversation deletes it. So does hiding the voice messages meanwhile
  const forgetPress = useRef<() => void>(() => undefined);
  useEffect(() => () => { forgetPress.current(); recorder.clear(); }, [recorder]);
  useEffect(() => { if (!canSpeak) recorder.clear(); }, [canSpeak, recorder]);
  // The app was left: as if the finger was lifted. Only the focus was: the recording goes on, locked
  useEffect(() => {
    const left = () => recorder.release('pagehide');
    const hidden = () => { if (document.hidden) recorder.release('hidden'); };
    const blur = () => recorder.lock('blur');
    window.addEventListener('blur', blur);
    window.addEventListener('pagehide', left);
    document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('blur', blur); window.removeEventListener('pagehide', left); document.removeEventListener('visibilitychange', hidden); };
  }, [recorder]);
  const speak = () => {
    if (phase !== 'idle') { recorder.release('the button'); return; }
    if (mayRecord && !mayRecord()) return;
    voicePlayer.stop();
    stopOtherSounds();
    recorder.press();
  };
  const readyAt = useRef(0);
  useLayoutEffect(() => { if (phase === 'ready') readyAt.current = performance.now(); }, [phase]);
  const sendVoice = () => {
    if (!ready || !onVoice || performance.now() - readyAt.current < SEND_AFTER_MS) return;
    onVoice(ready);
    deleteVoice();
    onSent();
  };

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);
  // With a mouse the cursor is ready. On a phone the keyboard would jump over the messages.
  useLayoutEffect(() => { if (!isTouch()) field.current?.focus({ preventScroll: true }); }, []);

  // Chosen by the player just now: the keyboard is what they want next
  useLayoutEffect(() => { if (reply) field.current?.focus({ preventScroll: true }); }, [reply]);

  const change = (value: string) => { setText(value); store.setDraft(friendId, value); if (value.trim()) onTyping?.(); };
  const send = () => {
    if (length === 0 || tooLong || speaking || locked) return;
    void store.send(friendId, text, reply ?? undefined);
    setText('');
    onSent();
  };

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); send(); }}
      // With a microphone: its button is held, so on a phone it stays out of the edges, where the system takes the finger
      className={`shrink-0 pr-3 pt-2 ${canSpeak ? 'pl-[calc(1.25rem+env(safe-area-inset-left))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] [@media(pointer:fine)]:pl-3 [@media(pointer:fine)]:pb-2.5' : 'pl-3 pb-[max(0.625rem,env(safe-area-inset-bottom))]'} bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15`}
    >
      {TouchLog && canSpeak && <Suspense fallback={null}><TouchLog /></Suspense>}
      {length > COUNT_FROM && (
        <p role="status" className={`mb-1.5 px-1 text-[11px] font-bold ${tooLong ? 'text-[#b91c1c] dark:text-rose-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
          {tooLong ? `الرسالة أطول من المسموح بـ ${length - CHAT_BODY_MAX} حرف` : `بقي ${CHAT_BODY_MAX - length} حرف`}
        </p>
      )}
      {reply && (
        <div data-chat-reply className="mb-2 pr-2.5 flex items-center gap-2 rounded-[12px] bg-[#f5f1e6] dark:bg-obsidian-850 border-r-[3px] border-[#065f46] dark:border-holyEmerald-400">
          <Reply className="w-4 h-4 shrink-0 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
          <span className="flex-1 min-w-0 py-1.5">
            <span className="block text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300">الرد على {reply.mine ? 'رسالتك' : replyName}</span>
            <span dir="auto" className="block truncate text-right text-xs text-[#57534e] dark:text-regalGold-300/80">{shortText(reply.body)}</span>
          </span>
          <button type="button" onClick={onCancelReply} aria-label="إلغاء الرد" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center cursor-pointer"><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      )}
      <div className="relative flex items-end gap-2">
        <div className={`contents ${speaking ? 'invisible' : ''}`}>
        {inMenu && <button
          type="button"
          onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); setMenu({ x: at.left + at.width / 2, y: at.top }); }}
          aria-label="إرسال صورة أو آية أو استطلاع"
          title="إرسال صورة أو آية أو استطلاع"
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          disabled={locked}
          data-chat-attach
          className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
        >
          <Plus className="w-6 h-6" aria-hidden="true" />
        </button>}
        {!inMenu && onAyah && <button
          type="button"
          onClick={onAyah}
          disabled={locked}
          aria-label="إرسال آية أو صفحة"
          title="إرسال آية أو صفحة"
          aria-haspopup="dialog"
          className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
        >
          <BookOpen className="w-5 h-5" aria-hidden="true" />
        </button>}
        {!inMenu && onImage && <button
          type="button"
          onClick={onImage}
          disabled={locked}
          aria-label="إرسال صورة"
          title="إرسال صورة"
          className="w-11 h-11 -mr-2 shrink-0 rounded-full flex items-center justify-center text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
        >
          <ImagePlus className="w-5 h-5" aria-hidden="true" />
        </button>}
        {!inMenu && onPoll && <button
          type="button"
          onClick={onPoll}
          disabled={locked}
          aria-label="استطلاع أو سؤال"
          title="استطلاع أو سؤال"
          aria-haspopup="dialog"
          className="w-11 h-11 -mr-2 shrink-0 rounded-full flex items-center justify-center text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
        >
          <PollIcon className="w-5 h-5" aria-hidden="true" />
        </button>}
        </div>
        <textarea
          ref={field}
          aria-hidden={speaking || undefined}
          tabIndex={speaking ? -1 : undefined}
          rows={1}
          dir={text ? 'auto' : 'rtl'}
          value={text}
          // Not disabled: the text stays readable, and the keyboard of a phone open
          readOnly={speaking || locked}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || isTouch()) return;
            e.preventDefault();
            send();
          }}
          placeholder={!locked ? 'اكتب رسالة...' : left > 0 ? slowLabel(left) : SLOW_TEXT.sending}
          aria-label={`رسالة إلى ${name}`}
          className={`scrollbar-none flex-1 min-w-0 min-h-11 px-3.5 py-2.5 resize-none rounded-[16px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm leading-relaxed text-right text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400 focus:ring-2 focus:ring-[#064e3b]/10 ${!locked ? 'placeholder:text-[#a8a29e]' : text ? 'opacity-60' : 'placeholder:text-xs placeholder:leading-[1.9] placeholder:font-bold placeholder:whitespace-nowrap placeholder:text-[#065f46] dark:placeholder:text-holyEmerald-300'}`}
        />
        {speaking && <VoiceStrip recorder={recorder} phase={phase} locked={handsFree} ready={ready} onDelete={deleteVoice} />}
        {locked && !speaking ? <SlowRing left={left} seconds={slow!.seconds} written={text !== ''} /> : canSpeak && phase === 'ready' ? (
          <button key="send-voice" type="button" onClick={sendVoice} aria-label="إرسال الرسالة الصوتية" data-chat-voice-send className={`${ROUND} ${GREEN}`}><SendHorizontal className="w-5 h-5 rotate-180" aria-hidden="true" /></button>
        ) : canSpeak && (length === 0 || speaking) ? (
          <button
            key="mic"
            type="button"
            aria-label={phase === 'idle' ? 'تسجيل رسالة صوتية. اضغط مطولاً' : 'إيقاف التسجيل'}
            title={phase === 'idle' ? 'اضغط مطولاً للتسجيل' : 'إيقاف التسجيل'}
            data-chat-mic={handsFree ? 'locked' : ''}
            ref={refuseGestures}
            onPointerDown={(e) => {
              // The field keeps the focus. The recording goes on wherever the finger goes, until it is lifted
              e.preventDefault();
              if (!e.isPrimary || e.button !== 0) return;
              forgetPress.current();
              forgetPress.current = holdPress(e, { onLift: () => recorder.release('lifted'), onCancel: () => recorder.lock('the system took the finger') });
              speak();
            }}
            onMouseDown={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
            // From a keyboard or a screen reader, which cannot hold: once to start, once to stop
            onClick={(e) => { if (e.detail === 0) speak(); }}
            // 56px to touch: 44 that show, and 12 up and away from the edge
            className={`${ROUND} relative before:absolute before:content-[''] before:-top-3 before:-right-3 before:bottom-0 before:left-0 touch-none select-none [-webkit-touch-callout:none] ${phase === 'idle' ? GREEN : 'bg-[#b91c1c] dark:bg-rose-700 scale-110'}`}
          >
            {handsFree ? <Square className="w-5 h-5 fill-current pointer-events-none" aria-hidden="true" /> : <Mic className="w-5 h-5 pointer-events-none" aria-hidden="true" />}
          </button>
        ) : <button
          key="send"
          type="submit"
          disabled={length === 0 || tooLong || locked}
          aria-label="إرسال"
          // The field keeps the focus: on a phone the keyboard stays open
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className={`${ROUND} ${GREEN} disabled:opacity-40 disabled:cursor-default`}
        >
          <SendHorizontal className="w-5 h-5 rotate-180" aria-hidden="true" />
        </button>}
      </div>
      {inMenu && menu && !locked && (
        <ChatMenu at={menu} onClose={() => setMenu(null)} items={[
          { label: 'صورة', icon: <ImagePlus className="w-4 h-4" aria-hidden="true" />, onSelect: onImage! },
          { label: 'آية أو صفحة', icon: <BookOpen className="w-4 h-4" aria-hidden="true" />, onSelect: onAyah! },
          { label: 'استطلاع أو سؤال', icon: <PollIcon className="w-4 h-4" aria-hidden="true" />, onSelect: onPoll! },
        ]} />
      )}
    </form>
  );
};
