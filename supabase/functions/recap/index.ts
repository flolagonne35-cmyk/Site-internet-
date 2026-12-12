// ROLF — la « secrétaire » : récap du mois pour la boutique (chiffre d'affaires à déclarer, livre des recettes).
//   POST /functions/v1/recap   en-tête x-recap-key = REGISTRE_PASSWORD   (corps facultatif {"mois":"2026-12"})
// Appelée le 1er de chaque mois par .github/workflows/recap.yml (mois précédent).
// Elle n'envoie qu'UN e-mail, toujours à la boutique (contact@maisonrolf.com) — jamais ailleurs — avec :
//   • les encaissements du mois (factures F-AAAA-NNNN), les remboursements Stripe du mois, le net à déclarer ;
//   • commandes, panier moyen, ventes par marque, par moyen de paiement, frais de port encaissés ;
//   • le contrôle de la numérotation des factures (aucun numéro manquant depuis le 1er janvier) ;
//   • en pièce jointe le livre des recettes du mois (CSV : date, n° de facture, client, montant, paiement).
// La réponse ne contient AUCUNE donnée (seulement « envoyé ») : même avec le mot de passe, on ne lit rien.
// Les chiffres sont une aide : c'est le chef d'entreprise qui déclare à l'URSSAF.
// Secrets : SUPABASE_URL / SUPABASE_SECRET_KEYS (ou SUPABASE_SERVICE_ROLE_KEY), STRIPE_SECRET_KEY,
// BREVO_API_KEY, REGISTRE_PASSWORD — tous déjà présents pour les autres fonctions.

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://maisonrolf.com").replace(/\/$/, "");
const DB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
function serverKey(): string {
  try {
    const k = String(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? "");
    if (k) return k;
  } catch { /* not set */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const SHOP_INBOX = "contact@maisonrolf.com";
const SAFE = { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", "Content-Type": "application/json" };
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const eur = (cents: number) => (Math.round(cents) / 100).toFixed(2).replace(".", ",") + " €";
const csvCell = (v: unknown) => {
  let s = String(v ?? "").replace(/[\r\n\t]+/g, " ");
  if (/^[=+\-@]/.test(s)) s = "'" + s;                       // pas de formule dans le tableur
  return /[";]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function sameKey(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Previous month in Paris time, or the one asked (« 2026-12 »). */
export function monthOf(asked: unknown, now = new Date()): string | null {
  if (asked !== undefined && asked !== null && asked !== "") {
    const s = String(asked);
    return /^20\d\d-(0[1-9]|1[0-2])$/.test(s) ? s : null;
  }
  const p = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" }).format(now);
  let [y, m] = p.split("-").map(Number);
  m -= 1;
  if (m === 0) { m = 12; y -= 1; }
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** Midnight in Paris of that day, as a UTC instant. */
function parisMidnight(yy: number, mm: number, dd: number): Date {
  const guess = new Date(Date.UTC(yy, mm - 1, dd, 0, 0));
  const off = new Date(guess.toLocaleString("en-US", { timeZone: "Europe/Paris" })).getTime() - new Date(guess.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return new Date(guess.getTime() - off);
}

/** Month limits as UTC instants (midnight Paris). */
function bounds(month: string): [Date, Date] {
  const [y, m] = month.split("-").map(Number);
  return [parisMidnight(y, m, 1), m === 12 ? parisMidnight(y + 1, 1, 1) : parisMidnight(y, m + 1, 1)];
}

/** « hier » (Paris) or the day asked (« 2026-12-11 »). */
export function dayOf(asked: unknown, now = new Date()): string | null {
  const s = String(asked ?? "");
  if (/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)) return s;
  if (s !== "hier") return null;
  const today = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = today.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) - 86400000);
  return t.toISOString().slice(0, 10);
}

type Row = { numero: string; annee: number; rang: number; created_at: string; donnees: Record<string, any> };

async function db(path: string): Promise<any> {
  const key = serverKey();
  const auth: Record<string, string> = key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
  const r = await fetch(`${DB_URL}/rest/v1/${path}`, { headers: auth });
  if (!r.ok) throw new Error(`db ${r.status}`);
  return r.json();
}

async function refunds(from: Date, to: Date): Promise<{ cents: number; n: number } | null> {
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  if (!key) return null;
  const base = (Deno.env.get("STRIPE_API_BASE") ?? "https://api.stripe.com").replace(/\/$/, "");
  let cents = 0, n = 0, after = "";
  for (let page = 0; page < 20; page++) {
    const q = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(from.getTime() / 1000)), "created[lt]": String(Math.floor(to.getTime() / 1000)) });
    if (after) q.set("starting_after", after);
    const r = await fetch(`${base}/v1/refunds?${q}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!r.ok) return null;
    const j = await r.json();
    for (const x of j.data ?? []) if (x.status === "succeeded" || x.status === "pending") { cents += Number(x.amount) || 0; n++; }
    if (!j.has_more || !(j.data ?? []).length) break;
    after = j.data[j.data.length - 1].id;
  }
  return { cents, n };
}

async function brandsOf(): Promise<Record<string, string>> {
  try {
    const r = await fetch(`${SITE_URL}/data/products.json`);
    const list = await r.json();
    return Object.fromEntries((Array.isArray(list) ? list : []).map((p: any) => [String(p.ref), String(p.brand ?? "")]));
  } catch { return {}; }
}

export async function buildRecap(month: string) {
  const [from, to] = bounds(month);
  const year = Number(month.slice(0, 4));
  const rows: Row[] = await db(`factures?select=numero,annee,rang,created_at,donnees&created_at=gte.${from.toISOString()}&created_at=lt.${to.toISOString()}&order=rang.asc`);
  const ranks: { rang: number }[] = await db(`factures?select=rang&annee=eq.${year}&created_at=lt.${to.toISOString()}&order=rang.asc`);
  const seen = new Set(ranks.map((x) => Number(x.rang)));
  const max = ranks.length ? Math.max(...seen) : 0;
  const missing: number[] = [];
  for (let i = 1; i <= max; i++) if (!seen.has(i)) missing.push(i);
  const brand = await brandsOf();
  let total = 0, shipping = 0;
  const byBrand: Record<string, number> = {}, byPay: Record<string, number> = {};
  const book: string[][] = [["Date", "Facture", "Commande", "Client", "Montant (EUR)", "Paiement"]];
  for (const r of rows) {
    const d = r.donnees ?? {};
    const t = Number(d.total) || 0;
    total += t;
    shipping += Number(d.shipping) || 0;
    const pay = String(d.payment || "?");
    byPay[pay] = (byPay[pay] ?? 0) + t;
    for (const l of Array.isArray(d.lines) ? d.lines : []) {
      const b = brand[String(l.ref)] || "Autre";
      byBrand[b] = (byBrand[b] ?? 0) + (Number(l.total) || 0);
    }
    const day = new Date(r.created_at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
    book.push([day, r.numero, d.number ?? "", d.bill?.name || d.ship?.name || "", (t / 100).toFixed(2).replace(".", ","), pay]);
  }
  const ref = await refunds(from, to);
  return { month, total, shipping, orders: rows.length, byBrand, byPay, refunds: ref, missing, max, year,
    csv: book.map((l) => l.map(csvCell).join(";")).join("\r\n") + "\r\n" };
}

export function recapMail(r: Awaited<ReturnType<typeof buildRecap>>): string {
  const [y, m] = r.month.split("-").map(Number);
  const label = `${MONTHS[m - 1]} ${y}`;
  const net = r.total - (r.refunds?.cents ?? 0);
  const rowsOf = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0">${esc(k)}</td><td style="text-align:right">${eur(v)}</td></tr>`).join("");
  const numbering = r.missing.length
    ? `<p style="color:#b00020"><b>Attention : numéro(s) de facture manquant(s) en ${r.year} : ${r.missing.map((n) => `F-${r.year}-${String(n).padStart(4, "0")}`).join(", ")}.</b> Une facture ne doit jamais manquer : écrivez-moi.</p>`
    : `<p>Numérotation des factures : complète (F-${r.year}-0001 à F-${r.year}-${String(r.max).padStart(4, "0")}, aucun trou).</p>`;
  return `<div style="font-family:Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:620px">
<h2 style="font-family:Georgia,serif;color:#144036">Récap ROLF — ${esc(label)}</h2>
<table style="border-collapse:collapse;font-size:15px">
<tr><td style="padding:4px 12px 4px 0">Encaissé (${r.orders} commande${r.orders > 1 ? "s" : ""})</td><td style="text-align:right">${eur(r.total)}</td></tr>
<tr><td style="padding:4px 12px 4px 0">Remboursements du mois</td><td style="text-align:right">${r.refunds ? "− " + eur(r.refunds.cents) + ` (${r.refunds.n})` : "non vérifiés (Stripe n'a pas répondu)"}</td></tr>
<tr><td style="padding:8px 12px 4px 0"><b>Chiffre d'affaires à déclarer</b></td><td style="text-align:right;padding-top:8px"><b>${eur(net)}</b></td></tr>
</table>
<p style="font-size:13px;color:#666">Ventes de marchandises, encaissements du mois moins remboursements (frais de port inclus : ${eur(r.shipping)}). Panier moyen : ${r.orders ? eur(r.total / r.orders) : "—"}. À vérifier avant de déclarer : c'est vous qui déclarez sur autoentrepreneur.urssaf.fr.</p>
${numbering}
<h3 style="color:#144036">Ventes par marque</h3><table style="border-collapse:collapse;font-size:14px">${rowsOf(r.byBrand) || "<tr><td>Aucune vente</td></tr>"}</table>
<h3 style="color:#144036">Par moyen de paiement</h3><table style="border-collapse:collapse;font-size:14px">${rowsOf(r.byPay) || "<tr><td>—</td></tr>"}</table>
<p style="font-size:13px;color:#666">En pièce jointe : le livre des recettes du mois (à garder, obligatoire en micro-entreprise).</p>
</div>`;
}

async function openDisputes(): Promise<number | null> {
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  if (!key) return null;
  const base = (Deno.env.get("STRIPE_API_BASE") ?? "https://api.stripe.com").replace(/\/$/, "");
  const r = await fetch(`${base}/v1/disputes?limit=100`, { headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) return null;
  const j = await r.json();
  return (j.data ?? []).filter((x: any) => /needs_response|warning_needs_response/.test(String(x.status))).length;
}

export async function buildDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const from = parisMidnight(y, m, d), end = parisMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
  const rows: Row[] = await db(`factures?select=numero,annee,rang,created_at,donnees&created_at=gte.${from.toISOString()}&created_at=lt.${end.toISOString()}&order=rang.asc`);
  const monthRows: Row[] = await db(`factures?select=numero,annee,rang,created_at,donnees&created_at=gte.${parisMidnight(y, m, 1).toISOString()}&created_at=lt.${end.toISOString()}`);
  const brand = await brandsOf();
  const orders = rows.map((r) => {
    const dd = r.donnees ?? {};
    const items = (Array.isArray(dd.lines) ? dd.lines : []).map((l: any) => `${brand[String(l.ref)] ? brand[String(l.ref)] + " " : ""}${String(l.name ?? l.ref ?? "").slice(0, 80)}${Number(l.qty) > 1 ? " ×" + Number(l.qty) : ""}`);
    return { numero: r.numero, total: Number(dd.total) || 0, pay: String(dd.payment || "?"), items };
  });
  return {
    day, orders,
    total: orders.reduce((t, o) => t + o.total, 0),
    month: monthRows.reduce((t, r) => t + (Number(r.donnees?.total) || 0), 0),
    refunds: await refunds(from, end),
    disputes: await openDisputes(),
  };
}

export function dayMail(r: Awaited<ReturnType<typeof buildDay>>, today = new Date()): { subject: string; html: string } {
  const [y, m, d] = r.day.split("-").map(Number);
  const label = `${d} ${MONTHS[m - 1]}`;
  const n = r.orders.length;
  const urgent = (r.disputes ?? 0) > 0 || (r.refunds?.cents ?? 0) > 0;
  const subject = `${urgent ? "⚠️ " : ""}Bilan ROLF du ${label} : ${n ? `${n} commande${n > 1 ? "s" : ""}, ${eur(r.total)}` : "pas de commande"}`;
  const list = r.orders.map((o) => `<li>${esc(o.numero)} — ${eur(o.total)} (${esc(o.pay)}) : ${o.items.map(esc).join(" ; ")}</li>`).join("");
  const dom = Number(new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", day: "2-digit" }).format(today));
  const prev = MONTHS[(m + 10) % 12];
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:620px">
<h2 style="font-family:Georgia,serif;color:#144036">Bonjour Florian ☀️</h2>
${(r.disputes ?? 0) > 0 ? `<p style="color:#b00020"><b>Urgent : ${r.disputes} contestation(s) de paiement à traiter dans Stripe.</b></p>` : ""}
${(r.refunds?.cents ?? 0) > 0 ? `<p style="color:#b00020"><b>Remboursement(s) le ${label} : − ${eur(r.refunds!.cents)} (${r.refunds!.n}).</b></p>` : ""}
<p style="font-size:16px">${label} : <b>${n ? `${n} commande${n > 1 ? "s" : ""}, ${eur(r.total)}` : "pas de commande"}</b>.<br>Depuis le 1er ${MONTHS[m - 1]} : <b>${eur(r.month)}</b>.</p>
${n ? `<ul style="font-size:14px">${list}</ul>` : ""}
${r.disputes === null || r.refunds === null ? `<p style="font-size:13px;color:#666">Stripe n'a pas répondu : remboursements et contestations non vérifiés.</p>` : (urgent ? "" : `<p style="font-size:13px;color:#666">Rien d'urgent.</p>`)}
${dom <= 10 ? `<p style="font-size:14px">Rappel : déclarez le chiffre d'affaires de ${prev} sur autoentrepreneur.urssaf.fr (récap reçu le 1er).</p>` : ""}
</div>`;
  return { subject, html };
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response('{"ok":false}', { status: 405, headers: SAFE });
  const pw = Deno.env.get("REGISTRE_PASSWORD") ?? "";
  if (!sameKey(req.headers.get("x-recap-key") ?? "", pw)) {
    await new Promise((r) => setTimeout(r, 1000));
    return new Response('{"ok":false}', { status: 401, headers: SAFE });
  }
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* corps vide : mois précédent */ }
  const brevo = Deno.env.get("BREVO_API_KEY") ?? "";
  const base = (Deno.env.get("BREVO_API_BASE") ?? "https://api.brevo.com").replace(/\/$/, "");
  if (body?.jour !== undefined) {   // bilan du matin
    const day = dayOf(body.jour);
    if (!day || !DB_URL || !serverKey() || !brevo) return new Response('{"ok":false}', { status: 400, headers: SAFE });
    try {
      const mail = dayMail(await buildDay(day));
      const send = await fetch(`${base}/v3/smtp/email`, {
        method: "POST",
        headers: { "api-key": brevo, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: { name: "ROLF", email: SHOP_INBOX }, to: [{ email: SHOP_INBOX }], subject: mail.subject, htmlContent: mail.html }),
      });
      if (!send.ok) { console.error("bilan brevo", send.status); return new Response('{"ok":false}', { status: 502, headers: SAFE }); }
      return new Response('{"ok":true,"envoye":true}', { status: 200, headers: SAFE });
    } catch (e) {
      console.error("bilan", (e as Error).message);
      return new Response('{"ok":false}', { status: 503, headers: SAFE });
    }
  }
  const month = monthOf(body?.mois);
  if (!month || !DB_URL || !serverKey() || !brevo) return new Response('{"ok":false}', { status: 400, headers: SAFE });
  try {
    const r = await buildRecap(month);
    const send = await fetch(`${base}/v3/smtp/email`, {
      method: "POST",
      headers: { "api-key": brevo, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "ROLF", email: SHOP_INBOX },
        to: [{ email: SHOP_INBOX }],
        subject: `Récap ROLF — ${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}${r.missing.length ? " — ATTENTION numérotation" : ""}`,
        htmlContent: recapMail(r),
        attachment: [{ name: `livre-des-recettes-${month}.csv`, content: b64(new TextEncoder().encode("\ufeff" + r.csv)) }],
      }),
    });
    if (!send.ok) { console.error("recap brevo", send.status); return new Response('{"ok":false}', { status: 502, headers: SAFE }); }
    return new Response('{"ok":true,"envoye":true}', { status: 200, headers: SAFE });
  } catch (e) {
    console.error("recap", (e as Error).message);
    return new Response('{"ok":false}', { status: 503, headers: SAFE });
  }
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
