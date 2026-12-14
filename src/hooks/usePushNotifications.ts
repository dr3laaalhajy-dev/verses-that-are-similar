import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../services/supabase';
import { requestFCMToken, unregisterFCMToken, onForegroundMessage } from '../services/firebase';
import { cancelAdhkarNotifications, cancelOccasionsNotifications } from '../services/adhkarNotificationService';

const DISABLED_KEY = 'quran_notifications_disabled';
const syncedPlayerTokenKeys = new Set<string>();
let attemptedWebTokenSync = false;

function resolveNumericPlayerId(candidate?: string | null): string | null {
  const c = String(candidate || '').trim();
  if (/^\d+$/.test(c)) return c;
  try {
    const stored = typeof window !== 'undefined' ? localStorage.getItem('quran_player_id') : null;
    if (stored && /^\d+$/.test(stored.trim())) return stored.trim();
  } catch {}
  return null;
}

export interface UsePushNotificationsReturn {
  fcmToken: string | null;
  permission: NotificationPermission;
  notificationsEnabled: boolean;
  isLoading: boolean;
  isSupported: boolean;
  error: string | null;
  requestPermissionAndRegister: () => Promise<string | null>;
  disableNotifications: () => Promise<boolean>;
}

export function usePushNotifications(userId?: string | null, onNotificationReceived?: (payload: any) => void): UsePushNotificationsReturn {
  const [fcmToken, setFcmToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('fcm_device_token') || null;
    } catch {
      return null;
    }
  });

  const [permission, setPermission] = useState<NotificationPermission>(() => {
    if (typeof window !== 'undefined') {
      if (window.AndroidBridge?.isNotificationPermissionGranted?.()) {
        return 'granted';
      }
      if ('Notification' in window) {
        return Notification.permission;
      }
    }
    return 'default';
  });

  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISABLED_KEY) !== 'true';
    } catch {
      return true;
    }
  });

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSupported = typeof window !== 'undefined' && (Boolean(window.AndroidBridge) || ('Notification' in window && 'serviceWorker' in navigator));

  /**
   * Save or update FCM token in database
   */
  const saveTokenToDatabase = useCallback(async (token: string, uId: string, overridePlatform?: string) => {
    const cleanToken = (token || '').trim();
    if (!cleanToken) return;

    const numericId = resolveNumericPlayerId(uId);
    const platform = overridePlatform || (typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ? 'android' : 'web');
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uId || '');
    const safeUserId = isUuid ? uId : null;

    // 1. Save in Supabase device_tokens with null uuid user_id (or UUID) so global broadcasts keep working
    try {
      let { error: sbError } = await supabase
        .from('device_tokens')
        .upsert(
          {
            user_id: safeUserId,
            token: cleanToken
          },
          { onConflict: 'token' }
        );

      if (sbError && (sbError.code === '42703' || sbError.code === 'PGRST204' || sbError.message?.includes('token'))) {
        const retryRes = await supabase
          .from('device_tokens')
          .upsert(
            {
              user_id: safeUserId,
              fcm_token: cleanToken,
              platform,
              updated_at: new Date().toISOString()
            },
            { onConflict: 'fcm_token' }
          );
        sbError = retryRes.error;
      }

      if (sbError) {
        console.warn('[PushNotifications] Supabase save warn:', sbError.message);
      }
    } catch (err) {
      console.warn('[PushNotifications] Supabase exception:', err);
    }

    // 2. Bind player_id <-> FCM token via server endpoint for targeted notifications
    const targetPlayerOrUserId = numericId || (isUuid ? uId : null);
    if (!targetPlayerOrUserId) return;
    try {
      const res = await fetch('/api/notifications/register-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: targetPlayerOrUserId,
          fcmToken: cleanToken,
          platform
        })
      }).catch(() => null);
      if (res?.ok) {
        syncedPlayerTokenKeys.add(`${targetPlayerOrUserId}:${cleanToken}`);
      }
    } catch {
      // Ignore API fetch errors silently
    }
  }, []);

  // Automatically re-bind an already-granted device token once the signed-in playerId is known
  useEffect(() => {
    if (typeof window === 'undefined' || !notificationsEnabled || permission !== 'granted') return;
    try {
      if (localStorage.getItem(DISABLED_KEY) === 'true') return;
    } catch {}
    const numericId = resolveNumericPlayerId(userId);
    if (!numericId) return;

    const tokenVal = (fcmToken || '').trim();
    if (tokenVal && tokenVal.length >= 15) {
      const syncKey = `${numericId}:${tokenVal}`;
      if (syncedPlayerTokenKeys.has(syncKey)) return;
      const platform = window.AndroidBridge
        ? 'android'
        : (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ? 'mobile' : 'web');
      void saveTokenToDatabase(tokenVal, numericId, platform);
      return;
    }

    // If web permission is already granted (e.g. after re-login where localStorage was cleared),
    // silently retrieve the existing FCM token once and bind it to this player.
    if (!window.AndroidBridge && isSupported && !attemptedWebTokenSync) {
      attemptedWebTokenSync = true;
      requestFCMToken()
        .then((tok) => {
          if (tok && tok.trim().length >= 15) {
            const clean = tok.trim();
            setFcmToken(clean);
            try {
              localStorage.setItem('fcm_device_token', clean);
            } catch {}
            void saveTokenToDatabase(clean, numericId);
          }
        })
        .catch(() => {});
    }
  }, [fcmToken, userId, permission, notificationsEnabled, isSupported, saveTokenToDatabase]);

  /**
   * Request permission from browser or native Android bridge and register device token
   */
  const requestPermissionAndRegister = useCallback(async (): Promise<string | null> => {
    try {
      localStorage.removeItem(DISABLED_KEY);
    } catch {}
    setNotificationsEnabled(true);

    // 1. فحص بيئة تطبيق الأندرويد واستدعاء الجسر البرمجي إذا كان متاحاً
    if (typeof window !== 'undefined' && window.AndroidBridge) {
      if (window.AndroidBridge.requestNotificationPermission) {
        window.AndroidBridge.requestNotificationPermission();
      }
      if (window.AndroidBridge.getFcmToken) {
        window.AndroidBridge.getFcmToken();
      }
      return null;
    }

    if (!isSupported) {
      setError('المتصفح الحالي لا يدعم التنبيهات المباشرة');
      return null;
    }

    setIsLoading(true);
    setError(null);

    try {
      const token = await requestFCMToken();
      if (token) {
        setFcmToken(token);
        setPermission('granted');
        try {
          localStorage.setItem('fcm_device_token', token);
        } catch {}

        const activeUserId = userId || localStorage.getItem('player_name') || 'guest_user';
        await saveTokenToDatabase(token, activeUserId);
        return token;
      } else {
        if ('Notification' in window) {
          setPermission(Notification.permission);
        }
        return null;
      }
    } catch (err: any) {
      console.error('[PushNotifications] Error:', err);
      setError(err?.message || 'فشل تفعيل التنبيهات');
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [isSupported, userId, saveTokenToDatabase]);

  const disableNotifications = useCallback(async (): Promise<boolean> => {
    setIsLoading(true);
    setError(null);
    setNotificationsEnabled(false);

    let storedToken: string | null = fcmToken;
    try {
      if (!storedToken) {
        storedToken = localStorage.getItem('fcm_device_token');
      }
      localStorage.setItem(DISABLED_KEY, 'true');
    } catch {}

    try {
      if (typeof window !== 'undefined' && window.AndroidBridge?.disableNotifications) {
        try {
          window.AndroidBridge.disableNotifications();
        } catch {}
      }

      // 1. Remove this device's FCM token from server so remote notifications stop immediately
      await fetch('/api/notifications?action=unregister-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fcmToken: storedToken || undefined,
          userId: userId || undefined,
        }),
      }).catch(() => {});

      // 2. Delete FCM token + unsubscribe browser Web Push registration on this device
      await unregisterFCMToken();
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) await sub.unsubscribe();
        } catch {}
      }

      // 3. Cancel Capacitor scheduled local Adhkar & Occasions notifications if running in native wrapper
      await cancelAdhkarNotifications();
      await cancelOccasionsNotifications();

      try {
        localStorage.removeItem('fcm_device_token');
      } catch {}
      setFcmToken(null);
      return true;
    } catch (err: any) {
      setError(err?.message || 'فشل إيقاف الإشعارات');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [fcmToken, userId]);

  // استماع لنتيجة صلاحيات الإشعارات القادمة من جسر الأندرويد (AndroidBridge)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleAndroidPermission = async (event: any) => {
      const granted = Boolean(event?.detail?.granted);
      if (granted) {
        setPermission('granted');
        // جلب التوكن الأصلي فور منح الصلاحية
        if (window.AndroidBridge?.getFcmToken) {
          window.AndroidBridge.getFcmToken();
        }
      } else {
        setPermission('denied');
      }
    };

    window.addEventListener('androidNotificationPermissionResult', handleAndroidPermission);
    return () => {
      window.removeEventListener('androidNotificationPermissionResult', handleAndroidPermission);
    };
  }, []);

  // استماع للتوكن الأصلي القادم من نظام أندرويد (Native Android FCM Token)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleAndroidToken = async (event: any) => {
      try {
        if (localStorage.getItem(DISABLED_KEY) === 'true') return;
      } catch {}
      const nativeToken = event?.detail?.token;
      if (nativeToken && typeof nativeToken === 'string' && nativeToken.trim().length > 10) {
        const cleanToken = nativeToken.trim();
        console.log('[PushNotifications] Native FCM Token received from Android:', cleanToken.substring(0, 15) + '...');
        setFcmToken(cleanToken);
        setPermission('granted');
        try {
          localStorage.setItem('fcm_device_token', cleanToken);
        } catch {}

        const activeUserId = userId || localStorage.getItem('player_name') || 'guest_user';
        await saveTokenToDatabase(cleanToken, activeUserId, 'android');
      }
    };

    window.addEventListener('androidFcmTokenReceived', handleAndroidToken);

    // إذا كنا داخل تطبيق الأندرويد، اطلب التوكن الأصلي فور تحميل الصفحة
    if (window.AndroidBridge?.getFcmToken) {
      window.AndroidBridge.getFcmToken();
    }

    return () => {
      window.removeEventListener('androidFcmTokenReceived', handleAndroidToken);
    };
  }, [userId, saveTokenToDatabase]);

  // Listen for foreground FCM notifications
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;

    onForegroundMessage((payload) => {
      try {
        if (localStorage.getItem(DISABLED_KEY) === 'true') return;
      } catch {}
      if (onNotificationReceived) {
        onNotificationReceived(payload);
      }
    }).then((unsub) => {
      unsubscribe = unsub;
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [onNotificationReceived]);

  return {
    fcmToken,
    permission,
    notificationsEnabled,
    isLoading,
    isSupported,
    error,
    requestPermissionAndRegister,
    disableNotifications,
  };
}

