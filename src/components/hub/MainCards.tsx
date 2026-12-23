/**
 * The two main things of the challenges screen, each a wide card with a drawing: the group
 * challenge (charcoal and gold) and the 3D walk (deep green). The whole card is the button.
 * Presentational only.
 */
import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface MainCardProps {
  id: string;
  title: string;
  sub: string;
  action: string;
  /** Card background, second line and button colors. */
  colors: { card: string; sub: string; button: string };
  drawing: React.ReactNode;
  onOpen: () => void;
}

function MainCard({ id, title, sub, action, colors, drawing, onOpen }: MainCardProps) {
  return (
    <button
      type="button"
      data-hub-row={id}
      onClick={onOpen}
      className={`group relative isolate overflow-hidden block w-full min-h-[138px] sm:min-h-[156px] p-[18px] sm:p-6 rounded-[20px] bg-gradient-to-bl ${colors.card} dark:ring-1 dark:ring-inset dark:ring-white/10 text-right text-white cursor-pointer active:scale-[0.985] transition-transform focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#064e3b] dark:focus-visible:outline-regalGold-300`}
    >
      <svg
        viewBox="0 0 200 110"
        aria-hidden="true"
        className="absolute -z-10 bottom-0 left-2 sm:left-5 w-[48%] max-w-[180px] sm:max-w-[215px]"
      >
        {drawing}
      </svg>
      <span className="block text-[19px] sm:text-xl font-bold leading-snug">{title}</span>
      <span className={`block mt-0.5 text-xs sm:text-[13px] leading-normal ${colors.sub}`}>{sub}</span>
      <span className={`mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-bold whitespace-nowrap transition-colors ${colors.button}`}>
        {action}
        <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" aria-hidden="true" />
      </span>
    </button>
  );
}

/** Winners' stand: second, first and third place. */
const PLACES = [
  { place: 2, x: 50, y: 42, number: 97, color: '#55657d', box: 'M26 110V77a6 6 0 0 1 6-6h42v39z' },
  { place: 3, x: 150, y: 52, number: 103, color: '#55657d', box: 'M126 110V81h42a6 6 0 0 1 6 6v23z' },
  { place: 1, x: 100, y: 20, number: 78, color: '#fbbf24', box: 'M74 110V54a6 6 0 0 1 6-6h40a6 6 0 0 1 6 6v56z' },
];

export function GroupChallengeCard({ onOpen }: { onOpen: () => void }) {
  return (
    <MainCard
      id="group"
      title="التحدي الجماعي"
      sub="سابق أصحابك مباشرة"
      action="نافس"
      colors={{
        card: 'from-[#334155] to-[#141c2b]',
        sub: 'text-[#cbd5e1]',
        button: 'bg-[#fbbf24] group-hover:bg-[#fcd34d] text-[#1e293b]',
      }}
      drawing={PLACES.map(({ place, x, y, number, color, box }) => (
        <g key={place} fill={color}>
          <circle cx={x} cy={y} r="9" />
          <path d={`M${x - 15} ${y + 27}c0-20 30-20 30 0z`} />
          <path d={box} />
          <text x={x} y={number} textAnchor="middle" fontSize="17" fontWeight="800" fill="#141c2b">{place}</text>
        </g>
      ))}
      onOpen={onOpen}
    />
  );
}

export function CityCard({ onOpen }: { onOpen: () => void }) {
  return (
    <MainCard
      id="city-explore"
      title="التجوال ثلاثي الأبعاد"
      sub="مدينة متين والمسجد الأقصى"
      action="ادخل"
      colors={{
        card: 'from-[#0b6b50] to-[#04392b]',
        sub: 'text-[#a7f3d0]',
        button: 'bg-[#fefefe] group-hover:bg-[#d1fae5] text-[#064e3b]',
      }}
      drawing={
        <>
          <path fill="#0f8060" d="M0 100h200v10H0zM160 28h14v74h-14zM28 66h120v36H28zM56 50h64v18H56z" />
          <path fill="#34d399" d="M56 50c0-26 24-28 32-40 8 12 32 14 32 40zM86.750 3h2.500v8h-2.500zM160 28q7-16 14 0z" />
          <rect x="156" y="42" width="22" height="5" rx="2" fill="#34d399" />
          <path fill="#04392b" d="M78 102V86a10 10 0 0 1 20 0v16zM40 102V88a7 7 0 0 1 14 0v14zM122 102V88a7 7 0 0 1 14 0v14z" />
        </>
      }
      onOpen={onOpen}
    />
  );
}
