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
  "CREATE TABLE IF NOT EXISTS site (k TEXT PRIMARY KEY, v TEXT, t INTEGER)",
  "CREATE TABLE IF NOT EXISTS seen (d INTEGER, v TEXT, t INTEGER, j TEXT, w INTEGER, wrote INTEGER, PRIMARY KEY (d,v)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS days (d INTEGER PRIMARY KEY, people INTEGER, writers INTEGER, opens INTEGER)",
  "CREATE TABLE IF NOT EXISTS log (d INTEGER, t INTEGER, what TEXT, j TEXT)",
  "CREATE INDEX IF NOT EXISTS logd ON log (d)",
  "CREATE TABLE IF NOT EXISTS views (j TEXT PRIMARY KEY, n INTEGER, t INTEGER)",
  "CREATE TABLE IF NOT EXISTS gone (id TEXT PRIMARY KEY, name TEXT, t INTEGER, who TEXT)",
  "CREATE TABLE IF NOT EXISTS shelf (j TEXT PRIMARY KEY, ok INTEGER, t INTEGER, seen INTEGER, decided INTEGER, card TEXT, why TEXT)",
  "CREATE TABLE IF NOT EXISTS letter (id TEXT PRIMARY KEY, j TEXT, v TEXT, t INTEGER, seen INTEGER, a TEXT, at INTEGER)",
  "CREATE TABLE IF NOT EXISTS reply (id TEXT PRIMARY KEY, k TEXT, v TEXT, t INTEGER, seen INTEGER)",
  "CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, v TEXT)",
  "CREATE TABLE IF NOT EXISTS f (id TEXT PRIMARY KEY, t INTEGER, who TEXT, think TEXT, want TEXT)",
].map(q => DB.prepare(q))).catch(e => { made = null; throw e; });

