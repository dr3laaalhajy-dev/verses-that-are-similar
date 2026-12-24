import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users, Search, UserPlus, UserCheck, X, Check, Copy,   Trophy, Star, Clock, AlertCircle, Loader2, CheckCircle2, UserX, EyeOff, MessageCircle
} from 'lucide-react';
import { StreakFlame } from '../StreakFlame';
import { useApp, toast } from '../../contexts/AppContext';
import { withoutBlocked } from '../../lib/playerBlocks';
import { shouldBroadcastPresence } from '../../lib/userPreferences';
import { friendsRealtimeService } from '../../services/friendsRealtimeService';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { chatStore, unreadTotal, useChat } from '../../lib/chatStore';
import { countLabel } from '../chat/chatFormat';

export interface FriendsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPlayer: {
    id?: number;
    name?: string | null;
    username?: string | null;
    uniquePlayerId?: string | null;
  } | null;
  onOpenPlayerProfile: (player: any) => void;
  onInviteFriendToRoom?: (friend: any) => void;
  isInRoomLobby?: boolean;
}

export const FriendsModal: React.FC<FriendsModalProps> = ({
  isOpen,
  onClose,
  currentPlayer,
  onOpenPlayerProfile,
  onInviteFriendToRoom,
  isInRoomLobby = false
}) => {
  const app = useApp();
  const chat = useChat();
  const unreadMessages = unreadTotal(chat);
  const canSeePresence = shouldBroadcastPresence(app?.librarySettings);
  const [activeTab, setActiveTab] = useState<'friends' | 'requests' | 'search'>('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [friendsList, setFriendsList] = useState<any[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<any[]>([]);
  // Blocked players are not shown (the server already refuses requests between them).
  const blockedPlayers = app?.blockedPlayers || [];
  const shownSearchResults = withoutBlocked(searchResults, blockedPlayers);
  const shownFriends = withoutBlocked(friendsList, blockedPlayers);
  const shownIncoming = withoutBlocked(incomingRequests, blockedPlayers);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | number | null>(null);
  const [copiedMyId, setCopiedMyId] = useState(false);
  const [onlineKeys, setOnlineKeys] = useState<Set<string>>(new Set());

  // Body scroll lock when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isOpen]);

  // Listen to realtime presence & update local friend state without triggering full API refetch
  useEffect(() => {
    const unsubscribe = friendsRealtimeService.onPresenceChange((keys) => {
      setOnlineKeys(new Set(keys));
      // Requirement 3: Update local friend state without calling API
      setFriendsList(prev =>
        prev.map(f => {
          const isOnline = !f.hideOnlineStatus && friendsRealtimeService.isPlayerOnline(f);
          return f.isOnline !== isOnline ? { ...f, isOnline } : f;
        })
      );
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const isPlayerOnline = (player: any) => {
    if (!canSeePresence || player?.hideOnlineStatus) return false;
    if (player && typeof player.isOnline === 'boolean') {
      return player.isOnline;
    }
    return friendsRealtimeService.isPlayerOnline(player);
  };

  const renderPresenceDot = (online: boolean) => {
    if (!canSeePresence) return null;
    return (
      <span
        data-presence-dot={online ? 'online' : 'offline'}
        className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-obsidian-900 ${
          online ? 'bg-emerald-500' : 'bg-[#dc2626] dark:bg-rose-500'
        }`}
        title={online ? 'متصل الآن' : 'غير متصل'}
      />
    );
  };

  const renderPresenceBadge = (online: boolean) => {
    if (!canSeePresence) return null;
    return online ? (
      <span
        data-presence-badge="online"
        className="text-[10px] font-bold text-[#065f46] bg-[#d1fae5] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 px-1.5 py-0.5 rounded-md"
      >
        متصل
      </span>
    ) : (
      <span
        data-presence-badge="offline"
        className="text-[10px] font-bold text-[#b91c1c] bg-[#fee2e2] dark:bg-rose-500/15 dark:text-rose-300 px-1.5 py-0.5 rounded-md"
      >
        غير متصل
      </span>
    );
  };

  const currentViewerParam = currentPlayer
    ? String(currentPlayer.uniquePlayerId || currentPlayer.username || currentPlayer.name || currentPlayer.id || '')
    : '';

  // Requirement 1 & 2: Fetch friends & requests with useCallback and primitive dependency
  // setIsLoadingData(true) is strictly called when opening or when friendsList is empty.
  // Subsequent background updates (polling/realtime) update silently without flickering the loading spinner.
  const fetchFriendsData = useCallback(async (isInitial = false) => {
    if (!currentViewerParam) return;
    if (isInitial || friendsList.length === 0) {
      setIsLoadingData(true);
    }
    try {
      const res = await fetch(`/api/friends?action=list&viewerId=${encodeURIComponent(currentViewerParam)}`);
      if (res.ok) {
        const data = await res.json();
        const incomingFriends = (data.friends || []).map((f: any) => ({
          ...f,
          isOnline: !f.hideOnlineStatus && friendsRealtimeService.isPlayerOnline(f)
        }));
        setFriendsList(incomingFriends);
        const inc = data.incomingRequests || [];
        setIncomingRequests(inc);
        if (app.setPendingFriendRequestsCount) {
          app.setPendingFriendRequestsCount(inc.length);
        }
      }
    } catch (e) {
      console.error('Error fetching friends list:', e);
    } finally {
      setIsLoadingData(false);
    }
  }, [currentViewerParam]);

  useEffect(() => {
    if (isOpen) {
      fetchFriendsData(true);
    }
  }, [isOpen, fetchFriendsData]);

  // Handle Search
  const handleSearch = async (queryText: string) => {
    setSearchQuery(queryText);
    const trimmed = queryText.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);
    try {
      const viewerParam = currentPlayer?.uniquePlayerId || currentPlayer?.username || currentPlayer?.name || '';
      const res = await fetch(`/api/friends?action=search&q=${encodeURIComponent(trimmed)}&viewerId=${encodeURIComponent(String(viewerParam))}`);
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data.results || []);
      }
    } catch (e) {
      console.error('Error searching players:', e);
    } finally {
      setIsSearching(false);
    }
  };

  // Send friend request from search card
  const handleSendRequest = async (target: any) => {
    if (!currentPlayer) return;
    setActionLoadingId(target.id);
    try {
      const requesterId = currentPlayer.uniquePlayerId || currentPlayer.username || currentPlayer.name;
      const targetId = target.uniquePlayerId || target.username || target.name || target.id;

      const res = await fetch('/api/friends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send-request',
          requesterId,
          targetId
        })
      });
      const data = await res.json();
      if (res.ok) {
        // Optimistically update the button state
        setSearchResults(prev =>
          prev.map(p => p.id === target.id ? { ...p, status: data.status || 'PENDING_SENT' } : p)
        );
        fetchFriendsData();
      } else {
        toast.error(data?.error || 'تعذر إرسال طلب الصداقة');
        fetchFriendsData();
      }
    } catch (e) {
      console.error('Error sending friend request:', e);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Respond to request (accept / decline)
  const handleRespondRequest = async (request: any, response: 'ACCEPT' | 'DECLINE') => {
    if (!currentPlayer) return;
    setActionLoadingId(request.friendshipId || request.id);
    try {
      const viewerId = currentPlayer.uniquePlayerId || currentPlayer.username || currentPlayer.name;
      const res = await fetch('/api/friends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'respond-request',
          viewerId,
          friendshipId: request.friendshipId,
          requesterId: request.id,
          response
        })
      });
      if (res.ok) {
        setIncomingRequests(prev => {
          const next = prev.filter(r => (r.friendshipId || r.id) !== (request.friendshipId || request.id));
          if (app.setPendingFriendRequestsCount) {
            app.setPendingFriendRequestsCount(next.length);
          }
          return next;
        });
        if (response === 'ACCEPT') {
          fetchFriendsData();
        }
      } else {
        const data = await res.json().catch(() => null);
        toast.error(data?.error || 'تعذر تنفيذ الطلب');
      }
    } catch (e) {
      console.error('Error responding to friend request:', e);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCopyMyId = () => {
    if (currentPlayer?.uniquePlayerId) {
      navigator.clipboard.writeText(currentPlayer.uniquePlayerId);
      setCopiedMyId(true);
      setTimeout(() => setCopiedMyId(false), 2000);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs overflow-y-auto" dir="rtl">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          className="relative w-full max-w-lg bg-[#fdfbf7] dark:bg-obsidian-950 rounded-[20px] shadow-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 overflow-hidden flex flex-col max-h-[88dvh] text-[#1c1917] dark:text-regalGold-100"
        >
          {/* Header */}
          <div className="px-4 py-3.5 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-[12px] bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="text-right min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight truncate">
                  نظام الأصدقاء والتحديات
                </h3>
                {currentPlayer?.uniquePlayerId && (
                  <div className="flex items-center gap-1.5 mt-1">
                    <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">معرّفك:</span>
                    <button
                      type="button"
                      onClick={handleCopyMyId}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[#92400e] dark:text-amber-300 font-mono font-bold text-[11px] hover:brightness-95 transition-all cursor-pointer"
                    >
                      <span>{currentPlayer.uniquePlayerId}</span>
                      {copiedMyId ? (
                        <Check className="w-3 h-3 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق نافذة الأصدقاء"
              className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#1c1917] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Search Bar & Tabs */}
          <div className="bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 shrink-0">
            <div className="px-3.5 pt-3 pb-2">
              <div className="relative flex items-center bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] focus-within:bg-white dark:focus-within:bg-obsidian-900 focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400 focus-within:ring-2 focus-within:ring-[#064e3b]/10 transition-all">
                <Search className="w-4 h-4 text-[#78716c] dark:text-regalGold-300/70 absolute right-3 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  placeholder="ابحث بالمعرّف الفريد (مثال: MT-1A2B) أو الاسم..."
                  aria-label="ابحث عن صديق"
                  className="w-full pr-9 pl-9 py-2.5 bg-transparent text-xs sm:text-sm font-medium text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
                />
                {isSearching && (
                  <Loader2 className="w-4 h-4 text-[#064e3b] dark:text-holyEmerald-400 animate-spin absolute left-3" aria-hidden="true" />
                )}
                {searchQuery && !isSearching && (
                  <button
                    type="button"
                    onClick={() => handleSearch('')}
                    aria-label="مسح البحث"
                    className="w-6 h-6 rounded-full bg-white dark:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] flex items-center justify-center absolute left-2.5 cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Tabs */}
            <div className="flex items-center px-3.5" role="tablist" aria-label="أقسام الأصدقاء">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'friends'}
                onClick={() => setActiveTab('friends')}
                className={`relative flex-1 py-2.5 text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'friends'
                    ? 'text-[#064e3b] dark:text-holyEmerald-400 border-b-2 border-[#064e3b] dark:border-holyEmerald-400'
                    : 'text-[#78716c] dark:text-regalGold-300/70 hover:text-[#1c1917] dark:hover:text-regalGold-100 border-b-2 border-transparent'
                }`}
              >
                <span>أصدقائي</span>
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 tabular-nums">
                  {shownFriends.length}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'requests'}
                onClick={() => setActiveTab('requests')}
                className={`relative flex-1 py-2.5 text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'requests'
                    ? 'text-[#064e3b] dark:text-holyEmerald-400 border-b-2 border-[#064e3b] dark:border-holyEmerald-400'
                    : 'text-[#78716c] dark:text-regalGold-300/70 hover:text-[#1c1917] dark:hover:text-regalGold-100 border-b-2 border-transparent'
                }`}
              >
                <span>الطلبات الواردة</span>
                {shownIncoming.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/20 dark:text-rose-300 tabular-nums">
                    {shownIncoming.length}
                  </span>
                )}
              </button>

              {chat.visible && (
                <button
                  type="button"
                  onClick={chatStore.openList}
                  className="relative flex-1 py-2.5 text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-[#78716c] dark:text-regalGold-300/70 hover:text-[#1c1917] dark:hover:text-regalGold-100 border-b-2 border-transparent"
                >
                  <span>المحادثات</span>
                  {unreadMessages > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/20 dark:text-rose-300 tabular-nums">
                      {countLabel(unreadMessages)}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* List Content */}
          <div className="p-3 sm:p-4 overflow-y-auto space-y-2.5 flex-1 min-h-[220px]">
            {!canSeePresence && activeTab !== 'requests' && (
              <div
                data-presence-hidden-banner
                className="px-3 py-2 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center gap-2 text-[11px] text-[#57534e] dark:text-regalGold-300/85"
              >
                <EyeOff className="w-3.5 h-3.5 shrink-0 text-[#92400e] dark:text-amber-300" aria-hidden="true" />
                <span>أنت في وضع «غير متصل» — حالة اتصال الأصدقاء مخفية عنك، ولن تصلك دعوات الغرف.</span>
              </div>
            )}
            {/* 1. Search Results */}
            {searchQuery.trim().length > 0 ? (
              <div>
                <div className="text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75 mb-1.5 mx-1 tabular-nums">
                  نتائج البحث ({shownSearchResults.length})
                </div>
                {shownSearchResults.length === 0 ? (
                  <div className="py-8 text-center bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-300/70 text-xs font-medium">
                    لم يتم العثور على لاعبين مطابقين للبحث
                  </div>
                ) : (
                  <div className="bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                    {shownSearchResults.map((player) => {
                      const isOnline = isPlayerOnline(player);
                      const isActioning = actionLoadingId === player.id;
                      return (
                        <div
                          key={player.id}
                          className="p-3 flex items-center justify-between gap-2.5 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenPlayerProfile(player)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-right cursor-pointer"
                          >
                            <div className="relative shrink-0">
                              <div className="w-10 h-10 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc]">
                                <PlayerAvatar avatarId={player.avatarId} name={player.name} />
                              </div>
                              {renderPresenceDot(isOnline)}
                            </div>

                            <div className="text-right min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-xs sm:text-sm text-[#1c1917] dark:text-regalGold-100 truncate">
                                  {player.name}
                                </span>
                                {renderPresenceBadge(isOnline)}
                              </div>
                              <div className="flex items-center gap-2 text-[10px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5 flex-wrap">
                                {player.uniquePlayerId && (
                                  <span className="font-mono text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-500/15 px-1.5 py-0.5 rounded-md">
                                    {player.uniquePlayerId}
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <Star className="w-3 h-3 text-amber-500 fill-amber-500" aria-hidden="true" />
                                  <span>{player.points || 0}</span>
                                </span>
                              </div>
                            </div>
                          </button>

                          <div className="shrink-0">
                            {player.status === 'ACCEPTED' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 text-[11px] font-bold">
                                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>صديق</span>
                              </span>
                            ) : player.status === 'PENDING_SENT' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 text-[11px] font-bold">
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>تم الإرسال</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSendRequest(player)}
                                disabled={isActioning}
                                className="px-3 py-1.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[10px] text-[11px] font-bold transition-colors active:scale-95 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                {isActioning ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>إضافة صديق</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : activeTab === 'friends' ? (
              // 2. Friends Tab
              <div>
                {isLoadingData ? (
                  <div className="py-10 text-center bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
                    <Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin mx-auto mb-2" />
                    <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 font-medium">جاري تحميل قائمة الأصدقاء...</p>
                  </div>
                ) : shownFriends.length === 0 ? (
                  <div className="py-10 px-4 text-center bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2">
                    <Users className="w-9 h-9 text-[#a8a29e] dark:text-regalGold-300/50 mx-auto" aria-hidden="true" />
                    <p className="text-xs sm:text-sm text-[#1c1917] dark:text-regalGold-100 font-bold">لا يوجد لديك أصدقاء مضافون بعد</p>
                    <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/70">استخدم شريط البحث أعلاه بالمعرّف الفريد أو الاسم لإضافة أصدقائك</p>
                  </div>
                ) : (
                  <div className="bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                    {shownFriends.map((friend) => {
                      const isOnline = isPlayerOnline(friend);
                      return (
                        <div
                          key={friend.id}
                          className="p-3 flex items-center justify-between gap-2 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenPlayerProfile(friend)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-right cursor-pointer"
                          >
                            <div className="relative shrink-0">
                              <div className="w-10 h-10 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc]">
                                <PlayerAvatar avatarId={friend.avatarId} name={friend.name} />
                              </div>
                              {renderPresenceDot(isOnline)}
                            </div>

                            <div className="text-right min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-xs sm:text-sm text-[#1c1917] dark:text-regalGold-100 truncate">
                                  {friend.name}
                                </span>
                                {renderPresenceBadge(isOnline)}
                              </div>
                              <div className="flex items-center gap-2 text-[10px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5 flex-wrap">
                                {friend.uniquePlayerId && (
                                  <span className="font-mono text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-500/15 px-1.5 py-0.5 rounded-md">
                                    {friend.uniquePlayerId}
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <Star className="w-3 h-3 text-amber-500 fill-amber-500" aria-hidden="true" />
                                  <span>{friend.points || 0}</span>
                                </span>
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <StreakFlame className="w-3 h-3" aria-hidden="true" />
                                  <span>{friend.streak || 0}</span>
                                </span>
                              </div>
                            </div>
                          </button>

                          <div className="shrink-0 flex items-center gap-1.5">
                            {isInRoomLobby && onInviteFriendToRoom && (
                              <button
                                type="button"
                                onClick={() => onInviteFriendToRoom(friend)}
                                disabled={!canSeePresence || !isOnline}
                                title={
                                  !canSeePresence
                                    ? 'فعّل إظهار حالة متصل الآن من الإعدادات لدعوة الأصدقاء'
                                    : isOnline
                                      ? 'دعوة للغرفة'
                                      : 'اللاعب غير متصل حالياً'
                                }
                                className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-bold transition-colors active:scale-95 ${
                                  !canSeePresence
                                    ? 'bg-[#f5f5f4] dark:bg-obsidian-800 text-[#a8a29e] cursor-not-allowed'
                                    : isOnline
                                      ? 'bg-[#064e3b] hover:bg-[#053e2f] text-white cursor-pointer'
                                      : 'bg-[#fee2e2]/80 dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300 cursor-not-allowed'
                                }`}
                              >
                                {!canSeePresence ? 'التواجد مخفي' : isOnline ? 'دعوة للتحدي' : 'غير متصل'}
                              </button>
                            )}
                            {chat.visible && (
                              <button
                                type="button"
                                onClick={() => chatStore.openThread(friend)}
                                aria-label={`مراسلة ${friend.name}`}
                                title="مراسلة"
                                className="w-9 h-9 shrink-0 rounded-[10px] bg-[#d1fae5] hover:brightness-95 text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 flex items-center justify-center transition cursor-pointer active:scale-95"
                              >
                                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenPlayerProfile(friend)}
                              className="px-2.5 py-1.5 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 rounded-[10px] text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              الملف الشخصي
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              // 3. Incoming Requests Tab
              <div>
                {shownIncoming.length === 0 ? (
                  <div className="py-10 px-4 text-center bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2">
                    <UserCheck className="w-9 h-9 text-[#a8a29e] dark:text-regalGold-300/50 mx-auto" aria-hidden="true" />
                    <p className="text-xs sm:text-sm text-[#78716c] dark:text-regalGold-300/75 font-medium">لا توجد طلبات صداقة واردة جديدة</p>
                  </div>
                ) : (
                  <div className="bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                    {shownIncoming.map((req) => {
                      const isActioning = actionLoadingId === (req.friendshipId || req.id);
                      return (
                        <div
                          key={req.friendshipId || req.id}
                          className="p-3 flex items-center justify-between gap-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenPlayerProfile(req)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-right cursor-pointer"
                          >
                            <div className="w-10 h-10 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc] shrink-0">
                              <PlayerAvatar avatarId={req.avatarId} name={req.name} />
                            </div>
                            <div className="text-right min-w-0">
                              <span className="font-bold text-xs sm:text-sm text-[#1c1917] dark:text-regalGold-100 truncate block">
                                {req.name}
                              </span>
                              <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 font-mono">
                                {req.uniquePlayerId || `@${req.username}`}
                              </span>
                            </div>
                          </button>

                          <div className="shrink-0 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleRespondRequest(req, 'ACCEPT')}
                              disabled={isActioning}
                              className="px-3 py-1.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[10px] text-[11px] font-bold transition-colors active:scale-95 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {isActioning ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                              <span>قبول</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRespondRequest(req, 'DECLINE')}
                              disabled={isActioning}
                              className="px-2.5 py-1.5 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 rounded-[10px] text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              رفض
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default FriendsModal;

