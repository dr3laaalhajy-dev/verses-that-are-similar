/**
 * The first screen after "الدخول إلى المدينة": one card per 3D scene, then the sources.
 * Presentational only; CityExplorePage opens the chosen scene.
 */
import React from 'react';
import { ArrowLeft, Building2, ExternalLink, Map as MapIcon } from 'lucide-react';
import { HubBackButton, HubGroup, HubGroupLabel, HubHeader, HubRow } from '../hub/HubList';
import { CITY_SCENES, type CitySceneId } from '../../lib/cityScenes';

/** A dome on its drum over a plain wall. */
function DomeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 2.5v2" />
      <path d="M7 11.5c0-4 2.2-6.2 5-7 2.8.8 5 3 5 7" />
      <path d="M7 11.5h10v3H7z" />
      <path d="M3 21v-6.5h18V21z" />
      <path d="M10.2 21v-2.2a1.8 1.8 0 0 1 3.6 0V21" />
    </svg>
  );
}

const LOOK: Record<CitySceneId, { icon: React.ReactNode; bg: string; color: string }> = {
  city: { icon: <Building2 className="w-6 h-6" />, bg: '#d1fae5', color: '#065f46' },
  aqsa: { icon: <DomeIcon className="w-6 h-6" />, bg: '#fef3c7', color: '#92400e' },
};

export function CityScenePicker({ onPick, onBack }: { onPick: (id: CitySceneId) => void; onBack: () => void }) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#faf8f2] dark:bg-[#151518]" dir="rtl">
      <div className="w-full max-w-2xl mx-auto px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] text-right">
        <div className="mb-4">
          <HubBackButton label="العودة للتحديات" onClick={onBack} />
        </div>
        <HubHeader title="اختر وجهتك" sub="مشاهد ثلاثية الأبعاد تتجوّل فيها بنفسك" />

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {CITY_SCENES.map((scene) => (
            <button
              key={scene.id}
              type="button"
              data-city-scene={scene.id}
              onClick={() => onPick(scene.id)}
              className="group flex flex-col items-start text-right bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 cursor-pointer hover:bg-[#fffdf8] dark:hover:bg-obsidian-850 active:scale-[0.99] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#064e3b]"
            >
              <span
                aria-hidden="true"
                className="w-12 h-12 rounded-2xl flex items-center justify-center dark:!bg-obsidian-800"
                style={{ background: LOOK[scene.id].bg, color: LOOK[scene.id].color }}
              >
                {LOOK[scene.id].icon}
              </span>
              <span className="mt-3 text-base font-medium text-[#1c1917] dark:text-regalGold-100">{scene.title}</span>
              <span className="mt-1 flex-1 text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{scene.sub}</span>
              <span className="mt-4 w-full px-3 py-2.5 rounded-xl bg-[#064e3b] group-hover:bg-[#065f46] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors">
                <span>دخول</span>
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>

        <HubGroupLabel>المصادر والشكر</HubGroupLabel>
        <HubGroup>
          <HubRow
            id="osm"
            as="a"
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            icon={<MapIcon className="w-5 h-5" />}
            bg="#dbeafe"
            color="#1e3a8a"
            title="OpenStreetMap"
            sub="مواقع مباني الحرم القدسي من بيانات © المساهمين في OpenStreetMap، برخصة ODbL"
            trailing={<ExternalLink className="w-4 h-4 text-[#a8a29e] shrink-0" aria-hidden="true" />}
          />
        </HubGroup>
      </div>
    </div>
  );
}
