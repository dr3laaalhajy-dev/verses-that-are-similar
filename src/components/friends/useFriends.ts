import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { friendsRealtimeService } from '../../services/friendsRealtimeService';
import { shouldBroadcastPresence } from '../../lib/userPreferences';
import { viewerKey, type SearchingPlayer } from './usePlayerSearch';

/** Accepts or declines a friend request. Returns null, or the words to show when it could not. */
export async function respondToRequest(player: SearchingPlayer | null, request: any, response: 'ACCEPT' | 'DECLINE'): Promise<string | null> {
  try {
    const res = await fetch('/api/friends', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'respond-request',
        viewerId: player?.uniquePlayerId || player?.username || player?.name,
        friendshipId: request.friendshipId,
        requesterId: request.id,
        response
      })
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.error || 'تعذر تنفيذ الطلب';
  } catch (e) {
    console.error('Error responding to friend request:', e);
    return 'تعذر تنفيذ الطلب';
  }
}

/** The friends and the requests of the player, for the screens of the chat. Read when a screen opens, and again when something may have changed. */
export function useFriends() {
  const app = useApp();
  const viewer: SearchingPlayer = { id: app.playerId, name: app.playerName, username: app.playerUsername, uniquePlayerId: app.uniquePlayerId };
  const key = viewerKey(viewer);
  const [friends, setFriends] = useState<any[]>([]);
  const [incoming, setIncoming] = useState<any[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [, setPresence] = useState(0);

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/friends?action=list&viewerId=${encodeURIComponent(key)}`);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const requests = data.incomingRequests || [];
      setFriends(data.friends || []);
      setIncoming(requests);
      setStatus('ready');
      app.setPendingFriendRequestsCount?.(requests.length);
    } catch {
      setStatus((was) => (was === 'ready' ? was : 'error'));
    }
  }, [key]);
  const retry = () => { setStatus('loading'); void reload(); };

  // The app already follows the number of requests (MainLayout.tsx): a new one is read here too
  useEffect(() => { void reload(); }, [reload, app.pendingFriendRequestsCount]);

  // Back from a player's profile: added, removed, answered or blocked there
  const profileOpen = Boolean(app.selectedProfilePlayer);
  const wasOpen = useRef(profileOpen);
  useEffect(() => {
    if (wasOpen.current && !profileOpen) void reload();
    wasOpen.current = profileOpen;
  }, [profileOpen]);

  useEffect(() => friendsRealtimeService.onPresenceChange(() => setPresence((n) => n + 1)), []);
  /** undefined: not to be shown, because the player hides their own. */
  const isOnline = (player: any): boolean | undefined =>
    shouldBroadcastPresence(app.librarySettings) ? !player.hideOnlineStatus && friendsRealtimeService.isPlayerOnline(player) : undefined;

  return { viewer, friends, incoming, status, reload, retry, isOnline };
}
