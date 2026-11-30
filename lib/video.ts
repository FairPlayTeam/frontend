import { api } from "./api";
import { toApiAbsoluteUrl, toPublicMediaUrl } from "./api-path";
import { BaseUser } from "./users";

export type HlsInfo = {
  master: string | null;
  variants?: Record<string, string | null>;
  available?: string[];
  preferred?: string;
};

export type VideoDetails = {
  id: string;
  title: string;
  hls: HlsInfo;
  thumbnailUrl: string | null;
  duration: number | null;
  viewCount: string;
  avgRating: number;
  userRating?: number | null;
  ratingsCount: number;
  description?: string | null;
  tags?: string[] | null;
  allowComments: boolean;
  license?: string | null;
  createdAt: string;
  userId: string;
  user?: BaseUser;
};

export type Pagination<TCursor = VideoCursor> = {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  itemsReturned: number;
  nextCursor?: TCursor | null;
};

export type VideoCursor = {
  createdAt: string;
  publicId: string;
};

export type SearchVideosResponse = {
  results: SearchResultItem[];
  videos: VideoDetails[];
  creators: SearchCreator[];
  pagination: SearchPagination;
  query: { q: string };
};

export type SearchCreator = BaseUser & {
  followerCount: number;
  videoCount: number;
  createdAt: string;
};

export type SearchResultItem =
  | {
      type: "video";
      video: VideoDetails;
    }
  | {
      type: "creator";
      creator: SearchCreator;
    };

export type SearchPagination = {
  videos: Pagination;
  creators: Pagination;
  results: Pagination;
};

export type VideosResponse = {
  videos: VideoDetails[];
  pagination: Pagination;
};

type ApiVideoCreator = {
  username: string;
  displayName: string | null;
  avatarUrl?: string | null;
};

type ApiVideoSummary = {
  publicId: string;
  title: string;
  description?: string | null;
  tags?: string[];
  createdAt: string;
  publishedAt?: string | null;
  thumbnailPath: string | null;
  creator?: ApiVideoCreator;
  username?: string;
  viewCount?: number;
  duration?: number | null;
  ratingAverage?: number;
  ratingCount?: number;
};

type ApiVideosResponse = {
  videos: ApiVideoSummary[];
  total: number;
  nextCursor: VideoCursor | null;
};

type ApiVideoDetailResponse = {
  video: ApiVideoSummary & {
    description: string | null;
    tags: string[];
    ratingAverage: number;
    ratingCount: number;
    license: string;
    commentsOpen: boolean;
    creator: ApiVideoCreator;
    userRating: number | null;
    viewCount: number;
    duration: number;
    hlsMasterPath: string;
  };
};

type ApiSearchResponse = {
  videos: ApiVideoSummary[];
  creators: Array<
    ApiVideoCreator & {
      followerCount?: number;
      videoCount?: number;
      createdAt?: string;
    }
  >;
  total: number;
  nextCursor: VideoCursor | null;
};

function createPagination(
  page: number,
  limit: number,
  total: number,
  itemsReturned: number,
  nextCursor: VideoCursor | null,
): Pagination {
  return {
    page,
    limit,
    totalItems: total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    itemsReturned,
    nextCursor,
  };
}

function mapVideo(video: ApiVideoSummary): VideoDetails {
  const creator = video.creator ?? {
    username: video.username ?? "",
    displayName: null,
  };

  return {
    id: video.publicId,
    title: video.title,
    description: video.description ?? null,
    tags: video.tags ?? [],
    hls: { master: null },
    thumbnailUrl: toPublicMediaUrl(video.thumbnailPath),
    duration: video.duration ?? null,
    viewCount: String(video.viewCount ?? 0),
    avgRating: video.ratingAverage ?? 0,
    ratingsCount: video.ratingCount ?? 0,
    allowComments: true,
    createdAt: video.publishedAt ?? video.createdAt,
    userId: creator.username,
    user: {
      id: creator.username,
      username: creator.username,
      displayName: creator.displayName,
      avatarUrl: toPublicMediaUrl(creator.avatarUrl),
    },
  };
}

function mapVideoDetail(data: ApiVideoDetailResponse): VideoDetails {
  const mapped = mapVideo(data.video);
  return {
    ...mapped,
    hls: { master: toApiAbsoluteUrl(data.video.hlsMasterPath) },
    avgRating: data.video.ratingAverage,
    ratingsCount: data.video.ratingCount,
    userRating: data.video.userRating,
    allowComments: data.video.commentsOpen,
    license: data.video.license,
    userId: data.video.creator.username,
  };
}

