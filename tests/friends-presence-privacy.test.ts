/**
 * Friends presence & mutual privacy verification:
 *   1) FriendsRealtimeService.stopPresence() clears cached online identities & notifies listeners
 *   2) FriendsModal displays green "متصل" and red "غير متصل" when visible, and hides all status when disabled
 *   3) GroupWaitingPage hides online friend invite list when showOnlineStatus is disabled
 *   4) SettingsView prompts a confirmation modal when turning OFF showOnlineStatus, warning about room invites & always appearing offline
 *
 * Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/friends-presence-privacy.test.ts
 */
import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const root = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('FriendsRealtimeService presence shutdown', () => {
  test('stopPresence clears cached online identities and notifies listeners', async () => {
    const mockChannel = {
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
      untrack() {
        return Promise.resolve('ok');
      },
    };
    mock.module('../src/services/supabase', {
      namedExports: {
        supabase: {
          channel: () => mockChannel,
          removeChannel: () => Promise.resolve('ok'),
        },
      },
    });

    const { FriendsRealtimeService } = await import('../src/services/friendsRealtimeService');
    const svc = new FriendsRealtimeService();

    // Seed presence internally as if players were synced before hiding
    (svc as any).onlineIdentities = new Set(['mt-101', 'ali_user', 'علي']);
    assert.equal(svc.isPlayerOnline({ uniquePlayerId: 'MT-101' }), true);

    let lastObservedSize = -1;
    const unsub = svc.onPresenceChange((keys) => {
      lastObservedSize = keys.size;
    });
    assert.equal(lastObservedSize, 3);

    svc.stopPresence();

    assert.equal(lastObservedSize, 0);
    assert.equal(svc.isPlayerOnline({ uniquePlayerId: 'MT-101' }), false);
    assert.equal(svc.isPlayerOnline({ username: 'ali_user' }), false);
    unsub();
  });
});

describe('FriendsModal & GroupWaitingPage mutual presence UI', () => {
  test('FriendsModal renders hidden-status banner when showOnlineStatus is false and hides status indicators', async () => {
    let mockShowOnline = false;
    mock.module('../src/contexts/AppContext', {
      namedExports: {
        useApp: () => ({
          librarySettings: { showOnlineStatus: mockShowOnline },
          blockedPlayers: [],
          setPendingFriendRequestsCount: () => {},
        }),
        toast: { error: () => {}, success: () => {} },
      },
    });

    const { FriendsModal } = await import('../src/components/friends/FriendsModal');

    const hiddenHtml = renderToStaticMarkup(
      React.createElement(FriendsModal, {
        isOpen: true,
        onClose: () => {},
        currentPlayer: { id: 1, name: 'أحمد', username: 'ahmad', uniquePlayerId: 'MT-1' },
        onOpenPlayerProfile: () => {},
      }),
    );
    assert.match(hiddenHtml, /data-presence-hidden-banner/);
    assert.match(hiddenHtml, /أنت في وضع «غير متصل»/);

    mockShowOnline = true;
    const visibleHtml = renderToStaticMarkup(
      React.createElement(FriendsModal, {
        isOpen: true,
        onClose: () => {},
        currentPlayer: { id: 1, name: 'أحمد', username: 'ahmad', uniquePlayerId: 'MT-1' },
        onOpenPlayerProfile: () => {},
      }),
    );
    assert.doesNotMatch(visibleHtml, /data-presence-hidden-banner/);
  });

  test('FriendsModal source renders red offline badge/dot when enabled and gates all indicators with canSeePresence', () => {
    const src = read('src/components/friends/FriendsModal.tsx');
    assert.match(src, /const canSeePresence = shouldBroadcastPresence\(app\?\.librarySettings\);/);
    assert.match(src, /if \(!canSeePresence\) return false;/);
    assert.match(src, /if \(!canSeePresence\) return null;/);
    assert.match(src, /data-presence-dot=\{online \? 'online' : 'offline'\}/);
    assert.match(src, /online \? 'bg-emerald-500' : 'bg-\[#dc2626\] dark:bg-rose-500'/);
    assert.match(src, /data-presence-badge="offline"/);
    assert.match(src, /text-\[#b91c1c\] bg-\[#fee2e2\]/);
    assert.match(src, />\s*غير متصل\s*</);
    assert.match(src, /!canSeePresence \? 'التواجد مخفي'/);
  });

  test('GroupWaitingPage gates onlineFriends invite list and empty hint on shouldBroadcastPresence', () => {
    const waiting = read('src/pages/GroupWaitingPage.tsx');
    assert.match(waiting, /const canSeePresence = shouldBroadcastPresence\(app\?\.librarySettings\);/);
    assert.match(waiting, /if \(!canSeePresence\) return false;/);
    assert.match(waiting, /حالة الاتصال مخفية من الإعدادات/);
  });
});

describe('Settings offline confirmation modal & copy', () => {
  test('SettingsMenu explains mutual hiding & room invites restriction when offline', async () => {
    const { SettingsMenu } = await import('../src/components/Settings/SettingsMenu');
    const makeMarkup = (showOnlineStatus: boolean) =>
      renderToStaticMarkup(
        React.createElement(SettingsMenu, {
          avatarId: null,
          name: 'لاعب',
          username: 'player1',
          uniqueId: 'MT-10',
          idCopied: false,
          onCopyUniqueId: () => {},
          darkMode: false,
          onToggleDarkMode: () => {},
          fontSize: 'medium',
          onChangeFontSize: () => {},
          showDailyAyah: true,
          onToggleDailyAyah: () => {},
          receiveInvites: true,
          onToggleReceiveInvites: () => {},
          showOnlineStatus,
          onToggleShowOnlineStatus: () => {},
          pushGranted: false,
          pushLoading: false,
          pushHint: null,
          showAdminRow: false,
          onBack: () => {},
          onOpenPage: () => {},
          onToggleNotifications: () => {},
          onOpenGuide: () => {},
          onOpenAdmin: () => {},
          onOpenPrivacy: () => {},
          onOpenTerms: () => {},
          onLogout: () => {},
          onDeleteAccount: () => {},
        }),
      );

    const onHtml = makeMarkup(true);
    assert.match(onHtml, /يظهر للأصدقاء أنك متواجد الآن وتتمكن من رؤية حالتهم/);

    const offHtml = makeMarkup(false);
    assert.match(offHtml, /تظهر للجميع كغير متصل دائماً — لا تصلك دعوات الغرف ولا ترى حالة الأصدقاء/);
  });

  test('SettingsView opens confirmation modal only when turning off showOnlineStatus and applies on confirm', () => {
    const view = read('src/components/Settings/SettingsView.tsx');
    assert.match(view, /const \[showOfflineConfirmModal, setShowOfflineConfirmModal\] = useState\(false\);/);
    assert.match(
      view,
      /if \(shouldBroadcastPresence\(prefs\)\) \{\s*setShowOfflineConfirmModal\(true\);\s*\} else \{\s*updatePreference\(\{ showOnlineStatus: true \}\);\s*\}/,
    );
    assert.match(view, /data-settings-offline-modal/);
    assert.match(view, /تفعيل وضع «غير متصل»؟/);
    assert.match(view, /ولن يستطيع أصدقاؤك دعوتك إلى الغرف/);
    assert.match(view, /كما لن تتمكن من رؤية حالة اتصالهم/);
    assert.match(view, /data-settings-offline-confirm/);
    assert.match(view, /updatePreference\(\{ showOnlineStatus: false \}\);/);
    assert.match(view, /data-settings-offline-cancel/);
  });
});