// So many tries per hour for each visitor. Addresses are stored only as a scrambled code.
async function tooMany(req, env, what, max) {
  const hour = Math.floor(Date.now() / 36e5), k = `${what}:${hour}:${(await hash((env.ADMIN_KEY || "") + req.headers.get("cf-connecting-ip"))).slice(0, 20)}`;
  const r = await env.DB.prepare("INSERT INTO hits VALUES (?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n").bind(k, hour).first();
  if (r.n === 1) await env.DB.prepare("DELETE FROM hits WHERE t<?").bind(hour - 1).run();
  return r.n > max;
}
// Only wrong admin passwords are counted, so the real admin never gets locked out by using the page.
async function keepOut(req, env, ok) {
  const hour = Math.floor(Date.now() / 36e5), k = `wrong:${hour}:${(await hash((env.ADMIN_KEY || "") + req.headers.get("cf-connecting-ip"))).slice(0, 20)}`;
  const r = await env.DB.prepare("SELECT n FROM hits WHERE k=?").bind(k).first();
  if (r?.n >= 30) return fail(429, "Too many tries. Wait an hour.");
  if (ok) return null;
  await tooMany(req, env, "wrong", 30); return fail(401, "Wrong admin password.");
}
const today = () => Math.floor((Date.now() + 5 * 36e5) / 864e5); // days start at midnight in Pakistan
const str = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";
function siteWords(q) { // the words on the front page that the admin can change
  const list = (v, n, f) => (Array.isArray(v) ? v : []).slice(0, n).map(f).filter(Boolean), at = v => Number.isFinite(v) && v > 0 && v < 4e12 ? Math.floor(v) : 0;
  return {
    news: { on: !!q?.news?.on, tag: str(q?.news?.tag, 60), until: at(q?.news?.until), lines: list(q?.news?.lines, 20, x => str(x, 400)) },
    plans: { on: !!q?.plans?.on, name: str(q?.plans?.name, 60), state: str(q?.plans?.state, 60), when: str(q?.plans?.when, 120), foot: str(q?.plans?.foot, 300), list: list(q?.plans?.list, 20, x => Array.isArray(x) && (str(x[0], 60) || str(x[1], 400)) ? [str(x[0], 60), str(x[1], 400)] : null) },
    notes: { on: !!q?.notes?.on, list: list(q?.notes?.list, 30, x => str(x?.text, 2000) ? { t: at(x.t), text: str(x.text, 2000) } : null) },
  };
}
// ---- words that can't be sent in feedback or reports. The list is in the database, not here, so it can't be read by the people it stops.
// "word" stops that word and its endings, "*word*" stops it inside longer words too, and a phrase is matched with or without its spaces.
function plain(text) {
  let s = text.normalize("NFKD").replace(/[\u0300-\u036f\u200b-\u200f\ufeff]/g, "").toLowerCase();
  s = s.replace(/[а-я]/g, c => ({ а: "a", е: "e", о: "o", с: "c", р: "p", х: "x", у: "y", і: "i", к: "k", т: "t", в: "b", н: "h", м: "m" })[c] || c);
  s = s.replace(/(?<=[a-z*])[!|](?=[a-z*])/g, "i").replace(/@/g, "a").replace(/\$(?=[a-z$])|(?<=[a-z$])\$/g, "s");
  s = s.replace(/[a-z0-9*]*[a-z][a-z0-9*]*/g, x => x.replace(/[013457]/g, c => "oieast"["013457".indexOf(c)]));
  s = s.replace(/['’`]/g, "").replace(/[^a-z0-9*]+/g, " ");
  return s.replace(/(?<![a-z0-9*])(?:[a-z*] ){2,}[a-z*](?![a-z0-9*])/g, x => x.replace(/ /g, "")); // l i k e  t h i s
}
function wordRule(w) {
  const open = w.startsWith("*"), end = w.endsWith("*"), parts = w.replace(/\*/g, "").match(/([a-z])\1*|[0-9]| +/g) || [];
  const body = parts.map((p, i) => p[0] === " " ? " *" : (i && parts[i - 1][0] !== " " ? `[${p[0]}*]` : p[0]) + `{${p.length},}`).join(""); // f**k counts too
  return body && new RegExp((open ? "" : "(?<![a-z0-9])") + body + (end ? "" : "(?:s|z|es|ed|er|ers|ing)?(?![a-z0-9])"));
}
const wordList = v => [...new Set((Array.isArray(v) ? v : []).map(x => str(x, 60).toLowerCase().replace(/[^a-z0-9* ]/g, "").replace(/ +/g, " ").trim()).filter(x => /[a-z]{2}/.test(x)))].slice(0, 600);
async function rude(DB, ...texts) {
  const r = await DB.prepare("SELECT v FROM site WHERE k='blocked'").first(), rules = r ? wordList(JSON.parse(r.v)).map(wordRule).filter(Boolean) : [];
  return texts.some(t => { const s = plain(t); return rules.some(x => x.test(s)); });
}
const totals = DB => DB.prepare("SELECT (SELECT COALESCE(SUM(people),0) FROM days) visits,(SELECT COUNT(*) FROM j WHERE rev>0) journals").first(); // one visit per person per day
const RUDE = "That can't be sent. No cussing, slurs, threats or harassment. Say it nicely and try again.";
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
    const to = SITE + "#j=" + encodeURIComponent(id), title = r ? r.name || "Survivor's journal" : "This journal isn't shared anymore";
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="theme-color" content="#5b3a20"><meta property="og:site_name" content="Survivor Journals"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${r ? "Private. Put it back." : "Ask whoever sent this for a new link."}">${r?.main ? `<meta property="og:image" content="${esc(url.origin + "/" + r.main)}">` : ""}<meta http-equiv="refresh" content="0;url=${esc(to)}"></head><body><a href="${esc(to)}">Open the journal</a></body></html>`,
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": r ? "public, max-age=300" : "no-store", "content-security-policy": "default-src 'none'", "x-content-type-options": "nosniff" } });
  }
  if (a === "site") {
    if (m === "GET") { const r = await DB.prepare("SELECT v FROM site WHERE k='words'").first(); return json({ words: r ? JSON.parse(r.v) : null, ...await totals(DB) }); }
    if (m !== "PUT") return fail(405, "Not allowed.");
    const no = await keepOut(req, env, await isAdmin()); if (no) return no;
    const raw = await req.text(); if (raw.length > 120000) return fail(413, "That's too much writing for the front page.");
    let q; try { q = JSON.parse(raw); } catch { return fail(400, "That didn't arrive in one piece."); }
    const words = siteWords(q);
    await DB.prepare("INSERT INTO site VALUES ('words',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,t=excluded.t").bind(JSON.stringify(words), Date.now()).run();
    return json({ words });
  }
  if (a === "blocked") { // the admin's list of words that can't be sent
    const no = await keepOut(req, env, await isAdmin()); if (no) return no;
    if (m === "PUT") {
      const q = await req.json().catch(() => ({})), list = wordList(q?.list);
      await DB.prepare("INSERT INTO site VALUES ('blocked',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,t=excluded.t").bind(JSON.stringify(list), Date.now()).run();
      return json({ list });
    }
    if (m !== "GET") return fail(405, "Not allowed.");
    const r = await DB.prepare("SELECT v FROM site WHERE k='blocked'").first(); return json({ list: r ? JSON.parse(r.v) : [] });
  }
  if (a === "shelf") { // the community shelf: the front page shows each journal's cover as it was when the admin said yes
    if (m === "GET" && !id) {
      const r = await DB.prepare("SELECT shelf.j,shelf.card FROM shelf JOIN j ON j.id=shelf.j WHERE shelf.ok=1 AND j.rev>0 ORDER BY shelf.decided DESC LIMIT 200").all();
      return json({ shelf: r.results.map(x => ({ ...JSON.parse(x.card || "{}"), id: x.j })) });
    }
    if (m === "PUT" && id) {
      const no = await keepOut(req, env, await isAdmin()); if (no) return no;
      const q = await req.json().catch(() => ({})), ok = q?.ok === 1 ? 1 : 2, r = await DB.prepare("SELECT j.rev,j.data FROM shelf JOIN j ON j.id=shelf.j WHERE shelf.j=?").bind(id).first();
      if (!r) return fail(404, "They took it back, or the journal is gone.");
      if (ok === 1 && q.rev !== r.rev) return fail(409, "It changed while you were looking. Read it again first.");
      const d = JSON.parse(r.data || "{}"), list = Array.isArray(d.stickers) ? d.stickers.slice(0, 10) : [];
      const card = { label: String(d.label || d.fields?.[0]?.v || "").slice(0, 60), cover: str(d.cover, 20), stickers: list.map(s => ({ k: str(s?.k, 40), x: +s?.x || 0, y: +s?.y || 0, r: +s?.r || 0, s: +s?.s || 0 })) };
      await DB.prepare("UPDATE shelf SET ok=?,seen=?,decided=?,card=?,why=? WHERE j=?").bind(ok, r.rev, Date.now(), JSON.stringify(card), ok === 2 ? str(q.why, 300) : "", id).run();
      return json({ ok: true });
    }
    return fail(405, "Not allowed.");
  }
  if (a === "ping" && m === "POST") { // a visitor is here. The code is random and changes every day: no names, addresses or places are kept
    const raw = await req.text(); let q; try { q = JSON.parse(raw.slice(0, 300)) || {}; } catch { q = {}; }
    const v = /^[a-z0-9]{12,24}$/.test(q.v || "") ? String(q.v) : "", jid = /^[a-z0-9]{6,20}$/.test(q.j || "") ? String(q.j) : "", wr = q.w ? 1 : 0, d = today(), now = Date.now();
    if (!v) return fail(400, "No.");
    const old = await DB.prepare("SELECT t,j,w,wrote FROM seen WHERE d=? AND v=?").bind(d, v).first(), go = [], log = (what, x) => go.push(DB.prepare("INSERT INTO log VALUES (?,?,?,?)").bind(d, now, what, x));
    if (!old) {
      if (await tooMany(req, env, "visit", 40)) return json({ ok: true });
      go.push(DB.prepare("INSERT OR IGNORE INTO seen VALUES (?,?,?,?,?,?)").bind(d, v, now, jid, wr, wr), DB.prepare("INSERT INTO days VALUES (?,1,?,0) ON CONFLICT(d) DO UPDATE SET people=people+1,writers=writers+?").bind(d, wr, wr), DB.prepare("DELETE FROM seen WHERE d<?").bind(d - 1), DB.prepare("DELETE FROM log WHERE d<?").bind(d - 60));
      log("came", ""); if (wr) log("wrote", jid);
    } else if (now - old.t > 45000 || (now - old.t > 2000 && (old.j !== jid || old.w !== wr))) {
      go.push(DB.prepare("UPDATE seen SET t=?,j=?,w=?,wrote=MAX(wrote,?) WHERE d=? AND v=?").bind(now, jid, wr, wr, d, v));
      if (now - old.t > 15 * 6e4) log("back", "");
      if (wr && !old.wrote) log("wrote", jid), go.push(DB.prepare("UPDATE days SET writers=writers+1 WHERE d=?").bind(d));
    }
    if ((q.o || q.r) && jid && await DB.prepare("SELECT 1 x FROM j WHERE id=? AND rev>0").bind(jid).first() && !await tooMany(req, env, "open", 120)) {
      if (q.o) log("opened", jid), go.push(DB.prepare("INSERT INTO days VALUES (?,0,0,1) ON CONFLICT(d) DO UPDATE SET opens=opens+1").bind(d));
      if (q.r) go.push(DB.prepare("INSERT INTO views VALUES (?,1,?) ON CONFLICT(j) DO UPDATE SET n=n+1,t=excluded.t").bind(jid, now)); // r: this browser never read it before, so everyone counts once
    }
    if (go.length) await DB.batch(go);
    return json({ ok: true });
  }
  if (a === "live" && m === "GET") {
    const no = await keepOut(req, env, await isAdmin()); if (no) return no;
    const d = today(), r = await DB.prepare("SELECT seen.j,seen.w,j.name FROM seen LEFT JOIN j ON j.id=seen.j WHERE seen.d>=? AND seen.t>?").bind(d - 1, Date.now() - 200000).all();
    const on = {}; for (const x of r.results) if (x.j && x.name !== null) (on[x.j] ??= { id: x.j, name: x.name, reading: 0, writing: 0 })[x.w ? "writing" : "reading"]++;
    const days = await DB.prepare("SELECT * FROM days ORDER BY d DESC LIMIT 60").all();
    return json({ ...await totals(DB), waiting: (await DB.prepare("SELECT COUNT(*) n FROM shelf WHERE ok=0").first()).n, now: r.results.length, writing: r.results.filter(x => x.w).length, reading: r.results.filter(x => x.j && !x.w).length, on: Object.values(on), today: d, days: days.results });
  }
  if (a === "log" && id && m === "GET") { // what happened on one day, without saying who
    const no = await keepOut(req, env, await isAdmin()); if (no) return no;
    const r = await DB.prepare("SELECT log.t,log.what,log.j,COALESCE(j.name,(SELECT name FROM gone WHERE gone.id=log.j)) name,j.id IS NOT NULL there FROM log LEFT JOIN j ON j.id=log.j WHERE log.d=? ORDER BY log.t DESC LIMIT 1000").bind(+id || 0).all();
    return json({ log: r.results });
  }
  if (a === "mark" && id && m === "PUT") { // the admin's own note on a journal or piece of feedback, or clearing reports
    const no = await keepOut(req, env, await isAdmin()); if (no) return no;
    const q = await req.json().catch(() => ({})), v = str(q?.v, 300);
    if (q?.clear) await DB.prepare("UPDATE j SET reports=0,why=NULL WHERE id=?").bind(id).run();
    else if (v) await DB.prepare("INSERT INTO notes VALUES (?,?) ON CONFLICT(id) DO UPDATE SET v=excluded.v").bind(id, v).run();
    else await DB.prepare("DELETE FROM notes WHERE id=?").bind(id).run();
    return json({ ok: true });
  }
  if (a === "feedback") { // anyone can send it, only the admin can read or delete it
    if (m === "POST" && !id) {
      const raw = await req.text(); if (raw.length > 8000) return fail(413, "That's too long.");
      let q; try { q = JSON.parse(raw); } catch { q = null; }
      const t = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "", who = t(q?.who, 60), think = t(q?.think, 1500), want = t(q?.want, 1500);
      if (!think && !want) return fail(400, "Write something first.");
      if (await rude(DB, who, think, want)) return fail(422, RUDE); // nothing is kept
      if (await tooMany(req, env, "feedback", 5)) return fail(429, "That's enough feedback for now. Try again in an hour.");
      if ((await DB.prepare("SELECT COUNT(*) n FROM f").first()).n >= 2000) return fail(507, "The feedback box is full right now.");
      const fid = rand(12), ticket = rand(24); // the sender's browser keeps the ticket, so a reply can find its way back without knowing who they are
      await DB.batch([DB.prepare("INSERT INTO f VALUES (?,?,?,?,?)").bind(fid, Date.now(), who, think, want), DB.prepare("INSERT INTO reply VALUES (?,?,NULL,NULL,NULL)").bind(fid, await hash(ticket))]);
      return json({ ok: true, ticket: fid + "." + ticket });
    }
    if (m === "DELETE" && id) {
      const no = await keepOut(req, env, await isAdmin()); if (no) return no;
      await DB.batch([DB.prepare("DELETE FROM f WHERE id=?").bind(id), DB.prepare("DELETE FROM notes WHERE id=?").bind(id), DB.prepare("DELETE FROM reply WHERE id=?").bind(id)]);
      return json({ ok: true });
    }
    return fail(405, "Not allowed.");
  }
  if (a === "letter") { // private notes from the admin to the owner of a journal; the owner can answer each one once
    const q = await req.json().catch(() => ({}));
    if (m === "POST" && id === "mine") { // an owner's browser asks with the keys of its journals
      const out = [];
      for (const x of (Array.isArray(q?.owns) ? q.owns : []).slice(0, 12)) {
        const [jid, k] = String(x).slice(0, 120).split("."); if (!jid || !k) continue;
        const j = await DB.prepare("SELECT k,name FROM j WHERE id=?").bind(jid).first(); if (!j || j.k !== await hash(k)) continue;
        const r = await DB.prepare("SELECT id,v,t,seen,a FROM letter WHERE j=? ORDER BY t DESC LIMIT 20").bind(jid).all();
        if (q.seen) await DB.prepare("UPDATE letter SET seen=? WHERE j=? AND seen IS NULL").bind(Date.now(), jid).run();
        if (q.a && q.id) {
          const text = str(q.a, 1500); if (!text) return fail(400, "Write something first.");
          if (await rude(DB, text)) return fail(422, RUDE);
          if (await tooMany(req, env, "answer", 20)) return fail(429, "That's enough for now. Try again in an hour.");
          const ok = await DB.prepare("UPDATE letter SET a=?,at=? WHERE id=? AND j=? AND a IS NULL RETURNING id").bind(text, Date.now(), str(q.id, 20), jid).first();
          return ok ? json({ ok: true }) : fail(409, "You already answered that one.");
        }
        out.push(...r.results.map(l => ({ ...l, j: jid, name: j.name })));
      }
      return json({ letters: out });
    }
    const no = await keepOut(req, env, await isAdmin()); if (no) return no;
    if (m === "POST" && id) {
      const v = str(q?.v, 1500); if (!v) return fail(400, "Write something first.");
      if (!await DB.prepare("SELECT 1 x FROM j WHERE id=? AND rev>0").bind(id).first()) return fail(404, "That journal isn't shared anymore.");
      await DB.prepare("INSERT INTO letter VALUES (?,?,?,?,NULL,NULL,NULL)").bind(rand(12), id, v, Date.now()).run();
      return json({ ok: true });
    }
    if (m === "DELETE" && id) { await DB.prepare("DELETE FROM letter WHERE id=?").bind(id).run(); return json({ ok: true }); }
    return fail(405, "Not allowed.");
  }
  if (a === "reply") {
    if (m === "PUT" && id) { // the admin answers a piece of feedback, or takes the answer back with an empty one
      const no = await keepOut(req, env, await isAdmin()); if (no) return no;
      const v = str((await req.json().catch(() => ({})))?.v, 1500), r = await DB.prepare("UPDATE reply SET v=?,t=?,seen=NULL WHERE id=? RETURNING id").bind(v || null, v ? Date.now() : null, id).first();
      return r ? json({ ok: true }) : fail(404, "This one can't be replied to.");
    }
    if (m === "POST" && !id) { // a visitor's browser asks whether any of its tickets got an answer; "seen" says it was opened
      const q = await req.json().catch(() => ({})), out = [], alive = [];
      for (const x of (Array.isArray(q?.tickets) ? q.tickets : []).slice(0, 10)) {
        const [fid, ticket] = String(x).slice(0, 60).split("."); if (!fid || !ticket) continue;
        const r = await DB.prepare("SELECT reply.v,reply.t,reply.seen,f.think,f.want FROM reply JOIN f ON f.id=reply.id WHERE reply.id=? AND reply.k=?").bind(fid, await hash(ticket)).first();
        if (!r) continue;
        alive.push(x);
        if (!r.v) continue;
        if (q.seen && !r.seen) await DB.prepare("UPDATE reply SET seen=? WHERE id=?").bind(Date.now(), fid).run();
        out.push({ id: fid, v: r.v, t: r.t, seen: !!r.seen, think: r.think, want: r.want });
      }
      return json({ replies: out, alive });
    }
    return fail(405, "Not allowed.");
  }
  if (a === "admin" && m === "GET") {
    const no = await keepOut(req, env, await isAdmin()); if (no) return no;
    const r = await DB.prepare("SELECT j.id,j.name,j.rowid n,(SELECT t FROM born WHERE born.id=j.id) born,(SELECT v FROM notes WHERE notes.id=j.id) note,(SELECT views.n FROM views WHERE views.j=j.id) views,j.updated,j.reports,j.why,length(j.data) len,COUNT(p.id) photos,COALESCE(SUM(p.size),0) bytes FROM j LEFT JOIN p ON p.j=j.id WHERE j.rev>0 GROUP BY j.id ORDER BY j.reports DESC,j.updated DESC LIMIT 1000").all();
    const f = await DB.prepare("SELECT f.*,(SELECT v FROM notes WHERE notes.id=f.id) mark,reply.id IS NOT NULL can,reply.v reply,reply.t replied,reply.seen FROM f LEFT JOIN reply ON reply.id=f.id ORDER BY f.t DESC LIMIT 500").all();
    const g = await DB.prepare("SELECT * FROM gone ORDER BY t DESC LIMIT 100").all();
    const s = await DB.prepare("SELECT shelf.j,shelf.ok,shelf.t,shelf.seen,shelf.why,j.name,j.rev,j.updated,json_extract(j.data,'$.cover') cover,json_extract(j.data,'$.stickers') stickers FROM shelf JOIN j ON j.id=shelf.j WHERE j.rev>0 ORDER BY shelf.t LIMIT 500").all();
    const parsed = t => { try { return JSON.parse(t) || []; } catch { return []; } };
    const l = await DB.prepare("SELECT letter.*,j.name FROM letter JOIN j ON j.id=letter.j ORDER BY letter.t DESC LIMIT 300").all();
    return json({ letters: l.results, shelf: s.results.map(x => ({ ...x, stickers: parsed(x.stickers) })), feedback: f.results, gone: g.results, journals: r.results, bytes: r.results.reduce((n, x) => n + x.len + x.bytes * 4 / 3, 0) });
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
    if (await rude(DB, why)) return fail(422, RUDE);
    await DB.prepare("UPDATE j SET reports=reports+1,why=? WHERE id=?").bind(why, id).run();
    return json({ ok: true });
  }
  if (!sub && m === "GET") {
    if (!j.rev && !mine) return fail(404, "That journal isn't finished uploading.");
    const own = mine ? { shelf: await DB.prepare("SELECT ok,decided,why FROM shelf WHERE j=?").bind(id).first(), reads: (await DB.prepare("SELECT n FROM views WHERE j=?").bind(id).first())?.n || 0 } : {}; // only the owner is told about their request and how many people read it
    if (url.searchParams.get("rev") === String(j.rev)) return json({ same: true, rev: j.rev, mine: !!mine, ...own });
    return json({ rev: j.rev, data: JSON.parse(j.data || "{}"), mine: !!mine, ...own });
  }
  if (!sub && m === "DELETE") {
    if (!mine) { const no = await keepOut(req, env, await isAdmin()); if (no) return no; }
    await DB.batch([ // removed names are kept for 30 days, so the admin can tell what happened to a dead link
      DB.prepare("INSERT OR REPLACE INTO gone SELECT id,name,?,? FROM j WHERE id=? AND rev>0").bind(Date.now(), mine ? "owner" : "admin", id), DB.prepare("DELETE FROM gone WHERE t<?").bind(Date.now() - 30 * 864e5),
      ...["p WHERE j", "j WHERE id", "views WHERE j", "notes WHERE id", "born WHERE id", "shelf WHERE j", "letter WHERE j"].map(x => DB.prepare(`DELETE FROM ${x}=?`).bind(id))]);
    return json({ ok: true });
  }
  if (!mine) return fail(401, "Wrong key.");
  if (sub === "shelf" && m === "PUT") {
    const q = await req.json().catch(() => ({}));
    if (!q?.on) { await DB.prepare("DELETE FROM shelf WHERE j=?").bind(id).run(); return json({ ok: true }); }
    if (!j.rev) return fail(400, "Share it first.");
    if (await tooMany(req, env, "shelf", 15)) return fail(429, "That's enough asking for now. Try again in an hour.");
    await DB.prepare("INSERT INTO shelf (j,ok,t,seen,why) VALUES (?,0,?,0,'') ON CONFLICT(j) DO UPDATE SET ok=0,t=excluded.t,why='' WHERE ok=2").bind(id, Date.now()).run();
    return json({ ok: true });
  }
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
