/**
 * "المساعدة": the button of the top bar (in the place of "عن التطبيق") and the row in the settings. A search over three
 * parts: the questions, the videos and "دليل متين"; under them the way to the admins. Opened with helpStore.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronLeft, Play, Search, X } from 'lucide-react';
import { GUIDE_TOPICS } from '../../content/guide';
import { HELP_QUESTIONS } from '../../content/help/questions';
import { readyVideos, type HelpVideo } from '../../content/help/videos';
import { useApp } from '../../contexts/AppContext';
import { useBackLayer } from '../../lib/backLayers';
import { useChatOn } from '../../lib/chatStore';
import { searchHelp, type HelpAnswer } from '../../lib/helpSearch';
import { helpStore, useHelp, type HelpPart } from '../../lib/helpStore';
import { supportStore, useSupport } from '../../lib/supportStore';
import { useAboveKeyboard } from '../chat/ChatWindow';
import { GuideModal, useShown } from '../guide/GuideModal';

const PART_NAMES: Record<HelpPart, string> = { questions: 'الأسئلة', videos: 'الفيديوهات', guide: 'الدليل' };
const CARD = 'rounded-[18px] bg-white dark:bg-obsidian-900 px-4 divide-y divide-[#f0f1ed] dark:divide-regalGold-500/15';
const ROUND = 'w-10 h-10 shrink-0 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-obsidian-850 cursor-pointer';
const SOFT = 'text-[#68716b] dark:text-regalGold-300/80';

export const HelpWindow: React.FC = () => {
  const { isOpen } = useHelp();
  return isOpen ? <OpenHelp /> : null;
};

const OpenHelp: React.FC = () => {
  const app = useApp();
  const { part: asked } = useHelp();
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [topicId, setTopicId] = useState<string>();
  const [video, setVideo] = useState<HelpVideo | null>(null);
  const shown = useShown();
  const chatOn = useChatOn();
  const support = useSupport();

  useBackLayer(true, helpStore.close);
  useBackLayer(video !== null, () => setVideo(null));
  useAboveKeyboard(box, true);
  // Is there somebody to write to? Asked when the page opens, as the settings do
  useEffect(() => supportStore.look(), [app.playerId]);

  const questions = HELP_QUESTIONS.filter(({ needs }) => (needs === 'chat-switch' ? chatOn : shown({ needs })));
  const topics = GUIDE_TOPICS.filter(shown).map((t) => ({ ...t, sections: t.sections.filter(shown) }));
  const videos = readyVideos().filter(shown);
  const parts = (Object.keys(PART_NAMES) as HelpPart[]).filter((p) => p !== 'videos' || videos.length > 0);
  const part = parts.includes(asked) ? asked : 'questions';
  const found = searchHelp(text, { questions, videos, topics });

  return (
    <div className="fixed inset-0 z-50 md:flex md:items-center md:justify-center md:p-4 bg-[#f5f5f2] dark:bg-obsidian-950 md:bg-black/50 md:dark:bg-black/60" dir="rtl">
      <div
        ref={box} role="dialog" aria-modal="true" aria-label="المساعدة"
        className="absolute md:relative inset-x-0 top-[var(--chat-top,0px)] md:top-0 h-[var(--chat-height,100dvh)] md:h-[min(86dvh,760px)] w-full md:max-w-xl flex flex-col overflow-hidden bg-[#f5f5f2] dark:bg-obsidian-950 text-[#22302a] dark:text-regalGold-100 text-right md:rounded-[20px] md:shadow-xl pt-[env(safe-area-inset-top,0px)] md:pt-0"
      >
        <header className="shrink-0 px-4 pt-3 pb-2 flex items-center gap-1.5">
          <button type="button" onClick={helpStore.close} aria-label="رجوع" className={`${ROUND} -mr-2`}><ArrowRight className="w-[22px] h-[22px]" aria-hidden="true" /></button>
          <h2 className="text-xl font-extrabold">المساعدة</h2>
        </header>
        <div className="shrink-0 px-4">
          <label className="h-12 px-3.5 flex items-center gap-2.5 rounded-[14px] bg-white dark:bg-obsidian-900 focus-within:ring-2 focus-within:ring-[#065f46]/30">
            <Search className={`w-[19px] h-[19px] shrink-0 ${SOFT}`} aria-hidden="true" />
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} enterKeyHint="search" aria-label="ابحث عن سؤالك" placeholder="ابحث عن سؤالك" className="flex-1 min-w-0 bg-transparent text-base text-right outline-none placeholder:text-[#7b837e]" />
            {text && <button type="button" onClick={() => setText('')} aria-label="مسح البحث" className={`${ROUND} -ml-2.5`}><X className="w-4 h-4" aria-hidden="true" /></button>}
          </label>
          {!found && (
            <div role="tablist" aria-label="أقسام المساعدة" className="mt-4 p-1 flex rounded-[13px] bg-[#e9eae5] dark:bg-obsidian-900">
              {parts.map((p) => (
                <button key={p} type="button" role="tab" aria-selected={p === part} onClick={() => helpStore.show(p)}
                  className={`flex-1 min-h-10 rounded-[10px] text-[15px] font-bold cursor-pointer transition-colors ${p === part ? 'bg-white dark:bg-obsidian-800 text-[#065f46] dark:text-holyEmerald-300 shadow-sm' : 'text-[#5f6862] dark:text-regalGold-300/80'}`}>
                  {PART_NAMES[p]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div key={found ? 'found' : part} className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4">
          {found ? (
            found.answers.length + found.videos.length === 0
              ? <p role="status" className={`py-10 text-center text-[15px] leading-relaxed ${SOFT}`}>لم نجد جواباً لهذا. جرّب كلمة أخرى.</p>
              : <div className="space-y-4">
                  {found.videos.length > 0 && <Videos videos={found.videos} onPlay={setVideo} />}
                  {found.answers.length > 0 && <Answers answers={found.answers} />}
                </div>
          ) : part === 'questions' ? (
            <Answers answers={questions.map((q) => ({ id: q.id, title: q.question, lines: [q.answer] }))} />
          ) : part === 'videos' ? (
            <Videos videos={videos} onPlay={setVideo} />
          ) : (
            <div className="space-y-3.5">
              <div className={CARD}>{topics.map((t) => <Row key={t.id} title={t.title} onClick={() => setTopicId(t.id)} />)}</div>
              <div className={CARD}><Row title="عن التطبيق" onClick={() => app.setShowAboutModal(true)} /></div>
            </div>
          )}
        </div>

        {support.visible && (
          <p className={`shrink-0 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-[15px] ${SOFT}`}>
            لم تجد جوابك؟
            <button type="button" data-help-support onClick={() => supportStore.open()} className="min-h-11 px-1.5 font-bold text-[#065f46] dark:text-holyEmerald-300 cursor-pointer">تواصل مع الإدارة</button>
          </p>
        )}

        {video && <Player video={video} onClose={() => setVideo(null)} />}
      </div>
      <GuideModal isOpen={topicId !== undefined} topicId={topicId} onClose={() => setTopicId(undefined)} />
    </div>
  );
};

const Row: React.FC<{ title: string; onClick: () => void }> = ({ title, onClick }) => (
  <button type="button" aria-haspopup="dialog" onClick={onClick} className="w-full min-h-[54px] py-3 flex items-center justify-between gap-3 text-right cursor-pointer">
    <span className="text-base font-bold">{title}</span>
    <ChevronLeft className="w-[18px] h-[18px] shrink-0 text-[#9aa39d]" aria-hidden="true" />
  </button>
);

/** One answer is open at a time; all are closed at first. */
const Answers: React.FC<{ answers: HelpAnswer[] }> = ({ answers }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className={CARD}>
      {answers.map(({ id, title, lines, from }) => {
        const isOpen = id === openId;
        return (
          <div key={id}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? null : id)} className="w-full min-h-[54px] py-3 flex items-center justify-between gap-3 text-right cursor-pointer">
              <span className="min-w-0">
                <span className={`block text-base font-bold leading-relaxed ${isOpen ? 'text-[#065f46] dark:text-holyEmerald-300' : ''}`}>{title}</span>
                {from && <span className={`block text-xs ${SOFT}`}>{from}</span>}
              </span>
              <ChevronDown className={`w-[18px] h-[18px] shrink-0 text-[#9aa39d] transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {isOpen && (
              <div className={`pb-4 space-y-2 text-[15px] leading-[1.8] ${SOFT}`}>
                {lines.map((line) => <p key={line}>{line}</p>)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

const Videos: React.FC<{ videos: HelpVideo[]; onPlay: (video: HelpVideo) => void }> = ({ videos, onPlay }) => (
  <div className="space-y-4">
    {videos.map((v) => (
      <button key={v.id} type="button" aria-haspopup="dialog" onClick={() => onPlay(v)} className="w-full flex items-center gap-4 text-right cursor-pointer">
        <span className="w-[104px] h-[76px] shrink-0 rounded-2xl flex items-center justify-center bg-[#dff0e7] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300">
          <Play className="w-5 h-5 fill-current" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-[17px] font-bold">{v.title}</span>
          <span className={`block mt-0.5 text-sm ${SOFT}`}>{v.length}</span>
        </span>
      </button>
    ))}
  </div>
);

/** YouTube is asked for nothing until a video is pressed. */
const Player: React.FC<{ video: HelpVideo; onClose: () => void }> = ({ video, onClose }) => (
  <div role="dialog" aria-modal="true" aria-label={video.title} className="absolute inset-0 z-10 flex flex-col bg-black text-white pt-[env(safe-area-inset-top,0px)] md:pt-0 pb-[env(safe-area-inset-bottom,0px)]">
    <div className="shrink-0 h-14 px-3 flex items-center gap-2">
      <button type="button" onClick={onClose} aria-label="إغلاق الفيديو" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"><X className="w-5 h-5" aria-hidden="true" /></button>
      <span className="min-w-0 font-bold truncate">{video.title}</span>
    </div>
    <iframe
      src={`https://www.youtube-nocookie.com/embed/${video.youtubeId}?autoplay=1&playsinline=1&rel=0`}
      title={video.title} className="flex-1 min-h-0 w-full border-0"
      allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture" allowFullScreen
    />
  </div>
);
