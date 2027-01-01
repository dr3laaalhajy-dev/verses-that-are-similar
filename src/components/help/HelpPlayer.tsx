/**
 * The app's own player of the videos of "المساعدة": play, ten seconds back or on, a bar to move on, the speed (and twice as
 * fast while a finger stays on the picture), the sound, the whole screen, and the next video at the end. The bar fills from
 * the right, as the one drawn inside the videos.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, FastForward, Loader2, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { clock, nextSpeed, videoFile, type HelpVideo } from '../../content/help/videos';
import { stopOtherSounds } from '../../lib/voicePlayer';

const STEP = 10;
const HIDE_AFTER = 3000;
const HOLD_AFTER = 400;
const HOLD_SPEED = 2;
const ROUND = 'rounded-full flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-white';

interface Props { video: HelpVideo; next?: HelpVideo; full: boolean; onFull: (full: boolean) => void; onNext: (video: HelpVideo) => void; onClose: () => void }

export const HelpPlayer: React.FC<Props> = ({ video, next, full, onFull, onNext, onClose }) => {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<'playing' | 'paused' | 'ended' | 'failed'>('paused');
  const [waiting, setWaiting] = useState(true);
  const [at, setAt] = useState(0);
  const [total, setTotal] = useState(video.seconds);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [shown, setShown] = useState(true);
  /** Changes with every touch: the controls wait again before they hide. Untouched, they leave the start of the video soon. */
  const [touch, setTouch] = useState(0);

  const play = () => {
    stopOtherSounds();
    // A browser that refuses to start by itself leaves the play button there
    ref.current?.play().catch(() => setWaiting(false));
  };
  const toggle = () => { if (ref.current?.paused) play(); else ref.current?.pause(); };
  const moveTo = (seconds: number) => {
    const el = ref.current;
    if (!el) return;
    el.currentTime = Math.min(Math.max(0, seconds), total);
    setAt(el.currentTime);
    if (phase === 'ended') setPhase('paused');
  };
  const skip = (by: number) => moveTo((ref.current?.currentTime ?? 0) + by);

  useEffect(() => {
    const el = ref.current;
    box.current?.focus();
    play();
    // Out of the app: no voice goes on behind it
    const leave = () => { if (document.hidden) el?.pause(); };
    document.addEventListener('visibilitychange', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      el?.pause();
    };
  }, []);

  useEffect(() => {
    if (phase !== 'playing' || waiting || !shown) return;
    const timer = setTimeout(() => setShown(false), touch === 0 ? 800 : HIDE_AFTER);
    return () => clearTimeout(timer);
  }, [phase, waiting, shown, touch]);

  // A finger that stays on the picture: faster until it leaves, and then the speed that was
  const hold = useRef<{ timer?: ReturnType<typeof setTimeout>; held: boolean }>({ held: false });
  const [fast, setFast] = useState(false);
  const press = () => {
    clearTimeout(hold.current.timer);
    hold.current = { held: false };
    if (phase !== 'playing') return;
    hold.current.timer = setTimeout(() => {
      if (!ref.current || ref.current.paused) return;
      hold.current.held = true;
      ref.current.playbackRate = HOLD_SPEED;
      setShown(false);
      setFast(true);
    }, HOLD_AFTER);
  };
  const release = () => {
    clearTimeout(hold.current.timer);
    if (ref.current && hold.current.held) ref.current.playbackRate = speed;
    setFast(false);
  };
  useEffect(() => () => clearTimeout(hold.current.timer), []);

  const visible = (shown || phase !== 'playing') && !fast;
  const wake = () => { setShown(true); setTouch((n) => n + 1); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    wake();
    if (e.key === 'Escape') { e.stopPropagation(); if (full) onFull(false); else onClose(); return; }
    if (phase === 'failed') return;
    if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); toggle(); }
    // The bar fills to the left, so left is on
    if (e.key === 'ArrowLeft') { e.preventDefault(); skip(STEP); }
    if (e.key === 'ArrowRight') { e.preventDefault(); skip(-STEP); }
  };

  const done = total > 0 ? Math.min(100, (at / total) * 100) : 0;
  const hidden = visible ? 'opacity-100' : 'opacity-0 pointer-events-none';

  return (
    <div
      ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={video.title} onKeyDown={onKeyDown}
      // Not for the box itself: a touch on the picture focuses it, and then decides by its own click
      onFocus={(e) => { if (e.target !== e.currentTarget) wake(); }}
      onPointerMove={(e) => { if (e.pointerType === 'mouse' && !e.buttons) wake(); }}
      className={`${full ? 'fixed' : 'absolute'} inset-0 z-10 bg-[#03261c] text-white outline-none select-none overflow-hidden`}
    >
      <video
        ref={ref} src={videoFile(video)} playsInline preload="auto" muted={muted} disablePictureInPicture
        onContextMenu={(e) => e.preventDefault()}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setTotal(e.currentTarget.duration); }}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onPlay={() => setPhase('playing')}
        onPlaying={() => setWaiting(false)} onCanPlay={() => setWaiting(false)} onWaiting={() => setWaiting(true)}
        onPause={(e) => { if (!e.currentTarget.ended) setPhase('paused'); }}
        onEnded={() => setPhase('ended')}
        onError={() => { setWaiting(false); setPhase('failed'); }}
        // On an upright screen the picture grows until it fills it; the sides that are cut are empty
        className={`absolute inset-0 w-full h-full object-contain ${full ? 'portrait:object-cover' : ''}`}
      />

      {/* A touch on the picture shows the controls or hides them; one that stays is not a touch */}
      <div
        className="absolute inset-0 touch-none [-webkit-touch-callout:none]"
        onPointerDown={(e) => { if (e.button === 0 && e.isPrimary) press(); }}
        onPointerUp={release} onPointerCancel={release} onPointerLeave={release}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => { if (hold.current.held) { hold.current.held = false; return; } if (visible && phase === 'playing') setShown(false); else wake(); }}
      />
      {fast && phase === 'playing' && (
        <div role="status" className="absolute inset-x-0 top-[max(1rem,env(safe-area-inset-top))] flex justify-center pointer-events-none">
          <span className="px-4 py-1.5 rounded-full bg-black/65 text-sm font-bold flex items-center gap-1.5"><FastForward className="w-4 h-4 fill-current -scale-x-100" aria-hidden="true" />السرعة <span dir="ltr">{HOLD_SPEED}x</span></span>
        </div>
      )}

      <div className={`absolute z-10 inset-x-0 top-0 px-3 pb-8 pt-[max(0.5rem,env(safe-area-inset-top))] flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent transition-opacity duration-200 ${hidden}`}>
        <button type="button" onClick={onClose} aria-label="إغلاق الفيديو" className={`${ROUND} w-11 h-11 shrink-0 hover:bg-white/15`}><ArrowRight className="w-[22px] h-[22px]" aria-hidden="true" /></button>
        <span className="min-w-0 text-base font-bold truncate">{video.title}</span>
      </div>

      {phase === 'failed' ? (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/60 px-6 text-center pointer-events-none">
          <p className="font-bold">تعذّر تشغيل الفيديو. تأكد من اتصالك بالإنترنت.</p>
          <button type="button" onClick={() => { setPhase('paused'); setWaiting(true); ref.current?.load(); play(); }} className="pointer-events-auto min-h-11 px-6 rounded-full bg-white text-[#065f46] font-bold cursor-pointer">إعادة المحاولة</button>
        </div>
      ) : phase === 'ended' ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#03261c]/90 pointer-events-none">
          {next && (
            <button type="button" onClick={() => onNext(next)} className="pointer-events-auto w-60 min-h-12 px-5 rounded-full bg-white text-[#065f46] font-bold cursor-pointer">التالي: {next.title}</button>
          )}
          <button type="button" onClick={() => { moveTo(0); play(); }} className="pointer-events-auto w-60 min-h-12 px-5 rounded-full bg-white/15 hover:bg-white/25 font-bold flex items-center justify-center gap-2 cursor-pointer"><RotateCcw className="w-[18px] h-[18px]" aria-hidden="true" />إعادة المشاهدة</button>
        </div>
      ) : (
        <div className={`absolute inset-0 flex items-center justify-center gap-7 pointer-events-none transition-opacity duration-200 ${visible || waiting ? 'opacity-100' : 'opacity-0'}`}>
          <Skip label="رجوع عشر ثوانٍ" icon={RotateCcw} off={!visible} onClick={() => { wake(); skip(-STEP); }} />
          <button type="button" onClick={() => { wake(); toggle(); }} aria-label={phase === 'playing' ? 'إيقاف مؤقت' : 'تشغيل'} className={`${ROUND} w-[72px] h-[72px] bg-white text-[#065f46] shadow-lg ${visible ? 'pointer-events-auto' : ''}`}>
            {waiting ? <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
              : phase === 'playing' ? <Pause className="w-8 h-8 fill-current" aria-hidden="true" />
              : <Play className="w-8 h-8 fill-current" aria-hidden="true" />}
          </button>
          <Skip label="تقديم عشر ثوانٍ" icon={RotateCw} off={!visible} onClick={() => { wake(); skip(STEP); }} />
        </div>
      )}

      {phase !== 'failed' && (
        <div className={`absolute inset-x-0 bottom-0 px-4 pt-10 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/75 to-transparent pointer-events-none transition-opacity duration-200 ${hidden}`}>
          <div className={`relative h-8 flex items-center rounded-full focus-within:ring-2 focus-within:ring-white/70 ${visible ? 'pointer-events-auto' : ''}`}>
            <div className="w-full h-1.5 rounded-full bg-white/30 overflow-hidden"><div className="h-full bg-[#34d399]" style={{ width: `${done}%` }} /></div>
            <span className="absolute w-4 h-4 rounded-full bg-white shadow" style={{ right: `calc(${done}% - ${(done / 100) * 16}px)` }} />
            <input
              type="range" dir="rtl" min={0} max={total} step={0.1} value={Math.min(at, total)} onChange={(e) => { wake(); moveTo(Number(e.target.value)); }}
              aria-label="مكان التشغيل" aria-valuetext={`${clock(at)} من ${clock(total)}`}
              className="absolute inset-0 w-full h-full m-0 opacity-0 cursor-pointer touch-none"
            />
          </div>
          <div className={`flex items-center justify-between ${visible ? 'pointer-events-auto' : ''}`}>
            <span dir="ltr" className="text-sm font-bold tabular-nums">{clock(at)} / {clock(total)}</span>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => { wake(); const to = nextSpeed(speed); setSpeed(to); if (ref.current) { ref.current.defaultPlaybackRate = to; ref.current.playbackRate = to; } }} aria-label={`سرعة التشغيل ${speed}`} className={`${ROUND} min-w-14 h-11 px-2 hover:bg-white/15 text-sm font-bold`}><span dir="ltr">{speed}x</span></button>
              <button type="button" onClick={() => { wake(); setMuted(!muted); }} aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'} className={`${ROUND} w-11 h-11 hover:bg-white/15`}>{muted ? <VolumeX className="w-5 h-5" aria-hidden="true" /> : <Volume2 className="w-5 h-5" aria-hidden="true" />}</button>
              <button type="button" onClick={() => { wake(); onFull(!full); }} aria-label={full ? 'تصغير الفيديو' : 'ملء الشاشة'} className={`${ROUND} w-11 h-11 hover:bg-white/15`}>{full ? <Minimize className="w-5 h-5" aria-hidden="true" /> : <Maximize className="w-5 h-5" aria-hidden="true" />}</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

const Skip: React.FC<{ label: string; icon: typeof RotateCw; off: boolean; onClick: () => void }> = ({ label, icon: Icon, off, onClick }) => (
  <button type="button" onClick={onClick} aria-label={label} className={`${ROUND} relative w-14 h-14 bg-black/45 hover:bg-black/60 ${off ? '' : 'pointer-events-auto'}`}>
    <Icon className="w-9 h-9" strokeWidth={1.6} aria-hidden="true" />
    <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold">10</span>
  </button>
);
