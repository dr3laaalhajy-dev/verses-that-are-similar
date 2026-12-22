/**
 * The first screen after "الدخول إلى المدينة": two destinations, each a large view of its own 3D scene.
 * One above the other on an upright phone, side by side elsewhere; together they fill the screen.
 * Presentational only; CityExplorePage opens the chosen scene.
 */
import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { HubBackButton, HubHeader } from '../hub/HubList';
import { CITY_SCENES, type CitySceneId } from '../../lib/cityScenes';

export function CityScenePicker({ onPick, onBack }: { onPick: (id: CitySceneId) => void; onBack: () => void }) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#faf8f2] dark:bg-[#151518]" dir="rtl">
      <div className="min-h-full w-full max-w-5xl mx-auto flex flex-col pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] text-right">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-3 sm:mb-4">
          <HubHeader title="اختر وجهتك" sub="إلى أين تحب أن تذهب اليوم؟" />
          <HubBackButton label="العودة للتحديات" onClick={onBack} />
        </div>

        <div className="flex-1 grid gap-3 sm:gap-4 auto-rows-fr sm:grid-cols-2 landscape:grid-cols-2 sm:max-h-[640px]">
          {CITY_SCENES.map((scene) => (
            <button
              key={scene.id}
              type="button"
              data-city-scene={scene.id}
              onClick={() => onPick(scene.id)}
              className="group relative isolate overflow-hidden min-h-[230px] flex flex-col justify-end text-right rounded-[24px] bg-[#1c2b26] p-4 sm:p-6 [@media(max-height:600px)]:p-4 text-white cursor-pointer shadow-[0_8px_24px_rgba(28,25,23,0.16)] active:scale-[0.985] transition-transform focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#064e3b] dark:focus-visible:outline-regalGold-300"
            >
              <img
                src={scene.image}
                alt=""
                draggable={false}
                className="absolute inset-0 -z-10 w-full h-full object-cover transition-transform duration-700 ease-out motion-safe:group-hover:scale-105"
                style={{ objectPosition: scene.focus }}
              />
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 h-64 max-h-[80%] bg-gradient-to-t from-black/85 via-black/55 to-transparent" />
              <span className="text-xl sm:text-2xl [@media(max-height:600px)]:text-lg font-bold leading-snug">{scene.title}</span>
              <span className="mt-1 text-[13px] sm:text-sm leading-relaxed text-white/90 [@media(max-height:600px)]:hidden">{scene.sub}</span>
              <span className="mt-3 [@media(max-height:600px)]:mt-2 self-start pr-5 pl-4 py-2.5 rounded-full bg-[#fefefe] group-hover:bg-[#d1fae5] text-[#064e3b] text-sm font-bold inline-flex items-center gap-2 transition-colors">
                <span>انطلق</span>
                <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
