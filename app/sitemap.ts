import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

const VIDEO_PAGE_SIZE = 50;
const MAX_VIDEO_PAGES = 50;
const SITEMAP_REVALIDATE_SECONDS = 60;

function normalizeApiBase(apiBase: string) {
  return apiBase.replace(/\/$/, "");
}

function parseLastModified(value: string | undefined, fallback: Date) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

type SitemapVideoPage = {
  videos: Array<{ publicId: string; createdAt: string }>;
  nextCursor: { createdAt: string; publicId: string } | null;
};

async function fetchVideosPage(
  apiBase: string,
  cursor?: { createdAt: string; publicId: string } | null,
): Promise<SitemapVideoPage | null> {
  const query = new URLSearchParams({ limit: String(VIDEO_PAGE_SIZE) });
  if (cursor) {
    query.set("cursorCreatedAt", cursor.createdAt);
    query.set("cursorPublicId", cursor.publicId);
  }
  let res: Response;

  try {
    res = await fetch(`${apiBase}/videos?${query}`, {
      next: { revalidate: SITEMAP_REVALIDATE_SECONDS },
    });
  } catch {
    return null;
  }

  if (!res.ok) {
    return null;
  }

  return (await res.json()) as SitemapVideoPage;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}/`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${SITE_URL}/explore`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/terms`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];

  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) {
    return staticEntries;
  }

  const normalizedApiBase = normalizeApiBase(apiBase);
  const firstPage = await fetchVideosPage(normalizedApiBase);
  if (!firstPage?.videos?.length) {
    return staticEntries;
  }

  const videos = [...firstPage.videos];
  let nextCursor = firstPage.nextCursor;

  for (let page = 2; page <= MAX_VIDEO_PAGES && nextCursor; page += 1) {
    const pageData = await fetchVideosPage(normalizedApiBase, nextCursor);
    if (!pageData?.videos?.length) {
      break;
    }
    videos.push(...pageData.videos);
    nextCursor = pageData.nextCursor;
  }

  const videoEntries: MetadataRoute.Sitemap = videos.map((video) => ({
    url: `${SITE_URL}/video/${encodeURIComponent(video.publicId)}`,
    lastModified: parseLastModified(video.createdAt, now),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...staticEntries, ...videoEntries];
}
