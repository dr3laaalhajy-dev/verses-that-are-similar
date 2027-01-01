import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users, Lock, Globe, Loader2, Trash2, ArrowRight, LogOut,
  UserPlus, ChevronDown, ChevronUp, Check, Swords, Sparkles, Clock, X, UserX,
  Info, Settings, BookOpen, Layers, Zap, Hash, Crown, Play, Send, SlidersHorizontal
} from 'lucide-react';
import { HubHeader, HubBadge } from '../components/hub/HubList';
import { View } from '../types/challenges';
import { LiveReactionsOverlay } from '../components/LiveReactionsOverlay';
import { GroupCreatePage } from './GroupCreatePage';
import { roomInvitePayload } from '../lib/roomInvite';
import { friendsRealtimeService } from '../services/friendsRealtimeService';
import { supabase } from '../services/supabase';
import { roomLevelLines } from '../../api/_lib/questionLevel';
import { joinRoomChannel } from '../lib/roomChannel';
import { GroupGuideButton } from '../components/GroupGuideModal';
import { useApp, toast } from '../contexts/AppContext';
import { withoutBlocked } from '../lib/playerBlocks';
import { INVITE_DND_SECONDS, dndRemaining, rememberDnd } from '../lib/inviteDnd';
import { shouldBroadcastPresence } from '../lib/userPreferences';
import { presenceStore, useFriendsPresence } from '../lib/presenceStore';
import { RoomPasswordChip } from '../components/room/RoomPassword';
import { PlayerAvatar } from '../components/common/PlayerAvatar';
import { appConfirm } from '../lib/appDialog';
import { chatStore, useChatOffered } from '../lib/chatStore';
import { SendCardSheet } from '../components/room/SendCardSheet';
import { useBackLayer } from '../lib/backLayers';

export interface FriendInviteStateItem {
  status: 'idle' | 'sent' | 'declined' | 'accepted';
  cooldownRemaining?: number;
  dnd?: boolean;
}

export interface GroupWaitingPageProps {
  room: any;
  setShowCosmeticStore?: (show: boolean) => void;
  playerUsername: string | null;
  playerName: string | null;
  equippedTitle?: string;
  equippedNameColor?: string;
  handleStartRoomV1: () => void;
  v1IsStartingRoom: boolean;
  handleCancelRoomByHost: () => void;
  setView: (view: View) => void;
  setRoom: (room: any) => void;
  setIsResignModalOpen?: (open: boolean) => void;
}

/** Small action button inside the waiting-room card. */
const SMALL_ACTION =
  'flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] font-medium text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 active:scale-95 transition-all cursor-pointer whitespace-nowrap';

