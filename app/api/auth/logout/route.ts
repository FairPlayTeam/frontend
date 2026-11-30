import { isSameOriginRequest } from "@/lib/auth/request-origin";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { AUTH_SESSION_COOKIE, getSessionCookieOptions } from "@/lib/auth/session-cookie";
import { currentUserResponseSchema } from "@/lib/auth/user";

type RevokeResult =
  | { ok: true }
  | {
      ok: false;
      status: number;
      message: string;
    };

function getApiBaseUrl() {
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  if (!apiBaseUrl) {
    throw new Error("env variable NEXT_PUBLIC_API_BASE_URL is not defined");
  }

  return apiBaseUrl.replace(/\/$/, "");
}

async function revokeCurrentBackendSession(token: string) {
  const authHeaders = {
    Authorization: `Bearer ${token}`,
  };
  const apiBaseUrl = getApiBaseUrl();

  let sessionsResponse: Response;

  try {
    sessionsResponse = await fetch(`${apiBaseUrl}/auth/me`, {
      cache: "no-store",
      headers: authHeaders,
    });
  } catch {
    return {
      ok: false,
      status: 503,
      message: "Authentication service is temporarily unavailable. Please try again.",
    } satisfies RevokeResult;
  }

  if (sessionsResponse.status === 401) {
    return { ok: true } satisfies RevokeResult;
  }

  if (!sessionsResponse.ok) {
    return {
      ok: false,
      status: sessionsResponse.status >= 500 ? 503 : sessionsResponse.status,
      message: "Unable to revoke the current session right now. Please try again.",
    } satisfies RevokeResult;
  }

  let currentSession: { id: string };

  try {
    currentSession = currentUserResponseSchema.parse(await sessionsResponse.json()).session;
  } catch {
    return {
      ok: false,
      status: 502,
      message: "Received an invalid session response from the authentication service.",
    } satisfies RevokeResult;
  }

  let revokeResponse: Response;

  try {
    revokeResponse = await fetch(
      `${apiBaseUrl}/auth/sessions/${encodeURIComponent(currentSession.id)}`,
      {
        method: "DELETE",
        headers: authHeaders,
      },
    );
  } catch {
    return {
      ok: false,
      status: 503,
      message: "Authentication service is temporarily unavailable. Please try again.",
    } satisfies RevokeResult;
  }

  if (revokeResponse.status === 401 || revokeResponse.status === 404) {
    return { ok: true } satisfies RevokeResult;
  }

  if (!revokeResponse.ok) {
    return {
      ok: false,
      status: revokeResponse.status >= 500 ? 503 : revokeResponse.status,
      message: "Unable to revoke the current session right now. Please try again.",
    } satisfies RevokeResult;
  }

  return { ok: true } satisfies RevokeResult;
}

async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.set(AUTH_SESSION_COOKIE, "", {
    ...getSessionCookieOptions(),
    maxAge: 0,
  });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_SESSION_COOKIE)?.value?.trim();

  if (token) {
    const revokeResult = await revokeCurrentBackendSession(token);

    if (!revokeResult.ok) {
      return NextResponse.json({ error: revokeResult.message }, { status: revokeResult.status });
    }
  }

  await clearSessionCookie();

  return NextResponse.json({ success: true });
}
