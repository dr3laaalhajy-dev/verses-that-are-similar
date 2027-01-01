/**
 * "المساعدة": the videos that explain the app, hosted on YouTube. One without a youtubeId is not shown, and with
 * none of them the whole "الفيديوهات" part is hidden. They are upright (9:16).
 */
import type { GuideNeed } from '../guide/types';

export interface HelpVideo {
  id: string;
  title: string;
  length: string;
  /** What comes after "v=", youtu.be/ or shorts/ : 11 characters. */
  youtubeId: string;
  /** Shown only while this is shown to the player. */
  needs?: GuideNeed;
}

export const HELP_VIDEOS: readonly HelpVideo[] = [
  { id: 'new-group', title: 'إنشاء مجموعة', length: '47 ثانية', youtubeId: 'CRMR7r1K5aU', needs: 'groups' },
  { id: 'group-challenge', title: 'إنشاء تحدٍّ جماعي', length: 'دقيقة و43 ثانية', youtubeId: '8Pa83GvTh-A' },
  { id: 'matin-chat', title: 'استخدام متين شات', length: 'دقيقتان', youtubeId: '2_-N4dFn7Hk', needs: 'chat' },
];

const YOUTUBE_ID = /^[\w-]{11}$/;
export const readyVideos = (videos: readonly HelpVideo[] = HELP_VIDEOS): HelpVideo[] => videos.filter((v) => YOUTUBE_ID.test(v.youtubeId));
