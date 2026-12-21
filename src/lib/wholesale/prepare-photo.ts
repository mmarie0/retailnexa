/**
 * Turn a camera capture or a picked file into a JPEG under 3 MB.
 * Drawing through a canvas drops EXIF (including location). iPhone HEIC is
 * decoded by Safari's image pipeline; other browsers get a clear error if
 * they cannot read the file. Large photos are scaled down before upload.
 */
import { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE, fittedSize } from './item-photo';

export class PhotoPrepareError extends Error {
  constructor(readonly code: 'unread' | 'too-big') {
    super(code);
  }
}

export interface PreparedPhoto {
  blob: Blob;
  type: 'image/jpeg';
  ext: 'jpg';
}

/** Re-encode any readable photo as JPEG, at most 3 MB, with EXIF removed. */
export async function prepareItemPhoto(file: Blob): Promise<PreparedPhoto> {
  if (!file.size) throw new PhotoPrepareError('unread');
  let bitmap: ImageBitmap;
  try {
    bitmap = await decodeBitmap(file);
  } catch {
    throw new PhotoPrepareError('unread');
  }
  try {
    let edge = PHOTO_MAX_EDGE;
    let quality = 0.86;
    for (let attempt = 0; attempt < 8; attempt++) {
      const size = fittedSize(bitmap.width, bitmap.height, edge);
      const blob = await canvasJpeg(bitmap, size.width, size.height, quality);
      if (blob.size > 0 && blob.size <= PHOTO_MAX_BYTES) return { blob, type: 'image/jpeg', ext: 'jpg' };
      if (quality > 0.55) quality = Math.max(0.5, quality - 0.12);
      else edge = Math.max(640, Math.round(edge * 0.75));
    }
    throw new PhotoPrepareError('too-big');
  } finally {
    bitmap.close();
  }
}

async function decodeBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    // Older WebKit can still paint HEIC into an <img> when createImageBitmap refuses it.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function canvasJpeg(bitmap: ImageBitmap, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new PhotoPrepareError('unread'));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new PhotoPrepareError('unread'))), 'image/jpeg', quality);
  });
}
