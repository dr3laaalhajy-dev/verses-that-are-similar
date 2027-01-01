/**
 * "دليل متين": one guide window for every topic (a centered dialog above every layer,
 * collapsible sections, RTL). The text is in src/content/guide/ (one file per topic).
 *   <GuideModal topicId="group" />  opens one topic directly (its "دليل" button).
 *   <GuideModal />                  opens the full guide: the topics list, then a topic.
 */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight, Bell, BookOpen, BookOpenText, CalendarCheck, ChartNoAxesColumn, ChevronLeft, Minus, Plus, Rocket,
  CircleDot, CircleHelp, Clock, Coins, Compass, Crown, Files, Frame, Gamepad2, Gift, Globe,
  House, IdCard, Library, ListChecks, Medal, Mic, Quote, ScrollText, ShoppingBag, Snowflake, Sun, Target, Zap, Image, KeyRound, LogIn, Mail, RotateCcw, Scale, Search, ShieldCheck,
  SlidersHorizontal, Smartphone, Star, Timer, Trash2, Trophy, User, UserCheck, UserPlus, Users,
  UserX, WifiOff, X, type LucideIcon,
} from 'lucide-react';
import { StreakFlame } from '../StreakFlame';
import {
  APP_GUIDE_SUBTITLE, APP_GUIDE_TITLE, GUIDE_TOPICS, findGuideTopic,
  type GuideIcon, type GuideNeed, type GuideTopic,
} from '../../content/guide';
import { useBackLayer } from '../../lib/backLayers';
import { useChatImages, useChatOffered, useChatVoice } from '../../lib/chatStore';
import { useGroups } from '../../lib/groupStore';
import { useChatPrivacyShown } from '../../lib/presenceStore';

export const GUIDE_ICONS: Record<GuideIcon, LucideIcon> = {
  book: BookOpen,
  users: Users,
  settings: SlidersHorizontal,
  invite: UserPlus,
  play: Gamepad2,
  points: Star,
  tie: Scale,
  cup: Trophy,
  connection: WifiOff,
  host: Crown,
  timer: Timer,
  kicked: UserX,
  again: RotateCcw,
  faq: CircleHelp,
  home: House,
  login: LogIn,
  compass: Compass,
  device: Smartphone,
  search: Search,
  requests: UserCheck,
  profile: IdCard,
  mail: Mail,
  user: User,
  key: KeyRound,
  image: Image,
  mic: Mic,
  frame: Frame,
  bell: Bell,
  shield: ShieldCheck,
  trash: Trash2,
  flame: StreakFlame,
  gift: Gift,
  calendar: CalendarCheck,
  medal: Medal,
  mushaf: BookOpenText,
  pages: Files,
  speed: Zap,
  freeze: Snowflake,
  quiz: ListChecks,
  store: ShoppingBag,
  coins: Coins,
  ranking: ChartNoAxesColumn,
  target: Target,
  library: Library,
  clock: Clock,
  tasbih: CircleDot,
  sun: Sun,
  hadith: ScrollText,
  globe: Globe,
  quote: Quote,
  rocket: Rocket,
};

/** Calm icon colors of the topics list, in turn: green, amber, blue, violet, orange. */
const TOPIC_COLORS = [
  { bg: '#d1fae5', fg: '#065f46' },
  { bg: '#fef3c7', fg: '#92400e' },
  { bg: '#dbeafe', fg: '#1e3a8a' },
  { bg: '#ede9fe', fg: '#4c1d95' },
  { bg: '#ffedd5', fg: '#9a3412' },
] as const;

interface GuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Open this topic directly; without it the full guide opens on the topics list. */
  topicId?: string;
  /** Or this one, made for one page and not listed in the full guide. */
  topic?: GuideTopic;
  /** Full guide only: list just these topics (e.g. the visitor's guide). Default: all. */
  topicIds?: readonly string[];
}

