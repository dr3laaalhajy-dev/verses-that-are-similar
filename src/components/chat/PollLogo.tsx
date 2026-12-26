import React from 'react';
import { ChartColumnBig, MessageCircleQuestionMark } from 'lucide-react';

/** The marks of the two kinds: a voice that asks, and the columns of a result. */
export const QuizIcon = MessageCircleQuestionMark;
export const PollIcon = ChartColumnBig;

/** Light gold for a question, light green for a poll, grey when it is closed. */
export const PollLogo: React.FC<{ quiz: boolean; closed?: boolean }> = ({ quiz, closed = false }) => {
  const Icon = quiz ? QuizIcon : PollIcon;
  return (
    <span aria-hidden="true" data-poll-logo={quiz ? 'quiz' : 'poll'} className={`w-11 h-11 shrink-0 rounded-[14px] flex items-center justify-center ${
      closed ? 'bg-[#efece4] dark:bg-obsidian-800 text-[#78716c] dark:text-regalGold-300/75' : quiz ? 'bg-[#fbf1d3] dark:bg-regalGold-500/15 text-[#8a6212] dark:text-regalGold-300' : 'bg-[#e6f2ec] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300'
    }`}><Icon className="w-6 h-6" /></span>
  );
};
