# Хоппак — Profile API Contract (v0.6)

This document defines the HTTP JSON contract for the v0.6 guest profile.

- **Deployed / Staging Truth:** `feat/profile-db @ 2284797` (running on staging `https://staging.76-13-250-251.sslip.io` as `hs-profile` with Postgres 16).
- **Additive v0.6 Server Extension Branch:** `feat/profile-server-v06` (branched from `2284797`, adds `best`, `runId` idempotency, and `POST /api/profile/buy`).
- **Client Branch:** `feat/profile-v06` (targets `2284797` today and supports `feat/profile-server-v06` fields automatically).

---

## 1. Transport, Origin & Shared Profile Across `/v/<ver>/`

- **Base URL:** Same-origin `/api` by default (`window.location.origin + "/api/..."` on `http:` / `https:`).
  - Client override order: `?api=` query param → `window.HOPPAK_API` → `localStorage["hoppak.api"]` → build-time `HOP_API` → same-origin `location.origin` (on `http:`/`https:`).
- **CORS:** `feat/profile-db @ 2284797` does **not** call `app.enableCors()`. Caddy routes `/`, `/v/<ver>/`, and `/api/*` on the same origin (`https://staging.76-13-250-251.sslip.io` / prod).
- **One profile across all `/v/<ver>/` paths:** The client stores the Bearer token in `localStorage["hoppak_guest_token"]` (origin-scoped, shared across `/`, `/v/0.58/`, `/v/0.6/`, etc. on the same domain), along with the pending run queue (`hoppak_profile_queue`) and local purchase cache (`hoppak_profile_buys`).
- **Auth header:** `Authorization: Bearer <64-hex-token>`. The server stores only `sha256(token)` in `player_auth.token_hash` (before migration 1795649000000: `player.guest_token_hash`).
- **HTTP status on POST:** NestJS `@Post()` returns `201 Created` on success (`200 OK` on `GET`).

---

## 2. Deployed Server Contract (`feat/profile-db @ 2284797`, Source of Truth)

### Public Profile Object (`PublicProfile`)

```json
{
  "id": "uuid-v4",
  "coins": 0,
  "purchases": { "char:1": 1, "map:jungle": 1 },
  "migratedAt": "2026-11-26T00:00:00.000Z" | null,
  "createdAt": "2026-11-26T00:00:00.000Z",
  "telegramId": "123456789" | null
}
```

### `POST /api/profile/guest`

Create a guest profile, or return the existing one if a valid Bearer token is provided.

- **Auth:** Optional `Authorization: Bearer <token>`.
- **Request body:** None (ignored).
- **Response (`201`):**
  ```json
  { "ok": true, "token": "<64-hex>", "profile": { ...PublicProfile } }
  ```

#### Registration attribution

The client sends the landing URL's `utm_*` tags on registration. The first tagged registration is stored in `player.registration_utm` as JSONB. New Telegram accounts also accept a signed Mini App `start_param`. For a Telegram campaign link, encode a UTF-8 query such as `utm_source=telegram&utm_campaign=launch` as unpadded base64url and use it as `startapp`. An untagged guest can receive attribution when first linked to Telegram. Subsequent logins and merges into an existing Telegram account preserve that account's attribution.

### `GET /api/profile`

Fetch the current profile.

- **Auth:** Required `Authorization: Bearer <token>`.
- **Response (`200`):**
  ```json
  { "ok": true, "profile": { ...PublicProfile } }
  ```

### `POST /api/profile/migrate`

One-time, idempotent import of an existing browser `localStorage` save into a fresh guest profile.

- **Auth:** Required `Authorization: Bearer <token>`.
- **Request body:**
  ```json
  { "purchases": { "char:1": 1, "map:jungle": 1 } }
  ```
- **Server rules (`server/src/profile/limits.ts`):**
  - If `profile.migratedAt !== null`, returns current `profile` unchanged (idempotent).
  - Legacy `coins` in the request body is ignored. The wallet balance comes from the server database.
  - `purchases`: keeps only keys matching `/^(hero|char|map):[a-z0-9_-]+$/i` with truthy/positive values normalized to `1`; merges into existing `purchases`.
  - Sets `migrated_at = now()`.
- **Response (`201`):**
  ```json
  { "ok": true, "profile": { ...PublicProfile } }
  ```

### `POST /api/run/finish`

Credit coins after a completed run (note path: `/api/run/finish`, not `/api/profile/run`).

