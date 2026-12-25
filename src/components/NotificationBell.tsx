import React, { useState, useEffect, useRef, useMemo } from 'react';
import { openFriends } from '../lib/openFriends';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, Check, X, Smartphone, CheckCheck, Clock, User, ChevronLeft, ShieldCheck } from 'lucide-react';
import { supabase } from '../services/supabase';
import { saveServerStreak } from '../utils/streakManager';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { useApp, toast } from '../contexts/AppContext';
import { router } from '../services/router';
import {
  getNotificationTargetRoute,
  isNotificationAllowedByPreferences,
  type NotificationItem,
} from '../lib/notificationRouting';
import {
  parseAdminGrantNotification,
  type ParsedAdminGrantNotification,
} from '../lib/adminInviteMessage';
import { copyTextToClipboard } from '../lib/userPreferences';
import { AdminInviteMessageModal } from './AdminInviteMessageModal';
import { shownInBell } from '../lib/bellNotifications';
import { streakDayOf } from '../utils/streakDay';

export { getNotificationTargetRoute, isNotificationAllowedByPreferences, type NotificationItem };

/**
 * Validates whether a value is a valid UUID string
 */
export const isValidUuid = (val: any): boolean => {
  if (!val || typeof val !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
};

export interface NotificationBellProps {
  darkMode?: boolean;
  userId?: string | null;
  buttonClassName?: string;
}

const STORAGE_KEY = 'read_notifications_map';

export type ReadTimestampsMap = Record<string, string>;

const getStoredReadMap = (): ReadTimestampsMap => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    }
    // Backward compatibility with previous array format:
    const oldRaw = localStorage.getItem('read_notification_ids');
    if (oldRaw) {
      const oldParsed = JSON.parse(oldRaw);
      if (Array.isArray(oldParsed)) {
        const migrated: ReadTimestampsMap = {};
        const past = new Date(0).toISOString();
        oldParsed.forEach((id: string) => {
          migrated[id] = past;
        });
        return migrated;
      }
    }
    return {};
  } catch {
    return {};
  }
};

