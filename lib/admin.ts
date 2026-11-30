import { api } from "./api";
import { toPublicMediaUrl } from "./api-path";
import type { Pagination } from "./video";

export type AdminViewUser = {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  avatarUrl?: string | null;
  role: "user" | "moderator" | "admin";
  isActive: boolean;
  isVerified: boolean;
  isBanned: boolean;
  banReasonPrivate: string | null;
  createdAt: string;
  followerCount?: number;
  followingCount?: number;
  videoCount?: number;
  totalViews?: string;
};

export type AdminUsersResponse = {
  users: AdminViewUser[];
  pagination: Pagination<{ createdAt: string; id: string }>;
};

export async function adminListUsers(
  params: {
    search?: string;
    isBanned?: "true" | "false";
    page?: number;
    limit?: number;
    sort?: string;
    cursor?: { createdAt: string; id: string } | null;
  } = {},
) {
  const q = new URLSearchParams();
  if (params.search) q.set("search", params.search);
  if (params.isBanned) q.set("banStatus", params.isBanned === "true" ? "banned" : "notbanned");
  if (params.limit) q.set("limit", String(params.limit));
  if (params.cursor) {
    q.set("cursorCreatedAt", params.cursor.createdAt);
    q.set("cursorId", params.cursor.id);
  }

  const qs = q.toString();
  const response = await api.get<{
    accounts: AdminViewUser[];
    total: number;
    nextCursor: { createdAt: string; id: string } | null;
  }>(`/admin/users${qs ? `?${qs}` : ""}`);
  const users = response.data.accounts.map((account) => ({
    ...account,
    avatarUrl: toPublicMediaUrl(account.avatarUrl),
    isActive: !account.isBanned,
    banReasonPrivate: account.banReasonPrivate ?? null,
  }));
  const page = params.page ?? 1;
  const limit = params.limit ?? 20;
  return {
    ...response,
    data: {
      users,
      pagination: {
        page,
        limit,
        totalItems: response.data.total,
        totalPages: Math.max(1, Math.ceil(response.data.total / limit)),
        itemsReturned: users.length,
        nextCursor: response.data.nextCursor,
      },
    },
  };
}

export async function adminUpdateRole(id: string, role: "user" | "moderator" | "admin") {
  const response = await api.patch<{
    message: string;
    account: Pick<AdminViewUser, "id" | "email" | "username" | "displayName" | "role"> &
      Partial<AdminViewUser>;
  }>(`/admin/users/${id}/role`, { role });
  return { ...response, data: { ...response.data, user: response.data.account } };
}

export async function adminUpdateBan(id: string, isBanned: boolean, privateReason?: string) {
  const response = await api.post<{
    message: string;
    account: Pick<
      AdminViewUser,
      "id" | "username" | "email" | "displayName" | "role" | "isBanned"
    > & { banReason: string | null };
  }>(
    `/admin/users/${id}/${isBanned ? "ban" : "unban"}`,
    isBanned ? { reason: privateReason?.trim() || "Banned by administrator." } : undefined,
  );
  return {
    ...response,
    data: {
      ...response.data,
      user: {
        ...response.data.account,
        banReasonPrivate: response.data.account.banReason ?? null,
      },
    },
  };
}
