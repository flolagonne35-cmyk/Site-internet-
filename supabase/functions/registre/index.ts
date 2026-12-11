// ROLF — API privée du livre de police, utilisée par la page registre.html.
//
// Connexion : le mot de passe (secret REGISTRE_PASSWORD) est envoyé UNE fois (en-tête
// x-registre-password) ; la réponse donne une session signée (8 h) et un jeton « appareil connu »
// (1 an), tous deux signés avec une clé tirée du mot de passe et de la clé serveur.
// → Changer REGISTRE_PASSWORD déconnecte tout le monde et invalide tous les appareils
//   (bouton d'urgence en cas de vol de téléphone).
// Anti-devinette (supabase/securite.sql) : 10 essais faux par adresse en 15 min → bloquée 15 min ;
// 20 sur tout le site → alerte 1 h (seuls les appareils connus entrent) ; 50 en 24 h → 24 h / 7 j.
// Chaque essai faux attend 1 s. Un jeton signé faux compte comme un essai faux.
// Sans session ni mot de passe valides, rien n'est lisible : la table est fermée à la clé publique.
//   GET    → toutes les lignes
//   POST   → ajoute une ligne saisie à la main (achat hors site, vente en direct…)
//   PATCH  → complète une ligne (partie entrée, remarques…)
// Pas de DELETE : un registre légal ne s'efface pas, on annote dans « remarques ».

const DB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
// Server key: the legacy service_role JWT, or the new secret key (sb_secret_…) that Supabase now
// provides in SUPABASE_SECRET_KEYS. A new key is not a JWT: it goes in « apikey » only.
function serverKey(): string {
  try {
    const k = String(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? "");
    if (k) return k;                     // new secret key first: legacy keys may be switched off
  } catch { /* not set */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const DB_KEY = serverKey();
const DB_AUTH: Record<string, string> = DB_KEY.startsWith("eyJ") ? { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}` } : { apikey: DB_KEY };
const PASSWORD = Deno.env.get("REGISTRE_PASSWORD") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://maisonrolf.com,https://www.maisonrolf.com,https://rolf.flolagonne35.workers.dev,https://flolagonne35-cmyk.github.io").split(",").map((s) => s.trim());

// Champs modifiables depuis la page (jamais id, created_at, stripe_session, unite, source).
const EDITABLE = [
  "date_reception", "fournisseur", "adresse_fournisseur", "facture_achat", "ref", "marque", "designation", "taille",
  "metal", "titre", "poids_g", "poincon", "date_vente", "client_nom", "client_adresse", "commande", "prix_vente",
  "mode_sortie", "remarques",
];

function cors(origin: string | null) {
  const allow = origin && (ALLOWED_ORIGINS.includes(origin) || origin.startsWith("http://localhost")) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-registre-password, x-registre-session, x-registre-device, authorization, apikey, x-client-info",
    "Access-Control-Expose-Headers": "x-registre-session, x-registre-device",
    "Vary": "Origin",
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });
}

async function same(a: string, b: string) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}

function pick(body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of EDITABLE) {
    if (!Object.prototype.hasOwnProperty.call(body, k)) continue;
    let v = body[k];
    if (v !== null && typeof v === "object") continue;          // jamais d'objet caché dans une case
    if (typeof v === "string") v = v.trim().slice(0, 500).replace(/</g, "‹").replace(/>/g, "›").replace(/`/g, "ʼ");
    if (v === "") v = null;
    out[k] = v;
  }
  return out;
}

