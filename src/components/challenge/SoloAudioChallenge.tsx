/** Recitation in the solo challenge: same props and behaviour as AudioChallengeUI (rooms), new look. */
import React from 'react';
import { Mic, Square } from 'lucide-react';
import { renderQuranText } from '../../utils/quranUtils';
import type { AudioChallengeUIProps } from './AudioChallengeUI';
import { VerseCard } from './VerseCard';
import { SOLO_CARD, SOLO_PRIMARY_BUTTON, SoloSolvedCard } from './soloUi';

export const SoloAudioChallenge: React.FC<AudioChallengeUIProps> = ({
  targetVerses,
  matchedIds,
  isListening,
  onToggleListening,
  keyword,
  keywordWordCount,
  wordStates,
  isComplete,
  updateStatsAfterWin,
  handlePromptNextChallenge,
  onViewTafsir,
}) => (
  <div className="space-y-3 w-full">
    <div className={`${SOLO_CARD} p-4 sm:p-5 space-y-4`}>
      <div data-solo-question className="quran-text leading-loose text-center text-2xl lg:text-3xl font-bold text-[#064e3b] dark:text-emerald-300 break-words">
        {renderQuranText(keyword)}
      </div>
      <button
        type="button"
        onClick={onToggleListening}
        aria-pressed={isListening}
        className={isListening
          ? 'w-full py-3 rounded-2xl text-sm font-medium bg-[#b91c1c] hover:bg-[#991b1b] text-white animate-pulse flex items-center justify-center gap-2 cursor-pointer'
          : SOLO_PRIMARY_BUTTON}
      >
        {isListening ? <Square className="w-4 h-4" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
        <span>{isListening ? 'إيقاف التلاوة' : 'ابدأ التلاوة الكريمة'}</span>
      </button>
    </div>

    {isComplete && (
      <SoloSolvedCard
        text="أتقنت جميع المتشابهات في هذا الموضع ببراعة بارك الله فيك."
        daily={false}
        onFinishDaily={() => {}}
        onTafsir={onViewTafsir && (() => {
          const verse = targetVerses[0];
          if (verse) onViewTafsir(verse.surah_number, verse.verse_number, verse.text);
        })}
        onNext={() => {
          handlePromptNextChallenge?.();
          updateStatsAfterWin?.();
        }}
      />
    )}

    <div className="grid grid-cols-1 landscape:grid-cols-2 gap-2.5 w-full">
      {targetVerses.map((verse: any, idx: number) => (
        <VerseCard
          key={verse.id}
          solo
          verse={verse}
          keyword={keyword}
          isMatched={matchedIds.has(verse.id)}
          index={idx}
          keywordWordCount={keywordWordCount}
          wordStates={wordStates[verse.id] || {}}
        />
      ))}
    </div>
  </div>
);

export default SoloAudioChallenge;
