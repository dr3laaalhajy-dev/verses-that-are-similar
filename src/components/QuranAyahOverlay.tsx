import React, { useMemo } from 'react';
import { getAyahBoundsForPage } from '../services/AyahSelectionService';

interface QuranAyahOverlayProps {
  pageNumber: number;
  selectedAyah?: { surah: number; ayah: number } | null;
  onSelectAyah: (surah: number, ayah: number) => void;
  darkMode?: boolean;
}

export const QuranAyahOverlay: React.FC<QuranAyahOverlayProps> = ({
  pageNumber,
  selectedAyah,
  onSelectAyah,
  darkMode,
}) => {
  const pageBounds = useMemo(() => getAyahBoundsForPage(pageNumber), [pageNumber]);

  if (!pageBounds || !pageBounds.b || pageBounds.b.length === 0) {
    return null;
  }

  return (
    <svg
      viewBox={pageBounds.v}
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-auto select-none overflow-visible"
      style={{ zIndex: 30 }}
    >
      {pageBounds.b.map((item, idx) => {
        const isSelected = !!selectedAyah && selectedAyah.surah === item.s && selectedAyah.ayah === item.a;
        return (
        <path
          key={`${item.s}_${item.a}_${idx}`}
          d={item.d}
          onClick={(e) => {
            e.stopPropagation();
            onSelectAyah(item.s, item.a);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
          className="cursor-pointer outline-none"
          style={{
            // Light see-through highlight on the tapped ayah; invisible hit-area otherwise
            fill: isSelected
              ? (darkMode ? 'rgba(212, 175, 55, 0.28)' : 'rgba(16, 185, 129, 0.22)')
              : 'rgba(0, 0, 0, 0.001)',
            stroke: 'transparent',
            strokeWidth: 0,
            pointerEvents: 'all',
            touchAction: 'manipulation',
          }}
        />
        );
      })}
    </svg>
  );
};

export default QuranAyahOverlay;
