import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Loader2, UserPlus } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { chatStore } from '../../lib/chatStore';
import { groupStore, useGroups, type GroupInfo, type GroupInvite } from '../../lib/groupStore';
import { withoutBlocked } from '../../lib/playerBlocks';
import { useFriends } from '../friends/useFriends';
import { usePlayerSearch } from '../friends/usePlayerSearch';
import { EmptyChat, RetryButton } from './ChatList';
import { GroupIcon } from './GroupIcon';
import { membersLabel } from './groupFormat';
import { GroupTitle, PlayerRow, ROWS, SearchField, playerMatches } from './NewChat';

const GREEN = 'h-10 px-4 rounded-[10px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer disabled:opacity-50';
const PLAIN = 'h-10 px-4 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 text-xs font-bold transition active:scale-95 cursor-pointer disabled:opacity-50';

export const InviteCard: React.FC<{ invite: GroupInvite; busy: boolean; error?: string; onAnswer: (accept: boolean) => void }> = ({ invite, busy, error, onAnswer }) => {
  const { group, inviter } = invite;
  return (
    <li data-group-invite={invite.inviteId} className="p-3 rounded-[16px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 shadow-xs">
      <div className="flex items-start gap-3">
        <GroupIcon icon={group.icon} color={group.color} />
        <div className="flex-1 min-w-0">
          <p className="text-sm leading-relaxed text-[#1c1917] dark:text-regalGold-100 [overflow-wrap:anywhere]"><bdi className="font-bold">{inviter.name}</bdi> أضافك إلى مجموعة <bdi className="font-bold">{group.name}</bdi>، هل تقبل؟</p>
          <p className="mt-0.5 text-[11px] text-[#78716c] dark:text-regalGold-300/75">{membersLabel(group.members)}</p>
          {group.description && <p dir="auto" className="mt-1 text-xs leading-relaxed text-right text-[#57534e] dark:text-regalGold-300/80 line-clamp-3 whitespace-pre-line [overflow-wrap:anywhere]">{group.description}</p>}
        </div>
      </div>
      {error && <p role="alert" className="mt-2 text-xs font-bold text-[#b91c1c] dark:text-rose-300">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={busy} onClick={() => onAnswer(true)} aria-label={`قبول الدعوة إلى ${group.name}`} className={`flex-1 ${GREEN}`}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Check className="w-3.5 h-3.5" aria-hidden="true" />}<span>قبول</span>
        </button>
        <button type="button" disabled={busy} onClick={() => onAnswer(false)} aria-label={`رفض الدعوة إلى ${group.name}`} className={`flex-1 ${PLAIN}`}>رفض</button>
      </div>
    </li>
  );
};

/** Over the friend requests (FriendRequests.tsx). Nothing while there is no invitation. */
export const GroupInviteCards: React.FC = () => {
  const { on, invites, invitesStatus, inviteCount } = useGroups();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  useEffect(() => { if (on) void groupStore.loadInvites(); }, [on, inviteCount]);
  const answer = async (invite: GroupInvite, accept: boolean) => {
    setBusyId(invite.inviteId);
    const result = await groupStore.answerInvite(invite.inviteId, accept);
    setBusyId(null);
    if (result.error) {
      setErrors((old) => ({ ...old, [invite.inviteId]: result.error! }));
      // The card is gone with an invitation that ended
      if (!groupStore.getState().invites.some((i) => i.inviteId === invite.inviteId)) toast.error(result.error);
    } else if (result.groupId) groupStore.open(result.groupId);
  };
  if (!on) return null;
  if (invites.length === 0) {
    return invitesStatus === 'error' ? <div className="shrink-0 p-3 text-center text-xs text-[#78716c] dark:text-regalGold-300/75"><p>تعذر تحميل دعوات المجموعات</p><RetryButton onClick={() => void groupStore.loadInvites()} /></div> : null;
  }
  return (
    <section aria-label="دعوات المجموعات" className="shrink-0 max-h-[60%] flex flex-col min-h-0">
      <GroupTitle>دعوات المجموعات</GroupTitle>
      <ul className="custom-scrollbar min-h-0 overflow-y-auto p-3 space-y-2.5">
        {invites.map((i) => <InviteCard key={i.inviteId} invite={i} busy={busyId === i.inviteId} error={errors[i.inviteId]} onAnswer={(accept) => void answer(i, accept)} />)}
      </ul>
      <GroupTitle>طلبات الصداقة</GroupTitle>
    </section>
  );
};

/**
 * Over the group: my friends who are not in it. Each is asked, or joins at once when they let friends add them.
 * Under them, the other players found by what is written: only who lets anyone add them can be added.
 */
