import { api } from "./api";
import { toPublicMediaUrl } from "./api-path";
import type { Pagination } from "./video";
import { commentContentSchema } from "./comment-schema";

export type CommentItem = {
  id: string;
  rootCommentId?: string | null;
  replyingTo?: { commentId: string; username: string } | null;
  content: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  likeCount: number;
  likedByMe?: boolean;
  user: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  _count?: { replies: number };
  replies?: CommentItem[];
};

export type CommentsResponse = {
  comments: CommentItem[];
  pagination: Pagination<CommentCursor>;
};

export type DeleteCommentResponse = {
  message: string;
  deletionMode: "soft" | "hard";
  commentId: string;
};

type ApiComment = {
  id: string;
  content: string | null;
  isDeleted: boolean;
  createdAt: string;
  rootCommentId: string | null;
  replyingTo?: { commentId: string; username: string } | null;
  likeCount: number;
  viewerHasLiked: boolean;
  replyCount?: number;
  author: {
    username: string;
    displayName: string | null;
    avatarUrl?: string | null;
  } | null;
};

export type CommentCursor = { createdAt: string; id: string };

function mapComment(comment: ApiComment): CommentItem {
  const author = comment.author ?? {
    id: "deleted",
    username: "deleted",
    displayName: "Deleted user",
    avatarUrl: null,
  };
  return {
    id: comment.id,
    rootCommentId: comment.rootCommentId,
    replyingTo: comment.replyingTo ?? null,
    isDeleted: comment.isDeleted,
    content: comment.isDeleted ? "[deleted]" : (comment.content ?? ""),
    createdAt: comment.createdAt,
    updatedAt: comment.createdAt,
    likeCount: comment.likeCount,
    likedByMe: comment.viewerHasLiked,
    user: {
      id: author.username,
      username: author.username,
      displayName: author.displayName,
      avatarUrl: toPublicMediaUrl(author.avatarUrl),
    },
    _count: { replies: comment.replyCount ?? 0 },
  };
}

function appendCursor(q: URLSearchParams, cursor?: CommentCursor | null) {
  if (!cursor) return;
  q.set("cursorCreatedAt", cursor.createdAt);
  q.set("cursorId", cursor.id);
}

export async function getVideoComments(
  videoId: string,
  params?: {
    page?: number;
    limit?: number;
    cursor?: CommentCursor | null;
  },
) {
  const q = new URLSearchParams();
  if (params?.limit) q.set("limit", String(params.limit));
  appendCursor(q, params?.cursor);

  const qs = q.toString();
  const response = await api.get<{
    comments: ApiComment[];
    total: number;
    nextCursor: CommentCursor | null;
  }>(`/videos/${encodeURIComponent(videoId)}/comments${qs ? `?${qs}` : ""}`);
  const comments = response.data.comments.map(mapComment);
  const limit = params?.limit ?? 20;
  const page = params?.page ?? 1;
  return {
    ...response,
    data: {
      comments,
      pagination: {
        page,
        limit,
        totalItems: response.data.total,
        totalPages: Math.max(1, Math.ceil(response.data.total / limit)),
        itemsReturned: comments.length,
        nextCursor: response.data.nextCursor,
      },
    },
  };
}

export async function addComment(
  videoId: string,
  content: string,
  rootCommentId?: string,
  replyingToCommentId?: string,
) {
  const path = rootCommentId
    ? `/videos/${encodeURIComponent(videoId)}/comments/${encodeURIComponent(rootCommentId)}/replies`
    : `/videos/${encodeURIComponent(videoId)}/comments`;
  const response = await api.post<{ comment: ApiComment }>(path, {
    content: commentContentSchema.parse(content),
    ...(replyingToCommentId ? { replyingToCommentId } : {}),
  });
  return { ...response, data: { comment: mapComment(response.data.comment) } };
}

export async function likeComment(videoId: string, commentId: string) {
  return api.put<void>(
    `/videos/${encodeURIComponent(videoId)}/comments/${encodeURIComponent(commentId)}/like`,
  );
}

export async function unlikeComment(videoId: string, commentId: string) {
  return api.delete<void>(
    `/videos/${encodeURIComponent(videoId)}/comments/${encodeURIComponent(commentId)}/like`,
  );
}

export async function getCommentReplies(
  videoId: string,
  commentId: string,
  page = 1,
  limit = 20,
  cursor?: CommentCursor | null,
) {
  const q = new URLSearchParams({ limit: String(limit) });
  appendCursor(q, cursor);
  const response = await api.get<{
    replies: ApiComment[];
    total: number;
    nextCursor: CommentCursor | null;
  }>(
    `/videos/${encodeURIComponent(videoId)}/comments/${encodeURIComponent(commentId)}/replies?${q}`,
  );
  const replies = response.data.replies.map(mapComment);
  return {
    ...response,
    data: {
      replies,
      pagination: {
        page,
        limit,
        totalItems: response.data.total,
        totalPages: Math.max(1, Math.ceil(response.data.total / limit)),
        itemsReturned: replies.length,
        nextCursor: response.data.nextCursor,
      },
    },
  };
}

export async function deleteComment(videoId: string, commentId: string) {
  const response = await api.delete<void>(
    `/videos/${encodeURIComponent(videoId)}/comments/${encodeURIComponent(commentId)}`,
  );
  return {
    ...response,
    // v2 always uses its soft-delete protocol so thread context and aggregates stay coherent.
    data: { message: "Comment deleted", deletionMode: "soft" as const, commentId },
  };
}
