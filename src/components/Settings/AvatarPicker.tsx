/**
 * Settings section "صورة البروفايل": a grid of the preset pictures (public/avatars), the chosen
 * one clearly marked, and a button to go back to the first letter. RTL, works on phones.
 * embedded: the settings inner page "صورة البروفايل" shows the grid at once (no fold header).
 */
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronDown, ImageIcon, RotateCcw } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { AVATAR_IDS } from '../../../api/_lib/avatars';
import { PlayerAvatar } from '../common/PlayerAvatar';

export function AvatarPicker({ playerName, embedded = false }: { playerName: string | null; embedded?: boolean }) {
  const app = useApp();
  const current: string | null = app.avatarId ?? null;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const choose = async (next: string | null) => {
    if (busy || next === current) return;
    setBusy(next ?? 'none');
    setMsg(null);
    const r = await app.savePlayerAvatar(next);
    setBusy(null);
    if (!r.ok) setMsg({ type: 'error', text: r.error || 'تعذّر حفظ الصورة' });
    else if (r.saved === false) setMsg({ type: 'info', text: 'حفظ الصور لم يُفعَّل بعد، جرّب لاحقاً.' });
    else setMsg({ type: 'success', text: next ? 'تم حفظ صورتك.' : 'عادت صورتك إلى الحرف الأول من اسمك.' });
    window.setTimeout(() => setMsg(null), 4000);
  };

  const body = (
            <div className="p-4 sm:p-6 bg-slate-50/30">
              <div role="radiogroup" aria-label="صور البروفايل" className="grid grid-cols-4 sm:grid-cols-6 gap-3 sm:gap-4">
                {AVATAR_IDS.map((id, i) => {
                  const selected = id === current;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={`الصورة ${i + 1}`}
                      disabled={!!busy}
                      onClick={() => choose(id)}
                      className={`relative aspect-square rounded-full p-1 transition-all cursor-pointer disabled:cursor-wait focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        selected ? 'ring-[3px] ring-brand-gold bg-amber-50 scale-105' : 'hover:scale-105 hover:bg-slate-100'
                      } ${busy === id ? 'opacity-60' : ''}`}
                    >
                      <PlayerAvatar avatarId={id} />
                      {selected && (
                        <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-brand-gold text-white flex items-center justify-center border-2 border-white shadow-xs">
                          <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => choose(null)}
                  disabled={!current || !!busy}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-black text-xs sm:text-sm hover:bg-slate-50 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>إزالة الصورة (الحرف الأول)</span>
                </button>
                {msg && (
                  <p
                    role="status"
                    className={`text-xs font-bold flex items-center gap-1.5 ${
                      msg.type === 'error' ? 'text-rose-600' : msg.type === 'info' ? 'text-slate-500' : 'text-emerald-700'
                    }`}
                  >
                    <ImageIcon className="w-4 h-4 shrink-0" />
                    <span>{msg.text}</span>
                  </p>
                )}
              </div>
            </div>
  );

  if (embedded) return body;

  return (
    <div className="bg-white rounded-2xl border border-slate-150 shadow-xs overflow-hidden transition-all duration-200 hover:border-emerald-300">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between p-4 sm:p-5 text-right cursor-pointer hover:bg-slate-50/70 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-brand-emerald to-emerald-700 text-white font-black text-base flex items-center justify-center shrink-0">
            <PlayerAvatar avatarId={current} name={playerName} fallback="ع" />
          </div>
          <div>
            <h3 className="font-black text-slate-800 text-sm sm:text-base">صورة البروفايل</h3>
            <p className="text-xs text-slate-400 font-bold mt-0.5">اختر صورة تظهر لأصدقائك وفي الغرف ولوحة المتصدرين</p>
          </div>
        </div>
        <ChevronDown className={`w-5 h-5 text-slate-400 transition-transform duration-300 ${open ? 'rotate-180 text-emerald-600' : ''}`} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
            className="overflow-hidden border-t border-slate-100"
          >
            {body}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default AvatarPicker;
