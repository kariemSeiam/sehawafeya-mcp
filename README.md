# sehawafeya-mcp

**Ask the practice a question. Get an answer that shows its work.**

Two read-only [MCP](https://modelcontextprotocol.io) servers that let Claude query a telehealth nutrition practice's **people** and **content** the way a careful colleague would: it finds the record, quotes the source, and says out loud what it could not see.

Built for [صحة وعافية — Seha We Afya](https://github.com/sehawafya), a telehealth nutrition practice run through its apps, WhatsApp sales and social content.

```text
npm install && npm test     # 55 checks · every tool of both servers · fake data · about a second
```

> **بالعربي —** دول سيرفرين MCP (للقراءة بس) بيخلّوا Claude يسأل بيانات العيادة زي زميل بيراجع الملفات.
> **`sehawafeya-360`** للناس: كل محادثة ودفعة وجلسة وشكوى لكل شخص في ملف واحد بالترتيب.
> **`sehawafeya-social`** للمحتوى: كل بوست اتنشر بأرقامه، وتحليل بيقول إيه اللي بيجيب وصول وإيه اللي لسه ناقص.
> كل رقم ليه مرجع ترجع بيه لأصله، والأداة بتقولك صراحةً لما ما تعرفش. **كل البيانات في المستودع وهمية** — مفيش ولا مريض حقيقي هنا.

---

## Contents

[Why this exists](#why-this-exists) · [The two servers](#the-two-servers) · [Architecture](#architecture) · [Six design rules](#six-design-rules) · [One substrate, five roles](#one-substrate-five-roles) · [Worked examples](#worked-examples) · [Tool reference](#tool-reference) · [Try it in 60 seconds](#try-it-in-60-seconds) · [Bring your own data](#bring-your-own-data) · [Privacy](#privacy-and-safety) · [Limits](#limits-stated-plainly) · [Repository map](#repository-map)

---

## Why this exists

A telehealth practice does not keep its knowledge in one place.

- A patient first writes on **WhatsApp**, **Facebook** or **Instagram**.
- Then they pay and move into the **app**, where the conversation continues in **in-app chat** — a different database.
- Their **sessions**, **recordings**, **complaints** and **status changes** live in yet other collections.
- Meanwhile the doctor publishes on **YouTube**, **TikTok**, **Facebook** and **Instagram**, and nobody can say which topics actually bring people in.

The questions that run the business cross those boundaries:

- *Who paid and was never seen?*
- *Who is waiting for a human right now, and who owns that thread?*
- *How many people wrote that they stopped their medication?*
- *Which topic gets saved, not just liked?*
- *What do we still not know about our audience, and what would it cost to find out?*

Answering one of these by hand means opening four tools and trusting your own joins. Answering it with a model **without** structure means a fluent paragraph you cannot check.

These servers are the middle path. They put every source behind one person-keyed (or one post-keyed) substrate, hand Claude a small set of well-bounded tools, and make the tools **honest about their own limits**.

## The two servers

| Server | Holds | Tools | Start with |
|---|---|---|---|
| **`sehawafeya-360`** — the hub over *people* | One merged, chronological record per person: DMs from three channels, in-app chat, payments, sessions, recordings, complaints, status changes, intake answers, attachments. | **9** | `get_overview` |
| **`sehawafeya-social`** — the hub over *content* | Every post the business published, one schema across four platforms; computed stats; curated findings; spoken transcripts; and a **registry of what is known, what is collectable, and what is blocked**. | **12** | `social_overview` |

Both run locally over **stdio**, both are **read-only**, and both are configured with one environment variable pointing at a data directory. Out of the box they point at synthetic fixtures, so the repository runs anywhere with nothing to set up.

## Architecture

```mermaid
flowchart LR
  subgraph S["Where the knowledge lives (yours)"]
    A["WhatsApp · Facebook · Instagram DMs"]
    B["In-app chat"]
    C["Payments · sessions · recordings<br/>complaints · status changes"]
    D["YouTube · TikTok · Facebook · Instagram posts"]
  end
  A --> P
  B --> P
  C --> P
  D --> Q
  P[("person substrate<br/>one record per person<br/>one JSONL line per event")]
  Q[("content substrate<br/>items · stats · findings<br/>registry · observations")]
  P --> M1["sehawafeya-360<br/>9 tools · read-only"]
  Q --> M2["sehawafeya-social<br/>12 tools · read-only"]
  M1 --> CL(("Claude"))
  M2 --> CL
  CL -. "get_source(ref)" .-> P
```

The build step that turns raw exports into the two substrates is deliberately **outside** this repository: it is specific to each practice's systems. What is here is the contract ([`docs/data-contract.md`](docs/data-contract.md)) and the servers that speak it.

**Provenance is a first-class path, not an afterthought.** Every event carries a `ref`. Claude can answer from a search hit, and then — one call later — open that exact event verbatim:

```mermaid
sequenceDiagram
  participant You
  participant Claude
  participant MCP as sehawafeya-360
  You->>Claude: "Has anyone said they stopped their medication?"
  Claude->>MCP: search_messages("وقفت الدوا")
  MCP-->>Claude: hits[ personKey, snippet, ref ] + truncated:false
  Claude->>MCP: get_source(ref)
  MCP-->>Claude: the exact event, verbatim, with its person
  Claude-->>You: answer + "here is the message it came from"
```

## Six design rules

These are the decisions that make the servers trustworthy. Each one is exercised by a check in [`scripts/smoke.mjs`](scripts/smoke.mjs).

**1. Every fact traces back.**
Events carry a `ref`; `get_source` turns a ref into the exact event. If Claude says something about a person, you can open the line it came from. *Test: `get_source resolves a ref back to the exact event`.*

**2. A count says what kind of count it is.**
`search_messages` caps matches per person so one chatty file cannot drown the population. So its `returned` is *a floor on prevalence, never a total*, and `scannedLines` is documented as *lines, not people — never quote it as a count*. To count people, page and de-duplicate on `personKey`. `truncated` tells you whether there was more. *Test: `says when it stopped early`.*

**3. Zero is an answer, silence is a bug.**
A search that finds nothing returns an explicit `returned: 0, truncated: false`. It never returns an error, and it never returns nothing. (See the *silent zero* trap in [`docs/design-notes.md`](docs/design-notes.md).)

**4. Say where knowledge ends.**
`social_capabilities` returns a *depth ladder* (nothing → inventory → aggregate metrics → per-post detail → transcript → comments → audience) and the deepest rung **measured** per platform, with the evidence that proves it. `social_coverage` marks each data-kind `on-disk | harvestable | blocked(gate) | impossible`. `social_velocity` refuses to invent a curve from one reading: *R0 is a point with an unobserved gap before it, not zero growth.* A model that calls these first knows exactly how far down its knowledge goes. *Tests: `one reading → R0, "do not draw a curve"`, `every blocked row names its gate`.*

**5. Read-only, and no keys in the process.**
No tool writes. The server never holds a storage credential: attachment pulls go to an optional sidecar **you** run. Binary content is never inlined — a tool returns an absolute **path** and Claude reads the file with its own file tool, which already understands images and PDFs. *Compose with what exists rather than re-implementing it.* *Tests: `the fixture tree is byte-identical after every tool has been called`; a hostile attachment or recording key cannot leave its directory.*

**6. Budget the context.**
One person's record can be ~100k tokens. So summaries omit the big arrays by default, every list is paginated with a hard cap, and `get_person` says outright that the timeline is a separate call.

## One substrate, five roles

The point of one substrate is that a single question does not need a different tool per team.

| Role | Question | Tool path |
|---|---|---|
| **Owner** | *Who paid and never heard back from the team? Where is the practice leaking?* | `get_overview` → `search_people(facets:{has:["دفع"], lacks:["ردّ من الفريق"]})` → `get_timeline` |
| **Doctor** | *What did this patient last tell us? Did they send a lab result?* | `search_people` → `get_person` → `get_timeline(kinds:["chat"])` → `list_attachments` → `get_attachment` |
| **Support / sales** | *Which open conversations have no owner?* | `search_people(facets:{desk:["بلا مسؤول"]})` |
| **Content** | *Which topics get saved? What did the doctor actually say about X? What should we harvest next?* | `social_top` → `social_search_transcripts` → `social_next` |
| **Engineer** | *Is the number I am about to quote a real count?* | `list_facets` · `get_source` · `social_capabilities` |

Facet values are Arabic because the data is Arabic; dimension names are English. Call `list_facets` first and Claude learns the exact vocabulary before it filters.

## Worked examples

All output below is real tool output from the bundled **synthetic** fixtures — call the same tools against `fixtures/` and you get the same numbers.

### 1 · "Who paid and was never seen?"

```text
get_overview  →  bands.delivered
{ "paid": 9, "paidAndSeen": 5, "paidNeverSeen": 4, "sessionsWithRecording": 2 }
              →  bands.waiting
{ "awaitingSupport": 3, "withUnreadMessages": 4, "openThreadsWithoutOwner": 3 }
```

One call orients Claude on the whole population. The overview also carries a `cannotSay` list — what this data structurally cannot tell you (clinical outcomes, *why* someone left) — so the first answer already arrives with its own caveats.

### 2 · "Has anyone said they stopped their medication?" — and prove it

```text
search_messages("وقفت الدوا")
{ "returned": 1, "truncated": false,
  "hits": [ { "personKey": "9665000000002", "kind": "chat",
              "snippet": "وقفت الدوا من امبارح وحاسة بتحسن",
              "ref": "000000000000000000005194" } ] }

get_source("000000000000000000005194")
{ "personKey": "9665000000002",
  "event": { "kind": "chat", "direction": "in", "ts": "2025-03-04T10:00:00.000Z" } }
```

The hit is a *floor* (see rule 2), the `ref` opens the original event, and the person key lets a human — a doctor — take it from there.

### 3 · "What should we collect next, and why?"

```text
social_next
{ "id": "youtube.comments",    "value": 3, "effort": 1, "rank": 3,    "status": "harvestable" }
{ "id": "tiktok.comments",     "value": 5, "effort": 3, "rank": 1.67, "status": "blocked", "gate": "G1" }
{ "id": "tiktok.demographics", "value": 3, "effort": 3, "rank": 1,    "status": "blocked", "gate": "api-key" }
```

`rank = value ÷ effort`. Work that needs no permission comes first; blocked rows name the exact gate that would unblock them. The planner turns "what don't we know?" into a to-do list a person or a scheduled agent can act on.

## Tool reference

### `sehawafeya-360` — people (9)

| Tool | Use it to | Notes |
|---|---|---|
| `get_overview` | Orient on the whole population | Four bands: who is waiting now · who these people are · what was delivered after payment · what the data cannot say. **Read first.** |
| `list_facets` | Learn the exact filter vocabulary | Values are Arabic and come from the data, with live counts. |
| `search_people` | Find people by name / phone digits and composed facets | Facets AND together; values inside one facet OR. Paginated. |
| `get_person` | Read one person's record | Identity, milestones, consultings, desk state. **Excludes** events and attachments. |
| `get_timeline` | Read the whole merged story | Filter by `kinds`, `since`, `until`; paginated with an honest `hasMore`. |
| `search_messages` | Find a phrase across every conversation | Literal, case-insensitive, Arabic-safe. `returned` is a floor. |
| `get_source` | Open one event by its `ref` | The transparency primitive. |
| `list_attachments` | See every image, voice note, PDF, recording | With local pull status, so you can decide what is worth pulling. |
| `get_attachment` | Resolve one attachment to a file **path** | Never returns content. Pulls through an optional sidecar. |

### `sehawafeya-social` — content (12)

| Tool | Use it to | Notes |
|---|---|---|
| `social_overview` | Orient: corpus sizes, freshness, headline findings | **Call first.** |
| `social_capabilities` | Know how deep knowledge goes per platform | Depth is *measured* from the corpus, not asserted. |
| `social_coverage` | Check whether data exists before claiming it is missing | `on-disk / harvestable / blocked(gate) / impossible`; includes rival slots. |
| `social_query` | Filter and sort the unified post corpus | By platform, kind, topic, hashtag, text, date; sort by views / saves / saveRate. Defaults to the practice's own posts. |
| `social_get_post` | Read one post in full | YouTube posts carry their spoken transcript. |
| `social_timeseries` | See reach or topic share over time | Monthly median views (mature posts only) or quarterly topic share. |
| `social_top` | Rank hashtags, hours, weekdays, durations, save-rate quintiles | Says so when a dimension was never computed. |
| `social_findings` | Read the curated findings | Each has its number, its basis and where it is argued. |
| `social_search_transcripts` | Search what the doctor *says*, not what the tags say | Literal, Arabic-safe. |
| `social_velocity` | See how a post's numbers moved over time | R0 = one reading = a point, never a curve. |
| `social_next` | Get a ranked list of what to collect next | `value ÷ effort`, each row with its gate. |
| `social_refresh_status` | Check freshness before trusting a number | File ages and the recorded refresh recipe. |

## Try it in 60 seconds

Requirements: **Node 20+** and **[ripgrep](https://github.com/BurntSushi/ripgrep)** (`rg`) on your `PATH`.

```bash
git clone https://github.com/kariemSeiam/sehawafeya-mcp.git
cd sehawafeya-mcp
npm install
npm test          # starts both servers as real MCP subprocesses and calls every tool
```

Register them with Claude Code (they point at the synthetic fixtures until you say otherwise):

```bash
claude mcp add sehawafeya-360    -- node "$PWD/servers/client-360/server.mjs"
claude mcp add sehawafeya-social -- node "$PWD/servers/content/server.mjs"
```

Restart the session, then ask in Arabic or English:

- *"Who paid and never got a session?"*
- *"Search every conversation for «وقفت الدوا» and show me where each one came from."*
- *"Which topics get saved most on TikTok, and what should we collect next?"*

A ready-made config is in [`examples/claude-code.mcp.json`](examples/claude-code.mcp.json).

## Bring your own data

| Variable | Server | Meaning |
|---|---|---|
| `SEHAWAFEYA_360_DATA` | 360 | Directory holding `person/` and `attachment-index.json` |
| `ATTACHMENTS_DIR` · `INBOX_MEDIA_DIR` · `RECORDINGS_DIR` | 360 | Where chat attachments, inbox media and recordings live on disk |
| `ATTACHMENT_SIDECAR_URL` | 360 | Optional. `POST {url}/fetch` pulls a missing attachment from object storage |
| `SEHAWAFEYA_CONTENT_DATA` | social | Directory holding `items.jsonl`, `stats.json`, `findings.json`, `registry.json`, `observations.jsonl` |
| `TRANSCRIPTS_DIR` | social | Directory of `<video-id>.json` files with a `transcript_text` field |

The exact shape of every file — and the invariants the servers rely on — is in [`docs/data-contract.md`](docs/data-contract.md). The fixture generator ([`scripts/make-fixtures.mjs`](scripts/make-fixtures.mjs)) is the executable version of that contract: if your build step produces what the generator produces, the servers work.

## Privacy and safety

- **This repository contains no real data.** Every person, phone-shaped key, message, post and number under `fixtures/` is invented, and `scripts/make-fixtures.mjs` regenerates all of it. The phone-shaped keys are invalid for their country by construction — Egyptian keys have a `0` right after `+20`, which no real number does, and the Saudi, Emirati and Moroccan keys are one digit longer than a real number.
- **`/data/` and `/out/` are git-ignored** so real exports cannot be committed by accident.
- **If you point `sehawafeya-360` at real conversations, you are handling health-related personal data.** Keep it on a machine you control; it speaks stdio only and opens no network port. Do not paste raw results into tickets, chats or public issues. Search by phone digits exists because support needs it — treat that capability accordingly.
- **The servers hold no secrets.** Attachment pulls are delegated to a sidecar you run and secure yourself.
- **Keys from the data cannot escape their directory.** Attachment and recording keys are resolved inside their configured folder and refused otherwise.

## Limits, stated plainly

- **No write layer.** Annotating a person or closing a thread is a deliberate later phase, not an oversight.
- **No audio transcription.** `get_attachment` makes a voice note *retrievable*, not *read*.
- **Facebook and Instagram depth is shallower** than YouTube and TikTok in the demo registry, and comments / demographics are gated. `social_capabilities` says so instead of guessing.
- **Search needs ripgrep** and reads the JSONL corpus directly. That is fast at the size of a practice and deliberately index-free; it is not a substitute for a search engine at a very different scale.
- **stdio only.** No HTTP transport, no auth layer — which is precisely why real data should stay local.

## Repository map

```text
sehawafeya-mcp/
├── README.md                       you are here
├── servers/
│   ├── client-360/server.mjs       sehawafeya-360 — people (9 tools)
│   └── content/server.mjs          sehawafeya-social — content (12 tools)
├── fixtures/                       synthetic demo data (generated, committed)
│   ├── client-360/                 12 invented people, 63 events, 1 image, 1 placeholder recording
│   └── content/                    48 invented posts, 14 transcripts, stats, findings, registry
├── scripts/
│   ├── make-fixtures.mjs           regenerates fixtures/ deterministically
│   └── smoke.mjs                   the end-to-end check behind `npm test`
├── docs/
│   ├── data-contract.md            the file shapes the servers expect
│   └── design-notes.md             the traps this design avoids, and why
└── examples/claude-code.mcp.json   registration snippet
```

---

Built by **Kariem Seiam** for **Seha We Afya (صحة وعافية)**. No license is granted yet: the source is public so the work can be read and reviewed.