export const GroupWaitingPage: React.FC<GroupWaitingPageProps> = ({
  room,
  playerUsername,
  playerName,
  equippedNameColor,
  handleStartRoomV1,
  v1IsStartingRoom,
  handleCancelRoomByHost,
  setView,
  setRoom,
  setIsResignModalOpen
}) => {
  const app = useApp();
  const [isInviteDropdownOpen, setIsInviteDropdownOpen] = useState(false);
  // The challenge card goes through the chat: not there while the chat is hidden
  const chatVisible = useChatOffered();
  const [isCardSheetOpen, setIsCardSheetOpen] = useState(false);
  const [friendsList, setFriendsList] = useState<any[]>([]);
  const [isLoadingFriends, setIsLoadingFriends] = useState(false);
  const [sendingInviteId, setSendingInviteId] = useState<string | number | null>(null);
  const [kickingPlayerId, setKickingPlayerId] = useState<string | number | null>(null);

  // Resilient determination of creator/host status that persists across re-renders
  const currentMyId = String(app?.playerId || localStorage.getItem('quran_player_id') || '');
  const currentMyUser = String(playerUsername || localStorage.getItem('quran_player_username') || '').toLowerCase().replace(/^@+/, '');
  const currentMyName = String(playerName || localStorage.getItem('quran_player_name') || '').trim().toLowerCase();
  const currentMyUnique = String(app?.uniquePlayerId || localStorage.getItem('quran_unique_player_id') || '').toUpperCase();

  const creatorId = String(room?.creator_id || room?.player1Id || room?.player1_id || room?.hostId || room?.host_id || room?.player1?.id || '');
  const creatorUser = String(room?.player1?.username || room?.hostUsername || room?.creator_username || '').toLowerCase().replace(/^@+/, '');
  const creatorName = String(room?.player1?.name || room?.hostName || room?.creator_name || '').trim().toLowerCase();

  const isCreator = Boolean(
    (creatorId && currentMyId && creatorId === currentMyId) ||
    (creatorUser && currentMyUser && creatorUser === currentMyUser) ||
    (creatorName && currentMyName && creatorName === currentMyName) ||
    (creatorId && (creatorId === currentMyUser || creatorId === currentMyName || creatorId === currentMyUnique)) ||
    (room?.isHost === true) ||
    (room?.id && sessionStorage.getItem(`is_creator_${room.id}`) === 'true')
  );

  // Room Info & Edit Modals State
  const [isInfoModalOpen, setIsInfoModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  useBackLayer(isInfoModalOpen, () => setIsInfoModalOpen(false));
  useBackLayer(isEditModalOpen, () => setIsEditModalOpen(false));
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Body scroll lock when modals are open
  useEffect(() => {
    if (isInfoModalOpen || isEditModalOpen || isCardSheetOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isInfoModalOpen, isEditModalOpen, isCardSheetOpen]);

  const formatGameModeName = (mode: string) => {
    switch (String(mode || '').toUpperCase()) {
      case 'COMPLETION':
      case 'COMPLETE':
        return 'إكمال الآية الكريمة';
      case 'SURAH':
        return 'تحديد اسم السورة';
      case 'AUDIO':
        return 'تحدي التلاوة الصوتية';
      case 'WHO_AM_I':
        return 'تحدي من أنا؟';
      case 'ISLAMIC':
        return 'معلومات إسلامية عامة';
      case 'MIXED':
        return 'تحدي مهارات متعددة (مختلط)';
      case 'STANDARD':
      default:
        return 'تحدي المتشابهات (اختيار متعدد)';
    }
  };

  const handleSaveRoomSettings = async () => {
    if (!room?.id || !isCreator) return;

    setIsSavingSettings(true);
    try {
      const success = await app.handleUpdateRoomSettings(room.id);
      if (success) {
        setIsEditModalOpen(false);
      }
    } catch (err: any) {
      console.error('Error saving room settings:', err);
      toast.error('حدث خطأ أثناء حفظ الإعدادات');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Requirement 2: Function to kick player from room and invalidate invitation
  const handleKickPlayer = async (targetPlayer: any) => {
    if (!room?.id || !targetPlayer) return;
    const confirmKick = await appConfirm(
      `هل أنت متأكد من طرد اللاعب "${targetPlayer.name || 'اللاعب'}" من الغرفة؟`,
      {
        title: 'تأكيد طرد اللاعب',
        tone: 'danger',
        confirmLabel: 'طرد اللاعب',
        cancelLabel: 'إلغاء',
      }
    );
    if (!confirmKick) return;

    setKickingPlayerId(targetPlayer.id);
    try {
      // Send numeric playerId first (most reliable), then username/name as fallbacks
      // The server findPlayer() supports all three formats
      const myHostId =
        app?.playerId != null ? app.playerId :
        app?.uniquePlayerId || playerUsername || playerName;

      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'kick-player',
          roomId: room.id,
          hostId: myHostId,
          targetPlayerId: targetPlayer.id,
          targetPlayerName: targetPlayer.name
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(`تم طرد ${targetPlayer.name || 'اللاعب'} من الغرفة بنجاح`);
        if (data.room) {
          setRoom(data.room);
        } else {
          setRoom((prev: any) => ({
            ...prev,
            participants: (prev?.participants || []).filter((p: any) => String(p.id) !== String(targetPlayer.id) && p.name !== targetPlayer.name)
          }));
        }
      } else {
        toast.error(data.error || data.message || 'فشل طرد اللاعب');
      }
    } catch (e: any) {
      console.error('Error kicking player:', e);
      toast.error('حدث خطأ أثناء محاولة طرد اللاعب');
    } finally {
      setKickingPlayerId(null);
    }
  };

  // Requirement 4: Sender State per friend ID (inviteStatuses[friendId]) tracking idle, sent (10s), declined (30s), accepted
  const [inviteStatuses, setInviteStatuses] = useState<Record<string | number, FriendInviteStateItem>>({});

  const [, setPresenceTurn] = useState(0);
  useEffect(() => {
    const unsub = friendsRealtimeService.onPresenceChange(() => {
      // From the server: drawn again when the states change
      if (presenceStore.getMode() === 'server') setPresenceTurn((n) => n + 1);
    });
    return () => unsub();
  }, []);

  // Listen for real-time invite responses (invite_ignored, invite_declined, invite_accepted)
  useEffect(() => {
    const identifiers = [
      playerUsername,
      playerName,
      app?.uniquePlayerId,
      app?.playerId ? String(app.playerId) : null
    ].filter(Boolean) as string[];

    const unsubscribe = friendsRealtimeService.subscribeToInviteResponses(
      identifiers,
      (response) => {
        if (!response || !response.friendId) return;
        const fId = response.friendId;

        // Requirement 2: In case of ignore (10s timeout), reset invite button back to idle immediately
        if (response.event === 'invite_ignored') {
          setInviteStatuses(prev => ({
            ...prev,
            [fId]: { status: 'idle' as const }
          }));
        }
        // Requirement 2: In case of explicit decline, check doNotDisturb.
        // If true: disable button for 300s (5m) and show 'لا يمكن الإزعاج حالياً'. If false: 30s.
        else if (response.event === 'invite_declined') {
          const isDnd = Boolean(response.doNotDisturb);
          const longest = isDnd ? INVITE_DND_SECONDS : 30;
          const seconds = Math.min(Number(response.cooldownRemaining) || longest, longest);
          if (isDnd) rememberDnd('to', app?.playerId, fId, seconds);
          setInviteStatuses(prev => ({
            ...prev,
            [fId]: {
              status: 'declined' as const,
              cooldownRemaining: seconds,
              dnd: isDnd
            }
          }));
        }
        // Requirement 3: In case of acceptance, immediately change button to 'تم القبول'
        else if (response.event === 'invite_accepted') {
          setInviteStatuses(prev => ({
            ...prev,
            [fId]: { status: 'accepted' as const }
          }));
        }
        // Requirement 1 & 2: When player leaves or withdraws from the room, reset invite button back to 'إرسال دعوة' (idle)
        else if (response.event === 'player_left') {
          setInviteStatuses(prev => {
            const next = { ...prev };
            delete next[fId];
            return next;
          });
        }
      }
    );

    return () => {
      unsubscribe();
    };
  }, [playerUsername, playerName, app?.uniquePlayerId, app?.playerId]);

  // 1-second interval ticker managing cooldown timers per friend
  useEffect(() => {
    const timer = setInterval(() => {
      setInviteStatuses(prev => {
        let hasChanges = false;
        const next: Record<string | number, FriendInviteStateItem> = {};

        for (const [idKey, item] of Object.entries(prev)) {
          if (item.cooldownRemaining !== undefined && item.cooldownRemaining > 0) {
            hasChanges = true;
            const newRemaining = item.cooldownRemaining - 1;
            if (newRemaining <= 0) {
              // Cooldown expired: return to idle
              next[idKey] = { status: 'idle' as const };
            } else {
              next[idKey] = { ...item, cooldownRemaining: newRemaining };
            }
          } else {
            next[idKey] = item;
          }
        }

        return hasChanges ? next : prev;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Each leave is handled once: the room keeps its last reaction, and every room update is a new
  // object, which would clear the friend's countdown again and again.
  const handledLeaveRef = useRef('');

  // Requirement 1 & 2: Listen to leave event from room reactions / socket channel directly to reset invite button
  useEffect(() => {
    if (!room?.id) return;

    // A) If room.lastReaction or room.playersProgress.__lastReaction is 'player_left'
    const lastReaction = (room as any)?.lastReaction || (room as any)?.playersProgress?.__lastReaction;
    if (lastReaction && (lastReaction.action === 'player_left' || lastReaction.type === 'LEAVE' || lastReaction.action === 'player_abandoned')) {
      const leftPlayerId = lastReaction.playerId;
      const leftPlayerName = lastReaction.playerName;
      const leaveKey = `${room.id}|${leftPlayerId ?? leftPlayerName}|${lastReaction.timestamp ?? ''}`;
      const isNewLeave = handledLeaveRef.current !== leaveKey;
      handledLeaveRef.current = leaveKey;

      // Find matching friend from friendsList
      const matchingFriend = friendsList.find(f =>
        (leftPlayerId && String(f.id) === String(leftPlayerId)) ||
        (leftPlayerName && f.name && f.name.trim().toLowerCase() === String(leftPlayerName).trim().toLowerCase()) ||
        (f.uniquePlayerId && leftPlayerId && String(f.uniquePlayerId).toUpperCase() === String(leftPlayerId).toUpperCase()) ||
        (f.username && leftPlayerId && f.username.toLowerCase().replace(/^@+/, '') === String(leftPlayerId).toLowerCase().replace(/^@+/, ''))
      );

      const targetKey = matchingFriend ? matchingFriend.id : leftPlayerId;
      if (targetKey && isNewLeave) {
        setInviteStatuses(prev => {
          if (!prev[targetKey]) return prev;
          const next = { ...prev };
          delete next[targetKey];
          return next;
        });
      }
    }

    // B) Direct Supabase channel listener for `room_sync_${room.id}`
    // Shared room channel (one per room for all pages; see lib/roomChannel).
    const broadcastHandlers: Record<string, (message: any) => void> = {};

    // Helper: given a new rooms row, rebuild the participants array by merging
    // existing participants with any new player IDs found in playersProgress.
    const syncParticipants = async (newRoomRow: any, prevParticipants: any[]) => {
      const prog: Record<string, any> = newRoomRow?.playersProgress || {};
      const kickedList: string[] = Array.isArray(prog.__kicked) ? prog.__kicked : [];

      // Collect numeric player IDs from playersProgress keys (skip meta keys like __kicked)
      const progIds = Object.keys(prog)
        .filter(k => !k.startsWith('__'))
        .map(k => parseInt(k))
        .filter(n => !isNaN(n) && n > 0);

      // Always include player1Id
      if (newRoomRow?.player1Id && !progIds.includes(Number(newRoomRow.player1Id))) {
        progIds.push(Number(newRoomRow.player1Id));
      }

      // Find IDs not yet in the participants list
      const existingIds = new Set(prevParticipants.map((p: any) => Number(p.id)));
      const missingIds = progIds.filter(id => !existingIds.has(id));

      let newEntries: any[] = [];
      if (missingIds.length > 0) {
        try {
          const { data } = await supabase
            .from('players')
            .select('id, name, username, uniquePlayerId, activeFrame, seerahCompleted, generalCompleted')
            .in('id', missingIds);
          newEntries = (data || []).map((p: any) => ({
            ...p,
            isOnline: true,
            status: 'joined',
            score: prog[String(p.id)]?.score || 0
          }));
        } catch (_) {}
      }

      // Remove kicked players and merge new ones
      const merged = [
        ...prevParticipants.filter((p: any) => {
          const pIdStr = String(p.id);
          const pName = String(p.name || '').trim().toLowerCase();
          const pUser = String(p.username || '').trim().toLowerCase().replace(/^@+/, '');
          return !kickedList.includes(pIdStr) && !kickedList.includes(pName) && !kickedList.includes(pUser);
        }),
        ...newEntries
      ];

      // Deduplicate by id
      const seen = new Set<number>();
      return merged.filter((p: any) => {
        const n = Number(p.id);
        if (seen.has(n)) return false;
        seen.add(n);
        return true;
      });
    };

    // The host is rooms.player1Id. When it changes (play again: the original host is back), the
    // old player1 object must not survive, or the previous host would keep the host controls.
    const hostObject = (prev: any, newRow: any, participants: any[]) => {
      if (newRow?.player1Id === undefined || String(newRow.player1Id) === String(prev?.player1Id ?? prev?.player1?.id)) {
        return prev?.player1 || newRow?.player1;
      }
      return newRow?.player1 || (participants || []).find((p: any) => String(p.id) === String(newRow.player1Id)) || { id: newRow.player1Id };
    };

    // Server: leadership moved (play again). Take the server's room as it is.
    broadcastHandlers['host_changed'] = ({ payload }: any) => {
      const next = payload?.room;
      if (!next || String(next.id) !== String(room.id)) return;
      setRoom((prev: any) => prev ? { ...prev, ...next } : prev);
    };

    const onRoomChange = async (payload: any) => {
        if (!payload?.new) return;
        const newRow = payload.new;

        // We need current participants — capture via a ref snapshot before async work
        setRoom((prev: any) => {
          // Schedule async update: fetch missing players then apply
          (async () => {
            const updatedParticipants = await syncParticipants(newRow, prev?.participants || []);
            setRoom((p: any) => p ? {
              ...p,
              ...newRow,
              player1: hostObject(p, newRow, updatedParticipants),
              participants: updatedParticipants
            } : p);
          })();
          // Synchronous interim update: merge room fields, keep existing participants
          return prev ? {
            ...prev,
            ...newRow,
            player1: hostObject(prev, newRow, prev?.participants || []),
            participants: prev?.participants || []
          } : prev;
        });
      };
    broadcastHandlers['room_settings_updated'] = ({ payload }: any) => {
        if (!payload) return;
        setRoom((prev: any) => prev ? {
          ...prev,
          ...payload
        } : prev);
        toast.info('قام المنشئ بتحديث إعدادات الغرفة');
      };
    broadcastHandlers['player_joined'] = ({ payload }: any) => {
        // A player accepted invite and joined — add them to participants immediately
        if (!payload) return;
        const joinedId   = payload.playerId   || payload.userId;
        const joinedName = payload.playerName || payload.name;
        if (!joinedId && !joinedName) return;

        setRoom((prev: any) => {
          if (!prev) return prev;
          const existing = (prev.participants || []).some((p: any) =>
            (joinedId   && String(p.id) === String(joinedId)) ||
            (joinedName && p.name && p.name.trim().toLowerCase() === String(joinedName).trim().toLowerCase())
          );
          if (existing) return prev;
          const newParticipant = {
            id: joinedId,
            name: joinedName || payload.name || 'متسابق',
            username: payload.playerUsername || payload.username || null,
            isOnline: true,
            status: 'joined',
            score: 0
          };
          return { ...prev, participants: [...(prev.participants || []), newParticipant] };
        });

        // Reset invite status so button returns to idle
        const match = friendsList.find(f =>
          (joinedId   && String(f.id) === String(joinedId)) ||
          (joinedName && f.name && f.name.trim().toLowerCase() === String(joinedName).trim().toLowerCase())
        );
        const target = match ? match.id : joinedId;
        if (target) {
          setInviteStatuses(prev => {
            const next = { ...prev };
            delete next[target];
            return next;
          });
        }
      };
    broadcastHandlers['player_left'] = ({ payload }: any) => {
        if (!payload) return;
        const leftId = payload.playerId || payload.friendId || payload.userId;
        const leftName = payload.playerName || payload.friendName || payload.name;

        // Remove from participants immediately on leave
        if (leftId || leftName) {
          setRoom((prev: any) => {
            if (!prev) return prev;
            const updatedParts = (prev.participants || []).filter((p: any) =>
              !(leftId   && String(p.id) === String(leftId)) &&
              !(leftName && p.name && p.name.trim().toLowerCase() === String(leftName).trim().toLowerCase())
            );
            return { ...prev, participants: updatedParts };
          });
        }

        const match = friendsList.find(f =>
          (leftId   && String(f.id) === String(leftId)) ||
          (leftName && f.name && f.name.trim().toLowerCase() === String(leftName).trim().toLowerCase())
        );
        const target = match ? match.id : leftId;
        if (target) {
          setInviteStatuses(prev => {
            const next = { ...prev };
            delete next[target];
            return next;
          });
        }
      };
    broadcastHandlers['participant_removed'] = ({ payload }: any) => {
        if (!payload) return;
        const leftId = payload.playerId || payload.friendId || payload.userId;
        const leftName = payload.playerName || payload.friendName || payload.name;
        const match = friendsList.find(f =>
          (leftId && String(f.id) === String(leftId)) ||
          (leftName && f.name && f.name.trim().toLowerCase() === String(leftName).trim().toLowerCase())
        );
        const target = match ? match.id : leftId;
        if (target) {
          setInviteStatuses(prev => {
            const next = { ...prev };
            delete next[target];
            return next;
          });
        }
      };
    broadcastHandlers['player_kicked'] = ({ payload }: any) => {
        if (!payload) return;
        const myIds = [
          String(app?.playerId || ''),
          String(playerUsername || '').toLowerCase().replace(/^@+/, ''),
          String(playerName || '').trim().toLowerCase(),
          String(app?.uniquePlayerId || '').toUpperCase()
        ].filter(Boolean);

        const kickedTargets = [
          String(payload.playerId || ''),
          String(payload.targetPlayerId || ''),
          String(payload.playerUsername || '').toLowerCase().replace(/^@+/, ''),
          String(payload.playerName || '').trim().toLowerCase()
        ].filter(Boolean);

        const amIKicked = myIds.some(id => kickedTargets.includes(id));
        if (amIKicked) {
          toast.error('تم إخراجك من الغرفة من قِبل المنشئ');
          setRoom(null);
          localStorage.removeItem('activeRoomId');
          setView('home');
          return;
        }

        // Another player was kicked: update participants list immediately
        setRoom((prev: any) => {
          if (!prev) return prev;
          const updatedParts = (prev.participants || []).filter((p: any) =>
            !kickedTargets.includes(String(p.id)) &&
            !kickedTargets.includes(String(p.name || '').trim().toLowerCase()) &&
            !kickedTargets.includes(String(p.username || '').trim().toLowerCase().replace(/^@+/, ''))
          );
          return { ...prev, participants: updatedParts };
        });

        // Reset invite status for kicked player if in friends list
        const match = friendsList.find(f =>
          (payload.playerId && String(f.id) === String(payload.playerId)) ||
          (payload.playerName && f.name && f.name.trim().toLowerCase() === String(payload.playerName).trim().toLowerCase())
        );
        if (match) {
          setInviteStatuses(prev => {
            const next = { ...prev };
            delete next[match.id];
            return next;
          });
        }
      };

    return joinRoomChannel(supabase, room.id, {
      onRoomChange,
      onBroadcast: (event: string, message: any) => broadcastHandlers[event]?.(message),
    });
  }, [room?.id, (room as any)?.lastReaction, (room as any)?.playersProgress?.__lastReaction, friendsList]);

  // Back in a waiting room: the five minutes of a friend who asked for them go on.
  useEffect(() => {
    setInviteStatuses(prev => {
      const next = { ...prev };
      for (const f of friendsList) {
        const left = dndRemaining('to', app?.playerId, f.id);
        if (left > 0 && !next[f.id]) next[f.id] = { status: 'declined', cooldownRemaining: left, dnd: true };
      }
      return next;
    });
  }, [friendsList, app?.playerId]);

  const fetchFriends = useCallback(async (isInitial = false) => {
    if (isInitial || friendsList.length === 0) {
      setIsLoadingFriends(true);
    }
    try {
      const viewerParam = playerUsername || playerName || '';
      const res = await fetch(`/api/friends?action=list&viewerId=${encodeURIComponent(viewerParam)}`);
      if (res.ok) {
        const data = await res.json();
        setFriendsList(data.friends || []);
      }
    } catch (e) {
      console.error('Error fetching friends for invite:', e);
    } finally {
      setIsLoadingFriends(false);
    }
  }, [playerUsername, playerName, friendsList.length]);

  useEffect(() => {
    if (!isCreator) return;
    fetchFriends(true);
  }, [isCreator, playerUsername, playerName]);

  // Online friends who are not currently active in this room (Allow re-inviting abandoned/left players)
  const activeParticipants = (room?.participants || []).filter((p: any) => !p.isAbandoned && p.status !== 'abandoned' && !p.hasLeft);
  const participantsNames = activeParticipants.map((p: any) => (p?.name || '').trim().toLowerCase());
  const participantsUsernames = activeParticipants.map((p: any) => (p?.username || '').trim().toLowerCase().replace(/^@+/, ''));
  const participantsIds = activeParticipants.map((p: any) => String(p?.id || ''));

  // Blocked players are never offered (the server refuses the invite too).
  const canSeePresence = shouldBroadcastPresence(app?.librarySettings);
  // From the server: every friend can be invited, the online ones first. A friend without a state is shown by name alone
  const byServer = useFriendsPresence(Boolean(isCreator)) === 'server';
  const showsOnline = (f: any) => canSeePresence && !f?.hideOnlineStatus && friendsRealtimeService.isPlayerOnline(f);
  const onlineFriends = withoutBlocked(friendsList, app?.blockedPlayers || []).filter(f => {
    if (!byServer) if (!canSeePresence || f?.hideOnlineStatus) return false;
    const isOnline = byServer || friendsRealtimeService.isPlayerOnline(f);
    const fName = (f.name || '').trim().toLowerCase();
    const fUser = (f.username || '').trim().toLowerCase().replace(/^@+/, '');
    const fId = String(f.id || '');
    const alreadyInRoom = participantsNames.includes(fName) || participantsUsernames.includes(fUser) || participantsIds.includes(fId);
    return isOnline && !alreadyInRoom;
  }).sort((a, b) => (byServer ? Number(showsOnline(b)) - Number(showsOnline(a)) : 0));

  const handleSendInvite = async (friend: any) => {
    if (!isCreator) return;
    const friendTarget = friend.id ? `user_${friend.id}` : (friend.uniquePlayerId || friend.username || friend.name);
    if (!friendTarget || !room?.id) return;

    setSendingInviteId(friend.id);
    try {
      const senderTarget = app?.uniquePlayerId || playerUsername || playerName || String(app?.playerId || '');
      const senderId = app?.playerId || playerUsername || playerName || '';
      const receiverId = friend.id || friend.uniquePlayerId || friend.username;

      // Backend enforcement: Check if receiver enabled Do Not Disturb (429 status)
      // Also triggers pardon logic if the receiver was previously kicked from this room
      try {
        const checkRes = await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'send-invite',
            senderId: String(senderId),
            receiverId: String(receiverId),
            roomId: room.id,  // allows backend to pardon kicked player if host re-invites
            notify: true
          })
        });

        // Refused (for example a block either way): a plain message, and no invite is sent.
        if (checkRes.status === 403) {
          const refused = await checkRes.json().catch(() => ({}));
          toast.error(refused?.message || 'لا يمكن إرسال الطلب');
          return;
        }

        if (checkRes.status === 429) {
          const errData = await checkRes.json();
          const rem = errData.cooldownRemaining || 300;
          rememberDnd('to', app?.playerId, friend.id, rem);
          setInviteStatuses(prev => ({
            ...prev,
            [friend.id]: {
              status: 'declined',
              cooldownRemaining: rem,
              dnd: true
            }
          }));
          return;
        }
      } catch (checkErr) {
        console.warn('Could not verify DND status with backend:', checkErr);
      }

      await friendsRealtimeService.sendRoomInvite(friendTarget, roomInvitePayload(
        room,
        { id: app?.playerId, name: playerName, username: playerUsername, target: senderTarget },
        friend,
      ));

      // Requirement 1 & 2: Set sent status with 10-second initial timeout timer
      // unless the friend's answer is already here.
      setInviteStatuses(prev => (prev[friend.id] && prev[friend.id].status !== 'idle') ? prev : {
        ...prev,
        [friend.id]: { status: 'sent' as const, cooldownRemaining: 10 }
      });
    } catch (e) {
      console.error('Failed to send room invite:', e);
    } finally {
      setSendingInviteId(null);
    }
  };
  const participantsCount = room?.participants?.length || 1;
  const levelLines = roomLevelLines(room);
  const canStart = (room?.participants?.length || 0) >= 2;

  return (
    <motion.div
      key="group_waiting"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className="w-full max-w-2xl mx-auto pt-3 pb-36 sm:pb-40 text-right"
      dir="rtl"
    >
      <HubHeader title="قاعة الانتظار" sub="انتظار انضمام بقية المتسابقين...">
        <GroupGuideButton />
      </HubHeader>

      {/* صندوق واحد: الغرفة، الأزرار الصغيرة، دعوة الأصدقاء، والمتسابقون */}
      <div
        data-waiting-card
        className="mt-4 bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden"
      >
        {/* الغرفة */}
        <div className="flex items-center gap-3 px-3.5 pt-3.5 pb-3">
          <span
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={room?.isPrivate ? { background: '#ffedd5', color: '#c2410c' } : { background: '#d1fae5', color: '#065f46' }}
          >
            {room?.isPrivate ? <Lock className="w-5 h-5" /> : <Globe className="w-5 h-5" />}
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <b className="text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100 truncate">{room?.name || 'غرفة التحدي'}</b>
              <HubBadge tone={room?.isPrivate ? 'amber' : 'emerald'}>{room?.isPrivate ? 'خاصة' : 'عامة'}</HubBadge>
            </div>
            <span className="flex items-center gap-1.5 text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse inline-block shrink-0" />
              <span>ظاهرة في قائمة الغرف</span>
            </span>
          </div>
          {room?.isPrivate && room?.password && (
            <RoomPasswordChip
              password={room.password}
              onCopy={() => {
                navigator.clipboard.writeText(room.password)
                  .then(() => toast.success('تم نسخ كلمة المرور'), () => toast.error('تعذر النسخ'));
              }}
            />
          )}
        </div>

        {/* الصعوبة التي اختارها المنشئ */}
        {levelLines.length > 0 && (
          <div data-waiting-levels className="mx-3.5 mb-3 px-3 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 flex items-start gap-2 text-xs text-[#1c1917] dark:text-regalGold-100">
            <SlidersHorizontal className="w-4 h-4 shrink-0 text-[#065f46] dark:text-emerald-300" aria-hidden="true" />
            <span className="text-[#78716c] dark:text-regalGold-300/75 shrink-0">صعوبة الأسئلة:</span>
            <span className="flex-1 min-w-0 font-medium">{levelLines.map((line) => <span key={line} className="block">{line}</span>)}</span>
          </div>
        )}

        {/* الأزرار الصغيرة: التفاصيل، الإعدادات (للمنشئ)، دعوة صديق */}
        <div className="flex items-center gap-1.5 px-3.5 pb-3">
          <button
            type="button"
            data-waiting-action="info"
            onClick={() => setIsInfoModalOpen(true)}
            className={SMALL_ACTION}
            title="عرض معلومات وتفاصيل الغرفة"
          >
            <Info className="w-3.5 h-3.5 text-[#1d4ed8]" />
            <span>التفاصيل</span>
          </button>
          {isCreator && (
            <button
              type="button"
              data-waiting-action="edit"
              onClick={() => {
                if (app?.fetchAvailableSkillCounts) {
                  app.fetchAvailableSkillCounts();
                }
                if (app?.prefillRoomSettingsForEdit) {
                  app.prefillRoomSettingsForEdit(room);
                }
                setIsEditModalOpen(true);
              }}
              className={SMALL_ACTION}
              title="تعديل إعدادات ونوع التحدي للغرفة"
            >
              <Settings className="w-3.5 h-3.5 text-[#b45309]" />
              <span>الإعدادات</span>
            </button>
          )}
          {isCreator && (
            <button
              type="button"
              data-waiting-action="invite"
              aria-expanded={isInviteDropdownOpen}
              onClick={() => setIsInviteDropdownOpen(!isInviteDropdownOpen)}
              className={`${SMALL_ACTION} ${isInviteDropdownOpen ? '!bg-[#d1fae5] !border-[#065f46]/30' : ''}`}
            >
              <UserPlus className="w-3.5 h-3.5 text-[#065f46]" />
              <span>دعوة صديق</span>
              <span className="text-[10px] px-1.5 rounded-md bg-[#d1fae5] text-[#065f46]">{onlineFriends.length}</span>
            </button>
          )}
        </div>

        {isCreator && chatVisible && room?.id && !app?.systemSettings?.hideGroupChallenge && (
          <div className="px-3.5 pb-3">
            <button
              type="button"
              data-waiting-action="card"
              onClick={() => { const open = () => setIsCardSheetOpen(true); if (!chatStore.askAge(open)) open(); }}
              className="w-full min-h-11 px-3 inline-flex items-center justify-center gap-2 rounded-xl bg-[#d1fae5] dark:bg-holyEmerald-500/15 border-[0.5px] border-[#065f46]/30 dark:border-holyEmerald-500/30 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 active:scale-[0.99] transition-all cursor-pointer"
            >
              <Send className="w-4 h-4 -scale-x-100" aria-hidden="true" />
              <span>دعوة إلى التحدي</span>
            </button>
          </div>
        )}

        {/* Friends Invite Dropdown (Host only - Online friends exclusively) */}
        <AnimatePresence>
          {isCreator && isInviteDropdownOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 bg-[#faf8f2]/60 dark:bg-obsidian-850/40"
            >
              {isLoadingFriends ? (
                <div className="py-4 text-center">
                  <Loader2 className="w-4 h-4 animate-spin text-[#065f46] mx-auto mb-1" />
                  <p className="text-xs text-[#78716c]">{byServer ? 'جاري تحميل الأصدقاء...' : 'جاري البحث عن الأصدقاء المتصلين...'}</p>
                </div>
              ) : onlineFriends.length === 0 ? (
                <div className="py-3 px-3 text-center text-xs text-[#78716c] dark:text-regalGold-300/75">
                  {byServer
                    ? 'لا يوجد أصدقاء لدعوتهم الآن'
                    : canSeePresence
                    ? 'لا يوجد أصدقاء متصلون حالياً'
                    : 'حالة الاتصال مخفية من الإعدادات — فعّل «إظهار حالة متصل الآن» لرؤية أصدقائك ودعوتهم'}
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto">
                  {onlineFriends.map((friend) => {
                    const fStatus = inviteStatuses[friend.id] || { status: 'idle' };
                    const isSending = sendingInviteId === friend.id;
                    const isIdle = fStatus.status === 'idle' && !isSending;
                    const isSent = fStatus.status === 'sent';
                    const isDeclined = fStatus.status === 'declined';
                    const isAccepted = fStatus.status === 'accepted';

                    return (
                      <div
                        key={friend.id}
                        className="flex items-center gap-3 px-3.5 py-2 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 last:border-b-0"
                      >
                        <div className="relative shrink-0">
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-[#d1fae5] text-[#064e3b] font-bold text-xs flex items-center justify-center">
                            <PlayerAvatar avatarId={friend.avatarId} name={friend.name} />
                          </div>
                          {(!byServer || showsOnline(friend)) && <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-obsidian-900" />}
                        </div>
                        <span className="flex-1 min-w-0 text-sm text-[#1c1917] dark:text-regalGold-100 truncate">{friend.name}</span>

                        <button
                          type="button"
                          onClick={() => handleSendInvite(friend)}
                          disabled={!isIdle}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all active:scale-95 flex items-center gap-1 shrink-0 ${
                            isAccepted
                              ? 'bg-[#d1fae5] text-[#065f46] cursor-default'
                              : isDeclined
                              ? 'bg-[#fee2e2] text-[#b91c1c] cursor-not-allowed'
                              : isSent
                              ? 'bg-[#fef3c7] text-[#92400e] cursor-default'
                              : 'bg-[#064e3b] hover:bg-[#065f46] text-white cursor-pointer'
                          }`}
                        >
                          {isSending ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>جاري الإرسال...</span>
                            </>
                          ) : isAccepted ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>تم القبول</span>
                            </>
                          ) : isDeclined ? (
                            <>
                              <X className="w-3 h-3" />
                              <span>
                                {fStatus.dnd
                                  ? `لا يمكن الإزعاج حالياً (${fStatus.cooldownRemaining || 300}ث)`
                                  : `تم الرفض (${fStatus.cooldownRemaining || 30}ث)`}
                              </span>
                            </>
                          ) : isSent ? (
                            <>
                              <Clock className="w-3 h-3 animate-pulse" />
                              <span>تم الإرسال ({fStatus.cooldownRemaining || 10}ث)</span>
                            </>
                          ) : (
                            <>
                              <Swords className="w-3 h-3" />
                              <span>إرسال دعوة</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* المتسابقون */}
        <div className="flex items-center justify-between px-3.5 py-2 bg-[#faf8f2] dark:bg-obsidian-850 border-y-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          <span className="text-xs text-[#78716c] dark:text-regalGold-300/75">المتسابقون ({participantsCount})</span>
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
          </span>
        </div>
        <div className="[&>*:last-child]:border-b-0">
        {(room?.participants || []).map((p: any, i: number) => {
          const isMe = p?.id === (playerUsername || playerName) || p?.name === playerName || String(p?.id) === currentMyId || (p?.username && currentMyUser && p.username.toLowerCase().replace(/^@+/, '') === currentMyUser);
          const nameColorToDisplay = isMe ? (equippedNameColor || p?.equippedNameColor) : p?.equippedNameColor;
          const isThisPlayerCreator = String(p?.id) === creatorId || (p?.name && creatorName && p.name.trim().toLowerCase() === creatorName) || p?.id === room?.player1Id;

          return (
            <div
              key={p?.id || i}
              className="flex items-center gap-3 px-3.5 py-2.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 min-w-0"
            >
              <div
                onClick={() => app.handleOpenPlayerProfile(p)}
                className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer hover:opacity-80 transition-opacity"
                title="عرض الملف الشخصي"
              >
                <div className="w-9 h-9 rounded-full overflow-hidden bg-[#d1fae5] text-[#064e3b] font-bold text-sm flex items-center justify-center shrink-0">
                  <PlayerAvatar avatarId={p?.avatarId} name={p?.name} fallback={String(i + 1)} />
                </div>
                <span
                  className="text-sm font-medium text-[#1c1917] dark:text-regalGold-100 truncate"
                  style={nameColorToDisplay ? { color: nameColorToDisplay } : undefined}
                >
                  {p?.name || 'لاعب'} {isMe && <span className="text-xs text-[#78716c] font-normal">(أنت)</span>}
                </span>
              </div>

              {isThisPlayerCreator ? (
                <HubBadge tone="amber"><Crown className="w-3 h-3" />المنشئ</HubBadge>
              ) : (
                isCreator && !isMe && (
                  <button
                    type="button"
                    onClick={() => handleKickPlayer(p)}
                    disabled={kickingPlayerId === p?.id}
                    title="طرد اللاعب من الغرفة"
                    className="px-2.5 py-1.5 rounded-lg bg-[#fee2e2] hover:bg-[#fecaca] text-[#b91c1c] transition-all active:scale-95 flex items-center gap-1 text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    {kickingPlayerId === p?.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <>
                        <UserX className="w-3.5 h-3.5" />
                        <span>طرد</span>
                      </>
                    )}
                  </button>
                )
              )}
            </div>
          );
        })}
        </div>
      </div>

      {/* Fixed / Sticky Action Controls at bottom */}
      <div className="sticky bottom-2 sm:bottom-4 z-30 mt-5 w-full bg-white/95 dark:bg-obsidian-900/95 backdrop-blur-xl rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-lg p-2.5 space-y-2">
        {isCreator ? (
          <>
            <button
              onClick={handleStartRoomV1}
              disabled={v1IsStartingRoom || !canStart}
              className={`w-full py-3.5 text-sm font-medium rounded-2xl transition-all flex items-center justify-center gap-2 ${
                !canStart
                  ? 'bg-[#e7e5e4] dark:bg-obsidian-800 text-[#a8a29e] cursor-not-allowed'
                  : 'bg-[#064e3b] hover:bg-[#065f46] text-white active:scale-[0.99] cursor-pointer'
              }`}
            >
              {v1IsStartingRoom ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
              <span>{v1IsStartingRoom ? 'جاري التحميل...' : canStart ? 'ابدأ التحدي الآن' : 'ابدأ التحدي الآن (بانتظار لاعب آخر)'}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setView('group_join')}
                className="flex-1 py-2.5 rounded-xl text-xs font-medium text-[#44403c] dark:text-regalGold-200 bg-[#f5f5f4] dark:bg-obsidian-800 hover:bg-[#e7e5e4] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                title="ستظل الغرفة متاحة"
              >
                <ArrowRight className="w-4 h-4" />
                <span>قائمة الغرف</span>
              </button>
              <button
                type="button"
                onClick={handleCancelRoomByHost}
                className="flex-1 py-2.5 rounded-xl text-xs font-medium text-[#b91c1c] bg-[#fee2e2] hover:bg-[#fecaca] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>إلغاء الغرفة</span>
              </button>
            </div>
            <p className="text-[11px] text-[#a8a29e] text-center">العودة لقائمة الغرف تُبقي الغرفة متاحة</p>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (setIsResignModalOpen) {
                setIsResignModalOpen(true);
              } else if (room?.id) {
                fetch('/api/1v1', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    action: 'resign',
                    roomId: room.id,
                    playerId: playerUsername || playerName
                  })
                }).catch(() => {});
                setRoom(null);
                setView('group_join');
              }
            }}
            className="w-full py-3 rounded-2xl text-sm font-medium text-[#b91c1c] bg-[#fee2e2] hover:bg-[#fecaca] transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            <span>الانسحاب من قاعة الانتظار</span>
          </button>
        )}
      </div>

      {/* Live reactions: a floating button (same as in the game), pinned above the bottom bar.
          Portalled to <body> so the page's transform animation cannot make it scroll with the page. */}
      {typeof document !== 'undefined' && createPortal(
        <div data-waiting-reactions className="fixed left-4 z-40" style={{ bottom: 'calc(4.75rem + env(safe-area-inset-bottom))' }}>
          <LiveReactionsOverlay
            roomId={room?.id || undefined}
            playerId={playerUsername || playerName || undefined}
            playerName={playerName || undefined}
            incomingReaction={room?.lastReaction || room?.playersProgress?.__lastReaction}
            variant="fab"
            align="left"
          />
        </div>,
        document.body
      )}

      {isCardSheetOpen && isCreator && room?.id && createPortal(
        <SendCardSheet key={room.id} roomId={String(room.id)} insideIds={participantsIds} onClose={() => setIsCardSheetOpen(false)} />,
        document.body
      )}

      {/* Room Details Modal (For All Players) - Mounted in Foremost Portal */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isInfoModalOpen && (
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto"
              dir="rtl"
              onClick={() => setIsInfoModalOpen(false)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-md bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-slate-100 text-right space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                      <Info className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-black text-slate-800 text-base">تفاصيل الغرفة</h3>
                      <p className="text-[11px] text-slate-400 font-bold">إعدادات وقواعد التحدي الحالي</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsInfoModalOpen(false)}
                    className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-all cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2.5 text-xs sm:text-sm">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">اسم الغرفة:</span>
                    <span className="font-black text-slate-800">{room?.name || 'غرفة التحدي'}</span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">رمز الدخول (Code):</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-black text-amber-700 bg-amber-100 px-2 py-0.5 rounded text-sm">{room?.code}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (room?.code) navigator.clipboard.writeText(room.code);
                          toast.success('تم نسخ رمز الغرفة');
                        }}
                        className="text-[11px] text-amber-600 font-bold underline cursor-pointer"
                      >
                        نسخ
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">نوع التحدي:</span>
                    <span className="font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      {formatGameModeName(room?.gameMode)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">التصنيف / الفئة:</span>
                    <span className="font-black text-slate-800">
                      {room?.categoryFilter || room?.category || 'جميع التصنيفات العامة'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">عدد الأسئلة:</span>
                    <span className="font-black text-slate-800">{room?.questionCount || 5} أسئلة</span>
                  </div>

                  {levelLines.length > 0 && (
                    <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-slate-500 font-bold shrink-0">صعوبة الأسئلة:</span>
                      <span className="font-black text-slate-800 text-left">{levelLines.map((line) => <span key={line} className="block">{line}</span>)}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">الوقت لكل سؤال:</span>
                    <span className="font-black text-slate-800">
                      {room?.timePerQuestion && Number(room.timePerQuestion) > 0 ? `${room.timePerQuestion} ثانية` : 'بدون وقت محدد (مفتوح)'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">نمط الانتقال:</span>
                    <span className="font-black text-slate-800">
                      {room?.transitionMode === 'ASYNC' ? 'سباق فردي سريع (ASYNC)' : 'تزامن جماعي (SYNC)'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">نوع الغرفة:</span>
                    <span className="font-black text-slate-800">
                      {room?.isPrivate ? 'غرفة خاصة برمز سري' : 'غرفة عامة مفتوحة للجميع'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 font-bold">منشئ الغرفة:</span>
                    <span className="font-black text-slate-800">{room?.player1?.name || room?.hostName || 'المنشئ'}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsInfoModalOpen(false)}
                  className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs sm:text-sm transition-all cursor-pointer"
                >
                  إغلاق
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Edit Room Settings Modal (For Creator Only) - Mounted in Topmost Portal above all layers */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isEditModalOpen && isCreator && (
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto"
              dir="rtl"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                className="relative w-full max-w-2xl bg-white dark:bg-obsidian-900 rounded-[22px] p-4 sm:p-6 shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right max-h-[92vh] overflow-y-auto"
              >
                <GroupCreatePage
                  mode="edit"
                  initialData={room}
                  onClose={() => setIsEditModalOpen(false)}
                  onSubmitEdit={handleSaveRoomSettings}
                  isSaving={isSavingSettings || app?.isSavingRoomSettings}
                  v1RoomName={app.v1RoomName}
                  setV1RoomName={app.setV1RoomName}
                  v1IsPrivate={app.v1IsPrivate}
                  setV1IsPrivate={app.setV1IsPrivate}
                  v1RoomPassword={app.v1RoomPassword}
                  setV1RoomPassword={app.setV1RoomPassword}
                  v1GameModes={app.v1GameModes}
                  setV1GameModes={app.setV1GameModes}
                  systemSettings={app.systemSettings}
                  availableSkillCounts={app.availableSkillCounts}
                  skillQuestionCounts={app.skillQuestionCounts}
                  setSkillQuestionCounts={app.setSkillQuestionCounts}
                  whoAmIQuestionCount={app.whoAmIQuestionCount}
                  selectedWhoAmICategories={app.selectedWhoAmICategories}
                  setSelectedWhoAmICategories={app.setSelectedWhoAmICategories}
                  whoAmIAvailableCategories={app.whoAmIAvailableCategories}
                  whoAmICategoryCounts={app.whoAmICategoryCounts}
                  setWhoAmICategoryCounts={app.setWhoAmICategoryCounts}
                  totalConfiguredQuestions={app.totalConfiguredQuestions}
                  islamicRoomCategories={app.islamicRoomCategories}
                  islamicRoomLevels={app.islamicRoomLevels}
                  islamicRoomTopics={app.islamicRoomTopics}
                  islamicTopicQuestionCounts={app.islamicTopicQuestionCounts}
                  setShowIslamicConfigModal={app.setShowIslamicConfigModal}
                  hasCountValidationErrors={app.hasCountValidationErrors}
                  v1Timer={app.v1Timer}
                  setV1Timer={app.setV1Timer}
                  v1TimePerQuestion={app.v1TimePerQuestion}
                  setV1TimePerQuestion={app.setV1TimePerQuestion}
                  v1TransitionMode={app.v1TransitionMode}
                  setV1TransitionMode={app.setV1TransitionMode}
                  handleCreateV1={handleSaveRoomSettings}
                  isCreatingRoom={isSavingSettings || app?.isSavingRoomSettings}
                  setView={setView}
                  roomScopeMode={app?.roomScopeMode}
                  setRoomScopeMode={app?.setRoomScopeMode}
                  roomSelectedJuzs={app?.roomSelectedJuzs}
                  setRoomSelectedJuzs={app?.setRoomSelectedJuzs}
                  roomSelectedSurahs={app?.roomSelectedSurahs}
                  setRoomSelectedSurahs={app?.setRoomSelectedSurahs}
                  roomSurahSearch={app?.roomSurahSearch}
                  setRoomSurahSearch={app?.setRoomSurahSearch}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </motion.div>
  );
};

export default GroupWaitingPage;

