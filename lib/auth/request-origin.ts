export function isSameOriginRequest(request: Pick<Request, "url" | "headers">): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    const expectedOrigin = new URL(process.env.APP_ORIGIN || request.url).origin;
    return origin === expectedOrigin;
  } catch {
    return false;
  }
}
