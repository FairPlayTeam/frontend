import { api } from "./api";
import { toPublicMediaUrl } from "./api-path";
import type { Pagination } from "./video";
import { z } from "zod";

export const MODERATION_REASON_MAX_LENGTH = 1000;

export const moderationReasonSchema = z
  .string()
  .trim()
  .min(1, "A reason is required.")
  .max(MODERATION_REASON_MAX_LENGTH, "The reason cannot exceed 1,000 characters.")
  .refine((reason) => !reason.includes("\u0000"), "The reason cannot contain NUL characters.");

export type ModVideoItem = {
  id: string;
  publicId: string;
  title: string;
  thumbnailUrl: string | null;
  processingStatus: "draft" | "uploading" | "queued" | "processing" | "ready" | "failed";
  moderationStatus: "pending" | "approved" | "rejected";
  visibility: "public" | "unlisted";
  deletionRequestedAt: string | null;
  deletionReason: string | null;
  deletionOrigin: "moderator" | "admin" | null;
  user: { id: string; username: string; displayName: string | null };
  createdAt: string;
};

export type ModerationFilter = ModVideoItem["moderationStatus"] | "scheduled_deletion" | "";

export function matchesModerationFilter(video: ModVideoItem, filter: ModerationFilter) {
  if (filter === "") return true;
  if (filter === "scheduled_deletion") return video.deletionRequestedAt !== null;
  return video.deletionRequestedAt === null && video.moderationStatus === filter;
}

type ApiModeratorVideo = {
  id: string;
  publicId: string;
  ownerId: string;
  username: string;
  title: string;
  thumbnailPath: string | null;
  processingStatus: ModVideoItem["processingStatus"];
  moderationStatus: ModVideoItem["moderationStatus"];
  visibility: "public" | "unlisted";
  deletionRequestedAt: string | null;
  deletionReason: string | null;
  deletionOrigin: "moderator" | "admin" | null;
  createdAt: string;
};

function mapModeratorVideo(video: ApiModeratorVideo): ModVideoItem {
  return {
    id: video.id,
    publicId: video.publicId,
    title: video.title,
    thumbnailUrl: toPublicMediaUrl(video.thumbnailPath),
    processingStatus: video.processingStatus,
    moderationStatus: video.moderationStatus,
    visibility: video.visibility,
    deletionRequestedAt: video.deletionRequestedAt,
    deletionReason: video.deletionReason,
    deletionOrigin: video.deletionOrigin,
    user: { id: video.ownerId, username: video.username, displayName: null },
    createdAt: video.createdAt,
  };
}

export type ModVideosResponse = {
  videos: ModVideoItem[];
  pagination: Pagination<{ createdAt: string; id: string }>;
};

export async function listModeratorVideos(
  params: {
    page?: number;
    limit?: number;
    processingStatus?: "draft" | "uploading" | "queued" | "processing" | "ready" | "failed";
    moderationStatus?: "pending" | "approved" | "rejected";
    search?: string;
    sort?: "newest" | "oldest";
    cursor?: { createdAt: string; id: string } | null;
  } = {},
) {
  const q = new URLSearchParams();
  if (params.limit) q.set("limit", String(params.limit));
  if (params.processingStatus) q.set("processingStatus", String(params.processingStatus));
  if (params.moderationStatus) q.set("moderationStatus", String(params.moderationStatus));
  if (params.search) q.set("search", String(params.search));
  if (params.sort) q.set("sort", String(params.sort));

  if (params.cursor) {
    q.set("cursorCreatedAt", params.cursor.createdAt);
    q.set("cursorId", params.cursor.id);
  }
  const qs = q.toString();
  const response = await api.get<{
    videos: ApiModeratorVideo[];
    total: number;
    nextCursor: { createdAt: string; id: string } | null;
  }>(`/moderation/videos${qs ? `?${qs}` : ""}`);
  const videos = response.data.videos.map(mapModeratorVideo);
  const page = params.page ?? 1;
  const limit = params.limit ?? 20;
  return {
    ...response,
    data: {
      videos,
      pagination: {
        page,
        limit,
        totalItems: response.data.total,
        totalPages: Math.max(1, Math.ceil(response.data.total / limit)),
        itemsReturned: videos.length,
        nextCursor: response.data.nextCursor,
      },
    },
  };
}

export async function getModeratorVideoPage(
  params: Omit<NonNullable<Parameters<typeof listModeratorVideos>[0]>, "moderationStatus"> & {
    moderationStatus?: ModerationFilter;
  } = {},
) {
  const { moderationStatus = "pending", ...apiParams } = params;
  let cursor = apiParams.cursor;

  // The API has no deletion filter. Skip empty filtered pages while retaining its cursor.
  while (true) {
    const response = await listModeratorVideos({
      ...apiParams,
      moderationStatus:
        moderationStatus === "scheduled_deletion" || moderationStatus === ""
          ? undefined
          : moderationStatus,
      cursor,
    });
    const videos = response.data.videos.filter((video) =>
      matchesModerationFilter(video, moderationStatus),
    );
    const nextCursor = response.data.pagination.nextCursor ?? null;
    if (videos.length > 0 || !nextCursor) return { videos, nextCursor };
    cursor = nextCursor;
  }
}

export async function requestModerationDeletion(id: string, reason: string) {
  const response = await api.post<{ video: ApiModeratorVideo }>(
    `/moderation/videos/${encodeURIComponent(id)}/deletion`,
    {
      reason: moderationReasonSchema.parse(reason),
    },
  );

  return {
    ...response,
    data: { video: mapModeratorVideo(response.data.video) },
  };
}

export async function updateModeration(
  id: string,
  input: { decision: "approved" } | { decision: "rejected"; reason: string },
) {
  const response = await api.post<{
    video: {
      id: string;
      title: string;
      moderationStatus: "approved" | "rejected";
      processingStatus: ModVideoItem["processingStatus"];
    };
  }>(`/moderation/videos/${encodeURIComponent(id)}/moderation`, {
    decision: input.decision,
    ...(input.decision === "rejected"
      ? { reason: moderationReasonSchema.parse(input.reason) }
      : {}),
  });
  return { ...response, data: { ...response.data, message: `Video ${input.decision}` } };
}
