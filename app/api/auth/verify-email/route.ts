import { issuedSessionSchema } from "@/lib/auth/user";
import { isSameOriginRequest } from "@/lib/auth/request-origin";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getForwardedClientHeaders } from "@/lib/auth/forwarded-client-headers";
import { AUTH_SESSION_COOKIE, getSessionCookieOptions } from "@/lib/auth/session-cookie";

function getApiBaseUrl() {
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  if (!apiBaseUrl) {
    throw new Error("env variable NEXT_PUBLIC_API_BASE_URL is not defined");
  }

  return apiBaseUrl.replace(/\/$/, "");
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const payload = await request.json();

  const headers = getForwardedClientHeaders(request.headers);
  headers.set("Content-Type", "application/json");

  const response = await fetch(`${getApiBaseUrl()}/auth/verify-email`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    return new NextResponse(await response.text(), {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("Content-Type") ?? "application/json",
      },
    });
  }

  const parsed = issuedSessionSchema.safeParse(await response.json());
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid authentication response." }, { status: 502 });
  const data = parsed.data;

  const cookieStore = await cookies();
  cookieStore.set(
    AUTH_SESSION_COOKIE,
    data.sessionKey,
    getSessionCookieOptions(new Date(data.session.expiresAt)),
  );

  return NextResponse.json({ success: true });
}
