// sehawafeya-social — Content MCP server. Read-only.
//
// ─────────────────────────────────────────────────────────────────────────────
//  Sibling of sehawafeya-360 (the hub over PEOPLE). This one is the hub over CONTENT:
//  every post the business published, one schema across platforms, with the stats,
//  the findings, and — critically — the registry that says per platform × data-kind
//  what is on disk, what is harvestable, and what is blocked behind which gate. An
//  LLM using this server knows not just the numbers but the exact boundary of its
//  own knowledge.
//
//  Layers served (built by your own pipeline; this process never reads raw harvests):
//    L1 items.jsonl · L2 stats.json · L3 findings.json · registry.json
//
//  Safety: read-only, no network, no credentials. Transcript search shells out to rg
//  with --no-ignore (data directories are usually gitignored — same trap the 360
//  server documents).
//
//  Configuration (environment):
//    SEHAWAFEYA_CONTENT_DATA   directory holding items.jsonl, stats.json, findings.json,
//                              registry.json, observations.jsonl
//                              (default: ../../fixtures/content — synthetic demo data)
//    TRANSCRIPTS_DIR           directory of <video-id>.json files with a transcript_text
//                              field                        (default: <data>/transcripts)
//
//  A newly registered server is only picked up on the next client session start.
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
const DATA = path.resolve(process.env.SEHAWAFEYA_CONTENT_DATA || path.join(HERE, '..', '..', 'fixtures', 'content'));
const TRANSCRIPTS = path.resolve(process.env.TRANSCRIPTS_DIR || path.join(DATA, 'transcripts'));

const readJson = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fb; } };
let ITEMS = [], STATS = {}, FINDINGS = {}, REGISTRY = {};
function load() {
  ITEMS = fs.readFileSync(path.join(DATA, 'items.jsonl'), 'utf8').split('\n')
    .filter(Boolean).map((l) => JSON.parse(l));
  STATS = readJson(path.join(DATA, 'stats.json'), {});
  FINDINGS = readJson(path.join(DATA, 'findings.json'), { findings: [] });
  REGISTRY = readJson(path.join(DATA, 'registry.json'), {});
  console.error(`[sehawafeya-social] ${ITEMS.length.toLocaleString()} items loaded (built ${STATS.builtAt}) from ${DATA}`);
}
load();

const server = new McpServer({ name: 'sehawafeya-social', version: '1.0.0' });
const J = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 1) }] });
const slim = (i) => ({
  platform: i.platform, id: i.id, owner: i.owner, ts: i.ts, kind: i.kind, dur: i.dur,
  title: i.title, metrics: i.metrics, topics: i.topics,
  hashtags: i.hashtags.slice(0, 8), url: i.url,
});
// one place that registers a tool, so every tool below reads as: name, what it is for, inputs, handler
const tool = (name, description, inputSchema, handler) =>
  server.registerTool(name, { description, inputSchema }, handler);

tool('social_overview',
  'Engine status + corpus sizes + freshness + the headline findings. Call first.',
  {},
  async () => J({
    builtAt: STATS.builtAt,
    corpus: Object.fromEntries(Object.entries(STATS.platforms || {}).map(([p, s]) => [p, s.corpus])),
    reachBasis: Object.fromEntries(Object.entries(STATS.platforms || {}).map(([p, s]) => [p, s.reachBasis])),
    headlines: (FINDINGS.findings || []).slice(0, 8).map((f) => `${f.ar} — ${f.value}`),
    layers: 'L1 items (social_query/social_get_post) · L2 stats (social_timeseries/social_top) · L3 findings (social_findings) · registry (social_coverage) · resolution (social_velocity)',
  }));

tool('social_coverage',
  'The awareness layer: per platform × data-kind → on-disk | harvestable | blocked(gate) | impossible. THE tool to consult before claiming any social data exists or is missing. Includes competitor slots (same adapters, different handle).',
  { platform: z.string().optional().describe('brand platform key or "competitors"') },
  async ({ platform }) => {
    if (platform === 'competitors') return J(REGISTRY.competitors);
    if (platform) return J({ gates: REGISTRY.gates, [platform]: REGISTRY.brand?.[platform] ?? 'unknown platform' });
    return J(REGISTRY);
  });

