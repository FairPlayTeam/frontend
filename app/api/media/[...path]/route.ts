import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

// Preserve legacy image URLs without proxying media bodies or storage credentials.
export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const name = path.join("/");
  if (
    !/^(?:profiles\/[^/]+\/(?:avatar|banner)|videos\/[A-Za-z0-9_]{10}\/(?:thumbnail|hls\/master\.m3u8|hls\/[A-Za-z0-9_]+\/(?:240p|480p|720p|1080p)\/(?:index\.m3u8|segments\/[^/]+)))$/.test(
      name,
    ) ||
    path.some((segment) => segment === "." || segment === "..")
  ) {
    return NextResponse.json({ error: "NotFound" }, { status: 404 });
  }
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) return NextResponse.json({ error: "ServiceUnavailable" }, { status: 503 });
  return NextResponse.redirect(
    `${apiBase.replace(/\/+$/, "")}/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`,
    { status: 307, headers: { "Cache-Control": "no-store" } },
  );
}
