import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { sheikhVoice } from '../../services/sheikhVoice';
import { HalaqahChallengeModal, HalaqahChallengeModalProps } from './HalaqahChallengeModal';

export { sheikhVoice };

/** How long the written welcome stays up when there is no voice to pace it. */
const MIN_WELCOME_MS = 1800;

export interface SheikhState {
  intro?: boolean;
  speaking?: boolean;
  bubble?: string;
}

export interface HalaqahSessionProps extends Omit<HalaqahChallengeModalProps, 'active' | 'headerAction'> {
  playerName?: string | null;
  /** Tells the 3D city what the sheikh is doing. */
  onSheikhState: (state: SheikhState) => void;
}

const SheikhMuteButton: React.FC<{ className: string }> = ({ className }) => {
  const muted = useSyncExternalStore(sheikhVoice.subscribeMuted, sheikhVoice.isMuted);
  const Icon = muted ? VolumeX : Volume2;
  return (
    <button
      type="button"
      onClick={() => {
        sheikhVoice.unlock();
        sheikhVoice.setMuted(!muted);
      }}
      aria-pressed={muted}
      aria-label={muted ? 'تشغيل صوت الشيخ' : 'كتم صوت الشيخ'}
      title={muted ? 'تشغيل صوت الشيخ' : 'كتم صوت الشيخ'}
      className={className}
    >
      <Icon className="w-4 h-4" />
    </button>
  );
};

/** The sheikh greets the player first; the questions open when he is done (or on skip). */
export const HalaqahSession: React.FC<HalaqahSessionProps> = ({ playerName, onSheikhState, ...modal }) => {
  const [greeting, setGreeting] = useState(true);

  useEffect(() => {
    if (!greeting) return;
    let active = true;
    const welcome = async () => {
      let welcomedAt = performance.now();
      onSheikhState({ intro: true });
      const finished = await sheikhVoice.play(['start_salam', 'start_welcome'], (clip) => {
        if (clip !== 'start_welcome' || !active) return;
        welcomedAt = performance.now();
        const name = playerName?.trim();
        onSheikhState({ bubble: name ? `أهلاً بك يا ${name}` : 'أهلاً بك' });
      });
      if (!finished || !active) return;
      const left = MIN_WELCOME_MS - (performance.now() - welcomedAt);
      if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
      if (active) setGreeting(false);
    };
    void welcome();
    void sheikhVoice.preloadRest();
    return () => {
      active = false;
      onSheikhState({ intro: false, bubble: '' });
    };
    // The greeting runs once; a later change of name must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [greeting]);

  return (
    <>
      {greeting && (
        <div
          data-testid="sheikh-greeting"
          className="absolute inset-x-0 bottom-0 z-[60] flex items-center justify-center gap-2.5 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        >
          <button
            type="button"
            onClick={() => {
              sheikhVoice.unlock();
              sheikhVoice.stop();
              setGreeting(false);
            }}
            className="px-6 py-2.5 rounded-full bg-emerald-900/95 hover:bg-emerald-800 text-amber-100 text-sm font-black border border-amber-300/50 shadow-lg cursor-pointer"
          >
            تخطّي الترحيب
          </button>
          <SheikhMuteButton className="w-10 h-10 rounded-full bg-emerald-900/95 hover:bg-emerald-800 text-amber-100 border border-amber-300/50 shadow-lg flex items-center justify-center cursor-pointer" />
        </div>
      )}
      <HalaqahChallengeModal
        {...modal}
        active={!greeting}
        headerAction={
          <SheikhMuteButton className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer" />
        }
      />
    </>
  );
};
