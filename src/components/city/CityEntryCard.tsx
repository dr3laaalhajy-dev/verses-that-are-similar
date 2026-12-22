/**
 * The way into the 3D city from the challenges screen: one wide picture of the city with a
 * short line and a gold button. The whole card is the button.
 */
import React from 'react';
import { ArrowLeft, Box } from 'lucide-react';
import { cityScene } from '../../lib/cityScenes';

export function CityEntryCard({ onOpen }: { onOpen: () => void }) {
  const scene = cityScene('city');
  return (
    <button
      type="button"
      data-hub-row="city-explore"
      onClick={onOpen}
      className="group relative isolate overflow-hidden w-full min-h-[172px] sm:min-h-[200px] flex flex-col justify-between p-4 sm:p-5 rounded-[22px] bg-[#0f2f27] text-right text-white cursor-pointer shadow-[0_8px_22px_rgba(6,78,59,0.18)] active:scale-[0.985] transition-transform focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#064e3b] dark:focus-visible:outline-regalGold-300"
    >
      <img
        src={scene.image}
        alt=""
        draggable={false}
        className="absolute inset-0 -z-10 w-full h-full object-cover transition-transform duration-700 ease-out motion-safe:group-hover:scale-105"
        style={{ objectPosition: scene.focus }}
      />
      <span aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-[#04251c]/95 via-[#04251c]/55 to-transparent" />

      <span className="self-start inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#04251c]/75 text-[11px] font-medium">
        <Box className="w-3.5 h-3.5 text-[#fcd34d]" aria-hidden="true" />
        ثلاثية الأبعاد
      </span>

      <span className="w-full flex items-end justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-lg sm:text-xl font-bold leading-snug">تجوّل بحرية</span>
          <span className="block mt-0.5 text-[13px] leading-relaxed text-white/90">في مدينة متين والمسجد الأقصى</span>
        </span>
        <span className="shrink-0 inline-flex items-center gap-1.5 pr-4 pl-3 py-2.5 rounded-full bg-[#fbbf24] group-hover:bg-[#fcd34d] text-[#422006] text-sm font-bold whitespace-nowrap transition-colors">
          ادخل
          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}
