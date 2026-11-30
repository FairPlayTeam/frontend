import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import ChannelPageClient from "./channel-page-client";
import { getUserServer, getUserVideosServer } from "@/lib/users";
import { getServerSessionToken } from "@/lib/auth/server-session";
import {
  DEFAULT_OG_IMAGE,
  DEFAULT_OPEN_GRAPH_IMAGE,
  SITE_NAME,
  TWITTER_HANDLE,
  getAbsoluteUrl,
} from "@/lib/seo";

const PAGE_SIZE = 10;
type Params = { username: string };

const fetchChannelData = cache(async (username: string) => {
  const sessionToken = await getServerSessionToken();
  const headers = sessionToken ? { Authorization: `Bearer ${sessionToken}` } : undefined;
  const [profileResult, videoResult] = await Promise.allSettled([
    getUserServer(username, { headers, cache: "no-store" }),
    getUserVideosServer(username, 1, PAGE_SIZE, { next: { revalidate: 60 } }),
  ]);

  if (profileResult.status === "rejected") throw profileResult.reason;
  const userResult = profileResult.value;
  const videosResult =
    videoResult.status === "fulfilled" ? videoResult.value : { data: null, status: 503 };

  if (userResult.status === 404) {
    return { user: null, videos: [] };
  }

  if (!userResult.data) {
    throw new Error("Failed to fetch channel details");
  }

  return {
    user: {
      ...userResult.data,
      videoCount: videosResult.data?.pagination?.totalItems ?? null,
    },
    videos: videosResult.data?.videos ?? [],
    totalPages: videosResult.data?.pagination?.totalPages,
    nextCursor: videosResult.data?.pagination?.nextCursor as
      { createdAt: string; publicId: string } | null | undefined,
  };
});

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { username } = await params;

  const { user } = await fetchChannelData(username);

  if (!user) {
    return {
      title: "Channel not found",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const displayName = user.displayName || user.username;
  const description = user.bio?.trim() || `Watch videos from ${displayName} on FairPlay.`;
  const canonical = `/channel/${encodeURIComponent(user.username)}`;
  const imageUrl = getAbsoluteUrl(user.bannerUrl || user.avatarUrl || null);
  const openGraphImages = imageUrl ? [{ url: imageUrl }] : [DEFAULT_OPEN_GRAPH_IMAGE];
  const twitterImages = imageUrl ? [imageUrl] : [DEFAULT_OG_IMAGE];

  return {
    title: displayName,
    description,
    alternates: {
      canonical,
    },
    openGraph: {
      title: displayName,
      description,
      url: canonical,
      type: "website",
      siteName: SITE_NAME,
      images: openGraphImages,
    },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title: displayName,
      description,
      images: twitterImages,
      site: TWITTER_HANDLE,
      creator: TWITTER_HANDLE,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function ChannelPage({ params }: { params: Promise<Params> }) {
  const { username } = await params;

  const data = await fetchChannelData(username);
  if (!data.user) {
    notFound();
  }

  return (
    <ChannelPageClient
      username={username}
      initialUser={data.user}
      initialVideos={data.videos}
      initialTotalPages={data.totalPages}
      initialNextCursor={data.nextCursor}
    />
  );
}
