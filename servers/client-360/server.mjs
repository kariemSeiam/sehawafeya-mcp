// sehawafeya-360 — Client 360 MCP server. Read-only.
//
// ─────────────────────────────────────────────────────────────────────────────
//  WHAT THIS IS
//
//  A local, stdio MCP server over a person-keyed substrate: one merged record per
//  person, built from every system that knows something about them (WhatsApp / FB /
//  IG direct messages, in-app chat, payments, sessions, recordings, complaints,
//  status changes). It gives Claude structured access — search, read a full
//  timeline, full-text search across every conversation, pull an attachment on
//  demand — instead of a browser UI or a grep over JSON.
//
//  SAFETY CONTRACT
//
//  * Read-only. No tool writes anywhere. A write / annotate layer is a deliberate
//    later phase, not an oversight.
//  * Holds no storage credentials. Attachment pulls are a POST to an optional
//    sidecar you run yourself (ATTACHMENT_SIDECAR_URL). This process never sees a
//    key to the object store.
//  * Binary content (images, PDFs, recordings) is never inlined as base64 in a tool
//    result. A tool guarantees the file exists on disk and returns its absolute
//    path; the client reads it with its own file tool, which already handles images
//    and PDFs natively. Composing with an existing capability beats reimplementing
//    PDF / image parsing inside an MCP server.
//  * Full-text search shells out to ripgrep over person/case/*.jsonl — one line per
//    event, personKey on every line. No index to build, nothing to go stale. Both rg
//    call sites MUST pass --no-ignore: data directories are usually gitignored and
//    rg honours gitignore by default, so without the flag every search returns a
//    clean, convincing zero instead of an error.
//  * Every list / search tool is paginated and every summary tool omits the large
//    arrays by default. One person's record can be ~100k tokens; returning a few
//    unfiltered would blow a context on their own.
//
//  Configuration (environment):
//    SEHAWAFEYA_360_DATA     directory holding person/ and attachment-index.json
//                            (default: ../../fixtures/client-360 — synthetic demo data)
//    ATTACHMENTS_DIR         where pulled chat attachments land   (default: <data>/attachments)
//    INBOX_MEDIA_DIR         where pulled inbox media lands       (default: <data>/inbox-media)
//    RECORDINGS_DIR          where session recordings live        (default: <data>/recordings-media)
//    ATTACHMENT_SIDECAR_URL  optional; POST {url}/fetch pulls a missing attachment
//
//  Start (manual):  node server.mjs        (a newly registered server is only picked
//  up on the next client session start — restart after registering or editing it)
// ─────────────────────────────────────────────────────────────────────────────
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileP = promisify(execFile);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(process.env.SEHAWAFEYA_360_DATA || path.join(HERE, '..', '..', 'fixtures', 'client-360'));
const PERSON_DIR = path.join(DATA, 'person');
const CASE_DIR = path.join(PERSON_DIR, 'case');
const ATTACHMENT_INDEX = path.join(DATA, 'attachment-index.json');
const ATTACHMENTS_DIR = path.resolve(process.env.ATTACHMENTS_DIR || path.join(DATA, 'attachments'));
const INBOX_MEDIA_DIR = path.resolve(process.env.INBOX_MEDIA_DIR || path.join(DATA, 'inbox-media'));
const RECORDINGS_DIR = path.resolve(process.env.RECORDINGS_DIR || path.join(DATA, 'recordings-media'));
const SIDECAR = (process.env.ATTACHMENT_SIDECAR_URL || '').replace(/\/$/, '');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const tryJson = (p, fallback) => { try { return readJson(p); } catch { return fallback; } };

// ── the index: loaded once, kept in memory. A slim projection of every person (no
// events, no attachment arrays). ──
let INDEX = [];
let BY_KEY = new Map();
function loadIndex() {
  INDEX = readJson(path.join(PERSON_DIR, 'index.json'));
  BY_KEY = new Map(INDEX.map((p) => [p.key, p]));
  console.error(`[sehawafeya-360] index loaded: ${INDEX.length.toLocaleString()} people from ${DATA}`);
}
loadIndex();

// person/ also holds build artifacts that are not people — index.json, overview.json,
// cohort.json. They resolve as a "key" and then blow up downstream on the arrays every
// person record is assumed to have, so exclude them by name and require the person
// shape before returning a record.
const NOT_PEOPLE = new Set(['index', 'overview', 'cohort', 'attachment-index']);

