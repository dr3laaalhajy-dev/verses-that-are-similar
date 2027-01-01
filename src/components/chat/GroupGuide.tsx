/** The short guide of the groups, in one sheet: text only. What it says is checked in tests/groups-ui.test.ts. */
import React from 'react';
import { BookOpen, Crown, Eye, Flag, Image, Link2, Mic, ShieldCheck, UserPlus } from 'lucide-react';
import { useChatImages, useChatVoice } from '../../lib/chatStore';
import { useGroups } from '../../lib/groupStore';
import { Sheet } from '../profile/PlayerSafetySheets';

export interface GuidePart { id: string; title: string; Icon: typeof Crown; lines: readonly string[] }
export const GROUP_GUIDE_PARTS: readonly GuidePart[] = [
  { id: 'roles', title: 'الأدوار', Icon: Crown, lines: [
    'القائد: يعيّن المشرفين، وينقل القيادة، ويحذف المجموعة، ويحذف أي رسالة عند الجميع.',
    'المشرف: يضيف الأعضاء ويزيلهم ويحظرهم ويمنعهم من الكتابة مدة، ويحذف رسائلهم، ويثبّت الرسائل، وينشئ الاستطلاعات. لا سلطة له على القائد ولا على مشرف آخر.',
    'العضو: يكتب ويتفاعل ويصوّت، ويحذف رسالته عند الجميع خلال ساعة من إرسالها.',
    'قد يجعل القائد بعض ذلك له وحده، أو يجعل الكتابة للمشرفين فقط.',
  ] },
  { id: 'add', title: 'من يضيفك', Icon: UserPlus, lines: [
    'المجموعات لمن عمره 13 سنة أو أكثر، ويُسأل عن ذلك مرة واحدة قبل استعمالها.',
    'أنت تختار من إعدادات الشات: اطلب إذني، أو أصدقائي مباشرة، أو أي أحد مباشرة، أو لا أحد.',
    'الاختيار الأول هو "اطلب إذني": تصلك دعوة، ولا تنضم إلا إذا قبلتها.',
  ] },
  { id: 'link', title: 'رابط الدعوة', Icon: Link2, lines: [
    'من يفتح الرابط يرى اسم المجموعة ووصفها وعدد أعضائها، ثم ينضم فوراً، أو يرسل طلباً ينتظر موافقة القائد أو أحد المشرفين، بحسب ما اختارته المجموعة. ومن أُزيل من المجموعة يحتاج موافقة في كل الأحوال خلال 90 يوماً من إزالته.',
    'يمكن إيقاف الرابط أو تجديده في أي وقت. فلا ترسله إلا لمن تريد دخوله.',
  ] },
  { id: 'see', title: 'من يرى ماذا', Icon: Eye, lines: [
    'يقرأ رسائلك كل الأعضاء، ومنهم من ليس صديقك. فلا تكتب عنوانك أو رقم هاتفك أو كلمة مرورك.',
    'العضو الجديد لا يرى ما كُتب قبل انضمامه.',
    'لا تظهر الرسالة بعد 60 يوماً من إرسالها.',
  ] },
  { id: 'images', title: 'الصور', Icon: Image, lines: [
    'الصور مغلقة في كل مجموعة حتى يفتحها القائد من إعدادات المجموعة، للمشرفين فقط أو للجميع. وإذا أغلقها تبقى الصور السابقة.',
    'يرى صورتك كل الأعضاء، ومنهم من ليس صديقك. فلا ترسل صورة فيها عنوانك أو مدرستك أو وثائقك، ولا صورة شخص آخر دون موافقته.',
    'لا يمكن إعادة توجيه الصورة، ولا تظهر بعد 60 يوماً من إرسالها. وإذا حُذفت عند الجميع تختفي فوراً ويُحذف ملفها بعد 72 ساعة.',
    'صورة مسيئة: اضغط عليها مطولاً ثم "إبلاغ عن الصورة". قد تحذفها الإدارة فتظهر مكانها "تم حذف الصورة". لا تنسخها ولا ترسلها لأحد.',
  ] },
  { id: 'voice', title: 'الرسائل الصوتية', Icon: Mic, lines: [
    'الرسائل الصوتية مغلقة في كل مجموعة حتى يفتحها القائد من إعدادات المجموعة، للمشرفين فقط أو للجميع. وإذا أغلقها تبقى الرسائل السابقة.',
    'يسمع رسالتك كل الأعضاء، ومنهم من ليس صديقك. ومن غادر المجموعة أو أُزيل منها لا يسمعها.',
    'للمجموعة 30 رسالة صوتية في اليوم من كل الأعضاء. ويسري عليها الوضع البطيء مثل الرسائل النصية.',
    'قد يتوقف إرسال الرسائل الصوتية مؤقتاً إذا وصل التطبيق إلى حده اليومي.',
    'رسالة صوتية مسيئة: اضغط عليها مطولاً ثم "إبلاغ عن الرسالة الصوتية". قد تحذفها الإدارة فتظهر مكانها "تم حذف الرسالة الصوتية".',
  ] },
  { id: 'admin', title: 'ما يراه المشرف وما لا يراه', Icon: ShieldCheck, lines: [
    'يرى ما يراه كل عضو، ومعه قائمة المحظورين، وطلبات الانضمام إن كانت إدارتها متاحة له.',
    'لا يرى من صوّت لأي خيار، ولا من أبلغ، ولا نص الرسائل المحذوفة، ولا محادثاتك الخاصة. والقائد مثله في ذلك.',
  ] },
  { id: 'safety', title: 'الإبلاغ والحظر والمغادرة', Icon: Flag, lines: [
    'الإبلاغ: عن رسالة أو عضو أو عن المجموعة. لا يعرف أحد في المجموعة أنك أبلغت، ويصلك الرد في "بلاغاتي". ويبقى الإبلاغ متاحاً 72 ساعة بعد خروجك.',
    'الحظر: لا تظهر لك رسائل من حظرته من ملفه الشخصي. لكنه يبقى في المجموعة ويرى رسائلك، فغادرها إن أردت ألا يراها.',
    'المغادرة: متاحة في أي وقت من معلومات المجموعة. إن عدت لاحقاً ترى الجديد فقط. وإذا غادر القائد انتقلت القيادة إلى غيره.',
  ] },
];

export const GroupGuide: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { links } = useGroups();
  const images = useChatImages();
  const voice = useChatVoice();
  return (
    <Sheet title="دليل المجموعات" icon={<BookOpen className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-300" aria-hidden="true" />} onClose={onClose}>
      <div data-group-guide className="space-y-4">
        {GROUP_GUIDE_PARTS.filter((p) => (p.id !== 'link' || links) && (p.id !== 'images' || images) && (p.id !== 'voice' || voice)).map(({ id, title, Icon, lines }) => (
          <section key={id} aria-label={title}>
            <h4 className="flex items-center gap-2 text-sm font-bold text-[#1c1917] dark:text-regalGold-100"><Icon className="w-4 h-4 shrink-0 text-[#065f46] dark:text-holyEmerald-300" aria-hidden="true" /><span>{title}</span></h4>
            <ul className="mt-1.5 pr-5 list-disc space-y-1 text-xs leading-relaxed text-[#57534e] dark:text-regalGold-200 marker:text-[#a8a29e]">
              {lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
};
