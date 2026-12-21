/**
 * Read a UPC or EAN from a camera frame or a photo.
 * Uses the browser BarcodeDetector when it exists, and loads @zxing/browser
 * only when that API is missing (iPhone Safari) or a still photo needs a second try.
 */
import { acceptedBarcode, firstAcceptedBarcode } from './item-photo';

interface BarcodeHit { rawValue?: string }
interface BarcodeDetectorLike { detect: (source: ImageBitmapSource) => Promise<BarcodeHit[]> }

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'codabar'];

function detector(): BarcodeDetectorLike | null {
  const Ctor = (globalThis as { BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor({ formats: FORMATS });
  } catch {
    try { return new Ctor(); } catch { return null; }
  }
}

/** Decode one frame or photo. Returns 6–14 digits, or null when nothing usable was found. */
export async function decodeBarcode(source: ImageBitmapSource): Promise<string | null> {
  const det = detector();
  if (det) {
    try {
      const hits = await det.detect(source);
      const code = firstAcceptedBarcode(hits.map((hit) => hit.rawValue));
      if (code) return code;
    } catch {
      // Fall through to the cross-browser reader.
    }
    // A live frame with a working detector is checked again on the next tick.
    // A still photo gets the fallback reader when the detector found nothing.
    if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) return null;
  }
  return decodeWithZxing(source);
}

async function decodeWithZxing(source: ImageBitmapSource): Promise<string | null> {
  const { BrowserMultiFormatReader } = await import('@zxing/browser');
  const reader = new BrowserMultiFormatReader();
  try {
    if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
      const canvas = frameCanvas(source);
      if (!canvas) return null;
      return acceptedBarcode(reader.decodeFromCanvas(canvas).getText());
    }
    if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
      return acceptedBarcode(reader.decodeFromCanvas(source).getText());
    }
    if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
      return acceptedBarcode((await reader.decodeFromImageElement(source)).getText());
    }
    if (typeof Blob !== 'undefined' && source instanceof Blob) {
      const url = URL.createObjectURL(source);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return acceptedBarcode((await reader.decodeFromImageElement(img)).getText());
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** A smaller frame is enough to read a barcode and keeps the fallback reader responsive. */
function frameCanvas(video: HTMLVideoElement): HTMLCanvasElement | null {
  if (video.readyState < 2 || !video.videoWidth) return null;
  const scale = Math.min(1, 960 / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}