function personPath(key) {
  if (!key || NOT_PEOPLE.has(key) || key.includes('/') || key.includes('..')) return null;
  const p = path.join(PERSON_DIR, key + '.json');
  return fs.existsSync(p) ? p : null;
}
function loadPerson(key) {
  const p = personPath(key);
  if (!p) return null;
  let rec;
  try { rec = readJson(p); } catch { return null; }
  if (!rec || typeof rec !== 'object' || !Array.isArray(rec.events)) return null;
  if (!Array.isArray(rec.attachments)) rec.attachments = [];
  return rec;
}

// ── facets: the same dimensions a Client 360 filter bar composes, mirrored here so
// search_people and list_facets agree with what a person sees on screen. Values are
// Arabic because the data is Arabic; dimension names are English. ──
const RES_AR = { bridged: 'مرتبط بالنظامين', 'app-only': 'التطبيق فقط', 'wa-lead': 'واتساب فقط' };
const FACETS = {
  resolution: (p) => (p.resolution ? [RES_AR[p.resolution] || p.resolution] : []),
  arc: (p) => (p.arc ? [p.arc === 'returning' ? 'عائد' : 'جديد'] : []),
  country: (p) => (p.country ? [p.country] : []),
  gender: (p) => (p.gender ? [p.gender] : []),
  lifecycle: (p) => (p.lifecycle ? [p.lifecycle] : []),
  tags: (p) => p.tags || [],
  has: (p) => {
    const out = [];
    const a = p.attByType || {}, c = p.counts || {};
    if (a.audio) out.push('صوت');
    if (a.image) out.push('صور');
    if (a.pdf) out.push('PDF');
    if (c.recordings) out.push('تسجيلات');
    if (p.consultingCount) out.push('استشارة');
    if (c.payments) out.push('دفع');
    if (c.complaints) out.push('شكوى');
    return out;
  },
  lacks: (p) => {
    const out = [];
    const a = p.attByType || {}, c = p.counts || {};
    if (!a.audio) out.push('صوت');
    if (!c.recordings) out.push('تسجيلات');
    if (p.consultingCount && !c.chatOut) out.push('ردّ من الفريق');
    if (!c.payments) out.push('دفع');
    return out;
  },
  desk: (p) => {
    const d = p.desk || {}, out = [];
    if (d.unread) out.push('غير مقروء');
    if (d.openThreads) out.push('محادثة مفتوحة');
    if (d.aiActive) out.push('البوت شغّال');
    if (d.readyForSupport) out.push('بانتظار الدعم');
    if (!d.owners?.length && d.openThreads) out.push('بلا مسؤول');
    return out;
  },
  owner: (p) => p.desk?.owners || [],
};

function matchesFacets(p, facets) {
  for (const [name, wanted] of Object.entries(facets || {})) {
    const fn = FACETS[name];
    if (!fn || !wanted || !wanted.length) continue;
    const vals = fn(p);
    if (!wanted.some((w) => vals.includes(w))) return false;
  }
  return true;
}

function matchesQuery(p, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  const digits = needle.replace(/\D/g, '');
  return (
    (p.name || '').toLowerCase().includes(needle) ||
    (digits.length >= 3 && p.key.includes(digits))
  );
}

// ── a summary shape for get_person: everything except the two arrays that make a
// record big (events, attachments). get_timeline / list_attachments cover those. ──
function personSummary(full) {
  const { events, attachments, ...rest } = full;
  const evs = Array.isArray(events) ? events : [];
  return {
    ...rest,
    eventCount: evs.length,
    eventKinds: evs.reduce((m, e) => ((m[e.kind] = (m[e.kind] || 0) + 1), m), {}),
    attachmentCount: Array.isArray(attachments) ? attachments.length : 0,
  };
}

const text = (s) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 2) }] });
const errorText = (s) => ({ content: [{ type: 'text', text: `Error: ${s}` }], isError: true });

// ─────────────────────────────────────────────────────────────────────────────
const server = new McpServer({ name: 'sehawafeya-360', version: '1.0.0' });

