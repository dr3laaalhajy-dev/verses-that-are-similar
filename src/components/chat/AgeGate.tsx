/**
 * "Are you 13 or older?", yes or no, asked once before the first way into the chat, the groups, the images or the voice (api/_lib/chatAge.ts, SQL 55).
 * "No" is kept and closes them for the account: only the administration changes it. Closing the window without an answer keeps nothing.
 * The game and the friends need no answer, and no birth date is asked for. The server refuses, so nothing here protects by itself.
 */
import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { chatStore, useChat, type ChatState } from '../../lib/chatStore';
import { useApp } from '../../contexts/AppContext';
import { GlobalModalWrapper, ModalButton } from '../common/GlobalModalWrapper';

export const AGE_TEXT = {
  title: 'هل عمرك 13 سنة أو أكثر؟',
  body: 'نسألك مرة واحدة قبل الشات والمجموعات، والصور والرسائل الصوتية إن كانت متاحة. نحفظ جوابك، ولا يتغير بعد ذلك إلا من الإدارة. ولا نطلب تاريخ ميلادك.\nاللعب والأصدقاء متاحان لك في كل الأحوال.',
  /** Above the two buttons: what "no" does, before it is pressed. */
  ifNo: 'إذا اخترت "لا" فستخرج من مجموعاتك، ولن تعمل ميزات التواصل في حسابك إلا بعد مراجعة الإدارة.',
  yes: 'نعم',
  no: 'لا',
  closedTitle: 'متين شات غير متاح لحسابك',
  denied: 'الشات والمجموعات والصور والرسائل الصوتية غير متاحة لحسابك. اللعب والأصدقاء وبقية التطبيق كالمعتاد.\nإن كان في الجواب خطأ فراسل الدعم.',
  withdrawn: 'الشات والمجموعات والصور والرسائل الصوتية غير متاحة لحسابك، فقد أوقفتها الإدارة. اللعب والأصدقاء وبقية التطبيق كالمعتاد.\nإن كان في الأمر خطأ فراسل الدعم.',
  close: 'حسناً',
  friends: 'فتح الأصدقاء',
} as const;
type Answer = 'yes' | 'no';

export const AgeActions: React.FC<{ age: ChatState['age']; busy: Answer | null; error: string | null; onAnswer: (answer: Answer) => void; onLeave: () => void; onFriends: () => void }> = ({ age, busy, error, onAnswer, onLeave, onFriends }) => (
  <div data-chat-age={age} className="space-y-2.5">
    {error && <p role="alert" className="text-xs font-bold leading-relaxed text-[#b91c1c] dark:text-rose-300">{error}</p>}
    {age !== 'required' ? <ModalButton fullWidth onClick={onLeave}>{AGE_TEXT.close}</ModalButton> : (
      <>
      <p id="chat-age-if-no" data-chat-age-if-no className="text-xs leading-relaxed text-[#57534e] dark:text-zinc-300">{AGE_TEXT.ifNo}</p>
      <div role="group" aria-describedby="chat-age-if-no" className="flex gap-2.5">
        {(['yes', 'no'] as const).map((answer) => (
          <ModalButton key={answer} fullWidth variant="secondary" className="flex-1 min-h-12" loading={busy === answer} disabled={busy !== null} onClick={() => onAnswer(answer)}>{AGE_TEXT[answer]}</ModalButton>
        ))}
      </div>
      {/* The chat button has the place of the friends button until the answer: this way in stays without one */}
      <button type="button" data-chat-age-friends disabled={busy !== null} onClick={onFriends} className="w-full min-h-11 text-xs font-bold text-[#57534e] dark:text-zinc-300 underline underline-offset-4 cursor-pointer disabled:opacity-50">{AGE_TEXT.friends}</button>
      </>
    )}
  </div>
);

export const AgeGate: React.FC = () => {
  const app = useApp();
  const { age, ageAsk } = useChat();
  const [busy, setBusy] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const leave = () => { if (busy) return; setError(null); chatStore.leaveAge(); };
  const answer = async (said: Answer) => {
    setBusy(said);
    setError(null);
    const problem = await (said === 'yes' ? chatStore.confirmAge() : chatStore.denyAge());
    setBusy(null);
    setError(problem);
  };
  if (!ageAsk || age === 'ok') return null;
  const asks = age === 'required';
  return (
    <GlobalModalWrapper
      isOpen onClose={leave} icon={<ShieldCheck className="w-6 h-6" strokeWidth={2.1} aria-hidden="true" />}
      title={asks ? AGE_TEXT.title : AGE_TEXT.closedTitle} subtitle={asks ? AGE_TEXT.body : AGE_TEXT[age]}
      footer={<AgeActions age={age} busy={busy} error={asks ? error : null} onAnswer={(said) => void answer(said)} onLeave={leave} onFriends={() => { leave(); app.setIsFriendsModalOpen(true); }} />}
    />
  );
};
