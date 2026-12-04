import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { AxiosError } from "axios";
import { getApiErrorMessage } from "../../lib/api-error";

process.env.NEXT_PUBLIC_API_BASE_URL = "http://localhost:3000";
const modules = Promise.all([
  import("../../lib/api"),
  import("../../lib/users"),
  import("../../lib/video"),
  import("../../lib/comments"),
  import("../../lib/auth/api"),
  import("../../lib/moderation"),
]);
const originalXhr = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
afterEach(() => {
  if (originalXhr) Object.defineProperty(globalThis, "XMLHttpRequest", originalXhr);
  else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
});
const publicId = "AbCdEf123_";
const sessionId = "0d4e55cb-c278-4d74-a192-bf7c10888c7a";
const wireUser = {
  email: "alice@example.test",
  username: "alice",
  displayName: null,
  bio: null,
  role: "user",
  avatarUrl: "/profiles/alice/avatar",
  bannerUrl: null,
};
const profile = {
  username: "alice",
  displayName: null,
  avatarUrl: null,
  bannerUrl: null,
  bio: null,
  createdAt: "2026-10-22T00:00:00.000Z",
  followerCount: 2,
  followingCount: 1,
  isFollowing: false,
};

test("manual current-user mapping works without UUID and tolerates profile outage", async () => {
  const [{ api }, , , , auth] = await modules;
  api.defaults.adapter = async (config) => {
    if (config.url !== "/auth/me") throw new Error("Optional profile is unavailable");
    return {
      data: {
        user: wireUser,
        session: { id: "public_session", expiresAt: "2099-01-01T00:00:00.000Z" },
      },
      status: 200,
      statusText: "OK",
      headers: {},
      config,
    };
  };
  const response = await auth.getCurrentUser();
  assert.equal(response.data.id, "alice");
  assert.equal(response.data.avatarUrl, "http://localhost:3000/profiles/alice/avatar");
  assert.equal(response.data.createdAt, undefined);
});

test("account export uses the BFF, preserves the password verbatim and returns the original file", async () => {
  const [{ api }, users] = await modules;
  const password = " Aa1!e\u0301 ";
  const content = '{"user":{"username":"alice"},"comments":[{"content":"Caf\u00e9"}]}';
  const file = new Blob([content], { type: "application/json" });
  api.defaults.adapter = async (config) => {
    assert.equal(config.method, "post");
    assert.equal(config.baseURL, "/api/proxy");
    assert.equal(config.url, "/auth/me/export");
    assert.equal(config.withCredentials, true);
    assert.equal(config.responseType, "blob");
    assert.deepEqual(JSON.parse(config.data), { currentPassword: password });
    return { data: file, status: 200, statusText: "OK", headers: {}, config };
  };

  const response = await users.exportUserData(password);
  assert.equal(response.data, file);
  assert.equal(await response.data.text(), content);
});

test("account export exposes backend errors received as blobs and rejects invalid passwords locally", async () => {
  const [{ api }, users] = await modules;
  let requests = 0;
  api.defaults.adapter = async (config) => {
    requests += 1;
    throw new AxiosError("Request failed with status code 401", "ERR_BAD_REQUEST", config, null, {
      data: new Blob([JSON.stringify({ error: "Current password is incorrect" })], {
        type: "application/json",
      }),
      status: 401,
      statusText: "Unauthorized",
      headers: {},
      config,
    });
  };

  for (const password of ["", "a".repeat(73), "Aa1!\u0000password"]) {
    await assert.rejects(users.exportUserData(password));
  }
  assert.equal(requests, 0);
  await assert.rejects(users.exportUserData("WrongPassword1!"), (error) => {
    assert.equal(getApiErrorMessage(error), "Current password is incorrect");
    return true;
  });
  assert.equal(requests, 1);
});

