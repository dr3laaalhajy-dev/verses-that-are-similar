/** Recitation in the solo challenge: same props and behaviour as AudioChallengeUI (rooms), new look. */
import React from 'react';
import { ArrowLeft, Ear, Mic, Square } from 'lucide-react';
import { renderQuranText } from '../../utils/quranUtils';
import type { AudioChallengeUIProps } from './AudioChallengeUI';
import { VerseCard } from './VerseCard';
import { VoiceDevPanel } from './VoiceDevPanel';
import { SOLO_CARD, SOLO_PRIMARY_BUTTON } from './soloUi';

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
}) => (
  <div className="space-y-3 w-full">
    {import.meta.env.DEV && <VoiceDevPanel />}
    <div className={`${SOLO_CARD} p-4 sm:p-5 space-y-4`}>
      <div data-solo-question className="quran-text leading-loose text-center text-2xl lg:text-3xl font-bold text-[#064e3b] dark:text-emerald-300 break-words">
        {renderQuranText(keyword)}
      </div>
      {isComplete ? (
        // In place of the record button, so going on never needs scrolling past the verses.
        <button
          type="button"
          data-solo-next
          onClick={() => {
            handlePromptNextChallenge?.();
            updateStatsAfterWin?.();
          }}
          className={SOLO_PRIMARY_BUTTON}
        >
          <span>التحدي التالي</span>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>
      ) : (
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
      )}
      {isListening && !isComplete && (
        <div role="status" className="flex items-center justify-center gap-1.5 text-xs font-medium text-[#065f46] dark:text-emerald-300">
          <Ear className="w-4 h-4 animate-pulse" aria-hidden="true" />
          <span>المايك يسمعك</span>
        </div>
      )}
      {isComplete && Object.values(wordStates).some((states) => Object.values(states).includes('missed')) && (
        <p className="text-center text-xs font-medium text-[#b91c1c] dark:text-rose-300">الكلمات الحمراء هي التي تعثرت فيها</p>
      )}
    </div>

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
