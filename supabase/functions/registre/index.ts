// ROLF — API privée du livre de police, utilisée par la page registre.html.
//
// Protégée par un mot de passe (secret REGISTRE_PASSWORD), envoyé dans l'en-tête
// x-registre-password. Sans lui, rien n'est lisible : la table est fermée à la clé publique.
//   GET    → toutes les lignes
//   POST   → ajoute une ligne saisie à la main (achat hors site, vente en direct…)
//   PATCH  → complète une ligne (partie entrée, remarques…)
// Pas de DELETE : un registre légal ne s'efface pas, on annote dans « remarques ».

const DB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const DB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const PASSWORD = Deno.env.get("REGISTRE_PASSWORD") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://flolagonne35-cmyk.github.io,https://maisonrolf.com,https://www.maisonrolf.com,https://rolf.flolagonne35.workers.dev").split(",").map((s) => s.trim());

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
    "Access-Control-Allow-Headers": "content-type, x-registre-password, authorization, apikey, x-client-info",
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
    if (!(k in body)) continue;
    let v = body[k];
    if (typeof v === "string") v = v.trim().slice(0, 500);
    if (v === "") v = null;
    out[k] = v;
  }
  return out;
}

function db(path: string, init: RequestInit = {}) {
  return fetch(`${DB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}`, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers ?? {}) },
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });
  if (!PASSWORD || !(await same(req.headers.get("x-registre-password") ?? "", PASSWORD))) {
    await new Promise((r) => setTimeout(r, 800)); // freine les essais au hasard
    return json({ error: "Mot de passe incorrect." }, 401, origin);
  }

  if (req.method === "GET") {
    const res = await db("livre_police?select=*&order=id.asc");
    return json(await res.json(), res.status, origin);
  }

  const body = await req.json().catch(() => ({}));
  if (req.method === "POST") {
    const row = { ...pick(body), source: "manuel" };
    if (!row.ref) return json({ error: "La référence est obligatoire." }, 400, origin);
    const res = await db("livre_police", { method: "POST", body: JSON.stringify(row) });
    return json(await res.json(), res.status, origin);
  }
  if (req.method === "PATCH") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return json({ error: "Ligne inconnue." }, 400, origin);
    const fields = pick(body);
    if (!Object.keys(fields).length) return json({ error: "Rien à modifier." }, 400, origin);
    const res = await db(`livre_police?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(fields) });
    return json(await res.json(), res.status, origin);
  }
  return json({ error: "Méthode non autorisée." }, 405, origin);
});
