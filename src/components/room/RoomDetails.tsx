/**
 * What the room was set to, for every player in the waiting room. The look of the settings screen: a card at the top,
 * then groups of rows with a colored icon. Presentational: the page owns opening, closing and the back button.
 */
import React from 'react';
import { BookOpen, Clock, Copy, Crown, Globe, Hash, Layers, Lock, SlidersHorizontal, Users, X, Zap } from 'lucide-react';
import { roomLevelLines } from '../../../api/_lib/questionLevel';
import { HubBadge } from '../hub/HubList';

const MODES: Record<string, string> = {
  COMPLETION: 'إكمال الآية الكريمة', COMPLETE: 'إكمال الآية الكريمة', SURAH: 'تحديد اسم السورة', AUDIO: 'تحدي التلاوة الصوتية',
  WHO_AM_I: 'تحدي من أنا؟', ISLAMIC: 'معلومات إسلامية عامة', MIXED: 'تحدي مهارات متعددة (مختلط)',
};
export const roomModeName = (mode: unknown): string => MODES[String(mode || '').toUpperCase()] ?? 'تحدي المتشابهات (اختيار متعدد)';

const counted = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;

function Label({ children }: { children: React.ReactNode }) {
  return <h4 className="text-xs font-normal text-[#78716c] dark:text-regalGold-300/75 mt-4 mb-1.5 mx-1.5">{children}</h4>;
}

function Group({ children }: { children: React.ReactNode }) {
  return <dl className="bg-white dark:bg-obsidian-850 rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden [&>*:last-child]:border-b-0">{children}</dl>;
}

/** The name of the setting small, and what was chosen under it: a long value has the whole width. */
function Row({ id, icon, bg, color, label, sub, children }: { id: string; icon: React.ReactNode; bg: string; color: string; label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div data-room-detail={id} className="flex items-center gap-3 px-3.5 py-2.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
      <span aria-hidden="true" className="w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 [&>svg]:w-[18px] [&>svg]:h-[18px]" style={{ background: bg, color }}>{icon}</span>
      <div className="flex-1 min-w-0">
        <dt className="text-xs text-[#78716c] dark:text-regalGold-300/75">{label}</dt>
        <dd className="text-[15px] leading-relaxed text-[#1c1917] dark:text-regalGold-100 break-words">
          {children}
          {sub && <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75">{sub}</span>}
        </dd>
      </div>
    </div>
  );
}

export function RoomDetails({ room, onCopyCode, onClose }: { room: any; onCopyCode: () => void; onClose: () => void }) {
  const levels = roomLevelLines(room);
  const seconds = Number(room?.timePerQuestion) || 0;
  const alone = room?.transitionMode === 'ASYNC';
  return (
    <div
      role="dialog" aria-modal="true" aria-label="تفاصيل الغرفة" data-room-details
      className="w-full max-h-[88dvh] flex flex-col bg-[#faf8f2] dark:bg-obsidian-900 rounded-t-[20px] sm:rounded-[20px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-xl text-right overflow-hidden"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2 bg-white dark:bg-obsidian-850 border-b border-[#e7e0cc] dark:border-regalGold-500/20">
        <h3 className="text-base font-medium text-[#1c1917] dark:text-regalGold-100">تفاصيل الغرفة</h3>
        <button type="button" onClick={onClose} aria-label="إغلاق" className="w-10 h-10 -ml-2 rounded-full hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 text-[#78716c] dark:text-regalGold-200 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all">
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="bg-white dark:bg-obsidian-850 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3.5 flex items-center gap-3">
          <span aria-hidden="true" className="w-12 h-12 rounded-full flex items-center justify-center shrink-0" style={room?.isPrivate ? { background: '#ffedd5', color: '#c2410c' } : { background: '#d1fae5', color: '#065f46' }}>
            {room?.isPrivate ? <Lock className="w-5 h-5" /> : <Globe className="w-5 h-5" />}
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <b className="min-w-0 break-words text-base font-medium text-[#1c1917] dark:text-regalGold-100"><bdi>{room?.name || 'غرفة التحدي'}</bdi></b>
              <HubBadge tone={room?.isPrivate ? 'amber' : 'emerald'}>{room?.isPrivate ? 'خاصة' : 'عامة'}</HubBadge>
            </div>
            {room?.code && (
              <div className="mt-1 flex items-center gap-1.5 text-xs text-[#78716c] dark:text-regalGold-300/75">
                <span>رمز الدخول</span>
                <button type="button" onClick={onCopyCode} aria-label={`نسخ رمز الدخول ${room.code}`} data-room-code className="inline-flex items-center gap-1.5 min-h-8 px-2.5 rounded-lg bg-[#fef3c7] hover:bg-[#fde68a] dark:bg-amber-500/15 dark:hover:bg-amber-500/25 border border-[#f59e0b]/25 font-mono text-sm text-[#92400e] dark:text-amber-300 cursor-pointer active:scale-95 transition-all">
                  <span dir="ltr">{room.code}</span><Copy className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>

        <Label>الأسئلة</Label>
        <Group>
          <Row id="mode" icon={<BookOpen />} bg="#d1fae5" color="#065f46" label="نوع التحدي">{roomModeName(room?.gameMode)}</Row>
          <Row id="category" icon={<Layers />} bg="#ede9fe" color="#6d28d9" label="التصنيف">{room?.categoryFilter || room?.category || 'جميع التصنيفات'}</Row>
          <Row id="count" icon={<Hash />} bg="#dbeafe" color="#1d4ed8" label="عدد الأسئلة">{counted(Number(room?.questionCount) || 5, 'سؤال واحد', 'سؤالان', 'أسئلة', 'سؤالاً')}</Row>
          {levels.length > 0 && (
            <Row id="levels" icon={<SlidersHorizontal />} bg="#fce7f3" color="#be185d" label="صعوبة الأسئلة">{levels.map((line) => <span key={line} className="block">{line}</span>)}</Row>
          )}
        </Group>

        <Label>طريقة اللعب</Label>
        <Group>
          <Row id="time" icon={<Clock />} bg="#fef3c7" color="#b45309" label="الوقت لكل سؤال">{seconds > 0 ? counted(seconds, 'ثانية واحدة', 'ثانيتان', 'ثوانٍ', 'ثانية') : 'بدون وقت محدد'}</Row>
          {/* The names and the words of the settings of the room (GroupCreatePage) */}
          <Row id="transition" icon={alone ? <Zap /> : <Users />} bg={alone ? '#ffedd5' : '#d1fae5'} color={alone ? '#c2410c' : '#065f46'} label="الانتقال بين الأسئلة" sub={alone ? 'ينتقل كل لاعب فور إجابته دون انتظار البقية' : 'ينتقل الجميع معاً'}>
            {alone ? 'تلقائي فردي' : 'متزامن للجميع'}
          </Row>
        </Group>

        <Label>الغرفة</Label>
        <Group>
          <Row id="privacy" icon={room?.isPrivate ? <Lock /> : <Globe />} bg={room?.isPrivate ? '#ffedd5' : '#d1fae5'} color={room?.isPrivate ? '#c2410c' : '#065f46'} label="من يدخل">{room?.isPrivate ? 'من عنده كلمة المرور' : 'مفتوحة للجميع'}</Row>
          <Row id="host" icon={<Crown />} bg="#fef3c7" color="#b45309" label="منشئ الغرفة"><bdi>{room?.player1?.name || room?.hostName || 'المنشئ'}</bdi></Row>
        </Group>
      </div>
    </div>
  );
}