test("manual pagination uses public owner ids and passes opaque following cursors verbatim", async () => {
  const [{ api }, users, , , , moderation] = await modules;
  const urls: string[] = [];
  api.defaults.adapter = async (config) => {
    urls.push(config.url ?? "");
    const data = config.url?.startsWith("/profiles/me/following")
      ? {
          profiles: [
            { username: "bob", displayName: null, avatarUrl: null, followedAt: profile.createdAt },
          ],
          total: 1,
          nextCursor: null,
        }
      : { videos: [], total: 0, nextCursor: null };
    return { data, status: 200, statusText: "OK", headers: {}, config };
  };
  await users.getMyVideos(2, 10, { createdAt: profile.createdAt, publicId });
  const following = await users.getMyFollowing(10, "opaque_cursor+/=");
  await moderation.listModeratorVideos({
    limit: 10,
    cursor: { createdAt: profile.createdAt, id: sessionId },
  });
  assert.match(urls[0], /cursorPublicId=AbCdEf123_/);
  assert.doesNotMatch(urls[0], /cursorId=/);
  assert.equal(new URL(urls[1], "http://test").searchParams.get("cursor"), "opaque_cursor+/=");
  assert.equal(following.data.following[0].id, "bob");
  assert.equal(new URL(urls[2], "http://test").searchParams.get("cursorId"), sessionId);
});

function moderatorVideo(id: string, scheduled: boolean, status = "pending") {
  return {
    id,
    publicId,
    ownerId: "owner",
    username: "alice",
    title: id,
    thumbnailPath: null,
    processingStatus: "ready",
    moderationStatus: status,
    visibility: "public",
    deletionRequestedAt: scheduled ? profile.createdAt : null,
    deletionReason: scheduled ? "Policy violation" : null,
    deletionOrigin: scheduled ? "moderator" : null,
    createdAt: profile.createdAt,
  };
}

test("default moderation skips scheduled-only pages and preserves the continuation cursor", async () => {
  const [{ api }, , , , , moderation] = await modules;
  const queries: URLSearchParams[] = [];
  const firstCursor = { createdAt: profile.createdAt, id: "scheduled-first" };
  const secondCursor = { createdAt: profile.createdAt, id: "scheduled-second" };
  api.defaults.adapter = async (config) => {
    const query = new URL(config.url!, "http://test").searchParams;
    queries.push(query);
    const cursor = query.get("cursorId");
    const data = !cursor
      ? { videos: [moderatorVideo(firstCursor.id, true)], nextCursor: firstCursor }
      : cursor === firstCursor.id
        ? {
            videos: [moderatorVideo("pending-first", false), moderatorVideo(secondCursor.id, true)],
            nextCursor: secondCursor,
          }
        : { videos: [moderatorVideo("pending-second", false)], nextCursor: null };
    return { data: { ...data, total: 4 }, status: 200, statusText: "OK", headers: {}, config };
  };

  const firstPage = await moderation.getModeratorVideoPage({ limit: 2, search: "policy" });
  assert.deepEqual(
    firstPage.videos.map((video) => video.id),
    ["pending-first"],
  );
  assert.deepEqual(firstPage.nextCursor, secondCursor);
  const nextPage = await moderation.getModeratorVideoPage({
    limit: 2,
    search: "policy",
    cursor: firstPage.nextCursor,
  });
  assert.deepEqual(
    nextPage.videos.map((video) => video.id),
    ["pending-second"],
  );
  assert.equal(nextPage.nextCursor, null);
  assert.deepEqual(
    queries.map((query) => query.get("cursorId")),
    [null, firstCursor.id, secondCursor.id],
  );
  for (const query of queries) {
    assert.equal(query.get("moderationStatus"), "pending");
    assert.equal(query.get("search"), "policy");
    assert.equal(query.get("limit"), "2");
  }
  assert.equal(
    moderation.matchesModerationFilter(
      { ...firstPage.videos[0], deletionRequestedAt: profile.createdAt },
      "pending",
    ),
    false,
  );
});

test("scheduled deletion spans moderation statuses while All includes active and scheduled videos", async () => {
  const [{ api }, , , , , moderation] = await modules;
  api.defaults.adapter = async (config) => {
    const query = new URL(config.url!, "http://test").searchParams;
    assert.equal(query.has("moderationStatus"), false);
    return {
      data: {
        videos: [moderatorVideo("pending", false), moderatorVideo("scheduled", true, "approved")],
        total: 2,
        nextCursor: null,
      },
      status: 200,
      statusText: "OK",
      headers: {},
      config,
    };
  };

  const scheduled = await moderation.getModeratorVideoPage({
    moderationStatus: "scheduled_deletion",
  });
  assert.deepEqual(
    scheduled.videos.map((video) => video.id),
    ["scheduled"],
  );
  const all = await moderation.getModeratorVideoPage({ moderationStatus: "" });
  assert.deepEqual(
    all.videos.map((video) => video.id),
    ["pending", "scheduled"],
  );
});

