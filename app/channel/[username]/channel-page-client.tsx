"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, Pencil } from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import { VideoCard } from "@/components/app/video/video-card";
import { FollowButton } from "@/components/ui/follow-button";
import { Button } from "@/components/ui/button";

import { getUser, getUserVideos, type PublicUser, type UserVideoItem } from "@/lib/users";
import { useAuth } from "@/context/auth-context";
import UserAvatar from "@/components/ui/user-avatar";
import useInfiniteScroll from "@/hooks/use-infinite-scroll";
import UserListModal from "@/components/ui/user-list-modal";
import { buildAuthHref, buildServiceUnavailableHref } from "@/lib/safe-redirect";

type LoadState = "idle" | "loading" | "ready" | "error";

type ChannelPageClientProps = {
  username: string;
  initialUser: PublicUser | null;
  initialVideos: UserVideoItem[];
  initialTotalPages?: number;
  initialNextCursor?: { createdAt: string; publicId: string } | null;
  initialError?: string | null;
};

const PAGE_SIZE = 10;

function mergeUniqueVideos(prev: UserVideoItem[], next: UserVideoItem[]) {
  if (next.length === 0) return prev;
  const seen = new Set(prev.map((item) => item.id));
  const merged = [...prev];

  for (const item of next) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }

  return merged;
}

