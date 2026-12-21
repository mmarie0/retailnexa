'use client';
/* eslint-disable @next/next/no-img-element -- suggestions come through our own preview route, not optimizable */
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, FormMessage, cx } from '@/components/ui';
import { useT } from '@/lib/i18n/client';
import type { ActionState } from '@/lib/actions';
import { nextWait } from '@/lib/wholesale/lookup-pace';
import { approvePhoto, lookupPhotos, queuePhotoLookups, setItemImage, setPhotoReview } from '../../actions';
import { PhotoActions, uploadItemPhoto } from '../../photo-actions';

export interface ReviewItem { id: string; name: string; upc: string; brand: string | null; status: 'pending' | 'ready' | 'none'; count: number }

export function PhotoReview({ org, items, unqueued, canWrite }: { org: string; items: ReviewItem[]; unqueued: number; canWrite: boolean }) {
  const t = useT();
  const router = useRouter();
  const [msg, setMsg] = useState<ActionState>({ ok: false, message: null });
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; left: number } | null>(null);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const pending = items.filter((i) => i.status === 'pending').length;

  // One lookup at a time, at most every 12 seconds (UPCitemdb's free plan allows 6 a minute; #238 L3).
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  async function findAll() {
    stop.current = false;
    setRunning(true); setMsg({ ok: false, message: null });
    let done = 0;
    for (let round = 0; round < 300 && !stop.current; round++) {
      const startedAt = Date.now();
      const r = await lookupPhotos();
      done += r.looked ?? 0;
      setProgress({ done, left: r.left ?? 0 });
      if (r.looked) startTransition(() => router.refresh());
      const wait = nextWait(r, Date.now(), startedAt);
      if (wait === null) { if (r.message || !r.ok) setMsg(r); break; }
      await new Promise((res) => setTimeout(res, wait));
    }
    setRunning(false);
    router.refresh();
  }
  async function act(id: string, fn: () => Promise<ActionState>) {
    setBusy(id); setMsg({ ok: false, message: null });
    const r = await fn();
    setBusy(null); setMsg(r);
    if (r.ok) router.refresh();
  }
  async function upload(id: string, f: File) {
    await act(id, async () => {
      try {
        const path = await uploadItemPhoto(org, id, f);
        return setItemImage(id, path);
      } catch {
        return { ok: false, message: 'The upload didn’t go through. Try again.' };
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {canWrite && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold">{pending ? t('{v0} products waiting for a photo search', { v0: pending }) : t('No products waiting for a search')}</p>
            <p className="text-sm text-muted">{t('The free lookup searches about 5 products a minute and 100 a day, so large imports may take more than one day.')}</p>
            {progress && <p className="num text-sm" aria-live="polite">{t('Looked up {v0} · {v1} left', { v0: progress.done, v1: progress.left })}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {unqueued > 0 && (
              <Button variant="secondary" size="sm" disabled={running} onClick={() => void act('queue', queuePhotoLookups)}>{t('Add {v0} other products with a UPC', { v0: unqueued })}</Button>
            )}
            {running
              ? <Button variant="secondary" onClick={() => { stop.current = true; }}>{t('Stop searching')}</Button>
              : <Button disabled={!pending} onClick={() => void findAll()}>{t('Find photos')}</Button>}
          </div>
        </Card>
      )}
      <FormMessage state={msg} />
      <ul className="flex flex-col gap-2">
        {items.filter((i) => i.status !== 'pending').map((it) => (
          <li key={it.id}>
            <Card className="flex flex-col gap-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold">{it.name}</p>
                  <p className="num text-sm text-muted">{t('UPC')} {it.upc}{it.brand ? ` · ${it.brand}` : ''}</p>
                </div>
                {it.status === 'none' && <Badge tone="warning">{t('No photo found')}</Badge>}
              </div>
              {it.status === 'ready' && (
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Suggested photos for {v0}', { v0: it.name })}>
                  {Array.from({ length: it.count }, (_, i) => (
                    <button key={i} type="button" role="radio" aria-checked={(picked[it.id] ?? 0) === i} aria-label={t('Photo {v0}', { v0: i + 1 })}
                      onClick={() => setPicked((p) => ({ ...p, [it.id]: i }))}
                      className={cx('size-28 overflow-hidden rounded-xl border-2 bg-soft', (picked[it.id] ?? 0) === i ? 'border-accent-strong' : 'border-transparent')}>
                      <img src={`/app/wholesale/inventory/photos/preview?item=${it.id}&i=${i}`} alt="" loading="lazy" className="size-full object-contain" />
                    </button>
                  ))}
                </div>
              )}
              {canWrite && (
                <div className="flex flex-wrap gap-2">
                  {it.status === 'ready' && (
                    <Button size="sm" disabled={busy === it.id} onClick={() => void act(it.id, () => approvePhoto(it.id, picked[it.id] ?? 0))}>{t('Use this photo')}</Button>
                  )}
                  <PhotoActions busy={busy === it.id} uploadLabel={t('Upload my own')} onFile={(f) => upload(it.id, f)} />
                  {it.status === 'none' && <Button size="sm" variant="secondary" disabled={busy === it.id} onClick={() => void act(it.id, () => setPhotoReview(it.id, 'pending'))}>{t('Search again')}</Button>}
                  <Button size="sm" variant="ghost" disabled={busy === it.id} onClick={() => void act(it.id, () => setPhotoReview(it.id, 'done'))}>{t('Skip')}</Button>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
      {items.length >= 500 && <p className="text-sm text-muted">{t('Showing the first 500.')}</p>}
    </div>
  );
}