function appendVideoCursor(q: URLSearchParams, cursor?: VideoCursor | null) {
  if (!cursor) return;
  q.set("cursorCreatedAt", cursor.createdAt);
  q.set("cursorPublicId", cursor.publicId);
}

export async function searchVideos(
  query: string,
  page = 1,
  limit = 20,
  cursor?: VideoCursor | null,
) {
  const normalizedQuery = query.trim();
  if (normalizedQuery.length < 2) {
    throw new Error("Search requires at least two characters.");
  }
  const q = new URLSearchParams({
    search: normalizedQuery,
    limit: String(limit),
    sort: "newest",
  });
  appendVideoCursor(q, cursor);
  const response = await api.get<ApiSearchResponse>(`/videos/search?${q}`);
  const videos = response.data.videos.map(mapVideo);
  const creators: SearchCreator[] = response.data.creators.map((creator) => ({
    id: creator.username,
    username: creator.username,
    displayName: creator.displayName,
    avatarUrl: toPublicMediaUrl(creator.avatarUrl),
    followerCount: creator.followerCount ?? 0,
    videoCount: creator.videoCount ?? 0,
    createdAt: creator.createdAt ?? new Date(0).toISOString(),
  }));
  const results: SearchResultItem[] = [
    ...creators.map((creator) => ({ type: "creator" as const, creator })),
    ...videos.map((video) => ({ type: "video" as const, video })),
  ];

  return {
    ...response,
    data: {
      results,
      videos,
      creators,
      pagination: {
        videos: createPagination(
          page,
          limit,
          response.data.total,
          videos.length,
          response.data.nextCursor,
        ),
        creators: createPagination(1, creators.length || 1, creators.length, creators.length, null),
        results: createPagination(
          page,
          limit,
          response.data.total,
          results.length,
          response.data.nextCursor,
        ),
      },
      query: { q: normalizedQuery },
    },
  };
}

export async function getVideo(id: string) {
  const response = await api.get<ApiVideoDetailResponse>(`/videos/${encodeURIComponent(id)}`);
  return { ...response, data: mapVideoDetail(response.data) };
}

export async function getVideoServer(id: string, init?: RequestInit) {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) {
    throw new Error("env variable NEXT_PUBLIC_API_BASE_URL is not defined");
  }

  const res = await fetch(`${apiBase}/videos/${encodeURIComponent(id)}`, init);
  const status = res.status;

  if (status === 404) {
    return { video: null, status: 404 as const };
  }

  if (!res.ok) {
    return { video: null, status };
  }

  return { video: mapVideoDetail((await res.json()) as ApiVideoDetailResponse), status };
}

export async function getVideos(page = 1, limit = 24, cursor?: VideoCursor | null) {
  const q = new URLSearchParams({ limit: String(limit) });
  appendVideoCursor(q, cursor);
  const response = await api.get<ApiVideosResponse>(`/videos?${q}`);
  const videos = response.data.videos.map(mapVideo);
  return {
    ...response,
    data: {
      videos,
      pagination: createPagination(
        page,
        limit,
        response.data.total,
        videos.length,
        response.data.nextCursor,
      ),
    },
  };
}

export async function getVideosServer(page = 1, limit = 24, init?: RequestInit) {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) {
    throw new Error("env variable NEXT_PUBLIC_API_BASE_URL is not defined");
  }

  const qs = new URLSearchParams({ limit: String(limit) }).toString();

  const res = await fetch(`${apiBase}/videos?${qs}`, init);
  const status = res.status;

  if (!res.ok) {
    return { data: null, status };
  }

  const data = (await res.json()) as ApiVideosResponse;
  const videos = data.videos.map(mapVideo);
  return {
    data: {
      videos,
      pagination: createPagination(page, limit, data.total, videos.length, data.nextCursor),
    },
    status,
  };
}

export async function rateVideo(videoId: string, score: number) {
  return api.put<{ ratingAverage: number; ratingCount: number; userRating: number }>(
    `/videos/${encodeURIComponent(videoId)}/rating`,
    { value: score },
  );
}

export async function deleteVideo(videoId: string) {
  return api.delete<void>(`/videos/${encodeURIComponent(videoId)}`);
}
