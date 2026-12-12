/**
 * Settings, "اللاعبون المحظورون": the players this player blocked, each with "إلغاء الحظر".
 * The list lives in AppContext (blockedPlayers); it is read again when the page opens.
 */
import React, { useEffect, useState } from 'react';
import { Ban, Loader2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { atUsername, unblockPlayer, type BlockedPlayer } from '../../lib/playerBlocks';

export const BLOCKED_EMPTY_TEXT = 'لا يوجد لاعبون محظورون';

export function BlockedPlayersList({
  players,
  loading,
  busyId,
  error,
  onUnblock,
}: {
  players: ReadonlyArray<BlockedPlayer>;
  loading: boolean;
  busyId: number | null;
  error: string | null;
  onUnblock: (p: BlockedPlayer) => void;
}) {
  if (loading && players.length === 0) {
    return (
      <div className="py-8 flex items-center justify-center text-[#78716c]" data-blocked-loading>
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }
  return (
    <div data-blocked-list>
      {error && <p className="px-3.5 pt-3 text-xs text-[#b91c1c]" data-blocked-error>{error}</p>}
      {players.length === 0 ? (
        <div className="py-8 px-4 text-center" data-blocked-empty>
          <span className="w-11 h-11 rounded-full bg-[#f5f5f4] text-[#a8a29e] flex items-center justify-center mx-auto mb-2">
            <Ban className="w-5 h-5" />
          </span>
          <p className="text-sm text-[#57534e]">{BLOCKED_EMPTY_TEXT}</p>
        </div>
      ) : (
        players.map((p) => (
          <div key={p.id} data-blocked-row={p.id} className="flex items-center gap-3 px-3.5 py-3 border-b-[0.5px] border-[#efeae0] last:border-b-0">
            <span className="w-[34px] h-[34px] rounded-[10px] bg-[#fee2e2] text-[#b91c1c] flex items-center justify-center shrink-0">
              <Ban className="w-[18px] h-[18px]" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] text-[#1c1917] truncate">{p.name || atUsername(p.username) || 'لاعب'}</span>
              {p.username && <span className="block text-xs text-[#78716c] truncate" dir="ltr">{atUsername(p.username)}</span>}
            </span>
            <button
              type="button"
              data-unblock={p.id}
              onClick={() => onUnblock(p)}
              disabled={busyId !== null}
              className="shrink-0 px-3 py-2 rounded-xl border-[0.5px] border-[#e7e0cc] bg-[#faf8f2] text-xs text-[#065f46] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busyId === p.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>إلغاء الحظر</span>
            </button>
          </div>
        ))
      )}
    </div>
  );
}

export default function BlockedPlayersPage() {
  const app = useApp();
  const players: BlockedPlayer[] = app?.blockedPlayers || [];
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Read once when the page opens (no dependency on the list itself: no request loop).
  useEffect(() => {
    let alive = true;
    Promise.resolve(app?.refreshBlockedPlayers?.()).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onUnblock = async (p: BlockedPlayer) => {
    setBusyId(p.id);
    setError(null);
    const r = await unblockPlayer(p.id);
    setBusyId(null);
    if (!r.ok) { setError(r.message); return; }
    app?.setBlockedPlayers?.((prev: BlockedPlayer[]) => prev.filter((b) => b.id !== p.id));
  };

  return <BlockedPlayersList players={players} loading={loading} busyId={busyId} error={error} onUnblock={onUnblock} />;
}
