"use client";

import { startTransition, useEffect, useState, useCallback, useRef } from "react";
import Modal from "@/components/ui/modal";
import { Spinner } from "@/components/ui/spinner";
import UserAvatar from "./user-avatar";
import Link from "next/link";
import { getMyFollowing, type BaseUser } from "@/lib/users";
import useInfiniteScroll from "@/hooks/use-infinite-scroll";
import { useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";

interface UserListModalProps {
  isOpen: boolean;
  onClose: () => void;
  username: string;
  type: "followers" | "following";
}

const PAGE_SIZE = 20;

function mergeUniqueUsers(prev: BaseUser[], next: BaseUser[]) {
  if (next.length === 0) return prev;
  const seen = new Set(prev.map((item) => item.id || item.username));
  const merged = [...prev];

  for (const item of next) {
    const key = item.id || item.username;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }

  return merged;
}

export default function UserListModal({ isOpen, onClose, username, type }: UserListModalProps) {
  const [users, setUsers] = useState<BaseUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const { user: me } = useAuth();
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const requestSeq = useRef(0);

  const fetchUsers = useCallback(
    async (cursor: string | null, isInitial = false) => {
      if (!username || me?.username !== username || type !== "following") return;

      const seq = ++requestSeq.current;
      setLoading(true);
      setError(null);

      try {
        const res = await getMyFollowing(PAGE_SIZE, cursor);
        if (requestSeq.current !== seq) return;
        const newUsers = res.data.following;
        setUsers((prev) => (isInitial ? newUsers : mergeUniqueUsers(prev, newUsers)));
        setNextCursor(res.data.nextCursor);
        setHasMore(Boolean(res.data.nextCursor));
      } catch {
        if (requestSeq.current !== seq) return;
        setError("Failed to load users.");
      } finally {
        if (requestSeq.current !== seq) return;
        setLoading(false);
      }
    },
    [username, type, me?.username],
  );

  useEffect(() => {
    if (!isOpen) {
      requestSeq.current += 1;
      return;
    }

    startTransition(() => {
      setUsers([]);
      setNextCursor(null);
      setHasMore(true);
      void fetchUsers(null, true);
    });
  }, [isOpen, fetchUsers]);

  const loadMore = useCallback(() => {
    if (!isOpen || loading || !hasMore) return;
    fetchUsers(nextCursor);
  }, [isOpen, loading, hasMore, nextCursor, fetchUsers]);

  const sentinelRef = useInfiniteScroll({
    hasMore,
    isLoading: loading,
    onLoadMore: loadMore,
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={type === "followers" ? "Followers" : "Following"}
      showCloseButton
      className="max-w-md"
    >
      <div className="flex flex-col gap-2 min-h-[300px]">
        {users.length === 0 && !loading && !error && (
          <div className="flex-1 flex flex-col items-center justify-center py-10 text-muted-foreground italic">
            No {type} yet.
          </div>
        )}

        <ul className="flex flex-col" role="list">
          {users.map((u) => (
            <UserItem key={u.id} user={u} onClose={onClose} />
          ))}
        </ul>

        {loading && (
          <div className="py-4 flex justify-center">
            <Spinner className="size-10" />
          </div>
        )}

        {error && <div className="py-4 text-center text-sm text-destructive">{error}</div>}

        <div ref={sentinelRef} className="h-4" />
      </div>
    </Modal>
  );
}

function UserItem({ user, onClose }: { user: BaseUser; onClose: () => void }) {
  return (
    <li>
      <Link
        href={`/channel/${user.username}`}
        onClick={onClose}
        className={cn(
          "flex items-center gap-3 p-3 rounded-xl transition-colors",
          "hover:bg-secondary group",
        )}
      >
        <UserAvatar
          user={user}
          size="lg"
          className="ring-2 ring-transparent group-hover:ring-accent/20 transition-all"
        />
        <div className="flex flex-col min-w-0">
          <span className="font-semibold text-foreground truncate">
            {user.displayName || user.username}
          </span>
          <span className="text-xs text-muted-foreground truncate">@{user.username}</span>
        </div>
      </Link>
    </li>
  );
}
