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
  const events: string[] = [];
  let subscribeCb: ((status: string) => Promise<void> | void) | null = null;
  let activeChannels: any[] = [];
  const mockChannel: any = {
    topic: 'realtime:presence:online-players',
    on() {
      return this;
    },
    subscribe(cb: any) {
      subscribeCb = cb;
      return this;
    },
    async track() {
      events.push('track');
      return 'ok';
    },
    async untrack() {
      events.push('untrack');
      return 'ok';
    },
    presenceState() {
      return {};
    },
  };

  mock.module('../src/services/supabase', {
    namedExports: {
      supabase: {
        channel: () => {
          activeChannels = [mockChannel];
          return mockChannel;
        },
        getChannels: () => activeChannels,
        removeChannel: async () => {
          events.push('removeChannel');
          activeChannels = [];
          return 'ok';
        },
      },
    },
  });

  test('stopPresence clears cached online identities and notifies listeners', async () => {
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

  test('startPresence + stopPresence race: awaits untrack before removeChannel and never tracks after stopPresence', async () => {
    events.length = 0;
    subscribeCb = null;
    activeChannels = [];
    const { FriendsRealtimeService } = await import('../src/services/friendsRealtimeService');
    const svc = new FriendsRealtimeService();

    svc.startPresence({ uniquePlayerId: 'MT-55', username: 'omar', name: 'عمر' });
    // Wait a tick so startPresence queue sets channel/subscribeCb, OR disable immediately before SUBSCRIBED fires:
    svc.stopPresence();
    await (svc as any).presenceOpPromise;

    if (subscribeCb) {
      await (subscribeCb as any)('SUBSCRIBED');
    }

    assert.equal(events.includes('track'), false, 'late SUBSCRIBED callback must not call track() after stopPresence()');

    // Now test normal enable -> subscribed -> track -> disable -> untrack before removeChannel
    events.length = 0;
    subscribeCb = null;
    svc.startPresence({ uniquePlayerId: 'MT-55', username: 'omar', name: 'عمر' });
    await (svc as any).presenceOpPromise;
    await (subscribeCb as any)?.('SUBSCRIBED');
    assert.ok(events.includes('track'));

    events.length = 0;
    svc.stopPresence();
    await (svc as any).presenceOpPromise;
    const untrackIdx = events.indexOf('untrack');
    const removeIdx = events.indexOf('removeChannel');
    assert.ok(untrackIdx >= 0 && removeIdx > untrackIdx, `expected untrack before removeChannel, got ${JSON.stringify(events)}`);
  });
});

describe('Server presence opt-out & hideOnlineStatus propagation', () => {
  test('savePlayerPresencePref & getHiddenPresencePlayerIds fall back to system_settings when presence_enabled column missing', async () => {
    mock.module('../api/_lib/supabaseAdmin.js', {
      namedExports: {
        supabaseAdmin: { from: () => ({}) },
      },
    });
    const { savePlayerPresencePref, getHiddenPresencePlayerIds } = await import('../api/_lib/notificationPrefs.ts');
    const settingsRows = new Map<number, any>();
    const fakeDb = {
      from(table: string) {
        if (table === 'player_notification_prefs') {
          return {
            upsert: async () => ({ error: { code: '42703', message: 'column "presence_enabled" does not exist' } }),
            select() {
              return {
                eq: async () => ({ data: null, error: { code: '42703', message: 'column "presence_enabled" does not exist' } }),
              };
            },
          };
        }
        return {
          select() {
            return {
              eq(_col: string, id: number) {
                return {
                  maybeSingle: async () => ({ data: settingsRows.get(id) ?? null, error: null }),
                };
              },
            };
          },
          upsert: async (row: any) => {
            settingsRows.set(Number(row.id), row);
            return { error: null };
          },
        };
      },
    };

    await savePlayerPresencePref(77, false, fakeDb);
    let hidden = await getHiddenPresencePlayerIds(fakeDb);
    assert.equal(hidden.has(77), true);

    await savePlayerPresencePref(77, true, fakeDb);
    hidden = await getHiddenPresencePlayerIds(fakeDb);
    assert.equal(hidden.has(77), false);
  });

  test('FriendsModal & GroupWaitingPage force hideOnlineStatus friends offline even if presence cache had them', () => {
    const modal = read('src/components/friends/FriendsModal.tsx');
    const waiting = read('src/pages/GroupWaitingPage.tsx');
    const friendsApi = read('api/friends.ts');

    assert.match(friendsApi, /hideOnlineStatus: hiddenPresenceIds\.has/);
    assert.match(modal, /if \(!canSeePresence \|\| player\?\.hideOnlineStatus\) return false;/);
    assert.match(modal, /const isOnline = !f\.hideOnlineStatus && friendsRealtimeService\.isPlayerOnline\(f\);/);
    assert.match(waiting, /if \(!canSeePresence \|\| f\?\.hideOnlineStatus\) return false;/);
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
    assert.match(src, /if \(!canSeePresence \|\| player\?\.hideOnlineStatus\) return false;/);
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
    assert.match(waiting, /if \(!canSeePresence \|\| f\?\.hideOnlineStatus\) return false;/);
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
