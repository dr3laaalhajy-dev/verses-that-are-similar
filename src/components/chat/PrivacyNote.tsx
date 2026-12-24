import React from 'react';
import { Lock } from 'lucide-react';
import { appAlert } from '../../lib/appDialog';

/**
 * What the chat's encryption is, and is not. The server holds the key, so it is
 * never called end-to-end, nor "only the two of you": the privacy policy says the same.
 */
export const PRIVACY_NOTE = 'رسائلكما محفوظة مشفّرة، والإدارة لا تتصفح محادثاتكما. اضغط لمعرفة المزيد.';
export const PRIVACY_DETAILS = [
  'يُحفظ نص رسائلكما مشفّراً بمفتاح لدى خادم متين، فلا يُقرأ من قاعدة البيانات مباشرة.',
  'لا تعرض لوحة الإدارة محادثاتكما. إذا أبلغ أحدكما عن رسالة، ترى الإدارة تلك الرسالة وحدها.',
  'إذا حُذفت رسالة عند الطرفين تختفي فوراً، ويبقى نصها مخفياً ومشفّراً 72 ساعة لاستعماله إن أُبلغ عنها، ثم يُحذف.',
  'لا تظهر الرسالة بعد شهرين من إرسالها، ثم تُحذف.',
].join(' ');

export const showPrivacy = () => void appAlert(PRIVACY_DETAILS, { title: 'خصوصية المحادثة', tone: 'info', confirmLabel: 'حسناً' });

/** Above the first message of a conversation, and in an empty one. */
export const PrivacyNote: React.FC = () => (
  <button
    type="button"
    onClick={showPrivacy}
    data-chat-privacy
    className="mx-auto my-2 max-w-[92%] min-h-11 px-3 py-2 flex items-center gap-2 rounded-[12px] bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[11px] leading-relaxed text-center text-[#92400e] dark:text-amber-300 cursor-pointer"
  >
    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    <span>{PRIVACY_NOTE}</span>
  </button>
);