server.registerTool(
  'search_people',
  {
    title: 'Search Client 360 people',
    description:
      'Search the Client 360 population by free-text (name or phone digits) and/or composed facets — the same ' +
      'filter system as the Client 360 UI. Facets AND together; values within one facet OR together. Call list_facets first ' +
      'if you do not already know the exact Arabic facet values (they are not English enum strings). Returns a paginated, ' +
      'summary row per person — call get_person for the full record of any hit.',
    inputSchema: {
      query: z.string().optional().describe('Substring match on name, or 3+ digits of a phone number'),
      facets: z
        .record(z.string(), z.array(z.string()))
        .optional()
        .describe(
          'e.g. {"country":["MA","DZ"],"has":["تسجيلات"],"desk":["بانتظار الدعم"]}. Dimensions: ' +
            Object.keys(FACETS).join(', ')
        ),
      limit: z.number().int().min(1).max(200).default(25),
      offset: z.number().int().min(0).default(0),
    },
  },
  async ({ query, facets, limit, offset }) => {
    try {
      const hits = INDEX.filter((p) => matchesQuery(p, query) && matchesFacets(p, facets));
      const page = hits.slice(offset, offset + limit).map((p) => ({
        key: p.key,
        name: p.name,
        country: p.country,
        gender: p.gender,
        resolution: p.resolution,
        arc: p.arc,
        consultingCount: p.consultingCount,
        events: p.counts?.events,
        recordings: p.counts?.recordings,
        complaints: p.counts?.complaints,
        desk: p.desk,
      }));
      return text({ total: hits.length, offset, limit, returned: page.length, people: page });
    } catch (e) {
      return errorText(e.message);
    }
  }
);

server.registerTool(
  'list_facets',
  {
    title: 'List Client 360 facet dimensions and values',
    description:
      'Returns every filter dimension search_people accepts, with its top values and live counts over the full population. ' +
      'Call this before search_people if you do not already know the exact Arabic strings the data uses — the ' +
      'dimension names are English but every value is Arabic, drawn from the real data (lifecycle stages, tags, countries).',
    inputSchema: { dimension: z.string().optional().describe('Return only this one dimension, e.g. "country"') },
  },
  async ({ dimension }) => {
    const dims = dimension ? [dimension] : Object.keys(FACETS);
    const out = {};
    for (const d of dims) {
      const fn = FACETS[d];
      if (!fn) continue;
      const counts = new Map();
      for (const p of INDEX) for (const v of fn(p)) counts.set(v, (counts.get(v) || 0) + 1);
      out[d] = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([value, count]) => ({ value, count }));
    }
    return text(out);
  }
);

server.registerTool(
  'get_overview',
  {
    title: 'Get the Client 360 four-band overview',
    description:
      "The hub's own home-page numbers: who is waiting for a human now, who these people are, what was actually delivered " +
      'after payment, and what this data structurally cannot say. Computed at build time — cheap, always fresh as of the ' +
      'last rebuild. Read this before broad questions about the population; it is the fastest way to get oriented.',
    inputSchema: {},
  },
  async () => text(tryJson(path.join(PERSON_DIR, 'overview.json'), {}))
);

server.registerTool(
  'get_person',
  {
    title: 'Get one person’s full Client 360 record',
    description:
      'The complete record for one person — identity, milestones, consultings (each with its own message/session/recording ' +
      'counts), desk state (unread, open threads, awaiting-support), attachments summary, intake answers. Does NOT include ' +
      'the raw events array or attachment list (a person can carry up to ~100k tokens of events) — call get_timeline for the ' +
      'conversation and list_attachments for media. Key is the phone-derived id from search_people, e.g. "20000000001".',
    inputSchema: { key: z.string().describe('The person key from search_people') },
  },
  async ({ key }) => {
    try {
      const full = loadPerson(key);
      if (!full) return errorText(`no person at key "${key}"`);
      return text(personSummary(full));
    } catch (e) {
      return errorText(`could not read person "${key}": ${e.message}`);
    }
  }
);

const EVENT_KINDS = [
  'dm', 'chat', 'complaint', 'recording', 'session', 'payment',
  'status_log', 'push', 'sms', 'intake', 'account_created', 'consulting_created',
];

