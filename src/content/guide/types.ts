/**
 * "دليل متين": the shape of the guide content. One file per topic in src/content/guide/,
 * gathered in index.ts, drawn by src/components/guide/GuideModal.tsx.
 * Numbers in the texts are imported from the server rules (api/_lib) wherever they exist.
 * No emoji anywhere: icons are names, drawn with lucide-react by the component.
 */

/** Icon names (GuideModal maps each to a lucide-react icon). */
export type GuideIcon =
  | 'book' | 'users' | 'settings' | 'invite' | 'play' | 'points' | 'tie' | 'cup'
  | 'connection' | 'host' | 'timer' | 'kicked' | 'again' | 'faq'
  | 'home' | 'login' | 'compass' | 'device' | 'search' | 'requests' | 'profile' | 'mail'
  | 'user' | 'key' | 'image' | 'mic' | 'frame' | 'bell' | 'shield' | 'trash'
  | 'flame' | 'gift' | 'calendar' | 'medal' | 'mushaf' | 'pages'
  | 'speed' | 'freeze' | 'quiz' | 'store' | 'coins' | 'ranking' | 'target'
  | 'library' | 'clock' | 'tasbih' | 'sun' | 'hadith' | 'globe' | 'quote' | 'rocket';

/** What a part of the guide is about, when it can be hidden from the player (GuideModal reads each). */
export type GuideNeed = 'chat' | 'chat-images' | 'chat-voice' | 'chat-privacy' | 'groups' | 'group-links' | 'group-images' | 'group-voice';

/** One collapsible section: a title and its lines. */
export interface GuideSection {
  id: string;
  icon: GuideIcon;
  title: string;
  items: string[];
  /** Shown only while this feature is shown to the player (GuideModal). */
  needs?: GuideNeed;
}

/** One topic of the guide (opened alone by its "دليل" button, or from the full guide). */
export interface GuideTopic {
  id: string;
  icon: GuideIcon;
  title: string;
  /** Short line under the title. */
  subtitle: string;
  /** Listed in the full guide only while this is shown to the player. */
  needs?: GuideNeed;
  sections: GuideSection[];
}
