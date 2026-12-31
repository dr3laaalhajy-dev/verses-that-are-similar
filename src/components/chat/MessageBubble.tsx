import React, { memo } from 'react';
import { AlertCircle, Ban, Check, CheckCheck, Clock, Forward, MoreVertical, ImageOff, MicOff, Reply, RotateCw, Swords, Users } from 'lucide-react';
import type { MessageStatus } from '../../lib/chatStore';
import { readChallenge } from '../../lib/chatChallenge';
import { groupLinkIn, type PollResult } from '../../lib/groupStore';
import { readAyahRef, readPageRef, type AyahRef } from '../../lib/chatAyah';
import type { PollText, VoiceShape } from '../../../api/_lib/chatContent';
import type { ChatTheme } from '../../lib/chatStore';
import type { ImageSize } from '../../lib/chatImage';
import { AyahCard } from './AyahCard';
import { VoiceNote, type LoadVoice } from './VoiceNote';
import { ChatImage, type LoadImage } from './ChatImage';
import { PageCard } from './PageCard';
import { PollCard } from './PollCard';
import { RoomCard } from './RoomCard';
import { CHAT_THEMES, verseTone } from './chatTheme';
import { useLongPress, type MenuPoint } from './ChatMenu';
import { useSwipeReply } from './useSwipeReply';
import { ReactionIcon, reactionLabel } from './reactions';

export type BubbleStatus = MessageStatus | 'sending' | 'waiting' | 'failed';

const STATUS: Record<BubbleStatus, { label: string; icon: React.ReactNode }> = {
  sending: { label: 'قيد الإرسال', icon: <Clock className="w-3 h-3 text-white/70" aria-hidden="true" /> },
  waiting: { label: 'بانتظار الاتصال', icon: <Clock className="w-3 h-3 text-white/70" aria-hidden="true" /> },
  sent: { label: 'أُرسلت', icon: <Check className="w-3.5 h-3.5 text-white/75" aria-hidden="true" /> },
  delivered: { label: 'وصلت', icon: <CheckCheck className="w-3.5 h-3.5 text-white/75" aria-hidden="true" /> },
  read: { label: 'قُرئت', icon: <CheckCheck className="w-3.5 h-3.5 text-regalGold-400" aria-hidden="true" /> },
  failed: { label: 'لم تُرسل', icon: <AlertCircle className="w-3.5 h-3.5 text-[#fecaca]" aria-hidden="true" /> },
};

export const StatusIcon: React.FC<{ status: BubbleStatus }> = ({ status }) => (
  <span role="img" aria-label={STATUS[status].label} title={STATUS[status].label} className="inline-flex shrink-0">{STATUS[status].icon}</span>
);

