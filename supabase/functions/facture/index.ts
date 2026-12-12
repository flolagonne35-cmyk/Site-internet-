// ROLF — téléchargement de la facture PDF d'une commande.
//   GET /functions/v1/facture?n=F-2026-0001&t=<jeton>
// Le lien est donné au client dans l'e-mail « Merci pour votre commande » et dans Mon compte.
// Sans le bon jeton (secret, 122 bits aléatoires), la réponse est la même que pour une facture
// qui n'existe pas : impossible de deviner ou de parcourir les factures des autres.
// Secrets : SUPABASE_URL / SUPABASE_SECRET_KEYS (ou SUPABASE_SERVICE_ROLE_KEY), fournis par Supabase.
import { invoicePdf } from "./pdf.ts";

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://maisonrolf.com").replace(/\/$/, "");
const DB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
function serverKey(): string {
  try {
    const k = String(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? "");
    if (k) return k;
  } catch { /* not set */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const DB_KEY = serverKey();
const DB_AUTH: Record<string, string> = DB_KEY.startsWith("eyJ") ? { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}` } : { apikey: DB_KEY };

const NUM = /^F-\d{4}-\d{4,6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE = { "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

const notFound = () => new Response("Facture introuvable. Vérifiez le lien ou écrivez à contact@maisonrolf.com.", {
  status: 404, headers: { ...SAFE, "Content-Type": "text/plain; charset=utf-8" },
});

let logo: Uint8Array | null | undefined;
async function getLogo(): Promise<Uint8Array | null> {
  if (logo !== undefined) return logo;
  try {
    const r = await fetch(`${SITE_URL}/rolf-logo-192.png`);
    logo = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  } catch { logo = null; }
  return logo;
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("method", { status: 405, headers: SAFE });
  const u = new URL(req.url);
  const n = u.searchParams.get("n") ?? "", t = (u.searchParams.get("t") ?? "").toLowerCase();
  if (!NUM.test(n) || !UUID.test(t) || !DB_URL || !DB_KEY) return notFound();
  const r = await fetch(`${DB_URL}/rest/v1/factures?numero=eq.${encodeURIComponent(n)}&jeton=eq.${t}&select=numero,donnees,created_at&limit=1`, { headers: DB_AUTH });
  if (!r.ok) { console.error("facture db", r.status); return new Response("Service indisponible, réessayez dans un instant.", { status: 503, headers: { ...SAFE, "Content-Type": "text/plain; charset=utf-8" } }); }
  const row = (await r.json())?.[0];
  if (!row || row.numero !== n) return notFound();
  const pdf = await invoicePdf(n, row.donnees ?? {}, new Date(row.created_at ?? Date.now()), await getLogo());
  return new Response(req.method === "HEAD" ? null : pdf, {
    status: 200,
    headers: { ...SAFE, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Facture-ROLF-${n}.pdf"` },
  });
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
