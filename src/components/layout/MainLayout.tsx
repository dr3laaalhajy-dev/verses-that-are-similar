import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Trophy, Sun, Moon, CircleHelp, ArrowRight, BookOpen, LogOut, Trash2,
  Home, Zap, Settings, ChevronRight, ChevronLeft, X, Users
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import DailyAyah from '../DailyAyah';
import { shouldShowDailyAyah } from '../../lib/userPreferences';
import { PullToRefresh } from '../PullToRefresh';
import QuranZoomViewer from '../QuranZoomViewer';
import { NotificationBell } from '../NotificationBell';
import { Link } from '../common/Link';
import { router } from '../../services/router';
import { supabase } from '../../services/supabase';
import { isImmersiveRoomView } from '../../lib/immersiveView';
import { helpStore } from '../../lib/helpStore';
import { REFRESH_PAGES } from '../../lib/pullToRefresh';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { showRoomExitButtons } from '../../lib/roomExitButtons';
import { WelcomeGate } from '../auth/WelcomeGate';
import { ChatButton } from '../chat/ChatButton';
import { chatOffered, useChat } from '../../lib/chatStore';

export interface MainLayoutProps {
  children: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children }) => {
  const app = useApp();

  // State to hold the count of pending incoming friend requests
  const [pendingFriendRequestsCount, setPendingFriendRequestsCount] = useState<number>(() => app.pendingFriendRequestsCount || 0);

  // With the chat shown, the friends and their requests are inside it, and its button carries both numbers
  const chat = useChat();
  // One button of the two, never both: the chat button also while it waits for the answer about the age (ChatButton.tsx)
  const isChatVisible = chatOffered(chat);

  // Sync state when updated via AppContext (e.g. from FriendsModal accept/reject actions)
  useEffect(() => {
    if (typeof app.pendingFriendRequestsCount === 'number') {
      setPendingFriendRequestsCount(app.pendingFriendRequestsCount);
    }
  }, [app.pendingFriendRequestsCount]);

  // Fetch pending friend requests from Supabase & backend API
  const fetchPendingFriendRequests = useCallback(async () => {
    // 2. حماية الاستعلام بشرط الجلسة والمستخدم (Session Check)
    const user = app.playerName || app.playerUsername || app.playerId;
    const session = user;
    if (!user || !session) {
      setPendingFriendRequestsCount(0);
      if (app.setPendingFriendRequestsCount) app.setPendingFriendRequestsCount(0);
      return;
    }

    const viewerId = app.playerId || app.uniquePlayerId || app.playerUsername || app.playerName;
    if (!viewerId) return;

    // 1. Primary API: Fetch from backend API (/api/friends?action=list) so deleted/blocked accounts are excluded
    try {
      const res = await fetch(`/api/friends?action=list&viewerId=${encodeURIComponent(String(viewerId))}`);
      if (res.ok) {
        const data = await res.json();
        const incoming = (data.incomingRequests || []).length;
        setPendingFriendRequestsCount(incoming);
        if (app.setPendingFriendRequestsCount) app.setPendingFriendRequestsCount(incoming);
        return;
      }
    } catch (e) {
      console.error('[Friendships] Safe catch - API fetch error:', e);
    }

    // 2. Fallback: direct Supabase count when API is unreachable
    try {
      const { count, data, error } = await supabase
        .from('friendships')
        .select('*', { count: 'exact' })
        .eq('friend_id', String(viewerId))
        .in('status', ['pending', 'PENDING']);

      if (error) {
        if (error.code === 'PGRST204' || error.code === '42P01' || error.message?.includes('schema cache')) {
          // هادئ: لا يطبع خطأ أحمر في الكونسول
        } else {
          console.warn('[Friendships] Supabase query warning:', error.message || error);
        }
      } else if (typeof count === 'number' || Array.isArray(data)) {
        const total = typeof count === 'number' ? count : (Array.isArray(data) ? (data as any[]).length : 0);
        setPendingFriendRequestsCount(total);
        if (app.setPendingFriendRequestsCount) app.setPendingFriendRequestsCount(total);
      }
    } catch (err) {
      console.error('[Friendships] Safe catch error:', err);
    }
  }, [app.playerId, app.uniquePlayerId, app.playerUsername, app.playerName, app.setPendingFriendRequestsCount]);

  useEffect(() => {
    if (!app.playerName) {
      setPendingFriendRequestsCount(0);
      return;
    }

    fetchPendingFriendRequests();

    // Subscribe to Supabase Realtime updates on 'friendships'
    let channel: any = null;
    try {
      channel = supabase
        .channel('realtime_friendships_badge')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'friendships' },
          () => {
            fetchPendingFriendRequests();
          }
        )
        .on(
          'broadcast',
          { event: 'FRIEND_REQUEST_UPDATED' },
          () => {
            fetchPendingFriendRequests();
          }
        )
        .subscribe();
    } catch (err) {
      console.error('[Friendships] Realtime subscription error:', err);
    }

    return () => {
      if (channel) {
        try {
          supabase.removeChannel(channel);
        } catch (e) {
          console.error('[Friendships] Remove channel error:', e);
        }
      }
    };
  }, [app.playerName, fetchPendingFriendRequests]);




  // Full-screen game (no app bars): a room's challenge, and "من أنا؟" while it is played.
  const isImmersive = isImmersiveRoomView(app.view, app.room);
  // Encyclopedia keeps the scroll strictly inside the embedded QuranPedia frame.
  const isEncyclopediaViewport = app.view === 'encyclopedia' && !isImmersive;

  return (
    <div className={isEncyclopediaViewport ? 'h-[100dvh] max-h-[100dvh] w-full flex flex-col overflow-hidden' : undefined}>
      {/* Top Header */}
      {(!app.isMushafFullscreen && app.view !== 'mushaf' && !isImmersive) && (
        <header className="w-full shrink-0 sticky top-0 z-50 bg-[#064e3b] dark:bg-obsidian-950 text-white dark:text-regalGold-100 border-b-[0.5px] border-white/15 dark:border-regalGold-500/20 transition-colors duration-300 pt-[env(safe-area-inset-top,0px)]">
          <div className="w-full max-w-full box-border px-3 sm:px-6 md:px-8 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] py-2 flex items-center justify-between gap-1.5 sm:gap-4 relative z-10">

            {/* Logo & Title */}
            <motion.div
              initial={{ x: 20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              onClick={() => {
                app.setView('home');
                app.setShowSettings(false);
              }}
              className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 cursor-pointer group"
              title="تطبيق متين"
            >
              <div className="bg-white dark:bg-obsidian-900 p-1 sm:p-1.5 rounded-[11px] sm:rounded-[13px] border-[0.5px] border-white/50 dark:border-regalGold-500/25 flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                <img src="/logo.webp" className="w-7 h-7 sm:w-9 sm:h-9 object-contain" alt="شعار متين" />
              </div>
              <div className="flex flex-col justify-center select-none">
                <div className="flex items-center">
                  <img
                    src="/matin-title-light.webp"
                    className="h-5 sm:h-7 w-auto object-contain"
                    alt="متين"
                  />
                </div>
                <p className="text-[8px] sm:text-[9px] font-bold tracking-[0.18em] text-brand-gold/90 dark:text-regalGold-400 leading-none mt-1 whitespace-nowrap">
                  لعلوم القرآن الكريم
                </p>
              </div>
            </motion.div>

            {/* Navigation Actions & Profile */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 pl-0.5">
              {/* Help: the questions, the videos, the guide, and what was the about button */}
              <button
                type="button"
                data-help-button
                onClick={() => helpStore.open()}
                className="h-9 w-9 sm:w-auto px-0 sm:px-2.5 flex items-center justify-center gap-1.5 rounded-[11px] bg-white/10 hover:bg-white/18 dark:bg-obsidian-900 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border-[0.5px] border-white/15 dark:border-regalGold-500/25 transition-colors text-xs font-bold active:scale-95 cursor-pointer shrink-0"
                title="المساعدة"
                aria-label="المساعدة"
              >
                <CircleHelp className="w-4 h-4 text-white dark:text-regalGold-300" aria-hidden="true" />
                <span className="hidden sm:inline">المساعدة</span>
              </button>

              {/* Dark Mode / Light Mode Toggle Button */}
              <button
                type="button"
                onClick={() => app.setLibrarySettings((prev: any) => ({ ...prev, darkMode: !prev.darkMode }))}
                className="h-9 w-9 sm:w-auto px-0 sm:px-2.5 flex items-center justify-center gap-1.5 rounded-[11px] bg-white/10 hover:bg-white/18 dark:bg-obsidian-900 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border-[0.5px] border-white/15 dark:border-regalGold-500/25 transition-colors text-xs font-bold active:scale-95 cursor-pointer shrink-0"
                title={app.librarySettings.darkMode ? 'التبديل إلى الوضع الفاتح (Light Mode)' : 'التبديل إلى الوضع الداكن (Dark Mode)'}
                aria-label="تبديل الوضع الداكن والفاتح"
              >
                {app.librarySettings.darkMode ? (
                  <Sun className="w-4 h-4 text-regalGold-400" aria-hidden="true" />
                ) : (
                  <Moon className="w-4 h-4 text-white" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {app.librarySettings.darkMode ? 'فاتح' : 'داكن'}
                </span>
              </button>

              {/* In-App & Push Notification Bell */}
              <NotificationBell
                darkMode={app.librarySettings.darkMode}
                userId={String(app.playerId || app.playerUsername || app.playerName || '')}
                buttonClassName="relative h-9 w-9 sm:w-auto px-0 sm:px-2.5 flex items-center justify-center gap-1.5 rounded-[11px] bg-white/10 hover:bg-white/18 dark:bg-obsidian-900 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border-[0.5px] border-white/15 dark:border-regalGold-500/25 transition-colors text-xs font-bold active:scale-95 cursor-pointer shrink-0"
              />

              <ChatButton />

              {/* Friends & Challenge Invites System Button (while the chat is hidden, or not open to this player) */}
              {app.playerName && !isChatVisible && (
                <button
                  type="button"
                  onClick={() => app.setIsFriendsModalOpen(true)}
                  className="relative h-9 w-9 sm:w-auto px-0 sm:px-2.5 flex items-center justify-center gap-1.5 rounded-[11px] bg-white/10 hover:bg-white/18 dark:bg-obsidian-900 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border-[0.5px] border-white/15 dark:border-regalGold-500/25 transition-colors text-xs font-bold active:scale-95 cursor-pointer shrink-0"
                  title="نظام الأصدقاء والتحديات"
                  aria-label="الأصدقاء"
                >
                  <Users className="w-4 h-4 text-brand-gold dark:text-regalGold-400" aria-hidden="true" />
                  <span className="hidden sm:inline">الأصدقاء</span>

                  {pendingFriendRequestsCount > 0 && (
                    <span className="absolute -top-1 -left-1 flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[10px] font-bold text-white bg-red-600 rounded-full border-[1.5px] border-[#064e3b] dark:border-obsidian-950 tabular-nums">
                      {pendingFriendRequestsCount > 9 ? '+9' : pendingFriendRequestsCount}
                    </span>
                  )}
                </button>
              )}

              {app.playerName && (
                <button
                  type="button"
                  onClick={() => {
                    app.setView('settings');
                  }}
                  className="flex items-center gap-2 pr-1.5 sm:pr-2 pl-1 border-r-[0.5px] border-white/20 dark:border-regalGold-500/20 mr-0.5 shrink-0 cursor-pointer group text-right"
                  title="ملفي الشخصي"
                >
                  <div className="relative shrink-0 flex items-center justify-center p-0.5">
                    <div className="relative z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden flex items-center justify-center text-white font-bold text-xs sm:text-sm bg-[#065f46] border-[1.5px] border-white/35">
                      <PlayerAvatar avatarId={app.avatarId} name={app.playerName} fallback="" />
                    </div>
                    {app.isElite && (
                      app.safeAchievement === 'seerah' ? (
                        <div className="absolute -inset-1.5 rounded-full pointer-events-none z-20 bg-[url('/golden_seerah_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
                      ) : app.safeAchievement === 'general' ? (
                        <div className="absolute -inset-1.5 rounded-full pointer-events-none z-20 bg-[url('/golden_general_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
                      ) : (
                        <div className={`absolute -inset-1 rounded-full pointer-events-none z-0 ${app.currentStyle.className}`} />
                      )
                    )}
                    {app.isElite && (
                      <motion.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        className="absolute -bottom-1 -left-1 z-30 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center bg-transparent drop-shadow"
                        title={app.userAchievement}
                      >
                        {app.currentStyle.icon.startsWith('/') ? (
                          <img src={app.currentStyle.icon} className="w-full h-full object-contain" alt="Badge" />
                        ) : (
                          <div className="flex items-center justify-center bg-transparent text-white text-[8px] sm:text-[9px] w-full h-full">
                            {app.currentStyle.icon}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>
                  <div className="hidden lg:flex flex-col text-right whitespace-nowrap">
                    <span className={`text-xs sm:text-sm font-bold leading-none ${app.isElite ? `text-transparent bg-clip-text bg-gradient-to-r ${app.currentStyle.textColor}` : 'text-white'}`}>
                      {app.playerName}
                    </span>
                    <span className="text-[10px] font-bold text-brand-gold/85 mt-1 tabular-nums">{app.totalPoints} نقطة</span>
                  </div>
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Multiplayer Cancel / Resign Button if in a room */}
      {showRoomExitButtons(app.room, app.view) && (
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-1 flex justify-end items-center gap-2">
          {app.isRoomLeader ? (
            <>
              <button
                type="button"
                onClick={() => app.setIsResignModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[11px] bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 transition-colors text-xs font-bold active:scale-95 group cursor-pointer"
                title="الانسحاب من التحدي ونقل القيادة للاعب التالي"
              >
                <LogOut className="w-3.5 h-3.5 text-[#78716c]" />
                <span>انسحاب</span>
              </button>

              <button
                type="button"
                onClick={() => app.setIsCancelRoomModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[11px] bg-[#fee2e2]/70 hover:bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300 border-[0.5px] border-[#fecaca] dark:border-rose-500/25 transition-colors text-xs font-bold active:scale-95 group cursor-pointer"
                title="إلغاء الغرفة وحذفها وإنهاء التحدي للجميع"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>إلغاء الغرفة</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => app.setIsResignModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-[11px] bg-[#fee2e2]/70 hover:bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300 border-[0.5px] border-[#fecaca] dark:border-rose-500/25 transition-colors text-xs font-bold active:scale-95 group cursor-pointer"
              title="الانسحاب من التحدي الجماعي"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>الانسحاب من التحدي</span>
            </button>
          )}
        </div>
      )}

      {/* Daily Ayah Section (Below Header) - Only visible on Home Page */}
      {app.view === 'home' && shouldShowDailyAyah(app.librarySettings) && <DailyAyah />}

      {/* Login / register gate for a visitor (not shown in the admin screen) */}
      <WelcomeGate />

      {/* Main Content */}
      {isEncyclopediaViewport ? (
        <main className="w-full flex-1 min-h-0 flex flex-col overflow-hidden p-0 m-0 relative z-10">
          {children}
        </main>
      ) : (
        <PullToRefresh
          enabled={REFRESH_PAGES.has(app.view)}
          keepState={app.view === 'settings'}
          onRefresh={() => Promise.all([app.handlePullToRefresh(), app.view === 'scores' && app.syncLeaderboard()])}
        >
          <main className={`w-full ${isImmersive
            ? 'h-[100dvh] max-h-[100dvh] overflow-hidden p-0 m-0'
            : app.view === 'mushaf'
            ? (app.isPageModeActive ? 'max-w-[96rem] px-0 sm:px-2 md:px-4 pt-1 sm:pt-2 md:pt-3 min-h-screen overflow-y-auto' : 'max-w-6xl px-3 sm:px-6 pt-1 sm:pt-2 md:pt-3 min-h-screen overflow-y-auto')
            : (app.view === 'challenge' || app.view === 'speed_challenge' || app.view === 'islamic_quiz' || app.view === 'daily_chest_challenge' || app.view === 'group_game' || app.view === 'skills_count_selection' || app.view === 'skills_menu' || app.view === 'speed_menu')
              ? 'max-w-4xl px-3 sm:px-4 pt-1 sm:pt-2 md:pt-3 pb-8 md:pb-12 min-h-screen overflow-y-auto'
              : app.view === 'settings'
              // Settings: no top gap, so an inner page's bar sits right under the app bar.
              ? 'max-w-6xl px-3 sm:px-6 pt-0 pb-20 min-h-screen overflow-y-auto'
              : 'max-w-6xl px-3 sm:px-6 pt-4 sm:pt-6 md:pt-10 pb-20 min-h-screen overflow-y-auto'
          } mx-auto relative z-10`}>
            {children}
          </main>
        </PullToRefresh>
      )}

      {/* Fixed Bottom Navigation Bar (in-flow shrink-0 for Encyclopedia so nothing is covered) */}
      {app.view !== 'mushaf' && !isImmersive && (
        <nav className={`${isEncyclopediaViewport ? 'relative shrink-0' : 'fixed bottom-0 left-0 right-0'} w-full z-50 bg-[#064e3b]/95 dark:bg-obsidian-950/95 border-t-[0.5px] border-white/15 dark:border-regalGold-500/20 backdrop-blur-xl py-1.5 px-2 sm:px-6 transition-colors duration-300 select-none pb-[max(0.375rem,env(safe-area-inset-bottom,0px))]`}>
          <div className="max-w-lg mx-auto flex items-center justify-around">
            {/* 1. الرئيسية */}
            <Link
              href="/"
              replace={true}
              prefetch={false}
              onPointerDown={() => {
                if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                router.refresh();
                app.setView('home');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/');
                app.setView('home');
              }}
              className={`flex flex-col items-center gap-0.5 py-1.5 px-2.5 sm:px-3.5 rounded-[12px] transition-colors cursor-pointer ${
                app.view === 'home'
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 border-[0.5px] border-white/20 dark:border-regalGold-500/30'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/8 dark:hover:bg-regalGold-500/10 border-[0.5px] border-transparent'
              }`}
              title="الرئيسية"
            >
              <Home className="w-5 h-5" />
              <span className="text-[10px] sm:text-xs font-bold whitespace-nowrap">الرئيسية</span>
            </Link>

            {/* 2. التحديات */}
            <Link
              href="/challenges"
              replace={true}
              prefetch={false}
              onPointerDown={() => {
                if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                router.refresh();
                app.setView('challenges');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/challenges');
                app.setView('challenges');
              }}
              className={`flex flex-col items-center gap-0.5 py-1.5 px-2.5 sm:px-3.5 rounded-[12px] transition-colors cursor-pointer ${
                app.view === 'challenges'
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 border-[0.5px] border-white/20 dark:border-regalGold-500/30'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/8 dark:hover:bg-regalGold-500/10 border-[0.5px] border-transparent'
              }`}
              title="التحديات"
            >
              <Zap className="w-5 h-5" />
              <span className="text-[10px] sm:text-xs font-bold whitespace-nowrap">التحديات</span>
            </Link>

            {/* 3. المتصدرين */}
            <Link
              href="/scores"
              replace={true}
              prefetch={false}
              onPointerDown={() => {
                if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                router.refresh();
                app.setView('scores');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/scores');
                app.setView('scores');
              }}
              className={`flex flex-col items-center gap-0.5 py-1.5 px-2.5 sm:px-3.5 rounded-[12px] transition-colors cursor-pointer ${
                app.view === 'scores'
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 border-[0.5px] border-white/20 dark:border-regalGold-500/30 font-bold'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/8 dark:hover:bg-regalGold-500/10 border-[0.5px] border-transparent'
              }`}
              title="لوحة المتصدرين"
            >
              <Trophy className="w-5 h-5 text-brand-gold dark:text-regalGold-400" />
              <span className="text-[10px] sm:text-xs font-bold whitespace-nowrap">المتصدرين</span>
            </Link>

            {/* 4. المكتبة */}
            <Link
              href="/library"
              replace={true}
              prefetch={false}
              onPointerDown={() => {
                if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                router.refresh();
                app.setView('library');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/library');
                app.setView('library');
              }}
              className={`flex flex-col items-center gap-0.5 py-1.5 px-2.5 sm:px-3.5 rounded-[12px] transition-colors cursor-pointer ${
                (app.view === 'library' || app.view === 'mushaf' || app.view === 'adhkar' || app.view === 'hadith' || app.view === 'book' || app.view === 'encyclopedia' || app.view === 'islamic_videos')
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 border-[0.5px] border-white/20 dark:border-regalGold-500/30'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/8 dark:hover:bg-regalGold-500/10 border-[0.5px] border-transparent'
              }`}
              title="المكتبة والعلوم الشرعية"
            >
              <BookOpen className="w-5 h-5" />
              <span className="text-[10px] sm:text-xs font-bold whitespace-nowrap">المكتبة</span>
            </Link>

            {/* 5. الإعدادات */}
            <Link
              href="/settings"
              replace={true}
              prefetch={false}
              onPointerDown={() => {
                if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                router.refresh();
                app.setView('settings');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/settings');
                app.setView('settings');
              }}
              className={`flex flex-col items-center gap-0.5 py-1.5 px-2.5 sm:px-3.5 rounded-[12px] transition-colors cursor-pointer ${
                app.view === 'settings'
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 border-[0.5px] border-white/20 dark:border-regalGold-500/30'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/8 dark:hover:bg-regalGold-500/10 border-[0.5px] border-transparent'
              }`}
              title="الإعدادات"
            >
              <Settings className="w-5 h-5" />
              <span className="text-[10px] sm:text-xs font-bold whitespace-nowrap">الإعدادات</span>
            </Link>
          </div>
        </nav>
      )}

      {/* Mushaf Mode is handled natively within MushafPage component */}
    </div>
  );
};