- **Auth:** Required `Authorization: Bearer <token>`.
- **Request body:**
  ```json
  { "height": 420, "runCoins": 12, "bonusCoins": 5 }
  ```
  *(Extra fields like `runId`, `mode`, `map`, `ver` are ignored by `2284797` because no `ValidationPipe` whitelist is enabled.)*
- **Server calculation (`limits.ts`):**
  - `h = clamp(floor(height), 0, 20000)`. Height reward `floor(h / 25)` only when `h >= 100`, otherwise 0 (`limited: "HEIGHT_MIN"`).
  - `c = clamp(floor(runCoins), 0, 15801)`, `b = clamp(floor(bonusCoins), 0, 2500)`. Those ceilings are the generator maximum up to 20_000 m (3 coins per 30 px row, minus mandatory bonus rows; КЛАД 25 every 200 m). A value above the ceiling is clamped and `limited` is `COINS_CAP`, `BONUS_CAP`, or `HEIGHT_CAP`.
  - There is no per-run total cap, no hourly window, and no minimum gap between finishes. `awardedInWindow` / `windowStartedAt` columns stay in the database and are not read.
  - Same `runId` returns `duplicate: true`, `limited: "DUPLICATE"`, and does not add coins again.
- **Response (`201`):**
  ```json
  { "ok": true, "awarded": 33, "profile": { ...PublicProfile }, "limited": "HEIGHT_MIN" }
  ```
  (`limited` omitted when nothing was clamped and height is at least 100 m.)

### `POST /api/auth/telegram`

- **Auth:** Optional `Authorization: Bearer <guest-token>`.
- **Request body:** `{ "initData": "<Telegram.WebApp.initData>" }`.
- **Server (`release/v0.6rc`):**
  - No `TELEGRAM_BOT_TOKEN` → `503` `TELEGRAM_AUTH_UNAVAILABLE`. The token lives only in the server environment.
  - Bad / missing / future `initData` → `401` `INVALID_INIT_DATA`; older than 24 h → `401` `EXPIRED_INIT_DATA`.
  Shared login cases (also returned as `login`). The Mini App and the browser widget use the same function.
  - `login: "existing"` — this `telegramId` already has a player and the current session is that same player (`linked: false`).
  - `login: "merged"` — this `telegramId` already has a *different* player and the Bearer/cookie guest is not linked yet: **merge** inside one transaction with `SELECT … FOR UPDATE` on both rows (locked in id order). The client switches to the Telegram account.
    - The guest server balance is added to the Telegram server balance up to the PostgreSQL integer maximum (2,147,483,647).
    - Purchases are the union (`hero:` / `char:` / `map:` keys only). `best` is the max.
    - The guest row gets `merged_into` / `merged_at`, its coins are zeroed, and its token hash is replaced so the old Bearer is `401`.
    - Response adds `merged: true` and `mergedCoins` (the amount actually added). A repeat with the old token does not add again.
  - If the current guest is already linked to a different `telegramId` → `409` `GUEST_ALREADY_LINKED`.
  - `login: "linked"` — no Telegram player yet: the current guest is converted (telegram id is bound to it, all progress kept, same id/token). A new empty user is not created when a guest session is present.
  - `login: "created"` — no guest session: a new Telegram player is created.
  Public profile includes `auth: "telegram" | "guest"`. The client must show the name, login type and owned heroes from this payload, not from a leftover guest token.
- **Client:** on `merged: true`, a one-shot toast `ПРОГРЕСС ОБЪЕДИНЁН`. `initData` is sent only to this endpoint and is not logged.
- **Client:** When `window.Telegram.WebApp.initData` is non-empty (Mini App), the client calls this once per session after the guest profile is ready, stores the returned token/profile, and on any error stays on the guest profile without retrying. The game HTML does not load `telegram-web-app.js` (plain web builds stay unchanged). The Mini App session stays in `localStorage` (`hoppak_guest_token`) and is sent as `Authorization: Bearer`.

### `POST /api/auth/telegram-widget`

Browser Telegram Login Widget / `oauth.telegram.org` redirect (plain website, not the Mini App).

