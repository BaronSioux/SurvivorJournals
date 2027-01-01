// Survivor Journals: stores shared journals in a Cloudflare D1 database.
// Needs two bindings: DB (a D1 database) and ADMIN_KEY (a secret: your admin password).
const SITE = "https://baronsioux.github.io/SurvivorJournals/";
const MAX_JSON = 400000, MAX_PHOTO = 400000, MAX_PHOTOS = 40;

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-allow-headers": "authorization,content-type", "access-control-max-age": "86400" };
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const fail = (status, error, more) => json({ error, ...more }, status);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const AZ = "abcdefghijkmnpqrstuvwxyz23456789";
const rand = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => AZ[b % 32]).join("");
const hash = async s => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), b => b.toString(16).padStart(2, "0")).join("");

let made;
const setup = DB => made ??= DB.batch([
  "CREATE TABLE IF NOT EXISTS j (id TEXT PRIMARY KEY, k TEXT NOT NULL, rev INTEGER NOT NULL, name TEXT, main TEXT, data TEXT, updated INTEGER, reports INTEGER DEFAULT 0, why TEXT)",
  "CREATE TABLE IF NOT EXISTS p (id TEXT PRIMARY KEY, j TEXT NOT NULL, type TEXT, size INTEGER, made INTEGER, b TEXT)",
  "CREATE INDEX IF NOT EXISTS pj ON p (j, size)",
  "CREATE TABLE IF NOT EXISTS hits (k TEXT PRIMARY KEY, n INTEGER, t INTEGER)",
  "CREATE TABLE IF NOT EXISTS born (id TEXT PRIMARY KEY, t INTEGER)",
  "CREATE TABLE IF NOT EXISTS f (id TEXT PRIMARY KEY, t INTEGER, who TEXT, think TEXT, want TEXT)",
].map(q => DB.prepare(q))).catch(e => { made = null; throw e; });

// So many tries per hour for each visitor. Addresses are stored only as a scrambled code.
async function tooMany(req, env, what, max) {
  const hour = Math.floor(Date.now() / 36e5), k = `${what}:${hour}:${(await hash((env.ADMIN_KEY || "") + req.headers.get("cf-connecting-ip"))).slice(0, 20)}`;
  const r = await env.DB.prepare("INSERT INTO hits VALUES (?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n").bind(k, hour).first();
  if (r.n === 1) await env.DB.prepare("DELETE FROM hits WHERE t<?").bind(hour - 1).run();
  return r.n > max;
}
function imageType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}
function toText(b) { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); }
function toBytes(t) { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }

async function handle(req, env) {
  const url = new URL(req.url), [a, id, sub] = url.pathname.split("/").filter(Boolean), m = req.method, DB = env.DB;
  if (m === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (!DB) return fail(500, "The database isn't connected to the Worker yet.");
  await setup(DB);
  const key = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const isAdmin = async () => key && (env.ADMIN_KEY || "").length >= 8 && await hash(key) === await hash(env.ADMIN_KEY);

  if (a === "p" && id && m === "GET") {
    const r = await DB.prepare("SELECT type,b FROM p WHERE id=?").bind(id).first();
    if (!r) return fail(404, "No such photo.");
    return new Response(toBytes(r.b), { headers: { ...CORS, "content-type": r.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
  }
  if (a === "s" && id && m === "GET") { // link preview for Discord; people are sent on to the journal
    const r = /^[a-z0-9]{6,20}$/.test(id) ? await DB.prepare("SELECT name,main FROM j WHERE id=? AND rev>0").bind(id).first() : null;
    const to = SITE + (r ? "#j=" + id : ""), title = r?.name || "Survivor's journal";
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="theme-color" content="#5b3a20"><meta property="og:site_name" content="Survivor Journals"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="Private. Put it back.">${r?.main ? `<meta property="og:image" content="${esc(url.origin + "/" + r.main)}">` : ""}<meta http-equiv="refresh" content="0;url=${esc(to)}"></head><body><a href="${esc(to)}">Open the journal</a></body></html>`,
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300", "content-security-policy": "default-src 'none'", "x-content-type-options": "nosniff" } });
  }
  if (a === "feedback") { // anyone can send it, only the admin can read or delete it
    if (m === "POST" && !id) {
      const raw = await req.text(); if (raw.length > 8000) return fail(413, "That's too long.");
      let q; try { q = JSON.parse(raw); } catch { q = null; }
      const t = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "", who = t(q?.who, 60), think = t(q?.think, 1500), want = t(q?.want, 1500);
      if (!think && !want) return fail(400, "Write something first.");
      if (await tooMany(req, env, "feedback", 5)) return fail(429, "That's enough feedback for now. Try again in an hour.");
      if ((await DB.prepare("SELECT COUNT(*) n FROM f").first()).n >= 2000) return fail(507, "The feedback box is full right now.");
      await DB.prepare("INSERT INTO f VALUES (?,?,?,?,?)").bind(rand(12), Date.now(), who, think, want).run();
      return json({ ok: true });
    }
    if (m === "DELETE" && id) {
      if (await tooMany(req, env, "admin", 60)) return fail(429, "Too many tries. Wait an hour.");
      if (!await isAdmin()) return fail(401, "Wrong admin password.");
      await DB.prepare("DELETE FROM f WHERE id=?").bind(id).run();
      return json({ ok: true });
    }
    return fail(405, "Not allowed.");
  }
  if (a === "admin" && m === "GET") {
    if (await tooMany(req, env, "admin", 60)) return fail(429, "Too many tries. Wait an hour.");
    if (!await isAdmin()) return fail(401, "Wrong admin password.");
    const r = await DB.prepare("SELECT j.id,j.name,j.rowid n,(SELECT t FROM born WHERE born.id=j.id) born,j.updated,j.reports,j.why,length(j.data) len,COUNT(p.id) photos,COALESCE(SUM(p.size),0) bytes FROM j LEFT JOIN p ON p.j=j.id WHERE j.rev>0 GROUP BY j.id ORDER BY j.reports DESC,j.updated DESC LIMIT 1000").all();
    const f = await DB.prepare("SELECT * FROM f ORDER BY t DESC LIMIT 500").all();
    return json({ feedback: f.results, journals: r.results, bytes: r.results.reduce((n, x) => n + x.len + x.bytes * 4 / 3, 0) });
  }
  if (a !== "j") return fail(404, "Nothing here.");
  if (!id) {
    if (m !== "POST") return fail(405, "Not allowed.");
    if (await tooMany(req, env, "new", 15)) return fail(429, "Too many new journals from here. Try again in an hour.");
    const nid = rand(9), nk = rand(32);
    await DB.batch([DB.prepare("INSERT INTO j (id,k,rev,updated) VALUES (?,?,0,?)").bind(nid, await hash(nk), Date.now()), DB.prepare("INSERT INTO born VALUES (?,?)").bind(nid, Date.now())]);
    return json({ id: nid, key: nk });
  }
  const j = await DB.prepare(m === "GET" ? "SELECT k,rev,data FROM j WHERE id=?" : "SELECT k,rev FROM j WHERE id=?").bind(id).first();
  if (!j) return fail(404, "That journal doesn't exist.");
  const mine = key && await hash(key) === j.k;

  if (sub === "report" && m === "POST") {
    if (await tooMany(req, env, "report", 10)) return fail(429, "That's enough reports for now.");
    const why = String((await req.json().catch(() => ({}))).why || "").slice(0, 300);
    await DB.prepare("UPDATE j SET reports=reports+1,why=? WHERE id=?").bind(why, id).run();
    return json({ ok: true });
  }
  if (!sub && m === "GET") {
    if (!j.rev && !mine) return fail(404, "That journal isn't finished uploading.");
    if (url.searchParams.get("rev") === String(j.rev)) return json({ same: true, rev: j.rev, mine: !!mine });
    return json({ rev: j.rev, data: JSON.parse(j.data || "{}"), mine: !!mine });
  }
  if (!sub && m === "DELETE") {
    if (!mine && !await isAdmin()) return fail(401, "Wrong key.");
    await DB.batch([DB.prepare("DELETE FROM p WHERE j=?").bind(id), DB.prepare("DELETE FROM j WHERE id=?").bind(id)]);
    return json({ ok: true });
  }
  if (!mine) return fail(401, "Wrong key.");
  if (sub === "photos" && m === "POST") {
    if (+req.headers.get("content-length") > MAX_PHOTO) return fail(413, "That photo is too big.");
    const b = new Uint8Array(await req.arrayBuffer()), type = imageType(b);
    if (b.length > MAX_PHOTO) return fail(413, "That photo is too big.");
    if (!type) return fail(415, "That isn't a photo.");
    if (await tooMany(req, env, "photo", 150)) return fail(429, "Too many photos at once. Try again in an hour.");
    const c = await DB.prepare("SELECT COUNT(*) n FROM p WHERE j=?").bind(id).first();
    if (c.n >= MAX_PHOTOS * 2) return fail(413, "This journal is full of photos.");
    const pid = rand(20);
    await DB.prepare("INSERT INTO p VALUES (?,?,?,?,?,?)").bind(pid, id, type, b.length, Date.now(), toText(b)).run();
    return json({ path: "p/" + pid });
  }
  if (!sub && m === "PUT") {
    if (+req.headers.get("content-length") > MAX_JSON) return fail(413, "This journal has too much writing in it.");
    const raw = await req.text(); if (raw.length > MAX_JSON) return fail(413, "This journal has too much writing in it.");
    let q; try { q = JSON.parse(raw); } catch { return fail(400, "That didn't arrive in one piece."); }
    const d = q?.data; if (!d || typeof d !== "object" || Array.isArray(d)) return fail(400, "That isn't a journal.");
    const text = JSON.stringify(d), name = String(d.label || d.fields?.[0]?.v || "").slice(0, 60), main = /^p\/[a-z0-9]{8,40}$/.test(d.main) ? d.main : null;
    if ((text.match(/"p\/[a-z0-9]+"/g) || []).length > MAX_PHOTOS * 2) return fail(413, "Too many photos.");
    const r = await DB.prepare("UPDATE j SET data=?,name=?,main=?,updated=?,rev=rev+1 WHERE id=? AND rev=? RETURNING rev").bind(text, name, main, Date.now(), id, +q.rev || 0).first();
    if (!r) return fail(409, "Changed on another device.", { rev: j.rev });
    if (r.rev % 10 === 0) { // now and then, throw out photos the journal stopped using over a day ago
      const old = await DB.prepare("SELECT id FROM p WHERE j=? AND made<?").bind(id, Date.now() - 864e5).all(), gone = old.results.filter(p => !text.includes(p.id)).slice(0, 30);
      if (gone.length) await DB.batch(gone.map(p => DB.prepare("DELETE FROM p WHERE id=?").bind(p.id)));
    }
    return json({ rev: r.rev });
  }
  return fail(405, "Not allowed.");
}
export default {
  async fetch(req, env) {
    try { return await handle(req, env); }
    catch (e) { console.error(e); return fail(503, /daily/i.test(e?.message) ? "The free daily limit is used up. Sharing is back at midnight UTC." : "The server had a problem. Try again in a bit."); }
  },
};
