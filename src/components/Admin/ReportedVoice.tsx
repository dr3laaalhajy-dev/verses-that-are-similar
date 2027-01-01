/**
 * Admin dashboard, inside a report about a voice message. Nothing is asked from the server before the press, and that press is in the
 * activity log. Played again from memory, forgotten when the report is closed. Nothing to save it with.
 * Server: api/_lib/chatImageAdmin.ts.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { Ear, Loader2, MicOff, Pause, Play } from 'lucide-react';
import { barHeights, canPlay, voiceClock, type VoiceAnswer, type VoiceShape } from '../../lib/chatVoice';
import { voicePlayer } from '../../lib/voicePlayer';
import { useVoice } from '../chat/VoiceNote';
import { VoiceBars } from '../chat/VoiceBars';

const FAILED = 'تعذر تشغيل الرسالة';

/** One recording of one report, for as long as it is on the screen. */
export function reportedVoice(reportId: string, token: string, ask: typeof fetch = (input, init) => fetch(input, init), view: 'voice' | 'kept-file' = 'voice', section: 'reports' | 'groups' = 'reports'): () => Promise<VoiceAnswer> {
  let kept: Blob | null = null;
  return async () => {
    if (kept) return { blob: kept };
    try {
      const res = await ask(`/api/admin?action=${section}&view=${view}&reportId=${encodeURIComponent(reportId)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok || !res.headers.get('content-type')?.startsWith('audio/')) return { error: (await res.json().catch(() => null))?.message || FAILED };
      kept = await res.blob();
      return { blob: kept };
    } catch {
      return { error: FAILED };
    }
  };
}

/** What a deleted account left: neither its length nor its bars were kept. */
const UNKNOWN: VoiceShape = { kind: 'mp4', ms: 0, bars: '6'.repeat(40) };

export default function ReportedVoice({ reportId, voice: given, token, section, playable }: { reportId: string; /** Absent: what a deleted account left. */ voice?: VoiceShape; token: string; /** Whose reports: each has its own permission. */ section?: 'reports' | 'groups'; /** Given in the tests. */ playable?: boolean }) {
  const voice = given ?? UNKNOWN;
  const key = `report:${reportId}`;
  const now = useVoice(key);
  const load = useMemo(() => reportedVoice(reportId, token, undefined, given ? 'voice' : 'kept-file', section), [reportId, token, !given, section]);
  const heights = useMemo(() => barHeights(voice.bars), [voice.bars]);
  const can = useMemo(() => playable ?? (!given || canPlay(voice.kind)), [playable, !given, voice.kind]);
  // The log says it was heard once; from then on it plays from memory
  const heard = useRef(false);
  useEffect(() => () => { if (voicePlayer.getState().key === key) voicePlayer.stop(); }, [key]);
  const running = now.phase === 'playing' || now.phase === 'paused';
  if (running) heard.current = true;
  const Icon = !can || now.phase === 'failed' ? MicOff : now.phase === 'playing' ? Pause : heard.current ? Play : Ear;
  const words = !can ? 'هذا الجهاز لا يشغل هذه الرسالة. افتحها من جهاز أحدث.'
    : now.phase === 'failed' ? now.error || FAILED
      : now.phase === 'playing' ? 'اضغط للإيقاف المؤقت'
        : now.phase === 'paused' ? 'اضغط للمتابعة'
          : `رسالة صوتية${voice.ms ? `، ${voiceClock(voice.ms)}` : ''}. ${heard.current ? 'اضغط لإعادة الاستماع' : 'اضغط للاستماع'}`;
  return (
    <button
      type="button" data-reported-voice={now.phase} disabled={!can || now.phase === 'loading'} onClick={() => void voicePlayer.toggle(key, load)} onContextMenu={(e) => e.preventDefault()}
      className="w-full min-h-20 px-3 py-3 rounded-lg bg-[#292524] text-white space-y-2 cursor-pointer disabled:cursor-default"
    >
      <span className="flex items-center gap-2.5" dir="ltr">
        {now.phase === 'loading' ? <Loader2 role="status" aria-label="جاري فتح الرسالة" className="w-5 h-5 shrink-0 animate-spin" /> : <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />}
        <VoiceBars heights={heights} played={running && voice.ms ? now.at / voice.ms : 0} className="flex-1" on="bg-regalGold-300" off="bg-white/45" />
        <span className="w-8 shrink-0 text-xs font-bold tabular-nums">{running || voice.ms ? voiceClock(running ? now.at : voice.ms) : ''}</span>
      </span>
      <span role={now.phase === 'failed' ? 'alert' : undefined} className="block text-center font-bold">{words}</span>
      {can && !heard.current && <span className="block text-center text-[10px] opacity-75">{now.phase === 'failed' ? 'اضغط للمحاولة مرة أخرى' : 'يُسجَّل الاستماع باسمك في سجل النشاط'}</span>}
    </button>
  );
}