export default function ChannelPageClient({
  username,
  initialUser,
  initialVideos,
  initialNextCursor,
  initialError,
}: ChannelPageClientProps) {
  const router = useRouter();
  const { user: me, isUnavailable, errorMessage } = useAuth();
  const pathname = usePathname();

  const [user, setUser] = useState<PublicUser | null>(initialUser);
  const [videos, setVideos] = useState<UserVideoItem[]>(initialVideos);
  const [state, setState] = useState<LoadState>(() => {
    if (initialError) return "error";
    return initialUser ? "ready" : "idle";
  });
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [page, setPage] = useState(initialUser ? 1 : 0);
  const [nextCursor, setNextCursor] = useState(initialNextCursor ?? null);
  const [hasMore, setHasMore] = useState(() => {
    if (!initialUser) return false;
    return Boolean(initialNextCursor);
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const [userListConfig, setUserListConfig] = useState<{
    isOpen: boolean;
    type: "followers" | "following";
  }>({ isOpen: false, type: "followers" });

  const requestSeq = useRef(0);
  const shouldFetchInitial = !initialUser && !initialError;
  const meUsername = me?.username ?? null;
  const userUsername = user?.username ?? null;
  const isMe = !!meUsername && !!userUsername && meUsername === userUsername;
  const isReady = state === "ready";
  const isLoading = state === "loading" || state === "idle";

  const [previousInitial, setPreviousInitial] = useState({
    username,
    initialError,
    initialUser,
    initialVideos,
    initialNextCursor,
  });
  if (
    previousInitial.username !== username ||
    previousInitial.initialError !== initialError ||
    previousInitial.initialUser !== initialUser ||
    previousInitial.initialVideos !== initialVideos ||
    previousInitial.initialNextCursor !== initialNextCursor
  ) {
    setPreviousInitial({ username, initialError, initialUser, initialVideos, initialNextCursor });

    if (initialError) {
      setUser(null);
      setVideos([]);
      setError(initialError);
      setPage(0);
      setHasMore(false);
      setNextCursor(null);
      setState("error");
    } else if (initialUser) {
      setUser(initialUser);
      setVideos(initialVideos);
      setError(null);
      setPage(1);
      setHasMore(Boolean(initialNextCursor));
      setNextCursor(initialNextCursor ?? null);
      setState("ready");
    } else {
      setUser(null);
      setVideos([]);
      setError(null);
      setPage(0);
      setHasMore(false);
      setNextCursor(null);
      setState("idle");
    }
  }

  useEffect(() => {
    if (!username) return;

    if (!shouldFetchInitial) return;
    const seq = ++requestSeq.current;

    const run = async () => {
      setState("loading");
      setError(null);

      try {
        const [profileResult, videosResult] = await Promise.allSettled([
          getUser(username),
          getUserVideos(username, 1, PAGE_SIZE),
        ]);

        if (requestSeq.current !== seq) return;

        if (profileResult.status === "rejected") throw profileResult.reason;
        const u = profileResult.value.data;
        const vs = videosResult.status === "fulfilled" ? videosResult.value.data : null;

        setUser({ ...u, videoCount: vs?.pagination?.totalItems ?? null });
        const initial = vs?.videos ?? [];
        const responseCursor = vs?.pagination?.nextCursor as
          { createdAt: string; publicId: string } | null | undefined;
        setVideos(initial);
        setPage(1);
        setNextCursor(responseCursor ?? null);
        setHasMore(Boolean(responseCursor));
        setState("ready");
      } catch (e: unknown) {
        if (requestSeq.current !== seq) return;
        const message = e instanceof Error ? e.message : "Failed to load channel.";
        setUser(null);
        setVideos([]);
        setError(message);
        setState("error");
      }
    };

    run();
    return () => {
      requestSeq.current += 1;
    };
  }, [shouldFetchInitial, username]);

  useEffect(() => {
    if (!meUsername || !userUsername || isMe) return;

    let active = true;

    getUser(userUsername)
      .then((res) => {
        if (!active) return;
        setUser((previous) => ({ ...res.data, videoCount: previous?.videoCount ?? null }));
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [isMe, meUsername, userUsername]);

  const loadMore = useCallback(async () => {
    if (!username || !isReady || loadingMore || !hasMore) return;

    setLoadingMore(true);
    const seq = requestSeq.current;
    const nextPage = page + 1;

    try {
      const vsRes = await getUserVideos(username, nextPage, PAGE_SIZE, nextCursor);
      if (requestSeq.current !== seq) return;

      const vs = vsRes.data;
      const nextVideos = vs?.videos ?? [];
      const responseCursor = vs?.pagination?.nextCursor as
        { createdAt: string; publicId: string } | null | undefined;

      setVideos((prev) => mergeUniqueVideos(prev, nextVideos));
      setPage(nextPage);
      setNextCursor(responseCursor ?? null);
      setHasMore(Boolean(responseCursor));
    } catch {
      if (requestSeq.current !== seq) return;
      setHasMore(false);
    } finally {
      if (requestSeq.current !== seq) return;
      setLoadingMore(false);
    }
  }, [hasMore, isReady, loadingMore, nextCursor, page, username]);

  const sentinelRef = useInfiniteScroll({
    hasMore,
    isLoading: !isReady || loadingMore,
    onLoadMore: loadMore,
  });

  const bannerUrl = user?.bannerUrl;

  const onFollowerDelta = (delta: number) => {
    setUser((prev) => {
      if (!prev) return prev;
      const nextCount = Math.max(0, (prev.followerCount ?? 0) + delta);
      return { ...prev, followerCount: nextCount };
    });
  };

  const openUserList = (type: "followers" | "following") => {
    setUserListConfig({ isOpen: true, type });
  };
  if (isLoading) {
    return (
      <div className="h-[calc(100vh-5rem)] w-full grid place-items-center">
        <Spinner className="size-18" />
      </div>
    );
  }

  if (state === "error" || !user) {
    return (
      <div className="container mx-auto px-4 py-8 text-center">
        <h2 className="text-2xl mb-4">Error</h2>
        <p className="text-muted-foreground">{error || "User not found"}</p>
      </div>
    );
  }

  return (
    <div className="w-full bg-background">
      {bannerUrl ? (
        <div className="relative w-full h-32 md:h-48 lg:h-56 overflow-hidden bg-muted">
          <Image
            unoptimized
            src={bannerUrl}
            alt={`${user.username} banner`}
            fill
            className="object-cover"
            sizes="100vw"
            priority
          />
        </div>
      ) : null}

      <div className="container mx-auto px-4 pb-8">
        <div
          className={`flex flex-col md:flex-row gap-6 relative ${
            !bannerUrl ? "md:items-center mt-6" : ""
          }`}
        >
          <div
            className={`flex justify-center md:justify-start shrink-0 relative z-10 ${
              bannerUrl ? "-mt-12 md:-mt-16" : ""
            }`}
          >
            <UserAvatar
              user={user}
              className="h-34 w-34 md:h-34 md:w-34 border-5 border-background bg-card rounded-full"
            />
          </div>

          <div className={`flex-1 min-w-0 ${bannerUrl ? "md:mt-6" : ""} text-center md:text-left`}>
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
              <div className="space-y-3">
                <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">
                  {user.displayName || user.username}
                </h1>

                <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-sm text-muted-foreground">
                  <span>@{user.username}</span>
                  <span>-</span>
                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="size-4" />
                    <span>
                      Joined{" "}
                      {new Date(user.createdAt).toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "long",
                      })}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center md:justify-start gap-6 text-sm">
                  <button
                    type="button"
                    disabled
                    title="Follower list unavailable"
                    aria-label="Open followers list"
                    className="flex items-center gap-1.5 hover:text-foreground transition-colors"
                  >
                    <span className="font-semibold tabular-nums">{user.followerCount}</span>
                    <span className="text-muted-foreground">Followers</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isMe}
                    onClick={() => openUserList("following")}
                    aria-label="Open following list"
                    className="flex items-center gap-1.5 hover:text-foreground transition-colors"
                  >
                    <span className="font-semibold tabular-nums">{user.followingCount}</span>
                    <span className="text-muted-foreground">Following</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold tabular-nums">{user.videoCount ?? "?"}</span>
                    <span className="text-muted-foreground">Videos</span>
                  </div>
                </div>

                {user.bio && (
                  <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                    {user.bio}
                  </p>
                )}
              </div>

              <div className="flex flex-col items-center md:items-end gap-3 shrink-0">
                {isMe ? (
                  <Button
                    variant="outline"
                    onClick={() => router.push(`/profile`)}
                    className="w-full rounded-full gap-3 px-4 py-2 text-sm font-semibold"
                  >
                    <Pencil className="size-4" />
                    <span>Edit Channel</span>
                  </Button>
                ) : isUnavailable && !me ? (
                  <Link href={buildServiceUnavailableHref(pathname || "/")}>
                    <Button
                      variant="outline"
                      className="rounded-full px-4 py-2 text-sm font-semibold"
                      title={errorMessage ?? undefined}
                    >
                      Auth unavailable
                    </Button>
                  </Link>
                ) : !me ? (
                  <Link href={buildAuthHref("/login", pathname || "/")}>
                    <Button
                      variant="outline"
                      className="rounded-full px-4 py-2 text-sm font-semibold"
                    >
                      Login to Subscribe
                    </Button>
                  </Link>
                ) : (
                  <FollowButton
                    username={user.username ?? ""}
                    initialFollowing={Boolean(user.isFollowing)}
                    onChangeCount={onFollowerDelta}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 pb-16">
        {videos.length === 0 ? (
          <p className="flex justify-center pt-16 text-sm text-muted-foreground">No videos yet.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {videos.map((v) => {
              const createdAtLabel = new Date(v.createdAt).toLocaleDateString();
              const meta = `${v.viewCount} views - ${createdAtLabel}`;

              return (
                <VideoCard
                  key={v.id}
                  thumbnailUrl={v.thumbnailUrl}
                  durationSeconds={v.duration}
                  title={v.title}
                  displayName={user.displayName || user.username}
                  meta={meta}
                  href={`/video/${v.id}`}
                  variant="grid"
                />
              );
            })}

            <div ref={sentinelRef} className="h-1 col-span-full" />

            {loadingMore ? (
              <div className="w-full grid place-items-center py-8 col-span-full">
                <Spinner className="size-14" />
              </div>
            ) : null}
          </div>
        )}
      </div>

      <UserListModal
        isOpen={userListConfig.isOpen}
        onClose={() => setUserListConfig((prev) => ({ ...prev, isOpen: false }))}
        username={user.username}
        type={userListConfig.type}
      />
    </div>
  );
}