tool('social_query',
  'Filter/sort the unified post corpus (one schema across platforms). Paginated slim rows; use social_get_post for a full record.',
  {
    owner: z.string().optional().describe('"ours" (default — every other filter/finding in this engine assumes this scope), a competitor key (e.g. "rival-a"), or "all" for both. Rivals sit at depth 2: title + aggregate metrics only, no topics-from-transcript, no saves/comments.'),
    platform: z.enum(['youtube', 'tiktok', 'facebook', 'instagram']).optional(),
    kind: z.enum(['short', 'video', 'live']).optional(),
    topic: z.string().optional().describe('Arabic topic tag, e.g. "الكبد" — see social_timeseries(series:"topics")'),
    hashtag: z.string().optional().describe('without the #'),
    text: z.string().optional().describe('literal substring over title'),
    since: z.string().optional().describe('ISO date'),
    until: z.string().optional(),
    sort: z.enum(['views', 'saves', 'date', 'saveRate']).default('date'),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).default(0),
  },
  async ({ owner, platform, kind, topic, hashtag, text, since, until, sort, limit, offset }) => {
    let r = ITEMS;
    r = owner === 'all' ? r : r.filter((i) => i.owner === (owner || 'ours'));
    if (platform) r = r.filter((i) => i.platform === platform);
    if (kind) r = r.filter((i) => i.kind === kind);
    if (topic) r = r.filter((i) => i.topics.includes(topic));
    if (hashtag) r = r.filter((i) => i.hashtags.includes(hashtag.replace(/^#/, '')));
    if (text) r = r.filter((i) => (i.title || '').includes(text));
    if (since) { const t = Date.parse(since) / 1000; r = r.filter((i) => i.ts >= t); }
    if (until) { const t = Date.parse(until) / 1000; r = r.filter((i) => i.ts < t); }
    if (sort === 'views') r = [...r].sort((a, b) => (b.metrics.views || 0) - (a.metrics.views || 0));
    if (sort === 'saves') r = [...r].sort((a, b) => (b.metrics.saves || 0) - (a.metrics.saves || 0));
    if (sort === 'saveRate') r = [...r].filter((i) => i.metrics.views >= 500 && i.metrics.saves != null)
      .sort((a, b) => b.metrics.saves / b.metrics.views - a.metrics.saves / a.metrics.views);
    return J({ total: r.length, offset, rows: r.slice(offset, offset + limit).map(slim) });
  });

tool('social_get_post',
  'Full record for one post. For YouTube includes the spoken transcript when it exists.',
  { platform: z.enum(['youtube', 'tiktok', 'facebook', 'instagram']), id: z.string() },
  async ({ platform, id }) => {
    const i = ITEMS.find((x) => x.platform === platform && x.id === id);
    if (!i) return J({ error: 'not found' });
    const full = { ...i };
    if (platform === 'youtube' && /^[\w-]+$/.test(id)) {
      const v = readJson(path.join(TRANSCRIPTS, id + '.json'), {});
      full.transcript = v.transcript_text || null;
    }
    return J(full);
  });

tool('social_timeseries',
  'Monthly median-views series (mature items only — every month had enough days to accumulate) or quarterly topic-share series.',
  {
    platform: z.enum(['youtube', 'tiktok']),
    series: z.enum(['reach', 'topics']).default('reach'),
  },
  async ({ platform, series }) => {
    const s = STATS.platforms?.[platform];
    if (!s) return J({ error: 'unknown platform' });
    if (series === 'topics') return J({ basis: 'all items with timestamp; share = % of items mentioning topic', quarters: s.topicShareByQuarter });
    return J({ basis: s.reachBasis, globalMedian: s.medianViews, months: s.monthlyMedian });
  });

tool('social_top',
  'Ranked tables from the stats layer: hashtags, publish hour, day-of-week, duration bands, save-rate quintiles, audio, reply-format.',
  {
    platform: z.enum(['youtube', 'tiktok']),
    dimension: z.enum(['hashtag', 'hour', 'dow', 'duration', 'saveRate', 'audio', 'replyFormat']),
  },
  async ({ platform, dimension }) => {
    const s = STATS.platforms?.[platform];
    if (!s) return J({ error: 'unknown platform' });
    const map = {
      hashtag: s.hashtags, hour: s.hourMedian, dow: s.dowMedian,
      duration: s.durationBands, saveRate: s.saveRateQuintiles,
      audio: s.audio, replyFormat: s.replyFormat,
    };
    const v = map[dimension];
    return J(v ?? { error: `${dimension} not computed for ${platform}` });
  });

tool('social_findings',
  'L3: curated findings, each with its number, its basis, and the doc that argues it. Optional literal filter over Arabic/English text.',
  { query: z.string().optional() },
  async ({ query }) => {
    let f = FINDINGS.findings || [];
    if (query) f = f.filter((x) => JSON.stringify(x).includes(query));
    return J({ updatedAt: FINDINGS.updatedAt, findings: f });
  });

tool('social_search_transcripts',
  'Literal full-text search across the YouTube spoken transcripts (what the doctor actually SAYS, not tags). Arabic-safe.',
  { query: z.string().min(2), limit: z.number().int().min(1).max(50).default(20) },
  async ({ query, limit }) => {
    try {
      const { stdout } = await execFileP('rg', ['-l', '--no-ignore', '-F', '--', query, TRANSCRIPTS], { maxBuffer: 8 * 1024 * 1024 });
      const ids = stdout.split('\n').filter(Boolean).map((p) => path.basename(p, '.json'));
      const rows = ids.map((id) => ITEMS.find((i) => i.platform === 'youtube' && i.id === id))
        .filter(Boolean).sort((a, b) => (b.metrics.views || 0) - (a.metrics.views || 0));
      return J({ matches: rows.length, rows: rows.slice(0, limit).map(slim) });
    } catch (e) {
      // rg exits 1 (not an error) when nothing matches
      return J({ matches: 0, note: e.code === 1 ? 'no hits' : 'no hits (or rg unavailable)' });
    }
  });

tool('social_capabilities',
  'THE self-describing protocol map. Returns the depth ladder (0 none → 6 audience) and, per platform, the deepest rung MEASURED from the actual corpus (not asserted) plus the evidence counts that prove it. An LLM calls this to know precisely how far down its knowledge goes on each platform before answering. This is the honest boundary of what this engine can know.',
  {},
  async () => J({
    depthLadder: REGISTRY.depthLadder,
    measured: REGISTRY.measured,
    reading: 'depth = deepest rung with real data present in L1 items, per platform — see measured.<platform>.depth and .evidence for what proves it. Everything above a platform\'s depth is where the gates in social_coverage apply.',
  }));

tool('social_velocity',
  'The resolution axis — how finely in TIME a post is known, orthogonal to depth (what is known). Returns the observation series for one post from observations.jsonl (append-only, one row per harvest run, never fabricated) — or, with no id, the platform-level resolution: R0 one reading ever seen, R1 two-or-more distinct harvest times. At R0 there is exactly one point and NO curve — render it as a point with an unobserved gap before it, never an interpolated line.',
  { platform: z.enum(['youtube', 'tiktok']).optional(), id: z.string().optional() },
  async ({ platform, id }) => {
    const obsPath = path.join(DATA, 'observations.jsonl');
    const rows = fs.existsSync(obsPath)
      ? fs.readFileSync(obsPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
      : [];
    if (id) {
      const series = rows.filter((r) => r.id === id && (!platform || r.platform === platform))
        .sort((a, b) => a.observedAt.localeCompare(b.observedAt));
      return J({
        id, observations: series.length, series,
        reading: series.length <= 1
          ? 'R0 — one reading. Do not draw a curve; the span before it is unobserved, not zero-growth.'
          : `R1 — ${series.length} readings. A step series through these points is honest; anything smoother implies sub-observation knowledge that was never captured.`,
      });
    }
    const byPlat = {};
    for (const p of ['youtube', 'tiktok', 'facebook', 'instagram']) {
      if (platform && p !== platform) continue;
      byPlat[p] = REGISTRY.measured?.[p]
        ? { resolution: REGISTRY.measured[p].resolution, key: REGISTRY.measured[p].key, observationRuns: REGISTRY.measured[p].observationRuns }
        : { resolution: null, key: null, observationRuns: 0 };
    }
    return J({ resolutionLadder: REGISTRY.resolutionLadder, measured: byPlat });
  });

tool('social_next',
  'The planner: turns the registry into a ranked action list — every blocked/harvestable data-kind scored by value ÷ effort, each with the exact gate that unblocks it. What to collect next, and why. Feeds an agentic cron or a human.',
  { platform: z.string().optional() },
  async ({ platform }) => {
    const brand = REGISTRY.brand || {};
    const plan = [];
    // value: rough analytic worth (1-5), overridable per registry. effort: 1 re-run, 3 gated.
    // rank = value / effort. on-disk needs nothing; impossible is never proposed.
    const VALUE = REGISTRY.value || {};
    const EFFORT = { 'on-disk': 0, harvestable: 1, blocked: 3, impossible: 9 };
    for (const [plat, kinds] of Object.entries(brand)) {
      if (platform && plat !== platform) continue;
      for (const [kind, cell] of Object.entries(kinds)) {
        if (typeof cell !== 'object' || !cell.status || cell.status === 'on-disk') continue;
        const id = `${plat}.${kind}`;
        const val = VALUE[id] ?? 2;
        const eff = EFFORT[cell.status] ?? 3;
        if (eff === 0 || eff === 9) continue;
        plan.push({
          id, value: val, effort: eff, rank: +(val / eff).toFixed(2),
          status: cell.status, gate: cell.gate ? { id: cell.gate, what: REGISTRY.gates?.[cell.gate] } : null,
          note: cell.note || null,
        });
      }
    }
    plan.sort((a, b) => b.rank - a.rank);
    return J({
      reading: 'rank = value ÷ effort. harvestable (effort 1) with high value tops the list — do those first, they need no permission. blocked rows wait on their gate.',
      plan,
      topPick: plan[0] || null,
    });
  });

tool('social_refresh_status',
  'Freshness of every data file the engine serves, plus the refresh recipe the registry records. What a cron (or a human) checks before trusting a number.',
  {},
  async () => {
    const age = (p) => { try { const st = fs.statSync(p); return { exists: true, ageDays: +((Date.now() - st.mtimeMs) / 86400000).toFixed(1) }; } catch { return { exists: false }; } };
    return J({
      engineBuiltAt: STATS.builtAt,
      sources: Object.fromEntries(
        ['items.jsonl', 'stats.json', 'findings.json', 'registry.json', 'observations.jsonl']
          .map((f) => [f, age(path.join(DATA, f))])
      ),
      refresh: REGISTRY.refresh ?? 'no refresh recipe recorded in registry.json',
    });
  });

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[sehawafeya-social] MCP server ready · 12 tools · read-only');
