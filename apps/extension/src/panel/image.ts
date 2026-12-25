/**
 * Client-side compression: operators may be on slow uplinks, so aim for 400 KB or less per page.
 * JPG / PNG / WebP only (no PDF, no HEIC). Output: JPEG, longest side ≤ 1600 px.
 */
import { GenieError } from './errors';

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIDE = 1600;
const TARGET_BYTES = 400 * 1024;

export async function compressImage(file: Blob): Promise<string> {
  if (!ACCEPTED.includes(file.type)) {
    const name = file instanceof File ? file.name : ''; // Windows often reports no type for HEIC
    throw new GenieError(/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(name) ? 'HEIC_FILE' : file.type === 'application/pdf' ? 'PDF_FILE' : 'FILE_TYPE');
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new GenieError('IMAGE_DAMAGED'); });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  let blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  for (const quality of [0.75, 0.65, 0.55]) {
    if (blob.size <= TARGET_BYTES) break;
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  }
  return await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
