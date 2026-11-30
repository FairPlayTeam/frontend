export function toPublicMediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  try {
    const absolute = toApiAbsoluteUrl(path);
    if (!absolute) return null;
    const url = new URL(absolute);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    // Optional media must not break a profile or video response.
    return null;
  }
}

export function toApiAbsoluteUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;

  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) return path;

  return `${apiBase.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}
