import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageCircle, Hourglass, Leaf, BookOpen, Heart, Moon, Sparkles, type LucideIcon } from 'lucide-react';
import { supabase } from '../services/supabase';
import { useApp } from '../contexts/AppContext';
import { isBlockedPlayer, type BlockedPlayer } from '../lib/playerBlocks';
import { useBackLayer } from '../lib/backLayers';

export type ReactionType = 'hurry' | 'forgive' | 'knowledge' | 'royal' | 'crescent' | 'spirit';

/**
 * The sign saved and sent with a reaction (the "emoji" column): other devices, older versions included,
 * read it, so it stays as it was. It is never shown: the screen shows REACTION_ICONS.
 */
const SIGN: Record<ReactionType, string> = {
  hurry: '\u23F3',
  forgive: '\u{1F342}',
  knowledge: '\u{1F4D6}',
  royal: '\u{1F90D}',
  crescent: '\u{1F319}',
  spirit: '\u{1F4AB}',
};

const REACTION_ICONS: Record<ReactionType, LucideIcon> = {
  hurry: Hourglass,
  forgive: Leaf,
  knowledge: BookOpen,
  royal: Heart,
  crescent: Moon,
  spirit: Sparkles,
};

/** The icon of a reaction, in the size of the text around it. */
const ReactionIcon: React.FC<{ type: ReactionType; className?: string }> = ({ type, className = '' }) => {
  const Icon = REACTION_ICONS[type];
  return <Icon className={`w-[1em] h-[1em] ${className}`} aria-hidden="true" />;
};

export interface FloatingReactionInstance {
  id: string;
  type: ReactionType;
  textLine1: string;
  textLine2: string;
  senderName: string;
  startX: number; // percentage (20% to 80%)
  icon?: string;
}

export interface ReactionActionDef {
  id: string;
  type: ReactionType;
  title: string;
  textLine1: string;
  textLine2: string;
  icon: string;
  color: string;
  badgeBg: string;
}

export const REACTION_ACTIONS: ReactionActionDef[] = [
  // 1. استعجال (أسرع بارك الله فيك)
  {
    id: 'act_hurry',
    type: 'hurry',
    title: 'أسرع بارك الله فيك',
    textLine1: 'أسرع',
    textLine2: 'بارك الله فيك',
    icon: SIGN.hurry,
    color: '#ef4444',
    badgeBg: 'bg-red-500/10 text-red-300 border-red-500/40 hover:bg-red-500/20'
  },
  // 2. مواساة / عتاب لطيف (سامحك الله)
  {
    id: 'act_forgive',
    type: 'forgive',
    title: 'سامحك الله',
    textLine1: 'سامحك',
    textLine2: 'الله',
    icon: SIGN.forgive,
    color: '#94a3b8',
    badgeBg: 'bg-slate-500/15 text-slate-300 border-slate-500/40 hover:bg-slate-500/25'
  },
  // 3. تشجيع علمي (زادك الله علماً)
  {
    id: 'act_knowledge',
    type: 'knowledge',
    title: 'زادك الله علماً',
    textLine1: 'زادك الله',
    textLine2: 'علماً',
    icon: SIGN.knowledge,
    color: '#38bdf8',
    badgeBg: 'bg-sky-500/10 text-sky-300 border-sky-400/40 hover:bg-sky-500/20'
  },
  // 4. الظهور الملكي الذهبي (ما شاء الله تبارك الله)
  {
    id: 'act_royal',
    type: 'royal',
    title: 'ما شاء الله تبارك الله',
    textLine1: 'ما شاء الله',
    textLine2: 'تبارك الله',
    icon: SIGN.royal,
    color: '#D4AF37',
    badgeBg: 'bg-amber-500/10 text-amber-300 border-amber-400/40 hover:bg-amber-500/20'
  },
  // 5. صعود الهلال المضيء (أحسن الله إليك)
  {
    id: 'act_crescent',
    type: 'crescent',
    title: 'أحسن الله إليك',
    textLine1: 'أحسن الله',
    textLine2: 'إليك',
    icon: SIGN.crescent,
    color: '#10b981',
    badgeBg: 'bg-emerald-500/10 text-emerald-300 border-emerald-400/40 hover:bg-emerald-500/20'
  },
  // 6. النبض الروحاني (جزاك الله خيراً)
  {
    id: 'act_spirit',
    type: 'spirit',
    title: 'جزاك الله خيراً',
    textLine1: 'جزاك الله',
    textLine2: 'خيراً',
    icon: SIGN.spirit,
    color: '#06b6d4',
    badgeBg: 'bg-cyan-500/10 text-cyan-300 border-cyan-400/40 hover:bg-cyan-500/20'
  }
];

