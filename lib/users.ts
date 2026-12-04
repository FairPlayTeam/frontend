import axios from "axios";
import { api } from "./api";
import { toPublicMediaUrl } from "./api-path";
import type { Pagination } from "./video";
import { currentUserResponseSchema, type ApiAuthUser } from "./auth/user";
import { passwordInputSchema } from "./auth/password";
export type UserRole = "user" | "moderator" | "admin";

export interface User {
  id: string;
  email: string;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  bio?: string | null;
  role: UserRole;
  isVerified?: boolean;
  createdAt?: string;

  followerCount?: number;
  followingCount?: number;
  videoCount?: number;
}

export type BaseUser = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
};

export type PublicUser = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string | null;
  followerCount: number;
  followingCount: number;
  videoCount: number | null;
  createdAt: string;
  isFollowing?: boolean;
};

export type PagedUsers = {
  users?: BaseUser[];
  followers?: BaseUser[];
  following?: BaseUser[];
  pagination: Pagination;
};

export type UserVideoItem = {
  id: string;
  title: string;
  description: string | null;
  createdAt: string;
  viewCount: string;
  thumbnailUrl: string | null;
  duration: number | null;
};

export type UserVideosResponse = {
  videos: UserVideoItem[];
  pagination: Pagination;
};

export type MyVideoItem = {
  id: string;
  title: string;
  description: string | null;
  createdAt: string;
  thumbnailUrl: string | null;
  viewCount: string | null;
  avgRating: number;
  ratingsCount: number;
  visibility: "public" | "unlisted";
  processingStatus: "draft" | "uploading" | "queued" | "processing" | "ready" | "failed";
  moderationStatus: "pending" | "approved" | "rejected";
  deletionRequestedAt: string | null;
};

export type MyVideosResponse = {
  videos: MyVideoItem[];
  pagination: Pagination;
};

export type UpdateProfileData = {
  displayName?: string | null;
  bio?: string | null;
};

export type Session = {
  id: string;
  sessionKeySuffix?: string | null;
  ipAddress?: string | null;
  deviceInfo: string | null;
  lastUsedAt: string;
  createdAt: string;
  expiresAt: string;
  isCurrent?: boolean;
};

type SessionsResponse = {
  sessions: Session[];
  total: number;
  nextCursor?: { lastUsedAt: string; id: string } | null;
};

type ApiPublicProfile = {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string | null;
  followerCount: number;
  followingCount: number;
  isFollowing: boolean;
  createdAt: string;
};

type ApiPublicProfileResponse = { profile: ApiPublicProfile };

type ApiPublicVideo = {
  publicId: string;
  title: string;
  createdAt: string;
  thumbnailPath: string | null;
  viewCount: number;
  duration: number | null;
};

type ApiPublicVideosResponse = {
  videos: ApiPublicVideo[];
  total: number;
  nextCursor: { createdAt: string; publicId: string } | null;
};

type ApiMyVideosResponse = {
  videos: Array<{
    publicId: string;
    title: string;
    description: string | null;
    createdAt: string;
    thumbnailPath: string | null;
    ratingAverage: number;
    ratingCount: number;
    visibility: "public" | "unlisted";
    processingStatus: "draft" | "uploading" | "queued" | "processing" | "ready" | "failed";
    moderationStatus: "pending" | "approved" | "rejected";
    deletionRequestedAt: string | null;
  }>;
  total: number;
  nextCursor: { createdAt: string; publicId: string } | null;
};

function createPagination(
  page: number,
  limit: number,
  total: number,
  itemsReturned: number,
  nextCursor?: Pagination["nextCursor"],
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

function mapPublicProfile(profile: ApiPublicProfile): PublicUser {
  return {
    id: profile.username,
    username: profile.username,
    displayName: profile.displayName,
    avatarUrl: toPublicMediaUrl(profile.avatarUrl),
    bannerUrl: toPublicMediaUrl(profile.bannerUrl),
    bio: profile.bio,
    followerCount: profile.followerCount,
    followingCount: profile.followingCount,
    videoCount: null,
    createdAt: profile.createdAt,
    isFollowing: profile.isFollowing,
  };
}

function mapPublicVideos(data: ApiPublicVideosResponse, page: number, limit: number) {
  const videos: UserVideoItem[] = data.videos.map((video) => ({
    id: video.publicId,
    title: video.title,
    description: null,
    createdAt: video.createdAt,
    viewCount: String(video.viewCount),
    thumbnailUrl: toPublicMediaUrl(video.thumbnailPath),
    duration: video.duration,
  }));

  return {
    videos,
    pagination: createPagination(page, limit, data.total, videos.length, data.nextCursor),
  };
}

function appendPublicVideoCursor(
  q: URLSearchParams,
  cursor?: { createdAt: string; publicId: string } | null,
) {
  if (!cursor) return;
  q.set("cursorCreatedAt", cursor.createdAt);
  q.set("cursorPublicId", cursor.publicId);
}

export async function getUser(idOrUsername: string) {
  const response = await api.get<ApiPublicProfileResponse>(
    `/profiles/${encodeURIComponent(idOrUsername)}`,
  );
  return { ...response, data: mapPublicProfile(response.data.profile) };
}

export async function getUserVideos(
  idOrUsername: string,
  page = 1,
  limit = 20,
  cursor?: { createdAt: string; publicId: string } | null,
) {
  const q = new URLSearchParams({ limit: String(limit) });
  appendPublicVideoCursor(q, cursor);
  const response = await api.get<ApiPublicVideosResponse>(
    `/profiles/${encodeURIComponent(idOrUsername)}/videos?${q}`,
  );
  return { ...response, data: mapPublicVideos(response.data, page, limit) };
}

export async function getUserServer(
  idOrUsername: string,
  init?: RequestInit,
): Promise<{ data: PublicUser | null; status: number }> {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) {
    throw new Error("env variable NEXT_PUBLIC_API_BASE_URL is not defined");
  }

  const res = await fetch(`${apiBase}/profiles/${encodeURIComponent(idOrUsername)}`, init);
  const status = res.status;

  if (status === 404) {
    return { data: null, status: 404 };
  }

  if (!res.ok) {
    return { data: null, status };
  }

  const data = (await res.json()) as ApiPublicProfileResponse;
  return { data: mapPublicProfile(data.profile), status };
}

