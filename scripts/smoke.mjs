// End-to-end check: starts each server as a real MCP stdio subprocess, lists its tools, and
// calls every tool against the synthetic fixtures. Assertions compare tool output with
// ground truth computed straight from the fixture files, not with hard-coded numbers.
//
//   npm test                 (needs ripgrep: https://github.com/BurntSushi/ripgrep)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FX = path.join(ROOT, 'fixtures');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const treeHash = (dir) => {
  const h = crypto.createHash('sha256');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else h.update(path.relative(dir, p)).update(fs.readFileSync(p));
  });
  walk(dir);
  return h.digest('hex');
};
const before = treeHash(FX);

let failed = 0, passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail ? '  → ' + detail : ''}`); }
};

async function open(server, envOverride = {}) {
  const client = new Client({ name: 'smoke', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, 'servers', server, 'server.mjs')],
    env: { ...process.env, SEHAWAFEYA_360_DATA: path.join(FX, 'client-360'), SEHAWAFEYA_CONTENT_DATA: path.join(FX, 'content'), ...envOverride },
    stderr: 'ignore',
  });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const t = r.content?.[0]?.text ?? '';
    let json = null;
    try { json = JSON.parse(t); } catch { /* error text */ }
    return { isError: !!r.isError, text: t, json };
  };
  return { client, call };
}

// ───────────────────────────────── client-360 ─────────────────────────────────
console.log('\nsehawafeya-360');
{
  const { client, call } = await open('client-360');
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  check('lists 9 tools', tools.length === 9, tools.join(','));
  check('every tool has a description', (await client.listTools()).tools.every((t) => (t.description || '').length > 40));

  const index = readJson(path.join(FX, 'client-360/person/index.json'));
  const some = index.find((p) => p.counts.payments && p.counts.sessions && p.counts.chatIn) || index[0];

  const ov = await call('get_overview');
  const truth = index.filter((p) => p.counts.payments && !p.counts.sessions).length;
  check('get_overview: paid-never-seen matches the index', ov.json?.bands?.delivered?.paidNeverSeen === truth, `${ov.json?.bands?.delivered?.paidNeverSeen} vs ${truth}`);
  check('get_overview: says what the data cannot say', Array.isArray(ov.json?.bands?.cannotSay) && ov.json.bands.cannotSay.length > 0);

  const fac = await call('list_facets', { dimension: 'country' });
  check('list_facets: country counts add up', fac.json?.country?.reduce((n, c) => n + c.count, 0) === index.length);

  const all = await call('search_people', { limit: 200 });
  check('search_people: returns everyone', all.json?.total === index.length);
  const sa = await call('search_people', { facets: { country: ['SA'] } });
  check('search_people: facet filter', sa.json?.total === index.filter((p) => p.country === 'SA').length);
  const two = await call('search_people', { facets: { country: ['SA'], gender: ['أنثى'] } });
  check('search_people: facets AND together', two.json?.total === index.filter((p) => p.country === 'SA' && p.gender === 'أنثى').length);
  const byDigits = await call('search_people', { query: some.key.slice(2, 9) });
  check('search_people: finds a person by phone digits', byDigits.json?.people?.some((p) => p.key === some.key));
  const pageA = await call('search_people', { limit: 5, offset: 0 });
  const pageB = await call('search_people', { limit: 5, offset: 5 });
  check('search_people: pagination does not overlap', pageA.json.people.every((a) => !pageB.json.people.some((b) => b.key === a.key)));

  const person = await call('get_person', { key: some.key });
  check('get_person: summary carries counts, not the event array', person.json?.eventCount > 0 && !('events' in person.json));
  const missing = await call('get_person', { key: 'index' });
  check('get_person: build artifacts are not people', missing.isError);
  const traversal = await call('get_person', { key: '../index' });
  check('get_person: path traversal is refused', traversal.isError);

  const tl = await call('get_timeline', { key: some.key });
  check('get_timeline: chronological', tl.json.events.every((e, i, a) => i === 0 || a[i - 1].ts <= e.ts));
  const chatOnly = await call('get_timeline', { key: some.key, kinds: ['chat'] });
  check('get_timeline: kind filter', chatOnly.json.events.length > 0 && chatOnly.json.events.every((e) => e.kind === 'chat'));
  const paged = await call('get_timeline', { key: some.key, limit: 2 });
  check('get_timeline: hasMore is honest', paged.json.returned === 2 && paged.json.hasMore === true);
  const since = await call('get_timeline', { key: some.key, since: '2099-01-01' });
  check('get_timeline: since filter', since.json.total === 0);

  const hit = await call('search_messages', { query: 'وقفت الدوا' });
  check('search_messages: finds an Arabic phrase', hit.json?.returned >= 1 && !!hit.json.hits[0].ref, hit.text.slice(0, 120));
  check('search_messages: hit carries person + snippet', !!hit.json.hits[0].personKey && hit.json.hits[0].snippet.includes('الدوا'));
  const none = await call('search_messages', { query: 'zzzz-no-such-phrase' });
  check('search_messages: zero hits is an explicit zero, not an error', !none.isError && none.json.returned === 0 && none.json.truncated === false);
  const cap = await call('search_messages', { query: 'السلام', limit: 1 });
  check('search_messages: says when it stopped early', cap.json.returned === 1 && cap.json.truncated === true);

  const src = await call('get_source', { ref: hit.json.hits[0].ref });
  check('get_source: resolves a ref back to the exact event', src.json?.event?.ref === hit.json.hits[0].ref && src.json.personKey === hit.json.hits[0].personKey);
  const noSrc = await call('get_source', { ref: 'does-not-exist' });
  check('get_source: unknown ref is an error', noSrc.isError);

  const withAtt = index.find((p) => readJson(path.join(FX, `client-360/person/${p.key}.json`)).attachments.some((a) => a.key === 'demo/att-001.png'));
  const la = await call('list_attachments', { key: withAtt.key });
  check('list_attachments: lists media with pull status', la.json.count >= 1 && la.json.attachments.some((a) => a.key === 'demo/att-001.png' && a.pulled === true));
  const ref = la.json.attachments.find((a) => a.key === 'demo/att-001.png').ref;
  const ga = await call('get_attachment', { key: withAtt.key, ref });
  check('get_attachment: returns a path, never content', ga.json?.path && fs.existsSync(ga.json.path) && !('content' in ga.json));

  const withPdf = index.find((p) => readJson(path.join(FX, `client-360/person/${p.key}.json`)).attachments.some((a) => a.key === 'demo/att-002.pdf'));
  const pdfRef = (await call('list_attachments', { key: withPdf.key })).json.attachments.find((a) => a.key === 'demo/att-002.pdf').ref;
  const gp = await call('get_attachment', { key: withPdf.key, ref: pdfRef });
  check('get_attachment: not on disk + no sidecar → a clear error', gp.isError && /sidecar/.test(gp.text));

  await client.close();
}

// keys that arrive from the data must not be able to leave their directory
console.log('\nsehawafeya-360 · hostile keys');
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sw360-'));
  const data = path.join(tmp, 'data');
  fs.cpSync(path.join(FX, 'client-360'), data, { recursive: true });
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'outside the data directory');
  const ev = (kind, ref, payload) => ({ kind, direction: 'in', actorRole: 'patient', ts: '2025-01-01T00:00:00.000Z', source: 'app', ref, payload });
  const evil = { key: 'evil01', name: 'evil', events: [
    ev('chat', 'evil-chat', { text: 'x', att: { key: '../../secret.txt', displayType: 'image', fileType: 'png' } }),
    ev('recording', 'evil-rec', { key: '../secret.txt', fileType: 'mp4', status: 'ready' }),
  ], attachments: [] };
  fs.writeFileSync(path.join(data, 'person', 'evil01.json'), JSON.stringify(evil));
  const { client, call } = await open('client-360', { SEHAWAFEYA_360_DATA: data });
  const a = await call('get_attachment', { key: 'evil01', ref: 'evil-chat' });
  check('get_attachment: a chat attachment key cannot leave its directory', a.isError && /escapes/.test(a.text) && !a.text.includes('outside the data directory'), a.text.slice(0, 120));
  const r = await call('get_attachment', { key: 'evil01', ref: 'evil-rec' });
  check('get_attachment: a recording key cannot leave its directory', r.isError && /escapes/.test(r.text), r.text.slice(0, 120));
  const l = await call('list_attachments', { key: 'evil01' });
  check('list_attachments: a hostile recording key is reported as not pulled', l.json.attachments.find((x) => x.source === 'recording')?.pulled === false);
  await client.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ───────────────────────────────── content ─────────────────────────────────
console.log('\nsehawafeya-social');
{
  const { client, call } = await open('content');
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  check('lists 12 tools', tools.length === 12, tools.join(','));

  const items = fs.readFileSync(path.join(FX, 'content/items.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const ours = items.filter((i) => i.owner === 'ours');

  const ov = await call('social_overview');
  check('social_overview: corpus per platform', Object.keys(ov.json?.corpus || {}).length === 4);
  check('social_overview: headlines come from findings', ov.json.headlines.length > 0);

  const q = await call('social_query', { limit: 100 });
  check('social_query: defaults to our own posts', q.json.total === ours.length);
  const qa = await call('social_query', { owner: 'all', limit: 100 });
  check('social_query: owner=all includes rivals', qa.json.total === items.length);
  const qt = await call('social_query', { platform: 'tiktok', sort: 'views', limit: 100 });
  check('social_query: sort by views', qt.json.rows.every((r, i, a) => i === 0 || (a[i - 1].metrics.views || 0) >= (r.metrics.views || 0)));
  const topic = ours[0].topics[0];
  const qtopic = await call('social_query', { topic, limit: 100 });
  check('social_query: topic filter', qtopic.json.total === ours.filter((i) => i.topics.includes(topic)).length);
  const qs = await call('social_query', { sort: 'saveRate', limit: 100 });
  check('social_query: saveRate sort skips posts with no saves data', qs.json.rows.every((r) => r.metrics.saves != null));

  const yt = ours.find((i) => i.platform === 'youtube');
  const gp = await call('social_get_post', { platform: 'youtube', id: yt.id });
  check('social_get_post: youtube post carries its transcript', typeof gp.json?.transcript === 'string' && gp.json.transcript.length > 20);
  const gp404 = await call('social_get_post', { platform: 'youtube', id: 'nope' });
  check('social_get_post: unknown id is a clean not-found', gp404.json?.error === 'not found');

  const ts = await call('social_timeseries', { platform: 'youtube' });
  check('social_timeseries: reach series states its basis', /mature/.test(ts.json?.basis || '') && Object.keys(ts.json.months).length > 0);
  const tsq = await call('social_timeseries', { platform: 'tiktok', series: 'topics' });
  check('social_timeseries: topic share by quarter', Object.keys(tsq.json?.quarters || {}).length > 0);

  const top = await call('social_top', { platform: 'tiktok', dimension: 'hashtag' });
  check('social_top: hashtag table', Array.isArray(top.json) && top.json.length > 0);
  const topMissing = await call('social_top', { platform: 'youtube', dimension: 'audio' });
  check('social_top: a dimension that was never computed says so', !!topMissing.json?.error);

  const f = await call('social_findings');
  check('social_findings: each finding has a value and a basis', f.json.findings.length > 0 && f.json.findings.every((x) => x.value && x.basis));

  const tr = await call('social_search_transcripts', { query: 'مواعيد الأكل' });
  check('social_search_transcripts: finds spoken words', tr.json.matches > 0);
  const trNone = await call('social_search_transcripts', { query: 'zzzz-no-such-phrase' });
  check('social_search_transcripts: no hits is an explicit zero', trNone.json.matches === 0);

  const cap = await call('social_capabilities');
  check('social_capabilities: full depth ladder + measured depth', cap.json.depthLadder.length === 7 && cap.json.measured.youtube.depth >= 0);

  const cov = await call('social_coverage', { platform: 'tiktok' });
  check('social_coverage: shows the gate that blocks a data kind', !!cov.json.gates && cov.json.tiktok.comments.status === 'blocked');
  const covc = await call('social_coverage', { platform: 'competitors' });
  check('social_coverage: competitor slots', Array.isArray(covc.json.resolved));

  const obsId = JSON.parse(fs.readFileSync(path.join(FX, 'content/observations.jsonl'), 'utf8').split('\n').filter(Boolean)[0]).id;
  const vel = await call('social_velocity', { id: obsId });
  check('social_velocity: two readings → R1, a step series', vel.json.observations >= 2 && /^R1/.test(vel.json.reading));
  const tiktokObs = fs.readFileSync(path.join(FX, 'content/observations.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((o) => o.platform === 'tiktok');
  const vel0 = await call('social_velocity', { id: tiktokObs.id, platform: 'tiktok' });
  check('social_velocity: one reading → R0, "do not draw a curve"', /^R0/.test(vel0.json.reading));

  const next = await call('social_next');
  check('social_next: ranked value ÷ effort, highest first', next.json.plan.length > 0 && next.json.plan.every((p, i, a) => i === 0 || a[i - 1].rank >= p.rank));
  check('social_next: every blocked row names its gate', next.json.plan.filter((p) => p.status === 'blocked').every((p) => p.gate?.id));

  const rs = await call('social_refresh_status');
  check('social_refresh_status: reports file freshness', rs.json.sources['items.jsonl'].exists === true);

  await client.close();
}

console.log('\nread-only');
check('the fixture tree is byte-identical after every tool has been called', treeHash(FX) === before);

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