export function getReactionDetails(rawTypeOrEmoji?: string, customLine1?: string, customLine2?: string) {
  const val = String(rawTypeOrEmoji || '').trim().toLowerCase();

  if (val === 'hurry' || val === SIGN.hurry || val.includes('أسرع') || val.includes('اسرع')) {
    return {
      type: 'hurry' as ReactionType,
      textLine1: customLine1 || 'أسرع',
      textLine2: customLine2 || 'بارك الله فيك',
      icon: SIGN.hurry,
      color: '#ef4444'
    };
  }
  if (val === 'forgive' || val === SIGN.forgive || val.includes('سامحك')) {
    return {
      type: 'forgive' as ReactionType,
      textLine1: customLine1 || 'سامحك',
      textLine2: customLine2 || 'الله',
      icon: SIGN.forgive,
      color: '#94a3b8'
    };
  }
  if (val === 'knowledge' || val === SIGN.knowledge || val.includes('زادك') || val.includes('علم')) {
    return {
      type: 'knowledge' as ReactionType,
      textLine1: customLine1 || 'زادك الله',
      textLine2: customLine2 || 'علماً',
      icon: SIGN.knowledge,
      color: '#38bdf8'
    };
  }
  if (val === 'crescent' || val === SIGN.crescent || val.includes('أحسن') || val.includes('احسن')) {
    return {
      type: 'crescent' as ReactionType,
      textLine1: customLine1 || 'أحسن الله',
      textLine2: customLine2 || 'إليك',
      icon: SIGN.crescent,
      color: '#10b981'
    };
  }
  if (val === 'spirit' || val === SIGN.spirit || val.includes('جزاك')) {
    return {
      type: 'spirit' as ReactionType,
      textLine1: customLine1 || 'جزاك الله',
      textLine2: customLine2 || 'خيراً',
      icon: SIGN.spirit,
      color: '#06b6d4'
    };
  }
  // Default to royal (ما شاء الله تبارك الله)
  return {
    type: 'royal' as ReactionType,
    textLine1: customLine1 || 'ما شاء الله',
    textLine2: customLine2 || 'تبارك الله',
    icon: SIGN.royal,
    color: '#D4AF37'
  };
}

interface LiveReactionsOverlayProps {
  roomId?: string | null;
  playerId?: string | null;
  playerName?: string | null;
  incomingReaction?: {
    type?: ReactionType;
    reactionType?: string;
    emoji?: string;
    textLine1?: string;
    textLine2?: string;
    senderName?: string;
    senderId?: string;
    timestamp?: number;
  } | null;
  onSendReaction?: (payload: any) => void;
  showBar?: boolean;
  variant?: 'bar' | 'fab';
  align?: 'left' | 'right';
}

