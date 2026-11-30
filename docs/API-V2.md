# Manual API v2 integration

This frontend keeps its existing Axios modules and presentation models. There is
no generated SDK. The backend route schemas and serialized responses are the wire
contract; a presentation model's `id` can intentionally be a public video id or a
username. It is not an internal UUID.

| Authority / untrusted input     | Transformations                              | Enforcement point                                           | Plausible failure                                                                  | Observable evidence                                                                   |
| ------------------------------- | -------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| POST /videos public DTO         | Creation -> multipart URL -> completion      | upload-api.ts uses publicId only                            | Missing internal id, stale signature, unfinished completion                        | Actual manual client accepts an id-free DTO and completes a real Garage upload        |
| Server upload expiry            | Signing -> completed-part observation        | Short signing batches and cooldown retries during transfer  | Slow PUT, suppressed observation, abort                                            | Real signed PUT plus a slow-transfer timer regression checked by removing observation |
| Auth/current-user DTO           | Wire user -> UI identity -> SSR/client state | Shared explicit mapping, optional public-profile enrichment | Missing UUID/stats, avatar/profile outage                                          | Actual id-free auth response works; enrichment failure does not invalidate login      |
| Public/staff pagination         | Cursor -> query string -> appended results   | Each domain uses the endpoint's real cursor                 | Repeated first page, decomposed opaque cursor                                      | Request assertions and multi-page reads against PostgreSQL                            |
| Password and metadata input     | JS strings -> UTF-8 and JSON                 | Existing form schemas and request bodies                    | NUL, invisible comments, multibyte 73 bytes, unknown fields                        | Boundary rejection and exact serialized request assertions                            |
| Media and engagement DTOs       | Opaque URL/ref -> playback/comments          | Existing adapters and player                                | Deleted root mistaken for literal text, stale replies, media proxied without Range | HTTP HLS and comment/reference checks; deleted-state model is explicit                |
| Backend authorization/lifecycle | UI controls -> authenticated requests        | Session, owner and staff helpers                            | Unsupported follower list route, self-action compared using absent UUID            | Only existing v2 routes are called; backend remains authoritative                     |

Existing styles are preserved. When v2 has no public endpoint for another user's
following/follower identities, counters remain visible without issuing legacy
requests. `GET /profiles/me/following` is the authenticated list that exists.

The backend continues to enforce stream selection, rotation/display matrices,
SAR/DAR, decoded dimensions, duration/time bases, variable FPS, protocol/demuxer
restrictions, decoder limits, artifact size and scratch storage. This client does
not claim to validate or change that media model.

## Wire contract and presentation

- Video routes use `publicId`; UI model `id` aliases that public value. Account
  identity in public UI uses `username`. Staff modules alone use staff-authorized
  internal identifiers for moderation and administration.
- Owner/public video cursors use `cursorCreatedAt` + `cursorPublicId`. Comment,
  session, and staff cursors keep their domain-specific public or staff ids.
  Following uses the opaque `cursor` verbatim. Page numbers are UI labels.
- Session keys stay in the HttpOnly cookie. Browser login/verification receives
  `{ success: true }`; the generic proxy cannot issue raw sessions.
- Current-user and public-profile data are distinct DTOs. Missing optional profile
  data/media does not invalidate the authenticated identity. Unknown owner view
  counts are omitted rather than fabricated.
- Passwords are verbatim, at most 72 UTF-8 bytes and NUL-free. Metadata limits are
  title 120 characters, description 5000, 20 tags of 40 characters. Comments are
  at most 800 characters and must contain visible, NUL-free text.
- Local file limits match the default backend configuration: video 3 GiB;
  avatar, banner and thumbnail 3 MiB each. Server configuration and validation
  remain authoritative if an operator changes these limits.

## Verification on 2026-10-22

The full frontend checks are `npm run test`, `npm run typecheck`, `npm run lint`
and `npm run build`. Regression checks include deliberately substituting a
missing video id and removing slow-upload observation; the tests fail for both
mutations, after which the original implementation is restored.

A separate smoke run used the compiled **manual frontend functions**, the Next.js
production BFF, the local v2 backend, PostgreSQL, Garage and FFmpeg. A transport
shim performed real signed HTTP PUTs in place of browser XMLHttpRequest. Observed:

- login cookie is HttpOnly with server expiry; response has no session key;
  id-free `/auth/me` maps correctly; raw login proxy is blocked; cross-origin
  mutations are refused;
- a real MP4 and thumbnail upload completes through the manual multipart flow;
- FFmpeg produces HLS; master, rendition and segment are fetched over HTTP with
  the configured frontend CORS origin; old public media links redirect;
- owner-video and following cursors retrieve two pages;
- comment references are opaque; literal `[deleted]` stays active; deleting a
  root with a reply yields an explicit deleted-root placeholder.

Temporary test accounts were removed and the temporary Next.js server was stopped.
Media deletion uses the backend's normal asynchronous cleanup queue.

## Scope and residual limits

- Existing website flows are adapted manually. This does not add UI for every v2
  endpoint (for example account export/deletion, rating removal or upload recovery).
  New API features can be exposed in later product work.
- Upload recovery is not persisted across page reloads. An uncertain completion
  remains an error; check the profile for processing state before starting again.
  A genuinely stalled part can exceed server idle/signature deadlines despite
  periodic observation, since only newly verified bytes extend a reservation.
- The slow-transfer test uses a controlled clock; the real smoke upload is short.
  Multi-hour transfers and full browser interaction/layout were not exercised.
- Moderation/admin mutations and email delivery were not run against real user
  accounts. Their manual request types were compared with backend schemas; the
  backend remains responsible for role, ban, deletion and visibility enforcement.
- No server concurrency guarantee is introduced or claimed; no PostgreSQL lock
  test or mutation of backend concurrency protection was performed.
- Dependencies and lockfiles are unchanged. Existing CSS and design components
  are retained; extra pagination controls reuse the existing Button component.

## Delivery checklist

- Full frontend verification: **27 tests passed**, typecheck passed, ESLint passed,
  and standard `npm run build` passed with Next.js 16.3.4 / Turbopack, directly in
  `FairPlay-Website`. A staging Webpack build also passed.
- Concurrency: no server locking or transaction mechanism changed; no new server
  concurrency claim. Client observation regression was verified by temporarily
  removing it and observing a failing test, then restoring the code.
- Serialized DTOs: real `/auth/me`, public profile and public video detail were
  inspected. No internal user/video UUID or raw source storage key was present;
  login returned no session key. Staff-only DTO identifiers remain staff-only.
- Prompt scope: existing frontend flows adapted without an SDK; existing CSS and
  local changes retained. Browser end-to-end coverage, long uploads and new UI
  features listed above remain outside this delivery.
- Dependencies: no package or lockfile modified, no dependency installed/upgraded.
- Documentation: README local setup, architecture and this contract/limits record
  reflect the delivered manual integration.

## Browser redirect CORS correction (2026-10-22)

The initial HTTP smoke fetched the signed storage URL with the frontend Origin
explicitly set. That did not reproduce browser redirect behavior. A subsequent
Edge headless check reproduced the actual failure: the API redirect changed the
storage request Origin to `null`, which the frontend-only bucket allow-list rejected.

The local Garage `videos` bucket now also allows `GET`/`HEAD` from `*`, preserving
its original frontend-only upload rule. The same browser request then succeeded
and read a 260380-byte HLS segment. The bucket remains private; signed URLs provide
authorization. Configure this read CORS rule on each deployed storage bucket too.
This verifies browser segment fetching, not the entire interactive playback flow.