function db(path: string, init: RequestInit = {}) {
  return fetch(`${DB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...DB_AUTH, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers ?? {}) },
  });
}

const MAX_BODY = 10 * 1024;                     // 10 Ko : une ligne de registre, jamais plus
const SESSION_MS = 8 * 3600 * 1000;
const DEVICE_MS = 365 * 24 * 3600 * 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let keyPromise: Promise<CryptoKey> | null = null;
function signingKey() {
  // dérivée du mot de passe ET de la clé serveur : changer le mot de passe invalide tous les jetons
  keyPromise ??= crypto.subtle.digest("SHA-256", new TextEncoder().encode(`rolf-registre|${PASSWORD}|${DB_KEY}`))
    .then((raw) => crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]));
  return keyPromise;
}
async function sign(kind: "s" | "d", ms: number) {
  const body = b64u(new TextEncoder().encode(JSON.stringify({ k: kind, exp: Date.now() + ms, n: crypto.randomUUID() })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(), new TextEncoder().encode(body)));
  return `${body}.${b64u(sig)}`;
}
// "ok" | "absent" | "expired" | "forged"
async function checkToken(tok: string | null, kind: "s" | "d") {
  if (!tok) return "absent";
  const m = /^([A-Za-z0-9_-]{10,400})\.([A-Za-z0-9_-]{43})$/.exec(tok);
  if (!m) return "forged";
  const sig = Uint8Array.from(atob(m[2].replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify("HMAC", await signingKey(), sig, new TextEncoder().encode(m[1])))) return "forged";
  try {
    const p = JSON.parse(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (p.k !== kind) return "forged";
    return typeof p.exp === "number" && p.exp > Date.now() ? "ok" : "expired";
  } catch { return "forged"; }
}

function clientIp(req: Request) {
  return (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ??
    (req.headers.get("x-forwarded-for") ?? "").split(",")[0]).trim().slice(0, 64) || "inconnue";
}
async function rpc(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${DB_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { ...DB_AUTH, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`rpc ${name} ${res.status}`);
  return res.json();
}
async function denied(req: Request, origin: string | null, ip: string, status = 401, msg = "Mot de passe incorrect.") {
  if (status === 401) await rpc("registre_fail", { p_ip: ip }).catch(() => {});
  await sleep(1000);                              // freine les essais au hasard
  return json({ error: msg }, status, origin);
}

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });
  if (!PASSWORD || !DB_URL || !DB_KEY) return json({ error: "Registre non configuré." }, 503, origin);
  if (!["GET", "POST", "PATCH"].includes(req.method)) return json({ error: "Méthode non autorisée." }, 405, origin);
  const ip = clientIp(req);

  // Taille maximum : refusé avant toute lecture
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY) return json({ error: "Requête trop grande." }, 413, origin);
  const raw = req.method === "GET" ? "" : await req.text();
  if (raw.length > MAX_BODY) return json({ error: "Requête trop grande." }, 413, origin);

  const session = await checkToken(req.headers.get("x-registre-session"), "s");
  const device = await checkToken(req.headers.get("x-registre-device"), "d");
  if (session === "forged" || device === "forged") return denied(req, origin, ip);   // faux jeton = essai faux
  let issue = false;
  if (session !== "ok") {
    const pw = req.headers.get("x-registre-password");
    if (!pw) return json({ error: "Session expirée, reconnectez-vous." }, 401, origin);
    let allowed = false;
    try { allowed = await rpc("registre_gate", { p_ip: ip, p_known_device: device === "ok" }); } catch { allowed = false; }
    if (!allowed) return denied(req, origin, ip, 429, "Trop d'essais. Connexion bloquée un moment.");
    if (!(await same(pw, PASSWORD))) return denied(req, origin, ip);
    issue = true;
  }
  const extra: Record<string, string> = issue
    ? { "x-registre-session": await sign("s", SESSION_MS), "x-registre-device": device === "ok" ? req.headers.get("x-registre-device")! : await sign("d", DEVICE_MS) }
    : {};
  const reply = async (res: Response) => {
    const r = json(await res.json(), res.status, origin);
    for (const [k, v] of Object.entries(extra)) r.headers.set(k, v);
    return r;
  };

  if (req.method === "GET") return reply(await db("livre_police?select=*&order=id.asc"));

  let body: Record<string, unknown> = {};
  try { const p = raw ? JSON.parse(raw) : {}; body = p && typeof p === "object" && !Array.isArray(p) ? p : {}; } catch { body = {}; }
  if (req.method === "POST") {
    const row: Record<string, unknown> = { ...pick(body), source: "manuel" };
    if (!row.ref) return json({ error: "La référence est obligatoire." }, 400, origin);
    return reply(await db("livre_police", { method: "POST", body: JSON.stringify(row) }));
  }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: "Ligne inconnue." }, 400, origin);
  const fields = pick(body);
  if (!Object.keys(fields).length) return json({ error: "Rien à modifier." }, 400, origin);
  return reply(await db(`livre_police?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(fields) }));
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
