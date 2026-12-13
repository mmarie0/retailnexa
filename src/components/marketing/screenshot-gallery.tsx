'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { ScreenshotFrame } from './screenshot-frame';
import type { Shot } from './screenshots';

/**
 * Tabbed product graphics. One image is mounted at a time, so the page only loads the tab being
 * viewed. With a single shot there are no tabs. Built for the indigo band: light-on-dark controls,
 * a light frame, and a caption in plain text under the image so it reads on small screens, where
 * the text inside the graphic is small.
 */
export function ScreenshotGallery({ shots, label }: { shots: Shot[]; label: string }) {
  const [active, setActive] = useState(0);
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const shot = shots[active] ?? shots[0];
  if (!shot) return null;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    let next = i;
    if (e.key === 'ArrowRight') next = (i + 1) % shots.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + shots.length) % shots.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = shots.length - 1;
    else return;
    e.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div>
      {shots.length > 1 && (
        <div role="tablist" aria-label={label} className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1">
          {shots.map((s, i) => {
            const selected = i === active;
            return (
              <button
                key={s.src}
                ref={(el) => { tabRefs.current[i] = el; }}
                type="button"
                role="tab"
                id={`${baseId}-tab-${i}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(i)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={`flex-none rounded-full border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  selected ? 'border-white bg-white text-indigo' : 'border-white/30 text-white hover:border-white/70 hover:bg-white/10'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      )}
      <div role={shots.length > 1 ? 'tabpanel' : undefined} id={`${baseId}-panel`} aria-labelledby={shots.length > 1 ? `${baseId}-tab-${active}` : undefined}>
        <ScreenshotFrame key={shot.src} shot={shot} />
        <p className="mt-3 text-base font-semibold text-white">{shot.caption}</p>
      </div>
    </div>
  );
}