server.registerTool(
  'get_timeline',
  {
    title: 'Read a person’s full merged timeline',
    description:
      'The complete event stream for one person, chronological, merging both databases (WhatsApp/FB/IG DMs and in-app chat, ' +
      'plus payments, sessions, recordings, complaints, status changes) into one story. This IS "read the full chat" — page ' +
      'through with limit/offset, or filter kinds to ["dm","chat"] for just messages, or ["complaint"] for just complaints. ' +
      'Each event carries { kind, direction, actorRole, ts, source, ref, payload }; payload.text/body is the verbatim words ' +
      'where the event has any (chat, dm, complaint). Attachments referenced in an event (payload.att.key or payload.key) ' +
      'can be pulled with get_attachment using this same personKey and the event’s ref.',
    inputSchema: {
      key: z.string().describe('The person key'),
      kinds: z.array(z.enum(EVENT_KINDS)).optional().describe('Restrict to these event kinds; omit for everything'),
      since: z.string().optional().describe('ISO date — only events at or after this'),
      until: z.string().optional().describe('ISO date — only events before this'),
      limit: z.number().int().min(1).max(500).default(150),
      offset: z.number().int().min(0).default(0),
    },
  },
  async ({ key, kinds, since, until, limit, offset }) => {
    try {
      const full = loadPerson(key);
      if (!full) return errorText(`no person at key "${key}"`);
      let events = full.events;
      if (kinds?.length) events = events.filter((e) => kinds.includes(e.kind));
      if (since) events = events.filter((e) => e.ts && e.ts >= since);
      if (until) events = events.filter((e) => e.ts && e.ts < until);
      const page = events.slice(offset, offset + limit);
      return text({
        personKey: key, name: full.name,
        total: events.length, offset, limit, returned: page.length,
        hasMore: offset + page.length < events.length,
        events: page,
      });
    } catch (e) {
      return errorText(`could not read timeline for "${key}": ${e.message}`);
    }
  }
);

server.registerTool(
  'search_messages',
  {
    title: 'Full-text search across every conversation',
    description:
      'Ripgrep-backed literal search across every person’s complete event stream (person/case/*.jsonl — one JSON line ' +
      'per event, one file per person). Use this to find every mention of a symptom, medication, complaint ' +
      'pattern, or safety phrase across the whole population — e.g. "وقفت الدوا" ' +
      '(stopped the medication) or "رفضت العلاج" (refused treatment). ' +
      'Literal substring match, case-insensitive, Arabic-safe — not a regex unless you pass one intentionally. ' +
      'Returns `returned` (hits in this response), `scannedLines` (matching LINES rg saw — not people, and inflated by ' +
      'the per-file cap below, so never quote it as a population count), `truncated` (the corpus held more than you got ' +
      '— raise limit or narrow the query) and `parseFailures`. Capped at 5 matches per person so one chatty file cannot ' +
      'drown out the population, which means `returned` is a floor on prevalence, never a population total. To count ' +
      'PEOPLE who mention something, page through with a high limit and de-duplicate on personKey.',
    inputSchema: {
      query: z.string().min(2).describe('Text to search for — matched as a literal fixed string'),
      limit: z.number().int().min(1).max(200).default(50),
    },
  },
  async ({ query, limit }) => {
    try {
      // -F fixed-string (Arabic strings are not meant as regex), -i case-insensitive,
      // -m per-file cap keeps one chatty file from drowning out everyone else,
      // --no-heading + -H + --null prints "path\0json" per line.
      //
      // --no-ignore is LOAD-BEARING, not defensive: a data directory is usually
      // gitignored, and rg honours gitignore by default — without this flag it skips the
      // entire corpus, exits 1, and every query silently returns zero hits.
      //
      // --null is equally load-bearing: splitting on ":" landed inside the JSON whenever
      // the event text contained a slash — a URL, an object-store key like
      // prod/attachment/… — and those hits were dropped on parse. A NUL separator cannot
      // occur inside JSON text, so the split is exact.
      const { stdout } = await execFileP(
        'rg',
        ['-F', '-i', '-m', '5', '--no-heading', '-H', '--null', '--no-ignore', '--', query, CASE_DIR],
        { maxBuffer: 32 * 1024 * 1024 }
      );
      const allLines = stdout.split('\n').filter(Boolean);
      const lines = allLines.slice(0, limit * 3); // headroom before the cap below
      const hits = [];
      let parseFailures = 0;
      for (const line of lines) {
        const sep = line.indexOf('\0');
        if (sep < 0) { parseFailures++; continue; }
        const file = line.slice(0, sep);
        const json = line.slice(sep + 1);
        let ev;
        try { ev = JSON.parse(json); } catch { parseFailures++; continue; }
        const key = path.basename(file, '.jsonl');
        const p = BY_KEY.get(key);
        // the match can live outside payload.text — complaint titles, intake answers,
        // package names — so fall back through them before giving up on a snippet.
        const raw =
          ev.payload?.text || ev.payload?.body || ev.payload?.title ||
          (typeof ev.payload?.a === 'string' ? ev.payload.a : '') ||
          (ev.payload ? JSON.stringify(ev.payload) : '');
        const idx = raw.toLowerCase().indexOf(query.toLowerCase());
        const snippet = idx < 0 ? raw.slice(0, 140) : raw.slice(Math.max(0, idx - 50), idx + query.length + 90);
        hits.push({
          personKey: key, name: p?.name || null, kind: ev.kind, ts: ev.ts, ref: ev.ref,
          snippet: snippet.trim(),
        });
        if (hits.length >= limit) break;
      }
      // `returned` is what you got; `truncated` says the corpus held more. A bare
      // "matched: 0" was the exact shape of the silent failure above — never report a
      // count that cannot distinguish "nothing there" from "nothing reached us".
      return text({
        query, returned: hits.length,
        scannedLines: allLines.length,
        truncated: allLines.length > lines.length || hits.length >= limit,
        parseFailures,
        hits,
      });
    } catch (e) {
      // rg exits 1 (not an error) when nothing matches at all
      if (e.code === 1) return text({ query, returned: 0, scannedLines: 0, truncated: false, parseFailures: 0, hits: [] });
      return errorText(`ripgrep failed: ${e.message}`);
    }
  }
);

