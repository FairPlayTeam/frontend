import axios from "axios";
import { api } from "../api";
import { mapCurrentUserResponse } from "./user";
import { getUser } from "../users";

export type LoginInput = {
  emailOrUsername: string;
  password: string;
};

export type RegisterInput = {
  email: string;
  username: string;
  password: string;
};

export type ForgotPasswordInput = {
  email: string;
};

export type ResetPasswordInput = {
  email: string;
  code: string;
  password: string;
};

export async function getCurrentUser() {
  const response = await api.get<unknown>("/auth/me");
  const user = mapCurrentUserResponse(response.data);
  try {
    const profileResponse = await getUser(user.username);
    return {
      ...response,
      data: {
        ...user,
        createdAt: profileResponse.data.createdAt,
        followerCount: profileResponse.data.followerCount,
        followingCount: profileResponse.data.followingCount,
      },
    };
  } catch {
    return { ...response, data: user };
  }
}

export async function login(input: LoginInput) {
  return axios.post<{ success: boolean }>("/api/auth/login", input, { withCredentials: true });
}

export async function register(input: RegisterInput) {
  return api.post<void>("/auth/register", input);
}

export async function verifyEmail(email: string, code: string) {
  return axios.post<{ success: boolean }>(
    "/api/auth/verify-email",
    { email, code },
    { withCredentials: true },
  );
}

export async function resendVerificationEmail(email: string) {
  return api.post<void>("/auth/resend-verification", { email });
}

export async function requestPasswordReset(input: ForgotPasswordInput) {
  return axios.post<{ message: string }>("/api/auth/forgot-password", input, {
    withCredentials: true,
  });
}

export async function resetPassword(input: ResetPasswordInput) {
  return axios.post<{ message: string; sessionsLoggedOut: number }>(
    "/api/auth/reset-password",
    input,
    {
      withCredentials: true,
    },
  );
}

export async function logout() {
  return axios.post<{ success: boolean }>("/api/auth/logout", undefined, { withCredentials: true });
}

export async function clearAuthSession() {
  return axios.delete<{ success: boolean }>("/api/auth/session", { withCredentials: true });
}
