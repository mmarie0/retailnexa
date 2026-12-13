import Image from 'next/image';
import { SHOT_HEIGHT, SHOT_WIDTH, type Shot } from './screenshots';

/** Full-width framed product graphic. Server-safe, so the hero image can preload. */
export function ScreenshotFrame({ shot, priority = false }: { shot: Shot; priority?: boolean }) {
  return (
    <div className="overflow-hidden rounded-[22px] border border-line bg-card shadow-[var(--shadow-card)]">
      <Image
        src={shot.src}
        alt={shot.alt}
        width={SHOT_WIDTH}
        height={SHOT_HEIGHT}
        priority={priority}
        sizes="(min-width: 1152px) 1152px, calc(100vw - 2rem)"
        className="block h-auto w-full"
      />
    </div>
  );
}
