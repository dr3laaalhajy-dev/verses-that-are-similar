import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { sheikhVoice } from '../../services/sheikhVoice';
import { useApp } from '../../contexts/AppContext';
import { loadHalaqahBank } from '../../services/halaqahQuestions';
import { HalaqahChallengeModal, HalaqahChallengeModalProps } from './HalaqahChallengeModal';
import { HalaqahSetup } from './HalaqahSetup';
import { ICON_BUTTON } from './HalaqahFrame';

export { sheikhVoice };

/** How long the written welcome stays up when there is no voice to pace it. */
const MIN_WELCOME_MS = 1800;

export interface SheikhState {
  intro?: boolean;
  speaking?: boolean;
  bubble?: string;
}

export interface HalaqahSessionProps extends Omit<HalaqahChallengeModalProps, 'questions' | 'headerAction'> {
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
      <Icon className="w-5 h-5" />
    </button>
  );
};

/** The sheikh greets the player, the player chooses what to be asked, then the questions start. */
export const HalaqahSession: React.FC<HalaqahSessionProps> = ({ playerName, onSheikhState, ...modal }) => {
  const isSurahMode = modal.challengeId === 'surah';
  const { allChallenges } = useApp();
  const inMemoryRef = useRef<any[]>(allChallenges);
  inMemoryRef.current = allChallenges;
  const [greeting, setGreeting] = useState(true);
  const [bank, setBank] = useState<any[] | null>(null);
  const [questions, setQuestions] = useState<any[] | null>(null);

  // Stored questions load while the sheikh is greeting.
  useEffect(() => {
    let active = true;
    void loadHalaqahBank(isSurahMode, inMemoryRef.current).then((list) => {
      if (active) setBank(list);
    });
    return () => {
      active = false;
    };
  }, [isSurahMode]);

  const muteButton = (
    <SheikhMuteButton className={ICON_BUTTON} />
  );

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
          className="absolute inset-x-0 bottom-0 z-[60] flex items-center justify-center gap-2.5 p-4 pb-[max(1.25rem,var(--edge-bottom,env(safe-area-inset-bottom)))]"
        >
          <button
            type="button"
            onClick={() => {
              sheikhVoice.unlock();
              sheikhVoice.stop();
              setGreeting(false);
            }}
            className="min-h-12 px-6 rounded-2xl bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#1c1917] dark:text-zinc-100 text-[15px] font-bold border border-[#e7e0cc] dark:border-obsidian-600 shadow-lg cursor-pointer"
          >
            تخطّي الترحيب
          </button>
          <SheikhMuteButton className="w-12 h-12 rounded-2xl bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#065f46] dark:text-emerald-400 border border-[#e7e0cc] dark:border-obsidian-600 shadow-lg flex items-center justify-center cursor-pointer" />
        </div>
      )}
      {!greeting && !questions && (
        <HalaqahSetup
          isSurahMode={isSurahMode}
          title={modal.title || (isSurahMode ? 'تحدي: المتشابهات' : 'تحدي: أكمل الآية')}
          bank={bank}
          onStart={setQuestions}
          onClose={() => modal.onClose({ completed: false, challengeId: modal.challengeId, score: 0, total: 0 })}
          headerAction={muteButton}
        />
      )}
      {questions && <HalaqahChallengeModal {...modal} questions={questions} headerAction={muteButton} />}
    </>
  );
};
