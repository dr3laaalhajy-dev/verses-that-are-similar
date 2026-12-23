/**
 * Admin dashboard, inside "البلاغات": how many times the chat's word filter warned each player.
 * Server: api/admin.ts action 'reports', view 'chat-warnings'. Never the text of a message, and
 * nothing here punishes: the list only shows who may need a look. Read when it is opened.
 */
import React, { useState } from 'react';
import { ChevronDown, Loader2, MessageCircleWarning } from 'lucide-react';

interface WarnedPlayer { player: { id: number; name: string; username: string; isBlocked: boolean }; total: number; kinds: Record<string, number>; lastAt: string }
interface WarningEvent { kind: string; at: string; recipient: { name: string; username: string } | null }

/** The kinds of api/_lib/chatWords.ts. */
export const WARNING_KIND_LABELS: Record<string, string> = { insult: 'سب وشتم', sexual: 'ألفاظ خادشة', threat: 'تهديد' };
const kindLabel = (kind: string) => WARNING_KIND_LABELS[kind] || kind;

const formatTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
};

export default function ChatWarnings({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [players, setPlayers] = useState<WarnedPlayer[] | null>(null);
  const [note, setNote] = useState('');
  const [events, setEvents] = useState<{ playerId: number; list: WarningEvent[] | null } | null>(null);

  const read = async (more = '') => {
    const res = await fetch(`/api/admin?action=reports&view=chat-warnings${more}`, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.message || 'تعذر تحميل تنبيهات المحادثات');
    return data;
  };

  const toggle = async () => {
    setOpen(!open);
    if (open) return;
    setNote('');
    setEvents(null);
    setPlayers(null);
    try {
      const data = await read();
      setPlayers(data.players || []);
      if (data.available === false) setNote('التنبيهات غير متاحة بعد (تحتاج تشغيل ملف 37-chat-safety.sql)');
      else if (!data.players?.length) setNote('لا توجد تنبيهات');
    } catch (e: any) {
      setPlayers([]);
      setNote(e?.message || 'تعذر تحميل تنبيهات المحادثات');
    }
  };

  const showEvents = async (playerId: number) => {
    if (events?.playerId === playerId) return setEvents(null);
    setEvents({ playerId, list: null });
    try {
      const data = await read(`&playerId=${playerId}`);
      setEvents((now) => (now?.playerId === playerId ? { playerId, list: data.events || [] } : now));
    } catch (e: any) {
      setEvents(null);
      setNote(e?.message || 'تعذر تحميل تنبيهات المحادثات');
    }
  };

  return (
    <section data-chat-warnings className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
      <button type="button" onClick={() => void toggle()} aria-expanded={open} className="w-full p-3.5 sm:p-4 flex items-center gap-3 text-right cursor-pointer">
        <span className="w-9 h-9 rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 flex items-center justify-center shrink-0">
          <MessageCircleWarning className="w-[18px] h-[18px]" aria-hidden="true" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-[#1c1917] dark:text-regalGold-100">تنبيهات المحادثات</span>
          <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75">كم مرة نبّه فلتر الكلمات كل لاعب في آخر 6 أشهر، بلا نص الرسائل</span>
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-[#78716c] transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="px-3.5 sm:px-4 pb-3.5 space-y-2">
          {players === null && <Loader2 role="status" aria-label="جاري التحميل" className="w-5 h-5 my-3 mx-auto animate-spin text-[#78716c]" />}
          {note && <p className="py-2 text-center text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">{note}</p>}
          {(players ?? []).map(({ player, total, kinds, lastAt }) => {
            const shown = events?.playerId === player.id ? events : null;
            return (
              <div key={player.id} data-warned-player={player.id} className="rounded-[14px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                <button type="button" onClick={() => void showEvents(player.id)} aria-expanded={!!shown} className="w-full p-2.5 flex items-center gap-2.5 text-right cursor-pointer">
                  <span className="min-w-8 h-8 px-1.5 rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 text-sm font-bold flex items-center justify-center tabular-nums">{total}</span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                      <span className="truncate">{player.name || player.username}</span>
                      {player.isBlocked && <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fee2e2] text-[#b91c1c]">محظور</span>}
                    </span>
                    <span className="block text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                      {Object.entries(kinds).map(([kind, n]) => `${kindLabel(kind)}: ${n}`).join('، ')}
                    </span>
                  </span>
                  <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 shrink-0">{formatTime(lastAt)}</span>
                </button>
                {shown && (
                  <ul className="px-3 pb-2.5 space-y-1 text-[11px] text-[#57534e] dark:text-regalGold-200">
                    {shown.list === null && <li>جاري التحميل...</li>}
                    {shown.list?.map((e, i) => (
                      <li key={i} className="flex flex-wrap gap-x-2">
                        <span className="font-bold">{kindLabel(e.kind)}</span>
                        <span>إلى {e.recipient ? e.recipient.name || e.recipient.username : 'حساب محذوف'}</span>
                        <span className="text-[#78716c] dark:text-regalGold-300/75">{formatTime(e.at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