test("moderation sends the moderator's reason for rejection and deletion, but not approval", async () => {
  const [{ api }, , , , , moderation] = await modules;
  const requests: Array<{ url: string | undefined; body: unknown }> = [];
  const reason = "Copyright violation.\nThe creator does not own this footage.";
  api.defaults.adapter = async (config) => {
    requests.push({ url: config.url, body: JSON.parse(config.data) });
    return {
      data: {
        video: {
          id: sessionId,
          publicId,
          title: "Video",
          ownerId: "owner",
          username: "alice",
          thumbnailPath: null,
          processingStatus: "ready",
          moderationStatus: "rejected",
          visibility: "public",
          deletionRequestedAt: profile.createdAt,
          deletionReason: reason,
          deletionOrigin: "moderator",
          createdAt: profile.createdAt,
        },
      },
      status: 200,
      statusText: "OK",
      headers: {},
      config,
    };
  };

  await moderation.updateModeration(sessionId, { decision: "rejected", reason: `  ${reason}  ` });
  const deletion = await moderation.requestModerationDeletion(sessionId, `  ${reason}  `);
  await moderation.updateModeration(sessionId, { decision: "approved" });

  assert.deepEqual(requests, [
    {
      url: `/moderation/videos/${sessionId}/moderation`,
      body: { decision: "rejected", reason },
    },
    { url: `/moderation/videos/${sessionId}/deletion`, body: { reason } },
    { url: `/moderation/videos/${sessionId}/moderation`, body: { decision: "approved" } },
  ]);
  assert.equal(deletion.data.video.deletionReason, reason);
});

test("invalid moderation reasons never submit a rejection or deletion request", async () => {
  const [{ api }, , , , , moderation] = await modules;
  let requests = 0;
  api.defaults.adapter = async () => {
    requests += 1;
    throw new Error("An invalid reason must not reach the backend");
  };

  for (const reason of ["", " \n\t ", "a".repeat(1001), "reason\u0000"]) {
    await assert.rejects(moderation.updateModeration(sessionId, { decision: "rejected", reason }));
    await assert.rejects(moderation.requestModerationDeletion(sessionId, reason));
  }
  assert.equal(requests, 0);
  assert.equal(moderation.moderationReasonSchema.safeParse("a".repeat(1000)).success, true);
});

test("literal [deleted] text remains distinct from the backend's deleted-root state", async () => {
  const [{ api }, , , comments] = await modules;
  api.defaults.adapter = async (config) => ({
    data: {
      comments: [
        {
          id: "c_" + "a".repeat(32),
          content: "[deleted]",
          isDeleted: false,
          createdAt: profile.createdAt,
          rootCommentId: null,
          likeCount: 1,
          viewerHasLiked: true,
          replyCount: 0,
          author: { username: "alice", displayName: null, avatarUrl: null },
        },
      ],
      total: 1,
      nextCursor: null,
    },
    status: 200,
    statusText: "OK",
    headers: {},
    config,
  });
  const response = await comments.getVideoComments(publicId);
  assert.equal(response.data.comments[0].isDeleted, false);
  assert.equal(response.data.comments[0].user.id, "alice");
  assert.equal(response.data.comments[0].likedByMe, true);
});

type UploadRequest = { url: string; data: unknown };
function uploadAdapter(requests: UploadRequest[]): import("axios").AxiosAdapter {
  return async (config) => {
    const url = config.url ?? "";
    const body = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
    requests.push({ url, data: body });
    assert.doesNotMatch(url, /undefined/);
    let data: unknown;
    if (url === "/videos") {
      assert.deepEqual(body, {
        title: "Video",
        description: null,
        tags: ["test"],
        license: "cc0",
        allowComments: true,
      });
      data = { video: { publicId, title: "Video", thumbnailPath: null } };
    } else {
      assert.ok(url.startsWith(`/videos/${publicId}/upload/multipart/`));
      if (url.endsWith("/parts/sign"))
        data = {
          uploadSessionId: sessionId,
          expiresAt: "2099-01-01T00:00:00.000Z",
          parts: body.partNumbers.map((partNumber: number) => ({
            partNumber,
            url: `https://storage.test/part-${partNumber}`,
          })),
        };
      else
        data = {
          uploadSession: {
            id: sessionId,
            publicId,
            expiresAt: "2099-01-01T00:00:00.000Z",
            partSizeBytes: 4,
            status: url.endsWith("/complete") ? "completed" : "initiated",
          },
        };
    }
    return { data, status: 200, statusText: "OK", headers: {}, config };
  };
}

