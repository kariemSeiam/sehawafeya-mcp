# Design notes

The traps this design avoids, and why the code looks the way it does. Each note is short on purpose: what went wrong, what it looked like, what the code does about it.

---

## 1 · The silent zero

**Trap.** Full-text search shells out to ripgrep. Data directories are usually git-ignored, and ripgrep honours `.gitignore` by default. Without `--no-ignore` it skips the entire corpus, exits with status 1 ("no match"), and the tool cheerfully reports *zero hits* — indistinguishable from "nobody ever said that".

**Why it is dangerous.** A confident, plausible, wrong "nobody has mentioned this" is worse than an error. It can end an investigation that should have started.

**In the code.** Both `rg` call sites in the 360 server, and the transcript search in the content server, pass `--no-ignore`, with a comment saying the flag is load-bearing. `search_messages` also returns `scannedLines`, `truncated` and `parseFailures` so that "nothing there" and "nothing reached us" can never look alike.

## 2 · The delimiter that lives inside the data

**Trap.** `rg -H` prints `path:line`. Splitting on the last `:` or `/` lands *inside* the JSON whenever the event text contains a URL or an object-store key such as `prod/attachment/…`. Those hits fail to parse and are silently dropped.

**In the code.** `--null` makes ripgrep separate path and line with a NUL byte, which cannot occur inside JSON text, so the split is exact. `parseFailures` is reported rather than swallowed.

## 3 · A count that is really a floor

**Trap.** To stop one very chatty person from filling the result page, search caps matches per file (`-m 5`). The consequence is easy to miss: the number of hits returned is a **lower bound on prevalence**, not a population total. And `scannedLines` counts *lines*, inflated by that same cap, not *people*.

**In the code.** The tool description says so in plain words, and the response includes `truncated`. To count people who mention something, the description tells the caller to page with a high limit and de-duplicate on `personKey`.

## 4 · Files that look like people

**Trap.** The `person/` directory also holds build artifacts (`index.json`, `overview.json`, …). Passed as a "key", they resolve to a real file and then fail deep inside a handler on arrays every person record is assumed to have.

**In the code.** Those names are excluded explicitly, keys containing `/` or `..` are refused, and a record is only returned if it has the person shape (an `events` array).

## 5 · The record that eats the context

**Trap.** One person's full record can run to roughly a hundred thousand tokens. A handful returned unfiltered would consume a whole context on their own.

**In the code.** `get_person` returns a summary with `eventCount`, `eventKinds` and `attachmentCount` instead of the arrays. `get_timeline` and `list_attachments` are separate, paginated calls with hard caps. Every list tool has a `limit` with a maximum.

## 6 · The null payload

**Trap.** An event with `payload: null` is rare and real. One of them used to take a whole tool down.

**In the code.** Every payload access is optional-chained, and snippet building falls back through `text → body → title → a → JSON` before giving up.

## 7 · Binary content

**Decision.** No tool returns file bytes. `get_attachment` guarantees the file exists on disk and returns its absolute path; the MCP client reads it with its own file tool, which already handles images and PDFs. Audio and video are reported as *present*, not *read* — transcription is a separate, separately-gated phase.

**Why.** Base64 in a tool result blows the context budget, and a second PDF parser inside an MCP server is a second thing to keep correct.

## 8 · Keys that try to leave their directory

**Decision.** A key that arrives from the data (`payload.att.key`, `payload.key`, `payload.media.path`) is resolved against its configured directory and refused if the result is not inside it. The person key is a filename and is validated the same way.

## 9 · Depth is measured, resolution is separate

**Decision.** How *deep* the knowledge goes (nothing → inventory → aggregate metrics → per-post detail → transcript → comments → audience) is computed from what is actually in the corpus, per platform, and returned with the evidence. How finely a post is known in *time* (R0 one reading, R1 two or more) is a second, independent axis. At R0 there is one point and no curve: the span before it is *unobserved*, not zero growth. `social_velocity` says so in the response, so a chart built from it cannot quietly interpolate.

## 10 · Read-only is a feature

**Decision.** No tool writes, and the smoke test asserts the fixture tree is byte-identical after every tool has been called. A write / annotate layer would change the trust model (who may change what, and how is it undone) and is deliberately left for a later phase.
