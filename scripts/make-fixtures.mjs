// Generates the synthetic demo data under fixtures/. Deterministic: same output every run.
//
// EVERYTHING here is invented. The people, phone-shaped keys, messages, posts and numbers are
// fabricated to exercise the tools; none of it describes a real person or a real account.
// Phone-shaped keys are invalid for their country by construction (Egyptian numbers never have a 0
// right after +20; the Saudi, Emirati and Moroccan keys are one digit longer than a real number).
//
//   node scripts/make-fixtures.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const write = (rel, data) => {
  const p = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2) + '\n');
};
fs.rmSync(ROOT, { recursive: true, force: true });

// tiny deterministic PRNG so views / medians are stable across runs
let seed = 20250101;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)) : null; };
const hex = (n) => n.toString(16).padStart(24, '0');

// ═════════════════════════════ CLIENT 360 (people) ═════════════════════════════
const DAY = 86400000;
const T0 = Date.parse('2025-03-01T09:00:00Z');
const iso = (dayOffset, hour = 0) => new Date(T0 + dayOffset * DAY + hour * 3600000).toISOString();

// script line: [kind, day, hour, direction, actorRole, source, payload]
const PEOPLE = [
  { cc: 'EG', g: 'أنثى', res: 'bridged', arc: 'returning', life: 'مستمر', tags: ['سكر'], owners: ['الفريق أ'], unread: 0, open: 0, script: [
    ['account_created', 0, 0, 'in', 'system', 'app', { via: 'app' }],
    ['intake', 0, 1, 'in', 'patient', 'app', { q: 'الهدف من الاستشارة', a: 'ضبط السكر التراكمي' }],
    ['dm', 1, 2, 'in', 'patient', 'whatsapp', { text: 'السلام عليكم، عايزة أعرف تفاصيل الاشتراك' }],
    ['dm', 1, 3, 'out', 'support', 'whatsapp', { text: 'أهلاً بحضرتك، الباقة الشهرية فيها استشارتين ومتابعة يومية' }],
    ['payment', 2, 0, 'in', 'system', 'app', { amount: 1200, currency: 'EGP', status: 'paid', package: 'باقة شهرية' }],
    ['consulting_created', 2, 1, 'in', 'system', 'app', { consultingId: 'c-001' }],
    ['chat', 3, 2, 'in', 'patient', 'app', { text: 'دي نتيجة التحليل الأخير', att: { key: 'demo/att-001.png', displayType: 'image', fileType: 'png' } }],
    ['chat', 3, 4, 'out', 'doctor', 'app', { text: 'تمام، هنبدأ بتنظيم مواعيد الأكل وتقليل السكريات' }],
    ['session', 5, 6, 'out', 'doctor', 'app', { minutes: 25, status: 'done' }],
    ['recording', 5, 7, 'out', 'system', 'app', { key: 'demo/rec-001.mp4', fileType: 'mp4', status: 'ready' }],
  ] },
  { cc: 'EG', g: 'ذكر', res: 'app-only', arc: 'new', life: 'دفع وبدأ', tags: ['ضغط'], owners: [], unread: 2, open: 1, script: [
    ['account_created', 1, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 1, 2, 'in', 'system', 'app', { amount: 1200, currency: 'EGP', status: 'paid', package: 'باقة شهرية' }],
    ['consulting_created', 1, 3, 'in', 'system', 'app', { consultingId: 'c-002' }],
    ['chat', 2, 1, 'in', 'patient', 'app', { text: 'دفعت من يومين ولسه محدش كلمني' }],
    ['chat', 3, 1, 'in', 'patient', 'app', { text: 'ممكن حد يرد عليا؟' }],
    ['complaint', 3, 5, 'in', 'patient', 'app', { title: 'تأخر الرد', body: 'دفعت ولم أحصل على موعد حتى الآن' }],
  ] },
  { cc: 'EG', g: 'أنثى', res: 'wa-lead', arc: 'new', life: 'عميل محتمل', tags: ['تخسيس'], owners: ['الفريق ب'], unread: 1, open: 1, script: [
    ['dm', 4, 1, 'in', 'patient', 'whatsapp', { text: 'كام سعر الاستشارة؟' }],
    ['dm', 4, 2, 'out', 'support', 'whatsapp', { text: 'الاستشارة الواحدة ٤٠٠ جنيه، تحبي نحجزلك؟' }],
    ['dm', 6, 2, 'in', 'patient', 'whatsapp', { text: 'هفكر وأرد عليكم' }],
  ] },
  { cc: 'SA', g: 'ذكر', res: 'bridged', arc: 'returning', life: 'مستمر', tags: ['سكر', 'ضغط'], owners: ['الفريق أ'], unread: 0, open: 0, script: [
    ['account_created', 0, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 0, 2, 'in', 'system', 'app', { amount: 350, currency: 'SAR', status: 'paid', package: 'باقة شهرية' }],
    ['consulting_created', 0, 3, 'in', 'system', 'app', { consultingId: 'c-004' }],
    ['chat', 1, 1, 'in', 'patient', 'app', { text: 'دي نتيجة التحاليل بصيغة PDF', att: { key: 'demo/att-002.pdf', displayType: 'pdf', fileType: 'pdf' } }],
    ['chat', 1, 3, 'out', 'doctor', 'app', { text: 'وصلني التقرير، هراجعه وأرد عليك' }],
    ['session', 4, 5, 'out', 'doctor', 'app', { minutes: 30, status: 'done' }],
  ] },
  { cc: 'SA', g: 'أنثى', res: 'app-only', arc: 'new', life: 'انقطع', tags: ['حمل'], owners: ['الفريق ب'], unread: 0, open: 0, script: [
    ['account_created', 2, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 2, 1, 'in', 'system', 'app', { amount: 350, currency: 'SAR', status: 'paid', package: 'استشارة واحدة' }],
    ['consulting_created', 2, 2, 'in', 'system', 'app', { consultingId: 'c-005' }],
    ['chat', 3, 1, 'in', 'patient', 'app', { text: 'وقفت الدوا من امبارح وحاسة بتحسن' }],
    ['chat', 3, 6, 'out', 'doctor', 'app', { text: 'من فضلك ما توقفيش أي دواء من غير ما نتكلم الأول' }],
    ['status_log', 9, 0, 'in', 'system', 'app', { from: 'active', to: 'inactive' }],
  ] },
  { cc: 'SA', g: 'ذكر', res: 'wa-lead', arc: 'new', life: 'عميل محتمل', tags: ['ضغط'], owners: [], unread: 1, open: 1, script: [
    ['dm', 7, 1, 'in', 'patient', 'whatsapp', { text: 'أنا مهتم بالبرنامج، ممكن صورة من الأسعار؟', contentType: 'image', media: { fetchable: true, path: 'demo/inbox-001.jpg', url: 'https://example.invalid/media/inbox-001.jpg' } }],
  ] },
  { cc: 'AE', g: 'أنثى', res: 'bridged', arc: 'returning', life: 'مستمر', tags: ['تخسيس'], owners: ['الفريق أ'], unread: 0, open: 0, script: [
    ['account_created', 0, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 0, 1, 'in', 'system', 'app', { amount: 400, currency: 'AED', status: 'paid', package: 'باقة شهرية' }],
    ['consulting_created', 0, 2, 'in', 'system', 'app', { consultingId: 'c-007' }],
    ['session', 2, 5, 'out', 'doctor', 'app', { minutes: 20, status: 'done' }],
    ['recording', 2, 6, 'out', 'system', 'app', { key: 'demo/rec-001.mp4', fileType: 'mp4', status: 'ready' }],
    ['chat', 6, 2, 'in', 'patient', 'app', { text: 'الحمد لله نزلت ٣ كيلو، أكمل على نفس النظام؟' }],
    ['chat', 6, 4, 'out', 'doctor', 'app', { text: 'ممتاز، كملي وهنزود المشي الأسبوع الجاي' }],
  ] },
  { cc: 'AE', g: 'ذكر', res: 'app-only', arc: 'new', life: 'دفع وبدأ', tags: ['سكر'], owners: [], unread: 3, open: 1, script: [
    ['account_created', 5, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 5, 1, 'in', 'system', 'app', { amount: 400, currency: 'AED', status: 'paid', package: 'استشارة واحدة' }],
    ['consulting_created', 5, 2, 'in', 'system', 'app', { consultingId: 'c-008' }],
    ['chat', 6, 1, 'in', 'patient', 'app', { text: 'هل في رد؟' }],
    ['chat', 7, 1, 'in', 'patient', 'app', { text: 'لسه مستني الموعد' }],
    ['chat', 8, 1, 'in', 'patient', 'app', { text: 'رفضت العلاج لأنه ما حدش رد عليا', }],
  ] },
  { cc: 'MA', g: 'أنثى', res: 'bridged', arc: 'returning', life: 'مستمر', tags: ['حمل'], owners: ['الفريق ب'], unread: 0, open: 0, script: [
    ['account_created', 1, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 1, 1, 'in', 'system', 'app', { amount: 200, currency: 'USD', status: 'paid', package: 'باقة شهرية' }],
    ['consulting_created', 1, 2, 'in', 'system', 'app', { consultingId: 'c-009' }],
    ['session', 3, 5, 'out', 'doctor', 'app', { minutes: 35, status: 'done' }],
    ['push', 4, 0, 'out', 'system', 'app', { title: 'تذكير بالموعد القادم' }],
    ['sms', 4, 1, 'out', 'system', 'app', { text: 'موعدك غداً الساعة ٥ مساءً' }],
  ] },
  { cc: 'EG', g: 'ذكر', res: 'wa-lead', arc: 'new', life: 'عميل محتمل', tags: ['سكر'], owners: ['الفريق أ'], unread: 0, open: 0, script: [
    ['dm', 3, 1, 'in', 'patient', 'whatsapp', { text: 'أنا عندي سكر ومش عارف أبدأ منين' }],
    ['dm', 3, 2, 'out', 'support', 'whatsapp', { text: 'أهلاً بحضرتك، هنرشحلك أنسب باقة' }],
  ] },
  { cc: 'EG', g: 'أنثى', res: 'bridged', arc: 'new', life: 'دفع وبدأ', tags: ['تخسيس', 'سكر'], owners: ['الفريق ب'], unread: 0, open: 0, script: [
    ['account_created', 2, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 2, 1, 'in', 'system', 'app', { amount: 1200, currency: 'EGP', status: 'paid', package: 'باقة شهرية' }],
    ['consulting_created', 2, 2, 'in', 'system', 'app', { consultingId: 'c-011' }],
    ['session', 4, 5, 'out', 'doctor', 'app', { minutes: 25, status: 'done' }],
    ['chat', 5, 2, 'in', 'patient', 'app', { text: 'شكراً دكتور، الخطة واضحة' }],
  ] },
  { cc: 'SA', g: 'أنثى', res: 'bridged', arc: 'returning', life: 'مستمر', tags: ['ضغط'], owners: ['الفريق أ'], unread: 0, open: 1, script: [
    ['account_created', 0, 0, 'in', 'system', 'app', { via: 'app' }],
    ['payment', 0, 1, 'in', 'system', 'app', { amount: 350, currency: 'SAR', status: 'paid', package: 'باقة شهرية' }],
    ['consulting_created', 0, 2, 'in', 'system', 'app', { consultingId: 'c-012' }],
    ['complaint', 5, 3, 'in', 'patient', 'app', { title: 'مشكلة في التطبيق', body: 'الرسالة الصوتية ما بتتبعتش' }],
    ['chat', 5, 4, 'out', 'support', 'app', { text: 'شكراً على الملاحظة، بنراجعها حالاً' }],
  ] },
];

