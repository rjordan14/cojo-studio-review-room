// End-to-end checks against a running Review Room (local or production).
//
//   REVIEW_ROOM_URL=... E2E_TEST_SECRET=... FEEDBACK_TOKEN=... node scripts/e2e.mjs
//
// Signs in as the two built-in test reviewers (only possible while
// E2E_TEST_SECRET is set on the server), exercises feedback, isolation,
// visibility, filters and the shortlist, then deletes the test feedback it
// created (via the cleanup flag on the server-side test endpoint is NOT used;
// cleanup is by clearing the reactions/comments it set).
const base = (process.env.REVIEW_ROOM_URL || "").replace(/\/$/, "");
const secret = process.env.E2E_TEST_SECRET;
const fbToken = process.env.FEEDBACK_TOKEN;
if (!base || !secret) throw new Error("REVIEW_ROOM_URL and E2E_TEST_SECRET required");

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`);
  if (!cond) failures++;
};

class Jar {
  constructor() { this.c = new Map(); }
  take(res) {
    for (const h of res.headers.getSetCookie?.() || []) {
      const [kv] = h.split(";");
      const i = kv.indexOf("=");
      this.c.set(kv.slice(0, i), kv.slice(i + 1));
    }
  }
  header() { return [...this.c].map(([k, v]) => `${k}=${v}`).join("; "); }
}

async function req(jar, path, opts = {}) {
  const res = await fetch(base + path, {
    redirect: "manual",
    ...opts,
    headers: { ...(opts.headers || {}), cookie: jar.header() },
  });
  jar.take(res);
  return res;
}

async function login(email) {
  const jar = new Jar();
  const csrf = await (await req(jar, "/api/auth/csrf")).json();
  const body = new URLSearchParams({ csrfToken: csrf.csrfToken, email, secret, callbackUrl: "/" });
  await req(jar, "/api/auth/callback/test", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const s = await (await req(jar, "/api/auth/session")).json();
  ok(s?.user?.email === email, `sign-in as ${email}`);
  return jar;
}

const save = (jar, body) =>
  req(jar, "/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// --- Unauthenticated access is refused ---
const anon = new Jar();
for (const p of ["/", "/vault", "/shortlist", "/day/2026-12-02"]) {
  const r = await req(anon, p);
  ok(r.status >= 300 && r.status < 400 && (r.headers.get("location") || "").includes("/signin"), `anonymous ${p} redirects to sign-in`);
}
ok((await req(anon, "/api/feedback")).status === 401, "anonymous feedback API refused");
ok((await req(anon, "/api/export")).status === 401, "anonymous export refused");
ok((await save(anon, { conceptId: "x", reactions: ["love"] })).status === 401, "anonymous feedback write refused");
const bad = new Jar();
const csrf = await (await req(bad, "/api/auth/csrf")).json();
await req(bad, "/api/auth/callback/test", {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ csrfToken: csrf.csrfToken, email: "test-a@review-room.invalid", secret: "wrong-secret-wrong-secret", callbackUrl: "/" }),
});
ok(!(await (await req(bad, "/api/auth/session")).json())?.user, "wrong test secret cannot sign in");

// --- Two reviewers ---
const A = await login("test-a@review-room.invalid");
const B = await login("test-b@review-room.invalid");

const text = async (jar, p) => (await (await req(jar, p)).text()).replace(/\\"/g, '"');
const page = await text(A, "/day/2026-12-02");
const ids = [...page.matchAll(/"conceptId":"([^"]+)"/g)].map((m) => m[1]);
const uniq = [...new Set(ids)];
ok(uniq.length === 10, `Dec 2 shows 10 concepts (got ${uniq.length})`);
ok(!/claude-20|\bCG-\d{8}|\bD12\d\d-\d\d|\bDec\d{1,2}-[A-E]\b|"author"/.test(page), "no authorship hints (internal IDs, author) in page payload");
const p3 = await text(A, "/day/2026-12-03");
ok(!/\bD1203-\d\d|\bDec3-[A-E]\b|claude-20/.test(p3), "no authorship labels in Dec 3 concept text");
ok(!page.includes('"author"'), "author field not in page payload");
const [c1, c2, c3] = uniq;

ok((await save(A, { conceptId: c1, reactions: ["love"], comment: "E2E test note from A" })).ok, "A saves love + comment");
ok((await save(B, { conceptId: c1, reactions: ["pass"] })).ok, "B saves pass on same concept");
ok((await save(A, { conceptId: c2, reactions: ["love"] })).ok, "A loves concept 2");
ok((await save(B, { conceptId: c2, reactions: ["love"] })).ok, "B loves concept 2");
ok((await save(B, { conceptId: c3, comment: "Comment only, no emoji" })).ok, "B saves a comment without a reaction");
// Attempt to write as someone else: the body field must be ignored.
await save(B, { conceptId: c1, reactions: ["wild"], reviewer: "test-a@review-room.invalid" });
const pA = await text(A, "/day/2026-12-02");
ok(pA.includes("E2E test note from A"), "A's note persists after reload");
ok(/"reactions":\["love"\],"comment":"E2E test note from A"/.test(pA), "A's reaction is still love (B could not overwrite it)");
ok(pA.includes('"name":"Test B","reactions":["wild"]'), "B's own reaction changed to wild; A sees it");
ok(pA.includes("Comment only, no emoji"), "A can see B's comment");

// Change and clear
ok((await save(A, { conceptId: c1, reactions: ["intrigued"] })).ok, "A changes reaction");
const pA2 = await text(A, "/day/2026-12-02");
ok(/"reactions":\["intrigued"\],"comment":"E2E test note from A"/.test(pA2), "changing the reaction keeps the comment");

// Several reactions at once
ok((await save(A, { conceptId: c2, reactions: ["love", "wild"] })).ok, "A picks two reactions on concept 2");
const pA3 = await text(A, "/day/2026-12-02");
ok(pA3.includes('"reactions":["love","wild"]'), "both reactions persist");

// Vault filters
const count = async (jar, qs) => {
  const t = await text(jar, `/vault?${qs}`);
  const m = t.match(/(\d+)(?:<!-- -->)? matching concept/);
  return m ? Number(m[1]) : NaN;
};
ok((await count(A, "who=both&reaction=love")) === 1, "filter: both love = 1");
ok((await count(A, "who=either&reaction=love")) === 1, "filter: either love = 1");
ok((await count(A, "who=other&reaction=wild")) === 1, "filter: other's wild = 1");
ok((await count(A, "who=me&reaction=wild")) === 1, "filter: my wild (second reaction) = 1");
ok((await count(A, "diff=1")) === 2, "filter: reactions differ = 2 (pass vs intrigued; love+wild vs love)");
ok((await count(A, "comments=1")) === 2, "filter: has written feedback = 2");
ok((await count(A, "who=me&reaction=love&from=2026-12-02&to=2026-12-02")) === 1, "filter: my love on Dec 2 = 1");
ok((await count(A, "who=other&reaction=love&who2=x&reaction2=y")) === 1, "filter: other's love = 1");
ok((await count(A, "who=me&reaction=unreviewed&from=2026-12-02&to=2026-12-02")) === 8, "filter: my unreviewed on Dec 2 = 8");
ok((await count(A, "q=casket")) >= 1, "search finds text inside the full concept");
ok((await count(A, "bold=1")) >= 10, "Bold Swing filter");
ok((await count(A, "ip=1")) >= 2, "IP & Audience filter");
const sl = await (await req(A, "/shortlist")).text();
ok(sl.includes(">Both love it<"), "shortlist renders");

// AI feedback API excludes test accounts
if (fbToken) {
  const r = await fetch(base + "/api/feedback", { headers: { authorization: `Bearer ${fbToken}` } });
  const j = await r.json();
  ok(r.ok && !JSON.stringify(j).includes("review-room.invalid"), "AI feedback API works and excludes test reviewers");
}

// Replies API: token required, test accounts never listed or answerable.
const pubToken = process.env.PUBLISH_TOKEN;
ok((await fetch(base + "/api/replies")).status === 401, "anonymous replies API refused");
if (pubToken) {
  const auth = { authorization: `Bearer ${pubToken}` };
  const r = await fetch(base + "/api/replies?author=claude", { headers: auth });
  const j = await r.json();
  ok(r.ok && Array.isArray(j.waiting) && !JSON.stringify(j).includes("review-room.invalid"), "replies API works and excludes test reviewers");
  const post = await fetch(base + "/api/replies", {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ publisher: "e2e", replies: [{ id: "e2e-reply-1", concept_id: c1, reviewer: "test-a@review-room.invalid", author: "claude", body_md: "e2e", comment_seen: "" }] }),
  });
  const pj = await post.json();
  ok(post.ok && pj.rejected === 1 && pj.inserted === 0, "a reply to a test reviewer's note is refused");
}

// Follow-ups: only signed in, and only once there is a reply to answer.
ok((await fetch(base + "/api/thread", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conceptId: c1, body: "x" }) })).status === 401, "anonymous follow-up refused");
ok((await req(A, "/api/thread", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conceptId: c1, body: "e2e follow-up" }) })).status === 409, "follow-up refused before any reply");

// Voice notes: own or peer playback, owner-only delete, byte ranges.
const voiceForm = (type = "audio/webm") => {
  const f = new FormData();
  f.set("conceptId", c1);
  f.set("audio", new Blob([new Uint8Array(1000).map((_, i) => i % 251)], { type }), "v");
  f.set("durationMs", "4200");
  f.set("transcript", "e2e voice");
  return f;
};
ok((await fetch(base + "/api/voice", { method: "POST", body: voiceForm() })).status === 401, "anonymous voice note refused");
ok((await req(A, "/api/voice", { method: "POST", body: voiceForm("text/html") })).status === 415, "non-audio upload refused");
const vr = await req(A, "/api/voice", { method: "POST", body: voiceForm() });
const vid = (await vr.json()).voice?.id;
ok(vr.ok && vid, "A saves a voice note");
ok((await fetch(`${base}/api/voice/${vid}`)).status === 401, "anonymous playback refused");
const whole = await req(B, `/api/voice/${vid}`);
ok(whole.ok && (await whole.arrayBuffer()).byteLength === 1000, "B can play A's voice note");
const part = await req(A, `/api/voice/${vid}`, { headers: { range: "bytes=0-1" } });
ok(part.status === 206 && part.headers.get("content-range") === "bytes 0-1/1000", "playback supports byte ranges");
ok((await text(A, "/day/2026-12-02")).includes(vid), "voice note is listed after reload");
ok((await req(B, `/api/voice/${vid}`, { method: "DELETE" })).status === 404, "B cannot delete A's voice note");
ok((await req(A, `/api/voice/${vid}`, { method: "DELETE" })).ok, "A deletes their voice note");

// Cleanup: clear everything the test reviewers set.
for (const [jar, c] of [[A, c1], [A, c2], [B, c1], [B, c2], [B, c3]]) await save(jar, { conceptId: c, reactions: [], comment: "" });
ok((await count(A, "comments=1")) === 0, "cleanup cleared test comments");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
process.exit(failures ? 1 : 0);
