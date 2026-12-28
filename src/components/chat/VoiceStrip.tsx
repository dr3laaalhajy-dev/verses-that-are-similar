import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Trash2 } from 'lucide-react';
import { VOICE_LAST_MS, VOICE_MAX_MS, VOICE_TEXT, barHeights, voiceClock, voiceLength, type ReadyVoice } from '../../lib/chatVoice';
import { NEW_VOICE, voicePlayer } from '../../lib/voicePlayer';
import type { RecordingPhase, VoiceRecorder } from '../../lib/voiceRecorder';
import { VoiceBars } from './VoiceBars';
import { useVoice } from './VoiceNote';

const DRAW_MS = 100;

const Live: React.FC<{ recorder: VoiceRecorder; locked?: boolean }> = ({ recorder, locked }) => {
  const [{ ms, levels, silent }, setNow] = useState(recorder.look);
  useEffect(() => {
    const timer = setInterval(() => setNow(recorder.look()), DRAW_MS);
    return () => clearInterval(timer);
  }, [recorder]);
  const left = Math.ceil((VOICE_MAX_MS - ms) / 1000);
  return (
    <>
      <span aria-hidden="true" className="w-2.5 h-2.5 shrink-0 rounded-full bg-[#dc2626] animate-pulse motion-reduce:animate-none" />
      <span className="shrink-0 text-sm font-bold tabular-nums">{left * 1000 <= VOICE_LAST_MS ? `بقي ${left}` : voiceClock(ms)}</span>
      {silent
        ? <span role="status" className="flex-1 min-w-0 text-[11px] leading-tight font-bold text-[#b91c1c] dark:text-rose-300">{VOICE_TEXT.silent}</span>
        : locked ? <span role="status" className="flex-1 min-w-0 text-xs leading-tight font-bold">{VOICE_TEXT.locked}</span>
        // The newest at the end. They move, so they are not for who asked for less motion
        : <VoiceBars heights={[...Array(40 - levels.length).fill(0), ...levels.map((v) => Math.min(1, v * 2.5))]} on="bg-[#065f46] dark:bg-holyEmerald-400" off="" className="flex-1 motion-reduce:invisible" />}
    </>
  );
};

const Ready: React.FC<{ voice: ReadyVoice; onDelete: () => void }> = ({ voice, onDelete }) => {
  const now = useVoice(NEW_VOICE);
  const heights = useMemo(() => barHeights(voice.bars), [voice.bars]);
  const running = now.phase === 'playing' || now.phase === 'paused';
  const play = useRef<HTMLButtonElement>(null);
  // Stopped from a keyboard: the button that was pressed is gone
  useEffect(() => { if (document.activeElement === document.body) play.current?.focus({ preventScroll: true }); }, []);
  const button = 'w-11 h-11 shrink-0 rounded-full flex items-center justify-center cursor-pointer hover:bg-white dark:hover:bg-obsidian-800';
  return (
    <>
      <button type="button" onClick={onDelete} aria-label="حذف التسجيل" className={`${button} text-[#b91c1c] dark:text-rose-300`}><Trash2 className="w-5 h-5" aria-hidden="true" /></button>
      <button ref={play} type="button" onClick={() => void voicePlayer.toggle(NEW_VOICE, async () => ({ blob: voice.blob }))} aria-label={`${now.phase === 'playing' ? 'إيقاف' : 'تشغيل'} التسجيل، ${voiceLength(voice.ms)}`} className={`${button} text-[#065f46] dark:text-holyEmerald-400`}>
        {now.phase === 'playing' ? <Pause className="w-5 h-5" aria-hidden="true" /> : <Play className="w-5 h-5 -scale-x-100" aria-hidden="true" />}
      </button>
      {now.phase === 'failed'
        ? <span role="status" className="flex-1 min-w-0 text-[11px] font-bold">{now.error}</span>
        : <VoiceBars heights={heights} played={running ? now.at / voice.ms : 0} on="bg-[#065f46] dark:bg-holyEmerald-400" off="bg-[#a8a29e] dark:bg-regalGold-300/40" className="flex-1" />}
      <span className="shrink-0 pl-1 text-sm font-bold tabular-nums">{voiceClock(running ? now.at : voice.ms)}</span>
    </>
  );
};

/** Over the row of writing: the recording while the finger is down, then delete and play. The button beside it stops, then sends. */
export const VoiceStrip: React.FC<{ recorder: VoiceRecorder; phase: RecordingPhase; locked?: boolean; ready: ReadyVoice | null; onDelete: () => void }> = ({ recorder, phase, locked, ready, onDelete }) => (
  <div
    role="group" aria-label={ready ? 'رسالة صوتية جاهزة للإرسال' : 'جاري التسجيل'} data-chat-voice-strip={phase}
    className={`absolute inset-y-0 right-0 left-[52px] min-h-11 ${ready ? 'pr-0.5 gap-0.5' : 'px-3.5 gap-2.5'} pl-3 flex items-center rounded-[16px] bg-[#f5f1e6] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100`}
  >
    {ready ? <Ready voice={ready} onDelete={onDelete} /> : <Live recorder={recorder} locked={locked} />}
  </div>
);
