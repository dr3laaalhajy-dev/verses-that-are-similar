import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * One item of the privacy policy / terms of use: a white card with a header that opens and
 * closes it (number circle, title, a chevron that turns when open).
 */
export const PolicySection: React.FC<{
  num: string;
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ num, title, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <section className="bg-white rounded-2xl border-[0.5px] border-[#e7e0cc] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="w-full flex items-center gap-3 px-4 py-3.5 text-right cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#064e3b]/40"
      >
        <span className="w-7 h-7 rounded-full bg-[#d1fae5] text-[#064e3b] flex items-center justify-center text-xs font-extrabold shrink-0">
          {num}
        </span>
        <span className="flex-1 text-[15px] font-bold text-[#1c1917]">{title}</span>
        <ChevronDown
          className={`w-5 h-5 text-[#78716c] shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div id={bodyId} className="px-4 pb-4 text-sm leading-[1.8] text-[#44403c] space-y-2.5">
          {children}
        </div>
      )}
    </section>
  );
};

export default PolicySection;
