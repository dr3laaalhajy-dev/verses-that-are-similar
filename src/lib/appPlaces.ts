/**
 * What each address of the app opens. Every address goes through readPlace: a link, a notification, the bell,
 * the list of places in the dashboard (routeTree.ts names them), and the address the app starts with.
 * Pure: it opens nothing. AppContext opens the place, after its own switches; an address never starts a game.
 */
import type { View } from '../types/challenges';
import { surahStartPages } from '../services/PageRepository';
import { HELP_PARTS, type HelpPart } from './helpStore';
import { readGroupRoute } from '../../api/_lib/groupNotificationText';

export type SkillMode = 'audio' | 'complete' | 'surah';
export type AppPlace =
  | { kind: 'home' }
  | { kind: 'streak'; open: boolean }
  | { kind: 'help'; part: HelpPart; video?: string }
  | { kind: 'learning'; page: 'level' | 'week' }
  | { kind: 'view'; view: View }
  | { kind: 'mushaf'; page: number | null }
  | { kind: 'adhkar'; category: string | null }
  | { kind: 'hadith'; id: number | null }
  /** A screen that opens one of its own parts (askedPart.ts). */
  | { kind: 'part'; view: View; part: string }
  | { kind: 'skill'; speed: boolean; mode: SkillMode | null }
  | { kind: 'occasions'; id: string | null }
  | { kind: 'friends'; requests: boolean }
  /** friend: a number is the player's id, a text is the player's fixed code (MT-....). null: the list. */
  | { kind: 'chat'; friend: number | string | null }
  | { kind: 'chat-screen'; screen: 'new' | 'requests' | 'settings' }
  /** The groups open it themselves (groupStore.ts) when the address is theirs already. */
  | { kind: 'group'; route: string; own: boolean }
  /** The page inside the settings is opened by who listens to it (settingsPage.ts, supportStore.ts, adminSection.ts). */
  | { kind: 'settings' };

/** The fixed code of a player, as api/_lib/uniquePlayerId.ts makes it. */
export const PLAYER_CODE = /^MT-[A-Z0-9]{4,12}$/i;
export const chatRoute = (code: string): string => `/chat/${code.toUpperCase()}`;

/** The names of the older addresses /challenges/<name>. */
const QUIZ_ALIASES: Record<string, string> = {
  general: 'general', seerah: 'seerah', akida: 'akida', aqeedah: 'akida', figh: 'figh', fiqh: 'figh',
  hadith: 'hadith', tafseer: 'tafseer', history: 'history', arabia: 'arabia',
};
const SKILL_MODES: readonly string[] = ['audio', 'complete', 'surah'];

const numberIn = (text: string | null | undefined, max: number): number | null => {
  const n = /^\d{1,4}$/.test(text || '') ? Number(text) : 0;
  return n >= 1 && n <= max ? n : null;
};
const decoded = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** The path of an address of the app, without the name of the site. */
export const pathOf = (route: string): string => {
  const path = String(route || '').trim().replace(/^https?:\/\/[^/]+/i, '');
  return path.startsWith('/') ? path : `/${path}`;
};

