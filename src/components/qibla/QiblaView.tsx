import React from 'react';
import { LocateFixed, X } from 'lucide-react';
import type { Compass } from '../../hooks/useCompass';
import { declination, decimalYear, modelIsOld } from '../../lib/qibla/declination';
import { kmToKaaba, norm, placeDoubt, qiblaBearing, sunAt, turnTo, type Place } from '../../lib/qibla/direction';
import { QiblaDial } from './QiblaDial';

export interface QiblaPlace extends Place {
  /** How many metres around it the player may be. null: it is the middle of a city. */
  metres: number | null;
  city: string | null;
}

/** Beside the Kaaba the eye is better than any compass. */
const AT_THE_KAABA_KM = 0.6;
/** More doubt than this from the place alone, and no direction is shown. */
const MAX_PLACE_DOUBT = 5;
/** A city is taken to be this wide. */
const CITY_METRES = 15000;
const TOO_TILTED = 40;
const FACING = 3;
/** Once facing, a small tremble does not take it back. */
const STILL_FACING = 5;
/** The sun is no help when it lies on the horizon. */
const SUN_UP = 4;

const digits = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
const degrees = (n: number) => (n === 1 ? 'درجة واحدة' : n === 2 ? 'درجتان' : n <= 10 ? `${digits(n)} درجات` : `${digits(n)} درجة`);
const metresText = (m: number) => (m >= 1000 ? `${digits(Math.round(m / 1000))} كم` : `${digits(Math.max(1, Math.round(m)))} م`);

export interface QiblaReading {
  say: string;
  under: string;
  /** From the true north; null: it must not be shown now. */
  qibla: number | null;
  heading: number;
  facing: boolean;
  pointer: boolean;
  trust: string | null;
}

/** What the window says. Whenever the direction may be wrong, it gives none and says what to do. */
export function readQibla(place: QiblaPlace, compass: Compass, now: Date, wasFacing: boolean): QiblaReading {
  const qibla = qiblaBearing(place);
  const trueHeading = compass.heading === null ? 0 : norm(compass.heading + declination(place.lat, place.lng, decimalYear(now)));
  const none = { qibla: null, heading: trueHeading, facing: false, pointer: compass.heading !== null, trust: null };

  if (kmToKaaba(place) < AT_THE_KAABA_KM) {
    return { ...none, say: 'أنت عند الكعبة', under: 'استقبلها بعينك، فهي أصدق من أي بوصلة' };
  }
  if (placeDoubt(place, place.metres ?? CITY_METRES) > MAX_PLACE_DOUBT) {
    return {
      ...none,
      say: 'الموقع غير دقيق',
      under: place.metres === null
        ? 'أنت قريب من مكة، واسم المدينة لا يكفي. حدّد موقعك'
        : 'أنت قريب من مكة. فعّل "الموقع الدقيق" واخرج إلى مكان مكشوف، ثم حدّد موقعك ثانية',
    };
  }
  if (compass.missing) {
    return { ...none, qibla, say: 'لا توجد بوصلة في هذا الجهاز', under: `القبلة على ${degrees(Math.round(qibla))} من الشمال، مع عقارب الساعة` };
  }
  if (compass.heading === null) return { ...none, say: 'لحظة', under: 'نقرأ بوصلة الجوال' };
  if (compass.flat > TOO_TILTED) return { ...none, say: 'ضع الجوال مستوياً', under: 'اجعل شاشته إلى السماء، كأنه على طاولة' };
  if (compass.trust === 'checking') return { ...none, say: 'أدر الجوال ببطء', under: 'نصف دورة وهو مستوٍ، لنفحص البوصلة', trust: 'قيد الفحص' };
  if (compass.trust === 'poor') {
    return { ...none, say: 'البوصلة غير دقيقة', under: 'ابتعد عن المعدن والسيارة، وانزع الغطاء المغناطيسي، وحرّك الجوال على شكل 8 ثم أدره ببطء', trust: 'ضعيفة' };
  }

  const turn = turnTo(trueHeading, qibla);
  const off = Math.round(Math.abs(turn));
  const facing = Math.abs(turn) <= (wasFacing ? STILL_FACING : FACING);
  return {
    qibla,
    heading: trueHeading,
    facing,
    pointer: true,
    trust: compass.trust === 'good' ? 'جيدة' : 'لم تُفحص',
    say: facing ? 'أنت باتجاه القبلة' : `أدر الجوال ${turn > 0 ? 'يميناً' : 'يساراً'}`,
    under: facing ? 'أعلى الجوال نحو القبلة' : degrees(off),
  };
}

