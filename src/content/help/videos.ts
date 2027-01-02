/**
 * "المساعدة": the videos that explain the app. They are the app's own files, upright (9:16), and no other site is asked for
 * them: public/help-videos/<id>.mp4, and its picture <id>.jpg. The Android app plays them from our site: packed inside, they
 * would take it near the size Google Play allows (npm run android:sync leaves them out).
 */
import { Capacitor } from '@capacitor/core';
import { NATIVE_API_ORIGIN } from '../../lib/playerSession';
import type { GuideNeed } from '../guide/types';

export interface HelpVideo {
  id: string;
  title: string;
  seconds: number;
  /** Shown only while this is shown to the player. */
  needs?: GuideNeed;
}

export const HELP_VIDEOS: readonly HelpVideo[] = [
  { id: 'new-group', title: 'إنشاء مجموعة', seconds: 47, needs: 'groups' },
  { id: 'group-challenge', title: 'إنشاء تحدٍّ جماعي', seconds: 103 },
  { id: 'matin-chat', title: 'استخدام متين شات', seconds: 121, needs: 'chat' },
  { id: 'install-iphone', title: 'تثبيت متين على الآيفون', seconds: 36 },
  { id: 'install-android', title: 'تثبيت متين على الأندرويد', seconds: 25 },
  { id: 'install-computer', title: 'تثبيت متين على الكمبيوتر', seconds: 30 },
];

export const videoFile = (video: HelpVideo) => `${Capacitor.isNativePlatform() ? NATIVE_API_ORIGIN : ''}/help-videos/${video.id}.mp4`;
export const videoPicture = (video: HelpVideo) => `/help-videos/${video.id}.jpg`;

/** 1:05 */
export const clock = (seconds: number): string => {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const SPEEDS = [1, 1.25, 1.5, 2, 0.75] as const;
export const nextSpeed = (now: number): number => SPEEDS[(SPEEDS.findIndex((s) => s === now) + 1) % SPEEDS.length];
