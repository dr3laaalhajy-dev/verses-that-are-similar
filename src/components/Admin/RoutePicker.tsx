/**
 * "إلى أين يفتح الإشعار؟": the place is chosen step by step (lib/routeTree.ts). Writing "s" shows the settings,
 * and "/" shows what is inside; pressing a row does the same. An Arabic name finds its place too.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, CornerDownLeft, EyeOff, ShieldCheck, X } from 'lucide-react';
import { routeProblem, routeTitle, suggestRoutes, findRoute, type HiddenKey, type RouteChoice, type RouteNode } from '../../lib/routeTree';

interface RoutePickerProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  tree: readonly RouteNode[];
  hidden: Partial<Record<HiddenKey, boolean>>;
}

/** "/settings/" while choosing is "/settings". */
export const cleanRoute = (value: string): string => value.trim().replace(/(.)\/+$/, '$1');

export const RoutePicker: React.FC<RoutePickerProps> = ({ id, value, onChange, tree, hidden }) => {
  const [isOpen, setIsOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const away = (e: MouseEvent | TouchEvent) => { if (!box.current?.contains(e.target as Node)) setIsOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  const choices = useMemo(() => (isOpen ? suggestRoutes(value, tree) : []), [isOpen, value, tree]);
  const isExternal = /^https?:\/\//i.test(value.trim());
  const chosen = cleanRoute(value);
  /** Inside a section: the section itself can be chosen too. */
  const section = value.trim().endsWith('/') ? findRoute(chosen, tree) : null;
  const title = routeTitle(chosen, tree);
  const problem = isOpen ? null : routeProblem(chosen, tree);

  const pick = (path: string) => { onChange(path); setIsOpen(false); };
  const enter = (choice: RouteChoice) => {
    if (!choice.inside) { pick(choice.path); return; }
    onChange(`${choice.path}/`);
    field.current?.focus();
  };

  return (
    <div ref={box} className="relative" dir="rtl" onKeyDown={(e) => { if (e.key === 'Escape') setIsOpen(false); }}>
      <div className="relative">
        <input
          ref={field}
          id={id}
          type="text"
          dir="ltr"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={`${id}-list`}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(e) => { onChange(e.target.value); setIsOpen(true); }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !isOpen) return;
            e.preventDefault();
            if (section && !section.isStep) pick(section.path);
            else if (choices.length) enter(choices[0]);
          }}
          placeholder="اكتب s أو اسم المكان بالعربية"
          className="w-full pr-3.5 pl-20 py-2.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 focus:bg-white dark:focus:bg-obsidian-900 focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400 font-medium text-base sm:text-sm text-[#1c1917] dark:text-regalGold-100 text-left placeholder:text-right"
        />
        <div className="absolute left-1.5 inset-y-0 flex items-center">
          {value && (
            <button type="button" onClick={() => { onChange(''); field.current?.focus(); }} aria-label="مسح المكان" className="w-8 h-9 flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 cursor-pointer">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => setIsOpen((o) => !o)} aria-label="عرض الأماكن" className="w-8 h-9 flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 cursor-pointer">
            <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {isOpen && !isExternal && (
        <div id={`${id}-list`} role="listbox" className="absolute top-full inset-x-0 mt-1.5 z-[1100] max-h-72 overflow-y-auto overscroll-contain bg-white dark:bg-obsidian-900 rounded-2xl shadow-lg border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-1.5">
          {section && !section.isStep && (
            <button type="button" role="option" aria-selected={false} onClick={() => pick(section.path)} className="w-full min-h-11 px-2.5 rounded-xl flex items-center gap-2 text-right text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 cursor-pointer">
              <CornerDownLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>افتح «{section.label}» نفسها</span>
            </button>
          )}
          {choices.map((c) => (
            <button
              key={c.path}
              type="button"
              role="option"
              aria-selected={c.path === chosen}
              onClick={() => enter(c)}
              className="w-full min-h-11 px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-right text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold truncate">{c.label}</span>
                <span dir="ltr" className="block text-[11px] text-[#78716c] dark:text-regalGold-300/75 text-right truncate">{c.path}</span>
              </span>
              {c.hiddenBy && hidden[c.hiddenBy] && (
                <span className="shrink-0 flex items-center gap-1 text-[11px] text-[#b91c1c] dark:text-rose-300"><EyeOff className="w-3.5 h-3.5" aria-hidden="true" />مخفي الآن</span>
              )}
              {c.isAdmin && (
                <span className="shrink-0 flex items-center gap-1 text-[11px] text-[#92400e] dark:text-regalGold-300"><ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />للمشرفين</span>
              )}
              {c.inside && <ChevronLeft className="w-4 h-4 shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />}
            </button>
          ))}
          {!choices.length && <p className="p-3 text-center text-xs text-[#78716c] dark:text-regalGold-300/75">لا يوجد مكان بهذا الاسم</p>}
        </div>
      )}

      <p role="status" className={`text-[11px] mt-1 ${problem ? 'text-[#b91c1c] dark:text-rose-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
        {problem || (chosen ? (title ? `يفتح: ${title}` : isExternal ? 'رابط خارجي: يُفتح من الجرس داخل التطبيق فقط' : 'رابط قديم ما زال يعمل') : 'اتركه فارغاً ليفتح الرئيسية')}
      </p>
    </div>
  );
};

export default RoutePicker;
