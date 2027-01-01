import React from 'react';

interface QiblaDialProps {
  /** Where the phone points, from the true north. 0 when there is no compass: the north is up. */
  heading: number;
  /** null: no direction may be given now. */
  qibla: number | null;
  sun: number | null;
  facing: boolean;
  /** The mark of the phone's top. */
  pointer: boolean;
}

const INK = {
  tick: 'stroke-[#c9bfa9] dark:stroke-zinc-600',
  green: 'fill-[#0b5a45] dark:fill-emerald-300',
};
const SIDES = [['شمال', 0], ['شرق', 90], ['جنوب', 180], ['غرب', 270]] as const;

export const Kaaba = () => (
  <g>
    <path d="M-15-10 0-15 15-10V12L0 17-15 12z" fill="#1d1b19" stroke="#b9a67a" strokeWidth=".9" strokeLinejoin="round" />
    <path d="M-15-4 0-9 15-4V0L0-5-15 0z" fill="#d6ab45" />
    <path d="M-15-10 0-5 15-10M0-5V17" stroke="#47413a" strokeWidth=".8" fill="none" />
    <path d="M5 15.3V6l5-1.6v9.3z" fill="#d6ab45" />
  </g>
);

/** The dial: it turns against the phone, so what it shows lies where it really is. */
export const QiblaDial: React.FC<QiblaDialProps> = ({ heading, qibla, sun, facing, pointer }) => (
  <svg viewBox="-152 -152 304 304" className="w-full h-full" role="img" aria-label={qibla === null ? 'قرص البوصلة' : `القبلة على ${Math.round(qibla)} درجة من الشمال`}>
    <circle r="128" strokeWidth="1.5" className={`stroke-[#e5dece] dark:stroke-zinc-700 ${facing ? 'fill-[#dcefe3] dark:fill-emerald-900/60' : 'fill-transparent'}`} />
    <g transform={`rotate(${-heading})`}>
      {Array.from({ length: 60 }, (_, i) => (
        <path key={i} d={`M0-122v${i % 5 ? 7 : 12}`} transform={`rotate(${i * 6})`} strokeWidth={i % 5 ? 1 : 2} className={INK.tick} />
      ))}
      {SIDES.map(([name, at]) => (
        <g key={name} transform={`rotate(${at}) translate(0 -78) rotate(${heading - at})`}>
          <text textAnchor="middle" dominantBaseline="central" fontSize="13" className={at ? 'fill-[#756d62] dark:fill-zinc-400' : 'fill-[#8a6a2a] dark:fill-regalGold-400 font-bold'}>{name}</text>
        </g>
      ))}
      {sun !== null && (
        <g data-qibla-sun transform={`rotate(${sun}) translate(0 -139)`} fill="#e9a820" stroke="#e9a820" strokeWidth="1.8" strokeLinecap="round">
          <circle r="5" />
          {Array.from({ length: 8 }, (_, i) => <path key={i} d="M0-9v-3" transform={`rotate(${i * 45})`} />)}
        </g>
      )}
      {qibla !== null && (
        <g data-qibla-needle>
          <path d="M0-54 7 0H-7z" transform={`rotate(${qibla})`} className={INK.green} />
          <g transform={`rotate(${qibla}) translate(0 -106) rotate(${heading - qibla})`}>
            <circle r="25" strokeWidth="1.5" className="fill-[#fffdf8] dark:fill-obsidian-900 stroke-[#8a6a2a] dark:stroke-regalGold-400" />
            <Kaaba />
          </g>
        </g>
      )}
    </g>
    <circle r="9" strokeWidth="3" className="fill-[#fffdf8] dark:fill-obsidian-900 stroke-[#0b5a45] dark:stroke-emerald-300" />
    {pointer && <path d="M-8-150H8L0-138z" className={INK.green} />}
  </svg>
);