export async function getUserVideosServer(
  idOrUsername: string,
  page = 1,
  limit = 20,
  init?: RequestInit,
): Promise<{ data: UserVideosResponse | null; status: number }> {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) {
    throw new Error("env variable NEXT_PUBLIC_API_BASE_URL is not defined");
  }

  const qs = new URLSearchParams({ limit: String(limit) }).toString();

  const res = await fetch(
    `${apiBase}/profiles/${encodeURIComponent(idOrUsername)}/videos?${qs}`,
    init,
  );
  const status = res.status;

  if (!res.ok) {
    return { data: null, status };
  }

  return {
    data: mapPublicVideos((await res.json()) as ApiPublicVideosResponse, page, limit),
    status,
  };
}

export async function getMyVideos(
  page = 1,
  limit = 20,
  cursor?: { createdAt: string; publicId: string } | null,
) {
  const q = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    q.set("cursorCreatedAt", cursor.createdAt);
    q.set("cursorPublicId", cursor.publicId);
  }
  const response = await api.get<ApiMyVideosResponse>(`/videos/me?${q}`);
  const videos: MyVideoItem[] = response.data.videos.map((video) => ({
    id: video.publicId,
    title: video.title,
    description: video.description,
    createdAt: video.createdAt,
    thumbnailUrl: toPublicMediaUrl(video.thumbnailPath),
    viewCount: null,
    avgRating: video.ratingAverage,
    ratingsCount: video.ratingCount,
    visibility: video.visibility,
    processingStatus: video.processingStatus,
    moderationStatus: video.moderationStatus,
    deletionRequestedAt: video.deletionRequestedAt,
  }));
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

export async function getMyFollowing(limit = 20, cursor?: string | null) {
  const q = new URLSearchParams({ limit: String(limit) });
  if (cursor) q.set("cursor", cursor);
  const response = await api.get<{
    profiles: Array<Omit<BaseUser, "id"> & { followedAt: string }>;
    total: number;
    nextCursor: string | null;
  }>(`/profiles/me/following?${q}`);
  return {
    ...response,
    data: {
      following: response.data.profiles.map((profile) => ({
        ...profile,
        id: profile.username,
        avatarUrl: toPublicMediaUrl(profile.avatarUrl),
      })),
      total: response.data.total,
      nextCursor: response.data.nextCursor,
    },
  };
}

export async function followUser(idOrUsername: string) {
  return api.post<void>(`/profiles/${encodeURIComponent(idOrUsername)}/follow`);
}

export async function unfollowUser(idOrUsername: string) {
  return api.delete<void>(`/profiles/${encodeURIComponent(idOrUsername)}/follow`);
}

export async function updateProfile(data: UpdateProfileData) {
  return api.patch<{ message: string; user: Omit<ApiAuthUser, "avatarUrl" | "bannerUrl"> }>(
    "/auth/me",
    data,
  );
}

export async function exportUserData(currentPassword: string) {
  passwordInputSchema.min(1, "Current password is required.").parse(currentPassword);

  try {
    return await api.post<Blob>("/auth/me/export", { currentPassword }, { responseType: "blob" });
  } catch (error) {
    // Blob responses also apply to API errors; decode those so the UI can show their message.
    if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
      try {
        error.response.data = JSON.parse(await error.response.data.text());
      } catch {
        // Keep the original error when the response is not JSON.
      }
    }
    throw error;
  }
}

export async function getSessions(cursor?: { lastUsedAt: string; id: string } | null) {
  const query = new URLSearchParams({ limit: "20" });
  if (cursor) {
    query.set("cursorLastUsedAt", cursor.lastUsedAt);
    query.set("cursorId", cursor.id);
  }
  return api.get<SessionsResponse>(`/auth/sessions?${query}`);
}

export async function revokeSession(sessionId: string) {
  return api.delete<void>(`/auth/sessions/${sessionId}`);
}

export async function logoutAllSessions(currentPassword: string) {
  passwordInputSchema.min(1).parse(currentPassword);
  return api.delete<{ message: string; sessionsLoggedOut: number }>("/auth/sessions/all", {
    data: { currentPassword },
  });
}

export async function logoutOtherSessions(currentPassword: string) {
  passwordInputSchema.min(1).parse(currentPassword);
  return api.delete<{ message: string; sessionsLoggedOut: number }>("/auth/sessions/others/all", {
    data: { currentPassword },
  });
}

export async function logoutCurrentSession(): Promise<void> {
  const { data } = await api.get<unknown>("/auth/me");
  const { session } = currentUserResponseSchema.parse(data);
  await revokeSession(session.id);
}
