"use client";

import { useEffect, useRef, useState, useCallback, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import { toast } from "sonner";
import { AuthUnavailableNotice } from "@/components/app/auth/auth-unavailable-notice";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ModVideoCard } from "@/components/app/video/mod-video-card";

import {
  listModeratorVideos,
  requestModerationDeletion,
  type ModVideoItem,
  updateModeration,
} from "@/lib/moderation";
import { buildServiceUnavailableHref } from "@/lib/safe-redirect";
import { useAuth } from "@/context/auth-context";

type LoadState = "idle" | "loading" | "ready" | "error";

type ModeratorListParams = NonNullable<Parameters<typeof listModeratorVideos>[0]>;

type Filters = {
  search: string;
  moderationStatus: ModeratorListParams["moderationStatus"] | "";
  processingStatus: ModeratorListParams["processingStatus"] | "";
  sort: "newest" | "oldest";
};

const PAGE_SIZE = 20;

const DEFAULT_FILTERS: Filters = {
  search: "",
  moderationStatus: "pending",
  processingStatus: "",
  sort: "newest",
};

const isModerationStatus = (value: string): value is NonNullable<Filters["moderationStatus"]> =>
  value === "pending" || value === "approved" || value === "rejected";

const isProcessingStatus = (value: string): value is NonNullable<Filters["processingStatus"]> =>
  ["draft", "uploading", "queued", "processing", "ready", "failed"].includes(value);

