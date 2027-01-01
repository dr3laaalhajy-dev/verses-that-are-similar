import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, Ban, Bell, BellOff, CheckCheck, ChevronDown, CircleCheck, Copy, Flag, Forward, Info, Loader2, Lock, MoreVertical, Reply, RotateCw, Search, Swords, Trash2, UserRound, X } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { placeAtNew } from '../../lib/chatUnread';
import { copyTextToClipboard, shouldBroadcastPresence } from '../../lib/userPreferences';
import { inRoom, joinByCard, readChallenge, joinChallenge, shortText, startChallenge } from '../../lib/chatChallenge';
import { ayahToCopy, openAyah, openPage, readAyahRef, type AyahRef } from '../../lib/chatAyah';
import { CHAT_DELETE_FOR_ALL_MS, CHAT_DELETED_REPORT_MS, chatStore, isMuted, messageStatus, useChat, type ChatMessage, type ChatQuote, type ChatThreadState, type OutgoingMessage } from '../../lib/chatStore';
import { IMAGE_TEXT, type ImageSize } from '../../lib/chatImage';
import { VOICE_TEXT } from '../../lib/chatVoice';
import { NEW_VOICE, voicePlayer } from '../../lib/voicePlayer';
import { useOwnPrivacy } from '../../lib/presenceStore';
import { groupStore, useGroups } from '../../lib/groupStore';
import { isBlockedPlayer, type BlockedPlayer } from '../../lib/playerBlocks';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { BlockSheet, ReportMessageSheet, ReportSheet, aboutOf, type MessageAbout } from '../profile/PlayerSafetySheets';
import { ChatMenu, type MenuItem, type MenuPoint } from './ChatMenu';
import { EmptyChat, RetryButton, changePrefs, confirmDeleteConversation } from './ChatList';
import { ChatProfile } from './ChatProfile';
import { ChatSearch } from './ChatSearch';
import { Composer } from './Composer';
import { AyahPicker } from './AyahPicker';
import { ImagePreview } from './ImagePreview';
import { ImageViewer } from './ImageViewer';
import { ForwardSheet } from './ForwardSheet';
import { FriendStatus } from './FriendStatus';
import { MessageBubble, type BubbleStatus } from './MessageBubble';
import { PrivacyNote, showPrivacy } from './PrivacyNote';
import { MuteSheet } from './MuteSheet';
import { ReactionRow } from './reactions';
import { useTyping } from './useChatLive';
import { CHAT_THEMES } from './chatTheme';
import { countLabel, dayKey, dayLabel, timeLabel } from './chatFormat';

/** This close to the end counts as reading it. */
const NEAR_END = 80;
const NEAR_TOP = 160;
const JOIN_MS = 5 * 60_000;

const BAR_BUTTON = 'w-10 h-10 shrink-0 rounded-full flex items-center justify-center hover:bg-white/60 dark:hover:bg-obsidian-800 disabled:opacity-40 disabled:cursor-default cursor-pointer';

/** For the clipboard: a verse with its words, not its number alone. */
const textToCopy = (m: { body: string; ayah?: AyahRef }): string => { const ayah = readAyahRef(m.ayah); return ayah ? ayahToCopy(ayah) : m.body; };

const playingKey = () => voicePlayer.getState().key;

interface Item extends Omit<ChatMessage, 'seq'> { id: string; seq: number | null; status?: BubbleStatus; error?: string; imageSrc?: string }

interface Props {
  thread: ChatThreadState;
  outgoing: OutgoingMessage[];
  /** Phone: back to the list. */
  onBack: () => void;
}

