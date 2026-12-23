// Product photos live on R2 as full-size originals. When Cloudflare Image
// Transformations is enabled for the assets domain, ask it for a smaller copy
// instead (`/cdn-cgi/image/width=…`). Switched by VITE_IMAGE_TRANSFORMS in
// wrangler.jsonc; while it is "false" (or if a resized copy fails to load) the
// original URL is used, so nothing breaks.
const BASE = (import.meta.env.VITE_R2_PUBLIC_URL ?? "").replace(/\/$/, "");
const ENABLED = import.meta.env.VITE_IMAGE_TRANSFORMS === "true";

export function photoProps(url, width) {
  if (!ENABLED || !url || !BASE || !url.startsWith(`${BASE}/`)) return { src: url };
  const key = url.slice(BASE.length + 1);
  return {
    src: `${BASE}/cdn-cgi/image/width=${width},quality=80,format=auto/${key}`,
    onError(e) {
      const img = e.currentTarget;
      if (img.dataset.fallback) return;
      img.dataset.fallback = "1";
      img.src = url;
    },
  };
}

// A product card photo. Cards are about half the screen wide on phones and a
// quarter on laptops, so the browser picks the smallest copy that is still
// sharp for the screen (320/480/640 wide) instead of always 600. Falls back to
// the original like photoProps.
export function cardPhotoProps(url) {
  if (!ENABLED || !url || !BASE || !url.startsWith(`${BASE}/`)) return { src: url };
  const key = url.slice(BASE.length + 1);
  const at = (w) => `${BASE}/cdn-cgi/image/width=${w},quality=80,format=auto/${key}`;
  return {
    src: at(480),
    srcSet: `${at(320)} 320w, ${at(480)} 480w, ${at(640)} 640w`,
    sizes: "(min-width: 1024px) 270px, (min-width: 640px) 33vw, 50vw",
    onError(e) {
      const img = e.currentTarget;
      if (img.dataset.fallback) return;
      img.dataset.fallback = "1";
      img.removeAttribute("srcset");
      img.src = url;
    },
  };
}

// Link-preview thumbnail (WhatsApp etc.): crawlers need an absolute URL, a small
// file and a format they all read, so ask for a 600px JPEG when resizing is on.
export function previewImageUrl(url) {
  if (!ENABLED || !url || !BASE || !url.startsWith(`${BASE}/`)) return url;
  return `${BASE}/cdn-cgi/image/width=600,quality=80,format=jpeg/${url.slice(BASE.length + 1)}`;
}
