"use client";

import { cn } from "@/lib/utils";
import { VideoCard } from "./video-card";
import { StatusBadges } from "@/components/app/video/status-badge";
import { Trash2 } from "lucide-react";

import type { MyVideoItem } from "@/lib/users";
import type { User } from "@/lib/users";

type MyVideoCardProps = {
  video: MyVideoItem;
  user: User;
  onDelete: () => void;
};

export function MyVideoCard({ video, user, onDelete }: MyVideoCardProps) {
  const isProcessing = ["draft", "uploading", "queued", "processing"].includes(
    video.processingStatus,
  );
  const hasFailed = video.processingStatus === "failed";
  const isWatchable = video.processingStatus === "ready";

  const createdAtLabel = new Date(video.createdAt).toLocaleDateString();

  const meta =
    video.viewCount === null ? createdAtLabel : `${createdAtLabel} - ${video.viewCount} views`;

  return (
    <div className={cn("relative", !isWatchable ? "cursor-not-allowed" : "cursor-pointer")}>
      <div className={cn(isProcessing && "pointer-events-none")}>
        <VideoCard
          thumbnailUrl={video.thumbnailUrl}
          title={video.title}
          displayName={user.displayName || user.username}
          meta={meta}
          variant="grid"
          href={isWatchable ? `/video/${video.id}` : ""}
          overlayTopLeft={
            <StatusBadges
              visibility={video.visibility}
              moderationStatus={video.moderationStatus}
              processingStatus={video.processingStatus}
              deletionRequestedAt={video.deletionRequestedAt}
            />
          }
          overlayTopRight={
            !isProcessing && (
              <button
                type="button"
                className="cursor-pointer p-2 bg-background/80 hover:bg-red-600 text-foreground rounded-full shadow"
                aria-label="Delete video"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onDelete();
                }}
              >
                <Trash2 className="size-4" />
              </button>
            )
          }
          overlayCenter={
            (isProcessing || hasFailed) && (
              <div className="absolute inset-0 flex items-center justify-center rounded-xl backdrop-blur-[2px]">
                <span className="text-base font-semibold text-white">
                  {hasFailed ? "Processing failed" : "Processing..."}
                </span>
              </div>
            )
          }
        />
      </div>
    </div>
  );
}