export const LiveReactionsOverlay: React.FC<LiveReactionsOverlayProps> = ({
  roomId,
  playerId,
  playerName,
  incomingReaction,
  onSendReaction,
  showBar = true,
  variant = 'bar',
  align
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  // Reactions from a player this player blocked are not shown (read through a ref: the
  // subscription below is not restarted when the list changes).
  const app = useApp();
  const blockedRef = useRef<BlockedPlayer[]>([]);
  blockedRef.current = app?.blockedPlayers || [];
  const [floatingReactions, setFloatingReactions] = useState<FloatingReactionInstance[]>([]);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [isPopoverOpen, setIsPopoverOpen] = useState<boolean>(false);
  useBackLayer(isPopoverOpen, () => setIsPopoverOpen(false));
  const [computedAlign, setComputedAlign] = useState<'left' | 'right'>(align || 'left');

  useEffect(() => {
    if (align) {
      setComputedAlign(align);
      return;
    }
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setComputedAlign(rect.left < window.innerWidth / 2 ? 'left' : 'right');
    }
  }, [align, isPopoverOpen]);

  const effectiveAlign = align || computedAlign;

  // 2. تعديل مكون الاستماع: Realtime Channels الخاصة بـ Supabase
  useEffect(() => {
    if (!roomId) {
      console.warn('[Supabase Live Reactions] roomId مفقود، تم تخطي الاشتراك.');
      return;
    }

    console.log(`[Supabase Live Reactions] بدء الاستماع على القناة اللحظية room_${roomId}...`);

    const channelName = `room_${roomId}`;
    const existingChannel = supabase.getChannels().find(ch => ch.topic === `realtime:${channelName}`);
    if (existingChannel) {
      try {
        supabase.removeChannel(existingChannel);
      } catch (_) {}
    }

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'reactions', filter: `room_id=eq.${roomId}` },
        (payload) => {
          console.log("تم استقبال تفاعل جديد من السيرفر:", payload);
          try {
            const newRecord = payload.new as any;
            if (!newRecord) return;
            // sender_id is the sender's id or username (each page passes its own): match either.
            if (isBlockedPlayer({ id: newRecord.sender_id, username: newRecord.sender_id }, blockedRef.current)) return;

            const rawType = newRecord.reaction_type || newRecord.emoji;
            const details = getReactionDetails(rawType);

            triggerReactionInstance({
              id: newRecord.id || Math.random().toString(36).substring(2, 9) + Date.now(),
              type: details.type,
              textLine1: details.textLine1,
              textLine2: details.textLine2,
              senderName: newRecord.sender_name || 'متسابق',
              icon: newRecord.emoji || details.icon
            });
          } catch (err) {
            console.error("خطأ أثناء معالجة التفاعل الوارد:", err);
          }
        }
      )
      .subscribe((status, err) => {
        console.log("حالة اتصال Supabase Realtime:", status);
        if (err) console.error("خطأ في الاتصال بالقناة:", err);
      });

    return () => {
      console.log(`إلغاء الاشتراك من القناة room_${roomId}`);
      try {
        supabase.removeChannel(channel);
      } catch (_) {}
    };
  }, [roomId]);

  // Cooldown countdown timer (10-second limit between reactions)
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const interval = setInterval(() => {
      setCooldownSeconds(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldownSeconds]);

  // إدارة دورة حياة التفاعل (Cleanup Timeout): حذف التفاعل من الـ State بعد 3000 ملي ثانية
  const triggerReactionInstance = (data: {
    id?: string;
    type: ReactionType;
    textLine1: string;
    textLine2: string;
    senderName: string;
    icon?: string;
  }) => {
    const id = data.id || Math.random().toString(36).substring(2, 9) + Date.now();
    const startX = 20 + Math.random() * 60; // 20% to 80%

    setFloatingReactions(prev => [
      ...prev.slice(-12),
      {
        id,
        type: data.type,
        textLine1: data.textLine1,
        textLine2: data.textLine2,
        senderName: data.senderName,
        startX,
        icon: data.icon
      }
    ]);

    // الاحتفاظ بنفس منطق الـ setTimeout (3 ثوانٍ) لحذف التفاعل من الشاشة
    setTimeout(() => {
      setFloatingReactions(prev => prev.filter(r => r.id !== id));
    }, 3000);
  };

  // 3. تعديل دالة الإرسال: طلب إدخال (Insert) إلى جدول reactions في Supabase
  const handleSendAction = async (action: ReactionActionDef) => {
    if (cooldownSeconds > 0) return;
    setCooldownSeconds(10); // بدء مؤقت التهدئة 10 ثوانٍ

    const mySenderId = String(playerId || playerName || 'web_user');
    const mySenderName = String(playerName || 'أنت');

    const payload = {
      action: 'reaction',
      roomId,
      playerId: mySenderId,
      playerName: mySenderName,
      type: action.type,
      reactionType: action.type,
      emoji: action.icon,
      textLine1: action.textLine1,
      textLine2: action.textLine2,
      timestamp: Date.now()
    };

    if (onSendReaction) onSendReaction(payload);

    // إرسال التفاعل (Insert) إلى جدول reactions في Supabase
    if (roomId) {
      try {
        console.log(`[Supabase Live Reactions] إرسال التفاعل إلى جدول reactions للغرفة ${roomId}:`, {
          reaction_type: action.type,
          emoji: action.icon,
          sender_name: mySenderName
        });

        const { data, error } = await supabase.from('reactions').insert([{
          room_id: roomId,
          reaction_type: action.type,
          emoji: action.icon,
          sender_id: mySenderId,
          sender_name: mySenderName
        }]).select();

        if (error) {
          console.error("خطأ في الإرسال إلى Supabase:", error);
        } else {
          console.log("تم الإرسال بنجاح:", data);
        }
      } catch (err: any) {
        console.error('[Supabase Live Reactions] استثناء أثناء إدخال التفاعل:', err);
      }
    } else {
      console.warn('[Supabase Live Reactions] لم يتم الإرسال: roomId مفقود!');
    }

    // إرسال احتياطي عبر خادم Vercel REST API
    if (roomId) {
      try {
        await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (err) {
        console.warn('[Supabase Live Reactions] REST Fallback error:', err);
      }
    }
  };

  // ضبط العرض والأنيميشن (UI & Z-Index: 99999 و pointer-events-none)
  const portalContent = typeof document !== 'undefined' && floatingReactions.length > 0 ? (
    createPortal(
      <div
        className="fixed inset-0 pointer-events-none z-[99999] overflow-hidden select-none"
        style={{ zIndex: 99999, pointerEvents: 'none' }}
      >
        <AnimatePresence>
          {floatingReactions.map(reaction => (
            <motion.div
              key={reaction.id}
              initial={{
                opacity: 0,
                scale: 0.5,
                y: 0,
                x: 0,
                filter: 'blur(3px)'
              }}
              animate={{
                opacity: [0, 1, 1, 1, 0],
                scale: [0.5, 1.15, 1, 1, 0.85],
                y: [0, -120, -280, -460, -650],
                x: [0, 15, -15, 10, 0],
                filter: ['blur(3px)', 'blur(0px)', 'blur(0px)', 'blur(0px)', 'blur(2px)']
              }}
              exit={{ opacity: 0, scale: 0.4 }}
              transition={{
                duration: 2.9,
                ease: 'easeOut',
                times: [0, 0.12, 0.45, 0.75, 1]
              }}
              style={{
                position: 'absolute',
                bottom: '100px',
                left: `${reaction.startX}%`,
                transform: 'translateX(-50%)',
                pointerEvents: 'none'
              }}
              className="flex flex-col items-center justify-center filter drop-shadow-2xl pointer-events-none select-none"
            >
              {/* 1. استعجال (أسرع بارك الله فيك) - اهتزاز وساعة رملية دوارة وتوهج أحمر */}
              {reaction.type === 'hurry' && (
                <div className="relative flex flex-col items-center justify-center p-6 sm:p-8 pointer-events-none">
                  <motion.div
                    animate={{
                      rotate: [0, 0, 180, 180, 180],
                      scale: [1, 1, 1.25, 1, 1],
                      y: [10, 0, 0, 0, -10]
                    }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute text-4xl sm:text-5xl pointer-events-none select-none"
                    style={{ filter: 'drop-shadow(0 0 16px #ef4444)' }}
                  >
                    <ReactionIcon type="hurry" className="text-red-500" />
                  </motion.div>
                  <div
                    className="text-center font-bold text-xl sm:text-2xl leading-tight z-10 select-none whitespace-nowrap mt-8"
                    style={{
                      fontFamily: "'Aref Ruqaa', 'Amiri', serif",
                      color: '#ef4444',
                      textShadow: '0 0 25px #ef4444, 0 0 10px #000'
                    }}
                  >
                    <div>{reaction.textLine1 || 'أسرع'}</div>
                    <div className="mt-0.5">{reaction.textLine2 || 'بارك الله فيك'}</div>
                  </div>
                  <span className="text-[10px] sm:text-xs font-black text-red-200 bg-slate-950/85 px-3 py-0.5 rounded-full mt-2.5 border border-red-500/60 whitespace-nowrap shadow-lg z-10">
                    {reaction.senderName}
                  </span>
                </div>
              )}

              {/* 2. مواساة / عتاب لطيف (سامحك الله) - ورقة خريفية متساقطة وتلاشٍ هادئ */}
              {reaction.type === 'forgive' && (
                <div className="relative flex flex-col items-center justify-center p-6 sm:p-8 pointer-events-none">
                  <motion.div
                    animate={{
                      x: [-20, 20, -10],
                      y: [-25, 10, 35],
                      rotate: [-20, 45, 90],
                      opacity: [0, 1, 0.8, 0]
                    }}
                    transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute text-3xl sm:text-4xl pointer-events-none select-none"
                  >
                    <ReactionIcon type="forgive" className="text-amber-600" />
                  </motion.div>
                  <div
                    className="text-center font-bold text-xl sm:text-2xl leading-tight z-10 select-none whitespace-nowrap"
                    style={{
                      fontFamily: "'Aref Ruqaa', 'Amiri', serif",
                      color: '#cbd5e1',
                      textShadow: '0 0 18px #94a3b8, 0 0 5px #000'
                    }}
                  >
                    <div>{reaction.textLine1 || 'سامحك'}</div>
                    <div className="mt-0.5">{reaction.textLine2 || 'الله'}</div>
                  </div>
                  <span className="text-[10px] sm:text-xs font-black text-slate-300 bg-slate-950/85 px-3 py-0.5 rounded-full mt-2.5 border border-slate-500/60 whitespace-nowrap shadow-lg z-10">
                    {reaction.senderName}
                  </span>
                </div>
              )}

              {/* 3. تشجيع علمي (زادك الله علماً) - كتاب منير مشع بلون سماوي */}
              {reaction.type === 'knowledge' && (
                <div className="relative flex flex-col items-center justify-center p-6 sm:p-8 pointer-events-none">
                  <motion.div
                    animate={{
                      y: [10, -25, -25, -40],
                      scale: [0.6, 1.3, 1.15, 0.8],
                      opacity: [0, 0.85, 0.6, 0]
                    }}
                    transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute text-4xl sm:text-5xl pointer-events-none select-none z-0"
                    style={{ filter: 'drop-shadow(0 0 25px #38bdf8)' }}
                  >
                    <ReactionIcon type="knowledge" className="text-sky-400" />
                  </motion.div>
                  <div
                    className="text-center font-bold text-xl sm:text-2xl leading-tight z-10 select-none whitespace-nowrap"
                    style={{
                      fontFamily: "'Aref Ruqaa', 'Amiri', serif",
                      color: '#38bdf8',
                      textShadow: '0 0 30px rgba(56,189,248,0.9), 0 0 10px #000'
                    }}
                  >
                    <div>{reaction.textLine1 || 'زادك الله'}</div>
                    <div className="mt-0.5">{reaction.textLine2 || 'علماً'}</div>
                  </div>
                  <span className="text-[10px] sm:text-xs font-black text-sky-200 bg-slate-950/85 px-3 py-0.5 rounded-full mt-2.5 border border-sky-400/60 whitespace-nowrap shadow-lg z-10">
                    {reaction.senderName}
                  </span>
                </div>
              )}

              {/* 4. الزخرفة الذهبية الملكية (ما شاء الله تبارك الله) */}
              {reaction.type === 'royal' && (
                <div className="relative flex flex-col items-center justify-center p-6 sm:p-8 pointer-events-none">
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 4, repeat: Infinity, ease: 'linear' }}
                    className="absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border-2 border-dashed border-[#D4AF37]/80 pointer-events-none"
                    style={{
                      boxShadow: '0 0 25px rgba(212, 175, 55, 0.35), inset 0 0 15px rgba(212, 175, 55, 0.2)'
                    }}
                  />
                  <div
                    className="text-center font-bold text-xl sm:text-2xl leading-tight z-10 select-none whitespace-nowrap"
                    style={{
                      fontFamily: "'Aref Ruqaa', 'Amiri', serif",
                      color: '#D4AF37',
                      textShadow: '0 0 20px #D4AF37, 0 0 40px rgba(212, 175, 55, 0.8)'
                    }}
                  >
                    <div>{reaction.textLine1 || 'ما شاء الله'}</div>
                    <div className="mt-0.5">{reaction.textLine2 || 'تبارك الله'}</div>
                  </div>
                  <span className="text-[10px] sm:text-xs font-black text-amber-200 bg-slate-950/85 px-3 py-0.5 rounded-full mt-2.5 border border-[#D4AF37]/60 whitespace-nowrap shadow-lg z-10">
                    {reaction.senderName}
                  </span>
                </div>
              )}

              {/* 5. صعود الهلال المضيء (أحسن الله إليك) */}
              {reaction.type === 'crescent' && (
                <div className="relative flex flex-col items-center justify-center p-6 sm:p-8 pointer-events-none">
                  <motion.div
                    animate={{
                      rotate: [-20, 20, -20],
                      scale: [0.95, 1.25, 0.95]
                    }}
                    transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute w-24 h-24 sm:w-28 sm:h-28 rounded-full pointer-events-none"
                    style={{
                      boxShadow: '-16px 16px 0 0 rgba(16, 185, 129, 0.5)',
                      filter: 'drop-shadow(0 0 18px #10b981)'
                    }}
                  />
                  <div
                    className="text-center font-bold text-xl sm:text-2xl leading-tight z-10 select-none whitespace-nowrap"
                    style={{
                      fontFamily: "'Aref Ruqaa', 'Amiri', serif",
                      color: '#10b981',
                      textShadow: '0 0 20px #10b981, 0 0 40px rgba(16, 185, 129, 0.8)'
                    }}
                  >
                    <div>{reaction.textLine1 || 'أحسن الله'}</div>
                    <div className="mt-0.5">{reaction.textLine2 || 'إليك'}</div>
                  </div>
                  <span className="text-[10px] sm:text-xs font-black text-emerald-200 bg-slate-950/85 px-3 py-0.5 rounded-full mt-2.5 border border-emerald-400/60 whitespace-nowrap shadow-lg z-10">
                    {reaction.senderName}
                  </span>
                </div>
              )}

              {/* 6. النبض الروحاني (جزاك الله خيراً) */}
              {reaction.type === 'spirit' && (
                <div className="relative flex flex-col items-center justify-center p-6 sm:p-8 pointer-events-none">
                  <motion.div
                    animate={{ scale: [0.6, 1.8], opacity: [0.8, 0] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                    className="absolute w-32 h-32 sm:w-40 sm:h-40 rounded-full pointer-events-none"
                    style={{
                      background: 'radial-gradient(circle, rgba(6, 182, 212, 0.45) 0%, transparent 70%)',
                      boxShadow: '0 0 35px rgba(6, 182, 212, 0.35)'
                    }}
                  />
                  <div
                    className="text-center font-bold text-xl sm:text-2xl leading-tight z-10 select-none whitespace-nowrap"
                    style={{
                      fontFamily: "'Aref Ruqaa', 'Amiri', serif",
                      color: '#06b6d4',
                      textShadow: '0 0 25px #06b6d4, 0 0 12px #ffffff'
                    }}
                  >
                    <div>{reaction.textLine1 || 'جزاك الله'}</div>
                    <div className="mt-0.5">{reaction.textLine2 || 'خيراً'}</div>
                  </div>
                  <span className="text-[10px] sm:text-xs font-black text-cyan-200 bg-slate-950/85 px-3 py-0.5 rounded-full mt-2.5 border border-cyan-400/60 whitespace-nowrap shadow-lg z-10">
                    {reaction.senderName}
                  </span>
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>,
      document.body
    )
  ) : null;

  return (
    <>
      {/* Portal: Floating Animated Emojis Overlay on document.body */}
      {portalContent}

      {/* 1. Mobile FAB Popover Variant */}
      {showBar && variant === 'fab' && (
        <div ref={containerRef} className="relative inline-block pointer-events-auto select-none">
          <AnimatePresence>
            {isPopoverOpen && (
              <>
                {/* Backdrop to close on tap outside */}
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsPopoverOpen(false)}
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.85, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.85, y: 8 }}
                  transition={{ duration: 0.15 }}
                  className={`absolute bottom-16 ${
                    effectiveAlign === 'right' ? 'right-0' : 'left-0'
                  } z-50 p-2.5 rounded-2xl bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-xl border border-white/20 shadow-2xl flex flex-col gap-1 w-52 sm:w-56 max-w-[90vw] overflow-hidden`}
                >
                  <div className="flex items-center justify-between pb-1 mb-1 border-b border-white/10 px-2 text-[11px] font-black text-slate-300">
                    <span>التفاعلات السريعة</span>
                    {cooldownSeconds > 0 && (
                      <span className="text-amber-400 font-mono text-[10px] flex items-center gap-1"><ReactionIcon type="hurry" /> {cooldownSeconds}ث</span>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    {REACTION_ACTIONS.map(action => (
                      <button
                        key={action.id}
                        type="button"
                        disabled={cooldownSeconds > 0}
                        onClick={() => {
                          handleSendAction(action);
                          setIsPopoverOpen(false);
                        }}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all text-right ${
                          cooldownSeconds > 0
                            ? 'opacity-40 cursor-not-allowed bg-slate-800/60 text-slate-400'
                            : 'hover:bg-white/10 text-white active:scale-95 cursor-pointer'
                        }`}
                      >
                        <span className="text-sm shrink-0"><ReactionIcon type={action.type} /></span>
                        <span className="truncate" style={{ fontFamily: "'Aref Ruqaa', 'Amiri', serif" }}>
                          {action.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={() => setIsPopoverOpen(prev => !prev)}
            aria-label="تفاعلات سريعة"
            title="إرسال تفاعل سريع للمتسابقين"
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full shadow-lg flex items-center justify-center transition-all cursor-pointer relative active:scale-95 border ${
              isPopoverOpen
                ? 'bg-amber-500 text-white border-amber-300 ring-2 ring-amber-400/50'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/40 shadow-emerald-950/40'
            }`}
          >
            <MessageCircle className="w-4 h-4 sm:w-5 sm:h-5" />
            {cooldownSeconds > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-black flex items-center justify-center border border-white">
                {cooldownSeconds}
              </span>
            )}
          </button>
        </div>
      )}

      {/* 2. Traditional Bottom Horizontal Reactions Bar */}
      {showBar && variant === 'bar' && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 rounded-2xl sm:rounded-full bg-slate-900/90 dark:bg-slate-950/95 backdrop-blur-md border border-slate-700/80 shadow-2xl pointer-events-auto max-w-full mx-auto my-2.5 transition-all">
          {/* 10-Second Cooldown Indicator Pill */}
          {cooldownSeconds > 0 && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-400/40 text-xs font-black animate-pulse select-none">
              <ReactionIcon type="hurry" />
              <span>متاح بعد {cooldownSeconds}ث</span>
            </div>
          )}

          {/* Meaningful Gameplay & Islamic Reaction Buttons */}
          <div className="flex items-center flex-wrap justify-center gap-1.5 sm:gap-2">
            {REACTION_ACTIONS.map(action => (
              <motion.button
                key={action.id}
                whileHover={cooldownSeconds > 0 ? {} : { scale: 1.05 }}
                whileTap={cooldownSeconds > 0 ? {} : { scale: 0.95 }}
                disabled={cooldownSeconds > 0}
                onClick={() => handleSendAction(action)}
                className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-black transition-all shadow-xs ${
                  cooldownSeconds > 0
                    ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-400 border-slate-700'
                    : `${action.badgeBg} cursor-pointer`
                }`}
                title={cooldownSeconds > 0 ? `يرجى الانتظار ${cooldownSeconds} ثوانٍ` : action.title}
              >
                <ReactionIcon type={action.type} />
                <span className="whitespace-nowrap" style={{ fontFamily: "'Aref Ruqaa', 'Amiri', serif" }}>
                  {action.title}
                </span>
              </motion.button>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
