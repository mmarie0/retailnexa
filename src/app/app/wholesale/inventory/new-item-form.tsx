'use client';
import { useActionState, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { FormMessage } from '@/components/ui';
import { Tx } from '@/components/tx';
import { SubmitButton } from '@/components/submit-button';
import { useT } from '@/lib/i18n/client';
import { initialActionState, type ActionState } from '@/lib/actions';
import { acceptedBarcode } from '@/lib/wholesale/item-photo';
import { ItemPhotos, type PendingPhotos } from './item-photos';
import { uploadItemPhoto } from '../photo-actions';

/** Add an item, then upload any photo or barcode photo chosen before the item had an id. */
export function NewItemForm({ org, action, setImage, setBarcode, children }: {
  org: string;
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  setImage: (item: string, path: string | null) => Promise<ActionState>;
  setBarcode: (item: string, path: string | null, upc?: string | null) => Promise<ActionState>;
  children: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const [state, run] = useActionState(action, initialActionState);
  const pending = useRef<PendingPhotos>({ photo: null, barcode: null });
  const handled = useRef<string | null>(null);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const onPending = useCallback((files: PendingPhotos) => { pending.current = files; }, []);

  useEffect(() => {
    const id = state.data?.id;
    const token = state.data?.token;
    if (!state.ok || !id || !token || handled.current === token) return;
    handled.current = token;
    const files = pending.current;
    pending.current = { photo: null, barcode: null };
    if (!files.photo && !files.barcode) return;
    void (async () => {
      try {
        if (files.photo) {
          const path = await uploadItemPhoto(org, id, files.photo);
          const result = await setImage(id, path);
          if (!result.ok) setUploadNote(result.message);
        }
        if (files.barcode) {
          const path = await uploadItemPhoto(org, id, files.barcode);
          const upcInput = document.getElementById('new-upc') as HTMLInputElement | null;
          const code = acceptedBarcode(upcInput?.value ?? '');
          const result = await setBarcode(id, path, code);
          if (!result.ok) setUploadNote(result.message);
        }
      } catch {
        setUploadNote('The upload didn’t go through. Try again.');
      }
      setFormKey((n) => n + 1);
      router.refresh();
    })();
  }, [state, org, router, setImage, setBarcode]);

  return (
    <form action={run} className="mt-3 flex flex-col gap-3">
      {children}
      <ItemPhotos key={formKey} org={org} itemId={null} imageUrl={null} barcodeUrl={null} defaultUpc="" onPending={onPending} setImage={setImage} saveBarcode={setBarcode} />
      {uploadNote && <p role="alert" className="text-sm font-semibold text-late"><Tx text={uploadNote} /></p>}
      <FormMessage state={state} />
      <div><SubmitButton>{t('Add item')}</SubmitButton></div>
    </form>
  );
}