server.registerTool(
  'get_source',
  {
    title: 'Look up one exact event by its ref',
    description:
      'Given a ref id (from get_timeline or search_messages), find and return that exact event verbatim, with which person ' +
      'it belongs to. The transparency primitive: every fact this hub surfaces traces back to a ref you can open here.',
    inputSchema: { ref: z.string().describe('The event ref (an opaque event id or inbox message id)') },
  },
  async ({ ref }) => {
    try {
      // --no-ignore for the same reason as search_messages: without it rg skips the
      // whole gitignored corpus and this tool answers "no such ref" for every ref.
      // `--` terminates flags so a ref that begins with "-" is not read as one.
      const { stdout } = await execFileP(
        'rg',
        ['-F', '-l', '--no-ignore', '--', `"ref":"${ref}"`, CASE_DIR],
        { maxBuffer: 8 * 1024 * 1024 }
      );
      const file = stdout.split('\n').filter(Boolean)[0];
      if (!file) return errorText(`no event found with ref "${ref}"`);
      const key = path.basename(file, '.jsonl');
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      const line = lines.find((l) => l.includes(`"ref":"${ref}"`));
      if (!line) return errorText(`ref "${ref}" matched file ${key}.jsonl but no line in it parsed as that event`);
      const ev = JSON.parse(line);
      return text({ personKey: key, name: BY_KEY.get(key)?.name || null, event: ev });
    } catch (e) {
      if (e.code === 1) return errorText(`no event found with ref "${ref}"`);
      return errorText(e.message);
    }
  }
);

// ── attachments ──────────────────────────────────────────────────────────────
function attachmentIndex() {
  return new Set(tryJson(ATTACHMENT_INDEX, { keys: [] }).keys || []);
}

// a key from the data must never be able to walk out of the directory it lives in
function inside(dir, key) {
  const abs = path.resolve(dir, key);
  return abs === dir || abs.startsWith(dir + path.sep) ? abs : null;
}

server.registerTool(
  'list_attachments',
  {
    title: 'List every attachment and recording for a person',
    description:
      'Every piece of media tied to this person — chat attachments (voice/image/PDF), session recordings, and fetchable ' +
      'inbox media — with each one’s local pull status. Recordings are expected to be present locally already; ' +
      'attachments and inbox media are pulled on demand via get_attachment. Use this to decide what is worth ' +
      'pulling before calling get_attachment on each ref.',
    inputSchema: { key: z.string().describe('The person key') },
  },
  async ({ key }) => {
    try {
      const full = loadPerson(key);
      if (!full) return errorText(`no person at key "${key}"`);
      const held = attachmentIndex();
      const out = [];

      // every payload access is optional-chained: an event with a null payload is
      // rare but real, and one of them used to take the whole tool down.
      for (const e of full.events) {
        if (e.kind === 'chat' && e.payload?.att?.key) {
          out.push({
            ref: e.ref, source: 'chat', ts: e.ts, key: e.payload.att.key,
            displayType: e.payload.att.displayType, fileType: e.payload.att.fileType,
            pulled: held.has(e.payload.att.key),
          });
        } else if (e.kind === 'recording' && e.payload?.key) {
          const abs = inside(RECORDINGS_DIR, e.payload.key);
          out.push({
            ref: e.ref, source: 'recording', ts: e.ts, key: e.payload.key,
            displayType: 'video', fileType: e.payload.fileType, status: e.payload.status,
            pulled: !!abs && fs.existsSync(abs),
          });
        } else if (e.kind === 'dm' && e.payload?.media?.fetchable) {
          out.push({
            ref: e.ref, source: 'inbox', ts: e.ts, key: e.payload.media.path, url: e.payload.media.url,
            displayType: e.payload.contentType || null,
            pulled: held.has(e.payload.media.path),
          });
        }
      }
      return text({ personKey: key, count: out.length, attachments: out });
    } catch (e) {
      return errorText(`could not list attachments for "${key}": ${e.message}`);
    }
  }
);

