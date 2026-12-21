'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '@/components/ui';
import { useT } from '@/lib/i18n/client';
import { decodeBarcode } from '@/lib/wholesale/barcode-decode';
import { PhotoActions } from '../photo-actions';

/**
 * Rear-camera scan for the order screen. A photo of the barcode and a typed
 * UPC are fallbacks when the camera cannot run. Each accepted code is handed
 * to the same match used by a handheld scanner.
 */
export function CameraScanner({ onScan, onClose }: { onScan: (code: string) => void; onClose: () => void }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScan);
  useEffect(() => { onScanRef.current = onScan; }, [onScan]);
  const [hint, setHint] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const last = useRef({ code: '', at: 0 });

  function emit(code: string) {
    const now = Date.now();
    if (last.current.code === code && now - last.current.at < 1600) return;
    last.current = { code, at: now };
    onScanRef.current(code);
  }

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const node = video.current;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setHint(t('Camera isn’t available. Take a photo of the barcode or type the UPC.'));
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (error) {
        const name = error instanceof DOMException ? error.name : '';
        setHint(name === 'NotAllowedError'
          ? t('Allow the camera to scan, or take a photo of the barcode.')
          : t('No camera found. Take a photo of the barcode or type the UPC.'));
        return;
      }
      if (stopped || !node) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      node.srcObject = stream;
      await node.play().catch(() => undefined);
      setHint(t('Point the camera at a barcode.'));
      const tick = async () => {
        if (stopped || !node) return;
        const code = await decodeBarcode(node);
        if (code) emit(code);
        if (!stopped) timer = window.setTimeout(() => void tick(), 220);
      };
      void tick();
    }

    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (node) node.srcObject = null;
    };
  }, [t]);

  async function onPhoto(file: File) {
    setHint(t('Reading barcode…'));
    const code = await decodeBarcode(file);
    if (!code) {
      setHint(t('Couldn’t read a barcode in that photo. Type the UPC instead.'));
      return;
    }
    emit(code);
    setHint(t('Point the camera at a barcode.'));
  }

  function submitManual() {
    const value = manual.trim();
    if (!value) return;
    onScan(value);
    setManual('');
  }

  return (
    <div className="flex flex-col gap-2 rounded-[16px] bg-card p-3 shadow-[var(--shadow-card)]" role="dialog" aria-label={t('Scan with camera')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">{t('Scan with camera')}</h3>
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>{t('Close')}</Button>
      </div>
      <video ref={video} className="aspect-[4/3] w-full rounded-xl bg-ink object-cover" playsInline muted autoPlay aria-label={t('Camera view')} />
      {hint && <p role="status" className="text-sm text-muted">{hint}</p>}
      <PhotoActions takeLabel={t('Take a photo of the barcode')} uploadLabel={t('Upload a barcode photo')} onFile={onPhoto} />
      <div className="flex flex-wrap gap-2">
        <Input value={manual} onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitManual(); } }} placeholder={t('Type a UPC')} aria-label={t('Type a UPC')} inputMode="numeric" autoComplete="off" className="min-w-0 flex-1" />
        <Button type="button" variant="secondary" onClick={submitManual}>{t('Add')}</Button>
      </div>
    </div>
  );
}
