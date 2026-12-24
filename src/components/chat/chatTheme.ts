import type { ChatTheme } from '../../lib/chatStore';

/** The colours of a conversation, for the player who chose them. Dark mode has its own. */
export const CHAT_THEMES: Record<ChatTheme, { name: string; page: string; bubble: string; verseMine: string }> = {
  mint: {
    name: 'نعناعي',
    page: '',
    bubble: 'bg-[#064e3b] dark:bg-holyEmerald-800',
    verseMine: 'bg-[#e6f2eb] dark:bg-holyEmerald-500/15 border-[#b9d9c8] dark:border-holyEmerald-500/30',
  },
  sand: {
    name: 'رملي',
    page: 'bg-[#f8f1e1] dark:bg-[#17130c]',
    bubble: 'bg-[#6b4a1e] dark:bg-[#5a4220]',
    verseMine: 'bg-[#f3e9d2] dark:bg-regalGold-500/15 border-[#e0cfa6] dark:border-regalGold-500/35',
  },
};

/** The bubble a verse is in: light on both sides, so the words are read as on paper. */
export const verseTone = (theme: ChatTheme, mine: boolean) =>
  (mine ? CHAT_THEMES[theme].verseMine : 'bg-white dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/25');
