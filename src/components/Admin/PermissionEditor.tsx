/**
 * What one admin sees and may do, chosen by the founder (AdminPermissionsPanel.tsx).
 * Rules and names: api/_lib/adminPermissions.ts; the server refuses whatever is not ticked.
 *   - "إدارة المستخدمين": every button stays for the admin, and one not ticked is refused.
 *   - The other sections: all of it, or only the ticked parts; nothing ticked hides the section.
 */
import React from 'react';
import { Check } from 'lucide-react';
import { sectionsOf, type AdminPermissions, type PermissionSection } from '../../../api/_lib/adminPermissions';

const TITLE = 'text-[13px] font-medium text-[#1c1917] dark:text-regalGold-100';
const SMALL = 'text-[11px] text-[#78716c] dark:text-regalGold-300/75';

function Boxes({ section, items, chosen, onToggle }: {
  section: PermissionSection;
  items: ReadonlyArray<readonly [string, string]>;
  chosen: string[];
  onToggle: (item: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-1.5 mt-2.5">
      {items.map(([item, label]) => {
        const on = chosen.includes(item);
        return (
          <button
            key={item}
            type="button"
            role="checkbox"
            aria-checked={on}
            data-permission={`${section}.${item}`}
            onClick={() => onToggle(item)}
            className={`min-h-10 px-2.5 py-2 rounded-xl border-[0.5px] flex items-center gap-2 text-right cursor-pointer transition-colors ${
              on
                ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[#a7f3d0] dark:border-holyEmerald-500/30'
                : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20'
            }`}
          >
            <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${on ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : 'border-[#a8a29e] dark:border-regalGold-500/40'}`}>
              {on && <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />}
            </span>
            <span className="text-xs font-medium text-[#1c1917] dark:text-regalGold-100">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function PermissionEditor({ role, manageUsers, value, onChange, allowed }: {
  role: 'ADMIN' | 'CO_FOUNDER';
  manageUsers: boolean;
  value: AdminPermissions;
  onChange: (value: AdminPermissions) => void;
  /** What the one choosing has to give; without it (the founder), all. */
  allowed?: (section: PermissionSection, item: string) => boolean;
}) {
  const set = (section: PermissionSection, list: string[] | undefined) => {
    const next = { ...value };
    if (list) next[section] = list;
    else delete next[section];
    onChange(next);
  };
  const toggle = (section: PermissionSection, all: string[], chosen: string[], item: string) => {
    let list = chosen.includes(item) ? chosen.filter((x) => x !== item) : [...chosen, item];
    // Handling needs seeing.
    if (item === 'view' && !list.includes('view')) list = list.filter((x) => x !== 'handle');
    if (item === 'handle' && list.includes('handle') && !list.includes('view')) list.push('view');
    // Every action on the players: the same as not choosing.
    set(section, (section === 'users' && list.length === all.length) || ((section === 'support' || section === 'groups') && !list.length) ? undefined : list);
  };

  return (
    <div className="space-y-2" data-permission-editor>
      {sectionsOf(role).map(({ id, title, items: known }) => {
        const items = allowed ? known.filter(([item]) => allowed(id, item)) : known;
        if (!items.length) return null;
        const all = items.map(([item]) => item);
        const list = value[id];
        const card = 'p-3 bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
        if (id === 'users') {
          if (!manageUsers) return null;
          return (
            <div key={id} className={card} data-permission-section={id}>
              <p className={TITLE}>المسموح له داخل {title}</p>
              <p className={SMALL}>كل الأزرار تبقى ظاهرة له، وما ليس عليه علامة صح يمنعه النظام</p>
              <Boxes section={id} items={items} chosen={list ?? all} onToggle={(item) => toggle(id, all, list ?? all, item)} />
            </div>
          );
        }
        if (id === 'room_details') {
          // Only a tick gives it, and it is drawn inside the group challenges of the statistics.
          if (value.stats && !value.stats.includes('rooms')) return null;
          return (
            <div key={id} className={card} data-permission-section={id}>
              <p className={TITLE}>{title}</p>
              <p className={SMALL}>داخل الإحصائيات، لمراجعة شكوى لاعب. لا يراها إلا من تضع له علامة صح</p>
              <Boxes section={id} items={items} chosen={list ?? []} onToggle={() => set(id, list?.length ? undefined : all)} />
            </div>
          );
        }
        if (id === 'support' || id === 'groups') {
          // What players write: only a tick gives it (the support to a plain admin too).
          return (
            <div key={id} className={card} data-permission-section={id}>
              <p className={TITLE}>{title}</p>
              <p className={SMALL}>{id === 'support' ? 'طلبات اللاعبين إلى الإدارة.' : 'بلاغات عن مجموعات اللاعبين، ومعها نسخة الرسائل المبلَّغ عنها.'} لا يراها إلا من تضع له علامة صح</p>
              <Boxes section={id} items={items} chosen={list ?? []} onToggle={(item) => toggle(id, all, list ?? [], item)} />
            </div>
          );
        }
        return (
          <div key={id} className={card} data-permission-section={id}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className={TITLE}>{title}</span>
              <div role="radiogroup" aria-label={title} className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
                {([['إظهار الكل', false], ['تخصيص', true]] as const).map(([label, custom]) => {
                  const on = custom === (list !== undefined);
                  return (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => { if (!on) set(id, custom ? [] : undefined); }}
                      className={`min-h-8 px-3 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${on ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'text-[#78716c] dark:text-regalGold-300/75'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            {list && (
              <>
                <Boxes section={id} items={items} chosen={list} onToggle={(item) => toggle(id, all, list, item)} />
                {list.length === 0 && <p className="mt-2 text-[11px] font-bold text-[#92400e] dark:text-regalGold-300">لم تختر شيئاً: لن يظهر له هذا القسم</p>}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