interface QiblaViewProps {
  titleId?: string;
  place: QiblaPlace;
  compass: Compass;
  now: Date;
  wasFacing: boolean;
  locating: boolean;
  /** Why the place was not found. */
  problem: string | null;
  onLocate: () => void;
  onClose: () => void;
}

const MUTED = 'text-[#756d62] dark:text-zinc-400';

export const QiblaHead: React.FC<{ titleId?: string; under: string; onClose: () => void }> = ({ titleId, under, onClose }) => (
  <div className="flex items-start justify-between gap-3">
    <div className="min-w-0">
      <h2 id={titleId} className="text-xl font-bold leading-snug">القبلة</h2>
      <p className={`text-[13px] ${MUTED}`}>{under}</p>
    </div>
    <button type="button" onClick={onClose} aria-label="إغلاق" className={`w-11 h-11 -mt-1 -ml-2 rounded-full shrink-0 flex items-center justify-center hover:bg-[#f3eee2] dark:hover:bg-zinc-800 cursor-pointer ${MUTED}`}>
      <X className="w-5 h-5" aria-hidden="true" />
    </button>
  </div>
);

export const QiblaView: React.FC<QiblaViewProps> = ({ titleId, place, compass, now, wasFacing, locating, problem, onLocate, onClose }) => {
  const r = readQibla(place, compass, now, wasFacing);
  const sun = sunAt(now, place);
  const sunShown = sun.up > SUN_UP && r.pointer && r.qibla !== null;
  const from = place.metres === null ? `من مدينة ${place.city}` : `من موقعك، بدقة ${metresText(place.metres)}`;

  return (
    <div data-qibla={r.qibla === null ? 'hidden' : r.facing ? 'facing' : 'turning'} className="h-full flex flex-col text-right">
      <QiblaHead titleId={titleId} under={from} onClose={onClose} />

      <div className="flex-1 min-h-0 flex items-center justify-center py-2">
        <div className="w-full max-w-[330px] aspect-square max-h-full">
          <QiblaDial heading={r.heading} qibla={r.qibla} sun={sunShown ? sun.bearing : null} facing={r.facing} pointer={r.pointer} />
        </div>
      </div>

      <div className="text-center" aria-live="polite">
        <p className={`text-2xl font-bold leading-snug ${r.facing ? 'text-[#0b5a45] dark:text-emerald-300' : ''}`}>{r.say}</p>
        <p className={`mt-0.5 text-[15px] leading-relaxed ${MUTED}`}>{r.under}</p>
        {r.trust === 'قيد الفحص' && (
          <div className="w-40 h-1.5 mx-auto mt-2 rounded-full bg-[#ece5d5] dark:bg-zinc-800 overflow-hidden">
            <div className="h-full rounded-full bg-[#0b5a45] dark:bg-emerald-400 transition-[width] duration-300" style={{ width: `${compass.progress * 100}%` }} />
          </div>
        )}
      </div>

      <div className={`mt-3 pt-3 border-t border-[#e5dece] dark:border-zinc-700 flex items-center justify-between gap-3 text-sm ${MUTED}`}>
        <span>زاوية القبلة <b className="text-[#26231f] dark:text-zinc-100">{digits(Math.round(qiblaBearing(place)))}°</b></span>
        {r.trust && <span>البوصلة <b className="text-[#26231f] dark:text-zinc-100">{r.trust}</b></span>}
      </div>

      {(place.metres === null || problem || r.say === 'الموقع غير دقيق') && (
        <button type="button" onClick={onLocate} disabled={locating} className="mt-3 w-full min-h-11 px-4 py-2.5 rounded-[14px] border border-[#e5dece] dark:border-zinc-700 hover:bg-[#f8f3e7] dark:hover:bg-zinc-800 text-[15px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
          <LocateFixed className="w-4 h-4" aria-hidden="true" />
          {locating ? 'نحدّد موقعك' : 'حدّد موقعي لدقة أكبر'}
        </button>
      )}
      {problem && <p role="alert" className="mt-2 text-[13px] leading-relaxed text-[#92400e] dark:text-amber-300">{problem}</p>}

      <p className={`mt-2.5 text-[13px] leading-relaxed ${MUTED}`}>
        {sunShown && 'تأكد بالشمس: رمزها على القرص يجب أن يكون في جهتها الحقيقية، وإلا فالبوصلة منحرفة. لا تحدّق فيها. '}
        الاتجاه تقريبي. إن كان قربك مسجد فاتبع محرابه.
        {modelIsOld(now) && ' بيانات الشمال المغناطيسي في هذه النسخة قديمة، فحدّث التطبيق.'}
      </p>
    </div>
  );
};