class TestXHR {
  static sent: TestXHR[] = [];
  static holdAt = 0;
  status = 200;
  timeout = 0;
  withCredentials = true;
  url = "";
  body: Blob | null = null;
  onload: (() => void) | null = null;
  onabort: (() => void) | null = null;
  upload: { onprogress?: (event: { loaded: number }) => void } = {};
  open(method: string, url: string) {
    assert.equal(method, "PUT");
    this.url = url;
  }
  getResponseHeader(name: string) {
    return name === "ETag" ? '"etag-part"' : null;
  }
  abort() {
    this.onabort?.();
  }
  send(body: Blob) {
    this.body = body;
    TestXHR.sent.push(this);
    assert.equal(this.withCredentials, false);
    if (TestXHR.sent.length !== TestXHR.holdAt) queueMicrotask(() => this.onload?.());
  }
}

test("manual upload uses the public id from an id-free response and exact v2 bodies", async () => {
  const [{ api }] = await modules;
  const { uploadVideo } = await import("../../app/upload/upload-api");
  const requests: Array<{ url: string; data: unknown }> = [];
  TestXHR.sent = [];
  Object.defineProperty(globalThis, "XMLHttpRequest", { value: TestXHR, configurable: true });
  api.defaults.adapter = uploadAdapter(requests);
  const result = await uploadVideo({
    file: new File([new Uint8Array(10)], "video.mp4", { type: "video/mp4" }),
    values: { title: " Video ", tags: "test", license: "cc0", allowComments: true },
  });
  assert.equal(result.id, publicId);
  assert.deepEqual(
    TestXHR.sent.map((request) => request.body?.size),
    [4, 4, 2],
  );
  assert.ok(
    requests.some(
      (request) =>
        request.url.endsWith("/parts/sign") &&
        JSON.stringify(request.data) === '{"partNumbers":[2]}',
    ),
  );
  assert.deepEqual(requests.at(-1)?.data, {
    parts: [1, 2, 3].map((partNumber) => ({ partNumber, etag: '"etag-part"' })),
  });
});

test("upload observes completed parts during a slow PUT and stops observing after completion", async (context) => {
  const [{ api }] = await modules;
  const { uploadVideo } = await import("../../app/upload/upload-api");
  const requests: UploadRequest[] = [];
  api.defaults.adapter = uploadAdapter(requests);
  TestXHR.sent = [];
  TestXHR.holdAt = 2;
  Object.defineProperty(globalThis, "XMLHttpRequest", { value: TestXHR, configurable: true });
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const uploading = uploadVideo({
    file: new File([new Uint8Array(10)], "video.mp4"),
    values: { title: " Video ", tags: "test", license: "cc0", allowComments: true },
  });
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(TestXHR.sent.length, 2);
    const before = requests.length;
    context.mock.timers.tick(5_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(requests.length, before + 1);
    assert.deepEqual(requests.at(-1)?.data, { partNumbers: [1] });
  } finally {
    TestXHR.sent[1]?.onload?.();
    await uploading;
    TestXHR.holdAt = 0;
  }
  const count = requests.length;
  context.mock.timers.tick(10_000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(requests.length, count);
});

test("ambiguous completion is never reported as success or automatically aborted", async () => {
  const [{ api }] = await modules;
  const { uploadVideo } = await import("../../app/upload/upload-api");
  const requests: UploadRequest[] = [];
  const adapter = uploadAdapter(requests);
  api.defaults.adapter = async (config) => {
    const response = await adapter(config);
    if (config.url?.endsWith("/complete"))
      response.data = { uploadSession: { status: "completing" } };
    return response;
  };
  TestXHR.sent = [];
  TestXHR.holdAt = 0;
  Object.defineProperty(globalThis, "XMLHttpRequest", { value: TestXHR, configurable: true });
  await assert.rejects(
    uploadVideo({
      file: new File([new Uint8Array(10)], "video.mp4"),
      values: { title: "Video", tags: "test", license: "cc0", allowComments: true },
    }),
    /did not confirm/,
  );
  assert.equal(
    requests.some((request) => request.url.endsWith("/abort")),
    false,
  );
});
