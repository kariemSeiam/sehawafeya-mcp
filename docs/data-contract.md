# Data contract

What each server expects to find in its data directory. The synthetic fixtures under `fixtures/` are the executable version of this document: [`scripts/make-fixtures.mjs`](../scripts/make-fixtures.mjs) writes every file below.

The build step that produces these files from raw exports is intentionally **not** part of this repository. If your build produces these shapes, the servers work.

---

## `sehawafeya-360` — `SEHAWAFEYA_360_DATA`

```text
<data>/
├── person/
│   ├── index.json              slim projection of every person (array)
│   ├── overview.json           the four-band overview (object)
│   ├── <personKey>.json        one full record per person
│   └── case/<personKey>.jsonl  one event per line, for full-text search
├── attachment-index.json       { "keys": [ "<attachment key already pulled>", … ] }
├── attachments/                pulled chat attachments      (ATTACHMENTS_DIR)
├── inbox-media/                pulled inbox media           (INBOX_MEDIA_DIR)
└── recordings-media/           session recordings           (RECORDINGS_DIR)
```

### `person/index.json`

An array. Loaded once into memory, so keep it slim: **no events, no attachment arrays.**

| Field | Type | Used for |
|---|---|---|
| `key` | string | The person key (phone-derived id). Must be a safe filename: no `/`, no `..`. |
| `name` | string | Display name; free-text search. |
| `country`, `gender` | string | Facets. |
| `resolution` | `bridged` \| `app-only` \| `wa-lead` | Whether the person was matched across both systems. |
| `arc` | `returning` \| `new` | Facet. |
| `lifecycle` | string | Facet (Arabic stage names). |
| `tags` | string[] | Facet. |
| `consultingCount` | number | Facet `has: استشارة`. |
| `attByType` | `{ audio?, image?, pdf? }` | Facets `has` / `lacks`. |
| `counts` | `{ events, recordings, complaints, payments, chatOut, … }` | Facets and summary rows. |
| `desk` | `{ unread, openThreads, aiActive, readyForSupport, owners[] }` | Facet `desk` / `owner`. |

### `person/<personKey>.json`

Everything in the index row, plus:

| Field | Type | Notes |
|---|---|---|
| `events` | Event[] | **Required.** A file without an `events` array is not a person and is refused. |
| `attachments` | array | Optional; defaults to `[]`. |
| `milestones`, `consultings`, … | any | Returned as-is by `get_person`. |

### Event

One object per event; the same object is one line of `case/<personKey>.jsonl`.

```json
{
  "kind": "chat",
  "direction": "in",
  "actorRole": "patient",
  "ts": "2025-03-04T10:00:00.000Z",
  "source": "app",
  "ref": "000000000000000000005194",
  "payload": { "text": "…" }
}
```

| Field | Rule |
|---|---|
| `kind` | One of `dm, chat, complaint, recording, session, payment, status_log, push, sms, intake, account_created, consulting_created`. |
| `ref` | **Unique across the corpus and serialised as `"ref":"…"` with no spaces.** `get_source` finds an event by fixed-string search for exactly that; a pretty-printed JSONL line would never match. |
| `ts` | ISO-8601 string; string comparison is used for `since` / `until`. |
| `payload.text` \| `body` \| `title` \| `a` | Where the verbatim words live. `search_messages` falls back through them in that order to build a snippet. |
| `payload.att` | `{ key, displayType, fileType }` on a `chat` event with an attachment. |
| `payload.media` | `{ fetchable, path, url }` on a `dm` event with inbox media. |
| `payload.key` | On a `recording` event: the file name under `RECORDINGS_DIR`. |

**`payload` may be `null`.** Every access in the server is optional-chained for that reason.

### `person/overview.json`

Free-form, returned verbatim by `get_overview`. The fixtures use four bands — `waiting`, `people`, `delivered`, `cannotSay`. Keep `cannotSay`: it is what stops the first answer from over-claiming.

---

## `sehawafeya-social` — `SEHAWAFEYA_CONTENT_DATA`

```text
<data>/
├── items.jsonl          L1 — one post per line, one schema across platforms
├── stats.json           L2 — computed statistics
├── findings.json        L3 — curated findings
├── registry.json        what is known / collectable / blocked
├── observations.jsonl   append-only readings over time
└── transcripts/         <video-id>.json  (TRANSCRIPTS_DIR)
```

### `items.jsonl` (L1)

```json
{
  "platform": "tiktok", "id": "ti001", "url": "https://…", "owner": "ours", "handle": "demo_practice",
  "ts": 1750000000, "kind": "short", "dur": 42,
  "metrics": { "views": 12000, "likes": 480, "comments": 48, "saves": 600, "reposts": null },
  "title": "…", "hashtags": ["تغذية"], "topics": ["السكر"],
  "flags": { "hasTranscript": false, "viewsMissing": false }
}
```

- `platform`: `youtube | tiktok | facebook | instagram`. `kind`: `short | video | live`.
- `ts`: **Unix seconds.**
- `owner`: `"ours"` for the practice, or a rival key. Queries default to `"ours"`; rivals sit at depth 2 (title and aggregate metrics only).
- `metrics.saves` may be `null`. `saveRate` sorting skips those rows rather than treating them as zero.
- `hashtags` and `topics` must be arrays, never `null`.

### `stats.json` (L2)

`{ builtAt, matureDays, platforms: { <platform>: { corpus, reachBasis, medianViews, monthlyMedian, hourMedian, dowMedian, topicShareByQuarter, hashtags, … } } }`

- `reachBasis` is a **sentence stating what the medians are computed over** (for example: mature posts only). `social_timeseries` returns it beside the numbers so a reader never sees a median without its basis.
- Optional per platform: `saveRateQuintiles`, `durationBands`, `audio`, `replyFormat`. A dimension that is absent is reported as "not computed", never as zero.

### `findings.json` (L3)

`{ updatedAt, findings: [ { id, ar, en, value, basis, doc } ] }` — each finding carries its number, the basis it rests on, and where it is argued.

### `registry.json`

| Key | Meaning |
|---|---|
| `depthLadder` | `[{ d, key, label }]`, 0 (nothing) → 6 (audience). |
| `resolutionLadder` | `[{ r, key, label }]`, R0 (one reading) → R1 (two or more). |
| `gates` | `{ <gateId>: "<what unblocks it>" }`. |
| `brand.<platform>.<data-kind>` | `{ status: "on-disk" \| "harvestable" \| "blocked" \| "impossible", gate?, note? }`. |
| `value` | Optional `{ "<platform>.<kind>": 1–5 }` overrides for `social_next`. |
| `competitors` | Rival slots and their resolution state. |
| `measured.<platform>` | `{ depth, reached, next, evidence, resolution, key, observationRuns }` — depth **computed from the corpus**, with the evidence that proves it. |
| `refresh` | Free text: how to refresh the sources. |

### `observations.jsonl`

`{ platform, id, observedAt, views, … }` — one row per harvest run per post, **append-only, never fabricated.** One row for a post means R0; two or more distinct `observedAt` values means R1.

### `transcripts/<video-id>.json`

`{ "transcript_text": "…" }`. The file name (without `.json`) must equal the YouTube item's `id`; `social_search_transcripts` maps hits back to items by that.
