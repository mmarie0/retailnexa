'use client';
/* eslint-disable @next/next/no-img-element -- photos are short-lived signed links or local previews, not optimizable */
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field, Input } from '@/components/ui';
import { Tx } from '@/components/tx';
import { useT } from '@/lib/i18n/client';
import { acceptedBarcode, upcConflicts } from '@/lib/wholesale/item-photo';
import { decodeBarcode } from '@/lib/wholesale/barcode-decode';
import type { ActionState } from '@/lib/actions';
import { PhotoActions, uploadItemPhoto } from '../photo-actions';
import { useUpcIndex } from '../upc-index';

export interface PendingPhotos { photo: File | null; barcode: File | null }

/**
 * Product photo, barcode photo and UPC for one wholesale item.
 * An existing item uploads right away. A new item keeps the files until the
 * form saves and the parent uploads them with the new id.
 */
export function ItemPhotos({ org, itemId, imageUrl, barcodeUrl, defaultUpc, onPending, setImage, saveBarcode }: {
  org: string;
  itemId: string | null;
  imageUrl: string | null;
  barcodeUrl: string | null;
  defaultUpc: string;
  onPending?: (files: PendingPhotos) => void;
  setImage: (item: string, path: string | null) => Promise<ActionState>;
  saveBarcode: (item: string, path: string | null, upc?: string | null) => Promise<ActionState>;
}) {
  const t = useT();
  const router = useRouter();
  const siblings = useUpcIndex();
  const [upc, setUpc] = useState(defaultUpc);
  const [photo, setPhoto] = useState<File | null>(null);
  const [barcode, setBarcode] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(imageUrl);
  const [barcodePreview, setBarcodePreview] = useState<string | null>(barcodeUrl);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const fieldId = `${itemId ?? 'new'}-upc`;
  const conflicts = useMemo(() => upcConflicts(siblings, upc, itemId), [siblings, upc, itemId]);

  useEffect(() => { onPending?.({ photo, barcode }); }, [photo, barcode, onPending]);
  useEffect(() => () => { if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview); }, [photoPreview]);
  useEffect(() => () => { if (barcodePreview?.startsWith('blob:')) URL.revokeObjectURL(barcodePreview); }, [barcodePreview]);

  function showLocal(file: File, current: string | null, setPreview: (url: string) => void) {
    if (current?.startsWith('blob:')) URL.revokeObjectURL(current);
    setPreview(URL.createObjectURL(file));
  }

  async function onProduct(file: File) {
    setNote(null);
    if (!itemId) {
      setPhoto(file);
      showLocal(file, photoPreview, setPhotoPreview);
      return;
    }
    setBusy(true);
    try {
      const path = await uploadItemPhoto(org, itemId, file);
      const result = await setImage(itemId, path);
      setNote({ ok: result.ok, text: result.message ?? '' });
      if (result.ok) {
        showLocal(file, photoPreview, setPhotoPreview);
        router.refresh();
      }
    } catch {
      setNote({ ok: false, text: t('The upload didn’t go through. Try again.') });
    } finally {
      setBusy(false);
    }
  }

  async function onBarcode(file: File) {
    setNote(null);
    setBusy(true);
    try {
      const decoded = await decodeBarcode(file);
      const nextUpc = decoded ?? upc;
      if (decoded) setUpc(decoded);
      if (!decoded) setNote({ ok: false, text: t('Couldn’t read a barcode in that photo. Type the UPC instead.') });
      if (!itemId) {
        setBarcode(file);
        showLocal(file, barcodePreview, setBarcodePreview);
        return;
      }
      const path = await uploadItemPhoto(org, itemId, file);
      const code = acceptedBarcode(nextUpc);
      const result = await saveBarcode(itemId, path, code);
      if (!result.ok) setNote({ ok: false, text: result.message ?? t('The upload didn’t go through. Try again.') });
      else {
        showLocal(file, barcodePreview, setBarcodePreview);
        if (decoded) setNote({ ok: true, text: t('Barcode saved.') });
        router.refresh();
      }
    } catch {
      setNote({ ok: false, text: t('The upload didn’t go through. Try again.') });
    } finally {
      setBusy(false);
    }
  }

  async function clearPhoto(kind: 'product' | 'barcode') {
    if (!itemId) {
      if (kind === 'product') { setPhoto(null); setPhotoPreview(null); }
      else { setBarcode(null); setBarcodePreview(null); }
      return;
    }
    setBusy(true);
    const result = kind === 'product' ? await setImage(itemId, null) : await saveBarcode(itemId, null);
    setBusy(false);
    setNote({ ok: result.ok, text: result.message ?? '' });
    if (result.ok) {
      if (kind === 'product') setPhotoPreview(null);
      else setBarcodePreview(null);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-3 sm:col-span-3">
      <Field label={t('UPC / barcode (optional)')} htmlFor={fieldId}>
        <Input id={fieldId} name="upc" value={upc} maxLength={40} inputMode="numeric" autoComplete="off" onChange={(e) => setUpc(e.target.value)} />
      </Field>
      {conflicts.length === 1 && <p role="status" className="text-sm font-semibold text-late">{t('Another product, {v0}, already uses this UPC.', { v0: conflicts[0].name })}</p>}
      {conflicts.length > 1 && <p role="status" className="text-sm font-semibold text-late">{t('More than one product already uses this UPC.')}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-muted">{t('Product photo')}</p>
          {photoPreview && <img src={photoPreview} alt="" className="size-28 rounded-xl object-cover" />}
          <PhotoActions busy={busy} takeLabel={t('Take a photo of the item')} onFile={onProduct} />
          {photoPreview && <button type="button" className="self-start text-xs font-semibold text-muted hover:text-late" disabled={busy} onClick={() => void clearPhoto('product')}>{t('Remove photo')}</button>}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-muted">{t('Barcode photo')}</p>
          {barcodePreview && <img src={barcodePreview} alt="" className="h-28 w-full max-w-56 rounded-xl object-contain bg-soft" />}
          <PhotoActions busy={busy} takeLabel={t('Take a photo of the barcode')} onFile={onBarcode} />
          <p className="text-sm text-muted">{t('Snap the barcode to fill the UPC. You can edit the number before saving.')}</p>
          {barcodePreview && <button type="button" className="self-start text-xs font-semibold text-muted hover:text-late" disabled={busy} onClick={() => void clearPhoto('barcode')}>{t('Remove barcode photo')}</button>}
          {!acceptedBarcode(upc) && barcodePreview && <p className="text-sm text-muted">{t('Type the UPC so a scan can find this product.')}</p>}
        </div>
      </div>
      {note?.text && <p role="status" className={note.ok ? 'text-sm font-semibold text-paid' : 'text-sm font-semibold text-late'}><Tx text={note.text} /></p>}
    </div>
  );
}
