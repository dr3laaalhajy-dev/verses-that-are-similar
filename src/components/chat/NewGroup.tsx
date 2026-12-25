import React, { useRef, useState } from 'react';
import { Check, Loader2, Users } from 'lucide-react';
import { chatStore, newClientId } from '../../lib/chatStore';
import { groupStore } from '../../lib/groupStore';
import { GROUP_DESCRIPTION_MAX, GROUP_NAME_MAX, GROUP_NAME_MIN } from '../../../api/_lib/groupLimits';
import { ScreenHeader } from './NewChat';
import { GROUP_SHAPES, GROUP_TINTS, GroupIcon } from './GroupIcon';

const FIELD = 'w-full px-3.5 py-2.5 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm leading-relaxed text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400 focus:ring-2 focus:ring-[#064e3b]/10';
const LABEL = 'flex items-baseline justify-between gap-2 mb-1.5 text-xs font-bold text-[#1c1917] dark:text-regalGold-100';
const COUNT = 'text-[10px] font-normal tabular-nums text-[#78716c] dark:text-regalGold-300/75';
/** By character, as the server counts. */
const cut = (text: string, max: number) => [...text].slice(0, max).join('');

/** null, or what is wrong with the name. The server checks it again, with the words and the limits. */
export function nameProblem(name: string): string | null {
  const length = [...name.replace(/\s+/g, ' ').trim()].length;
  return length < GROUP_NAME_MIN || length > GROUP_NAME_MAX ? `اسم المجموعة من ${GROUP_NAME_MIN} إلى ${GROUP_NAME_MAX} حرفاً` : null;
}

export interface GroupDraft { name: string; description: string; icon: number; color: number }
/** The fields of a new group, and of changing one (GroupManage.tsx). */
export const GroupFields: React.FC<{ draft: GroupDraft; onChange: (draft: GroupDraft) => void }> = ({ draft, onChange }) => {
  const { name, description, icon, color } = draft;
  return (
    <>
      <div className="flex justify-center"><GroupIcon icon={icon} color={color} className="w-20 h-20" iconClass="w-10 h-10" /></div>
      <div>
        <label htmlFor="group-name" className={LABEL}><span>اسم المجموعة</span><span className={COUNT}>{[...name].length} من {GROUP_NAME_MAX}</span></label>
        <input id="group-name" type="text" autoComplete="off" value={name} onChange={(e) => { onChange({ ...draft, name: cut(e.target.value, GROUP_NAME_MAX) }); }} placeholder="مثل: حلقة الفجر" className={FIELD} />
      </div>
      <div>
        <label htmlFor="group-description" className={LABEL}><span>الوصف (اختياري)</span><span className={COUNT}>{[...description].length} من {GROUP_DESCRIPTION_MAX}</span></label>
        <textarea id="group-description" rows={3} value={description} onChange={(e) => { onChange({ ...draft, description: cut(e.target.value, GROUP_DESCRIPTION_MAX) }); }} placeholder="ما الذي يجمعكم هنا؟" className={`${FIELD} resize-none`} />
      </div>
      <div role="radiogroup" aria-label="شكل المجموعة">
        <p className={LABEL}>الشكل</p>
        <div className="grid grid-cols-6 gap-2">
          {GROUP_SHAPES.map(({ name: label, Icon }, i) => (
            <button
              key={label} type="button" role="radio" aria-checked={icon === i + 1} aria-label={label} title={label} onClick={() => onChange({ ...draft, icon: i + 1 })}
              className={`h-11 rounded-[12px] border-[1.5px] flex items-center justify-center cursor-pointer transition-colors ${
                icon === i + 1 ? 'bg-[#d1fae5] dark:bg-holyEmerald-500/20 border-[#065f46] dark:border-holyEmerald-400 text-[#065f46] dark:text-holyEmerald-200'
                  : 'bg-[#faf8f2] dark:bg-obsidian-850 border-transparent text-[#57534e] dark:text-regalGold-200'
              }`}
            >
              <Icon className="w-5 h-5" />
            </button>
          ))}
        </div>
      </div>
      <div role="radiogroup" aria-label="لون المجموعة">
        <p className={LABEL}>اللون</p>
        <div className="grid grid-cols-8 gap-1.5">
          {GROUP_TINTS.map(({ name: label, tint }, i) => (
            <button key={label} type="button" role="radio" aria-checked={color === i + 1} aria-label={label} title={label} onClick={() => onChange({ ...draft, color: i + 1 })} className="h-11 flex items-center justify-center cursor-pointer">
              <span className={`w-8 h-8 rounded-full ${tint} text-white flex items-center justify-center ${color === i + 1 ? 'ring-2 ring-offset-2 ring-[#065f46] dark:ring-holyEmerald-400 dark:ring-offset-obsidian-900' : ''}`}>
                {color === i + 1 && <Check className="w-4 h-4" aria-hidden="true" />}
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
};

/** In place of the list of the chats. After it the group opens, on the choosing of friends. */
export const NewGroup: React.FC = () => {
  const [draft, setDraft] = useState<GroupDraft>({ name: '', description: '', icon: 1, color: 1 });
  const { name, description, icon, color } = draft;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The same number when it is tried again after a lost answer: one group, not two. */
  const clientId = useRef(newClientId());

  const submit = async () => {
    if (busy) return;
    const problem = nameProblem(name);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError(null);
    const made = await groupStore.create({ clientId: clientId.current, name: name.trim(), description: description.trim(), icon, color });
    setBusy(false);
    if ('error' in made) { setError(made.error); return; }
    groupStore.open(made.groupId);
    chatStore.openPanel('group-invite');
  };

  return (
    <>
      <ScreenHeader title="مجموعة جديدة" onBack={() => chatStore.openPanel('new')} />
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex-1 min-h-0 flex flex-col">
        <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
          <GroupFields draft={draft} onChange={(d) => { setDraft(d); setError(null); }} />
          <p className="text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">يرى الاسم والوصف كل من تدعوه، قبل أن ينضم. ويقرأ الأعضاء رسائل بعضهم ولو لم يكونوا أصدقاء.</p>
        </div>
        <div className="shrink-0 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          {error && <p role="alert" className="mb-2 px-3 py-2 rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-xs font-bold leading-relaxed text-[#b91c1c] dark:text-rose-300">{error}</p>}
          <button type="submit" disabled={busy || !name.trim()} className="w-full min-h-12 rounded-[14px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-default">
            {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Users className="w-5 h-5" aria-hidden="true" />}
            <span>إنشاء المجموعة</span>
          </button>
        </div>
      </form>
    </>
  );
};
