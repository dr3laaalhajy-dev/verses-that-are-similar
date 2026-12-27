import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Swords, X, Play, Clock, Loader2, AlertCircle } from 'lucide-react';
import { inviteSender, rememberDnd } from '../../lib/inviteDnd';
import { friendsRealtimeService, type RoomInvitePayload } from '../../services/friendsRealtimeService';
import { useBackLayer } from '../../lib/backLayers';

export interface RoomInviteModalProps {
  invite: RoomInvitePayload | null;
  onAccept: (roomOrInvite: any) => void;
  onDecline: () => void;
  currentPlayer?: {
    id?: number;
    name?: string | null;
    username?: string | null;
    uniquePlayerId?: string | null;
  } | null;
}

export const RoomInviteModal: React.FC<RoomInviteModalProps> = ({
  invite,
  onAccept,
  onDecline,
  currentPlayer
}) => {
  const [isJoining, setIsJoining] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(10);
  const [doNotDisturb, setDoNotDisturb] = useState(false);
  const hasRespondedRef = useRef(false);
  const declineRef = useRef<() => void>(() => {});
  useBackLayer(Boolean(invite), () => declineRef.current());

  // Body scroll lock when invite modal is displayed
  useEffect(() => {
    if (invite) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [invite]);

  // Requirement 1: 10-second timeout timer.
  // When 10s elapses without action, dismiss modal and send socket event 'invite_ignored' to the sender.
  useEffect(() => {
    if (!invite) return;
    setTimeLeft(10);
    setErrorMessage(null);  // Clear any previous error when a new invite arrives
    setDoNotDisturb(false);
    hasRespondedRef.current = false;

    const interval = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          if (!hasRespondedRef.current) {
            hasRespondedRef.current = true;
            handleTimeout();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [invite?.roomId, invite?.timestamp]);

  if (!invite) return null;

  const getSenderTarget = () => {
    return invite.senderTarget || invite.hostUsername || invite.hostName;
  };

  const getMyFriendId = () => {
    return currentPlayer?.id || currentPlayer?.uniquePlayerId || currentPlayer?.username || currentPlayer?.name || '';
  };

  const handleTimeout = async () => {
    const senderTarget = getSenderTarget();
    if (senderTarget) {
      friendsRealtimeService.sendInviteResponse(senderTarget, 'invite_ignored', {
        roomId: invite.roomId,
        friendId: getMyFriendId(),
        friendName: currentPlayer?.name || undefined
      }).catch(err => console.warn('Failed to send invite_ignored event:', err));
    }
    onDecline();
  };

  const handleDeclineClick = async () => {
    if (hasRespondedRef.current) return;
    hasRespondedRef.current = true;

    // Requirement 2: Declined event sent when user clicks 'إلغاء'
    const senderTarget = getSenderTarget();
    const senderId = (invite as any).senderId || (invite as any).hostId || senderTarget;
    const receiverId = getMyFriendId();

    if (senderTarget) {
      friendsRealtimeService.sendInviteResponse(senderTarget, 'invite_declined', {
        roomId: invite.roomId,
        friendId: receiverId,
        friendName: currentPlayer?.name || undefined,
        senderId: senderId,
        doNotDisturb: doNotDisturb,
        action: 'declined'
      }).catch(err => console.warn('Failed to send invite_declined event:', err));
    }

    // Backend enforcement: persist DND cooldown if selected
    if (doNotDisturb) {
      rememberDnd('from', receiverId, inviteSender(invite));
      fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'dnd-cooldown',
          senderId: String(senderId),
          receiverId: String(receiverId),
          durationSeconds: 300
        })
      }).catch(() => {});
    }

    onDecline();
  };

  declineRef.current = () => { void handleDeclineClick(); };

  const handleAcceptInviteClick = async () => {
    if (hasRespondedRef.current) return;
    hasRespondedRef.current = true;

    setIsJoining(true);
    setErrorMessage(null);

    // Requirement 3: Send 'invite_accepted' event to the sender
    const senderTarget = getSenderTarget();
    if (senderTarget) {
      friendsRealtimeService.sendInviteResponse(senderTarget, 'invite_accepted', {
        roomId: invite.roomId,
        friendId: getMyFriendId(),
        friendName: currentPlayer?.name || undefined
      }).catch(err => console.warn('Failed to send invite_accepted event:', err));
    }

    try {
      const pId = currentPlayer?.uniquePlayerId || currentPlayer?.username || currentPlayer?.name || localStorage.getItem('quran_unique_player_id') || localStorage.getItem('quran_player_username') || localStorage.getItem('quran_player_name') || '';
      const pName = currentPlayer?.name || localStorage.getItem('quran_player_name') || 'متسابق جديد';

      const res = await fetch('/api/1v1', {
        method: 'POST',
        credentials: 'include',
        // No Authorization here, not even an admin's: installApiFetch adds the player's own token.
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          roomId: invite.roomId,
          id: invite.roomId,
          player2Id: pId,
          playerName: pName,
          password: invite.password,
          isInvite: true,
          invitedUserId: pId
        })
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 403) {
          throw new Error('غير مصرح لك بالدخول أو الدعوة غير صالحة');
        } else if (res.status === 404) {
          throw new Error('الغرفة غير موجودة');
        } else {
          throw new Error(data.message || data.error || 'تعذر الانضمام للغرفة');
        }
      }

      const acceptedRoom = data.room || data;
      if (acceptedRoom && senderTarget) {
        (acceptedRoom as any).senderTarget = senderTarget;
      }
      onAccept(acceptedRoom);
    } catch (err: any) {
      console.error('Error joining invited room:', err);
      hasRespondedRef.current = false;
      if (err?.message === 'Failed to fetch') {
        setErrorMessage('تعذر الاتصال بالخادم، يرجى التحقق من اتصال الإنترنت');
      } else {
        setErrorMessage(err?.message || 'غير مصرح لك بالدخول أو الدعوة غير صالحة');
      }
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs overflow-y-auto" dir="rtl">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          className="relative w-full max-w-sm max-h-[90dvh] overflow-y-auto bg-white dark:bg-obsidian-900 rounded-[20px] shadow-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 text-center p-5 space-y-4 text-[#1c1917] dark:text-regalGold-100"
        >
          {/* Pastel Icon Badge */}
          <div className="relative mx-auto w-14 h-14 flex items-center justify-center">
            <div className="w-14 h-14 rounded-[16px] bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-400/25 text-[#92400e] dark:text-amber-300 flex items-center justify-center">
              <Swords className="w-7 h-7" aria-hidden="true" />
            </div>
          </div>

          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300">
              <Swords className="w-3 h-3" aria-hidden="true" />
              <span>دعوة لتحدٍ مباشر</span>
            </span>
            <h3 className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-regalGold-100 pt-1 text-balance">
              اللاعب <span className="text-[#064e3b] dark:text-holyEmerald-400">{invite.hostName}</span> يدعوك لتحدٍ جماعي
            </h3>
            <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">
              {invite.roomName || 'غرفة التنافس القرآني'}
            </p>
          </div>

          {/* 10-Second Countdown Bar */}
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/80 px-0.5">
              <span>مهلة الرد:</span>
              <span className="font-mono font-bold text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-500/15 px-2 py-0.5 rounded-md flex items-center gap-1 tabular-nums">
                <Clock className="w-3 h-3" aria-hidden="true" />
                <span>{timeLeft} ثوانٍ</span>
              </span>
            </div>
            <div className="w-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/15 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#064e3b] dark:bg-holyEmerald-500 h-full transition-all duration-1000 ease-linear rounded-full"
                style={{ width: `${Math.max(0, (timeLeft / 10) * 100)}%` }}
              />
            </div>
          </div>

          {/* Room Details */}
          <div className="bg-[#faf8f2] dark:bg-obsidian-850 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15 text-xs">
            <div className="px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-[#78716c] dark:text-regalGold-300/75">نوع التحدي</span>
              <span className="font-bold text-[#1c1917] dark:text-regalGold-100">
                {invite.gameMode === 'COMPLETION' ? 'إكمال الآيات' : invite.gameMode === 'SURAH' ? 'تحدي السور' : 'المتشابهات القرآنية'}
              </span>
            </div>
            {invite.roomCode && (
              <div className="px-3.5 py-2.5 flex items-center justify-between">
                <span className="text-[#78716c] dark:text-regalGold-300/75">رمز الغرفة</span>
                <span className="font-mono font-bold text-[#92400e] dark:text-amber-300 tabular-nums">
                  {invite.roomCode}
                </span>
              </div>
            )}
          </div>

          {/* Error message banner if join fails */}
          {errorMessage && (
            <div className="p-2.5 bg-[#fee2e2] dark:bg-rose-500/15 border-[0.5px] border-[#fecaca] dark:border-rose-500/25 rounded-[12px] text-[#b91c1c] dark:text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Do Not Disturb Checkbox */}
          <label className="flex items-center justify-center gap-2 py-1 cursor-pointer select-none text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75 hover:text-[#1c1917] dark:hover:text-regalGold-100 transition-colors">
            <input
              type="checkbox"
              checked={doNotDisturb}
              onChange={(e) => setDoNotDisturb(e.target.checked)}
              className="w-4 h-4 rounded accent-[#064e3b] border-[#e7e0cc] cursor-pointer"
            />
            <span>عدم استقبال دعوات من هذا اللاعب لمدة 5 دقائق</span>
          </label>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={handleAcceptInviteClick}
              disabled={isJoining}
              className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-700 text-white rounded-[12px] text-xs sm:text-sm font-bold transition-colors active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isJoining ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isJoining ? 'جاري الانضمام...' : 'قبول التحدي'}</span>
            </button>

            <button
              type="button"
              onClick={handleDeclineClick}
              disabled={isJoining}
              className="py-2.5 px-4 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 rounded-[12px] text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>إلغاء</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default RoomInviteModal;
