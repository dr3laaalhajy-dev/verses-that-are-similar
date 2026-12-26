import React from 'react';
import { ChartColumnBig, MessageCircleQuestionMark } from 'lucide-react';

/** The marks of the two kinds: a voice that asks, and the columns of a result. */
export const QuizIcon = MessageCircleQuestionMark;
export const PollIcon = ChartColumnBig;

/** Gold for a question, green for a poll, grey when it is closed. */
export const PollLogo: React.FC<{ quiz: boolean; closed?: boolean }> = ({ quiz, closed = false }) => {
  const Icon = quiz ? QuizIcon : PollIcon;
  return (
    <span aria-hidden="true" data-poll-logo={quiz ? 'quiz' : 'poll'} className={`w-11 h-11 shrink-0 rounded-[14px] flex items-center justify-center ${
      closed ? 'bg-[#e7e0cc] dark:bg-obsidian-800 text-[#78716c] dark:text-regalGold-300/75' : quiz ? 'bg-regalGold-400 text-[#064e3b]' : 'bg-[#064e3b] dark:bg-holyEmerald-600 text-regalGold-300'
    }`}><Icon className="w-6 h-6" /></span>
  );
};
