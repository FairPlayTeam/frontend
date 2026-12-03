"use client";

import { useEffect, useRef, useState, useCallback, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import { toast } from "sonner";
import { AuthUnavailableNotice } from "@/components/app/auth/auth-unavailable-notice";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  getModeratorVideoPage,
  matchesModerationFilter,
  MODERATION_REASON_MAX_LENGTH,
  moderationReasonSchema,
  requestModerationDeletion,
  type ModVideoItem,
  updateModeration,
} from "@/lib/moderation";
import { getApiErrorMessage } from "@/lib/api-error";
import { buildServiceUnavailableHref } from "@/lib/safe-redirect";
import { useAuth } from "@/context/auth-context";

type LoadState = "idle" | "loading" | "ready" | "error";

type ModeratorListParams = NonNullable<Parameters<typeof getModeratorVideoPage>[0]>;

type Filters = {
  search: string;
  moderationStatus: NonNullable<ModeratorListParams["moderationStatus"]>;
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
  value === "pending" ||
  value === "approved" ||
  value === "rejected" ||
  value === "scheduled_deletion";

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
  const [pendingAction, setPendingAction] = useState<{
    video: ModVideoItem;
    action: "delete" | "reject";
  } | null>(null);
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [pendingSearch, setPendingSearch] = useState("");

  const requestSeq = useRef(0);

  const openActionDialog = (video: ModVideoItem, action: "delete" | "reject") => {
    setReason("");
    setActionError(null);
    setPendingAction({ video, action });
  };

  const closeActionDialog = () => {
    if (isSubmittingAction) return;
    setPendingAction(null);
    setReason("");
    setActionError(null);
  };

  const handleConfirmAction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingAction || isSubmittingAction) return;

    const parsedReason = moderationReasonSchema.safeParse(reason);
    if (!parsedReason.success) {
      setActionError(parsedReason.error.issues[0].message);
      return;
    }

    const { video, action } = pendingAction;
    setIsSubmittingAction(true);
    setActionError(null);
    setModeratingIds((prev) => new Set(prev).add(video.id));

    try {
      if (action === "delete") {
        const response = await requestModerationDeletion(video.id, parsedReason.data);
        setVideos((prev) =>
          prev.map((item) => (item.id === video.id ? response.data.video : item)),
        );
        toast.success("Deletion scheduled. The video will be permanently deleted after 7 days.");
      } else {
        await updateModeration(video.id, { decision: "rejected", reason: parsedReason.data });
        setVideos((prev) => prev.filter((item) => item.id !== video.id));
        toast.success("Video rejected");
      }
      setPendingAction(null);
      setReason("");
    } catch (error) {
      setActionError(
        getApiErrorMessage(
          error,
          action === "delete" ? "Failed to schedule video deletion." : "Failed to reject video.",
        ),
      );
    } finally {
      setIsSubmittingAction(false);
      setModeratingIds((prev) => {
        const next = new Set(prev);
        next.delete(video.id);
        return next;
      });
    }
  };

  const handleModerateVideo = async (videoId: string, action: "approve" | "reject") => {
    if (moderatingIds.has(videoId)) return;
    if (action === "reject") {
      const video = videos.find((item) => item.id === videoId);
      if (video) openActionDialog(video, "reject");
      return;
    }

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
      await updateModeration(videoId, { decision: "approved" });
      toast.success("Video approved");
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
        const params: ModeratorListParams = {
          page: 1,
          limit: PAGE_SIZE,
          moderationStatus: filters.moderationStatus,
        };
        if (filters.search) params.search = filters.search;
        if (filters.processingStatus) params.processingStatus = filters.processingStatus;
        if (filters.sort) params.sort = filters.sort;

        const videosRes = await getModeratorVideoPage(params);
        if (requestSeq.current !== seq) return;

        setVideos(videosRes.videos);
        setNextCursor(videosRes.nextCursor);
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
      const response = await getModeratorVideoPage({
        limit: PAGE_SIZE,
        sort: filters.sort,
        search: filters.search || undefined,
        moderationStatus: filters.moderationStatus,
        processingStatus: filters.processingStatus || undefined,
        cursor: nextCursor,
      });
      if (seq !== requestSeq.current) return;
      setVideos((previous) => [
        ...previous,
        ...response.videos.filter((video) => !previous.some((item) => item.id === video.id)),
      ]);
      setNextCursor(response.nextCursor);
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

  const visibleVideos = videos.filter((video) =>
    matchesModerationFilter(video, filters.moderationStatus),
  );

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
                  <SelectItem value="scheduled_deletion">Scheduled deletion</SelectItem>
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
        ) : visibleVideos.length === 0 ? (
          <p className="text-muted-foreground text-sm text-center py-16">No videos found.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {visibleVideos.map((v) => (
              <ModVideoCard
                key={v.id}
                video={v}
                user={v.user}
                onDelete={() => openActionDialog(v, "delete")}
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
        open={Boolean(pendingAction)}
        onOpenChange={(open) => !open && closeActionDialog()}
      >
        <AlertDialogContent>
          <form
            onSubmit={handleConfirmAction}
            className="grid gap-6"
            aria-busy={isSubmittingAction}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>
                {pendingAction?.action === "delete" ? "Schedule video deletion?" : "Reject video?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {pendingAction
                  ? pendingAction.action === "delete"
                    ? `Are you sure you want to schedule "${pendingAction.video.title || "this video"}" for deletion? It will be removed from discovery immediately and permanently deleted after 7 days.`
                    : `Specify why "${pendingAction.video.title || "this video"}" should be rejected.`
                  : undefined}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="moderation-reason">Reason (required)</Label>
              <Textarea
                id="moderation-reason"
                name="reason"
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setActionError(null);
                }}
                placeholder="Explain the reason for this decision..."
                rows={4}
                maxLength={MODERATION_REASON_MAX_LENGTH}
                required
                disabled={isSubmittingAction}
                aria-describedby="moderation-reason-limit moderation-action-error"
                aria-invalid={Boolean(actionError)}
              />
              <p id="moderation-reason-limit" className="text-xs text-muted-foreground">
                {reason.length} / {MODERATION_REASON_MAX_LENGTH} characters
              </p>
              <p id="moderation-action-error" role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            </div>
            <AlertDialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeActionDialog}
                disabled={isSubmittingAction}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isSubmittingAction || !reason.trim()}
              >
                {isSubmittingAction
                  ? "Submitting..."
                  : pendingAction?.action === "delete"
                    ? "Schedule deletion"
                    : "Reject video"}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