export default function ModerationPage() {
  const router = useRouter();
  const { user: me, isLoading, isUnavailable, errorMessage } = useAuth();
  const isModerator = me?.role === "admin" || me?.role === "moderator";

  const [nextCursor, setNextCursor] = useState<{ createdAt: string; id: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [videos, setVideos] = useState<ModVideoItem[]>([]);
  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [moderatingIds, setModeratingIds] = useState<Set<string>>(() => new Set());
  const [videoToDelete, setVideoToDelete] = useState<ModVideoItem | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [pendingSearch, setPendingSearch] = useState("");

  const requestSeq = useRef(0);

  const handleConfirmDelete = async () => {
    if (!videoToDelete) return;
    const videoId = videoToDelete.id;
    setVideoToDelete(null);

    try {
      const response = await requestModerationDeletion(videoId);
      setVideos((prev) =>
        prev.map((video) => (video.id === videoId ? response.data.video : video)),
      );
      toast.success("Deletion scheduled. The video will be permanently deleted after 7 days.");
    } catch {
      toast.error("Failed to schedule video deletion");
    }
  };

  const handleCancelDelete = () => {
    setVideoToDelete(null);
  };

  const handleModerateVideo = async (videoId: string, action: "approve" | "reject") => {
    if (moderatingIds.has(videoId)) return;

    let removedItem: ModVideoItem | null = null;
    let removedIndex = -1;

    setModeratingIds((prev) => new Set(prev).add(videoId));
    setVideos((prev) => {
      removedIndex = prev.findIndex((v) => v.id === videoId);
      if (removedIndex === -1) return prev;
      removedItem = prev[removedIndex];
      return prev.filter((v) => v.id !== videoId);
    });

    try {
      await updateModeration(videoId, action);
      toast.success(action === "approve" ? "Video approved" : "Video rejected");
    } catch {
      if (removedItem && removedIndex >= 0) {
        setVideos((prev) => {
          const next = [...prev];
          next.splice(removedIndex, 0, removedItem as ModVideoItem);
          return next;
        });
      }
      toast.error("Failed to update moderation status.");
    } finally {
      setModeratingIds((prev) => {
        const next = new Set(prev);
        next.delete(videoId);
        return next;
      });
    }
  };

  const setFilter = useCallback(<K extends keyof Filters>(key: K, value: Filters[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFilters((prev) => ({
      ...prev,
      search: pendingSearch.trim(),
    }));
  };

  const handleClearSearch = () => {
    setPendingSearch("");
    setFilter("search", "");
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setPendingSearch("");
  };

  useEffect(() => {
    const seq = ++requestSeq.current;

    if (!me || !isModerator) return;

    const run = async () => {
      setState("loading");
      setError(null);

      try {
        const params: Parameters<typeof listModeratorVideos>[0] = {
          page: 1,
          limit: PAGE_SIZE,
        };
        if (filters.search) params.search = filters.search;
        if (filters.moderationStatus) params.moderationStatus = filters.moderationStatus;
        if (filters.processingStatus) params.processingStatus = filters.processingStatus;
        if (filters.sort) params.sort = filters.sort;

        const videosRes = await listModeratorVideos(params);
        if (requestSeq.current !== seq) return;

        setVideos(videosRes.data?.videos ?? []);
        setNextCursor(videosRes.data.pagination.nextCursor);
        setState("ready");
      } catch (error) {
        if (requestSeq.current !== seq) return;
        setState("error");
        setError(error instanceof Error ? error.message : "Failed to load videos");
      }
    };

    run();

    return () => {
      requestSeq.current += 1;
    };
  }, [me, isModerator, filters]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    const seq = requestSeq.current;
    setLoadingMore(true);
    try {
      const response = await listModeratorVideos({
        limit: PAGE_SIZE,
        sort: filters.sort,
        search: filters.search || undefined,
        moderationStatus: filters.moderationStatus || undefined,
        processingStatus: filters.processingStatus || undefined,
        cursor: nextCursor,
      });
      if (seq !== requestSeq.current) return;
      setVideos((previous) => [
        ...previous,
        ...response.data.videos.filter((video) => !previous.some((item) => item.id === video.id)),
      ]);
      setNextCursor(response.data.pagination.nextCursor);
    } catch {
      toast.error("Failed to load more videos.");
    } finally {
      setLoadingMore(false);
    }
  };

  if (isUnavailable && !me) {
    return (
      <AuthUnavailableNotice
        description={
          errorMessage ??
          "FairPlay could not confirm your session right now, so moderation tools are temporarily unavailable."
        }
        actionHref={buildServiceUnavailableHref("/moderator")}
      />
    );
  }

  if (!isLoading && me && !isModerator) {
    return (
      <div className="container mx-auto px-4 py-10 text-center">
        <h1 className="text-2xl font-bold mb-4">Not allowed</h1>
        <p className="text-muted-foreground mb-6">
          You don&apos;t have permission to access moderation tools.
        </p>
        <Button variant="secondary" onClick={() => router.push("/explore")}>
          Back to Explore
        </Button>
      </div>
    );
  }

  if (!me || state === "idle") {
    return (
      <div className="h-[calc(100vh-5rem)] w-full grid place-items-center">
        <Spinner className="size-18" />
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="container mx-auto px-4 py-8 text-center">
        <h2 className="text-2xl mb-4">Error</h2>
        <p className="text-muted-foreground">{error || "Failed to load videos"}</p>
      </div>
    );
  }

  const isFiltered =
    filters.search !== DEFAULT_FILTERS.search ||
    filters.moderationStatus !== DEFAULT_FILTERS.moderationStatus ||
    filters.processingStatus !== DEFAULT_FILTERS.processingStatus ||
    filters.sort !== DEFAULT_FILTERS.sort;

  return (
    <div className="w-full">
      <div className="container mx-auto p-4">
        <form onSubmit={handleSearchSubmit} className="border-b border-border pb-4 mb-6">
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-40">
              <label className="text-xs text-muted-foreground mb-1 block">Search title</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder="Search..."
                  value={pendingSearch}
                  onChange={(e) => setPendingSearch(e.target.value)}
                  className="h-9 text-sm w-full pl-9"
                />
              </div>
            </div>

            <div className="flex-1 min-w-32">
              <label className="text-xs text-muted-foreground mb-1 block">Moderation</label>
              <Select
                value={filters.moderationStatus || "_all"}
                onValueChange={(value) =>
                  setFilter("moderationStatus", isModerationStatus(value) ? value : "")
                }
              >
                <SelectTrigger className="h-9 text-sm w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">All</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex-1 min-w-32">
              <label className="text-xs text-muted-foreground mb-1 block">Processing</label>
              <Select
                value={filters.processingStatus || "_all"}
                onValueChange={(value) =>
                  setFilter("processingStatus", isProcessingStatus(value) ? value : "")
                }
              >
                <SelectTrigger className="h-9 text-sm w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">All</SelectItem>
                  <SelectItem value="uploading">Uploading</SelectItem>
                  <SelectItem value="processing">Processing</SelectItem>
                  <SelectItem value="ready">Ready</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex-1 min-w-32">
              <label className="text-xs text-muted-foreground mb-1 block">Sort</label>
              <Select
                value={filters.sort}
                onValueChange={(value) =>
                  setFilter("sort", value === "oldest" ? "oldest" : "newest")
                }
              >
                <SelectTrigger className="h-9 text-sm w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest first</SelectItem>
                  <SelectItem value="oldest">Oldest first</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end gap-1">
              <Button type="submit" size="sm" className="h-9 px-4 text-sm">
                Search
              </Button>
              {(pendingSearch || filters.search) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleClearSearch}
                  className="h-9 w-9 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="size-4" />
                </Button>
              )}
              {isFiltered && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleResetFilters}
                  className="h-9 text-xs text-muted-foreground hover:text-foreground"
                >
                  Reset filters
                </Button>
              )}
            </div>
          </div>
        </form>

        {state === "loading" ? (
          <div className="h-64 grid place-items-center">
            <Spinner className="size-14" />
          </div>
        ) : videos.length === 0 ? (
          <p className="text-muted-foreground text-sm text-center py-16">No videos found.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {videos.map((v) => (
              <ModVideoCard
                key={v.id}
                video={v}
                user={v.user}
                onDelete={() => setVideoToDelete(v)}
                onModerate={handleModerateVideo}
                isModerating={moderatingIds.has(v.id)}
              />
            ))}
          </div>
        )}
      </div>

      {nextCursor && state === "ready" ? (
        <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? "Loading..." : "Load more videos"}
        </Button>
      ) : null}

      <AlertDialog
        open={Boolean(videoToDelete)}
        onOpenChange={(open) => !open && setVideoToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Schedule video deletion?</AlertDialogTitle>
            <AlertDialogDescription>
              {videoToDelete
                ? `Are you sure you want to schedule "${
                    videoToDelete.title || "this video"
                  }" for deletion? It will be removed from discovery immediately and permanently deleted after 7 days.`
                : undefined}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={handleCancelDelete}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleConfirmDelete}>
              Schedule deletion
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
