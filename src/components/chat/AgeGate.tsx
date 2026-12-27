/**
 * Asked once, before the first way into the chat, the groups or the images: "I am 13 or older" (api/_lib/chatAge.ts, SQL 55).
 * "Not now" goes back to where the player was: the game and the friends need no answer. No birth date is asked for.
 * The server refuses without the answer, so nothing here protects by itself.
 */
import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { chatStore, useChat, type ChatState } from '../../lib/chatStore';
import { GlobalModalWrapper, ModalButton } from '../common/GlobalModalWrapper';

export const AGE_TEXT = {
  title: 'قبل دخول متين شات',
  body: 'الشات والمجموعات والصور لمن عمره 13 سنة أو أكثر. نسألك مرة واحدة فقط، ولا نطلب تاريخ ميلادك.\nاللعب والأصدقاء متاحان لك في كل الأحوال.',
  confirm: 'أؤكد أن عمري 13 سنة أو أكثر',
  later: 'ليس الآن',
  stoppedTitle: 'متين شات متوقف في هذا الحساب',
  stopped: 'الشات والمجموعات والصور لمن عمره 13 سنة أو أكثر، وقد أوقفتها الإدارة في هذا الحساب. اللعب والأصدقاء وبقية التطبيق كالمعتاد.\nإن كان في الأمر خطأ فراسل الدعم.',
  close: 'حسناً',
} as const;

export const AgeActions: React.FC<{ age: ChatState['age']; busy: boolean; error: string | null; onConfirm: () => void; onLeave: () => void }> = ({ age, busy, error, onConfirm, onLeave }) => (
  <div data-chat-age={age} className="space-y-2.5">
    {error && <p role="alert" className="text-xs font-bold leading-relaxed text-[#b91c1c] dark:text-rose-300">{error}</p>}
    {age === 'withdrawn' ? <ModalButton fullWidth onClick={onLeave}>{AGE_TEXT.close}</ModalButton> : (
      <>
        <ModalButton fullWidth loading={busy} onClick={onConfirm}>{AGE_TEXT.confirm}</ModalButton>
        <ModalButton fullWidth variant="secondary" disabled={busy} onClick={onLeave}>{AGE_TEXT.later}</ModalButton>
      </>
    )}
  </div>
);

export const AgeGate: React.FC = () => {
  const { age, ageAsk } = useChat();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => { if (busy) return; setError(null); chatStore.leaveAge(); };
  const agree = async () => {
    setBusy(true);
    setError(null);
    const problem = await chatStore.confirmAge();
    setBusy(false);
    setError(problem);
  };
  if (!ageAsk || age === 'ok') return null;
  const stopped = age === 'withdrawn';
  return (
    <GlobalModalWrapper
      isOpen onClose={leave} icon={<ShieldCheck className="w-6 h-6" strokeWidth={2.1} aria-hidden="true" />}
      title={stopped ? AGE_TEXT.stoppedTitle : AGE_TEXT.title} subtitle={stopped ? AGE_TEXT.stopped : AGE_TEXT.body}
      footer={<AgeActions age={age} busy={busy} error={stopped ? null : error} onConfirm={() => void agree()} onLeave={leave} />}
    />
  );
};