- **Auth:** Optional `Authorization: Bearer <guest-token>` so a guest can be linked or merged. After success the API accepts the session cookie on every profile route. A still-valid Bearer wins; if it is `401`/`409` (the pre-merge guest), the cookie is used instead so the browser stays on the Telegram account.
- **Request body:** `{ "id", "first_name", "last_name?", "username?", "photo_url?", "auth_date", "hash" }` as returned by the widget. The hash is never logged.
- **Verification:** `data_check_string` is the received fields except `hash`, sorted, `key=value` joined by `\n`. `secret_key = SHA256(bot_token)`, then `hex(HMAC_SHA256(data_check_string, secret_key))` must match `hash` (timing-safe). `auth_date` older than 24 h → `401` `EXPIRED_WIDGET_DATA`; bad or future data → `401` `INVALID_WIDGET_DATA`. No `TELEGRAM_BOT_TOKEN` → `503` `TELEGRAM_AUTH_UNAVAILABLE`.
- **Account:** the same upsert, guest→Telegram merge and session rotation as `POST /api/auth/telegram`.
- **Session cookie:** `Set-Cookie: hoppak_session=<token>; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax`. The raw token is **not** returned in the JSON body (`session: "cookie"`).
- **Client:** shown only in the plain browser (no `initData` / `tgWebAppData`). After a redirect back to `/tg-auth` (on staging `/stage/tg-auth`, on prod also `/play/tg-auth`) the game posts this endpoint, drops the guest token from `localStorage` (and stops sending it as Bearer), applies the server profile (name, `auth`, purchases), and keeps a non-secret flag `hoppak_cookie_session`. Logout is `POST /api/auth/logout` (clears the cookie, revokes the server session, returns to a new guest).

### `GET /api/auth/telegram-login`

Public bot id and username for the `oauth.telegram.org/auth` redirect (`{ ok, botId, botUsername }`). The bot token is never returned. `503` `TELEGRAM_AUTH_UNAVAILABLE` when the token is missing or not in `id:secret` shape. Username defaults to `HoppakBot` or `TELEGRAM_BOT_USERNAME`.

### `POST /api/auth/logout`

Clears `hoppak_session` (`Max-Age=0`, same flags as above) and invalidates that session on the server when it is still valid.

### BotFather domain (Roman)

The legacy Login Widget is tied to **one exact domain** per bot (`/setdomain`). Official docs do not say that a parent domain covers a subdomain, and `staging.76-13-250-251.sslip.io` is a different host from `76-13-250-251.sslip.io`. Setting the parent will **not** enable staging.

1. Open @BotFather in Telegram.
2. Send `/setdomain`, pick **@HoppakBot**.
3. Send the host **without** `https://` and without a path:
   - to test on staging: `staging.76-13-250-251.sslip.io`
   - at prod release: `76-13-250-251.sslip.io`
4. Wait for the confirmation. Changing the domain replaces the previous one; after the switch to prod, staging login stops working unless the domain is set back (or a second bot is used).

Do **not** switch this bot to OpenID Connect in BotFather: that permanently disables the legacy widget, and this build verifies the widget HMAC with the existing `TELEGRAM_BOT_TOKEN`.

### Error Codes (`2284797`)

| HTTP | `error` | Meaning |
|---:|---|---|
| `401` | `UNAUTHORIZED` | Missing or unknown Bearer token |
| `429` | `RATE_LIMIT` | `/api/run/finish` called < 8 s after previous finish |
| `503` | `PROFILE_UNAVAILABLE` | `DATABASE_URL` not configured (client falls back to local save) |
| `503` | `TELEGRAM_AUTH_UNAVAILABLE` | `TELEGRAM_BOT_TOKEN` not set (step 2) |

### Database Migrations (`2284797`, TypeORM, `synchronize: false`)

1. `1795634271113-Init` — empty baseline (`migrations` bookkeeping table).
2. `1795634564759-AddPlayer` — creates `"player"` (`id`, `guest_token_hash`, `coins`, `purchases`, `migrated_at`, `created_at`, `last_finish_at`, `window_started_at`, `awarded_in_window`).
3. `1795638000000-AddTelegramToPlayer` — adds `telegram_id`, `telegram_linked_at`.

---

## 3. Gaps in `2284797` vs v0.6 Goals & Additive Server Branch (`feat/profile-server-v06`)

`feat/profile-db @ 2284797` has three gaps relative to full server-authoritative v0.6:

1. **No `best` record in DB or `PublicProfile`:** `2284797` does not store best height on the server (`localStorage["hoppak_save"]` shares `best`/`mapBest` across `/v/<ver>/` on the same origin only).
2. **No `runId` idempotency on `POST /api/run/finish`:** `2284797` relies only on the 8 s `RATE_LIMIT` and 400/h cap; a retried request after a dropped HTTP response > 8 s later could credit twice.
3. **No `POST /api/profile/buy`:** `2284797` cannot deduct coins or append to `purchases` after initial `migrate`. Until deployed, the client tracks unconfirmed local purchases (`hoppak_profile_buys`) so reloads/run-finishes do not restore spent coins.

