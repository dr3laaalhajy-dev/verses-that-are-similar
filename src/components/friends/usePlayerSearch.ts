import { useRef, useState } from 'react';
import { toast } from '../../contexts/AppContext';

export interface SearchingPlayer {
  id?: number;
  name?: string | null;
  username?: string | null;
  uniquePlayerId?: string | null;
}

/** How /api/friends knows the player who asks. */
export const viewerKey = (player: SearchingPlayer | null) =>
  player ? String(player.uniquePlayerId || player.username || player.name || player.id || '') : '';

/** Asks a player to be friends. ACCEPTED when they had asked first. */
export async function sendFriendRequest(player: SearchingPlayer, target: any): Promise<{ status: string } | { error: string }> {
  try {
    const res = await fetch('/api/friends', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'send-request',
        requesterId: player.uniquePlayerId || player.username || player.name,
        targetId: target.uniquePlayerId || target.username || target.name || target.id
      })
    });
    const data = await res.json().catch(() => null);
    return res.ok ? { status: data?.status || 'PENDING_SENT' } : { error: data?.error || 'تعذر إرسال طلب الصداقة' };
  } catch (e) {
    console.error('Error sending friend request:', e);
    return { error: 'تعذر إرسال طلب الصداقة' };
  }
}

/** The search for players by name or id, and the friend request to one found: the friends window and the chats. */
export function usePlayerSearch(currentPlayer: SearchingPlayer | null, onAnswered: () => void) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [sendingId, setSendingId] = useState<string | number | null>(null);
  /** What became of each request sent from here, by player: PENDING_SENT, or ACCEPTED when they had asked first. */
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // An answer to what was written before does not replace a newer one
  const asked = useRef(0);

  const handleSearch = async (queryText: string) => {
    const turn = ++asked.current;
    setSearchQuery(queryText);
    const trimmed = queryText.trim();
    if (!trimmed) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    try {
      const viewerParam = currentPlayer?.uniquePlayerId || currentPlayer?.username || currentPlayer?.name || '';
      const res = await fetch(`/api/friends?action=search&q=${encodeURIComponent(trimmed)}&viewerId=${encodeURIComponent(String(viewerParam))}`);
      if (res.ok) {
        const data = await res.json();
        if (turn === asked.current) setSearchResults(data.results || []);
      }
    } catch (e) {
      console.error('Error searching players:', e);
    } finally {
      if (turn === asked.current) setIsSearching(false);
    }
  };

  const handleSendRequest = async (target: any) => {
    if (!currentPlayer) return;
    setSendingId(target.id);
    const said = await sendFriendRequest(currentPlayer, target);
    if ('error' in said) toast.error(said.error);
    else {
      setAnswers(prev => ({ ...prev, [target.id]: said.status }));
      // Optimistically update the button state
      setSearchResults(prev => prev.map(p => p.id === target.id ? { ...p, status: said.status } : p));
    }
    setSendingId(null);
    onAnswered();
  };

  return { searchQuery, searchResults, isSearching, sendingId, answers, handleSearch, handleSendRequest };
}