server.registerTool(
  'get_attachment',
  {
    title: 'Resolve (pulling if needed) an attachment to a local file path',
    description:
      'Given a personKey and an event ref from get_timeline/list_attachments, resolves that event’s attachment to an ' +
      'absolute local file path — pulling it from object storage first if it is not already on disk and an attachment ' +
      'sidecar is configured (pulls are permanent and merge-safe, so pulling twice is a no-op). This tool ' +
      'never returns file content. For images and PDFs, follow up with your own Read tool on the returned path — it ' +
      'already handles both natively. For audio/video, the tool confirms the file is present at that path; there is no ' +
      'transcription step yet (a deliberate, separately-gated future phase), so treat it as "now retrievable", not "read".',
    inputSchema: {
      key: z.string().describe('The person key'),
      ref: z.string().describe('The event ref that carries the attachment (from get_timeline or list_attachments)'),
    },
  },
  async ({ key, ref }) => {
    const full = loadPerson(key);
    if (!full) return errorText(`no person at key "${key}"`);
    const ev = full.events.find((e) => e.ref === ref);
    if (!ev) return errorText(`no event with ref "${ref}" on person "${key}"`);

    // recordings: expected to be mirrored locally already, no pull needed
    if (ev.kind === 'recording' && ev.payload?.key) {
      const abs = inside(RECORDINGS_DIR, ev.payload.key);
      if (!abs) return errorText(`recording key escapes the recordings directory: ${ev.payload.key}`);
      if (!fs.existsSync(abs)) return errorText(`recording key present in the record but missing on disk: ${ev.payload.key}`);
      return text({ pulled: false, alreadyPresent: true, path: abs, sizeBytes: fs.statSync(abs).size, displayType: 'video' });
    }

    // chat attachment or fetchable inbox media
    let fetchKey = null, fetchUrl = null, displayType = null, fileType = null;
    if (ev.kind === 'chat' && ev.payload?.att?.key) {
      fetchKey = ev.payload.att.key; displayType = ev.payload.att.displayType; fileType = ev.payload.att.fileType;
    } else if (ev.kind === 'dm' && ev.payload?.media?.fetchable) {
      fetchKey = ev.payload.media.path; fetchUrl = ev.payload.media.url; displayType = ev.payload.contentType;
    } else {
      return errorText(`event ref "${ref}" (kind "${ev.kind}") carries no fetchable attachment`);
    }

    const abs = inside(fetchUrl ? INBOX_MEDIA_DIR : ATTACHMENTS_DIR, fetchKey);
    if (!abs) return errorText(`attachment key escapes its directory: ${fetchKey}`);

    // already on disk: no sidecar needed
    if (fs.existsSync(abs)) {
      return text({ pulled: false, alreadyPresent: true, path: abs, sizeBytes: fs.statSync(abs).size, displayType, fileType });
    }
    if (!SIDECAR) {
      return errorText(`"${fetchKey}" is not on disk and no attachment sidecar is configured (set ATTACHMENT_SIDECAR_URL)`);
    }

    try {
      const res = await fetch(`${SIDECAR}/fetch`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ keys: [fetchUrl ? { key: fetchKey, url: fetchUrl } : { key: fetchKey }] }),
      });
      if (!res.ok) return errorText(`sidecar responded ${res.status}`);
      const r = await res.json();
      if (r.failed?.length) return errorText(`pull failed: ${r.failed[0].error}`);
      if (!fs.existsSync(abs)) return errorText(`sidecar reported success but file is not at the expected path: ${abs}`);
      return text({
        pulled: true, alreadyPresent: false, path: abs,
        sizeBytes: fs.statSync(abs).size, displayType, fileType,
      });
    } catch (e) {
      return errorText(`could not reach the attachment sidecar at ${SIDECAR} — ${e.message}`);
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[sehawafeya-360] MCP server ready · 9 tools · read-only');
