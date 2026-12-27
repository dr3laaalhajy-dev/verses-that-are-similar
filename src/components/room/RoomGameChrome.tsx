import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Settings, X, LogOut, Trash2, Clock } from 'lucide-react';
import { LiveReactionsOverlay } from '../LiveReactionsOverlay';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { useBackLayer } from '../../lib/backLayers';

/**
 * Pieces of the full-screen group game (ChallengeGamePage's room view), shared with "من أنا؟"
 * (WhoAmIGame): the settings menu (withdraw / cancel room), a player avatar with its answer
 * badge, and the dark bottom bar with the players and the reactions (chat) button.
 * Display only: the actions are the callers' own.
 */

/** Gear button + menu: "الانسحاب من التحدي", and for the host "إلغاء الغرفة وإنهاؤها". */
export function RoomSettingsMenu({
  isHost,
  onResign,
  onCancelRoom,
  defaultOpen = false,
}: {
  isHost: boolean;
  onResign: () => void;
  onCancelRoom?: () => void;
  /** Starts open (tests / previews only). */
  defaultOpen?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  useBackLayer(isOpen, () => setIsOpen(false));
  return (
  <div className="relative">
    <button
      type="button"
      onClick={() => setIsOpen(prev => !prev)}
      className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center text-slate-300 border border-white/10 transition-all cursor-pointer"
      title="خيارات وإعدادات الغرفة"
      aria-label="خيارات وإعدادات الغرفة"
    >
      <Settings className="w-4 h-4 text-slate-200" />
    </button>

    {/* Settings Dropdown Popover */}
    <AnimatePresence>
      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: -5 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: -5 }}
            className="absolute right-0 top-10 z-50 w-52 p-2 rounded-2xl bg-emerald-950/95 backdrop-blur-xl border border-white/20 shadow-2xl flex flex-col gap-1.5"
          >
            <div className="flex items-center justify-between px-2 py-1 border-b border-white/10 text-xs font-black text-slate-300">
              <span>خيارات التحدي</span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Resign Option */}
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onResign();
              }}
              className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-300 hover:bg-rose-500/20 active:scale-95 transition-all text-right cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-rose-400" />
              <span>الانسحاب من التحدي</span>
            </button>

            {/* Cancel Room Option (Leader/Host only) */}
            {isHost && onCancelRoom && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onCancelRoom?.();
                }}
                className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-red-400 hover:bg-red-500/20 active:scale-95 transition-all text-right cursor-pointer"
              >
                <Trash2 className="w-4 h-4 text-red-500" />
                <span>إلغاء الغرفة وإنهاؤها</span>
              </button>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  </div>
  );
}

export interface RoomPlayerAvatarProps {
  /** Display name (first letter in the circle, short name under it). */
  name?: string;
  isMe: boolean;
  isWithdrawn: boolean;
  /** Sent an answer to the current question. */
  hasAns: boolean;
  /** The answer is correct (only meaningful when the result may be shown). */
  isAnsCorrect: boolean;
  isAway: boolean;
  /**
   * Answered, but the result is not shown yet ("من أنا؟" before the reveal): a neutral "أجاب"
   * badge instead of ✓ / ✕. Default false: the room challenge looks exactly as before.
   */
  resultHidden?: boolean;
  /** Preset picture (public/avatars); none = the first letter. */
  avatarId?: string | null;
}

/** One player in the bottom bar: initial, ring for "me", corner badge ✓ / ✕ / a clock. */
export function RoomPlayerAvatar({ name, isMe, isWithdrawn, hasAns, isAnsCorrect, isAway, resultHidden = false, avatarId = null }: RoomPlayerAvatarProps) {
  return (
    <div
      className="relative flex flex-col items-center shrink-0"
      title={`${name}${isMe ? ' (أنت)' : ''}${isWithdrawn ? ' (منسحب)' : ''}${isAway ? ' (غائب)' : ''}${hasAns && resultHidden ? ' (أجاب)' : ''}`}
      data-answered={hasAns ? 'true' : 'false'}
    >
      <div
        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center font-black text-xs border relative transition-all ${
          isMe ? 'ring-2 ring-emerald-400 border-white' : 'border-white/20'
        } ${
          isWithdrawn
            ? 'bg-slate-800 text-slate-500 opacity-60'
            : hasAns && resultHidden
            ? 'bg-sky-600 text-white shadow-xs'
            : isAnsCorrect
            ? 'bg-emerald-600 text-white shadow-xs'
            : hasAns
            ? 'bg-rose-600 text-white shadow-xs'
            : 'bg-slate-700 text-slate-200'
        }`}
      >
        <span className={avatarId ? 'absolute inset-0 rounded-full overflow-hidden' : ''}>
          <PlayerAvatar avatarId={avatarId} name={name} upper={false} className={avatarId && isWithdrawn ? 'grayscale' : ''} />
        </span>

        {/* Status Badge in corner */}
        <span
          className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-black border border-slate-900 ${
            isWithdrawn
              ? 'bg-slate-600 text-white'
              : hasAns && resultHidden
              ? 'bg-sky-300 text-slate-900'
              : isAnsCorrect
              ? 'bg-emerald-400 text-slate-900'
              : hasAns
              ? 'bg-rose-500 text-white'
              : 'bg-amber-400 text-slate-900 animate-pulse'
          }`}
        >
          {isWithdrawn ? '✕' : hasAns && resultHidden ? '✓' : isAnsCorrect ? '✓' : hasAns ? '✕' : <Clock className="w-2.5 h-2.5" aria-hidden="true" />}
        </span>
      </div>
      <span className="text-[9px] text-slate-300 max-w-[42px] truncate mt-0.5 leading-none">
        {name || 'لاعب'}
      </span>
      {isAway && (
        <span className="text-[8px] font-black text-amber-300 leading-none mt-0.5">غائب</span>
      )}
    </div>

  );
}

/** Dark bottom bar: the players' avatars (children) and the reactions / chat button. */
export function RoomBottomBar({
  children,
  roomId,
  playerId,
  playerName,
  incomingReaction,
}: {
  children: React.ReactNode;
  roomId: string;
  playerId?: string;
  playerName?: string;
  incomingReaction?: any;
}) {
  return (
    <footer className="shrink-0 w-full px-3 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center justify-between border-t border-white/15 bg-emerald-950/50 backdrop-blur-md relative z-30">
      {/* Horizontal Avatars Row for Players */}
      <div className="flex items-center gap-2 overflow-x-auto py-1 px-1 no-scrollbar max-w-[calc(100%-3.5rem)]">
        {children}
      </div>

      {/* Reactions FAB Button */}
      <LiveReactionsOverlay
        roomId={roomId}
        playerId={playerId}
        playerName={playerName}
        incomingReaction={incomingReaction}
        variant="fab"
        showBar={true}
        align="left"
      />
    </footer>
  );
}