/** null: not a place of the app (or one that AppContext opens by its own rule: a room, a running game). */
export function readPlace(route: string): AppPlace | null {
  const path = pathOf(route);
  const [bare] = path.split(/[?#]/);
  const query = new URLSearchParams(path.split('#')[0].split('?')[1] || '');
  let parts = bare.split('/').filter(Boolean).map(decoded);
  const name = (i: number) => (parts[i] || '').toLowerCase();

  if (readGroupRoute(path)) return { kind: 'group', route: path, own: true };
  // The older addresses ?view=mushaf
  if (parts.length === 0 && ['mushaf', 'adhkar', 'occasions'].includes(query.get('view') || '')) parts = [query.get('view')!];
  if (parts.length === 0) {
    if (query.get('streak') === '1') return { kind: 'streak', open: query.get('gift') === '1' };
    return query.get('roomId') || query.get('room') || query.get('code') ? null : { kind: 'home' };
  }
  // /library/hadith/1 is /hadith/1
  if (name(0) === 'library' && parts.length > 1) parts = parts.slice(1);

  switch (name(0)) {
    case 'home': return { kind: 'home' };
    case 'streak': return { kind: 'streak', open: true };
    case 'help': {
      const part = HELP_PARTS.find((p) => p === name(1)) ?? 'questions';
      // One that is not there, or hidden from the player, opens the list of videos (HelpWindow)
      return part === 'videos' && parts[2] ? { kind: 'help', part, video: name(2) } : { kind: 'help', part };
    }
    case 'level': return { kind: 'learning', page: 'level' };
    case 'week': return { kind: 'learning', page: 'week' };
    case 'library': return { kind: 'view', view: 'library' };
    case 'leaderboard':
    case 'scores': return { kind: 'view', view: 'scores' };

    case 'mushaf':
    case 'quran': {
      const surah = name(1) === 'surah' ? numberIn(parts[2], 114) : null;
      const page = surah ? surahStartPages[surah] : numberIn(name(1) === 'page' ? parts[2] : query.get('page'), 604);
      return { kind: 'mushaf', page };
    }
    case 'adhkar': return { kind: 'adhkar', category: parts[1] || query.get('type') || query.get('category') || query.get('id') || null };
    case 'hadith': return { kind: 'hadith', id: numberIn(parts[1], 999) };
    case 'book': return parts[1] ? { kind: 'part', view: 'book', part: parts[1] } : { kind: 'view', view: 'book' };
    case 'encyclopedia': return parts[1] ? { kind: 'part', view: 'encyclopedia', part: parts[1] } : { kind: 'view', view: 'encyclopedia' };
    case 'videos':
    case 'islamic_videos': {
      const video = parts[2] || parts[1];
      return video ? { kind: 'part', view: 'islamic_videos', part: video } : { kind: 'view', view: 'islamic_videos' };
    }

    case 'challenges': {
      const mode = SKILL_MODES.includes(name(2)) ? (name(2) as SkillMode) : null;
      if (name(1) === 'skills') return { kind: 'skill', speed: false, mode };
      if (name(1) === 'speed') return { kind: 'skill', speed: true, mode };
      if (name(1) === 'groups') return { kind: 'view', view: name(2) === 'new' ? 'group_create' : 'group_join' };
      if (name(1) === 'city') return { kind: 'view', view: 'city' };
      const quiz = QUIZ_ALIASES[name(1) === 'quiz' ? name(2) : name(1)];
      if (quiz) return { kind: 'part', view: 'islamic_quiz', part: quiz };
      return { kind: 'view', view: name(1) === 'quiz' ? 'islamic_quiz' : 'challenges' };
    }
    case 'islamic_quiz': return { kind: 'view', view: 'islamic_quiz' };
    case 'skills_menu': return { kind: 'skill', speed: false, mode: null };
    case 'speed_menu': return { kind: 'skill', speed: true, mode: null };
    case 'group_menu': return { kind: 'view', view: 'group_menu' };
    case 'group_join': return { kind: 'view', view: 'group_join' };
    case 'group_create': return { kind: 'view', view: 'group_create' };
    case 'city': return { kind: 'view', view: 'city' };
    case 'daily-chest-challenge':
    case 'chest-challenge':
    case 'daily_chest_challenge': return { kind: 'view', view: 'daily_chest_challenge' };

    case 'occasions': return { kind: 'occasions', id: query.get('id') || query.get('occasion') || parts[1] || null };

    case 'friends': {
      const friend = Number(query.get('chat'));
      if (Number.isSafeInteger(friend) && friend > 0) return { kind: 'chat', friend };
      return { kind: 'friends', requests: name(1) === 'requests' || query.get('tab') === 'requests' };
    }
    case 'chat': {
      if (name(1) === 'new' || name(1) === 'requests' || name(1) === 'settings') return { kind: 'chat-screen', screen: name(1) as 'new' | 'requests' | 'settings' };
      if (name(1) === 'invites') return { kind: 'group', route: '/group?open=invites', own: false };
      if (name(1) === 'group') {
        const route = `/group?open=${parts[2] || 'list'}`;
        return { kind: 'group', route: readGroupRoute(route) ? route : '/group?open=list', own: false };
      }
      return { kind: 'chat', friend: PLAYER_CODE.test(parts[1] || '') ? parts[1].toUpperCase() : null };
    }

    case 'settings': return { kind: 'settings' };
    // /admin alone is the dashboard itself, which checks who opens it (App.tsx)
    case 'admin': return parts[1] ? { kind: 'settings' } : null;
    default: return null;
  }
}

/** /library/hadith/5, /settings/notifications, /chat...: more than the name of one screen. */
export function hasInnerPlace(route: string): boolean {
  const parts = pathOf(route).split(/[?#]/)[0].split('/').filter(Boolean);
  return readPlace(route) !== null && (parts.length > 1 || ['chat', 'streak', 'help', 'level', 'week'].includes(parts[0]));
}
