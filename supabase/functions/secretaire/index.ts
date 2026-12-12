// ROLF — la secrétaire IA, sur Telegram (conversation privée avec Florian).
//   POST (webhook Telegram)          : un message de Florian → Claude répond, en lisant les commandes avec ses outils
//   POST {"brief":"hier"} + x-recap-key = REGISTRE_PASSWORD : le bilan de 8h (lancé par .github/workflows/bilan.yml)
//   GET  ?setup=1                    : (ré)inscrit l'adresse du webhook chez Telegram ; ne renvoie aucune donnée
// Sécurité :
//   • Telegram signe chaque appel avec un jeton secret (dérivé du jeton du bot) : sans lui, 401 ;
//   • seule la conversation TELEGRAM_CHAT_ID reçoit des réponses. Tant qu'il n'est pas réglé, le bot répond
//     seulement « votre numéro de conversation est … » (aucune donnée) ;
//   • les outils ne font que LIRE (factures, Stripe, catalogue public) : aucun remboursement, aucun envoi, aucune écriture ;
//   • jamais d'adresse, de téléphone ou d'e-mail de client dans les réponses (les outils ne les donnent pas).
// Secrets Supabase : TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ANTHROPIC_API_KEY, REGISTRE_PASSWORD, STRIPE_SECRET_KEY,
// SUPABASE_URL / SUPABASE_SECRET_KEYS. Sans TELEGRAM_BOT_TOKEN ou ANTHROPIC_API_KEY, elle dort.
import Anthropic from "npm:@anthropic-ai/sdk@1.16.0";

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://maisonrolf.com").replace(/\/$/, "");
const MODEL = "claude-sonnet-5-5";
const MAX_STEPS = 6;
const JSON_H = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const env = (k: string) => Deno.env.get(k) ?? "";
const dbUrl = () => env("SUPABASE_URL").replace(/\/$/, "");
function serverKey(): string {
  try {
    const k = String(JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default ?? "");
    if (k) return k;
  } catch { /* not set */ }
  return env("SUPABASE_SERVICE_ROLE_KEY");
}
function sameKey(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function webhookSecret(): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rolf-telegram:" + env("TELEGRAM_BOT_TOKEN")));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const tg = (method: string, body: unknown) => fetch(`https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/${method}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const say = (chat: number | string, text: string) => tg("sendMessage", { chat_id: chat, text: text.slice(0, 4000) });

// ---------- dates (Paris) ----------
function parisMidnight(y: number, m: number, d: number): Date {
  const guess = new Date(Date.UTC(y, m - 1, d));
  const off = new Date(guess.toLocaleString("en-US", { timeZone: "Europe/Paris" })).getTime() - new Date(guess.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return new Date(guess.getTime() - off);
}
const DAY = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export function todayParis(now = new Date()): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
function plusDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function range(from: string, to: string): [Date, Date] | null {
  if (!DAY.test(from) || !DAY.test(to) || to < from) return null;
  const [a, b, c] = from.split("-").map(Number);
  const [x, y, z] = plusDays(to, 1).split("-").map(Number);
  return [parisMidnight(a, b, c), parisMidnight(x, y, z)];
}

// ---------- read-only tools ----------
async function db(path: string): Promise<any[]> {
  const key = serverKey();
  const auth: Record<string, string> = key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
  const r = await fetch(`${dbUrl()}/rest/v1/${path}`, { headers: auth });
  if (!r.ok) throw new Error(`base ${r.status}`);
  return r.json();
}
async function catalog(): Promise<any[]> {
  try { const r = await fetch(`${SITE_URL}/data/products.json`); const j = await r.json(); return Array.isArray(j) ? j : []; } catch { return []; }
}
async function stripeGet(path: string): Promise<any | null> {
  const key = env("STRIPE_SECRET_KEY");
  if (!key) return null;
  const base = (env("STRIPE_API_BASE") || "https://api.stripe.com").replace(/\/$/, "");
  const r = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${key}` } });
  return r.ok ? r.json() : null;
}

export async function commandes(from: string, to: string) {
  const b = range(from, to);
  if (!b) return { erreur: "dates invalides (AAAA-MM-JJ, du ≤ au)" };
  if ((b[1].getTime() - b[0].getTime()) / 86400000 > 400) return { erreur: "période trop longue (400 jours maximum)" };
  const rows = await db(`factures?select=numero,created_at,donnees&created_at=gte.${b[0].toISOString()}&created_at=lt.${b[1].toISOString()}&order=created_at.asc&limit=1000`);
  const brand = Object.fromEntries((await catalog()).map((p) => [String(p.ref), String(p.brand ?? "")]));
  const list = rows.map((r) => {
    const d = r.donnees ?? {};
    return {
      facture: r.numero,
      date: new Date(r.created_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }),
      total_eur: (Number(d.total) || 0) / 100,
      paiement: String(d.payment ?? ""),
      pays: String((d.ship?.lines ?? []).slice(-1)[0] ?? "").slice(0, 40),
      articles: (Array.isArray(d.lines) ? d.lines : []).map((l: any) => ({ ref: String(l.ref ?? ""), marque: brand[String(l.ref)] ?? "", nom: String(l.name ?? "").slice(0, 120), quantite: Number(l.qty) || 1 })),
    };
  });
  return { du: from, au: to, nombre: list.length, total_eur: list.reduce((t, o) => t + o.total_eur, 0), commandes: list.slice(0, 100) };
}

export async function paiements(from: string, to: string) {
  const b = range(from, to);
  if (!b) return { erreur: "dates invalides" };
  const q = `created[gte]=${Math.floor(b[0].getTime() / 1000)}&created[lt]=${Math.floor(b[1].getTime() / 1000)}&limit=100`;
  const [refunds, disputes] = await Promise.all([stripeGet(`/v1/refunds?${q}`), stripeGet(`/v1/disputes?limit=100`)]);
  if (!refunds || !disputes) return { erreur: "Stripe n'a pas répondu" };
  const rf = (refunds.data ?? []).filter((x: any) => ["succeeded", "pending"].includes(x.status));
  return {
    remboursements: { nombre: rf.length, total_eur: rf.reduce((t: number, x: any) => t + (Number(x.amount) || 0), 0) / 100 },
    contestations_a_traiter: (disputes.data ?? []).filter((x: any) => /needs_response/.test(String(x.status))).length,
  };
}

export async function produit(recherche: string) {
  const q = String(recherche ?? "").toLowerCase().trim().slice(0, 60);
  if (q.length < 2) return { erreur: "recherche trop courte" };
  const found = (await catalog()).filter((p) => !p.retired && (String(p.ref).toLowerCase().includes(q) || String(p.name ?? "").toLowerCase().includes(q))).slice(0, 15);
  return found.map((p) => ({ ref: p.ref, nom: p.name, marque: p.brand, prix_eur: p.price, disponibilite: p.availability ?? "in", sortie: p.release ?? null }));
}

const TOOLS: Anthropic.Tool[] = [
  { name: "commandes", description: "Commandes payées (factures) entre deux dates incluses, heure de Paris : nombre, total, articles, moyen de paiement, pays. Sans adresse ni contact client.",
    input_schema: { type: "object", properties: { du: { type: "string", description: "AAAA-MM-JJ" }, au: { type: "string", description: "AAAA-MM-JJ" } }, required: ["du", "au"], additionalProperties: false } },
  { name: "paiements", description: "Remboursements Stripe entre deux dates, et nombre de contestations de paiement à traiter.",
    input_schema: { type: "object", properties: { du: { type: "string" }, au: { type: "string" } }, required: ["du", "au"], additionalProperties: false } },
  { name: "produit", description: "Cherche un produit du catalogue par référence ou nom : prix, disponibilité (in = en stock, out = caché, preorder = précommande, order = sur commande), mois de sortie.",
    input_schema: { type: "object", properties: { recherche: { type: "string" } }, required: ["recherche"], additionalProperties: false } },
];
async function runTool(name: string, input: any): Promise<unknown> {
  try {
    if (name === "commandes") return await commandes(String(input?.du), String(input?.au));
    if (name === "paiements") return await paiements(String(input?.du), String(input?.au));
    if (name === "produit") return await produit(String(input?.recherche));
    return { erreur: "outil inconnu" };
  } catch (e) { return { erreur: (e as Error).message }; }
}

function system(): string {
  const t = todayParis();
  return `Tu es la secrétaire de ROLF (maisonrolf.com), boutique en ligne de montres et bijoux de Florian (micro-entreprise, TVA non applicable).
Aujourd'hui : ${t} (heure de Paris). Tu parles à Florian sur Telegram : réponds en français simple, court (quelques lignes), chaleureux, sans jargon.
Tu ne fais que LIRE avec tes outils : commandes (factures), paiements (remboursements, contestations Stripe), produit (catalogue).
N'invente jamais un chiffre : si un outil ne répond pas, dis-le. Montants en euros. Ne donne jamais d'adresse, téléphone ou e-mail de client.
Tu ne peux rien modifier, envoyer, rembourser ou commander : si Florian le demande, dis-lui que ce n'est pas encore possible et ce qu'il peut faire lui-même.
Pour ce qui n'est pas dans tes outils (mails reçus, colis expédiés, stock fournisseur), dis simplement que tu n'y as pas encore accès.`;
}

export async function ask(question: string): Promise<string> {
  const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY"), fetch: (i: any, o: any) => globalThis.fetch(i, o) });
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question.slice(0, 2000) }];
  for (let step = 0; step < MAX_STEPS; step++) {
    const res: any = await (client.beta.messages as any).create({
      model: MODEL, max_tokens: 2000, system: system(), tools: TOOLS, messages,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    });
    if (res.stop_reason === "refusal") return "Je ne peux pas répondre à ça.";
    if (res.stop_reason !== "tool_use") {
      return (res.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim() || "…";
    }
    messages.push({ role: "assistant", content: res.content });
    const results = [];
    for (const b of res.content ?? []) {
      if (b.type !== "tool_use") continue;
      results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(await runTool(b.name, b.input)).slice(0, 30000) });
    }
    messages.push({ role: "user", content: results as any });
  }
  return "J'ai trop de choses à vérifier pour cette question : peux-tu la poser plus simplement ?";
}

export function briefQuestion(now = new Date()): string {
  const t = todayParis(now), y = plusDays(t, -1);
  const [yy, mm, dd] = t.split("-").map(Number);
  const first = `${yy}-${String(mm).padStart(2, "0")}-01`;
  const monthStart = y < first ? `${y.slice(0, 7)}-01` : first;
  return `Prépare le bilan du matin pour Florian (message Telegram de 6 lignes maximum, commence par « Bonjour Florian ☀️ »).
Hier = ${y}. Donne : les commandes d'hier (nombre, total, articles), le total depuis le ${monthStart} jusqu'à hier,
les remboursements d'hier et les contestations à traiter (EN PREMIER s'il y en a : c'est urgent).
${dd <= 10 ? `Ajoute un rappel : déclarer le chiffre d'affaires de ${MONTHS[(mm + 10) % 12]} à l'URSSAF (récap reçu par e-mail le 1er).` : ""}
S'il n'y a rien d'anormal, termine par « Rien d'urgent. »`;
}

export async function handler(req: Request): Promise<Response> {
  const asleep = !env("TELEGRAM_BOT_TOKEN") || !env("ANTHROPIC_API_KEY");
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.get("setup") === "1") {
    if (!env("TELEGRAM_BOT_TOKEN")) return new Response('{"ok":false,"etat":"pas de jeton"}', { status: 200, headers: JSON_H });
    const r = await tg("setWebhook", { url: `${dbUrl()}/functions/v1/secretaire`, secret_token: await webhookSecret(), allowed_updates: ["message"], drop_pending_updates: false });
    return new Response(JSON.stringify({ ok: r.ok }), { status: 200, headers: JSON_H });
  }
  if (req.method !== "POST") return new Response('{"ok":false}', { status: 405, headers: JSON_H });

  // the 8 a.m. brief, asked by GitHub
  if (req.headers.has("x-recap-key")) {
    if (!sameKey(req.headers.get("x-recap-key") ?? "", env("REGISTRE_PASSWORD"))) {
      await new Promise((r) => setTimeout(r, 1000));
      return new Response('{"ok":false}', { status: 401, headers: JSON_H });
    }
    if (asleep || !env("TELEGRAM_CHAT_ID")) return new Response('{"ok":true,"etat":"en sommeil"}', { status: 200, headers: JSON_H });
    try {
      const text = await ask(briefQuestion());
      const s = await say(env("TELEGRAM_CHAT_ID"), text);
      return new Response(JSON.stringify({ ok: s.ok }), { status: s.ok ? 200 : 502, headers: JSON_H });
    } catch (e) {
      console.error("brief", (e as Error).message);
      return new Response('{"ok":false}', { status: 503, headers: JSON_H });
    }
  }

  // a Telegram message
  if (!env("TELEGRAM_BOT_TOKEN") || !sameKey(req.headers.get("x-telegram-bot-api-secret-token") ?? "", await webhookSecret())) {
    return new Response('{"ok":false}', { status: 401, headers: JSON_H });
  }
  let upd: any = {};
  try { upd = await req.json(); } catch { /* ignore */ }
  const msg = upd?.message;
  const chat = msg?.chat?.id;
  if (!chat || msg?.chat?.type !== "private") return new Response('{"ok":true}', { headers: JSON_H });
  const owner = env("TELEGRAM_CHAT_ID");
  if (!owner) {
    await say(chat, `Bonjour ! Votre numéro de conversation est ${chat}. Mettez-le dans Supabase (Edge Functions → Secrets) sous le nom TELEGRAM_CHAT_ID.`);
    return new Response('{"ok":true}', { headers: JSON_H });
  }
  if (String(chat) !== owner) return new Response('{"ok":true}', { headers: JSON_H });   // a stranger: silence, nothing read
  const text = String(msg?.text ?? "").trim();
  if (!text) { await say(chat, "Je ne lis que les messages écrits pour l'instant."); return new Response('{"ok":true}', { headers: JSON_H }); }
  if (asleep) { await say(chat, "Je dors encore : il manque la clé ANTHROPIC_API_KEY dans Supabase."); return new Response('{"ok":true}', { headers: JSON_H }); }
  try {
    await tg("sendChatAction", { chat_id: chat, action: "typing" });
    await say(chat, await ask(text));
  } catch (e) {
    console.error("secretaire", (e as Error).message);
    await say(chat, "Je n'arrive pas à répondre pour l'instant, réessaie dans un moment.");
  }
  return new Response('{"ok":true}', { headers: JSON_H });
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