const CC_KEY = { EG: '2000000000', SA: '96650000000', AE: '97150000000', MA: '21260000000' };
const seenPerCc = {};
const people = PEOPLE.map((p, idx) => {
  seenPerCc[p.cc] = (seenPerCc[p.cc] || 0) + 1;
  const key = `${CC_KEY[p.cc]}${String(seenPerCc[p.cc]).padStart(2, '0')}`;
  let n = idx * 100;
  const events = p.script.map(([kind, day, hour, direction, actorRole, source, payload]) => ({
    kind, direction, actorRole, ts: iso(day, hour), source, ref: hex(++n + 4096 * (idx + 1)), payload,
  })).sort((a, b) => a.ts.localeCompare(b.ts));

  const attachments = events.filter((e) => e.payload?.att).map((e) => ({ ref: e.ref, ...e.payload.att }));
  const count = (k) => events.filter((e) => e.kind === k).length;
  const attByType = {};
  for (const a of attachments) attByType[a.displayType === 'image' ? 'image' : a.displayType === 'pdf' ? 'pdf' : 'audio'] = (attByType[a.displayType === 'image' ? 'image' : a.displayType === 'pdf' ? 'pdf' : 'audio'] || 0) + 1;
  const sessions = count('session');
  const payments = count('payment');
  const consultings = count('consulting_created');
  const counts = {
    events: events.length, recordings: count('recording'), complaints: count('complaint'), payments,
    sessions, chatOut: events.filter((e) => e.kind === 'chat' && e.direction === 'out').length,
    chatIn: events.filter((e) => e.kind === 'chat' && e.direction === 'in').length,
  };
  const desk = {
    unread: p.unread, openThreads: p.open, aiActive: p.res === 'wa-lead' && p.open > 0,
    readyForSupport: payments > 0 && sessions === 0 && p.open > 0, owners: p.owners,
  };
  const first = (k) => events.find((e) => e.kind === k)?.ts || null;
  const summary = {
    key, name: `شخص تجريبي ${String(idx + 1).padStart(2, '0')}`, country: p.cc, gender: p.g,
    resolution: p.res, arc: p.arc, lifecycle: p.life, tags: p.tags, consultingCount: consultings,
    attByType, counts, desk,
  };
  const full = {
    ...summary,
    milestones: { firstContact: events[0]?.ts || null, firstPayment: first('payment'), firstSession: first('session') },
    consultings: events.filter((e) => e.kind === 'consulting_created').map((e) => ({
      id: e.payload.consultingId,
      messages: counts.chatIn + counts.chatOut, sessions, recordings: counts.recordings,
    })),
    events, attachments,
  };
  return { summary, full };
});