export const InviteFriends: React.FC<{ info: GroupInfo }> = ({ info }) => {
  const app = useApp();
  const { viewer, friends, status, retry, reload } = useFriends();
  const { searchQuery: query, searchResults, isSearching, handleSearch } = usePlayerSearch(viewer, reload);
  const [answers, setAnswers] = useState<Record<number, 'added' | 'invited'>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const inside = (id: number) => info.members.some((m) => m.player.id === id);
  // Who was added just now stays in the list, with the answer beside them
  const all = withoutBlocked(friends, app.blockedPlayers || []).filter((f: any) => answers[f.id] || !inside(f.id));
  const wanted = query.trim();
  const shown = wanted ? all.filter((f: any) => playerMatches(f, wanted)) : all;
  const isFriend = (p: any) => p.status === 'ACCEPTED' || friends.some((f: any) => f.id === p.id);
  const others = wanted ? withoutBlocked(searchResults, app.blockedPlayers || []).filter((p: any) => !isFriend(p) && (answers[p.id] || !inside(p.id))) : [];
  const full = info.members.length >= info.maxMembers;
  const invite = async (friend: any) => {
    setBusyId(friend.id);
    const result = await groupStore.invite(info.groupId, friend.id);
    setBusyId(null);
    if ('done' in result) setAnswers((old) => ({ ...old, [friend.id]: result.done }));
    else {
      if (result.code === 'GROUP_ALREADY_INVITED') setAnswers((old) => ({ ...old, [friend.id]: 'invited' }));
      toast.error(result.error);
    }
  };
  const row = (f: any) => (
    <PlayerRow key={f.id} player={f} onClick={() => app.handleOpenPlayerProfile(f)}>
      {answers[f.id] ? <span role="status" className="shrink-0 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300">{answers[f.id] === 'added' ? 'انضم' : 'ينتظر رده'}</span> : (
        <button type="button" disabled={full || busyId !== null} onClick={() => void invite(f)} aria-label={`${isFriend(f) ? 'دعوة' : 'إضافة'} ${f.name}`} className={`shrink-0 ${GREEN}`}>
          {busyId === f.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />}<span>{isFriend(f) ? 'دعوة' : 'إضافة'}</span>
        </button>
      )}
    </PlayerRow>
  );
  return (
    <div role="dialog" aria-label="إضافة أعضاء" data-group-inviting className="absolute inset-0 z-20 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
      <header className="shrink-0 h-[60px] pr-2 pl-14 flex items-center gap-1.5 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <button type="button" onClick={() => chatStore.openPanel(null)} aria-label="رجوع إلى المجموعة" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-[#57534e] dark:text-regalGold-200 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
        <h2 className="flex-1 min-w-0 text-base font-bold truncate text-[#1c1917] dark:text-regalGold-100">إضافة أعضاء</h2>
        <span className="shrink-0 text-[11px] tabular-nums text-[#78716c] dark:text-regalGold-300/75">{info.members.length} من {info.maxMembers}</span>
      </header>
      {full && <p role="status" className="shrink-0 px-3 py-2 text-center text-xs font-bold bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300">المجموعة ممتلئة. يمكن الإضافة حين يغادر أحد.</p>}
      <SearchField value={query} onChange={(text) => void handleSearch(text)} label="ابحث عن لاعب بالاسم أو المعرّف" isBusy={isSearching} />
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto flex flex-col pb-[env(safe-area-inset-bottom,0px)]">
        {status === 'loading' ? <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل الأصدقاء"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
          : status === 'error' ? <EmptyChat title="تعذر تحميل أصدقائك"><RetryButton onClick={retry} /></EmptyChat>
            : wanted && shown.length + others.length === 0 ? !isSearching && <EmptyChat title="لا يوجد لاعب بهذا الاسم أو المعرّف" hint="أو أنه في المجموعة." />
            : !wanted && all.length === 0 && friends.length > 0 ? <EmptyChat title="كل أصدقائك في المجموعة" hint="ابحث بالاسم أو المعرّف عن غيرهم." />
              : !wanted && all.length === 0 ? <EmptyChat title="لا يوجد لديك أصدقاء بعد" hint="أضف صديقاً، أو ابحث عن لاعب يسمح لأي أحد بإضافته.">
                  {/* That screen takes the place of the list: on a phone the group is over it */}
                  <button type="button" onClick={() => { groupStore.close(); chatStore.openPanel('add'); }} className={`mt-2 ${GREEN}`}><UserPlus className="w-4 h-4" aria-hidden="true" /><span>إضافة صديق</span></button>
                </EmptyChat>
                : (
                  <>
                    {shown.length > 0 && <ul className={ROWS}>{shown.map(row)}</ul>}
                    {others.length > 0 && (
                      <>
                        <GroupTitle>لاعبون من غير أصدقائك</GroupTitle>
                        <p className="px-3.5 py-1.5 text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">يُضاف منهم فقط من اختار «أي أحد مباشرة» في إعداداته.</p>
                        <ul className={ROWS}>{others.map(row)}</ul>
                      </>
                    )}
                  </>
                )}
      </div>
    </div>
  );
};
