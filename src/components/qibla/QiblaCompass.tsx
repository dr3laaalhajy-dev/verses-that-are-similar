import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LocateFixed, MapPin } from 'lucide-react';
import { askForCompass, compassNeedsPress, useCompass } from '../../hooks/useCompass';
import { useBackLayer } from '../../lib/backLayers';
import { QiblaHead, QiblaView, readQibla, type QiblaPlace } from './QiblaView';

interface QiblaCompassProps {
  /** The city the player chose himself; null: he never did, and the app's first city must not stand for it. */
  city: { name: string; lat: number; lng: number } | null;
  onChooseCity: () => void;
  onClose: () => void;
}

const PROBLEMS: Record<number, string> = {
  1: 'لم يُسمح بالموقع. تستطيع السماح به من إعدادات الجهاز أو المتصفح، أو المتابعة من مدينتك.',
  2: 'تعذّر تحديد الموقع. فعّل خدمة الموقع في الجهاز وحاول ثانية.',
  3: 'تأخر تحديد الموقع. اقترب من نافذة أو مكان مكشوف وحاول ثانية.',
};

const NO_SENSOR = 'لم يُسمح بقراءة البوصلة. أغلق الصفحة وافتحها ثانية، ثم اضغط "سماح" عند السؤال.';

const findPlace = () => new Promise<QiblaPlace>((resolve, reject) => {
  if (!navigator.geolocation) { reject({ code: 2 }); return; }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, metres: coords.accuracy, city: null }),
    reject,
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
  );
});

/** The qibla window. The place is read only when the player asks, stays in this window, and goes with it. */
export const QiblaCompass: React.FC<QiblaCompassProps> = ({ city, onChooseCity, onClose }) => {
  const titleId = useId();
  const [place, setPlace] = useState<QiblaPlace | null>(null);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const facing = useRef(false);
  const open = useRef(true);
  const compass = useCompass(place !== null);
  useBackLayer(true, onClose);

  useEffect(() => {
    open.current = true;
    document.body.classList.add('overflow-hidden');
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const clock = setInterval(() => setNow(new Date()), 30000);
    return () => {
      open.current = false;
      document.body.classList.remove('overflow-hidden');
      window.removeEventListener('keydown', onKey);
      clearInterval(clock);
    };
  }, [onClose]);

  const locate = async () => {
    setLocating(true);
    setProblem(null);
    // Both asked from the same press: an iPhone refuses the second one otherwise.
    const sensor = askForCompass();
    try {
      const found = await findPlace();
      const allowed = await sensor;
      if (open.current) { setPlace(found); if (!allowed) setProblem(NO_SENSOR); }
    } catch (err: any) {
      if (open.current) setProblem(PROBLEMS[err?.code] ?? PROBLEMS[2]);
    }
    if (open.current) setLocating(false);
  };
  const useCity = async () => {
    const allowed = await askForCompass();
    if (city && open.current) { setProblem(allowed ? null : NO_SENSOR); setPlace({ lat: city.lat, lng: city.lng, metres: null, city: city.name }); }
  };

  // Allowed before: no need to ask again.
  useEffect(() => {
    if (compassNeedsPress()) return;
    navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted' && open.current) void locate(); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const wasFacing = facing.current;
  const isFacing = place !== null && readQibla(place, compass, now, wasFacing).facing;
  useEffect(() => {
    if (isFacing && !facing.current) navigator.vibrate?.(40);
    facing.current = isFacing;
  }, [isFacing]);

  return createPortal(
    <div
      dir="rtl"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-qibla-window
        className="w-full h-full sm:max-w-[400px] sm:h-[720px] sm:max-h-full sm:rounded-[26px] overflow-y-auto overscroll-contain bg-[#fffdf8] dark:bg-obsidian-900 text-[#26231f] dark:text-zinc-100 px-5 pt-[max(20px,env(safe-area-inset-top))] pb-[max(20px,env(safe-area-inset-bottom))]"
      >
        {place ? (
          <QiblaView titleId={titleId} place={place} compass={compass} now={now} wasFacing={wasFacing} locating={locating} problem={problem} onLocate={locate} onClose={onClose} />
        ) : (
          <div data-qibla="ask" className="h-full flex flex-col text-right">
            <QiblaHead titleId={titleId} under="تحديد اتجاه الصلاة" onClose={onClose} />
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-6">
              <span className="w-20 h-20 mb-3 rounded-full bg-[#dcefe3] dark:bg-emerald-900/60 text-[#0b5a45] dark:text-emerald-300 flex items-center justify-center">
                <MapPin className="w-9 h-9" aria-hidden="true" />
              </span>
              <p className="text-2xl font-bold">أين أنت الآن؟</p>
              <p className="text-[15px] leading-relaxed text-[#756d62] dark:text-zinc-400 max-w-[290px]">
                القبلة تختلف من مكان إلى آخر. يبقى موقعك في جهازك، فلا نرسله ولا نحفظه.
              </p>
            </div>
            {problem && <p role="alert" className="mb-3 text-sm leading-relaxed text-[#92400e] dark:text-amber-300">{problem}</p>}
            <button type="button" onClick={locate} disabled={locating} className="w-full min-h-12 px-4 py-3 rounded-[15px] bg-[#0b4a39] hover:bg-[#0d5743] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-base font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70">
              <LocateFixed className="w-5 h-5" aria-hidden="true" />
              {locating ? 'نحدّد موقعك' : 'حدّد موقعي'}
            </button>
            <button type="button" onClick={city ? useCity : onChooseCity} className="mt-2.5 w-full min-h-12 px-4 py-3 rounded-[15px] border border-[#e5dece] dark:border-zinc-700 hover:bg-[#f8f3e7] dark:hover:bg-zinc-800 text-base font-bold cursor-pointer">
              {city ? `المتابعة من مدينة ${city.name}` : 'اختيار مدينتي'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
