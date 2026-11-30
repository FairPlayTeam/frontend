import ExplorePageClient from "./explore-page-client";
import type { VideoCursor, VideoDetails } from "@/lib/video";
import { getVideosServer } from "@/lib/video";

const pageSize = 24;

async function fetchInitialVideos(): Promise<{
  videos: VideoDetails[];
  totalPages?: number;
  nextCursor?: VideoCursor | null;
  error?: string;
}> {
  try {
    const { data } = await getVideosServer(1, pageSize, {
      next: { revalidate: 60 },
    });

    if (!data) {
      return {
        videos: [],
        error: "Unable to load videos. Please try later.",
      };
    }

    return {
      videos: data.videos ?? [],
      totalPages: data.pagination?.totalPages,
      nextCursor: data.pagination?.nextCursor as VideoCursor | null | undefined,
    };
  } catch {
    return {
      videos: [],
      error: "Unable to load videos. Please try later.",
    };
  }
}

export default async function ExplorePage() {
  const { videos, totalPages, nextCursor, error } = await fetchInitialVideos();

  return (
    <ExplorePageClient
      initialVideos={videos}
      initialTotalPages={totalPages}
      initialNextCursor={nextCursor}
      initialError={error}
    />
  );
}
