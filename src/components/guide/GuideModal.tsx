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
  ArrowRight, Bell, BookOpen, BookOpenText, CalendarCheck, ChartNoAxesColumn, ChevronDown, ChevronLeft,
  CircleDot, CircleHelp, Clock, Coins, Compass, Crown, Files, Flame, Frame, Gamepad2, Gift, Globe,
  House, IdCard, Library, ListChecks, Medal, Quote, ScrollText, ShoppingBag, Snowflake, Sun, Target, Zap, Image, KeyRound, LogIn, Mail, RotateCcw, Scale, Search, ShieldCheck,
  SlidersHorizontal, Smartphone, Star, Timer, Trash2, Trophy, User, UserCheck, UserPlus, Users,
  UserX, WifiOff, X, type LucideIcon,
} from 'lucide-react';
import {
  APP_GUIDE_SUBTITLE, APP_GUIDE_TITLE, GUIDE_TOPICS, findGuideTopic,
  type GuideIcon, type GuideTopic,
} from '../../content/guide';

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
  frame: Frame,
  bell: Bell,
  shield: ShieldCheck,
  trash: Trash2,
  flame: Flame,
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
};

interface GuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Open this topic directly; without it the full guide opens on the topics list. */
  topicId?: string;
  /** Full guide only: list just these topics (e.g. the visitor's guide). Default: all. */
  topicIds?: readonly string[];
}

/** The collapsible sections of one topic (the first one open). */
const TopicSections: React.FC<{ topic: GuideTopic }> = ({ topic }) => {
  const [openId, setOpenId] = useState<string | null>(topic.sections[0]?.id ?? null);
  return (
    <>
      {topic.sections.map((section) => {
        const isOpenSection = openId === section.id;
        const Icon = GUIDE_ICONS[section.icon] ?? CircleHelp;
        const panelId = `guide-${topic.id}-${section.id}`;
        return (
          <div key={section.id} className={`rounded-2xl transition-colors ${isOpenSection ? 'bg-slate-50' : ''}`}>
            <button
              type="button"
              onClick={() => setOpenId(isOpenSection ? null : section.id)}
              aria-expanded={isOpenSection}
              aria-controls={panelId}
              className="w-full flex items-center gap-3 px-3 py-3 text-right rounded-2xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="w-8 h-8 rounded-xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" strokeWidth={2.2} />
              </span>
              <span className={`flex-1 text-sm sm:text-[15px] ${isOpenSection ? 'font-black text-brand-emerald' : 'font-bold text-slate-700'}`}>
                {section.title}
              </span>
              <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isOpenSection ? 'rotate-180' : ''}`} />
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
                  <ul className="pr-14 pl-4 pb-4 space-y-2.5">
                    {section.items.map((item, i) => (
                      <li key={i} className="relative text-[13px] sm:text-sm text-slate-600 font-medium leading-7">
                        <span className="absolute -right-3 top-3 w-1 h-1 rounded-full bg-slate-400" aria-hidden="true" />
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
    </>
  );
};

export const GuideModal: React.FC<GuideModalProps> = ({ isOpen, onClose, topicId, topicIds }) => {
  const fixedTopic = findGuideTopic(topicId);
  const listedTopics = topicIds ? GUIDE_TOPICS.filter((t) => topicIds.includes(t.id)) : GUIDE_TOPICS;
  // Full guide: the topic chosen from the list (null = the list).
  const [pickedId, setPickedId] = useState<string | null>(null);
  const topic = fixedTopic ?? findGuideTopic(pickedId);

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

  const title = topic ? topic.title : APP_GUIDE_TITLE;
  const subtitle = topic ? topic.subtitle : APP_GUIDE_SUBTITLE;
  const HeaderIcon = topic && !fixedTopic ? GUIDE_ICONS[topic.icon] ?? BookOpen : BookOpen;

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
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {topic && !fixedTopic && (
              <button
                type="button"
                onClick={() => setPickedId(null)}
                className="w-9 h-9 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title={APP_GUIDE_TITLE}
                aria-label={`رجوع إلى ${APP_GUIDE_TITLE}`}
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            )}
            <div className="w-10 h-10 rounded-2xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center shrink-0">
              <HeaderIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="guide-title" className="text-base sm:text-lg font-black text-slate-800 truncate">{title}</h3>
              <p className="text-xs text-slate-400 font-bold">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="إغلاق"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-4 py-3 space-y-1">
          {topic ? (
            <TopicSections key={topic.id} topic={topic} />
          ) : (
            listedTopics.map((t) => {
              const Icon = GUIDE_ICONS[t.icon] ?? CircleHelp;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPickedId(t.id)}
                  className="w-full flex items-center gap-3 px-3 py-3 text-right rounded-2xl hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span className="w-8 h-8 rounded-xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" strokeWidth={2.2} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm sm:text-[15px] font-bold text-slate-700">{t.title}</span>
                    <span className="block text-xs text-slate-400 font-bold">{t.subtitle}</span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              );
            })
          )}
        </div>
      </motion.div>
    </div>,
    document.body
  );
};

/** Small "دليل" button that opens one topic (or the full guide without topicId). */
export const GuideButton: React.FC<{ topicId?: string; className?: string; text?: string }> = ({ topicId, className = '', text = 'دليل' }) => {
  const [isOpen, setIsOpen] = useState(false);
  const label = findGuideTopic(topicId)?.title ?? APP_GUIDE_TITLE;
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
      <GuideModal isOpen={isOpen} onClose={() => setIsOpen(false)} topicId={topicId} />
    </>
  );
};

export default GuideModal;