for (const { summary, full } of people) {
  write(`client-360/person/${summary.key}.json`, full);
  write(`client-360/person/case/${summary.key}.jsonl`, full.events.map((e) => JSON.stringify(e)).join('\n') + '\n');
}
write('client-360/person/index.json', people.map((p) => p.summary));

const S = people.map((p) => p.summary);
const by = (fn) => S.reduce((m, p) => ((m[fn(p)] = (m[fn(p)] || 0) + 1), m), {});
write('client-360/person/overview.json', {
  builtAt: '2026-01-15T00:00:00Z',
  bands: {
    waiting: {
      awaitingSupport: S.filter((p) => p.desk.readyForSupport).length,
      withUnreadMessages: S.filter((p) => p.desk.unread > 0).length,
      openThreadsWithoutOwner: S.filter((p) => p.desk.openThreads && !p.desk.owners.length).length,
    },
    people: { total: S.length, byCountry: by((p) => p.country), returning: S.filter((p) => p.arc === 'returning').length, new: S.filter((p) => p.arc === 'new').length },
    delivered: {
      paid: S.filter((p) => p.counts.payments).length,
      paidAndSeen: S.filter((p) => p.counts.payments && p.counts.sessions).length,
      paidNeverSeen: S.filter((p) => p.counts.payments && !p.counts.sessions).length,
      sessionsWithRecording: S.filter((p) => p.counts.recordings).length,
    },
    cannotSay: [
      'Clinical outcomes: the data records contact, payment and delivery, not health results.',
      'Why someone did not return: silence is recorded, its cause is not.',
      'Anything that happened on a channel with no export (calls, walk-ins).',
    ],
  },
});
write('client-360/attachment-index.json', { keys: ['demo/att-001.png'] });
write('client-360/attachments/demo/att-001.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
write('client-360/recordings-media/demo/rec-001.mp4', 'synthetic placeholder — not a real recording\n');

// ═════════════════════════════ CONTENT (posts) ═════════════════════════════
const TOPICS = ['السكر', 'الكبد', 'الصيام', 'النوم', 'الضغط', 'المعدة'];
const HASHTAGS = ['تغذية', 'صحة', 'رجيم', 'نصائح', 'سكر', 'رمضان'];
const PHRASES = {
  السكر: 'أخطاء شائعة في ضبط السكر', الكبد: 'أطعمة تريح الكبد', الصيام: 'طريقة صيام متقطع آمنة',
  النوم: 'النوم وعلاقته بالوزن', الضغط: 'الملح والضغط بدون مبالغة', المعدة: 'تنظيم مواعيد الأكل لراحة المعدة',
};
const BUILT_AT = '2026-01-15T00:00:00Z';
const BUILT_TS = Date.parse(BUILT_AT) / 1000;
const MATURE = 120 * 86400;
const items = [];
const mk = (platform, owner, n, kindPool) => {
  for (let i = 0; i < n; i++) {
    const topic = TOPICS[(items.length + i) % TOPICS.length];
    const ts = Math.floor(Date.parse('2025-01-06T08:00:00Z') / 1000) + (i * 23 + items.length * 7) * 86400 % (330 * 86400) + Math.floor(rnd() * 20) * 3600;
    const kind = pick(kindPool);
    const views = Math.floor(800 + rnd() * 24000 * (kind === 'short' ? 1.4 : 0.8));
    const saves = platform === 'youtube' || owner !== 'ours' ? null : Math.floor(views * (0.005 + rnd() * 0.05));
    items.push({
      platform, id: `${platform.slice(0, 2)}${owner === 'ours' ? '' : 'r'}${String(i + 1).padStart(3, '0')}`,
      url: `https://example.invalid/${platform}/${owner}/${i + 1}`, owner, handle: owner === 'ours' ? 'demo_practice' : owner, ts, kind,
      dur: kind === 'short' ? 20 + Math.floor(rnd() * 40) : 240 + Math.floor(rnd() * 600),
      metrics: { views, likes: Math.floor(views * 0.04), comments: Math.floor(views * 0.004), saves, reposts: null },
      title: `${PHRASES[topic]} #${i + 1}`,
      hashtags: [pick(HASHTAGS), pick(HASHTAGS)].filter((v, j, a) => a.indexOf(v) === j),
      topics: owner === 'ours' ? [topic] : [],
      flags: { hasTranscript: platform === 'youtube' && owner === 'ours', transcriptTopics: false, commentsFetched: 0, replyFormat: false, viewsMissing: false },
    });
  }
};
mk('youtube', 'ours', 14, ['video', 'video', 'short']);
mk('tiktok', 'ours', 14, ['short']);
mk('facebook', 'ours', 6, ['video', 'short']);
mk('instagram', 'ours', 4, ['short']);
mk('youtube', 'rival-a', 5, ['video', 'short']);
mk('tiktok', 'rival-a', 5, ['short']);
write('content/items.jsonl', items.map((i) => JSON.stringify(i)).join('\n') + '\n');

// transcripts (youtube, ours) — the spoken words, which tags never capture
for (const it of items.filter((i) => i.platform === 'youtube' && i.owner === 'ours')) {
  write(`content/transcripts/${it.id}.json`, {
    id: it.id,
    transcript_text: `النهاردة هنتكلم عن ${PHRASES[it.topics[0]]}. أهم نقطة إنك تنظم مواعيد الأكل وتشرب مياه كفاية، ولو عندك أي أعراض راجع دكتورك.`,
  });
}

// L2 stats — computed from the items above, so they are true for the fixture
const stats = { builtAt: BUILT_AT, matureDays: 120, platforms: {} };
for (const plat of ['youtube', 'tiktok', 'facebook', 'instagram']) {
  const ours = items.filter((i) => i.platform === plat && i.owner === 'ours');
  const mature = ours.filter((i) => BUILT_TS - i.ts >= MATURE);
  const group = (fn) => {
    const g = {};
    for (const i of mature) (g[fn(i)] ||= []).push(i.metrics.views || 0);
    return Object.fromEntries(Object.entries(g).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, median(v)]));
  };
  const monthKey = (i) => new Date(i.ts * 1000).toISOString().slice(0, 7);
  const qKey = (i) => { const d = new Date(i.ts * 1000); return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`; };
  const topicShare = {};
  for (const i of ours) { const q = qKey(i); topicShare[q] ||= {}; for (const t of i.topics) topicShare[q][t] = (topicShare[q][t] || 0) + 1; }
  for (const q of Object.keys(topicShare)) { const tot = ours.filter((i) => qKey(i) === q).length; for (const t of Object.keys(topicShare[q])) topicShare[q][t] = Math.round((topicShare[q][t] / tot) * 100); }
  const tagViews = {};
  for (const i of mature) for (const h of i.hashtags) (tagViews[h] ||= []).push(i.metrics.views || 0);
  const s = {
    corpus: { ours: ours.length, rivals: items.filter((i) => i.platform === plat && i.owner !== 'ours').length },
    reachBasis: `median views, mature items only (at least 120 days old at build): ${mature.length} of ${ours.length}`,
    medianViews: median(mature.map((i) => i.metrics.views || 0)),
    monthlyMedian: group(monthKey),
    hourMedian: group((i) => String(new Date(i.ts * 1000).getUTCHours()).padStart(2, '0')),
    dowMedian: group((i) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(i.ts * 1000).getUTCDay()]),
    topicShareByQuarter: topicShare,
    hashtags: Object.entries(tagViews).map(([tag, v]) => ({ tag, items: v.length, medianViews: median(v) })).sort((a, b) => b.medianViews - a.medianViews),
  };
  if (plat === 'tiktok') {
    const withSaves = ours.filter((i) => i.metrics.saves != null && i.metrics.views >= 500).sort((a, b) => a.metrics.saves / a.metrics.views - b.metrics.saves / b.metrics.views);
    const q = Math.ceil(withSaves.length / 5);
    s.saveRateQuintiles = [0, 1, 2, 3, 4].map((k) => { const slice = withSaves.slice(k * q, (k + 1) * q); return { quintile: k + 1, items: slice.length, medianViews: median(slice.map((i) => i.metrics.views)) }; });
    s.durationBands = [['<30s', 0, 30], ['30-45s', 30, 45], ['45s+', 45, 9999]].map(([band, lo, hi]) => { const v = ours.filter((i) => i.dur >= lo && i.dur < hi).map((i) => i.metrics.views); return { band, items: v.length, medianViews: median(v) }; });
    s.audio = { note: 'not computed in the demo data' };
    s.replyFormat = { note: 'not computed in the demo data' };
  }
  stats.platforms[plat] = s;
}
write('content/stats.json', stats);

// L3 findings — derived from the stats above, each with its number and basis
const yt = stats.platforms.youtube, tt = stats.platforms.tiktok;
const topTag = tt.hashtags[0];
const bestQuintile = [...tt.saveRateQuintiles].sort((a, b) => b.medianViews - a.medianViews)[0];
write('content/findings.json', {
  updatedAt: BUILT_AT,
  findings: [
    { id: 'f1', ar: 'الوسم الأعلى وصولاً على تيك توك', en: 'Top hashtag by median views on TikTok', value: `#${topTag.tag} — ${topTag.medianViews}`, basis: `mature items only, ${topTag.items} posts use it`, doc: 'demo data' },
    { id: 'f2', ar: 'أعلى شريحة حفظ من حيث الوصول', en: 'Save-rate quintile with the highest median views', value: `Q${bestQuintile.quintile} — ${bestQuintile.medianViews}`, basis: `${bestQuintile.items} posts in the quintile`, doc: 'demo data' },
    { id: 'f3', ar: 'الوسيط العام للمشاهدات على يوتيوب', en: 'Overall YouTube median views', value: String(yt.medianViews), basis: yt.reachBasis, doc: 'demo data' },
  ],
});