/** Is what a part of the guide is about shown to this player now? */
export function useShown(): (part: { needs?: GuideNeed }) => boolean {
  const chat = useChatOffered();
  const images = useChatImages();
  const voice = useChatVoice();
  const privacy = useChatPrivacyShown();
  const { on: groups, links } = useGroups();
  const shown: Record<GuideNeed, boolean> = {
    chat, 'chat-images': images, 'chat-voice': voice, 'chat-privacy': privacy, groups, 'group-links': groups && Boolean(links), 'group-images': groups && images, 'group-voice': groups && voice,
  };
  return ({ needs }) => !needs || shown[needs];
}

/** The sections of one topic: plain numbered rows, all closed at first, one open at a time. */
const TopicSections: React.FC<{ topic: GuideTopic }> = ({ topic }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = useShown();
  return (
    <div className="divide-y-[0.5px] divide-[#e7e5e4]">
      {topic.sections.filter(shown).map((section, index) => {
        const isOpenSection = openId === section.id;
        const panelId = `guide-${topic.id}-${section.id}`;
        const Sign = isOpenSection ? Minus : Plus;
        return (
          <div key={section.id}>
            <button
              type="button"
              onClick={() => setOpenId(isOpenSection ? null : section.id)}
              aria-expanded={isOpenSection}
              aria-controls={panelId}
              className="w-full flex items-center gap-3 py-3.5 text-right cursor-pointer outline-none focus-visible:bg-[#faf8f2]"
            >
              <span className="w-6 h-6 rounded-full bg-[#f0efe9] text-[#57534e] text-xs font-bold flex items-center justify-center shrink-0">
                {(index + 1).toLocaleString('ar-EG')}
              </span>
              <span className={`flex-1 text-[15px] font-bold ${isOpenSection ? 'text-[#064e3b]' : 'text-[#292524]'}`}>
                {section.title}
              </span>
              <Sign className={`w-[18px] h-[18px] shrink-0 ${isOpenSection ? 'text-[#064e3b]' : 'text-[#a8a29e]'}`} aria-hidden="true" />
            </button>
            <AnimatePresence initial={false}>
              {isOpenSection && (
                <motion.div
                  id={panelId}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <ul className="pr-9 pl-1 pb-4 space-y-2">
                    {section.items.map((item, i) => (
                      <li key={i} className="relative text-sm leading-[1.9] text-[#44403c]">
                        <span className="absolute -right-3 top-[0.8em] w-1 h-1 rounded-full bg-[#a8a29e]" aria-hidden="true" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
};

export const GuideModal: React.FC<GuideModalProps> = ({ isOpen, onClose, topicId, topic: ownTopic, topicIds }) => {
  useBackLayer(isOpen, onClose);
  const shown = useShown();
  // An address can ask for any topic: one that is hidden from this player opens the list
  const askedTopic = findGuideTopic(topicId);
  const fixedTopic = ownTopic ?? (askedTopic && shown(askedTopic) ? askedTopic : null);
  const listedTopics = GUIDE_TOPICS.filter((t) => (!topicIds || topicIds.includes(t.id)) && shown(t));
  // Full guide: the topic chosen from the list (null = the list).
  const [pickedId, setPickedId] = useState<string | null>(null);
  const topic = fixedTopic ?? findGuideTopic(pickedId);
  // From a topic to the list, then out of the guide.
  useBackLayer(isOpen && !fixedTopic && pickedId !== null, () => setPickedId(null));

  useEffect(() => { if (!isOpen) setPickedId(null); }, [isOpen]);

  // Esc closes; the page behind does not scroll while the guide is open.
  useEffect(() => {
    if (!isOpen) return;
    const html = document.documentElement;
    const prevHtml = html.style.overflow;
    const prevBody = document.body.style.overflow;
    html.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      html.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const closeButton = (light: boolean) => (
    <button
      type="button"
      onClick={onClose}
      className={`w-[34px] h-[34px] rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
        light ? 'bg-white/[0.16] hover:bg-white/25 text-white' : 'bg-[#f0efe9] hover:bg-[#e7e5e4] text-[#57534e]'
      }`}
      title="إغلاق"
      aria-label="إغلاق"
    >
      <X className="w-[18px] h-[18px]" />
    </button>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[100050] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] px-4 py-6"
      onClick={onClose}
    >
      <motion.div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16 }}
        style={{ maxHeight: '85dvh' }}
        className="w-full max-w-lg max-h-[85vh] bg-white rounded-3xl shadow-2xl flex flex-col overflow-hidden text-right font-sans"
        onClick={(e) => e.stopPropagation()}
      >
        {topic ? (
          <>
            {/* Inside a topic: a green bar, then where you are */}
            <div className="bg-[#064e3b] text-white px-4 py-3.5 flex items-center gap-3 shrink-0">
              {!fixedTopic && (
                <button
                  type="button"
                  onClick={() => setPickedId(null)}
                  className="w-[34px] h-[34px] rounded-full bg-white/[0.16] hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title={APP_GUIDE_TITLE}
                  aria-label={`رجوع إلى ${APP_GUIDE_TITLE}`}
                >
                  <ArrowRight className="w-[18px] h-[18px]" />
                </button>
              )}
              <div className="flex-1 min-w-0">
                <h3 id="guide-title" className="text-[17px] font-bold truncate">{topic.title}</h3>
                <p className="text-xs text-[#a7f3d0] font-semibold truncate">{topic.subtitle}</p>
              </div>
              {closeButton(true)}
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-3">
              <p className="text-xs text-[#78716c] font-semibold pt-3 pb-1">
                {APP_GUIDE_TITLE} / {topic.title}
              </p>
              <TopicSections key={topic.id} topic={topic} />
            </div>
          </>
        ) : (
          <>
            {/* The topics list */}
            <div className="px-5 pt-4 pb-2 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 id="guide-title" className="text-[19px] font-extrabold text-[#1c1917]">{APP_GUIDE_TITLE}</h3>
                  <p className="text-xs text-[#78716c] font-semibold">{APP_GUIDE_SUBTITLE}</p>
                </div>
                {closeButton(false)}
              </div>
              <p className="text-xs text-[#a8a29e] font-semibold mt-3">اختر قسماً لتفتحه</p>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
              {listedTopics.map((t, index) => {
                const Icon = GUIDE_ICONS[t.icon] ?? CircleHelp;
                const color = TOPIC_COLORS[index % TOPIC_COLORS.length];
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPickedId(t.id)}
                    className="w-full flex items-center gap-3.5 px-3 py-2.5 text-right rounded-2xl hover:bg-[#faf8f2] active:bg-[#faf8f2] focus-visible:bg-[#faf8f2] outline-none transition-colors cursor-pointer"
                  >
                    <span
                      className="w-[50px] h-[50px] rounded-full flex items-center justify-center shrink-0"
                      style={{ backgroundColor: color.bg, color: color.fg }}
                    >
                      <Icon className="w-6 h-6" strokeWidth={2} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-base font-bold text-[#1c1917]">{t.title}</span>
                      <span className="block text-xs text-[#78716c] font-semibold leading-5 line-clamp-2">{t.subtitle}</span>
                    </span>
                    <ChevronLeft className="w-5 h-5 text-[#a8a29e] shrink-0" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </>
        )}
      </motion.div>
    </div>,
    document.body
  );
};

/** Small "دليل" button that opens one topic (or the full guide without one). */
export const GuideButton: React.FC<{ topicId?: string; topic?: GuideTopic; className?: string; text?: string }> = ({ topicId, topic, className = '', text = 'دليل' }) => {
  const [isOpen, setIsOpen] = useState(false);
  const label = (topic ?? findGuideTopic(topicId))?.title ?? APP_GUIDE_TITLE;
  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-emerald/10 text-brand-emerald hover:bg-brand-emerald/15 text-xs font-black transition-colors active:scale-95 cursor-pointer shrink-0 ${className}`}
        title={label}
      >
        <CircleHelp className="w-4 h-4" />
        <span>{text}</span>
      </button>
      <GuideModal isOpen={isOpen} onClose={() => setIsOpen(false)} topicId={topicId} topic={topic} />
    </>
  );
};

export default GuideModal;
