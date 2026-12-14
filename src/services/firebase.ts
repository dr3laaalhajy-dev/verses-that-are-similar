import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported, Analytics } from 'firebase/analytics';
import { getMessaging, getToken, deleteToken, onMessage, isSupported, Messaging } from 'firebase/messaging';

// Firebase Client Configuration - reads from Vite env variables with fallback to project settings
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyAux6Fg_GonGCh0OBoyGG7GAFNjXBc8NEk",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "mateen-229f8.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "mateen-229f8",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "mateen-229f8.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "454602577030",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:454602577030:web:551f014003683a63e92d07",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-LWSXDD71TM"
};

// VAPID Key (Public Key for Web Push Certificates)
export const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || undefined;

// Initialize Firebase App instance
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firebase Analytics safely
export let analytics: Analytics | null = null;
if (typeof window !== 'undefined') {
  isAnalyticsSupported().then((supported) => {
    if (supported) {
      analytics = getAnalytics(app);
      console.log('[Firebase] Analytics initialized successfully');
    }
  }).catch((err) => {
    console.debug('[Firebase] Analytics not supported in this environment:', err);
  });
}

let messagingInstance: Messaging | null = null;

/**
 * Safely initialize FCM Messaging instance
 */
export async function getFCMMessaging(): Promise<Messaging | null> {
  if (typeof window === 'undefined') return null;

  try {
    const supported = await isSupported();
    if (!supported) {
      console.warn('[FCM] Firebase Messaging is not supported on this browser/environment.');
      return null;
    }

    if (!messagingInstance) {
      messagingInstance = getMessaging(app);
    }
    return messagingInstance;
  } catch (err) {
    console.warn('[FCM] Error initializing messaging:', err);
    return null;
  }
}

/**
 * Register Service Worker and retrieve FCM Device Token
 * Strictly follows Web Push standard & iOS Safari PWA requirements
 */
export async function requestFCMToken(customVapidKey?: string): Promise<string | null> {
  if (typeof window === 'undefined' || (!('Notification' in window) && !(window as any).AndroidBridge) || !('serviceWorker' in navigator)) {
    console.warn('[FCM] Notifications or Service Worker not supported.');
    return null;
  }

  try {
    // Check permission via AndroidBridge or Web Notification API
    let permission: NotificationPermission = 'default';
    if (window.AndroidBridge?.isNotificationPermissionGranted?.()) {
      permission = 'granted';
    } else if ('Notification' in window) {
      permission = Notification.permission;
    }

    if (permission !== 'granted') {
      if (window.AndroidBridge?.requestNotificationPermission) {
        window.AndroidBridge.requestNotificationPermission();
      } else if ('Notification' in window) {
        permission = await Notification.requestPermission();
      }
    }

    if (permission !== 'granted' && !window.AndroidBridge?.isNotificationPermissionGranted?.()) {
      console.warn('[FCM] Notification permission not granted by user.');
      return null;
    }

    const messaging = await getFCMMessaging();
    if (!messaging) return null;

    // Retrieve existing registration or register service worker
    let swRegistration = await navigator.serviceWorker.getRegistration();
    if (!swRegistration) {
      swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
        scope: '/'
      });
    }

    // Wait until service worker is ready/active
    await navigator.serviceWorker.ready;

    const activeVapidKey = customVapidKey || VAPID_KEY;
    if (!activeVapidKey) {
      console.warn('[FCM] VAPID Key is not provided in env (VITE_FIREBASE_VAPID_KEY). iOS Safari requires a valid VAPID Key for Web Push.');
    }

    const tokenOptions: any = {
      serviceWorkerRegistration: swRegistration
    };
    if (activeVapidKey) {
      tokenOptions.vapidKey = activeVapidKey;
    }

    const token = await getToken(messaging, tokenOptions);

    if (token) {
      console.log('[FCM] Device Token obtained successfully:', token.substring(0, 15) + '...');
      return token;
    } else {
      console.warn('[FCM] No registration token available.');
      return null;
    }
  } catch (error) {
    console.error('[FCM] Error retrieving FCM device token:', error);
    return null;
  }
}

/**
 * Unregister FCM Device Token on the current browser/device so Web Push stops arriving.
 */
export async function unregisterFCMToken(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const messaging = await getFCMMessaging();
    if (!messaging) return false;
    return await deleteToken(messaging);
  } catch (err) {
    console.warn('[FCM] Could not delete FCM token:', err);
    return false;
  }
}

/**
 * Listen for foreground FCM Push Notifications
 */
export async function onForegroundMessage(callback: (payload: any) => void): Promise<(() => void) | null> {
  try {
    const messaging = await getFCMMessaging();
    if (!messaging) return null;

    const unsubscribe = onMessage(messaging, (payload) => {
      console.log('[FCM] Foreground notification received:', payload);
      callback(payload);
    });
    return unsubscribe;
  } catch (err) {
    console.warn('[FCM] Could not setup foreground message listener:', err);
    return null;
  }
}
