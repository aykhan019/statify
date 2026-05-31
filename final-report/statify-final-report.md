<img src="assets/statify-icon.svg" alt="Statify" width="64" height="64" align="left" style="margin-right:14px"/>

# Statify

### Music Streaming Analytics on the Spotify Million Playlist Dataset

**Final Project Report - COMP 306 - Database Management Systems**

|                |                                                                      |
| -------------- | -------------------------------------------------------------------- |
| **Team**       | Aykhan Ahmadzada, Elshad Toklayev, Rahila Dashdiyeva, Eljan Mammadli |
| **Date**       | May 2026                                                             |
| **Repository** | https://github.com/aykhan019/statify                                 |
| **Stack**      | Next.js - NestJS - PostgreSQL 16 - Prisma - Neon - Vercel - Render   |

---

## 1. Project Description

Statify is a full-stack music-analytics application that turns a playlist-scale catalog and a listener's own play history into readable insight: top artists and tracks, listening trends, hour-of-day heatmaps, playlist-based discovery, and "hidden gems".

The catalog is derived from the Spotify Million Playlist Dataset and stored in a normalized PostgreSQL database. A NestJS API serves it to a Next.js web client, and the database does the analytical heavy lifting: every ranking, trend, and recommendation in the product is computed with SQL rather than in application code.

### What a listener can do

- Browse a normalized catalog of artists, albums, tracks, and curated playlists, with trigram-backed fuzzy search.
- Play 30-second previews in-app; every preview is recorded, building the listening history that powers the analytics screens.
- See a personal overview and a detailed Stats page: minutes listened, top artists and tracks, a weekday-by-hour heatmap, and week-over-week trends.
- Create and manage public or private playlists, and explore a community view of what other listeners share.
- Discover new music through playlist co-occurrence, and find under-played "hidden gems" that curators favour.

### How the database underpins it

Listening history is stored one row per play and aggregated for top-N rankings, heatmaps, and trend deltas. The many-to-many playlist-track tables drive co-occurrence discovery and hidden-gem detection. An audit log records privileged administrative actions, and resumable ingest checkpoints track dataset loading. Soft-delete and moderation columns (`deleted_at`, `banned_at`, `hidden_at`) let administrators hide content and manage accounts without destructive deletes. Authentication uses email and password with Argon2 hashing, short-lived JWT access tokens, and rotating httpOnly refresh tokens.

---

## 2. Entity-Relationship Diagram

The diagram below is generated from the live production schema in crow's-foot notation. It comprises the thirteen tables, grouped into two domains: a read-mostly **catalog** derived from the Million Playlist Dataset, and the read-write **application** data created by listeners and administrators. `tracks` and `users` are the two hubs that nearly every relationship passes through.

![Statify ER diagram](assets/fig01_erd.png)

_Figure 1. Statify relational schema (13 tables) in crow's-foot notation. PK = primary key, FK = foreign key, U = unique constraint._

---

## 3. Relational Database Design

The schema is defined and migrated with Prisma against PostgreSQL 16. The statements below are the logical DDL for the thirteen tables, three enumerated domains, and the indexes that matter for performance.

### Types and extensions

