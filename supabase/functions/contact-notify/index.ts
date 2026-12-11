// ROLF — prévient contact@maisonrolf.com quand un visiteur envoie le formulaire de contact.
//
// Déclenchée par la base (supabase/contact-mail.sql : à chaque nouvelle ligne de contact_messages,
// la base appelle cette fonction avec { id }). Elle est publique, donc :
//   • elle ne fait confiance qu'à l'id : le message est RELU dans la base avec la clé serveur ;
//   • le mail part toujours vers contact@maisonrolf.com (jamais vers une adresse reçue) ;
//   • chaque message n'est envoyé qu'une fois (colonne notified_at, « réservée » avant l'envoi) ;
//   • au plus MAX_PER_HOUR mails par heure : un robot qui remplit le formulaire en boucle ne peut
//     pas noyer la boîte (les messages restent dans Supabase, rien n'est perdu) ;
//   • « Répondre » dans la messagerie répond au visiteur (replyTo).
// La clé Brevo (secret BREVO_API_KEY) n'est jamais dans le code.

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
const BREVO_KEY = Deno.env.get("BREVO_API_KEY") ?? "";
const BREVO_URL = (Deno.env.get("BREVO_API_BASE") ?? "https://api.brevo.com").replace(/\/$/, "") + "/v3/smtp/email";
const INBOX = "contact@maisonrolf.com";
const MAX_PER_HOUR = 20;
const MAX_AGE_MS = 24 * 3600_000;     // a forgotten old message is not re-sent days later

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const EMAIL_RX = /^[^@\s<>"',;]+@[^@\s<>"',;]+\.[^@\s<>"',;]+$/;

async function db(path: string, init: RequestInit = {}) {
  return await fetch(`${DB_URL}/rest/v1/${path}`, { ...init, headers: { ...DB_AUTH, "content-type": "application/json", ...(init.headers ?? {}) } });
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method" });
  if (!DB_URL || !DB_KEY || !BREVO_KEY) return json(503, { error: "not configured" });
  let id = 0;
  try { id = Number((await req.json())?.id); } catch { /* bad body */ }
  if (!Number.isSafeInteger(id) || id <= 0) return json(400, { error: "id" });

  // Claim the message: only a row that exists, is recent and was never notified. Atomic, so two
  // calls for the same id cannot both send.
  const since = new Date(Date.now() - MAX_AGE_MS).toISOString();
  const claim = await db(`contact_messages?id=eq.${id}&notified_at=is.null&created_at=gte.${encodeURIComponent(since)}`, {
    method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ notified_at: new Date().toISOString() }),
  });
  if (!claim.ok) return json(502, { error: "db" });
  const rows = await claim.json().catch(() => []);
  const m = Array.isArray(rows) ? rows[0] : null;
  if (!m) return json(200, { sent: false, reason: "nothing to send" });

  // Flood guard: count the mails already sent in the last hour.
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const recent = await db(`contact_messages?select=id&notified_at=gte.${encodeURIComponent(hourAgo)}&id=neq.${id}`, { headers: { Prefer: "count=exact", Range: "0-0" } });
  const total = Number((recent.headers.get("content-range") ?? "").split("/")[1] ?? 0);
  if (total >= MAX_PER_HOUR) return json(200, { sent: false, reason: "hourly limit" });

  const name = oneLine(`${m.first_name ?? ""} ${m.last_name ?? ""}`, 200) || "Visiteur";
  const email = oneLine(m.email, 200);
  const subject = oneLine(m.subject, 150);
  const message = String(m.message ?? "").slice(0, 5000);
  const page = oneLine(m.page, 300);
  const lang = oneLine(m.lang, 5);
  const text = `Nouveau message du formulaire de contact maisonrolf.com\n\nDe : ${name} <${email}>\nSujet : ${subject || "(aucun)"}\nLangue : ${lang || "?"}\nPage : ${page || "?"}\n\n${message}\n\n— Répondez simplement à ce mail pour écrire à ${name}.`;
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;color:#1a1a1a;max-width:600px">
<p style="color:#12352f;font-weight:bold;margin:0 0 12px">Nouveau message du formulaire de contact</p>
<p style="margin:0 0 4px"><strong>De :</strong> ${esc(name)} &lt;${esc(email)}&gt;</p>
<p style="margin:0 0 4px"><strong>Sujet :</strong> ${esc(subject || "(aucun)")}</p>
<p style="margin:0 0 16px;color:#777;font-size:13px">Langue : ${esc(lang || "?")} · Page : ${esc(page || "?")}</p>
<div style="white-space:pre-wrap;border-left:3px solid #c9a177;padding:8px 12px;background:#f5f3ef">${esc(message)}</div>
<p style="color:#777;font-size:13px;margin-top:16px">Répondez simplement à ce mail pour écrire à ${esc(name)}.</p></div>`;

  const mail: Record<string, unknown> = {
    sender: { name: "Site ROLF", email: INBOX },
    to: [{ email: INBOX }],
    subject: `Contact site — ${subject || name}`.slice(0, 180),
    textContent: text,
    htmlContent: html,
  };
  if (EMAIL_RX.test(email)) mail.replyTo = { email, name };

  const r = await fetch(BREVO_URL, { method: "POST", headers: { "api-key": BREVO_KEY, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(mail) });
  if (!r.ok) {
    // Release the claim so the message can be sent again later (it stays in Supabase anyway).
    await db(`contact_messages?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ notified_at: null }) });
    console.error("brevo", r.status, await r.text());
    return json(502, { error: "mail" });
  }
  return json(200, { sent: true });
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
