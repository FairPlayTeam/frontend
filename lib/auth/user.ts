import { z } from "zod";
import type { User } from "../users";
import { toPublicMediaUrl } from "../api-path";

const authUserSchema = z.object({
  email: z.string().email(),
  username: z.string().min(1),
  displayName: z.string().nullable(),
  bio: z.string().nullable(),
  role: z.enum(["user", "moderator", "admin"]),
  avatarUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
});

export type ApiAuthUser = z.infer<typeof authUserSchema>;

export const currentUserResponseSchema = z.object({
  user: authUserSchema,
  session: z.object({ id: z.string().min(1), expiresAt: z.string().datetime() }),
});

export const issuedSessionSchema = z.object({
  sessionKey: z.string().min(1),
  session: z.object({ id: z.string().min(1), expiresAt: z.string().datetime() }),
});

export function mapCurrentUserResponse(value: unknown): User {
  const { user } = currentUserResponseSchema.parse(value);
  return {
    ...user,
    // The existing UI uses id as its identity key; public usernames are canonical.
    id: user.username,
    avatarUrl: toPublicMediaUrl(user.avatarUrl),
    bannerUrl: toPublicMediaUrl(user.bannerUrl),
  };
}
