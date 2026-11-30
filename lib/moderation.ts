import { api } from "./api";
import { toPublicMediaUrl } from "./api-path";
import type { Pagination } from "./video";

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

export async function requestModerationDeletion(id: string) {
  const response = await api.post<{ video: ApiModeratorVideo }>(
    `/moderation/videos/${encodeURIComponent(id)}/deletion`,
    {
      reason: "Scheduled for deletion by moderator.",
    },
  );

  return {
    ...response,
    data: { video: mapModeratorVideo(response.data.video) },
  };
}

export async function updateModeration(id: string, action: "approve" | "reject") {
  const response = await api.post<{
    video: {
      id: string;
      title: string;
      moderationStatus: "approved" | "rejected";
      processingStatus: ModVideoItem["processingStatus"];
    };
  }>(`/moderation/videos/${id}/moderation`, {
    decision: action === "approve" ? "approved" : "rejected",
    ...(action === "reject" ? { reason: "Rejected by moderator." } : {}),
  });
  return { ...response, data: { ...response.data, message: `Video ${action}d` } };
}
