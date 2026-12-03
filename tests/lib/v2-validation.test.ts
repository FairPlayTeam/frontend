import assert from "node:assert/strict";
import test from "node:test";
import { loginFormSchema, registerFormSchema, resetPasswordFormSchema } from "../../lib/auth/forms";
import { passwordInputSchema } from "../../lib/auth/password";
import { uploadSchema } from "../../app/upload/upload-schema";
import { toPublicMediaUrl } from "../../lib/api-path";
import { isSameOriginRequest } from "../../lib/auth/request-origin";
import { commentContentSchema } from "../../lib/comment-schema";

test("comment validation rejects invisible and NUL content but accepts literal deleted text", () => {
  for (const content of ["\u0000hello", "\u200b\u2060\u0001", " ", "a".repeat(801)]) {
    assert.equal(commentContentSchema.safeParse(content).success, false);
  }
  assert.equal(commentContentSchema.parse(" [deleted] "), "[deleted]");
  assert.equal(commentContentSchema.safeParse("a".repeat(800)).success, true);
});

test("all password inputs follow the v2 UTF-8 byte and NUL policy without normalization", () => {
  const validate = [
    (password: string) => loginFormSchema.safeParse({ identifier: "alice", password }).success,
    (password: string) =>
      registerFormSchema.safeParse({
        email: "alice@example.test",
        username: "alice",
        password,
        confirmPassword: password,
      }).success,
    (password: string) =>
      resetPasswordFormSchema.safeParse({
        email: "alice@example.test",
        code: "123456",
        password,
        confirmPassword: password,
      }).success,
    (password: string) => passwordInputSchema.safeParse(password).success,
  ];
  const password = "Aa1!" + "é".repeat(34);
  assert.equal(Buffer.byteLength(password, "utf8"), 72);
  for (const check of validate) {
    assert.equal(check(password), true);
    assert.equal(check(password + "a"), false);
    assert.equal(check("Aa1!\0valid"), false);
    assert.equal(check("Aa1!" + "😀".repeat(18)), false);
  }
  assert.equal(
    loginFormSchema.parse({ identifier: "ALICE", password: " Aa1!e\u0301 " }).password,
    " Aa1!e\u0301 ",
  );
  assert.equal(
    registerFormSchema.safeParse({
      email: "a@example.test",
      username: "invalid-name",
      password,
      confirmPassword: password,
    }).success,
    false,
  );
});

test("video metadata accepts the v2 limits and tag semantics", () => {
  assert.equal(
    uploadSchema.safeParse({
      title: "a".repeat(120),
      description: "a".repeat(5000),
      tags: "a tag,another tag",
    }).success,
    true,
  );
  assert.equal(uploadSchema.safeParse({ title: "a".repeat(121) }).success, false);
  assert.equal(uploadSchema.safeParse({ title: "a", tags: "a".repeat(41) }).success, false);
  assert.equal(
    uploadSchema.safeParse({
      title: "a",
      tags: Array.from({ length: 21 }, (_, index) => `tag${index}`).join(","),
    }).success,
    false,
  );
});

test("configured public origin supports a reverse proxy and rejects foreign origins", () => {
  const previousOrigin = process.env.APP_ORIGIN;
  const request = (origin: string, extraHeaders: Record<string, string> = {}) =>
    new Request("http://localhost:3000/api/auth/login", {
      headers: { Origin: origin, ...extraHeaders },
    });
  try {
    process.env.APP_ORIGIN = "https://fairplayvideo.org";
    assert.equal(isSameOriginRequest(request("https://fairplayvideo.org")), true);
    for (const origin of [
      "https://other.test",
      "http://fairplayvideo.org",
      "https://fairplayvideo.org:444",
      "https://fairplayvideo.org.other.test",
      "http://localhost:3000",
      "null",
    ]) {
      assert.equal(isSameOriginRequest(request(origin)), false, origin);
    }
    assert.equal(
      isSameOriginRequest(
        request("https://other.test", {
          "X-Forwarded-Host": "other.test",
          "X-Forwarded-Proto": "https",
        }),
      ),
      false,
    );
    process.env.APP_ORIGIN = "invalid";
    assert.equal(isSameOriginRequest(request("https://fairplayvideo.org")), false);

    delete process.env.APP_ORIGIN;
    assert.equal(isSameOriginRequest(request("http://localhost:3000")), true);
    assert.equal(isSameOriginRequest(request("https://other.test")), false);
    assert.equal(isSameOriginRequest(new Request("http://localhost:3000/api/auth/login")), true);
  } finally {
    if (previousOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = previousOrigin;
  }
});

test("optional media fails independently and cookie-backed writes require the same origin", () => {
  process.env.NEXT_PUBLIC_API_BASE_URL = "http://localhost:3000";
  assert.equal(
    toPublicMediaUrl("/videos/AbCdEf123_/thumbnail"),
    "http://localhost:3000/videos/AbCdEf123_/thumbnail",
  );
  assert.equal(toPublicMediaUrl("http://["), null);
  assert.equal(
    isSameOriginRequest(
      new Request("http://localhost:3001/api/proxy/videos", {
        headers: { Origin: "http://localhost:3001" },
      }),
    ),
    true,
  );
  assert.equal(
    isSameOriginRequest(
      new Request("http://localhost:3001/api/proxy/videos", {
        headers: { Origin: "https://other.test" },
      }),
    ),
    false,
  );
});
