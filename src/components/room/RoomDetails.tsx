/**
 * What the room was set to, for every player in the waiting room. Laid out as the index of a book: three parts, and in
 * each line the name, dots, and what was chosen. Presentational: the page owns opening, closing and the back button.
 */
import React from 'react';
import { Copy, X } from 'lucide-react';
import { roomLevelLines } from '../../../api/_lib/questionLevel';
import { roomCategoryName } from '../../lib/questionReports';

const MODES: Record<string, string> = {
  COMPLETION: 'إكمال الآية الكريمة', COMPLETE: 'إكمال الآية الكريمة', SURAH: 'تحديد اسم السورة', AUDIO: 'تحدي التلاوة الصوتية',
  WHO_AM_I: 'تحدي من أنا؟', ISLAMIC: 'معلومات إسلامية عامة', MIXED: 'تحدي مهارات متعددة (مختلط)',
};
export const roomModeName = (mode: unknown): string => MODES[String(mode || '').toUpperCase()] ?? 'تحدي المتشابهات (اختيار متعدد)';

/** Every Islamic category that was chosen: the room itself keeps only the first of them. */
function roomCategories(room: any): string {
  const islamic = (room?.surahFilters?.roomSettings ?? room?.roomSettings)?.islamicQuestions;
  const chosen = islamic?.isSelected && Array.isArray(islamic.categories) ? islamic.categories : [];
  const names = (chosen.length ? chosen : [room?.categoryFilter || room?.category]).map(roomCategoryName).filter(Boolean);
  return [...new Set(names)].join('، ') || 'جميع التصنيفات';
}

const counted = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;

const MUTED = 'text-[#6f675d] dark:text-regalGold-300/75';
const INK = 'text-[#23201c] dark:text-regalGold-100';

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 first:mt-0">
      <h4 className="mb-1 text-[13px] font-bold text-[#8a6a2a] dark:text-regalGold-400">{title}</h4>
      <dl>{children}</dl>
    </section>
  );
}

/** A long value takes more lines at its own side; the dots keep a little room. */
function Line({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div data-room-detail={id} className="flex items-baseline gap-2 py-1.5 text-[15px] leading-relaxed">
      <dt className={`shrink-0 ${MUTED}`}>{label}</dt>
      <span aria-hidden="true" className="flex-1 min-w-4 border-b-[1.5px] border-dotted border-[#d3cab7] dark:border-regalGold-500/30" />
      <dd className={`max-w-[70%] min-w-0 text-left break-words font-bold ${INK}`}>{children}</dd>
    </div>
  );
}

export function RoomDetails({ room, onCopyCode, onClose }: { room: any; onCopyCode: () => void; onClose: () => void }) {
  const levels = roomLevelLines(room);
  const seconds = Number(room?.timePerQuestion) || 0;
  return (
    <div
      role="dialog" aria-modal="true" aria-label="تفاصيل الغرفة" data-room-details
      className="w-full max-h-[88dvh] flex flex-col bg-[#fffdf8] dark:bg-obsidian-900 rounded-t-[26px] sm:rounded-[26px] border-[0.5px] border-[#e9e2d3] dark:border-regalGold-500/20 shadow-xl text-right overflow-hidden"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-6 pt-5 pb-3">
        <h3 className={`text-xl font-bold ${INK}`}>تفاصيل الغرفة</h3>
        <button type="button" onClick={onClose} aria-label="إغلاق" className={`w-11 h-11 -ml-3 rounded-full flex items-center justify-center shrink-0 cursor-pointer hover:bg-[#f5f1e6] dark:hover:bg-obsidian-800 active:scale-95 transition-all ${MUTED}`}>
          <X className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      </div>

      <div className={`custom-scrollbar flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 ${room?.code ? 'pb-4' : 'pb-[max(1.5rem,env(safe-area-inset-bottom))]'}`}>
        <Part title="الغرفة">
          <Line id="name" label="الاسم"><bdi>{room?.name || 'غرفة التحدي'}</bdi></Line>
          <Line id="host" label="المنشئ"><bdi>{room?.player1?.name || room?.hostName || 'المنشئ'}</bdi></Line>
          <Line id="privacy" label="الدخول">{room?.isPrivate ? 'بكلمة المرور' : 'مفتوح للجميع'}</Line>
        </Part>
        <Part title="الأسئلة">
          <Line id="mode" label="النوع">{roomModeName(room?.gameMode)}</Line>
          <Line id="count" label="العدد">{counted(Number(room?.questionCount) || 5, 'سؤال واحد', 'سؤالان', 'أسئلة', 'سؤالاً')}</Line>
          {levels.length > 0 && <Line id="levels" label="الصعوبة">{levels.map((line) => <span key={line} className="block">{line}</span>)}</Line>}
          <Line id="category" label="التصنيف">{roomCategories(room)}</Line>
        </Part>
        <Part title="اللعب">
          <Line id="time" label="الوقت">{seconds > 0 ? `${counted(seconds, 'ثانية واحدة', 'ثانيتان', 'ثوانٍ', 'ثانية')} لكل سؤال` : 'بدون وقت محدد'}</Line>
          {/* The names of the settings of the room (GroupCreatePage) */}
          <Line id="transition" label="الانتقال">{room?.transitionMode === 'ASYNC' ? 'تلقائي فردي' : 'متزامن للجميع'}</Line>
        </Part>
      </div>

      {room?.code && (
        <div className="shrink-0 mx-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-3 border-t border-[#e9e2d3] dark:border-regalGold-500/20">
          <div className="min-w-0">
            <span className={`block text-[13px] ${MUTED}`}>رمز الدخول</span>
            <b dir="ltr" data-room-code className={`block text-2xl leading-snug tracking-[0.18em] ${INK}`}>{room.code}</b>
          </div>
          <button type="button" onClick={onCopyCode} aria-label="نسخ رمز الدخول" className="shrink-0 min-h-11 px-4 inline-flex items-center gap-2 rounded-xl border border-[#e0d7c3] dark:border-regalGold-500/30 text-sm font-bold text-[#0b5a45] dark:text-emerald-300 cursor-pointer hover:bg-[#f5f1e6] dark:hover:bg-obsidian-800 active:scale-95 transition-all">
            <Copy className="w-4 h-4" aria-hidden="true" />نسخ
          </button>
        </div>
      )}
    </div>
  );
}
