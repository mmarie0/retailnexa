'use client';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { createBrowserSupabase } from '@/lib/supabase/browser';
import { useT } from '@/lib/i18n/client';
import { PhotoPrepareError, prepareItemPhoto } from '@/lib/wholesale/prepare-photo';

const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

/** Upload a prepared photo to this item's folder in the private item-images bucket. */
export async function uploadItemPhoto(org: string, itemId: string, file: Blob): Promise<string> {
  const path = `${org}/${itemId}/${crypto.randomUUID()}.jpg`;
  const { error } = await createBrowserSupabase().storage.from('item-images').upload(path, file, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('upload');
  return path;
}

/**
 * Take a photo with the rear camera, or choose one from the device.
 * The file is re-encoded in the browser before the caller sees it.
 */
export function PhotoActions({ onFile, busy, takeLabel, uploadLabel }: {
  onFile: (file: File) => void | Promise<void>;
  busy?: boolean;
  takeLabel?: string;
  uploadLabel?: string;
}) {
  const t = useT();
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<'unread' | 'too-big' | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    setWorking(true);
    try {
      const prepared = await prepareItemPhoto(file);
      const ready = new File([prepared.blob], 'photo.jpg', { type: prepared.type });
      await onFile(ready);
    } catch (error) {
      setProblem(error instanceof PhotoPrepareError ? error.code : 'unread');
    } finally {
      setWorking(false);
      if (camera.current) camera.current.value = '';
      if (picker.current) picker.current.value = '';
    }
  }

  const disabled = busy || working;
  return (
    <div className="flex flex-col gap-1">
      <input ref={camera} type="file" accept={ACCEPT} capture="environment" className="sr-only" aria-label={takeLabel ?? t('Take photo')} onChange={(e) => void pick(e.target.files?.[0])} />
      <input ref={picker} type="file" accept={ACCEPT} className="sr-only" aria-label={uploadLabel ?? t('Upload image')} onChange={(e) => void pick(e.target.files?.[0])} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={() => camera.current?.click()}>{working ? t('Preparing photo…') : (takeLabel ?? t('Take photo'))}</Button>
        <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={() => picker.current?.click()}>{uploadLabel ?? t('Upload image')}</Button>
      </div>
      {problem === 'too-big' && <p role="alert" className="text-sm font-semibold text-late">{t('Photos can be up to 3 MB.')}</p>}
      {problem === 'unread' && <p role="alert" className="text-sm font-semibold text-late">{t('This photo couldn’t be read. Take it again or choose a JPEG, PNG or WebP.')}</p>}
    </div>
  );
}
