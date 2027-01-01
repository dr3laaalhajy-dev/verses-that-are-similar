import React, { useCallback, useMemo, useSyncExternalStore } from 'react';
import { Loader2, Mic, Pause, Play, RotateCw } from 'lucide-react';
import { VOICE_TEXT, barHeights, canPlay, voiceClock, voiceLength, type VoiceAnswer, type VoiceShape } from '../../lib/chatVoice';
import { STOPPED, voicePlayer } from '../../lib/voicePlayer';
import { VoiceBars } from './VoiceBars';

/** id: of the message, or of one on its way out. */
export type LoadVoice = (id: string) => Promise<VoiceAnswer>;

/** How this one stands in the player: the others do not draw again while it plays. */
export function useVoice(key: string) {
  const read = useCallback(() => { const now = voicePlayer.getState(); return now.key === key ? now : STOPPED; }, [key]);
  return useSyncExternalStore(voicePlayer.subscribe, read, read);
}

/** A voice message in the conversation. Nothing is downloaded before play is pressed. */
export const VoiceNote: React.FC<{
  id: string;
  voice: VoiceShape;
  mine: boolean;
  /** On the dark bubble of mine. */
  onDark: boolean;
  /** undefined: it cannot be played now (messages are being chosen). */
  load?: LoadVoice;
  /** Given in the tests. */
  playable?: boolean;
}> = ({ id, voice, mine, onDark, load, playable }) => {
  const now = useVoice(id);
  const heights = useMemo(() => barHeights(voice.bars), [voice.bars]);
  const can = useMemo(() => playable ?? canPlay(voice.kind), [playable, voice.kind]);
  const running = now.phase === 'playing' || now.phase === 'paused';
  const label = `${mine ? 'رسالتك الصوتية' : 'رسالة صوتية'}، ${voiceLength(voice.ms)}`;
  const problem = !can ? VOICE_TEXT.update : now.phase === 'failed' ? now.error : null;
  return (
    <div data-chat-voice className="w-[230px] max-w-full">
      <div className="flex items-center gap-2.5">
        <button
          type="button" disabled={!can || !load || (now.phase === 'failed' && now.gone)}
          onClick={() => void voicePlayer.toggle(id, () => load!(id))}
          aria-label={`${now.phase === 'playing' ? 'إيقاف' : now.phase === 'failed' ? 'إعادة تشغيل' : 'تشغيل'} ${label}`}
          className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-default ${onDark ? 'bg-white/18 text-white' : 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white'}`}
        >
          {!can ? <Mic className="w-5 h-5" aria-hidden="true" />
            : now.phase === 'loading' ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
              : now.phase === 'playing' ? <Pause className="w-5 h-5" aria-hidden="true" />
                : now.phase === 'failed' ? <RotateCw className="w-5 h-5" aria-hidden="true" />
                  : <Play className="w-5 h-5 -scale-x-100" aria-hidden="true" />}
        </button>
        <VoiceBars
          heights={heights} played={running ? now.at / voice.ms : 0} className="flex-1"
          on={onDark ? 'bg-regalGold-300' : 'bg-[#065f46] dark:bg-holyEmerald-400'} off={onDark ? 'bg-white/45' : 'bg-[#a8a29e] dark:bg-regalGold-300/40'}
        />
        <span className="w-8 shrink-0 text-xs font-bold tabular-nums text-left">{voiceClock(running ? now.at : voice.ms)}</span>
      </div>
      {problem && <p role="status" className="mt-1 text-[11px] leading-relaxed font-bold">{problem}</p>}
    </div>
  );
};