/** Give it key={friendId}. */
export const ChatThread: React.FC<Props> = ({ thread, outgoing, onBack }) => {
  const { player, messages, hasMore, loadingOlder, otherDeliveredSeq, otherReadSeq, newFrom } = thread;
  const friendId = player.id;
  const [menu, setMenu] = useState<{ item: Item | null; at: MenuPoint } | null>(null);
  const [sheet, setSheet] = useState<'report' | 'block' | 'mute' | 'ayah' | { seq: number; body: string; about?: MessageAbout } | null>(null);
  /** The message being forwarded. */
  const [forwarding, setForwarding] = useState<{ seq: number; body: string } | null>(null);
  const app = useApp();
  const blockedByMe = isBlockedPlayer({ id: friendId }, app.blockedPlayers || []);
  /** In the chat only: the friendship stays. A block from the profile comes first. */
  const { blockedIds, extras, panel, conversations, target, images, imagesOffIds, voice, voiceOffIds } = useChat();
  /** The image chosen from the device, not sent yet. And the one open over the screen. */
  const [picked, setPicked] = useState<File | null>(null);
  const [viewing, setViewing] = useState<{ seq: number; mine: boolean; size: ImageSize } | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const { on: groupsOn, links, groups } = useGroups();
  const theme = chatStore.getTheme(friendId);
  const chatBlocked = blockedIds.includes(friendId);
  const inList = conversations.find((c) => c.player.id === friendId);
  const muted = isMuted(inList);
  const changeMute = () => (muted ? void changePrefs(friendId, { mute: 'off' }) : setSheet('mute'));
  const [unblocking, setUnblocking] = useState(false);
  const readOnly = blockedByMe || chatBlocked || !thread.canSend;
  /** Choosing messages: their numbers. null: not choosing. */
  const [chosen, setChosen] = useState<ReadonlySet<number> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reply, setReply] = useState<ChatQuote | null>(null);
  /** The message the player was brought to, for a moment. */
  const [found, setFound] = useState<number | null>(null);
  const canChallenge = !readOnly && !app.systemSettings?.hideGroupChallenge;
  const [atEnd, setAtEnd] = useState(true);
  /** The last message seen at the end: newer ones of the friend are counted on the button. */
  const [seenSeq, setSeenSeq] = useState(0);

  const scroller = useRef<HTMLDivElement>(null);
  const atEndRef = useRef(true);
  /** Opened, and put where it starts. Once: after it only the player moves it. */
  const placed = useRef(false);
  const before = useRef<{ first: number; height: number }>({ first: 0, height: 0 });

  const items = useMemo<Item[]>(() => [
    ...messages.map((m) => ({
      ...m, id: String(m.seq), imageSrc: m.image?.src,
      status: m.mine && !m.deleted ? messageStatus(m.seq, otherDeliveredSeq, otherReadSeq, m.delivered) : undefined,
    })),
    ...outgoing.map((m) => ({ id: m.clientId, seq: null, mine: true, body: m.body, createdAt: m.createdAt, status: m.state, error: m.error, replyTo: m.replyTo, ayah: m.ayah, page: m.page, image: m.image, imageSrc: m.image?.src, voice: m.voice })),
  ], [messages, outgoing, otherDeliveredSeq, otherReadSeq]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const lastSeq = messages.length ? messages[messages.length - 1].seq : 0;
  const ownPrivacy = useOwnPrivacy();
  // Whoever hides it neither shows nor sees "typing". Before the server says so it follows the "online" setting
  // Hidden a moment ago: at once, before the conversation is read again
  const mayType = (thread.typing ?? shouldBroadcastPresence(app.librarySettings)) && ownPrivacy?.typing !== false;
  const lastTheirs = messages.reduce((last, m) => (m.mine ? last : m.seq), 0);
  const [typing, tellTyping] = useTyping(readOnly || !mayType ? null : thread.channel, lastTheirs);
  const newCount = atEnd ? 0 : messages.filter((m) => !m.mine && m.seq > seenSeq).length;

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
    if (el.scrollTop < NEAR_TOP) void chatStore.loadOlder(friendId);
  };

  const onScrollRef = useRef(onScroll);
  onScrollRef.current = onScroll;

  // Older messages above: what is being read stays where it is. New ones below: followed only from the end.
  useLayoutEffect(() => {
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
    if (el && hasMore && !loadingOlder && el.scrollHeight <= el.clientHeight) void chatStore.loadOlder(friendId);
  }, [hasMore, loadingOlder, messages, friendId]);

  useEffect(() => {
    if (!atEnd) return;
    // Not when it has just been put at the first new message
    if (atEndRef.current) setSeenSeq(lastSeq);
    const read = () => void chatStore.markRead(friendId);
    read();
    // Arrived while the app was in the background: read when the player is back
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [atEnd, lastSeq, friendId]);

  // Opening reads what it opened with, also when it does not start at the end
  const hasNew = Boolean(newFrom);
  useEffect(() => {
    if (!hasNew) return;
    const stop = () => document.removeEventListener('visibilitychange', read);
    const read = () => { if (document.hidden) return; stop(); void chatStore.markRead(friendId); };
    document.addEventListener('visibilitychange', read);
    read();
    return stop;
  }, [hasNew, friendId]);

  const goTo = useCallback(async (seq: number) => {
    // The place being read moves on purpose: the end is not followed meanwhile
    atEndRef.current = false;
    if (!(await chatStore.loadUntil(friendId, seq))) { toast.error('لم تعد الرسالة موجودة'); return; }
    setFound(seq);
    requestAnimationFrame(() => scroller.current?.querySelector(`[data-id="${seq}"]`)?.scrollIntoView({ block: 'center' }));
    // Already in view near the end: nothing scrolled, so nothing said where we are
    requestAnimationFrame(() => requestAnimationFrame(() => { if (scroller.current) onScrollRef.current(); }));
  }, [friendId]);
  // Chosen from the search over the list
  useEffect(() => {
    if (target?.friendId !== friendId) return;
    chatStore.targetReached();
    void goTo(target.seq);
  }, [target, friendId, goTo]);
  useEffect(() => {
    if (found === null) return;
    const timer = setTimeout(() => setFound(null), 2000);
    return () => clearTimeout(timer);
  }, [found]);

  const openMenu = useCallback((id: string, at: MenuPoint) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (item) setMenu({ item, at });
  }, []);
  const answer = useCallback((id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (item && item.seq !== null) setReply({ seq: item.seq, mine: item.mine, body: item.body });
  }, []);
  const toggle = useCallback((id: string) => setChosen((now) => {
    const next = new Set(now);
    if (!next.delete(Number(id))) next.add(Number(id));
    return next;
  }), []);
  /** Those still here: one may be gone meanwhile. */
  const chosenMessages = chosen ? messages.filter((m) => chosen.has(m.seq)) : [];
  const withText = chosenMessages.filter((m) => !m.deleted && !m.image && !m.imageRemoved && !m.voice && !m.voiceRemoved);
  const allChosen = chosenMessages.length === messages.length;
  const loadImage = useCallback((seq: number, part: 'thumb' | 'full') => chatStore.openImage(friendId, seq, part), [friendId]);
  const viewImage = useCallback((id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (item?.image && item.seq !== null) setViewing({ seq: item.seq, mine: item.mine, size: item.image });
  }, []);
  const closeImage = useCallback(() => setViewing(null), []);
  // Deleted for both while it is open
  const viewingGone = viewing !== null && !messages.some((m) => m.seq === viewing.seq && !m.deleted);
  useEffect(() => { if (viewingGone) setViewing(null); }, [viewingGone]);
  const attachImage = () => { if (thread.imagesOff) toast.info(IMAGE_TEXT.friendOff); else chooser.current?.click(); };
  const changeImagesOff = async (off: boolean) => {
    const error = await chatStore.setImagesOff(friendId, off);
    if (error) toast.error(error);
  };
  const loadVoice = useCallback((id: string) => chatStore.openVoice(friendId, id), [friendId]);
  // Nothing goes on speaking after the conversation was left, or its message deleted, or the voice hidden
  useEffect(() => () => voicePlayer.stop(), []);
  const playing = useSyncExternalStore(voicePlayer.subscribe, playingKey, playingKey);
  const playingGone = playing !== null && playing !== NEW_VOICE && !(voice && items.some((i) => i.id === playing && !i.deleted));
  useEffect(() => { if (playingGone) voicePlayer.stop(); }, [playingGone]);
  const changeVoiceOff = async (off: boolean) => {
    const error = await chatStore.setVoiceOff(friendId, off);
    if (error) toast.error(error);
  };
  /** Before any recording. The microphone is for one: the voice challenge stops listening. */
  const mayRecord = () => {
    if (thread.voiceOff) { toast.info(VOICE_TEXT.friendOff); return false; }
    if (app.isListening) app.stopListening?.();
    return true;
  };
  const retry = useCallback((id: string) => void chatStore.retry(friendId, id), [friendId]);

  const copy = async (text: string, done = 'نُسخت الرسالة') => {
    const ok = await copyTextToClipboard(text);
    if (ok) toast.success(done);
    else toast.error('تعذر النسخ');
    return ok;
  };
  const copyChosen = async () => {
    const chosenMessages = withText;
    const many = chosenMessages.length > 1;
    const text = chosenMessages.map((m) => (many ? `${m.mine ? 'أنا' : player.name}: ${textToCopy(m)}` : textToCopy(m))).join('\n');
    if (await copy(text, many ? 'نُسخت الرسائل' : undefined)) setChosen(null);
  };
  const deleteChosen = async () => {
    const seqs = chosenMessages.map((m) => m.seq);
    const sure = await appConfirm(`عدد الرسائل المحددة: ${seqs.length}. تُحذف من عندك فقط، وتبقى عند ${player.name}.`, {
      title: 'حذف الرسائل المحددة', tone: 'danger', confirmLabel: 'حذف لي', cancelLabel: 'إلغاء',
    });
    if (!sure) return;
    setDeleting(true);
    const error = await chatStore.deleteForMe(friendId, seqs);
    setDeleting(false);
    if (error) toast.error(error);
    else setChosen(null);
  };
  const deleteForMe = async (seq: number) => {
    const sure = await appConfirm(`تُحذف الرسالة من عندك فقط، وتبقى عند ${player.name}.`, {
      title: 'حذف الرسالة', tone: 'danger', confirmLabel: 'حذف لي', cancelLabel: 'إلغاء',
    });
    if (!sure) return;
    const error = await chatStore.deleteForMe(friendId, [seq]);
    if (error) toast.error(error);
  };

  const deleteForAll = async (seq: number) => {
    const sure = await appConfirm(`تُحذف الرسالة من عندك ومن عند ${player.name}، ويظهر مكانها أنها حُذفت.`, {
      title: 'حذف عند الطرفين', tone: 'danger', confirmLabel: 'حذف عند الطرفين', cancelLabel: 'إلغاء',
    });
    if (!sure) return;
    const error = await chatStore.deleteForAll(friendId, seq);
    if (error) toast.error(error);
  };
  const react = async (seq: number, n: number) => {
    const error = await chatStore.react(friendId, seq, n);
    if (error) toast.error(error);
  };
  const changeBlock = () => (blockedByMe ? setSheet('block') : void (chatBlocked ? unblockInChat() : blockInChat()));

  const blockInChat = async () => {
    const sure = await appConfirm(`لن تصلك رسائل ${player.name} في الشات، ولن تتمكن من الكتابة حتى تلغي الحظر. ما يُكتب لك أثناء الحظر لن يظهر لك حتى بعد إلغائه. الصداقة تبقى كما هي.`, {
      title: 'حظر من الشات', tone: 'danger', confirmLabel: 'حظر', cancelLabel: 'إلغاء',
    });
    if (!sure) return;
    const error = await chatStore.setBlocked(friendId, true);
    if (error) toast.error(error);
  };
  const unblockInChat = async () => {
    setUnblocking(true);
    const error = await chatStore.setBlocked(friendId, false);
    setUnblocking(false);
    if (error) toast.error(error);
  };

  const onBlockChanged = (blocked: boolean) => {
    app.setBlockedPlayers((list: BlockedPlayer[]) => [
      ...list.filter((b) => b.id !== friendId),
      ...(blocked ? [{ id: friendId, name: player.name, username: player.username || '', uniquePlayerId: player.uniquePlayerId || null }] : []),
    ]);
    void app.refreshBlockedPlayers();
    void chatStore.poll(); // the friendship ended: only reading from now on
  };

  const appRef = useRef(app);
  appRef.current = app;
  const join = useCallback((code: string) => joinChallenge(appRef.current, code), []);
  const pressCard = useCallback((cardId: string) => joinByCard(() => appRef.current, cardId), []);
  const showAyah = useCallback((ayah: AyahRef) => openAyah(appRef.current, ayah), []);
  const showPage = useCallback((page: number) => openPage(appRef.current, page), []);

  const menuItems = (item: Item | null): MenuItem[] => {
    const trash = <Trash2 className="w-4 h-4" aria-hidden="true" />;
    const flag = <Flag className="w-4 h-4" aria-hidden="true" />;
    const ban = <Ban className="w-4 h-4" aria-hidden="true" />;
    const select = <CircleCheck className="w-4 h-4" aria-hidden="true" />;
    if (!item) {
      return [
        { label: 'معلومات المحادثة', icon: <UserRound className="w-4 h-4" aria-hidden="true" />, onSelect: () => chatStore.openPanel('profile') },
        ...(messages.length ? [{ label: 'بحث في المحادثة', icon: <Search className="w-4 h-4" aria-hidden="true" />, onSelect: () => chatStore.openPanel('search') }] : []),
        ...(canChallenge ? [{ label: 'دعوة إلى تحدٍّ', icon: <Swords className="w-4 h-4" aria-hidden="true" />, onSelect: () => startChallenge(app, player) }] : []),
        ...(messages.length ? [{ label: 'تحديد الرسائل', icon: select, onSelect: () => setChosen(new Set()) }] : []),
        ...(extras && inList ? [{ label: muted ? 'إلغاء الكتم' : 'كتم المحادثة', icon: muted ? <Bell className="w-4 h-4" aria-hidden="true" /> : <BellOff className="w-4 h-4" aria-hidden="true" />, onSelect: changeMute }] : []),
        { label: 'خصوصية المحادثة', icon: <Lock className="w-4 h-4" aria-hidden="true" />, onSelect: showPrivacy },
        { label: 'إبلاغ عن اللاعب', icon: flag, onSelect: () => setSheet('report') },
        blockedByMe ? { label: 'إلغاء الحظر', icon: ban, onSelect: () => setSheet('block') }
          : chatBlocked ? { label: 'إلغاء الحظر من الشات', icon: ban, onSelect: () => void unblockInChat() }
            : { label: 'حظر من الشات', icon: ban, danger: true, onSelect: () => void blockInChat() },
        ...(messages.length ? [{ label: 'حذف المحادثة من عندي', icon: trash, danger: true, onSelect: () => void confirmDeleteConversation(player) }] : []),
      ];
    }
    const list: MenuItem[] = [];
    if (extras && !readOnly && item.seq !== null && !item.deleted) list.push({ label: 'رد', icon: <Reply className="w-4 h-4" aria-hidden="true" />, onSelect: () => setReply({ seq: item.seq!, mine: item.mine, body: item.body }) });
    if (!item.deleted && !item.image && !item.imageRemoved && !item.voice && !item.voiceRemoved) list.push({ label: 'نسخ', icon: <Copy className="w-4 h-4" aria-hidden="true" />, onSelect: () => void copy(textToCopy(item)) });
    // Also from a conversation that can only be read: it goes to other friends. An invitation is for one player, and a card for where it was sent. An image and a voice message stay here
    if (!item.card && item.seq !== null && !item.deleted && !item.voice && !item.image && !item.voiceRemoved && !item.imageRemoved && !readChallenge(item.body)) list.push({ label: 'إعادة توجيه', icon: <Forward className="w-4 h-4 -scale-x-100" aria-hidden="true" />, onSelect: () => setForwarding({ seq: item.seq!, body: item.body }) });
    if (item.seq !== null) list.push({ label: 'تحديد', icon: select, onSelect: () => setChosen(new Set([item.seq!])) });
    if (item.status === 'failed') list.push({ label: 'إعادة المحاولة', icon: <RotateCw className="w-4 h-4" aria-hidden="true" />, onSelect: () => retry(item.id) });
    if (item.seq !== null && !item.mine && (!item.deleted || Date.now() - Date.parse(item.createdAt) < CHAT_DELETED_REPORT_MS)) {
      list.push({ label: images && item.image ? 'إبلاغ عن الصورة' : voice && item.voice ? 'إبلاغ عن الرسالة الصوتية' : 'إبلاغ عن الرسالة', icon: flag, onSelect: () => setSheet({ seq: item.seq!, body: item.deleted ? 'رسالة محذوفة. إن بقيت نسختها لدى الخادم تصل إلى الإدارة مع بلاغك.' : item.body, about: aboutOf(item, Boolean(images), Boolean(voice)) }) });
    }
    if (item.seq !== null) list.push({ label: 'حذف لي', icon: trash, danger: true, onSelect: () => void deleteForMe(item.seq!) });
    if (extras && item.seq !== null && item.mine && !item.deleted && Date.now() - Date.parse(item.createdAt) < CHAT_DELETE_FOR_ALL_MS) {
      list.push({ label: 'حذف عند الطرفين', icon: trash, danger: true, onSelect: () => void deleteForAll(item.seq!) });
    }
    // Not on the server yet: only this device has it
    if (item.seq === null && item.status !== 'sending') list.push({ label: 'حذف', icon: trash, danger: true, onSelect: () => chatStore.discard(friendId, item.id) });
    return list;
  };

  return (
    <section aria-label={`المحادثة مع ${player.name}`} className={`relative flex-1 min-w-0 min-h-0 flex flex-col ${CHAT_THEMES[theme].page}`}>
      {chosen ? (
        <header data-chat-choosing className="shrink-0 h-[60px] px-3 flex items-center gap-1 bg-[#d1fae5] dark:bg-obsidian-850 border-b-[0.5px] border-[#6ee7b7] dark:border-holyEmerald-500/30 text-[#065f46] dark:text-holyEmerald-300">
          <button type="button" onClick={() => setChosen(null)} aria-label="إلغاء التحديد" className={BAR_BUTTON}><X className="w-5 h-5" aria-hidden="true" /></button>
          <span role="status" className="flex-1 min-w-0 text-sm font-bold truncate">{chosenMessages.length ? `المحددة: ${chosenMessages.length}` : 'اختر الرسائل'}</span>
          <button
            type="button"
            onClick={() => setChosen(new Set(allChosen ? [] : messages.map((m) => m.seq)))}
            className="min-h-10 px-2.5 shrink-0 rounded-[10px] flex items-center gap-1 text-xs font-bold hover:bg-white/60 dark:hover:bg-obsidian-800 cursor-pointer"
          >
            <CheckCheck className="w-4 h-4" aria-hidden="true" />
            <span>{allChosen ? 'إلغاء الكل' : 'تحديد الكل'}</span>
          </button>
          <button type="button" disabled={!withText.length || deleting} onClick={() => void copyChosen()} aria-label="نسخ المحددة" className={BAR_BUTTON}><Copy className="w-5 h-5" aria-hidden="true" /></button>
          {/* On a wide screen the window's own close button is in this corner */}
          <button type="button" disabled={!chosenMessages.length || deleting} onClick={() => void deleteChosen()} aria-label="حذف المحددة من عندي" className={`${BAR_BUTTON} ml-10 text-[#b91c1c] dark:text-rose-300`}>
            {deleting ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Trash2 className="w-5 h-5" aria-hidden="true" />}
          </button>
        </header>
      ) : <header className="shrink-0 h-[60px] px-3 flex items-center gap-2.5 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <button
          type="button"
          onClick={onBack}
          aria-label="رجوع إلى المحادثات"
          className="md:hidden w-10 h-10 -mr-1 shrink-0 rounded-full flex items-center justify-center text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"
        >
          <ArrowRight className="w-5 h-5" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => chatStore.openPanel('profile')} aria-label={`معلومات المحادثة مع ${player.name}`} className="flex-1 min-w-0 h-12 px-1 -mx-1 flex items-center gap-2.5 text-right rounded-[12px] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
        <span className="w-10 h-10 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc]">
          <PlayerAvatar avatarId={player.avatarId} name={player.name} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm sm:text-base font-bold truncate text-[#1c1917] dark:text-regalGold-100">{player.name}</span>
          <FriendStatus friendId={friendId} typing={typing} shown={!readOnly && shouldBroadcastPresence(app.librarySettings)} />
        </span>
        </button>
        <button
          type="button"
          aria-label="خيارات المحادثة"
          aria-haspopup="menu"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ item: null, at: { x: r.left + r.width / 2, y: r.bottom } }); }}
          // On a wide screen the window's own close button is in this corner
          className="w-10 h-10 ml-10 shrink-0 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-200 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"
        >
          <MoreVertical className="w-5 h-5" aria-hidden="true" />
        </button>
      </header>}

      {thread.status === 'error' ? (
        <EmptyChat title="تعذر فتح المحادثة" hint={thread.error}><RetryButton onClick={() => chatStore.openThread(player)} /></EmptyChat>
      ) : thread.status === 'loading' && items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل الرسائل"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
      ) : items.length === 0 ? (
        <EmptyChat title={`ابدأ محادثتك مع ${player.name}`} hint="تختفي الرسائل بعد شهرين من إرسالها."><PrivacyNote /></EmptyChat>
      ) : (
        <div className="relative flex-1 min-h-0">
          <div ref={scroller} onScroll={onScroll} className="custom-scrollbar relative h-full overflow-y-auto overflow-x-hidden [overflow-anchor:none] px-3 sm:px-4 pb-3">
            {/* The same height with and without the spinner: nothing moves when it goes */}
            <div className="h-9 flex items-center justify-center">
              {loadingOlder && <Loader2 role="status" aria-label="جاري تحميل رسائل أقدم" className="w-5 h-5 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" />}
            </div>
            {!hasMore && <PrivacyNote />}
            <div role="log" aria-label="الرسائل">
              {items.map((item, i) => {
                const previous = items[i - 1];
                const newDay = !previous || dayKey(previous.createdAt) !== dayKey(item.createdAt);
                const joined = !newDay && previous.mine === item.mine && previous.status !== 'failed'
                  && Date.parse(item.createdAt) - Date.parse(previous.createdAt) < JOIN_MS;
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
                    <MessageBubble
                      id={item.id} body={item.body} mine={item.mine} time={timeLabel(item.createdAt)}
                      status={item.status} error={item.error} joined={joined} onMenu={openMenu} onRetry={retry}
                      selected={chosen && item.seq !== null ? chosen.has(item.seq) : undefined} onToggle={toggle}
                      deleted={item.deleted} reaction={item.reaction} otherReaction={item.otherReaction}
                      quoteSeq={item.replyTo?.seq} quoteName={item.replyTo && (item.replyTo.missing ? 'رد على رسالة' : item.replyTo.mine ? 'أنت' : player.name)}
                      quoteText={item.replyTo && (item.replyTo.missing ? 'الرسالة غير متاحة' : shortText(item.replyTo.body))}
                      onQuote={goTo} found={found !== null && item.seq === found} onJoin={canChallenge ? join : undefined} onGroup={links ? groupStore.openLink : undefined}
                      ayah={item.ayah} onAyah={showAyah} page={item.page} onPage={showPage} forwarded={item.forwarded} theme={theme}
                      image={images ? item.image : undefined} imageSrc={item.imageSrc} imageRemoved={item.imageRemoved} loadImage={loadImage} onImage={viewImage}
                      voice={voice ? item.voice : undefined} voiceRemoved={item.voiceRemoved} loadVoice={loadVoice}
                      card={item.card} cardHost={item.mine ? 'أنت' : player.name} sentAt={item.createdAt} onCard={pressCard} inRoom={inRoom(app)}
                      onReply={extras && !readOnly && item.seq !== null ? answer : undefined}
                    />
                  </React.Fragment>
                );
              })}
            </div>
          </div>
          {!atEnd && (
            <button
              type="button"
              onClick={() => toEnd(true)}
              aria-label={newCount ? `النزول إلى آخر رسالة، ${newCount} جديدة` : 'النزول إلى آخر رسالة'}
              className="absolute bottom-3 left-3 w-10 h-10 rounded-full bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 shadow-md text-[#064e3b] dark:text-holyEmerald-400 flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
            >
              <ChevronDown className="w-5 h-5" aria-hidden="true" />
              {newCount > 0 && (
                <span className="absolute -top-1.5 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#064e3b] dark:bg-holyEmerald-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">{countLabel(newCount)}</span>
              )}
            </button>
          )}
        </div>
      )}

      {thread.warned && !readOnly && !chosen && (
        <div role="status" data-chat-warning className="shrink-0 px-3 py-2 flex items-start gap-2 bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] leading-relaxed font-bold text-[#92400e] dark:text-amber-300">
          <Info className="w-4 h-4 mt-px shrink-0" aria-hidden="true" />
          <span className="flex-1">أُرسلت رسالتك، لكن فيها كلمة قد تجرح صديقك. لنحافظ على الكلمة الطيبة.</span>
          <button type="button" onClick={() => chatStore.closeWarning(friendId)} aria-label="إخفاء التنبيه" className="w-7 h-7 -my-1 shrink-0 rounded-full flex items-center justify-center cursor-pointer">
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      {chosen ? null : readOnly ? (
        <div role="status" data-chat-read-only className="shrink-0 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-center gap-3 bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">
          <span>{blockedByMe ? 'حظرت هذا اللاعب. المحادثة للقراءة فقط.' : chatBlocked ? 'ألغِ الحظر لتتمكن من المراسلة' : 'المحادثة للقراءة فقط. المراسلة بين الأصدقاء.'}</span>
          {(blockedByMe || chatBlocked) && (
            <button type="button" disabled={unblocking} onClick={() => (blockedByMe ? setSheet('block') : void unblockInChat())} className="disabled:opacity-50 min-h-9 px-3 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 cursor-pointer">إلغاء الحظر</button>
          )}
        </div>
      ) : (
        <Composer friendId={friendId} name={player.name} onSent={() => { setReply(null); toEnd(); }} reply={reply} onCancelReply={() => setReply(null)} onTyping={tellTyping} onAyah={() => setSheet('ayah')} onImage={images ? attachImage : undefined}
          onVoice={voice ? (ready) => void chatStore.sendVoice(friendId, ready, reply ?? undefined) : undefined} mayRecord={mayRecord} />
      )}
      {images && !readOnly && (
        <input
          ref={chooser} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1} data-chat-image-input
          // Emptied: the same image can be chosen again
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setPicked(file); }}
        />
      )}
      {images && picked && !readOnly && (
        <ImagePreview
          file={picked} name={player.name} onClose={() => setPicked(null)}
          onSend={(image) => { void chatStore.sendImage(friendId, image, reply ?? undefined); setPicked(null); setReply(null); toEnd(); }}
        />
      )}
      {images && viewing && messages.some((m) => m.seq === viewing.seq && m.image && !m.deleted) && (
        <ImageViewer
          key={viewing.seq} seq={viewing.seq} size={viewing.size} name={player.name} load={loadImage} onClose={closeImage}
          onReport={viewing.mine ? undefined : () => { const { seq } = viewing; setViewing(null); setSheet({ seq, body: 'صورة', about: 'image' }); }}
        />
      )}
      {menu && <ChatMenu at={menu.at} items={menuItems(menu.item)} onClose={() => setMenu(null)}>
        {extras && !readOnly && menu.item?.seq && !menu.item.deleted
          ? <ReactionRow current={menu.item.reaction} onPick={(n) => { const seq = menu.item!.seq!; setMenu(null); void react(seq, n); }} /> : null}
      </ChatMenu>}
      {panel === 'profile' && (
        <ChatProfile
          player={player} muted={muted} mutedUntil={inList?.mutedUntil} pinned={Boolean(inList?.pinned)} canSetPrefs={extras && Boolean(inList)}
          hasMessages={messages.length > 0} blocked={blockedByMe || chatBlocked}
          theme={theme} onTheme={(next) => chatStore.setTheme(friendId, next)}
          imagesOff={imagesOffIds.includes(friendId)} onImagesOff={images && (thread.canSend || imagesOffIds.includes(friendId)) ? changeImagesOff : undefined}
          voiceOff={voiceOffIds.includes(friendId)} onVoiceOff={voice && (thread.canSend || voiceOffIds.includes(friendId)) ? changeVoiceOff : undefined}
          onClose={() => chatStore.openPanel(null)} onSearch={() => chatStore.openPanel('search')} onGameProfile={() => app.handleOpenPlayerProfile(player)}
          onMute={changeMute} onPin={() => void changePrefs(friendId, { pinned: !inList?.pinned })}
          onChallenge={canChallenge ? () => startChallenge(app, player) : undefined}
          onBlock={changeBlock} onReport={() => setSheet('report')} onDelete={() => void confirmDeleteConversation(player)}
        />
      )}
      {panel === 'search' && (
        <ChatSearch player={player} onClose={() => chatStore.openPanel(null)} onChoose={(seq) => { chatStore.openPanel(null); void goTo(seq); }} />
      )}
      {sheet === 'ayah' && !readOnly && (
        <AyahPicker page={app.currentPage} onSendPage={(page) => { void chatStore.sendPage(friendId, page, reply ?? undefined); setSheet(null); setReply(null); toEnd(); }} name={player.name} theme={theme} onClose={() => setSheet(null)} onSend={(ayah) => { void chatStore.sendAyah(friendId, ayah, reply ?? undefined); setSheet(null); setReply(null); toEnd(); }} />
      )}
      {forwarding && (
        <ForwardSheet
          text={shortText(forwarding.body)} forward={(to) => chatStore.forward(friendId, forwarding.seq, to)} groups={groupsOn ? groups : []} viewerId={String(app.playerId || '')}
          blocked={app.blockedPlayers || []} chatBlockedIds={blockedIds} onClose={() => setForwarding(null)}
        />
      )}
      {sheet === 'mute' && <MuteSheet player={player} onClose={() => setSheet(null)} />}
      {sheet === 'report' && <ReportSheet target={player} onClose={() => setSheet(null)} />}
      {sheet === 'block' && <BlockSheet target={player} isBlocked={blockedByMe} onClose={() => setSheet(null)} onChanged={onBlockChanged} />}
      {sheet && typeof sheet === 'object' && (
        <ReportMessageSheet
          target={player} text={sheet.body} about={sheet.about} onClose={() => setSheet(null)}
          submit={(reason, note) => chatStore.reportMessage(friendId, sheet.seq, reason, note)}
        />
      )}
    </section>
  );
};
