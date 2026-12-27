// Studio "Upload photos" (design 3b) and course-outline photos: shrink each
// page photo on the device before it is sent, so 8 phone photos fit in one
// request on mobile data. Same preparation as every other picture (lib/image):
// rotation fixed, iPhone HEIC photos opened, white behind transparency, and a
// byte budget. The whole page is kept (no crop) and stays sharp enough to read
// handwriting.
import { preparePhoto } from './image';

const MAX_SIDE = 1600;
const MAX_BYTES = 500 * 1024;

/** A page photo as base64 JPEG (no data: prefix), ready for api.transcribePhotos. */
export async function pageToJpeg(file: File): Promise<{ mime: string; data: string }> {
  try {
    const { dataUrl } = await preparePhoto(file, { square: false, size: MAX_SIDE, maxBytes: MAX_BYTES, quality: [0.8, 0.72, 0.64] });
    return { mime: 'image/jpeg', data: dataUrl.slice(dataUrl.indexOf(',') + 1) };
  } catch {
    throw new Error(`${file.name} is not a picture this phone can open.`);
  }
}
