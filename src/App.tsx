import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import { AppRouter } from './routes/AppRouter';
import { MainLayout } from './components/layout/MainLayout';
import { GlobalOverlays, AppDialogHost } from './components/common';
import AdminDashboard from './components/Admin/AdminDashboard';
import { canUseSavedAdminToken } from './lib/adminAccess';
import { useRouter } from './services/router';
import { watchNotificationOpens } from './lib/androidApp';
import { scrollPageToTop, watchWindows } from './lib/pageLock';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { CityExplorePage } from './pages/CityExplorePage';

function AppContent() {
  const app = useApp();
  const router = useRouter();

  // Every page starts at its top. The window is what scrolls, so it would keep the place of the page
  // before. Not on the first page: a reload keeps its place.
  const page = app.view;
  const shownPage = useRef(page);
  useLayoutEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    scrollPageToTop();
  }, [page]);

  // The page behind an open window does not scroll.
  useEffect(() => watchWindows(), []);

  // Requirement 2 & 3: Notification Action Listeners (Push & Local) with router.push direct navigation
  useEffect(() => {
    // 1. Web / Service Worker notification click listener via postMessage
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === 'DEEP_LINK_NAVIGATE') {
        // Prevent loop if the message was posted by internal router.push
        if (event.data?.source === 'internal_router') return;
        const route = event.data?.data?.route || event.data?.route || event.data?.url;
        if (route) {
          router.push(route);
        }
      }
    };
    window.addEventListener('message', handleServiceWorkerMessage);

    // 2. Capacitor Push Notifications Action Listener (pushNotificationActionPerformed)
    let pushListenerCleanup: (() => void) | null = null;
    try {
      const cap = typeof window !== 'undefined' ? (window as any).Capacitor : null;
      const pushPlugin = cap?.Plugins?.PushNotifications;
      if (pushPlugin && typeof pushPlugin.addListener === 'function') {
        const handle = pushPlugin.addListener('pushNotificationActionPerformed', (notification: any) => {
          console.log('[NotificationListener] Push notification action performed:', notification);
          const route = notification?.notification?.data?.route ||
                        notification?.notification?.data?.url ||
                        notification?.data?.route ||
                        notification?.data?.url ||
                        notification?.notification?.data?.relative_url;
          if (route) {
            router.push(route);
          }
        });
        if (handle && typeof handle.then === 'function') {
          handle.then((sub: any) => {
            pushListenerCleanup = () => sub?.remove?.();
          });
        }
      }
    } catch (e) {
      console.warn('[NotificationListener] PushNotifications listener attachment error:', e);
    }

    // 3. Capacitor Local Notifications Action Listener (localNotificationActionPerformed)
    let localListenerCleanup: (() => void) | null = null;
    try {
      const cap = typeof window !== 'undefined' ? (window as any).Capacitor : null;
      const localPlugin = cap?.Plugins?.LocalNotifications;
      if (localPlugin && typeof localPlugin.addListener === 'function') {
        const handle = localPlugin.addListener('localNotificationActionPerformed', (notification: any) => {
          console.log('[NotificationListener] Local notification action performed:', notification);
          const route = notification?.notification?.extra?.route ||
                        notification?.notification?.data?.route ||
                        notification?.notification?.extra?.url ||
                        notification?.data?.route ||
                        notification?.extra?.route;
          if (route) {
            router.push(route);
          }
        });
        if (handle && typeof handle.then === 'function') {
          handle.then((sub: any) => {
            localListenerCleanup = () => sub?.remove?.();
          });
        }
      }
    } catch (e) {
      console.warn('[NotificationListener] LocalNotifications listener attachment error:', e);
    }

    return () => {
      window.removeEventListener('message', handleServiceWorkerMessage);
      if (pushListenerCleanup) pushListenerCleanup();
      if (localListenerCleanup) localListenerCleanup();
    };
  }, []);

  // The Android app: a notification pressed while the app was closed or in the background
  useEffect(() => watchNotificationOpens((route) => router.push(route)), []);

  // Stage 6: the dashboard opens only with this player's own unexpired admin token. Otherwise
  // (no token, an old-login token, another player's, expired) there is no login screen here:
  // the session is cleared and the player goes to the settings (or home when signed out).
  // The only way in: settings, "لوحة الإدارة".
  const adminAllowed = app.view === 'admin' && canUseSavedAdminToken(app.adminToken, app.playerId);
  // No dependency list on purpose: on a reload of /admin the address handler in AppContext runs
  // after this effect and sets 'admin' again in the same batch, so this must check after every
  // render until the view has really left 'admin' (then it does nothing).
  useEffect(() => {
    if (app.view !== 'admin' || adminAllowed) return;
    if (app.adminToken || localStorage.getItem('quran_admin_token')) app.clearAdminSession();
    app.setView(app.playerId ? 'settings' : 'home');
  });

  // Every hook stays above the first return: leaving or entering the dashboard must not change
  // how many hooks run (it crashed the page).
  const handleBackFromCity = useCallback(() => {
    app.setView('challenges');
  }, [app.setView]);

  if (app.view === 'admin') {
    if (!adminAllowed) return null;
    return (
      <div className="relative z-10 w-full min-h-screen">
        {app.adminToken && (
          <AdminDashboard
            token={app.adminToken}
            isSuperAdmin={app.isSuperAdmin}
            adminRole={app.adminRole}
            currentUsername={app.adminUsername}
            currentName={app.adminName}
            currentAdminId={app.adminId}
            canManageUsers={app.canManageUsers}
            onPermissionsUpdated={(updated) => {
              app.setCanManageUsers(updated);
              localStorage.setItem('quran_admin_can_manage_users', String(updated));
            }}
            systemSettings={app.systemSettings}
            onSettingsUpdated={app.fetchSettings}
            onLogout={app.handleAdminLogout}
            onBackHome={() => {
              app.setView('home');
              app.fetchChallenges();
              app.fetchCompletionChallenges();
            }}
          />
        )}
      </div>
    );
  }

  if (app.view === 'city') {
    return <CityExplorePage onBack={handleBackFromCity} />;
  }

  return (
    <div
      className={`min-h-screen relative font-sans selection:bg-holyEmerald-500/20 ${app.librarySettings?.darkMode ? 'lib-dark bg-[#151518] text-regalGold-100' : 'bg-slate-50 text-slate-900'}`}
      dir="rtl"
    >
      <div
        className={`absolute inset-0 z-0 pointer-events-none transition-opacity duration-700 ${app.librarySettings?.darkMode ? 'dark-arabesque-overlay opacity-100' : 'bg-islamic-pattern mix-blend-multiply opacity-10'}`}
        style={{
          backgroundImage: `url('${app.librarySettings?.darkMode ? '/islamic_pattern_dark.webp' : '/islamic_pattern.webp'}')`,
          backgroundSize: '400px',
        }}
      />

      <MainLayout>
        <AppRouter />
      </MainLayout>

      <GlobalOverlays />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppContent />
        <AppDialogHost />
      </AppProvider>
    </ErrorBoundary>
  );
}
