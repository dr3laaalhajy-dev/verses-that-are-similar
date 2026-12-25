/**
 * One leaf of the Mushaf turning around the right edge (the spine of an Arabic book). It is cut into
 * narrow strips, each bent a little more than the one before it, so the paper curls as it is pulled
 * instead of turning like a stiff door. Next: the leaf goes from the left over to the right. Previous:
 * it comes back the same way.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { animate } from 'framer-motion';
import { leafAngles } from '../../lib/mushafSwipe';
import { PAGE_TURN_SECONDS } from '../../lib/pageTurnSound';

const STRIPS = 14;
const pad = (page: number) => page.toString().padStart(3, '0');
/** Height of the page picture for a width of 800 (the first two pages are shorter). */
const pictureHeight = (page: number) => (page === 1 ? 836 : page === 2 ? 773 : 1294);

export default function PageLeaf({ page, direction, darkMode, onDone }: {
  page: number;
  direction: 'next' | 'prev';
  darkMode: boolean;
  onDone: () => void;
}) {
  const leafRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const strips = useRef<(HTMLDivElement | null)[]>([]);
  const shades = useRef<(HTMLDivElement | null)[]>([]);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  // Before the first paint, so the leaf never shows flat for a frame.
  useLayoutEffect(() => {
    const from = direction === 'next' ? 0 : 0.7; // before that it is still off the page
    const to = direction === 'next' ? 1 : 0;
    const place = (progress: number) => {
      const angles = leafAngles(progress, STRIPS);
      angles.forEach((angle, i) => {
        const strip = strips.current[i];
        const shade = shades.current[i];
        if (strip) strip.style.transform = `rotateY(${(angle - (i ? angles[i - 1] : 0)).toFixed(2)}deg)`;
        if (shade) shade.style.opacity = (Math.sin((angle * Math.PI) / 180) * 0.2).toFixed(3);
      });
      if (leafRef.current) leafRef.current.style.opacity = String(Math.min(1, ((direction === 'next' ? 1 : from) - progress) / 0.12));
      if (shadowRef.current) shadowRef.current.style.opacity = Math.sin(Math.PI * Math.min(1, progress / 0.7)).toFixed(3);
    };
    place(from);
    const run = animate(from, to, {
      duration: PAGE_TURN_SECONDS, // as long as its sound
      // Previous: the leaf is down when the paper snaps, then settles
      ease: direction === 'next' ? 'linear' : 'easeOut',
      onUpdate: place, onComplete: () => doneRef.current(),
    });
    return () => run.stop();
  }, [direction]);

  const paper = darkMode ? '#121619' : '#fcfaf5';
  const picture = (i: number): React.CSSProperties => ({
    backgroundImage: `url(/quran-pages/${pad(page)}.webp)`,
    backgroundSize: `${STRIPS * 100}% 100%`,
    backgroundPosition: `${100 - (i * 100) / (STRIPS - 1)}% 0`,
    filter: darkMode ? 'invert(0.92) hue-rotate(180deg) brightness(0.88) contrast(1.12)' : undefined,
  });

  const strip = (i: number): React.ReactNode => (
    <div
      key={i}
      ref={(el) => { strips.current[i] = el; }}
      className="absolute inset-y-0"
      style={{
        // Half a pixel over the neighbour, so no line shows between them
        right: i ? 'calc(100% - 0.5px)' : 0,
        width: i ? '100%' : `${100 / STRIPS}%`,
        transformOrigin: 'right center',
        transformStyle: 'preserve-3d',
      }}
    >
      <div className="absolute inset-0" style={{ backgroundColor: paper }}>
        <div className="absolute inset-0" style={picture(i)} />
        <div ref={(el) => { shades.current[i] = el; }} className="absolute inset-0 bg-black opacity-0" />
      </div>
      {/* The back of the paper: the writing shows through faintly */}
      <div className="absolute inset-0" style={{ transform: 'translateZ(-0.6px)', backgroundColor: darkMode ? '#1b2126' : '#f3eee2' }}>
        <div className="absolute inset-0 opacity-[0.07]" style={picture(i)} />
      </div>
      {i + 1 < STRIPS && strip(i + 1)}
    </div>
  );

  return (
    <div data-page-leaf={direction} aria-hidden="true" className="absolute inset-0 z-20 pointer-events-none">
      {/* The shadow of the leaf on the page under it */}
      <div ref={shadowRef} className="absolute inset-x-0 -inset-y-[50vh] opacity-0 bg-gradient-to-l from-black/20 via-black/5 to-transparent" />
      <div
        ref={leafRef}
        className="absolute inset-x-0 top-1/2 -translate-y-1/2"
        style={{ aspectRatio: `800 / ${pictureHeight(page)}`, perspective: 2200 }}
      >
        {strip(0)}
      </div>
    </div>
  );
}
