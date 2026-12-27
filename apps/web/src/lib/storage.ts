import { supabaseBrowser } from './supabase';
import { describeError } from './errors';
import { preparePhoto } from './image';
import { api, fetchImageViaApi } from './api';

const BUCKET = 'diagrams';
// The original may be big (phone photos): it is cropped and shrunk on the device first.
const MAX_BYTES = 20 * 1024 * 1024;
// Review 4: every Studio diagram is the same shape and size. Centre-cropped to
// 16:9 at 1280×720, white behind transparency, saved as a JPEG under ~300 KB.
export const DIAGRAM_ASPECT = 16 / 9;
export const DIAGRAM_WIDTH = 1280;
// Author diagram upload (BUG-003): image file -> Supabase Storage public
// URL, stored as the diagram block's imageRef. Validated client-side.
// onPreview gets the prepared picture (already cropped and shrunk, exactly
// what is saved) as soon as it is ready, so it shows while it uploads.
export async function uploadDiagram(file: File, course: string, week: number, onPreview?: (dataUrl: string) => void): Promise<{ url?: string; error?: string }> {
  if (file.type && !file.type.startsWith('image/')) return { error: 'Only image files (PNG/JPG/SVG) can be uploaded.' };
  if (file.size > MAX_BYTES) return { error: 'Image must be under 20 MB.' };
  let blob: Blob;
  let dataUrl: string;
  try {
    ({ blob, dataUrl } = await preparePhoto(file, { aspect: DIAGRAM_ASPECT, size: DIAGRAM_WIDTH, maxBytes: 300 * 1024, quality: [0.9, 0.82, 0.74] }));
  } catch {
    return { error: "Couldn't open that file as a picture. Try a PNG or JPG." };
  }
  onPreview?.(dataUrl);
  // Straight to Storage first (no load on the API). Storage only lets in
  // profiles it counts as authors (migration 0033), which is narrower than who
  // can open the Studio, so a refusal goes through the API instead.
  let directError: unknown = null;
  const sb = supabaseBrowser();
  if (sb) {
    const safeCourse = (course || 'misc').replace(/[^A-Za-z0-9]+/g, '').slice(0, 12) || 'misc';
    const safeName = file.name.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(-50) || 'diagram';
    const path = `${safeCourse}/w${week}/${Date.now()}-${safeName}.jpg`;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
    if (!error) {
      const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
      if (data?.publicUrl) return { url: data.publicUrl };
    }
    directError = error;
  }
  try {
    const r = await api.studioDiagram(dataUrl, course, week);
    if (r.url) return { url: r.url };
  } catch (e) {
    return { error: describeError(e || directError, 'upload that file') };
  }
  return { error: describeError(directError, 'upload that file') };
}

// Is this picture already in our own diagrams bucket?
export function isOwnDiagram(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return /\.supabase\.co$/i.test(u.hostname) && u.pathname.includes(`/storage/v1/object/public/${BUCKET}/`);
  } catch {
    return false;
  }
}

// "…or paste an image URL": links from AI image tools and share pages expire
// or refuse other sites, so a note that kept the link showed a broken picture
// once published. The picture is fetched now and saved as our own copy, the
// same way (and the same 16:9 shape) as an upload.
export async function uploadDiagramFromUrl(raw: string, course: string, week: number, onPreview?: (dataUrl: string) => void): Promise<{ url?: string; error?: string }> {
  const url = raw.trim();
  if (isOwnDiagram(url)) return { url };
  let blob: Blob | undefined;
  if (/^data:image\//i.test(url)) {
    try {
      blob = await (await fetch(url)).blob();
    } catch {
      return { error: "That pasted picture couldn't be read." };
    }
  } else {
    if (!/^https?:\/\//i.test(url)) return { error: 'Paste a full link that starts with https://' };
    const r = await fetchImageViaApi(url);
    if (!r.blob) return { error: r.error || "That picture couldn't be fetched." };
    blob = r.blob;
  }
  const name = (() => {
    try {
      return decodeURIComponent(new URL(url).pathname.split('/').pop() || '') || 'linked-diagram';
    } catch {
      return 'linked-diagram';
    }
  })();
  return uploadDiagram(new File([blob], name, { type: blob.type || 'image/png' }), course, week, onPreview);
}

// Profile pictures, the same way as diagrams: straight from the browser to
// Storage with the signed-in session. Each upload gets a new name inside the
// user's own folder (insert only, no overwrite), so no stale copy is served.
export async function uploadAvatarFile(blob: Blob): Promise<{ url?: string; error?: string }> {
  const sb = supabaseBrowser();
  if (!sb) return { error: 'Sign-in session missing. Reload and retry.' };
  const { data: auth } = await sb.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) return { error: 'Sign-in session missing. Reload and retry.' };
  const path = `${uid}/${Date.now()}.jpg`;
  const { error } = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
  if (error) return { error: describeError(error, 'upload that picture') };
  const { data } = sb.storage.from('avatars').getPublicUrl(path);
  if (!data?.publicUrl) return { error: 'Upload worked but no public URL came back.' };
  return { url: data.publicUrl };
}
