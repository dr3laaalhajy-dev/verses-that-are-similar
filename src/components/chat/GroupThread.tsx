import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, Ban, ChevronDown, Copy, Eye, Flag, Forward, Info, Loader2, Lock, MicOff, Pin, PinOff, Reply, RotateCw, Trash2, UserPlus, X } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { inRoom, joinByCard, readChallenge, shortText } from '../../lib/chatChallenge';
import { placeAtNew } from '../../lib/chatUnread';
import { copyTextToClipboard } from '../../lib/userPreferences';
import { ayahToCopy, openAyah, openPage, readAyahRef, type AyahRef } from '../../lib/chatAyah';
import { CHAT_DELETED_REPORT_MS, CHAT_DELETE_FOR_ALL_MS, chatStore, panelBefore, useChat, type ChatPanel, type ChatQuote, type OutgoingMessage } from '../../lib/chatStore';
import type { ImageSize } from '../../lib/chatImage';
import type { VoiceShape } from '../../lib/chatVoice';
import { NEW_VOICE, voicePlayer } from '../../lib/voicePlayer';
import { groupStore, useGroups, type GroupInfo as InfoState, type GroupThreadState } from '../../lib/groupStore';
import type { BlockedPlayer } from '../../lib/playerBlocks';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { BlockSheet, aboutOf } from '../profile/PlayerSafetySheets';
import { ChatMenu, type MenuItem, type MenuPoint } from './ChatMenu';
import { EmptyChat, RetryButton } from './ChatList';
import type { PollText } from '../../../api/_lib/chatContent';
import { PollSheet } from './PollSheet';
import { AyahPicker } from './AyahPicker';
import { Composer } from './Composer';
import { ForwardSheet } from './ForwardSheet';
import { ImagePreview } from './ImagePreview';
import { ImageViewer } from './ImageViewer';
import { MessageBubble, type BubbleStatus } from './MessageBubble';
import { GroupIcon } from './GroupIcon';
import { GroupInfo, showGroupPrivacy } from './GroupInfo';
import { GroupMemberCard } from './GroupMemberCard';
import { InviteFriends } from './GroupInvites';
import { GroupLinkScreen, GroupRequests } from './GroupLinks';
import { BannedPlayers, GroupEdit, GroupSettingsScreen } from './GroupManage';
import { GroupPinned } from './GroupPinned';
import { DELETED_TEXT, GroupReportSheet, type ReportTarget } from './GroupReports';
import { GroupMute } from './GroupRow';
import { ReactionRow } from './reactions';
import { membersLabel, voiceClosedText, nameOf, requestsLabel, runsOf, systemText } from './groupFormat';
import { countLabel, dayLabel, timeLabel, untilLabel } from './chatFormat';

/** This close to the end counts as reading it. */
const NEAR_END = 80;
const NEAR_TOP = 160;

interface Item {
  id: string; seq: number | null; kind: string; createdAt: string; senderId?: number; mine: boolean; body: string;
  status?: BubbleStatus; error?: string; deleted?: boolean; fromBlocked?: boolean; ayah?: AyahRef; page?: number; forwarded?: boolean; card?: string; poll?: PollText;
  image?: ImageSize & { src?: string }; imageRemoved?: true; voice?: VoiceShape; voiceRemoved?: true;
  deletedByAdmin?: boolean; replyTo?: ChatQuote; reaction?: number; reactions?: { n: number; count: number }[];
  event?: string; actorId?: number | null; targetId?: number | null;
}

/** Why the field is not there. null: it is. */
export function whyReadOnly(info: InfoState | null): string | null {
  if (!info || info.canWrite) return null;
  if (info.suspended) return 'هذه المجموعة موقوفة من الإدارة. يمكنك القراءة والمغادرة فقط.';
  if (info.writeMutedUntil) return `كتمك أحد المشرفين حتى ${untilLabel(info.writeMutedUntil)}`;
  return 'المشرفون فقط يكتبون في هذه المجموعة';
}

/** The panel to show now. One this player may not see any more (not an admin since, the links turned off) gives its place to the information. */
export function panelFor(panel: ChatPanel, info: InfoState): ChatPanel {
  const may: Partial<Record<NonNullable<ChatPanel>, boolean | undefined>> = {
    'group-edit': info.canEdit, 'group-settings': info.canEdit && Boolean(info.settings), 'group-link': info.canLink, 'group-requests': info.canLink, 'group-banned': info.role !== 'member',
  };
  return panel && panelBefore(panel) && !may[panel] ? panelBefore(panel) : panel;
}