/** The streak the admin gave back; AppContext shows the saved one within a second. */
async function readOwnStreak(playerId: string | null | undefined) {
  if (!playerId) return;
  const { data } = await supabase.from('players').select('id, streak, lastStreakDay, bestStreak').eq('id', Number(playerId)).maybeSingle();
  if (data) saveServerStreak(data);
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ darkMode, userId, buttonClassName }) => {
  const app = useApp();

  // استخراج وتحضير كائن currentUser بدقة مع إعطاء الأولوية للمعرّف الرقمي للاعب (playerId)
  const currentUser = useMemo(() => {
    const storedNumericId =
      typeof localStorage !== 'undefined' ? localStorage.getItem('quran_player_id') : null;
    const candidates = [
      app?.playerId,
      app?.currentUser?.id,
      app?.user?.id,
      storedNumericId,
      userId,
      app?.uniquePlayerId,
      app?.playerUsername,
      app?.playerName,
      typeof localStorage !== 'undefined' ? localStorage.getItem('quran_unique_player_id') : null,
      typeof localStorage !== 'undefined' ? localStorage.getItem('quran_player_username') : null,
      typeof localStorage !== 'undefined' ? localStorage.getItem('quran_player_name') : null,
    ]
      .map((v) => (v !== null && v !== undefined ? String(v).trim() : ''))
      .filter(Boolean);

    const numericMatch = candidates.find((v) => /^\d+$/.test(v));
    const rawId = numericMatch || candidates[0];
    if (!rawId) return null;
    return { id: rawId };
  }, [
    userId,
    app?.currentUser?.id,
    app?.user?.id,
    app?.playerId,
    app?.uniquePlayerId,
    app?.playerUsername,
    app?.playerName
  ]);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [readMap, setReadMap] = useState<ReadTimestampsMap>(() => getStoredReadMap());
  const [selectedAdminInvite, setSelectedAdminInvite] = useState<{
    item: NotificationItem;
    info: ParsedAdminGrantNotification;
  } | null>(null);
  const [copiedInviteCode, setCopiedInviteCode] = useState<boolean>(false);
  const [goingToAdmin, setGoingToAdmin] = useState<boolean>(false);
  const readMapRef = useRef<ReadTimestampsMap>(readMap);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    readMapRef.current = readMap;
  }, [readMap]);

  const { permission, requestPermissionAndRegister, isLoading: isFCMRegistering } = usePushNotifications(currentUser?.id || userId);

  /**
   * Check whether an item is unread:
   * 1. If marked as read in database record (Single Source of Truth) -> read.
   * 2. If marked in local storage map (instant client-side cache) -> read (unless updated_at is newer).
   * 3. Otherwise -> unread.
   */
  const isItemUnread = (item: NotificationItem, currentMap?: ReadTimestampsMap): boolean => {
    if (item.is_read === true) {
      return false;
    }

    const map = currentMap || readMapRef.current;
    const readTimestamp = map[item.id];

    if (!readTimestamp) {
      return true;
    }

    const effectiveTime = item.updated_at
      ? new Date(item.updated_at).getTime()
      : new Date(item.created_at).getTime();
    const readTime = new Date(readTimestamp).getTime();

    return effectiveTime > readTime;
  };

  // The day in Makkah: at midnight the reminders of the day before leave the list and the counter
  const [day, setDay] = useState<string>(() => streakDayOf());
  useEffect(() => {
    const look = () => setDay(streakDayOf());
    const timer = setInterval(look, 30_000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, []);

  const visibleNotifications = useMemo(
    () => shownInBell(notifications, app?.librarySettings),
    [notifications, app?.librarySettings, day]
  );
  const visibleUnreadCount = useMemo(
    () => visibleNotifications.filter((n) => isItemUnread(n, readMap)).length,
    [visibleNotifications, readMap, unreadCount]
  );

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  const calculateUnread = (items: NotificationItem[], currentMap?: ReadTimestampsMap) => {
    const map = currentMap || readMapRef.current;
    const count = items.filter(n => isItemUnread(n, map)).length;
    setUnreadCount(count);
  };

  // 2 & 3. استعلام جلب الإشعارات من Supabase حصراً مع فلتر المستلم وفحص الأخطاء
  const fetchNotifications = async (targetUserId?: string, silent = false) => {
    const activeUserId = targetUserId || currentUser?.id;

    // التحقق من جاهزية مُعرّف المستخدم: منع الاستعلام إذا لم يكن متوفراً
    if (!activeUserId) {
      console.log('[NotificationBell] User ID not ready yet, waiting for currentUser.id...');
      setIsLoading(false);
      return;
    }

    const stored = getStoredReadMap();
    if (!silent) setIsLoading(true);

    try {
      const targetId = String(activeUserId).trim();
      const applyRows = (rows: any[]) => {
        const synchronized: NotificationItem[] = rows.map((item: any) => ({
          ...item,
          is_read: item.is_read === true || Boolean(stored[item.id])
        }));
        setNotifications(synchronized);
        calculateUnread(synchronized, stored);
      };

      // 1. Primary API: Fetch from server endpoint so per-player read status (notification_reads)
      // on global broadcasts is merged accurately across devices.
      try {
        const apiRes = await fetch(
          `/api/notifications?receiverId=${encodeURIComponent(targetId)}&includeGlobal=1&limit=30`
        );
        if (apiRes.ok) {
          const apiData = await apiRes.json().catch(() => null);
          if (apiData && Array.isArray(apiData.notifications)) {
            applyRows(apiData.notifications);
            return;
          }
        }
      } catch (_) {}

      // 2. Fallback: direct Supabase read if API endpoint is unreachable
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .or(`receiver_id.eq.${targetId},receiver_id.is.null`)
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        applyRows(data);
        return;
      }

      if (error) {
        if (error.code === '42703' || error.message?.includes('receiver_id')) {
          console.warn('[NotificationBell Diagnostic] العمود receiver_id غير موجود في جدول notifications بقاعدة البيانات!');
        } else if (error.code === '22P02') {
          console.warn('[NotificationBell Diagnostic] تعارض في نوع البيانات (receiver_id mismatch).');
        }
      }

      // خطة حماية طارئة في حال لم يكن العمود receiver_id مضافاً بعد في قاعدة البيانات (خطأ 42703):
      if (error && (error.code === '42703' || error.message?.includes('receiver_id'))) {
        const { data: fallbackData } = await supabase
          .from('notifications')
          .select('*')
          .is('user_id', null)
          .order('created_at', { ascending: false });

        if (fallbackData) {
          applyRows(fallbackData);
          return;
        }
      }
    } catch (e) {
      console.log('[NotificationBell Exception]:', e);
    } finally {
      setIsLoading(false);
    }
  };

  // 1. Individual Read: Persist is_read: true to Supabase DB and local state
  const markAsRead = async (notificationId: string) => {
    if (!notificationId || notificationId === 'undefined' || notificationId === 'null') return;

    // Immediate local UI update
    setNotifications(prev =>
      prev.map(n => (n.id === notificationId ? { ...n, is_read: true } : n))
    );

    const nowIso = new Date().toISOString();
    setReadMap(prev => {
      const next = { ...prev, [notificationId]: nowIso };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.warn('[NotificationBell] Failed to save read map to LocalStorage:', e);
      }
      return next;
    });
    setUnreadCount(prev => Math.max(0, prev - 1));

    const targetItem = notifications.find(n => n.id === notificationId);
    const isPersonalRow = Boolean(targetItem?.receiver_id || targetItem?.user_id);

    // Direct personal DB update only (never mutate shared broadcast is_read directly from client)
    if (isPersonalRow) {
      try {
        if (notificationId && notificationId !== 'undefined') {
          await supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('id', notificationId);
        }
      } catch (err) {
        console.warn('[NotificationBell] Supabase markAsRead error:', err);
      }
    }

    // Backend per-player persistence (handles both personal rows and broadcast notification_reads)
    try {
      fetch('/api/notifications?action=mark-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: notificationId })
      }).catch(() => {});
    } catch (_) {}
  };

  // 2. Individual Read & Deep Link: Click a notification to mark as read and navigate
  const closeModal = () => {
    setIsOpen(false);
  };

  const handleItemClick = (item: NotificationItem) => {
    // 1. Mark as read immediately in DB & State
    if (isItemUnread(item)) {
      markAsRead(item.id);
    }

    // Check if this is an admin-grant / reactivation message with activation code
    const adminInvite = parseAdminGrantNotification(item);
    if (adminInvite) {
      closeModal();
      setCopiedInviteCode(false);
      setSelectedAdminInvite({ item, info: adminInvite });
      return;
    }

    // 2. Extract or infer dynamic destination route
    const target = getNotificationTargetRoute(item);

    // 3. Immediately close modal prior to navigation to prevent modal lingering over Adhkar/target view
    closeModal();

    if (!target) return;

    // Check external URL
    if (/^https?:\/\//i.test(target)) {
      window.open(target, '_blank', 'noopener,noreferrer');
      return;
    }

    // Broadcast deep link event (e.g. for Mushaf listener or custom components)
    try {
      window.postMessage({ type: 'DEEP_LINK_NAVIGATE', url: target }, '*');
    } catch {}

    // Internal app navigation
    try {
      // Adhkar route with direct category targeting (Morning / Evening / etc.)
      if (target.includes('/adhkar') || target.includes('adhkar')) {
        let categoryId: string | null = null;
        if (target.includes('morning') || target.includes('sabah')) {
          categoryId = 'morning';
        } else if (target.includes('evening') || target.includes('masaa')) {
          categoryId = 'evening';
        } else if (target.includes('hisn_2') || target.includes('sleep')) {
          categoryId = 'hisn_2';
        } else if (target.includes('hisn_3') || target.includes('waking')) {
          categoryId = 'hisn_3';
        } else if (target.includes('hisn_27') || target.includes('prayer')) {
          categoryId = 'hisn_27';
        }

        if (categoryId && app.setSelectedAdhkarCategoryId) {
          app.setSelectedAdhkarCategoryId(categoryId);
        }
        if (app.setView) {
          app.setView('adhkar');
        }
        router.push(target);
        return;
      }

      // Friends modal route (/friends, /friends?tab=requests)
      if (target.includes('/friends') || target.replace(/^\//, '').split('?')[0].split('#')[0] === 'friends') {
        if (app.setIsFriendsModalOpen) {
          openFriends(app, target.includes('tab=requests'));
        }
        return;
      }

      // Streak reminder route (/?streak=1, /streak)
      if (target.includes('streak=1') || target.includes('/streak')) {
        if (app.setView) app.setView('home');
        if (target.includes('gift=1')) {
          void readOwnStreak(item.receiver_id);
          app.setIsStreakModalOpen?.(true);
        }
        return;
      }

      // Islamic Occasions & Sunan route (/occasions, /occasions?id=..., /occasions?occasion=...)
      if (target.includes('/occasions') || target.startsWith('occasions')) {
        let occasionId: string | null = null;
        try {
          const urlObj = new URL(target, window.location.origin);
          occasionId = urlObj.searchParams.get('id') || urlObj.searchParams.get('occasion');
          if (!occasionId && urlObj.pathname.startsWith('/occasions/')) {
            occasionId = urlObj.pathname.replace('/occasions/', '').split('/')[0]?.trim() || null;
          }
        } catch {}
        if (app.openOccasionById) {
          app.openOccasionById(occasionId);
        } else {
          if (app.setSelectedOccasionId) app.setSelectedOccasionId(occasionId);
          if (app.setIsOccasionsModalOpen) app.setIsOccasionsModalOpen(true);
        }
        return;
      }

      // Mushaf route
      if (target.includes('/mushaf') || (target.includes('page=') && !target.startsWith('/settings'))) {
        try {
          const urlObj = new URL(target, window.location.origin);
          const pageParam = urlObj.searchParams.get('page');
          if (pageParam && app.setCurrentPage) {
            const pageNum = parseInt(pageParam, 10);
            if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= 604) {
              app.setCurrentPage(pageNum);
            }
          }
        } catch {}
        if (app.setIsPageModeActive) app.setIsPageModeActive(true);
        if (app.setView) app.setView('mushaf');
        router.push(target);
        return;
      }

      // Other internal views
      const cleanPath = target.replace(/^\//, '').split('?')[0].split('#')[0];

      if (cleanPath === 'leaderboard' || cleanPath === 'scores') {
        if (app.setView) app.setView('scores');
        router.push(target);
        return;
      }

      if (cleanPath === 'settings') {
        if (app.setView) app.setView('settings');
        else if (app.setShowSettings) app.setShowSettings(true);
        router.push(target);
        return;
      }

      if (app.setView) {
        app.setView(cleanPath as any);
      }
      router.push(target);
    } catch (err) {
      console.warn('[NotificationBell] Navigation error:', err);
    }
  };

  // 3. Mark All As Read: Mark all notifications as read at once, update Supabase DB & remove red dot
  const markAllAsRead = async () => {
    if (notifications.length === 0 || unreadCount === 0) return;

    const unreadIds = notifications
      .filter(n => isItemUnread(n))
      .map(n => n.id)
      .filter(id => Boolean(id) && id !== 'undefined' && id !== 'null');

    // 1. Immediately update UI state
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    setUnreadCount(0);

    const nowIso = new Date().toISOString();
    setReadMap(prev => {
      const next = { ...prev };
      notifications.forEach(n => {
        next[n.id] = nowIso;
      });
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.warn('[NotificationBell] Failed to save read map to LocalStorage:', e);
      }
      return next;
    });

    // 2. Persist batch update on personal rows only (broadcast reads go through API notification_reads)
    const personalUnreadIds = notifications
      .filter(n => isItemUnread(n) && Boolean(n.receiver_id || n.user_id))
      .map(n => n.id)
      .filter(id => Boolean(id) && id !== 'undefined' && id !== 'null');

    try {
      if (personalUnreadIds.length > 0) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .in('id', personalUnreadIds);
      }

      const currentPlayerId = userId || app?.playerId || app?.uniquePlayerId || app?.playerUsername || app?.playerName;
      if (isValidUuid(currentPlayerId)) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('user_id', String(currentPlayerId))
          .eq('is_read', false);
      }
    } catch (err) {
      console.warn('[NotificationBell] Supabase markAllAsRead error:', err);
    }

    // 3. Backend fallback
    try {
      fetch('/api/notifications?action=mark-all-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: unreadIds,
          userId: userId || app?.playerId || app?.uniquePlayerId || app?.playerUsername || app?.playerName
        })
      }).catch(() => {});
    } catch (_) {}
  };

  // Requirement 2: Auto-sync unread notifications to DB when notifications window is opened
  useEffect(() => {
    if (isOpen && currentUser?.id) {
      fetchNotifications(currentUser.id, notifications.length > 0);
    }
    if (isOpen && unreadCount > 0) {
      const syncReadToDb = async () => {
        try {
          const allUnreadIds = notifications
            .filter(n => isItemUnread(n))
            .map(n => n.id)
            .filter(id => Boolean(id) && id !== 'undefined' && id !== 'null');

          const personalUnreadIds = notifications
            .filter(n => isItemUnread(n) && Boolean(n.receiver_id || n.user_id))
            .map(n => n.id)
            .filter(id => Boolean(id) && id !== 'undefined' && id !== 'null');

          if (personalUnreadIds.length > 0) {
            await supabase
              .from('notifications')
              .update({ is_read: true })
              .in('id', personalUnreadIds);
          }

          if (allUnreadIds.length > 0) {
            fetch('/api/notifications?action=mark-all-read', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ids: allUnreadIds,
                userId: userId || app?.playerId || app?.uniquePlayerId || app?.playerUsername || app?.playerName
              })
            }).catch(() => {});
          }
        } catch (_) {}
      };
      syncReadToDb();
    }
  }, [isOpen]);

  // 2. التحقق من توقيت الاستعلام في مكون الجرس (Bell Component Timing)
  useEffect(() => {
    if (!currentUser?.id) return; // منع الاستعلام إذا لم يكن المستخدم مسجلاً بعد

    // تنفيذ استعلام جلب الإشعارات هنا
    fetchNotifications(currentUser.id);

    const channelName = 'public:notifications';
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        (payload) => {
          console.log('[NotificationBell] New Realtime notification received:', payload.new);
          const newNotif = payload.new as NotificationItem;
          if (!newNotif) return;

          // فلترة الإشعار: هل هو عام؟ أو هل يطابق آي دي المستخدم الحالي؟
          const isGlobal = newNotif.receiver_id === null || !newNotif.receiver_id;
          const isForMe = Boolean(
            newNotif.receiver_id !== null &&
            newNotif.receiver_id !== undefined &&
            String(newNotif.receiver_id) === String(currentUser.id)
          );

          if (isGlobal || isForMe) {
            setNotifications(prev => {
              if (prev.some(n => n.id === newNotif.id)) return prev;
              const nextList = [newNotif, ...prev];
              calculateUnread(nextList, readMapRef.current);
              return nextList;
            });

            // Haptic feedback if available
            if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
              try {
                window.navigator.vibrate([100, 80, 100]);
              } catch {}
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications' },
        (payload) => {
          console.log('[NotificationBell] Notification updated via Realtime:', payload.new);
          const updated = payload.new as NotificationItem;
          if (updated?.id) {
            const isGlobal = updated.receiver_id === null || !updated.receiver_id;
            const isForMe = Boolean(
              updated.receiver_id !== null &&
              updated.receiver_id !== undefined &&
              String(updated.receiver_id) === String(currentUser.id)
            );

            if (isGlobal || isForMe) {
              setNotifications(prev => {
                const nextList = prev.map(n => n.id === updated.id ? { ...n, ...updated } : n);
                // Recalculate unread with updated item's updated_at timestamp!
                calculateUnread(nextList, readMapRef.current);
                return nextList;
              });

              if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
                try {
                  window.navigator.vibrate([80, 50, 80]);
                } catch {}
              }
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'notifications' },
        (payload) => {
          console.log('[NotificationBell] Notification deleted via Realtime:', payload.old);
          const deletedId = (payload.old as { id: string })?.id;
          if (deletedId) {
            setNotifications(prev => {
              const nextList = prev.filter(n => n.id !== deletedId);
              calculateUnread(nextList, readMapRef.current);
              return nextList;
            });
          }
        }
      )
      .on(
        'broadcast',
        { event: 'NOTIFICATION_UPDATED' },
        (payload) => {
          const updated = payload.payload as NotificationItem;
          if (updated?.id) {
            if (updated.receiver_id && String(updated.receiver_id) !== String(currentUser.id)) {
              return;
            }
            setNotifications(prev => {
              const exists = prev.some(n => n.id === updated.id);
              const nextList = exists
                ? prev.map(n => n.id === updated.id ? { ...n, ...updated } : n)
                : [updated, ...prev];
              calculateUnread(nextList, readMapRef.current);
              return nextList;
            });

            if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
              try {
                window.navigator.vibrate([80, 50, 80]);
              } catch {}
            }
          }
        }
      )
      .on(
        'broadcast',
        { event: 'NOTIFICATION_DELETED' },
        (payload) => {
          const { id } = payload.payload as { id: string };
          if (id) {
            setNotifications(prev => {
              const nextList = prev.filter(n => n.id !== id);
              calculateUnread(nextList, readMapRef.current);
              return nextList;
            });
          }
        }
      )
      .subscribe((status) => {
        console.log('[NotificationBell Realtime Channel Status]:', status);
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser?.id]);

  const handleCopyInviteCode = async () => {
    if (!selectedAdminInvite?.info.activationCode) return;
    const ok = await copyTextToClipboard(selectedAdminInvite.info.activationCode);
    setCopiedInviteCode(ok);
    if (ok) toast.success('تم نسخ رمز التفعيل');
  };

  const handleGoToAdminPanel = async () => {
    if (goingToAdmin) return;
    setGoingToAdmin(true);
    try {
      await app.refreshPlayerAdminStatus?.();
      setSelectedAdminInvite(null);
      app.setView?.('settings');
      router.push('/settings?page=admin');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('matin:open-settings-page', { detail: { page: 'admin' } }));
      }
    } finally {
      setGoingToAdmin(false);
    }
  };

  const formatRelativeTime = (dateStr: string) => {
    try {
      const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
      if (diff < 60) return 'الآن';
      if (diff < 3600) return `منذ ${Math.floor(diff / 60)} دقيقة`;
      if (diff < 86400) return `منذ ${Math.floor(diff / 3600)} ساعة`;
      return new Date(dateStr).toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' });
    } catch {
      return '';
    }
  };

  return (
    <div className="relative inline-block z-50" ref={dropdownRef} dir="rtl">
      {/* Bell Button */}
      <button
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        className={buttonClassName || "relative h-9 px-2.5 flex items-center justify-center gap-1.5 rounded-[11px] bg-white/10 hover:bg-white/18 text-white border-[0.5px] border-white/15 transition-colors text-xs sm:text-sm font-bold active:scale-95 cursor-pointer"}
        title="التنبيهات والإشعارات"
        aria-label="التنبيهات"
      >
        <Bell className="w-4 h-4 text-white" aria-hidden="true" />

        {/* Unread Badge */}
        {visibleUnreadCount > 0 && (
          <span className="absolute -top-1 -left-1 flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[10px] font-bold text-white bg-red-600 rounded-full border-[1.5px] border-[#064e3b] dark:border-obsidian-950 tabular-nums">
            {visibleUnreadCount > 9 ? '+9' : visibleUnreadCount}
          </span>
        )}
      </button>

      {/* Notifications Popover */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            dir="rtl"
            data-page-lock
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className={`fixed sm:absolute top-[calc(3.5rem+env(safe-area-inset-top,0px))] sm:top-full inset-x-3 sm:inset-x-auto sm:left-0 sm:mt-2 sm:w-[390px] max-w-md sm:max-w-none mx-auto sm:mx-0 rounded-[18px] shadow-xl border-[0.5px] z-[999] overflow-hidden ${
              darkMode
                ? 'bg-obsidian-900 border-regalGold-500/25 text-regalGold-100'
                : 'bg-white border-[#e7e0cc] text-[#1c1917]'
            }`}
          >
            {/* 1. Header */}
            <div className="px-3.5 py-3 bg-[#faf8f2] dark:bg-obsidian-850 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex justify-between items-center gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-[10px] bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="flex flex-col text-right min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight">التنبيهات</h3>
                    {visibleUnreadCount > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/20 dark:text-holyEmerald-300 rounded-md tabular-nums">
                        {visibleUnreadCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5">آخر المستجدات</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {visibleUnreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="text-[11px] font-bold text-[#064e3b] dark:text-holyEmerald-400 hover:underline transition-colors cursor-pointer whitespace-nowrap px-1.5 py-1"
                    title="تحديد الكل كمقروء"
                  >
                    تحديد الكل كمقروء
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="w-8 h-8 rounded-full bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#1c1917] flex items-center justify-center transition-colors cursor-pointer"
                  title="إغلاق النافذة"
                  aria-label="إغلاق التنبيهات"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* FCM Push Permission Banner */}
            {permission !== 'granted' && (
              <div className="px-3.5 py-2.5 bg-[#d1fae5]/45 dark:bg-holyEmerald-500/10 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-[#064e3b] dark:text-holyEmerald-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Smartphone className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] font-medium leading-tight truncate">تفعيل إشعارات الهاتف للتحديات الجديدة</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.AndroidBridge?.requestNotificationPermission) {
                      window.AndroidBridge.requestNotificationPermission();
                    } else {
                      requestPermissionAndRegister();
                    }
                  }}
                  disabled={isFCMRegistering}
                  className="px-2.5 py-1 text-[11px] font-bold bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[9px] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {isFCMRegistering ? 'جاري...' : 'تفعيل'}
                </button>
              </div>
            )}

            {/* 2. Notifications List */}
            <div className="max-h-[60dvh] sm:max-h-[360px] overflow-y-auto divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
              {isLoading ? (
                <div className="py-10 text-center text-xs font-medium text-[#78716c] dark:text-regalGold-300/75">
                  <div className="w-6 h-6 border-2 border-[#064e3b] dark:border-holyEmerald-400 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                  <span>جاري جلب التنبيهات...</span>
                </div>
              ) : visibleNotifications.length === 0 ? (
                <div className="py-10 text-center px-4">
                  <div className="w-11 h-11 rounded-[14px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center justify-center mx-auto mb-2.5 text-[#a8a29e]">
                    <Bell className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-regalGold-100">لا توجد تنبيهات حالياً</p>
                  <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/70 mt-1 block">ستصلك أحدث المستجدات والتحديات هنا فور نشرها</span>
                </div>
              ) : (
                visibleNotifications.map((item) => {
                  const unread = isItemUnread(item);
                  const adminInvite = parseAdminGrantNotification(item);
                  const targetRoute = getNotificationTargetRoute(item);

                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => handleItemClick(item)}
                      className={`w-full flex items-start gap-3 p-3 sm:p-3.5 transition-colors text-right relative group cursor-pointer ${
                        unread
                          ? 'bg-[#d1fae5]/20 dark:bg-holyEmerald-500/10 hover:bg-[#d1fae5]/35 dark:hover:bg-holyEmerald-500/15'
                          : 'bg-transparent hover:bg-[#faf8f2] dark:hover:bg-obsidian-850'
                      }`}
                    >
                      <div className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                        unread || adminInvite
                          ? 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/20 dark:text-holyEmerald-300'
                          : 'bg-[#f5f5f4] text-[#78716c] dark:bg-obsidian-800 dark:text-regalGold-300/70'
                      }`}>
                        {adminInvite ? (
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Bell className="w-4 h-4" aria-hidden="true" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          {unread && (
                            <span
                              className="w-2 h-2 rounded-full bg-[#064e3b] dark:bg-holyEmerald-400 shrink-0"
                              title="تنبيه غير مقروء"
                            />
                          )}
                          <h4
                            className={`text-xs sm:text-[13px] leading-snug truncate ${
                              unread
                                ? 'font-bold text-[#1c1917] dark:text-regalGold-100'
                                : 'font-medium text-[#78716c] dark:text-regalGold-200/80'
                            }`}
                          >
                            {item.title}
                          </h4>
                        </div>

                        <p
                          className={`text-xs sm:text-[13px] leading-relaxed ${
                            adminInvite ? 'line-clamp-2 ' : ''
                          }${
                            unread
                              ? 'text-[#44403c] dark:text-regalGold-200/90'
                              : 'text-[#78716c] dark:text-regalGold-300/65'
                          }`}
                        >
                          {item.body}
                        </p>

                        <div className="text-[11px] text-[#a8a29e] dark:text-regalGold-300/60 flex items-center justify-between gap-2 mt-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="flex items-center gap-1 shrink-0">
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              <span>{formatRelativeTime(item.created_at)}</span>
                            </span>
                            {item.sender_name && (
                              <>
                                <span>•</span>
                                <span className="flex items-center gap-1 truncate">
                                  <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span className="truncate">من: {item.sender_name}</span>
                                </span>
                              </>
                            )}
                          </div>

                          {(adminInvite || targetRoute) && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#064e3b] dark:text-holyEmerald-400 shrink-0 group-hover:-translate-x-0.5 transition-transform">
                              <span>{adminInvite ? 'عرض الرمز' : 'فتح'}</span>
                              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* 3. Footer */}
            <div className="py-2 px-4 text-center text-[10px] text-[#a8a29e] dark:text-regalGold-300/50 bg-[#faf8f2]/70 dark:bg-obsidian-850/60 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
              متصل لحظياً عبر Supabase
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AdminInviteMessageModal
        isOpen={Boolean(selectedAdminInvite)}
        title={selectedAdminInvite?.item.title || ''}
        body={selectedAdminInvite?.item.body || ''}
        activationCode={selectedAdminInvite?.info.activationCode || ''}
        roleTitle={selectedAdminInvite?.info.roleTitle}
        copied={copiedInviteCode}
        goingToAdmin={goingToAdmin}
        onCopyCode={handleCopyInviteCode}
        onGoToAdminPanel={handleGoToAdminPanel}
        onClose={() => setSelectedAdminInvite(null)}
      />
    </div>
  );
};

export default NotificationBell;