export interface MessageBubbleProps {
  body: string;
  mine: boolean;
  time: string;
  /** Mine only. */
  status?: BubbleStatus;
  /** Why it was not sent. */
  error?: string;
  /** The message before it is of the same player: closer, without the pointed corner. */
  joined: boolean;
  /** Given back to onMenu and onRetry: one function for all the bubbles. */
  id: string;
  onMenu: (id: string, at: MenuPoint) => void;
  onRetry?: (id: string) => void;
  /** Choosing messages: a tap chooses this one or leaves it. undefined: not choosing, or it cannot be chosen. */
  selected?: boolean;
  onToggle?: (id: string) => void;
  deleted?: boolean;
  reaction?: number;
  otherReaction?: number;
  /** In a group: all of them counted. `reaction` is then mine among them. */
  reactions?: { n: number; count: number }[];
  deletedByAdmin?: boolean;
  /** The answered message: its number, who wrote it, and its text. */
  quoteSeq?: number;
  quoteName?: string;
  quoteText?: string;
  onQuote?: (seq: number) => void;
  /** The player was brought to this message. */
  found?: boolean;
  /** undefined: challenges are closed. */
  onJoin?: (code: string) => void;
  /** undefined: the invitation links of the groups are off. */
  onGroup?: (token: string) => void;
  /** A verse. One that does not exist is shown as the words of `body`. */
  ayah?: AyahRef;
  onAyah?: (ayah: AyahRef) => void;
  /** A page of the Mushaf. */
  page?: number;
  onPage?: (page: number) => void;
  forwarded?: boolean;
  /** An image. imageSrc: one sent from this device just now, or still on its way. */
  image?: ImageSize;
  imageSrc?: string;
  /** Deleted by the administration: `body` says so, quietly. */
  imageRemoved?: boolean;
  loadImage?: LoadImage;
  onImage?: (id: string) => void;
  /** A voice message. Its bytes are asked for by its id, when it is played. */
  voice?: VoiceShape;
  /** Deleted by the administration: `body` says so, quietly. */
  voiceRemoved?: boolean;
  loadVoice?: LoadVoice;
  /** A challenge card: its number, who sent it and when. */
  card?: string;
  cardHost?: string;
  sentAt?: string;
  onCard?: (cardId: string) => Promise<void>;
  /** The player is in a room now. */
  inRoom?: boolean;
  /** A poll of a group: its words, and how it stands. */
  poll?: PollText;
  pollResult?: PollResult;
  /** undefined: this player may not. */
  onVote?: (id: string, choices: number[]) => Promise<boolean>;
  onClosePoll?: (id: string) => Promise<void>;
  theme?: ChatTheme;
  /** Pulled to either side. undefined: it cannot be answered. */
  onReply?: (id: string) => void;
  /** In a group: the name over the first message of a run. */
  sender?: string;
  onSender?: (id: string) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = memo(({ body, mine, time, status, error, joined, id, onMenu, onRetry, selected, onToggle, deleted, reaction, otherReaction, reactions, deletedByAdmin, quoteSeq, quoteName, quoteText, onQuote, found, onJoin, onGroup, ayah, onAyah, page, onPage, forwarded, image, imageSrc, imageRemoved, voiceRemoved, loadImage, onImage, voice, loadVoice, card, cardHost = '', sentAt = '', onCard, inRoom, poll, pollResult, onVote, onClosePoll, theme = 'mint', onReply, sender, onSender }) => {
  const verse = deleted ? null : readAyahRef(ayah);
  const leaf = deleted ? null : readPageRef(page);
  const roomCard = deleted ? undefined : card;
  const ballot = deleted ? undefined : poll;
  const picture = deleted ? undefined : image;
  /** null: not on the server yet. */
  const seq = /^\d+$/.test(id) ? Number(id) : null;
  /** A verse, a page, a challenge card and a poll have light colours of their own. */
  const light = Boolean(verse || leaf || roomCard || ballot);
  /** White on the dark colour of the theme: mine, but for those. */
  const onDark = mine && !light;
  const code = deleted ? null : readChallenge(body);
  const invite = deleted || !onGroup ? null : groupLinkIn(body);
  const press = useLongPress((at) => onMenu(id, at));
  const choosing = selected !== undefined;
  const { box, handlers } = useSwipeReply(onReply && !choosing && !deleted ? () => onReply(id) : undefined);
  const choose = choosing ? {
    role: 'checkbox', 'aria-checked': selected, tabIndex: 0,
    onClick: () => onToggle?.(id),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onToggle?.(id); } },
  } : {};
  return (
    <div
      ref={box}
      {...handlers}
      data-message={mine ? 'mine' : 'theirs'}
      data-id={id}
      {...choose}
      className={`group relative touch-pan-y flex flex-col ${mine ? 'items-end' : 'items-start'} ${joined ? 'mt-0.5' : 'mt-2.5'} ${
        choosing ? `pr-9 py-0.5 rounded-[12px] select-none cursor-pointer ${selected ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15' : ''}` : ''
      }`}
    >
      {choosing && (
        <span aria-hidden="true" className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center border-[1.5px] ${
          selected ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : 'border-[#a8a29e] dark:border-regalGold-300/50'
        }`}>
          {selected && <Check className="w-3.5 h-3.5" />}
        </span>
      )}
      {onReply && !choosing && !deleted && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 group-data-[side=right]:left-2 group-data-[side=left]:right-2 w-9 h-9 -mt-[18px] rounded-full flex items-center justify-center bg-[#d1fae5] dark:bg-holyEmerald-500/20 text-[#065f46] dark:text-holyEmerald-300 pointer-events-none opacity-[var(--pulled,0)] transition-opacity"
        >
          <Reply className="w-4 h-4" />
        </span>
      )}
      {sender && (
        <button type="button" data-group-sender onClick={() => onSender?.(id)} className="mb-0.5 max-w-[84%] px-1 truncate text-[11px] leading-5 font-bold text-[#065f46] dark:text-holyEmerald-300 cursor-pointer"><bdi>{sender}</bdi></button>
      )}
      <div className={`[transform:translateX(var(--pull,0px))] transition-transform duration-200 group-data-[pulling]:transition-none flex items-center gap-1 ${verse ? 'w-[420px] max-w-[92%] sm:max-w-[80%]' : roomCard || leaf ? 'w-[290px] max-w-[92%]' : ballot ? 'w-[330px] max-w-[92%]' : 'max-w-[84%] sm:max-w-[74%]'} ${mine ? 'flex-row-reverse' : ''}`}>
        <div
          {...(choosing ? {} : press)}
          className={`min-w-0 ${light ? 'flex-1' : ''} ${picture ? 'p-1.5' : 'px-3 py-2'} rounded-[16px] shadow-xs transition-shadow duration-500 ${found ? 'ring-3 ring-regalGold-400' : ''} ${
            light
              ? `border-[0.5px] ${ballot ? 'bg-white dark:bg-obsidian-900 border-[#e5e2da] dark:border-regalGold-500/20' : verseTone(theme, mine)} ${joined ? '' : mine ? 'rounded-tl-[5px]' : 'rounded-tr-[5px]'} ${status === 'failed' ? 'opacity-85' : ''}`
              : mine
              ? `${CHAT_THEMES[theme].bubble} text-white ${joined ? '' : 'rounded-tl-[5px]'} ${status === 'failed' ? 'opacity-85' : ''}`
              : `bg-white dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 ${joined ? '' : 'rounded-tr-[5px]'}`
          }`}
        >
          {forwarded === true && !deleted && (
            <p data-chat-forwarded className={`mb-1 flex items-center gap-1 text-[11px] ${onDark ? 'text-white/75' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
              <Forward className="w-3.5 h-3.5 shrink-0 -scale-x-100" aria-hidden="true" /><span>معاد توجيهها</span>
            </p>
          )}
          {quoteSeq !== undefined && (
            <button
              type="button"
              disabled={choosing}
              onClick={() => onQuote?.(quoteSeq)}
              className={`mb-1.5 w-full max-w-full px-2.5 py-1.5 block rounded-[10px] border-r-[3px] text-right cursor-pointer disabled:pointer-events-none ${
                onDark ? 'bg-white/12 border-regalGold-400' : 'bg-[#f5f1e6] dark:bg-obsidian-800 border-[#065f46] dark:border-holyEmerald-400'
              }`}
            >
              <span className={`block text-[11px] font-bold ${onDark ? 'text-regalGold-300' : 'text-[#065f46] dark:text-holyEmerald-300'}`}>{quoteName}</span>
              <span dir="auto" className={`block text-xs leading-relaxed line-clamp-2 [overflow-wrap:anywhere] ${onDark ? 'text-white/80' : 'text-[#57534e] dark:text-regalGold-300/80'}`}>{quoteText}</span>
            </button>
          )}
          {deleted ? (
            <p className="flex items-center gap-1.5 text-[13px] italic opacity-75"><Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /><span>{deletedByAdmin ? 'حذف أحد المشرفين هذه الرسالة' : 'حُذفت هذه الرسالة'}</span></p>
          ) : imageRemoved || voiceRemoved ? (
            <p data-image-removed={imageRemoved} data-voice-removed={voiceRemoved} className="flex items-center gap-1.5 text-[13px] italic opacity-75">{imageRemoved ? <ImageOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <MicOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}<span>{body}</span></p>
          ) : verse ? (
            <AyahCard ayah={verse} theme={theme} onOpen={choosing || !onAyah ? undefined : () => onAyah(verse)} />
          ) : leaf ? (
            <PageCard page={leaf} onOpen={choosing || !onPage ? undefined : () => onPage(leaf)} />
          ) : roomCard ? (
            <RoomCard id={roomCard} host={cardHost} mine={mine} sentAt={sentAt} inRoom={inRoom} onJoin={choosing ? undefined : onCard} />
          ) : ballot ? (
            <PollCard id={id} poll={ballot} result={pollResult} onVote={choosing ? undefined : onVote} onClose={choosing ? undefined : onClosePoll} />
          ) : picture ? (
            <ChatImage
              size={picture} seq={seq} local={imageSrc} sending={status === 'sending'} mine={mine} load={loadImage}
              onOpen={choosing || seq === null || !onImage ? undefined : () => onImage(id)}
            />
          ) : voice ? (
            <VoiceNote id={id} voice={voice} onDark={onDark} mine={mine} load={choosing ? undefined : loadVoice} />
          ) : code ? (
            <div data-chat-challenge className="w-[210px] max-w-full py-1 flex flex-col items-center gap-2 text-center">
              <span className="w-11 h-11 rounded-full bg-regalGold-400 text-[#064e3b] flex items-center justify-center"><Swords className="w-6 h-6" aria-hidden="true" /></span>
              <p className="text-sm font-bold">دعوة إلى تحدٍّ جماعي</p>
              <p className="text-xs opacity-80">رمز الغرفة: <bdi className="font-bold tabular-nums">{code}</bdi></p>
              {!mine && onJoin && !choosing && (
                <button type="button" onClick={() => onJoin(code)} className="w-full min-h-10 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold cursor-pointer">انضم إلى التحدي</button>
              )}
            </div>
          ) : (
            <>
              <p dir="auto" className="text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</p>
              {invite && !choosing && (
                <button type="button" data-chat-group-link onClick={() => onGroup!(invite)} className={`my-1.5 w-full min-h-11 px-4 rounded-[12px] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${mine ? 'bg-white/15 text-white' : 'bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white'}`}><Users className="w-4 h-4" aria-hidden="true" /><span>عرض المجموعة</span></button>
              )}
            </>
          )}
          <span className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] tabular-nums ${onDark ? 'text-white/70' : 'text-[#78716c] dark:text-regalGold-300/70'}`}>
            <span>{time}</span>
            {status && (light
              // The icons are white, for a dark bubble. On a light one they take the colour of the time
              ? <span className={`inline-flex ${status === 'read' ? '[&_svg]:text-[#b45309] dark:[&_svg]:text-regalGold-400' : '[&_svg]:text-current'}`}><StatusIcon status={status} /></span>
              : <StatusIcon status={status} />)}
          </span>
        </div>
        {!choosing && <button
          type="button"
          aria-label="خيارات الرسالة"
          aria-haspopup="menu"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu(id, { x: r.left + r.width / 2, y: r.bottom }); }}
          className="pointer-coarse:sr-only w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 hover:bg-[#efeae0] dark:hover:bg-obsidian-800 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
        >
          <MoreVertical className="w-4 h-4" aria-hidden="true" />
        </button>}
      </div>
      {reactions && !deleted ? (
        <span
          role="img"
          data-group-reactions
          aria-label={`التفاعلات: ${reactions.map((r) => `${reactionLabel(r.n)} ${r.count}${r.n === reaction ? ' (منها تفاعلك)' : ''}`).join('، ')}`}
          className="[transform:translateX(var(--pull,0px))] transition-transform duration-200 group-data-[pulling]:transition-none relative -mt-1.5 mx-2 max-w-[84%] flex flex-wrap gap-1"
        >
          {reactions.map((r) => (
            <span key={r.n} className={`h-6 px-1.5 flex items-center gap-1 rounded-full border-[0.5px] shadow-xs text-[11px] font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100 ${
              r.n === reaction ? 'bg-[#d1fae5] dark:bg-obsidian-800 border-[#065f46] dark:border-holyEmerald-400' : 'bg-white dark:bg-obsidian-800 border-[#e7e0cc] dark:border-regalGold-500/25'
            }`}><ReactionIcon n={r.n} className="w-3.5 h-3.5" />{r.count > 1 && r.count}</span>
          ))}
        </span>
      ) : (reaction || otherReaction) && !deleted ? (
        <span
          role="img"
          aria-label={[reaction && `تفاعلك: ${reactionLabel(reaction)}`, otherReaction && `تفاعل صديقك: ${reactionLabel(otherReaction)}`].filter(Boolean).join('، ')}
          className="[transform:translateX(var(--pull,0px))] transition-transform duration-200 group-data-[pulling]:transition-none relative -mt-1.5 mx-2 h-6 px-1.5 flex items-center gap-1 rounded-full bg-white dark:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 shadow-xs"
        >
          {reaction ? <ReactionIcon n={reaction} className="w-3.5 h-3.5" /> : null}
          {otherReaction ? <ReactionIcon n={otherReaction} className="w-3.5 h-3.5" /> : null}
        </span>
      ) : null}
      {status === 'failed' && (
        <button
          type="button"
          onClick={() => onRetry?.(id)}
          className="mt-1 min-h-8 px-2 flex items-center gap-1.5 rounded-[8px] text-[11px] font-bold text-[#b91c1c] dark:text-rose-300 hover:bg-[#fee2e2]/60 dark:hover:bg-rose-500/15 text-right cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error} · إعادة المحاولة</span>
        </button>
      )}
    </div>
  );
});
MessageBubble.displayName = 'MessageBubble';