**Additive changes implemented on separate server branch `feat/profile-server-v06` (from `2284797`):**

- **Migration `1795642000000-AddBestBuyRunId`:**
  - `ALTER TABLE "player" ADD COLUMN "best" integer NOT NULL DEFAULT 0`
  - `CREATE TABLE "player_run" ("player_id" uuid, "run_id" varchar(64), "awarded" int, "created_at" timestamptz, PK(player_id, run_id), FK -> player.id)`
- **`PublicProfile.best`:** returned on all profile endpoints; updated on `POST /api/profile/migrate` (optional `best?: number`) and `POST /api/run/finish` (`best = max(best, height)`).
- **Optional `runId` on `POST /api/run/finish`:** when provided (1–64 chars `[a-zA-Z0-9_.:-]+`), duplicates return `{ ok: true, awarded, duplicate: true, limited: "DUPLICATE", profile }` and do not add coins again. Invalid format → `400 INVALID_RUN_ID`. Finishes are not spaced by 8 s and are not capped per hour or per run total.
- **`POST /api/profile/buy` `{ key: string }`:**
  - Authoritative price table matching `game/src/01_core.tsx` (`CHARS` & `MAPS`):
    - Heroes: `char:0` (0), `char:1` (150), `char:2` (200), `char:3` (240), `char:4` (280), `char:5` (320)
    - Maps: `map:city` (0), `map:jungle` (80), `map:ice` (100), `map:lava` (120), `map:aqua` (140), `map:space` (160)
  - Unknown key → `400 INVALID_ITEM`. Insufficient coins → `400 INSUFFICIENT_COINS`.
  - Already owned → `201 { ok: true, alreadyOwned: true, profile }` (idempotent).
  - Otherwise deducts `price` and sets `purchases[key] = 1` inside a row-locked transaction.

---

## 4. Merge Conflict Note (`feat/profile-db` vs `feat/bluegreen-server @ c432f62`)

Not resolved here (Devops currently runs `hs-profile` as a separate container on staging):
- `2284797` and `c432f62` share merge-base `2e6bfc0` and conflict in `server/package.json` and `server/src/app.module.ts`.
- `feat/profile-server-v06` intentionally leaves `server/package.json` and `server/src/app.module.ts` untouched so it adds zero new conflict hunks.


## 5. Schema since migration `1795649000000-SplitPlayerAuthStatsPresence` (0.6.1-rc.9)

`player` is the core row; everything else is a 1:1 table keyed by `player_id` (FK to `player.id`, ON DELETE CASCADE). Every table and column has a Russian `COMMENT`.

| Table | Columns |
|---|---|
| `player` | `id`, `coins`, `purchases`, `migrated_at`, `created_at`, `merged_into` (FK player), `merged_at` |
| `player_auth` | `player_id`, `token_hash` (UNIQUE), `token_issued_at`, `previous_token_hash` (idx), `previous_token_at` |
| `player_telegram` | `player_id`, `telegram_id` (UNIQUE NOT NULL, the only copy), `linked_at`, `username`, `first_name`, `last_name`, `language`, `is_premium`, `updated_at` |
| `player_stats` | `player_id`, `best`, `campaign` |
| `player_presence` | `player_id`, `first_seen_at`, `last_seen_at` (idx), `left_at`, `screen`, `room`, `client_version`, `platform` |
| `player_geo` | `player_id`, `last_ip`, `country`, `origin_language`, `first_seen` |
| view `player_online_v` | `player_id`, `is_online`, `last_seen_at`, `left_at`, `seconds_since_seen`, `screen`, `room`, `client_version`, `platform`, `telegram_id`, `username`, `first_name` |

Unchanged: `player_run`, `run_start`, `suspicious_runs`, `rules_plausibility`, `online_snapshots`. `online_now` is gone (merged into `player_presence`).

**Online flag.** `player_online_v.is_online = last_seen_at > now() - 60 s AND (left_at IS NULL OR left_at < last_seen_at)`.
`last_seen_at` is written on login, on every client heartbeat (`POST /api/profile/seen`, every ~25 s while the page is visible), on socket traffic and on exit (`POST /api/profile/seen {"exit":true}` via `fetch keepalive` on pagehide/hidden), at most once per 20 s per player and process. No Redis, no cleanup job: a crashed process stops writing and the row ages out of the 60 s window by itself. Admin: `SELECT * FROM player_online_v WHERE is_online;`.
A heartbeat with a rotated-out token answers `401 SESSION_REPLACED`, so the first device sees the "account opened elsewhere" banner within one beat.