```sql
-- Enumerated domains
CREATE TYPE listening_source  AS ENUM ('preview', 'seed');
CREATE TYPE track_artist_role AS ENUM ('primary', 'featured');
CREATE TYPE user_role         AS ENUM ('user', 'admin');

-- Trigram search support (backs the GIN indexes below)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

### Catalog tables (MPD-derived)

These hold the dataset itself. Artists, albums, and tracks form a clean hierarchy; `track_artists` resolves the many-to-many between tracks and artists, and the `mpd_*` tables store the original playlists and their ordered track lists.

**`artists`**

```sql
CREATE TABLE artists (
    id              serial       PRIMARY KEY,
    spotify_uri     text         NOT NULL UNIQUE,
    name            text         NOT NULL,
    normalized_name text         NOT NULL,
    image_url       text,
    hidden_at       timestamp(3),
    created_at      timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

**`albums`**

```sql
CREATE TABLE albums (
    id                serial       PRIMARY KEY,
    spotify_uri       text         NOT NULL UNIQUE,
    name              text         NOT NULL,
    primary_artist_id integer      NOT NULL REFERENCES artists(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    image_url         text,
    hidden_at         timestamp(3),
    created_at        timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

**`tracks`**

```sql
CREATE TABLE tracks (
    id                 serial       PRIMARY KEY,
    spotify_uri        text         NOT NULL UNIQUE,
    name               text         NOT NULL,
    album_id           integer      NOT NULL REFERENCES albums(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    duration_ms        integer      NOT NULL,
    itunes_track_id    bigint,
    preview_url        text,
    preview_fetched_at timestamp(3),
    image_url          text,
    hidden_at          timestamp(3)
);
```

**`track_artists`**

```sql
CREATE TABLE track_artists (
    track_id  integer           NOT NULL REFERENCES tracks(id)  ON UPDATE CASCADE ON DELETE RESTRICT,
    artist_id integer           NOT NULL REFERENCES artists(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    role      track_artist_role NOT NULL DEFAULT 'primary',
    PRIMARY KEY (track_id, artist_id)
);
```

**`mpd_playlists`**

```sql
CREATE TABLE mpd_playlists (
    id            serial       PRIMARY KEY,
    mpd_pid       integer      NOT NULL UNIQUE,
    name          text         NOT NULL,
    collaborative boolean      NOT NULL DEFAULT false,
    modified_at   timestamp(3) NOT NULL,
    num_followers integer      NOT NULL,
    num_edits     integer      NOT NULL,
    duration_ms   bigint       NOT NULL
);
```

**`mpd_playlist_tracks`**

```sql
CREATE TABLE mpd_playlist_tracks (
    playlist_id integer NOT NULL REFERENCES mpd_playlists(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    track_id    integer NOT NULL REFERENCES tracks(id)        ON UPDATE CASCADE ON DELETE RESTRICT,
    pos         integer NOT NULL,
    PRIMARY KEY (playlist_id, pos)
);
```

### Application tables (read-write)

These capture everything created inside the product: accounts and sessions, recorded plays, user playlists, the moderation audit trail, and ingestion bookkeeping.

**`users`**

```sql
CREATE TABLE users (
    id            serial       PRIMARY KEY,
    email         text         NOT NULL UNIQUE,
    password_hash text         NOT NULL,
    display_name  text         NOT NULL,
    role          user_role    NOT NULL DEFAULT 'user',
    created_at    timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at timestamp(3),
    deleted_at    timestamp(3),
    banned_at     timestamp(3)
);
```

**`refresh_tokens`**

```sql
CREATE TABLE refresh_tokens (
    id         serial       PRIMARY KEY,
    user_id    integer      NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    token_hash text         NOT NULL UNIQUE,
    expires_at timestamp(3) NOT NULL,
    revoked_at timestamp(3),
    user_agent text,
    ip_addr    text,
    created_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

**`listening_history`**

```sql
CREATE TABLE listening_history (
    id                 serial            PRIMARY KEY,
    user_id            integer           NOT NULL REFERENCES users(id)  ON UPDATE CASCADE ON DELETE RESTRICT,
    track_id           integer           NOT NULL REFERENCES tracks(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    played_at          timestamp(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    source             listening_source  NOT NULL DEFAULT 'preview',
    duration_played_ms integer           NOT NULL,
    idempotency_key    text,
    UNIQUE (user_id, idempotency_key)
);
```

**`user_playlists`**

```sql
CREATE TABLE user_playlists (
    id          serial       PRIMARY KEY,
    user_id     integer      NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    name        text         NOT NULL,
    description text,
    is_public   boolean      NOT NULL DEFAULT false,
    created_at  timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  timestamp(3) NOT NULL
);
```

**`user_playlist_tracks`**

```sql
CREATE TABLE user_playlist_tracks (
    user_playlist_id integer      NOT NULL REFERENCES user_playlists(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    track_id         integer      NOT NULL REFERENCES tracks(id)         ON UPDATE CASCADE ON DELETE RESTRICT,
    pos              integer      NOT NULL,
    added_at         timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_playlist_id, pos)
);
```

**`audit_log`**

```sql
CREATE TABLE audit_log (
    id            serial       PRIMARY KEY,
    actor_user_id integer      REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
    action        text         NOT NULL,
    target_table  text         NOT NULL,
    target_id     text,
    metadata      jsonb,
    created_at    timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

**`ingest_checkpoints`**

```sql
CREATE TABLE ingest_checkpoints (
    id               serial       PRIMARY KEY,
    slice_filename   text         NOT NULL UNIQUE,
    playlists_total  integer      NOT NULL,
    playlists_done   integer      NOT NULL DEFAULT 0,
    artists_upserted integer      NOT NULL DEFAULT 0,
    albums_upserted  integer      NOT NULL DEFAULT 0,
    tracks_upserted  integer      NOT NULL DEFAULT 0,
    started_at       timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at     timestamp(3),
    error_message    text
);
```

### Indexes and search support

A curated set of the indexes that shape query plans: trigram GIN indexes for fuzzy name search, a partial index that isolates previewable tracks, descending composite indexes for newest-first feeds, and btree indexes on foreign keys and moderation columns.

```sql
-- Fuzzy catalog search (trigram GIN over names)
CREATE INDEX artists_name_trgm_idx ON artists USING gin (name gin_trgm_ops);
CREATE INDEX albums_name_trgm_idx  ON albums  USING gin (name gin_trgm_ops);
CREATE INDEX tracks_name_trgm_idx  ON tracks  USING gin (name gin_trgm_ops);

-- Partial index: only tracks that carry a playable preview
CREATE INDEX tracks_preview_url_not_null_idx
    ON tracks (id) WHERE preview_url IS NOT NULL;

-- Recency-ordered access paths (newest-first feeds)
CREATE INDEX listening_history_user_id_played_at_idx
    ON listening_history (user_id, played_at DESC);
CREATE INDEX audit_log_actor_user_id_created_at_idx
    ON audit_log (actor_user_id, created_at DESC);

-- Foreign-key / join support and moderation filters
CREATE INDEX tracks_album_id_idx          ON tracks (album_id);
CREATE INDEX albums_primary_artist_id_idx ON albums (primary_artist_id);
CREATE INDEX users_deleted_at_idx         ON users (deleted_at);
CREATE INDEX tracks_hidden_at_idx         ON tracks (hidden_at);
```

### Keys, relationships, and integrity

Ten tables use a single surrogate integer primary key. Three association tables use composite keys that also encode ordering or identity: `track_artists (track_id, artist_id)`, `mpd_playlist_tracks (playlist_id, pos)`, and `user_playlist_tracks (user_playlist_id, pos)`. Thirteen foreign keys connect the tables; all of them cascade on update. Deletes are `RESTRICT` so that referenced catalog and account rows cannot be orphaned, with one deliberate exception: `audit_log.actor_user_id` is `ON DELETE SET NULL`, so the moderation trail survives even if an actor's account is removed. Uniqueness is enforced where the data demands idempotency: `spotify_uri` on every catalog entity (so re-ingesting a slice cannot create duplicates), `email` and `token_hash` on the account tables, `mpd_pid` and `slice_filename` for the ingest pipeline, and the composite `(user_id, idempotency_key)` on `listening_history` to de-duplicate play events.

---

## 4. Data Sources

Statify combines a real public dataset with deterministic seed data that makes the analytics meaningful in a demo environment.

### The catalog

The catalog is built from the **Spotify Million Playlist Dataset**. The first ten MPD slices (10,000 playlists) were loaded through a custom, resumable ingest CLI that parses each slice's JSON, normalizes artists, albums, and tracks (de-duplicating by Spotify URI and computing a diacritic-stripped `normalized_name`), and batch-upserts them, recording progress per slice in `ingest_checkpoints`. Because the dataset ships only names and URIs, album and artist artwork (`image_url`) and playable track previews were backfilled from external music APIs: the iTunes Search API, the Spotify Web API, and Deezer.

### Application data

Accounts, listening history, and playlists combine real in-app activity with randomized seed scripts (Zipf-distributed, and re-anchored to the seed run's date rather than reproducible run-to-run). Listening history is generated as roughly 60,000 play events following a Zipf popularity distribution, so a small head of tracks is played heavily while a long tail is played lightly and "most played" rankings are non-degenerate; a handful of additional rows come from genuine preview plays. Community users and their public and private playlists are seeded similarly, and the operational tables (`refresh_tokens`, `audit_log`, `ingest_checkpoints`) are produced by ordinary application and ingestion activity.

### Row counts

_Production row counts, as of the database export on 29 May 2026._

| Table                        |          Rows | Contents                              |
| ---------------------------- | ------------: | ------------------------------------- |
| **Catalog - MPD-derived**    |               |                                       |
| `artists`                    |        35,892 | Distinct primary and featured artists |
| `albums`                     |        81,565 | Albums linked to tracks               |
| `tracks`                     |       170,089 | Tracks indexed from the dataset       |
| `track_artists`              |       170,089 | Track ↔ artist credits                |
| `mpd_playlists`              |        10,000 | MPD playlists (first 10 slices)       |
| `mpd_playlist_tracks`        |       664,712 | Playlist ↔ track memberships          |
| **Application - read-write** |               |                                       |
| `users`                      |            48 | Registered accounts                   |
| `refresh_tokens`             |           129 | Issued refresh tokens                 |
| `listening_history`          |        60,044 | Recorded play events                  |
| `user_playlists`             |           140 | User-created playlists                |
| `user_playlist_tracks`       |         2,810 | Tracks across user playlists          |
| `audit_log`                  |           176 | Recorded admin actions                |
| `ingest_checkpoints`         |            10 | Ingested dataset slices               |
| **Total**                    | **1,195,704** | **across all 13 tables**              |

---

## 5. Advanced SQL Queries

Six queries that power the product, transcribed from the live API service in `apps/api/src/modules/analytics/analytics.service.ts`. Each is valid PostgreSQL against the schema above and runs in the application as parameterized raw SQL through Prisma; bind parameters such as `$1` carry the current listener's id, and `$2`/`$3` carry the row limit and thresholds.

### Q1. Top artists by play count

```sql
SELECT DENSE_RANK() OVER (ORDER BY COUNT(*) DESC,
                          SUM(lh.duration_played_ms) DESC)      AS rank,
       a.id,
       a.name,
       a.image_url,
       COUNT(*)::int                                           AS listen_count,
       ROUND(SUM(lh.duration_played_ms)::numeric / 60000.0, 2) AS total_minutes
FROM   listening_history lh
JOIN   tracks t         ON t.id = lh.track_id
JOIN   track_artists ta ON ta.track_id = t.id
JOIN   artists a        ON a.id = ta.artist_id
WHERE  lh.user_id = $1
  AND  t.hidden_at IS NULL
  AND  a.hidden_at IS NULL
GROUP  BY a.id, a.name, a.image_url
HAVING COUNT(*) > 1
ORDER  BY rank ASC, a.name ASC
LIMIT  $2;
```

- **What it does:** Joins each play to every artist credited on the track, counts plays per artist over the listener's full history, and uses `DENSE_RANK()` (with total minutes listened as the tie-breaker) to rank them, keeping only artists with more than one play.
- **Why it is useful:** This is the core ranking behind the listener's profile. The window function produces a compact, gap-free ranking in a single pass, and the minutes tie-breaker keeps the order stable when two artists have the same play count.
- **In the product:** Powers **Most played** on the Catalog page (Figure 8) and the **Top artists** tab on Stats (Figure 5).

### Q2. Listening heatmap by weekday and hour

```sql
SELECT EXTRACT(DOW  FROM lh.played_at)::int AS day_of_week,  -- 0 = Sunday .. 6 = Saturday
       EXTRACT(HOUR FROM lh.played_at)::int AS hour_of_day,  -- 0 .. 23
       COUNT(*)::int                        AS listen_count
FROM   listening_history lh
JOIN   tracks t ON t.id = lh.track_id
WHERE  lh.user_id = $1
  AND  t.hidden_at IS NULL
GROUP  BY day_of_week, hour_of_day
ORDER  BY day_of_week, hour_of_day;
```

- **What it does:** Buckets every non-hidden play across the listener's full history by day-of-week and hour-of-day and counts how many fall in each of the 168 cells.
- **Why it is useful:** Returns the long form that the client pivots into a 7x24 grid, revealing when a listener is most active. Date-part extraction keeps the work in the database rather than pulling raw timestamps to the client.
- **In the product:** Renders the **When you listen** heatmap on the Stats page (Figure 5).

### Q3. Hidden gems: loved by playlists, quiet on plays

```sql
SELECT t.id,
       t.name,
       pa.name                          AS primary_artist_name,
       COUNT(DISTINCT mpt.playlist_id)  AS playlist_count
FROM   tracks t
JOIN   albums al                ON al.id = t.album_id
JOIN   artists pa               ON pa.id = al.primary_artist_id
JOIN   mpd_playlist_tracks mpt  ON mpt.track_id = t.id
LEFT   JOIN listening_history lh ON lh.track_id = t.id
WHERE  lh.id IS NULL                 -- never played by anyone (anti-join)
  AND  t.hidden_at  IS NULL
  AND  al.hidden_at IS NULL
  AND  pa.hidden_at IS NULL
GROUP  BY t.id, t.name, pa.name
HAVING COUNT(DISTINCT mpt.playlist_id) >= $1   -- minimum playlist count, default 3
ORDER  BY playlist_count DESC, t.name ASC
LIMIT  $2;
```

- **What it does:** Counts how many MPD playlists each track appears in and, through a `LEFT JOIN ... WHERE lh.id IS NULL` anti-join, keeps only tracks that sit in at least three playlists yet have never been played by anyone in the app.
- **Why it is useful:** Surfaces broadly endorsed but overlooked tracks. The anti-join expresses "popular with curators, absent from the play history" without a correlated subquery; the service then draws the top-ranked rows into a pool and applies `ORDER BY random()` so the page varies between visits.
- **In the product:** Drives the Hidden gems page (Figure 10), where each card shows the playlist count.

### Q4. Discovery by playlist co-occurrence

```sql
WITH top_track AS (                  -- the listener's single most-played track
    SELECT lh.track_id
    FROM   listening_history lh
    WHERE  lh.user_id = $1
    GROUP  BY lh.track_id
    ORDER  BY COUNT(*) DESC, lh.track_id ASC
    LIMIT  1
),
cohort_playlists AS (                -- MPD playlists that contain that track
    SELECT DISTINCT mpt.playlist_id
    FROM   mpd_playlist_tracks mpt
    WHERE  mpt.track_id = (SELECT track_id FROM top_track)
)
SELECT t.id,
       t.name,
       pa.name        AS primary_artist_name,
       COUNT(*)::int  AS cooccurrence_count
FROM   mpd_playlist_tracks mpt
JOIN   tracks t   ON t.id = mpt.track_id
JOIN   albums al  ON al.id = t.album_id
JOIN   artists pa ON pa.id = al.primary_artist_id
WHERE  mpt.playlist_id IN (SELECT playlist_id FROM cohort_playlists)
  AND  mpt.track_id <> (SELECT track_id FROM top_track)
  AND  t.hidden_at  IS NULL
  AND  al.hidden_at IS NULL
  AND  pa.hidden_at IS NULL
  AND  NOT EXISTS (SELECT 1 FROM listening_history lh
                   WHERE lh.user_id = $1 AND lh.track_id = t.id)
GROUP  BY t.id, t.name, pa.name
ORDER  BY cooccurrence_count DESC, t.name ASC
LIMIT  $2;     -- candidate pool; the service then samples it with ORDER BY random()
```

- **What it does:** Takes the listener's single most-played track, finds the MPD playlists it appears in (its "cohort"), then ranks every other track in those playlists by how often it co-occurs, excluding tracks the listener has already played.
- **Why it is useful:** This is item-to-item collaborative filtering expressed in pure SQL: tracks that repeatedly share human-made playlists with a listener's favourite are strong recommendations. The service samples the top co-occurrence pool with `ORDER BY random()` so the feed stays fresh between visits.
- **In the product:** Generates the Discover feed (Figure 9): every candidate is annotated with its shared-playlist (co-occurrence) count.

### Q5. Trending artists: last 7 days vs the previous 7

```sql
WITH recent AS (                     -- plays in the last 7 days, per artist
    SELECT a.id AS artist_id, a.name AS artist_name, COUNT(*)::int AS plays
    FROM   listening_history lh
    JOIN   tracks t         ON t.id = lh.track_id
    JOIN   track_artists ta ON ta.track_id = lh.track_id
    JOIN   artists a        ON a.id = ta.artist_id
    WHERE  lh.user_id = $1
      AND  lh.played_at >= now() - interval '7 days'
      AND  t.hidden_at IS NULL
      AND  a.hidden_at IS NULL
    GROUP  BY a.id, a.name
),
prior AS (                           -- plays in the preceding 7 days (days 8-14)
    SELECT a.id AS artist_id, COUNT(*)::int AS plays
    FROM   listening_history lh
    JOIN   tracks t         ON t.id = lh.track_id
    JOIN   track_artists ta ON ta.track_id = lh.track_id
    JOIN   artists a        ON a.id = ta.artist_id
    WHERE  lh.user_id = $1
      AND  lh.played_at >= now() - interval '14 days'
      AND  lh.played_at <  now() - interval '7 days'
      AND  t.hidden_at IS NULL
      AND  a.hidden_at IS NULL
    GROUP  BY a.id
)
SELECT recent.artist_id,
       recent.artist_name,
       recent.plays             AS recent_plays,
       COALESCE(prior.plays, 0) AS prior_plays,
       CASE WHEN COALESCE(prior.plays, 0) = 0 THEN recent.plays::numeric
            ELSE ROUND((recent.plays - prior.plays)::numeric
                       / prior.plays::numeric, 4)
       END                      AS growth
FROM   recent
LEFT   JOIN prior ON prior.artist_id = recent.artist_id
WHERE  CASE WHEN COALESCE(prior.plays, 0) = 0 THEN recent.plays::numeric
            ELSE (recent.plays - prior.plays)::numeric / prior.plays::numeric
       END >= $2                -- growth threshold, default 0.25
ORDER  BY growth DESC, recent_plays DESC, recent.artist_name ASC
LIMIT  $3;
```

- **What it does:** Aggregates each artist's plays in two windows - the last 7 days (`recent`) and the 7 days before that (`prior`) - then joins them and computes a week-over-week growth ratio, keeping artists whose growth clears a threshold (default 0.25).
- **Why it is useful:** Expressing momentum as a ratio rather than a raw difference keeps light and heavy listeners comparable, and the `CASE` fallback treats a brand-new artist (no prior plays) as pure growth. The 7-day window is a fixed application constant.
- **In the product:** Backs **Trending artists - 7d vs prior 7d** on the Overview and Stats pages (Figures 4 and 5).

### Q6. Similar playlists by shared-track overlap (Jaccard)

```sql
WITH source AS (                     -- the tracks in the playlist we compare against
    SELECT mpt.track_id
    FROM   mpd_playlist_tracks mpt
    JOIN   tracks st ON st.id = mpt.track_id
    WHERE  mpt.playlist_id = $1
      AND  st.hidden_at IS NULL
)
SELECT mp.id,
       mp.name,
       ROUND(
         COUNT(*) FILTER (WHERE other.track_id IN (SELECT track_id FROM source))::numeric
         / NULLIF((
             SELECT COUNT(*) FROM (
               SELECT track_id FROM source
               UNION
               SELECT mpt2.track_id
               FROM   mpd_playlist_tracks mpt2
               JOIN   tracks ut ON ut.id = mpt2.track_id
               WHERE  mpt2.playlist_id = mp.id
                 AND  ut.hidden_at IS NULL
             ) u
           ), 0)::numeric,
         4
       )                                                                            AS jaccard,
       COUNT(*) FILTER (WHERE other.track_id IN (SELECT track_id FROM source))::int AS shared_tracks
FROM   mpd_playlists mp
JOIN   mpd_playlist_tracks other ON other.playlist_id = mp.id
JOIN   tracks ot ON ot.id = other.track_id
WHERE  mp.id <> $1
  AND  ot.hidden_at IS NULL
GROUP  BY mp.id, mp.name
HAVING COUNT(*) FILTER (WHERE other.track_id IN (SELECT track_id FROM source)) > 0
ORDER  BY jaccard DESC, shared_tracks DESC, mp.name ASC
LIMIT  $2;
```

- **What it does:** Given one MPD playlist, computes its Jaccard similarity (shared tracks divided by the union of tracks) to every other playlist, using `FILTER`ed aggregates for the intersection and a `UNION` subquery wrapped in `NULLIF` for the union size, and keeps only playlists that share at least one track.
- **Why it is useful:** Jaccard overlap is a standard set-similarity measure; computing it entirely in SQL turns the raw playlist-track memberships into a "more like this" recommendation without moving any data to the client. (The Community page's "curated picks" rail, by contrast, is a simple `ORDER BY num_followers DESC` and is not counted among these advanced queries.)
- **In the product:** Powers the **More like this** rail on each MPD playlist's detail page (`/catalog/playlists/[id]`).

---

## 6. Application Screenshots

A walk through the working prototype, from the public pages to the listener's analytics and the administrative console. Captions note the tables and queries behind each screen.

### The public surface

![The marketing landing page. The floating cards and hero figu](assets/fig02_landing.jpg)

_Figure 2. The marketing landing page. The floating cards and hero figures preview the kind of personal insight the application produces once a listener signs in._

![Email-and-password sign-in. Credentials are verified against](assets/fig03_login.jpg)

_Figure 3. Email-and-password sign-in. Credentials are verified against `users.password_hash` (Argon2); on success a short-lived JWT and an httpOnly refresh-token cookie are issued._

### Your listening at a glance

![The authenticated overview. Minutes listened, plays-by-hour,](assets/fig04_overview.jpg)

_Figure 4. The authenticated overview. Minutes listened, plays-by-hour, top artist and track, and the "last played" rail are all aggregates over `listening_history`._

![Stats -> Heatmap. A 7x24 weekday-by-hour grid of play counts](assets/fig05_heatmap.jpg)

_Figure 5. Stats -> Heatmap. A 7x24 weekday-by-hour grid of play counts (Query 2), alongside KPI tiles and top-five lists from the same history table._

![The full listening feed from `listening_history`, newest fir](assets/fig06_history.jpg)

_Figure 6. The full listening feed from `listening_history`, newest first, filterable by source and exportable to CSV._

### Library and catalog

![A listener's library from `user_playlists` and `user_playlis](assets/fig07_playlists.jpg)

_Figure 7. A listener's library from `user_playlists` and `user_playlist_tracks`; each card shows its track count and public or private state (`is_public`)._

![The catalog browser over artists, albums, tracks, and MPD pl](assets/fig08_catalog.jpg)

_Figure 8. The catalog browser over artists, albums, tracks, and MPD playlists. The KPI tiles mirror the live row counts (~ 170.1K tracks, 35.9K artists, 81.6K albums); "Most played" is Query 1._

### Discovery

![Discovery by playlist co-occurrence (Query 4): tracks that s](assets/fig09_discover.jpg)

_Figure 9. Discovery by playlist co-occurrence (Query 4): tracks that share MPD playlists with the listener's most-played track, each annotated with how many playlists they share._

![Hidden gems (Query 3): tracks that appear in many MPD playli](assets/fig10_hidden_gems.jpg)

_Figure 10. Hidden gems (Query 3): tracks that appear in many MPD playlists but have never been played by the listener, each showing its playlist count._

### Community and administration

![The community view of public `user_playlists`, plus editoria](assets/fig11_community.jpg)

_Figure 11. The community view of public `user_playlists`, plus editorial "curated picks" drawn from MPD playlists ordered by follower count._

![Account settings backed by the `users` row: display name, em](assets/fig12_account.jpg)

_Figure 12. Account settings backed by the `users` row: display name, email, password change, and account removal via the `deleted_at` soft-delete flag._

![The admin console: role and ban management (`user_role`, `ba](assets/fig13_admin.jpg)

_Figure 13. The admin console: role and ban management (`user_role`, `banned_at`), catalog hiding (`hidden_at`), MPD ingestion (`ingest_checkpoints`), and the `audit_log`._

---

## Appendix A - Technical Notes

### Architecture

Statify is a pnpm-workspaces monorepo. `apps/web` is the Next.js 15 / React 19 client (TypeScript, Tailwind CSS 4, Zustand for state, Recharts for charts). `apps/api` is the NestJS 10 service that owns all data access through Prisma, with Zod for validation and Pino for logging. `packages/db` holds the Prisma schema and migrations, the ingest CLI, and the seed and media-backfill scripts; `packages/shared` holds Zod DTOs shared across the client and server.

### Database and platform

The database is PostgreSQL 16, hosted on Neon in production, with the `pg_trgm` extension enabled for fuzzy search and the schema managed by Prisma migrations. The production instance also contains a Neon-managed `neon_auth` schema and the `_prisma_migrations` bookkeeping table; both sit outside the application's Prisma data model and are not part of the thirteen tables documented here.

### Authentication and data pipeline

Passwords are hashed with Argon2id; sessions use short-lived JWT access tokens plus rotating refresh tokens that are stored hashed in `refresh_tokens` and delivered as httpOnly cookies. The data pipeline is a resumable MPD ingest (parse, normalize, batch-upsert, checkpoint), a media-backfill step against iTunes, Spotify, and Deezer for artwork and previews, and seed scripts for listening history and playlists.

### Quality and delivery

Unit tests run on Vitest across packages; code style is enforced with ESLint and Prettier; and a GitHub Actions workflow installs dependencies, generates the Prisma client, type-checks, lints, and builds on each push. The web client deploys to Vercel, the API to Render, and the database is Neon.

_Technology stack at a glance._

| Layer         | Technologies                                                                     |
| ------------- | -------------------------------------------------------------------------------- |
| Web client    | Next.js 15, React 19, TypeScript, Tailwind CSS 4, Zustand, Recharts              |
| API server    | NestJS 10 (Node 22), Prisma client, Zod validation, Pino logging                 |
| Database      | PostgreSQL 16 (Neon), Prisma 5 schema & migrations, pg_trgm                      |
| Auth          | Argon2id hashing, JWT access tokens, rotating httpOnly refresh tokens            |
| Data pipeline | Resumable MPD ingest CLI; iTunes / Spotify / Deezer media backfill; seed scripts |
| Tooling & CI  | Vitest, ESLint, Prettier, GitHub Actions                                         |
| Deployment    | Vercel (web), Render (API), Neon (database)                                      |

---

_Statify - COMP 306 Final Project Report - Source: https://github.com/aykhan019/statify_
