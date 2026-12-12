import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Trophy, Sun, Moon, Info, ArrowRight, BookOpen, LogOut, Trash2,
  Home, Zap, Settings, ChevronRight, ChevronLeft, X, Users
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import DailyAyah from '../DailyAyah';
import { PullToRefresh } from '../PullToRefresh';
import QuranZoomViewer from '../QuranZoomViewer';
import { NotificationBell } from '../NotificationBell';
import { Link } from '../common/Link';
import { router } from '../../services/router';
import { supabase } from '../../services/supabase';
import { isImmersiveRoomView } from '../../lib/immersiveView';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { showRoomExitButtons } from '../../lib/roomExitButtons';
import { WelcomeGate } from '../auth/WelcomeGate';

export interface MainLayoutProps {
  children: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children }) => {
  const app = useApp();

  // State to hold the count of pending incoming friend requests
  const [pendingFriendRequestsCount, setPendingFriendRequestsCount] = useState<number>(() => app.pendingFriendRequestsCount || 0);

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

    // 3. عزل الأخطاء (Safe Try-Catch)
    // 1. استعلام Supabase: التحقق من طلبات الصداقة المعلقة
    try {
      const { count, data, error } = await supabase
        .from('friendships')
        .select('*', { count: 'exact' })
        .eq('friend_id', String(viewerId))
        .in('status', ['pending', 'PENDING']);

      if (error) {
        // إذا كان الجدول غير منشأ بعد في Supabase، نتجاهل الخطأ ونعتمد على الـ API البديل بسلاسة
        if (error.code === 'PGRST204' || error.code === '42P01' || error.message?.includes('schema cache')) {
          // هادئ: لا يطبع خطأ أحمر في الكونسول
        } else {
          console.warn('[Friendships] Supabase query warning:', error.message || error);
        }
      } else if (typeof count === 'number' || Array.isArray(data)) {
        const total = typeof count === 'number' ? count : (Array.isArray(data) ? (data as any[]).length : 0);
        setPendingFriendRequestsCount(total);
        if (app.setPendingFriendRequestsCount) app.setPendingFriendRequestsCount(total);
        return;
      }
    } catch (err) {
      console.error('[Friendships] Safe catch error:', err);
    }

    // 2. Primary / Fallback API: Fetch from backend API (/api/friends?action=list)
    try {
      const res = await fetch(`/api/friends?action=list&viewerId=${encodeURIComponent(String(viewerId))}`);
      if (res.ok) {
        const data = await res.json();
        const incoming = (data.incomingRequests || []).length;
        setPendingFriendRequestsCount(incoming);
        if (app.setPendingFriendRequestsCount) app.setPendingFriendRequestsCount(incoming);
      }
    } catch (e) {
      console.error('[Friendships] Safe catch - API fetch error:', e);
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

  return (
    <>
      {/* Top Header */}
      {(!app.isMushafFullscreen && app.view !== 'mushaf' && !isImmersive) && (
        <header className="w-full sticky top-0 z-50 bg-[#064e3b]/90 dark:bg-obsidian-950/90 text-white dark:text-regalGold-100 shadow-xl border-b border-white/10 dark:border-regalGold-500/20 backdrop-blur-xl transition-colors duration-500 pt-[env(safe-area-inset-top,0px)]">
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 dark:bg-regalGold-500/5 rounded-full -mr-32 -mt-32 blur-3xl pointer-events-none" />
          <div className="w-full max-w-full box-border px-3.5 sm:px-6 md:px-8 pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] py-2 flex items-center justify-between gap-1.5 sm:gap-4 relative z-10">

            {/* Logo & Title */}
            <motion.div
              initial={{ x: 20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              onClick={() => {
                app.setView('home');
                app.setShowScores(false);
                app.setShowSettings(false);
              }}
              className="flex items-center gap-1.5 sm:gap-3 shrink-0 cursor-pointer group"
              title="تطبيق متين"
            >
              <div className="bg-white dark:bg-obsidian-900 p-1 sm:p-1.5 rounded-xl md:rounded-2xl shadow-lg border border-white/60 dark:border-regalGold-500/30 flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                <img src="/logo.webp" className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 object-contain" alt="شعار متين" />
              </div>
              <div className="flex flex-col justify-center select-none">
                <div className="flex items-center">
                  <img
                    src="/matin-title-light.webp"
                    className="h-6 sm:h-7 md:h-8 w-auto object-contain drop-shadow-md"
                    alt="متين"
                  />
                </div>
                <p className="text-[8px] sm:text-[9px] md:text-[10px] font-bold tracking-[0.2em] text-brand-gold/90 dark:text-regalGold-400 leading-none mt-1 whitespace-nowrap">
                  لعلوم القرآن الكريم
                </p>
              </div>
            </motion.div>

            {/* Navigation Actions & Profile */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 pl-0.5">
              {/* About App Modal Trigger */}
              <button
                onClick={() => app.setShowAboutModal(true)}
                className="h-9 w-9 sm:h-10 sm:w-auto px-0 sm:px-3 flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 dark:bg-obsidian-900/70 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border border-white/10 dark:border-regalGold-500/20 transition-all text-xs sm:text-sm font-bold shadow-md hover:scale-105 active:scale-95 cursor-pointer shrink-0"
                title="عن التطبيق"
                aria-label="عن التطبيق"
              >
                <Info className="w-4 h-4 text-white dark:text-regalGold-300" />
                <span className="hidden sm:inline">عن التطبيق</span>
              </button>

              {/* Dark Mode / Light Mode Toggle Button */}
              <button
                onClick={() => app.setLibrarySettings((prev: any) => ({ ...prev, darkMode: !prev.darkMode }))}
                className="h-9 w-9 sm:h-10 sm:w-auto px-0 sm:px-3 flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 dark:bg-obsidian-900/70 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border border-white/10 dark:border-regalGold-500/20 transition-all text-xs sm:text-sm font-bold shadow-md hover:scale-105 active:scale-95 cursor-pointer shrink-0"
                title={app.librarySettings.darkMode ? 'التبديل إلى الوضع الفاتح (Light Mode)' : 'التبديل إلى الوضع الداكن (Dark Mode)'}
                aria-label="تبديل الوضع الداكن والفاتح"
              >
                {app.librarySettings.darkMode ? (
                  <Sun className="w-4 h-4 text-regalGold-400" />
                ) : (
                  <Moon className="w-4 h-4 text-white" />
                )}
                <span className="hidden sm:inline">
                  {app.librarySettings.darkMode ? 'فاتح' : 'داكن'}
                </span>
              </button>

              {/* In-App & Push Notification Bell */}
              <NotificationBell
                darkMode={app.librarySettings.darkMode}
                userId={String(app.playerId || app.playerUsername || app.playerName || '')}
                buttonClassName="relative h-9 w-9 sm:h-10 sm:w-auto px-0 sm:px-3 flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 dark:bg-obsidian-900/70 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border border-white/10 dark:border-regalGold-500/20 transition-all text-xs sm:text-sm font-bold shadow-md hover:scale-105 active:scale-95 cursor-pointer shrink-0"
              />

              {/* Friends & Challenge Invites System Button */}
              {app.playerName && (
                <button
                  type="button"
                  onClick={() => app.setIsFriendsModalOpen(true)}
                  className="relative h-9 w-9 sm:h-10 sm:w-auto px-0 sm:px-3 flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 dark:bg-obsidian-900/70 dark:hover:bg-obsidian-850 text-white dark:text-regalGold-200 border border-white/10 dark:border-regalGold-500/20 transition-all text-xs sm:text-sm font-bold shadow-md hover:scale-105 active:scale-95 cursor-pointer shrink-0"
                  title="نظام الأصدقاء والتحديات"
                  aria-label="الأصدقاء"
                >
                  <Users className="w-4 h-4 text-brand-gold dark:text-regalGold-400" />
                  <span className="hidden sm:inline">الأصدقاء</span>

                  {/* Red Dot / Pending Requests Badge (Cloned from NotificationBell) */}
                  {pendingFriendRequestsCount > 0 && (
                    <span className="absolute -top-1 -left-1 flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-black text-white bg-red-600 rounded-full border-2 border-emerald-900 shadow-md animate-pulse">
                      {pendingFriendRequestsCount > 9 ? '+9' : pendingFriendRequestsCount}
                    </span>
                  )}
                </button>
              )}

              {app.playerName && (
                <div
                  onClick={() => {
                    app.setView('settings');
                    app.setShowScores(false);
                  }}
                  className="flex items-center gap-1.5 sm:gap-2.5 pr-1.5 sm:pr-2.5 pl-1 sm:pl-1.5 border-r border-white/20 mr-0.5 sm:mr-1 shrink-0 cursor-pointer group"
                  title="ملفي الشخصي"
                >
                  <div className="relative shrink-0 flex items-center justify-center p-0.5">
                    <div className="relative z-10 w-8 h-8 sm:w-9 sm:h-9 md:w-9 md:h-9 rounded-full overflow-hidden flex items-center justify-center text-white font-black text-xs sm:text-sm bg-gradient-to-br from-brand-emerald to-emerald-700 border-2 border-white/30 shadow-md group-hover:scale-105 transition-transform">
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
                        className="absolute -bottom-1 -left-1 z-30 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center bg-transparent drop-shadow-lg"
                        title={app.userAchievement}
                      >
                        {app.currentStyle.icon.startsWith('/') ? (
                          <img src={app.currentStyle.icon} className="w-full h-full object-contain" alt="Badge" />
                        ) : (
                          <div className="flex items-center justify-center bg-transparent text-white text-[8px] sm:text-[9px] drop-shadow-lg w-full h-full">
                            {app.currentStyle.icon}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>
                  <div className="hidden lg:flex flex-col text-right whitespace-nowrap">
                    <span className={`text-xs sm:text-sm font-black leading-none ${app.isElite ? `text-transparent bg-clip-text bg-gradient-to-r ${app.currentStyle.textColor}` : 'text-white'}`}>
                      {app.playerName}
                    </span>
                    <span className="text-[10px] font-bold text-brand-gold/80 mt-0.5">{app.totalPoints} نقطة</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Multiplayer Cancel / Resign Button if in a room (excluded during active in-game challenge where it is integrated into the header dropdown).
          Hidden once the room is finished: the results screen has nothing to leave or cancel. */}
      {showRoomExitButtons(app.room, app.view) && (
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-8 pt-3 pb-1 flex justify-end items-center gap-2">
          {app.isRoomLeader ? (
            <>
              <button
                type="button"
                onClick={() => app.setIsResignModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-xs transition-all text-xs sm:text-sm font-black active:scale-95 group cursor-pointer"
                title="الانسحاب من التحدي ونقل القيادة للاعب التالي"
              >
                <LogOut className="w-4 h-4 text-slate-500 group-hover:rotate-180 transition-transform" />
                <span>انسحاب</span>
              </button>

              <button
                type="button"
                onClick={() => app.setIsCancelRoomModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-red-500/10 hover:bg-red-500/20 text-red-600 border border-red-200/80 shadow-xs transition-all text-xs sm:text-sm font-black active:scale-95 group cursor-pointer"
                title="إلغاء الغرفة وحذفها وإنهاء التحدي للجميع"
              >
                <Trash2 className="w-4 h-4 text-red-500 group-hover:scale-110 transition-transform" />
                <span>إلغاء الغرفة</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => app.setIsResignModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-red-500/10 hover:bg-red-500/20 text-red-600 border border-red-200/80 shadow-xs transition-all text-xs sm:text-sm font-black active:scale-95 group cursor-pointer"
              title="الانسحاب من التحدي الجماعي"
            >
              <LogOut className="w-4 h-4 text-red-500 group-hover:rotate-180 transition-transform" />
              <span>الانسحاب من التحدي</span>
            </button>
          )}
        </div>
      )}

      {/* Daily Ayah Section (Below Header) - Only visible on Home Page */}
      {app.view === 'home' && !app.showScores && <DailyAyah />}

      {/* Login / register gate for a visitor (not shown in the admin screen) */}
      <WelcomeGate />

      {/* Main Content with PullToRefresh */}
      <PullToRefresh onRefresh={app.handlePullToRefresh}>
        <main className={`w-full ${isImmersive
          ? 'h-[100dvh] max-h-[100dvh] overflow-hidden p-0 m-0'
          : app.view === 'mushaf'
          ? (app.isPageModeActive ? 'max-w-[96rem] px-0 sm:px-2 md:px-4 pt-1 sm:pt-2 md:pt-3 min-h-screen overflow-y-auto' : 'max-w-6xl px-3 sm:px-6 pt-1 sm:pt-2 md:pt-3 min-h-screen overflow-y-auto')
          : (app.view === 'challenge' || app.view === 'speed_challenge' || app.view === 'islamic_quiz' || app.view === 'group_game' || app.view === 'skills_count_selection' || app.view === 'skills_menu' || app.view === 'speed_menu')
            ? 'max-w-4xl px-3 sm:px-4 pt-1 sm:pt-2 md:pt-3 pb-8 md:pb-12 min-h-screen overflow-y-auto'
            : app.view === 'settings'
            // Settings: no top gap, so an inner page's bar sits right under the app bar.
            ? 'max-w-6xl px-3 sm:px-6 pt-0 pb-20 min-h-screen overflow-y-auto'
            : 'max-w-6xl px-3 sm:px-6 pt-4 sm:pt-6 md:pt-10 pb-20 min-h-screen overflow-y-auto'
        } mx-auto relative z-10`}>
          {children}
        </main>
      </PullToRefresh>

      {/* Fixed Bottom Navigation Bar - High Priority z-50 Layer (hidden during active multiplayer room match) */}
      {app.view !== 'mushaf' && !isImmersive && (
        <nav className="fixed bottom-0 left-0 right-0 w-full z-50 bg-[#064e3b]/95 dark:bg-obsidian-950/95 border-t border-white/15 dark:border-regalGold-500/20 shadow-2xl backdrop-blur-2xl py-2 px-2 sm:px-6 transition-colors duration-500 select-none">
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
                app.setShowScores(false);
                app.setView('home');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/');
                app.setShowScores(false);
                app.setView('home');
              }}
              className={`flex flex-col items-center gap-1 py-1 px-2 sm:px-3 rounded-2xl transition-all duration-300 cursor-pointer ${
                app.view === 'home' && !app.showScores
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 dark:border dark:border-regalGold-500/30 scale-105 shadow-inner'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/5 dark:hover:bg-regalGold-500/10'
              }`}
              title="الرئيسية"
            >
              <Home className="w-5 h-5 sm:w-6 sm:h-6" />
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
                app.setShowScores(false);
                app.setView('challenges');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/challenges');
                app.setShowScores(false);
                app.setView('challenges');
              }}
              className={`flex flex-col items-center gap-1 py-1 px-2 sm:px-3 rounded-2xl transition-all duration-300 cursor-pointer ${
                app.view === 'challenges' && !app.showScores
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 dark:border dark:border-regalGold-500/30 scale-105 shadow-inner'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/5 dark:hover:bg-regalGold-500/10'
              }`}
              title="التحديات"
            >
              <Zap className="w-5 h-5 sm:w-6 sm:h-6" />
              <span className="text-[10px] sm:text-xs font-bold whitespace-nowrap">التحديات</span>
            </Link>

            {/* 3. المتصدرين (نقلت من الشريط العلوي لتحفيز التنافس) */}
            <Link
              href="/scores"
              replace={true}
              prefetch={false}
              onPointerDown={() => {
                if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                router.refresh();
                app.setShowScores(true);
                app.setView('home');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/scores');
                app.setShowScores(true);
                app.setView('home');
              }}
              className={`flex flex-col items-center gap-1 py-1 px-2 sm:px-3 rounded-2xl transition-all duration-300 cursor-pointer ${
                app.showScores
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 dark:border dark:border-regalGold-500/30 scale-105 shadow-inner font-black'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/5 dark:hover:bg-regalGold-500/10'
              }`}
              title="لوحة المتصدرين"
            >
              <Trophy className="w-5 h-5 sm:w-6 sm:h-6 text-brand-gold dark:text-regalGold-400" />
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
                app.setShowScores(false);
                app.setView('library');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/library');
                app.setShowScores(false);
                app.setView('library');
              }}
              className={`flex flex-col items-center gap-1 py-1 px-2 sm:px-3 rounded-2xl transition-all duration-300 cursor-pointer ${
                !app.showScores && (app.view === 'library' || app.view === 'mushaf' || app.view === 'adhkar' || app.view === 'hadith' || app.view === 'book' || app.view === 'encyclopedia' || app.view === 'islamic_videos')
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 dark:border dark:border-regalGold-500/30 scale-105 shadow-inner'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/5 dark:hover:bg-regalGold-500/10'
              }`}
              title="المكتبة والعلوم الشرعية"
            >
              <BookOpen className="w-5 h-5 sm:w-6 sm:h-6" />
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
                app.setShowScores(false);
                app.setView('settings');
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                router.refresh();
                router.replace('/settings');
                app.setShowScores(false);
                app.setView('settings');
              }}
              className={`flex flex-col items-center gap-1 py-1 px-2 sm:px-3 rounded-2xl transition-all duration-300 cursor-pointer ${
                app.view === 'settings' && !app.showScores
                  ? 'text-brand-gold dark:text-regalGold-300 bg-white/15 dark:bg-regalGold-500/15 dark:border dark:border-regalGold-500/30 scale-105 shadow-inner'
                  : 'text-white/70 dark:text-regalGold-200/60 hover:text-white dark:hover:text-regalGold-200 hover:bg-white/5 dark:hover:bg-regalGold-500/10'
              }`}
              title="الإعدادات"
            >
              <Settings className="w-5 h-5 sm:w-6 sm:h-6" />
              <span className="text-[10px] sm:text-xs font-bold whitespace-nowrap">الإعدادات</span>
            </Link>
          </div>
        </nav>
      )}

      {/* Mushaf Mode is handled natively within MushafPage component */}
    </>
  );
};