/** Deleting a message for everyone, as the server decides it: mine within an hour, the leader any, an admin those of members. */
export function mayDeleteForAll(info: InfoState | null, m: { mine: boolean; senderId?: number; createdAt: string }, now = Date.now()): boolean {
  if (!info || info.suspended) return false;
  if (info.role === 'leader') return true;
  if (m.mine) return now - Date.parse(m.createdAt) < CHAT_DELETE_FOR_ALL_MS;
  // Who left is like a member
  return info.role === 'admin' && (info.members.find((x) => x.player.id === m.senderId)?.role ?? 'member') === 'member';
}

const playingKey = () => voicePlayer.getState().key;

/** Give it key={groupId}. */
export const GroupThread: React.FC<{ thread: GroupThreadState; outgoing: OutgoingMessage[]; onBack: () => void }> = ({ thread, outgoing, onBack }) => {
  const app = useApp();
  const { panel, blockedIds, images, voice } = useChat();
  const { groups, players, links } = useGroups();
  const { groupId, messages, hasMore, loadingOlder, info, extras, pinned, polls, newFrom } = thread;
  const me = Number(app.playerId);
  const group = groups.find((g) => g.groupId === groupId);
  const shape = info ?? group;
  const [menu, setMenu] = useState<{ item: Item; at: MenuPoint } | null>(null);
  const [muting, setMuting] = useState(false);
  const [reply, setReply] = useState<ChatQuote | null>(null);
  const [makingPoll, setMakingPoll] = useState(false);
  const [choosingAyah, setChoosingAyah] = useState(false);
  /** The message being forwarded. */
  const [forwarding, setForwarding] = useState<{ seq: number; body: string } | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  /** The player whose card is open. */
  const [pressed, setPressed] = useState<number | null>(null);
  /** The image chosen from the device, not sent yet. And the one open over the screen. */
  const [picked, setPicked] = useState<File | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  /** The player to block or unblock. */
  const [blocking, setBlocking] = useState<number | null>(null);
  /** The message the player was brought to, for a moment. */
  const [found, setFound] = useState<number | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  const [seenSeq, setSeenSeq] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const atEndRef = useRef(true);
  /** Opened, and put where it starts. Once: after it only the player moves it. */
  const placed = useRef(false);
  const before = useRef<{ first: number; height: number }>({ first: 0, height: 0 });

  const items = useMemo<Item[]>(() => [
    ...messages.map((m) => ({ ...m, id: String(m.seq), mine: m.mine === true, body: m.body ?? '', status: m.mine && !m.deleted ? 'sent' as const : undefined })),
    ...outgoing.map((m) => ({ id: m.clientId, seq: null, kind: 'text', senderId: me, mine: true, body: m.body, createdAt: m.createdAt, status: m.state, error: m.error, replyTo: m.replyTo, ayah: m.ayah, page: m.page, image: m.image, voice: m.voice })),
  ], [messages, outgoing, me]);
  const runs = useMemo(() => runsOf(items), [items]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const lastSeq = messages.at(-1)?.seq ?? 0;
  const newCount = atEnd ? 0 : messages.filter((m) => m.kind !== 'system' && !m.mine && m.seq > seenSeq).length;

  const toEnd = useCallback((smooth = false) => {
    const el = scroller.current;
    if (!el) return;
    placed.current = true;
    atEndRef.current = true;
    setAtEnd(true);
    if (smooth && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    else el.scrollTop = el.scrollHeight;
  }, []);
  const onScroll = () => {
    const el = scroller.current!;
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END;
    if (end !== atEndRef.current) { atEndRef.current = end; setAtEnd(end); }
    if (el.scrollTop < NEAR_TOP) void groupStore.loadOlder(groupId);
  };
  const onScrollRef = useRef(onScroll);
  onScrollRef.current = onScroll;

  // Older messages above: what is being read stays where it is. New ones below: followed only from the end.
  useLayoutEffect(() => {
    // Read again from the newest (somebody was blocked)
    if (messages.length === 0) atEndRef.current = true;
    const el = scroller.current;
    if (!el) return;
    const first = messages[0]?.seq ?? 0;
    // The answer of the server after opening: the first new message, unless the player moved meanwhile
    const start = !placed.current && newFrom !== null;
    if (start) placed.current = true;
    if (start && newFrom && atEndRef.current && placeAtNew(el, NEAR_END)) {
      atEndRef.current = false;
      setAtEnd(false);
      setSeenSeq(newFrom - 1);
      // Near the top: older ones are asked for, though nothing was scrolled by the player
      requestAnimationFrame(() => { if (scroller.current) onScrollRef.current(); });
    } else if (atEndRef.current) el.scrollTop = el.scrollHeight;
    else if (first < before.current.first) el.scrollTop += el.scrollHeight - before.current.height;
    before.current = { first, height: el.scrollHeight };
  }, [items, messages, loadingOlder, hasMore, newFrom]);
  // The keyboard opened, or the field grew: the end stays in view.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => { if (atEndRef.current) el.scrollTop = el.scrollHeight; });
    watch.observe(el);
    return () => watch.disconnect();
  }, [thread.status]);
  // A tall screen: the first page may not fill it, and then there is nothing to scroll.
  useEffect(() => {
    const el = scroller.current;
    if (el && hasMore && !loadingOlder && el.scrollHeight <= el.clientHeight) void groupStore.loadOlder(groupId);
  }, [hasMore, loadingOlder, messages, groupId]);
  useEffect(() => {
    if (!atEnd) return;
    // Not when it has just been put at the first new message
    if (atEndRef.current) setSeenSeq(lastSeq);
    const read = () => void groupStore.markRead(groupId);
    read();
    // Arrived while the app was in the background: read when the player is back
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [atEnd, lastSeq, groupId]);

  // Opening reads what it opened with, also when it does not start at the end
  const hasNew = Boolean(newFrom);
  useEffect(() => {
    if (!hasNew) return;
    const stop = () => document.removeEventListener('visibilitychange', read);
    const read = () => { if (document.hidden) return; stop(); void groupStore.markRead(groupId); };
    document.addEventListener('visibilitychange', read);
    read();
    return stop;
  }, [hasNew, groupId]);

  const goTo = useCallback(async (seq: number) => {
    // The place being read moves on purpose: the end is not followed meanwhile
    atEndRef.current = false;
    if (!(await groupStore.loadUntil(groupId, seq))) { toast.error('لم تعد الرسالة موجودة'); return; }
    setFound(seq);
    requestAnimationFrame(() => scroller.current?.querySelector(`[data-id="${seq}"]`)?.scrollIntoView({ block: 'center' }));
    // Already in view near the end: nothing scrolled, so nothing said where we are
    requestAnimationFrame(() => requestAnimationFrame(() => { if (scroller.current) onScrollRef.current(); }));
  }, [groupId]);
  useEffect(() => {
    if (found === null) return;
    const timer = setTimeout(() => setFound(null), 2000);
    return () => clearTimeout(timer);
  }, [found]);

  const openMenu = useCallback((id: string, at: MenuPoint) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (item && (!item.deleted || extras)) setMenu({ item, at });
  }, [extras]);
  const answer = useCallback((id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (item && item.seq !== null) setReply({ seq: item.seq, mine: item.mine, body: item.body, senderId: item.senderId });
  }, []);
  const retry = useCallback((id: string) => void groupStore.retry(groupId, id), [groupId]);
  const loadImage = useCallback((seq: number, part: 'thumb' | 'full') => groupStore.openImage(groupId, seq, part), [groupId]);
  const loadVoice = useCallback((id: string) => groupStore.openVoice(groupId, id), [groupId]);
  const viewImage = useCallback((id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (item?.image && item.seq !== null) setViewing(item.seq);
  }, []);
  const closeImage = useCallback(() => setViewing(null), []);
  /** Not there any more once it is deleted, or its sender blocked, while it is open. */
  const viewed = viewing === null ? undefined : items.find((i) => i.seq === viewing && i.image && !i.deleted && !i.fromBlocked);
  useEffect(() => { if (viewing !== null && !viewed) setViewing(null); }, [viewing, viewed]);
  const canImage = images && info?.canImage === true;
  const canVoice = voice && info?.canVoice === true;
  // Nothing goes on speaking after the group was left or suspended, or its message deleted, its sender blocked, or the voice hidden
  useEffect(() => () => voicePlayer.stop(), []);
  const playing = useSyncExternalStore(voicePlayer.subscribe, playingKey, playingKey);
  const playingGone = playing !== null && playing !== NEW_VOICE && !(voice && !info?.suspended && items.some((i) => i.id === playing && !i.deleted && !i.fromBlocked));
  useEffect(() => { if (playingGone) voicePlayer.stop(); }, [playingGone]);
  /** The microphone is for one: the voice challenge stops listening. */
  const mayRecord = () => { if (app.isListening) app.stopListening?.(); return true; };
  // The leader closed the images meanwhile
  useEffect(() => { if (!canImage) setPicked(null); }, [canImage]);
  const appRef = useRef(app);
  appRef.current = app;
  const showAyah = useCallback((ayah: AyahRef) => openAyah(appRef.current, ayah), []);
  const showPage = useCallback((page: number) => openPage(appRef.current, page), []);
  const pressCard = useCallback((cardId: string) => joinByCard(() => appRef.current, cardId), []);
  const openPlayer = useCallback((id: number | undefined) => {
    if (id && groupStore.getState().players[id]) setPressed(id);
  }, []);
  const openSender = useCallback((id: string) => openPlayer(itemsRef.current.find((i) => i.id === id)?.senderId), [openPlayer]);

  const copy = async (item: Item) => {
    const ayah = readAyahRef(item.ayah);
    if (await copyTextToClipboard(ayah ? ayahToCopy(ayah) : item.body)) toast.success('نُسخت الرسالة');
    else toast.error('تعذر النسخ');
  };
  const reveal = async (seq: number) => {
    const error = await groupStore.reveal(groupId, seq);
    if (error) toast.error(error);
  };
  const tell = async (work: Promise<string | null>) => { const error = await work; if (error) toast.error(error); };
  const deleteForMe = async (seq: number) => {
    const sure = await appConfirm('تُحذف الرسالة من عندك فقط، وتبقى عند بقية الأعضاء.', { title: 'حذف الرسالة', tone: 'danger', confirmLabel: 'حذف لي', cancelLabel: 'إلغاء' });
    if (sure) await tell(groupStore.deleteForMe(groupId, seq));
  };
  const deleteForAll = async (item: Item) => {
    const whose = item.mine ? 'رسالتك' : `رسالة ${nameOf(players, item.senderId)}`;
    const sure = await appConfirm(`تُحذف ${whose} من عند كل الأعضاء، ويظهر مكانها أنها حُذفت.`, { title: 'حذف عند الجميع', tone: 'danger', confirmLabel: 'حذف عند الجميع', cancelLabel: 'إلغاء' });
    if (sure) await tell(groupStore.deleteForAll(groupId, item.seq!));
  };
  const vote = useCallback(async (id: string, choices: number[]) => {
    const error = await groupStore.vote(groupId, Number(id), choices);
    if (error) toast.error(error);
    return !error;
  }, [groupId]);
  const closePoll = useCallback(async (id: string) => {
    const quiz = groupStore.getState().threads[groupId]?.polls?.[Number(id)]?.quiz;
    const sure = await appConfirm(quiz ? 'لا يجيب أحد بعد الآن، ويظهر الجواب الصحيح لكل الأعضاء. لا يمكن فتحه من جديد.' : 'يتوقف التصويت وتبقى النتيجة ظاهرة للأعضاء. لا يمكن فتحه من جديد.', { title: quiz ? 'إغلاق السؤال' : 'إغلاق الاستطلاع', confirmLabel: 'إغلاق', cancelLabel: 'إلغاء' });
    if (!sure) return;
    const error = await groupStore.closePoll(groupId, Number(id));
    if (error) toast.error(error);
  }, [groupId]);
  const canAnswer = extras && info?.canWrite === true;
  const canReact = extras && info !== null && !info.suspended;
  /** Also who is muted, and where only the admins write. */
  const canVote = info !== null && !info.suspended;
  const pressedMember = info?.members.find((m) => m.player.id === pressed);
  const pressedPlayer = pressed === null ? undefined : pressedMember?.player ?? players[pressed];
  const isBlocked = (id: number | undefined) => (app.blockedPlayers || []).some((b: BlockedPlayer) => b.id === id);
  const onBlockChanged = (id: number, blocked: boolean) => {
    const player = players[id];
    // The window sees the list change, and reads the messages of the groups again
    app.setBlockedPlayers((list: BlockedPlayer[]) => [
      ...list.filter((b) => b.id !== id),
      ...(blocked ? [{ id, name: player?.name || '', username: player?.username || '', uniquePlayerId: player?.uniquePlayerId || null }] : []),
    ]);
    void app.refreshBlockedPlayers();
    void chatStore.poll();
  };
  /** A deleted message may have been an image or a voice message. */
  const report = (item: Item) => setReporting({
    about: { kind: 'message', seq: item.seq! }, name: nameOf(players, item.senderId), text: item.deleted ? DELETED_TEXT : item.body,
    of: aboutOf(item, Boolean(images), Boolean(voice)),
  });
  const isPinned = (seq: number | null) => pinned.some((m) => m.seq === seq);
  const menuItems = (item: Item): MenuItem[] => [
    ...(canAnswer && item.seq !== null && !item.deleted ? [{ label: 'رد', icon: <Reply className="w-4 h-4" aria-hidden="true" />, onSelect: () => answer(item.id) }] : []),
    ...(!item.deleted && !item.image && !item.imageRemoved && !item.voice && !item.voiceRemoved ? [{ label: 'نسخ', icon: <Copy className="w-4 h-4" aria-hidden="true" />, onSelect: () => void copy(item) }] : []),
    // Also from a group where I may not write: it goes elsewhere. An invitation to a challenge is for one player, and a card, a poll, an image or a voice message for where it was sent
    ...(!item.card && canReact && !item.poll && !item.image && !item.imageRemoved && !item.voice && !item.voiceRemoved && item.seq !== null && !item.deleted && !readChallenge(item.body) ? [{ label: 'إعادة توجيه', icon: <Forward className="w-4 h-4 -scale-x-100" aria-hidden="true" />, onSelect: () => setForwarding({ seq: item.seq!, body: item.body }) }] : []),
    ...(canReact && info?.role !== 'member' && item.seq !== null && !item.deleted ? [isPinned(item.seq)
      ? { label: 'إلغاء التثبيت', icon: <PinOff className="w-4 h-4" aria-hidden="true" />, onSelect: () => void tell(groupStore.pin(groupId, item.seq!, false)) }
      : { label: 'تثبيت للجميع', icon: <Pin className="w-4 h-4" aria-hidden="true" />, onSelect: () => void tell(groupStore.pin(groupId, item.seq!, true)) }] : []),
    // A deleted one while its copy may still be there. An account that is gone has no messages
    ...(item.seq !== null && !item.mine && (!item.deleted || Date.now() - Date.parse(item.createdAt) < CHAT_DELETED_REPORT_MS)
      ? [{ label: images && item.image ? 'إبلاغ عن الصورة' : voice && item.voice ? 'إبلاغ عن الرسالة الصوتية' : 'إبلاغ عن الرسالة', icon: <Flag className="w-4 h-4" aria-hidden="true" />, onSelect: () => report(item) }] : []),
    ...(item.seq !== null && !item.mine && item.senderId && players[item.senderId]
      ? [{ label: isBlocked(item.senderId) ? 'إلغاء حظر المرسل' : 'حظر المرسل', icon: <Ban className="w-4 h-4" aria-hidden="true" />, danger: !isBlocked(item.senderId), onSelect: () => setBlocking(item.senderId!) }] : []),
    ...(item.status === 'failed' ? [{ label: 'إعادة المحاولة', icon: <RotateCw className="w-4 h-4" aria-hidden="true" />, onSelect: () => retry(item.id) }] : []),
    ...(extras && item.seq !== null ? [{ label: 'حذف لي', icon: <Trash2 className="w-4 h-4" aria-hidden="true" />, danger: true, onSelect: () => void deleteForMe(item.seq!) }] : []),
    ...(extras && item.seq !== null && !item.deleted && mayDeleteForAll(info, item) ? [{ label: 'حذف عند الجميع', icon: <Trash2 className="w-4 h-4" aria-hidden="true" />, danger: true, onSelect: () => void deleteForAll(item) }] : []),
    // Not on the server yet: only this device has it
    ...(item.seq === null && item.status !== 'sending' ? [{ label: 'حذف', icon: <Trash2 className="w-4 h-4" aria-hidden="true" />, danger: true, onSelect: () => groupStore.discard(groupId, item.id) }] : []),
  ];

  if (thread.status === 'gone' || !shape) {
    const gone = thread.status === 'gone';
    return (
      <section aria-label="المجموعة" className="relative flex-1 min-w-0 min-h-0 flex flex-col">
        {gone || thread.status === 'error' ? (
          <EmptyChat title={gone ? 'لم تعد في هذه المجموعة' : 'تعذر فتح المجموعة'} hint={gone ? 'حُذفت، أو لم تعد عضواً فيها.' : thread.error}>
            {!gone && <RetryButton onClick={() => groupStore.open(groupId)} />}
            {gone && <button type="button" data-report-gone onClick={() => { onBack(); chatStore.openPanel('group-past'); }} className="mt-2 min-h-11 px-4 inline-flex items-center gap-2 text-xs font-bold text-[#b91c1c] dark:text-rose-300 cursor-pointer"><Flag className="w-4 h-4" aria-hidden="true" />إبلاغ عمّا حدث فيها</button>}
            <button type="button" onClick={onBack} className="mt-2 min-h-11 px-5 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold cursor-pointer">رجوع إلى المحادثات</button>
          </EmptyChat>
        ) : <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري فتح المجموعة"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>}
      </section>
    );
  }

  const readOnly = whyReadOnly(info);
  const shown = info ? panelFor(panel, info) : null;
  const count = info ? info.members.length : group?.members ?? 0;
  return (
    <section aria-label={`مجموعة ${shape.name}`} className="relative flex-1 min-w-0 min-h-0 flex flex-col">
      <header className="shrink-0 h-[60px] pr-3 pl-14 flex items-center gap-2.5 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <button type="button" onClick={onBack} aria-label="رجوع إلى المحادثات" className="md:hidden w-10 h-10 -mr-1 shrink-0 rounded-full flex items-center justify-center text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
        <button type="button" disabled={!info} onClick={() => chatStore.openPanel('group-info')} aria-label={`معلومات مجموعة ${shape.name}`} className="flex-1 min-w-0 h-12 px-1 -mx-1 flex items-center gap-2.5 text-right rounded-[12px] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
          <GroupIcon icon={shape.icon} color={shape.color} className="w-10 h-10" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm sm:text-base font-bold truncate text-[#1c1917] dark:text-regalGold-100">{shape.name}</span>
            <span className="block text-[11px] leading-tight text-[#78716c] dark:text-regalGold-300/75">{membersLabel(count)}</span>
          </span>
        </button>
      </header>
      {info?.canLink && info.requests ? (
        <button type="button" onClick={() => chatStore.openPanel('group-requests')} data-group-waiting className="shrink-0 min-h-11 px-4 flex items-center gap-2 bg-[#fef3c7] dark:bg-amber-500/15 text-xs font-bold text-right text-[#92400e] dark:text-amber-300 cursor-pointer">
          <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="flex-1">{requestsLabel(info.requests)} بانتظار الرد</span><span className="underline underline-offset-4">عرض</span>
        </button>
      ) : null}

      <GroupPinned pinned={pinned} players={players} onGo={(seq) => void goTo(seq)} />

      {thread.status === 'error' ? (
        <EmptyChat title="تعذر فتح المجموعة" hint={thread.error}><RetryButton onClick={() => groupStore.open(groupId)} /></EmptyChat>
      ) : thread.status === 'loading' && items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل الرسائل"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
      ) : items.length === 0 ? (
        <EmptyChat title="لا توجد رسائل بعد" hint="تختفي الرسائل بعد شهرين من إرسالها." />
      ) : (
        <div className="relative flex-1 min-h-0">
          <div ref={scroller} onScroll={onScroll} className="custom-scrollbar relative h-full overflow-y-auto overflow-x-hidden [overflow-anchor:none] px-3 sm:px-4 pb-3">
            <div className="h-9 flex items-center justify-center">
              {loadingOlder && <Loader2 role="status" aria-label="جاري تحميل رسائل أقدم" className="w-5 h-5 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" />}
            </div>
            {!hasMore && (
              <button type="button" onClick={showGroupPrivacy} data-group-privacy className="mx-auto my-2 max-w-[92%] min-h-11 px-3 py-2 flex items-center gap-2 rounded-[12px] bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[11px] leading-relaxed text-center text-[#92400e] dark:text-amber-300 cursor-pointer">
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /><span>يقرأ كل الأعضاء ما تكتبه، وتُحفظ الرسائل مشفّرة لدى الخادم. اضغط لمعرفة المزيد.</span>
              </button>
            )}
            <div role="log" aria-label="رسائل المجموعة">
              {items.map((item, i) => {
                const { newDay, first, last } = runs[i];
                const quote = item.replyTo;
                /** The same for mine and for theirs. */
                const more = {
                  onMenu: openMenu, deleted: item.deleted, deletedByAdmin: item.deletedByAdmin, onGroup: links ? groupStore.openLink : undefined, ayah: item.ayah, onAyah: showAyah, page: item.page, onPage: showPage, forwarded: item.forwarded,
                  card: item.card, cardHost: item.mine ? 'أنت' : nameOf(players, item.senderId), sentAt: item.createdAt, onCard: pressCard, inRoom: inRoom(app),
                  poll: item.poll, pollResult: item.poll && item.seq !== null ? polls?.[item.seq] : undefined, onVote: item.poll && canVote ? vote : undefined,
                  image: images ? item.image : undefined, imageSrc: item.image?.src, imageRemoved: item.imageRemoved, loadImage, onImage: viewImage,
                  voice: voice ? item.voice : undefined, voiceRemoved: item.voiceRemoved, loadVoice,
                  onClosePoll: item.poll && canVote && (item.mine || info?.role !== 'member') ? closePoll : undefined,
                  reaction: item.reaction, reactions: item.reactions, found: found !== null && item.seq === found,
                  quoteSeq: quote?.seq, quoteName: quote && (quote.missing ? 'رد على رسالة' : quote.mine ? 'أنت' : nameOf(players, quote.senderId)),
                  quoteText: quote && (quote.missing ? 'الرسالة غير متاحة' : shortText(quote.body)), onQuote: goTo,
                  onReply: canAnswer && item.seq !== null ? answer : undefined,
                };
                return (
                  <React.Fragment key={item.id}>
                    {newDay && (
                      <div className="mt-4 mb-1 flex justify-center">
                        <span className="px-3 py-1 rounded-full bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[10px] font-bold text-[#92400e] dark:text-amber-300">{dayLabel(item.createdAt)}</span>
                      </div>
                    )}
                    {Boolean(newFrom) && item.seq === newFrom && (
                      <div data-chat-new className="my-3 flex items-center gap-3 text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300">
                        <span className="flex-1 h-px bg-[#6ee7b7] dark:bg-holyEmerald-500/40" />رسائل جديدة<span className="flex-1 h-px bg-[#6ee7b7] dark:bg-holyEmerald-500/40" />
                      </div>
                    )}
                    {item.kind === 'system' ? (
                      <p data-group-system={item.event} className="my-2.5 px-6 text-center text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75 [overflow-wrap:anywhere]">{systemText(item, players, me)}</p>
                    ) : item.mine ? (
                      <MessageBubble
                        id={item.id} body={item.body} mine time={timeLabel(item.createdAt)} status={item.status} error={item.error} joined={!first}
                        onRetry={retry} {...more}
                      />
                    ) : (
                      // The place of the picture is kept beside every message: the bubbles do not move when it goes down to a new one
                      <div className="flex items-end gap-1.5">
                        {last ? (
                          <button type="button" data-group-avatar onClick={() => openPlayer(item.senderId)} aria-label={`بروفايل ${nameOf(players, item.senderId)}`} className="w-7 h-7 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-[11px] flex items-center justify-center border-[0.5px] border-[#e7e0cc] cursor-pointer">
                            <PlayerAvatar avatarId={players[item.senderId ?? 0]?.avatarId} name={nameOf(players, item.senderId)} />
                          </button>
                        ) : <span className="w-7 shrink-0" aria-hidden="true" />}
                        <div className="flex-1 min-w-0">
                          {item.fromBlocked ? (
                            <div data-group-blocked data-id={item.id} className={`${first ? 'mt-2.5' : 'mt-0.5'} w-fit max-w-[84%] px-3 py-1.5 flex items-center gap-2 rounded-[16px] border-[0.5px] border-dashed border-[#a8a29e] dark:border-regalGold-500/30 text-xs text-[#78716c] dark:text-regalGold-300/75`}>
                              <span>رسالة من لاعب حظرته</span>
                              <button type="button" onClick={() => void reveal(item.seq!)} className="min-h-9 px-2 inline-flex items-center gap-1 font-bold text-[#065f46] dark:text-holyEmerald-300 cursor-pointer"><Eye className="w-3.5 h-3.5" aria-hidden="true" />عرض</button>
                            </div>
                          ) : (
                            <MessageBubble
                              id={item.id} body={item.body} mine={false} time={timeLabel(item.createdAt)} joined={!first}
                              sender={first ? nameOf(players, item.senderId) : undefined} onSender={openSender} {...more}
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
          {!atEnd && (
            <button type="button" onClick={() => toEnd(true)} aria-label={newCount ? `النزول إلى آخر رسالة، ${newCount} جديدة` : 'النزول إلى آخر رسالة'} className="absolute bottom-3 left-3 w-10 h-10 rounded-full bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 shadow-md text-[#064e3b] dark:text-holyEmerald-400 flex items-center justify-center cursor-pointer active:scale-95 transition-transform">
              <ChevronDown className="w-5 h-5" aria-hidden="true" />
              {newCount > 0 && <span className="absolute -top-1.5 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#064e3b] dark:bg-holyEmerald-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">{countLabel(newCount)}</span>}
            </button>
          )}
        </div>
      )}

      {thread.warned && !readOnly && (
        <div role="status" className="shrink-0 px-3 py-2 flex items-start gap-2 bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] leading-relaxed font-bold text-[#92400e] dark:text-amber-300">
          <Info className="w-4 h-4 mt-px shrink-0" aria-hidden="true" />
          <span className="flex-1">أُرسلت رسالتك، لكن فيها كلمة قد تجرح أحد الأعضاء. لنحافظ على الكلمة الطيبة.</span>
          <button type="button" onClick={() => groupStore.closeWarning(groupId)} aria-label="إخفاء التنبيه" className="w-7 h-7 -my-1 shrink-0 rounded-full flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" aria-hidden="true" /></button>
        </div>
      )}
      {readOnly ? (
        <p role="status" data-group-read-only className="shrink-0 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">{readOnly}</p>
      ) : <>
        {/* No microphone here: said why */}
        {voice && !canVoice && info?.voice && info.voice !== 'all' && (
          <p data-group-voice-closed={info.voice} className="shrink-0 px-3 pt-2 flex items-center justify-center gap-1.5 bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-[11px] text-[#78716c] dark:text-regalGold-300/75">
            <MicOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /><span>{voiceClosedText(info.voice, info.role)}</span>
          </p>
        )}
        <Composer friendId={groupId} name={shape.name} store={groupStore} slow={thread.slow} pending={outgoing.some((m) => m.state !== 'failed')} onSent={() => { setReply(null); toEnd(); }} reply={reply} replyName={nameOf(players, reply?.senderId)} onCancelReply={() => setReply(null)} onAyah={() => setChoosingAyah(true)} onImage={canImage ? () => chooser.current?.click() : undefined} onPoll={info?.canPoll ? () => setMakingPoll(true) : undefined}
          onVoice={canVoice ? (ready) => void groupStore.sendVoice(groupId, ready, reply ?? undefined) : undefined} mayRecord={mayRecord} />
      </>}

      {menu && <ChatMenu at={menu.at} items={menuItems(menu.item)} onClose={() => setMenu(null)}>
        {canReact && menu.item.seq !== null && !menu.item.deleted
          ? <ReactionRow current={menu.item.reaction} onPick={(n) => { const seq = menu.item.seq!; setMenu(null); void tell(groupStore.react(groupId, seq, n)); }} /> : null}
      </ChatMenu>}
      {choosingAyah && !readOnly && (
        <AyahPicker page={app.currentPage} onSendPage={(page) => { void groupStore.sendPage(groupId, page, reply ?? undefined); setChoosingAyah(false); setReply(null); toEnd(); }} name={shape.name} onClose={() => setChoosingAyah(false)} onSend={(ayah) => { void groupStore.sendAyah(groupId, ayah, reply ?? undefined); setChoosingAyah(false); setReply(null); toEnd(); }} />
      )}
      {canImage && !readOnly && (
        <input
          ref={chooser} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1} data-chat-image-input
          // Emptied: the same image can be chosen again
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setPicked(file); }}
        />
      )}
      {canImage && picked && !readOnly && (
        <ImagePreview
          file={picked} name={shape.name} onClose={() => setPicked(null)}
          onSend={(image) => { void groupStore.sendImage(groupId, image, reply ?? undefined); setPicked(null); setReply(null); toEnd(); }}
        />
      )}
      {images && viewed && (
        <ImageViewer
          key={viewed.id} seq={viewed.seq!} size={viewed.image!} name={nameOf(players, viewed.senderId)} load={loadImage} onClose={closeImage}
          onReport={viewed.mine ? undefined : () => { setViewing(null); report(viewed); }}
        />
      )}
      {makingPoll && info?.canPoll && !readOnly && <PollSheet create={(poll) => groupStore.createPoll(groupId, poll)} onClose={() => setMakingPoll(false)} onDone={() => { setMakingPoll(false); toEnd(); }} />}
      {forwarding && (
        <ForwardSheet
          text={shortText(forwarding.body)} forward={(to) => groupStore.forward(groupId, forwarding.seq, to)} groups={groups} viewerId={String(app.playerId || '')}
          blocked={app.blockedPlayers || []} chatBlockedIds={blockedIds} onClose={() => setForwarding(null)}
        />
      )}
      {shown === 'group-info' && info && <GroupInfo info={info} group={group} me={me} onMute={() => setMuting(true)} onReport={setReporting} onBlock={setBlocking} onMember={setPressed} />}
      {shown === 'group-invite' && info?.canAdd && <InviteFriends info={info} />}
      {shown === 'group-edit' && info && <GroupEdit info={info} />}
      {shown === 'group-settings' && info && <GroupSettingsScreen info={info} />}
      {shown === 'group-link' && info && <GroupLinkScreen info={info} />}
      {shown === 'group-requests' && info && <GroupRequests info={info} />}
      {shown === 'group-banned' && info && <BannedPlayers info={info} />}
      {pressed !== null && pressedPlayer && (
        <GroupMemberCard
          player={pressedPlayer} role={pressedMember?.role} blocked={isBlocked(pressed)} onClose={() => setPressed(null)} onBlock={() => setBlocking(pressed)}
          onReport={() => setReporting({ about: { kind: 'member', playerId: pressed }, name: pressedPlayer.name })}
        />
      )}
      {reporting && <GroupReportSheet groupId={groupId} target={reporting} onClose={() => setReporting(null)} />}
      {blocking !== null && (
        <BlockSheet
          target={{ id: blocking, name: nameOf(players, blocking), username: players[blocking]?.username }} isBlocked={isBlocked(blocking)}
          note={isBlocked(blocking) ? 'تعود رسائله إلى الظهور عندك في المجموعات.' : 'لا تظهر لك رسائله في المجموعات، وتبقى عند بقية الأعضاء. لا يُخبَر بأنك حظرته، ويبقى يرى ما تكتبه أنت في المجموعة.'}
          onClose={() => setBlocking(null)} onChanged={(on) => onBlockChanged(blocking, on)}
        />
      )}
      {muting && <GroupMute groupId={groupId} onClose={() => setMuting(false)} />}
    </section>
  );
};