// registry — the boundary of what the engine knows, per platform × data-kind
write('content/registry.json', {
  updatedAt: BUILT_AT,
  depthLadder: [
    { d: 0, key: 'none', label: 'nothing known' }, { d: 1, key: 'inventory', label: 'the post exists' },
    { d: 2, key: 'aggregate', label: 'title + aggregate metrics' }, { d: 3, key: 'detail', label: 'per-post detail (saves, topics)' },
    { d: 4, key: 'transcript', label: 'what was said in the post' }, { d: 5, key: 'comments', label: 'what the audience wrote back' },
    { d: 6, key: 'audience', label: 'who the audience is' },
  ],
  resolutionLadder: [
    { r: 0, key: 'R0', label: 'one reading ever seen — a point, not a curve' },
    { r: 1, key: 'R1', label: 'two or more distinct readings — a step series is honest' },
  ],
  gates: { G1: 'needs a logged-in platform session', 'api-key': 'needs an analytics API key on the account' },
  value: { 'tiktok.comments': 5, 'youtube.comments': 3, 'tiktok.demographics': 3, 'youtube.demographics': 2, 'facebook.demographics': 2 },
  brand: {
    youtube: { handle: 'demo_practice', posts: { status: 'on-disk' }, transcripts: { status: 'on-disk' }, comments: { status: 'harvestable' }, demographics: { status: 'blocked', gate: 'api-key' } },
    tiktok: { handle: 'demo_practice', posts: { status: 'on-disk' }, comments: { status: 'blocked', gate: 'G1', note: 'needs a session' }, demographics: { status: 'blocked', gate: 'api-key' } },
    facebook: { handle: 'demo_practice', posts: { status: 'on-disk' }, demographics: { status: 'blocked', gate: 'api-key' } },
    instagram: { handle: 'demo_practice', posts: { status: 'on-disk' }, demographics: { status: 'blocked', gate: 'api-key' } },
  },
  competitors: { _note: 'rival slots reuse the brand adapters with a different handle', resolved: ['rival-a'], unresolved: [] },
  measured: {
    youtube: { depth: 4, reached: 'transcripts', next: 'comments', evidence: { items: 14, transcripts: 14 }, resolution: 1, key: 'R1', observationRuns: 2 },
    tiktok: { depth: 3, reached: 'per-post saves', next: 'comments', evidence: { items: 14, withSaves: 14 }, resolution: 0, key: 'R0', observationRuns: 1 },
    facebook: { depth: 2, reached: 'aggregate metrics', next: 'demographics', evidence: { items: 6 }, resolution: 0, key: 'R0', observationRuns: 1 },
    instagram: { depth: 2, reached: 'aggregate metrics', next: 'demographics', evidence: { items: 4 }, resolution: 0, key: 'R0', observationRuns: 1 },
  },
  refresh: 'Re-run your harvest, rebuild items.jsonl / stats.json / findings.json, and replace the files in the data directory. See README › Bring your own data.',
});

// observations — append-only, one row per harvest run per post
const ytOurs = items.filter((i) => i.platform === 'youtube' && i.owner === 'ours');
const obs = [];
for (const it of ytOurs.slice(0, 2)) {
  obs.push({ platform: 'youtube', id: it.id, observedAt: '2025-12-01T00:00:00Z', views: Math.floor(it.metrics.views * 0.9) });
  obs.push({ platform: 'youtube', id: it.id, observedAt: '2026-01-10T00:00:00Z', views: it.metrics.views });
}
for (const it of items.filter((i) => i.platform === 'tiktok' && i.owner === 'ours').slice(0, 2)) {
  obs.push({ platform: 'tiktok', id: it.id, observedAt: '2026-01-10T00:00:00Z', views: it.metrics.views });
}
write('content/observations.jsonl', obs.map((o) => JSON.stringify(o)).join('\n') + '\n');

console.log(`fixtures written: ${people.length} people, ${items.length} posts, ${ytOurs.length} transcripts → ${ROOT}`);
