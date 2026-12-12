// ROLF — reçoit les notifications Stripe : mail « nouvelle commande », points de fidélité, livre de police.
//
// À chaque paiement réussi (checkout.session.completed), chaque bijou Jackie (or 585)
// ou Orus (argent 925) de la commande devient une ligne de public.livre_police :
// une ligne par exemplaire, avec date, client, adresse, n° de commande, prix, métal,
// titre et poids (lus dans data/products.json). Les montres et l'acier sont ignorés.
//
// Secrets :
//   STRIPE_SECRET_KEY        déjà utilisé par create-checkout
//   STRIPE_WEBHOOK_SECRET    whsec_… (Stripe → Développeurs → Webhooks → le point de terminaison)
//   BREVO_API_KEY            déjà utilisé par contact-notify (mail « nouvelle commande »)
//   ORDER_MAIL_TO            facultatif : autres destinataires du mail de commande, séparés par des virgules
//   SUPABASE_URL / SUPABASE_SECRET_KEYS (ou l'ancienne SUPABASE_SERVICE_ROLE_KEY)   fournis automatiquement par Supabase

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://maisonrolf.com").replace(/\/$/, "");
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
const STRIPE_API = Deno.env.get("STRIPE_API_BASE") ?? "https://api.stripe.com";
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

// Fidélité (même barème que create-checkout et supabase/fidelite.sql) : 1 point par euro payé
// pour les articles, points utilisés débités, parrain crédité de 200 points (= 10 €).
const REFERRER_POINTS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function dbInsert(table: string, rows: unknown, onConflict: string) {
  return await fetch(`${DB_URL}/rest/v1/${table}?on_conflict=${onConflict}`, {
    method: "POST",
    headers: {
      ...DB_AUTH, "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  });
}

// Numéro de commande ROLF-AAMMJJ-XXXXXX (mis par create-checkout) : c'est lui que le client voit dans
// « Mes commandes ». Toujours le même pour une session, donc les doublons restent ignorés.
// Ancienne session sans numéro, ou valeur inattendue : identifiant Stripe de la session.
// deno-lint-ignore no-explicit-any
function orderKey(s: any): string {
  const n = String(s.metadata?.order ?? "");
  return /^ROLF-\d{6}-[A-Z0-9]{6}$/.test(n) ? n : String(s.id);
}

// Renvoie false si la base n'a pas répondu (Stripe réessaiera ; les doublons sont ignorés).
// deno-lint-ignore no-explicit-any
export async function applyLoyalty(s: any): Promise<boolean> {
  const buyer = String(s.client_reference_id ?? "");
  if (!UUID.test(buyer) || !DB_URL || !DB_KEY) return true;     // commande sans compte : pas de points
  const order = orderKey(s);
  const paidItemsCents = Math.max(0, Number(s.amount_subtotal ?? 0) - Number(s.total_details?.amount_discount ?? 0));
  const rows: Record<string, unknown>[] = [];
  const earned = Math.floor(paidItemsCents / 100);
  if (earned > 0) rows.push({ user_id: buyer, points: earned, reason: "achat", order_id: order });
  const used = Math.floor(Number(s.metadata?.points_used ?? 0));
  if (used > 0 && used % 100 === 0) rows.push({ user_id: buyer, points: -used, reason: "utilisation", order_id: order });
  const referrer = String(s.metadata?.referrer ?? "");
  const referral = String(s.metadata?.referral ?? "");
  if (UUID.test(referrer) && referrer !== buyer && /^PARRAIN-[A-Z0-9]{6}$/.test(referral)) {
    const u = await dbInsert("referral_uses", [{ order_id: order, code: referral, referrer, buyer }], "order_id");
    // 409 : ce filleul a déjà été parrainé par une autre commande → pas de deuxième récompense
    if (!u.ok && u.status !== 409) { console.error("referral", u.status, await u.text()); return false; }
    if (u.ok) rows.push({ user_id: referrer, points: REFERRER_POINTS, reason: "parrainage", order_id: order });
  }
  if (!rows.length) return true;
  const r = await dbInsert("loyalty_transactions", rows, "user_id,reason,order_id");
  if (!r.ok) { console.error("loyalty", r.status, await r.text()); return false; }
  return true;
}

// Remboursement complet (charge.refunded) : on défait les points de la commande — les points
// gagnés sont retirés, les points utilisés rendus, la récompense du parrain retirée. Une seule fois.
// deno-lint-ignore no-explicit-any
export async function reverseLoyalty(s: any): Promise<boolean> {
  const buyer = String(s.client_reference_id ?? "");
  if (!UUID.test(buyer) || !DB_URL || !DB_KEY) return true;
  const order = orderKey(s);
  const rows: Record<string, unknown>[] = [];
  const earned = Math.floor(Math.max(0, Number(s.amount_subtotal ?? 0) - Number(s.total_details?.amount_discount ?? 0)) / 100);
  if (earned > 0) rows.push({ user_id: buyer, points: -earned, reason: "remboursement achat", order_id: order });
  const used = Math.floor(Number(s.metadata?.points_used ?? 0));
  if (used > 0 && used % 100 === 0) rows.push({ user_id: buyer, points: used, reason: "remboursement utilisation", order_id: order });
  const referrer = String(s.metadata?.referrer ?? "");
  if (UUID.test(referrer) && referrer !== buyer) rows.push({ user_id: referrer, points: -REFERRER_POINTS, reason: "remboursement parrainage", order_id: order });
  if (!rows.length) return true;
  const r = await dbInsert("loyalty_transactions", rows, "user_id,reason,order_id");
  if (!r.ok) { console.error("loyalty refund", r.status, await r.text()); return false; }
  return true;
}

// Marques en métal précieux → métal et titre légal. Le reste (montres, acier, plaqué) n'entre pas au registre.
const PRECIOUS: Record<string, { metal: string; titre: number }> = {
  "jackie-gold": { metal: "Or", titre: 585 },
  "orus-bijoux": { metal: "Argent", titre: 925 },
};

type Product = { ref: string; name: string; brand: string; brand_slug: string; specs?: Record<string, string> };

const enc = new TextEncoder();

function hex(buf: ArrayBuffer) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Vérifie l'en-tête Stripe-Signature (t=…,v1=…) : HMAC-SHA256 de "t.payload" avec le whsec.
async function verify(payload: string, header: string | null) {
  if (!header || !WEBHOOK_SECRET) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${payload}`)));
  return header.split(",").filter((kv) => kv.startsWith("v1=")).some((kv) => safeEqual(kv.slice(3), expected));
}

async function stripe(path: string) {
  const res = await fetch(`${STRIPE_API}/v1/${path}`, { headers: { Authorization: `Bearer ${STRIPE_KEY}` } });
  if (!res.ok) throw new Error(`stripe ${path} ${res.status}`);
  return res.json();
}

function grams(w?: string) {
  const n = parseFloat(String(w ?? "").replace(",", ".").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function address(a?: Record<string, string> | null) {
  if (!a) return "";
  return [a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------- e-mail « nouvelle commande »
// À chaque paiement, un mail complet part vers contact@maisonrolf.com (et vers les adresses du secret
// ORDER_MAIL_TO, séparées par des virgules, si Florian en ajoute) : n° de commande, client, adresse,
// téléphone, articles (référence, taille, quantité, prix), livraison, total. Aucune donnée de carte.
// Un seul mail par paiement : le PaymentIntent Stripe est marqué (metadata rolf_mail) après l'envoi.
// Un mail qui ne part pas ne bloque jamais la commande (points, registre).
const BREVO_KEY = Deno.env.get("BREVO_API_KEY") ?? "";
const BREVO_URL = (Deno.env.get("BREVO_API_BASE") ?? "https://api.brevo.com").replace(/\/$/, "") + "/v3/smtp/email";
const SHOP_INBOX = "contact@maisonrolf.com";
const MAIL_RX = /^[^@\s<>"',;]+@[^@\s<>"',;]+\.[^@\s<>"',;]+$/;
const escH = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const line1 = (v: unknown, max = 200) => String(v ?? "").replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
const eur = (cents: number) => (Math.round(cents) / 100).toFixed(2).replace(".", ",") + " €";

export function orderRecipients(): string[] {
  const extra = (Deno.env.get("ORDER_MAIL_TO") ?? "").split(",").map((x) => x.trim()).filter((x) => MAIL_RX.test(x));
  return [...new Set([SHOP_INBOX, ...extra])].slice(0, 5);
}

const PAY_LABEL: Record<string, string> = {
  card: "Carte bancaire", klarna: "Klarna", link: "Link (Stripe)", amazon_pay: "Amazon Pay", paypal: "PayPal",
  bancontact: "Bancontact", eps: "EPS", mb_way: "MB WAY", satispay: "Satispay", revolut_pay: "Revolut Pay",
  sepa_debit: "Prélèvement SEPA", apple_pay: "Apple Pay", google_pay: "Google Pay",
};

// deno-lint-ignore no-explicit-any
export function orderMail(s: any, items: any[], payType = ""): Record<string, unknown> {
  const ship = s.shipping_details ?? s.collected_information?.shipping_details ?? null;
  const cust = s.customer_details ?? {};
  const order = orderKey(s);
  const name = line1(ship?.name ?? cust.name, 120) || "Client";
  const email = line1(cust.email, 200);
  const phone = line1(cust.phone, 40);
  const shipAddr = ship?.address ?? cust.address ?? null;
  // Facturation : l'adresse saisie au paiement si elle est complète, sinon celle de livraison
  const billAddr = cust.address?.line1 ? cust.address : shipAddr;
  const billName = line1(cust.name ?? ship?.name, 120) || name;
  const date = new Date((s.created ?? Date.now() / 1000) * 1000).toLocaleString("fr-FR", { timeZone: "Europe/Paris" });
  const lines = (items ?? []).slice(0, 100).map((li) => {
    const meta = li.price?.product?.metadata ?? {};
    const qty = Number(li.quantity) || 1, total = Number(li.amount_total) || 0;
    return {
      name: line1(li.description ?? li.price?.product?.name, 200),
      ref: line1(meta.ref, 40), size: line1(meta.size, 20),
      qty, total, unit: Math.round(total / qty),
    };
  });
  const products = lines.reduce((t, l) => t + l.total, 0);
  const shipping = Number(s.total_details?.amount_shipping ?? s.shipping_cost?.amount_total ?? 0);
  const discount = Number(s.total_details?.amount_discount ?? 0);
  const total = Number(s.amount_total ?? 0);
  const zone = line1(s.metadata?.zone, 20);
  const pay = PAY_LABEL[payType] ?? (payType ? line1(payType, 30) : "Carte bancaire / Stripe");
  const dash = `https://dashboard.stripe.com/${s.livemode ? "" : "test/"}payments/${encodeURIComponent(String(s.payment_intent ?? ""))}`;
  const addrLines = (n: string, a: Record<string, string> | null) => [n, line1(a?.line1, 120), line1(a?.line2, 120),
    [line1(a?.postal_code, 20), line1(a?.city, 80).toUpperCase()].filter(Boolean).join(" "), line1(a?.country, 10), phone].filter(Boolean);

  // ---- texte brut (messageries sans HTML)
  const txtItems = lines.map((l) => `${l.ref || "—"} | ${l.name}${l.size ? ` (taille ${l.size})` : ""} | ${eur(l.unit)} | ${l.qty} | ${eur(l.total)}`).join("\n");
  const text = `ROLF — Nouvelle commande

Commande : ${order} passée le ${date}
Paiement : ${pay}

Référence | Produit | Prix unitaire | Quantité | Prix total
${txtItems || "—"}

Produits : ${eur(products)}
Réductions : ${discount ? "-" + eur(discount) : eur(0)}
Livraison${zone ? ` (${zone})` : ""} : ${eur(shipping)}
TVA : non applicable, art. 293 B du CGI
Total payé : ${eur(total)}

Adresse de livraison :
${addrLines(name, shipAddr).join("\n")}

Adresse de facturation :
${addrLines(billName, billAddr).join("\n")}

E-mail du client : ${email || "—"}
Paiement dans Stripe : ${dash}
— Répondez à ce mail pour écrire au client.`;

  // ---- HTML, mis en page comme un bon de commande (à transférer tel quel)
  const td = "padding:8px;border:1px solid #ddd;font-size:13px;vertical-align:top";
  const th = "padding:8px;border:1px solid #ddd;font-size:13px;background:#f5f3ef;text-align:left";
  const tr = (k: string, v: string, bold = false) => `<tr><td style="${td};text-align:right;border-right:none">${bold ? `<strong>${k}</strong>` : k}</td><td style="${td};width:110px;white-space:nowrap">${bold ? `<strong>${v}</strong>` : v}</td></tr>`;
  const addrBox = (title: string, ls: string[]) => `<td style="width:50%;vertical-align:top;padding:0 6px"><p style="font-weight:bold;margin:0 0 6px">${title}</p><div style="border:1px solid #ddd;padding:10px;font-size:13px;line-height:1.5">${ls.map((x, i) => i === 0 ? `<strong>${escH(x)}</strong>` : escH(x)).join("<br>")}</div></td>`;
  const htmlItems = lines.map((l) => `<tr><td style="${td}">${escH(l.ref || "—")}</td><td style="${td}">${escH(l.name)}${l.size ? `<br><span style="color:#777">Taille ${escH(l.size)}</span>` : ""}</td><td style="${td};white-space:nowrap">${escH(eur(l.unit))}</td><td style="${td};text-align:center">${l.qty}</td><td style="${td};white-space:nowrap">${escH(eur(l.total))}</td></tr>`).join("");
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:640px;margin:0 auto">
<div style="text-align:center;padding:16px 0"><img src="https://maisonrolf.com/rolf-logo-192.png" width="64" height="64" alt="ROLF" style="border:0"><div style="font-size:20px;font-weight:bold;color:#12352f;margin-top:6px">ROLF — Nouvelle commande</div></div>
<p style="font-weight:bold;font-size:15px;margin:16px 0 8px">Détails de la commande</p>
<div style="border:1px solid #ddd;padding:12px;font-size:14px;line-height:1.7"><strong>Commande :</strong> ${escH(order)} passée le ${escH(date)}<br><strong>Paiement :</strong> ${escH(pay)}</div>
<table style="border-collapse:collapse;width:100%;margin:16px 0 0"><tr><th style="${th}">Référence</th><th style="${th}">Produit</th><th style="${th}">Prix unitaire</th><th style="${th}">Quantité</th><th style="${th}">Prix total</th></tr>${htmlItems}</table>
<table style="border-collapse:collapse;width:100%">${tr("Produits", escH(eur(products)))}${tr("Réductions", escH(discount ? "-" + eur(discount) : eur(0)))}${tr(`Livraison${zone ? ` (${escH(zone)})` : ""}`, escH(eur(shipping)))}${tr("TVA", "non applicable, art. 293 B du CGI")}${tr("Total payé", escH(eur(total)), true)}</table>
<table style="width:100%;border-collapse:collapse;margin-top:20px"><tr>${addrBox("Adresse de livraison", addrLines(name, shipAddr))}${addrBox("Adresse de facturation", addrLines(billName, billAddr))}</tr></table>
<p style="font-size:13px;margin-top:16px">E-mail du client : ${escH(email || "—")}</p>
<p style="font-size:13px"><a href="${escH(dash)}" style="color:#12352f">Voir le paiement dans Stripe</a> · Répondez à ce mail pour écrire au client.</p></div>`;

  const mail: Record<string, unknown> = {
    sender: { name: "Site ROLF", email: SHOP_INBOX },
    to: orderRecipients().map((e) => ({ email: e })),
    subject: `Nouvelle commande ${order} — ${eur(total)} — ${name}`.slice(0, 180),
    textContent: text,
    htmlContent: html,
  };
  if (MAIL_RX.test(email)) mail.replyTo = { email, name };
  return mail;
}

// deno-lint-ignore no-explicit-any
export async function sendOrderMail(s: any, items: any[]): Promise<string> {
  if (!BREVO_KEY || !STRIPE_KEY) return "mail not configured";
  const pi = String(s.payment_intent ?? "");
  if (!/^pi_[A-Za-z0-9]+$/.test(pi)) return "no payment intent";
  try {
    const intent = await stripe(`payment_intents/${pi}?expand[]=latest_charge`);
    if (intent?.metadata?.rolf_mail) return "already sent";
    const payType = String(intent?.latest_charge?.payment_method_details?.type ?? intent?.payment_method_types?.[0] ?? "");
    const r = await fetch(BREVO_URL, {
      method: "POST",
      headers: { "api-key": BREVO_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(orderMail(s, items, payType)),
    });
    if (!r.ok) { console.error("order mail", r.status, await r.text()); return "mail error"; }
    await fetch(`${STRIPE_API}/v1/payment_intents/${pi}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "metadata[rolf_mail]=" + encodeURIComponent(new Date().toISOString()),
    }).catch((e) => console.error("order mail mark", e));
    return "sent";
  } catch (e) {
    console.error("order mail", e);
    return "mail error";
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  // Taille maximum (un événement Stripe fait quelques Ko) : refusé avant toute lecture
  if (Number(req.headers.get("content-length") ?? "0") > 256 * 1024) return new Response("too large", { status: 413 });
  const payload = await req.text();
  if (payload.length > 256 * 1024) return new Response("too large", { status: 413 });
  if (!(await verify(payload, req.headers.get("stripe-signature")))) return new Response("bad signature", { status: 400 });

  const event = JSON.parse(payload);
  if (event.type === "charge.refunded") {
    const ch = event.data.object;
    if (!ch.refunded || !ch.payment_intent) return new Response("partial refund: points kept", { status: 200 });
    const list = await stripe(`checkout/sessions?payment_intent=${encodeURIComponent(String(ch.payment_intent))}&limit=1`);
    const sess = list.data?.[0];
    if (!sess) return new Response("no checkout session", { status: 200 });
    return (await reverseLoyalty(sess)) ? new Response("points reversed", { status: 200 }) : new Response("db error", { status: 500 });
  }
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
    return new Response("ignored", { status: 200 });
  }
  const s = event.data.object;
  if (s.payment_status !== "paid") return new Response("not paid yet", { status: 200 });

  // Welcome code used in this order: note it on the subscriber's line (the code is already
  // single-use in Stripe; this keeps the newsletter table up to date).
  const promo = String(s.metadata?.promo ?? "");
  if (promo && DB_URL && DB_KEY) {
    await fetch(`${DB_URL}/rest/v1/newsletter?code=eq.${encodeURIComponent(promo)}&code_used_at=is.null`, {
      method: "PATCH",
      headers: { ...DB_AUTH, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ code_used_at: new Date().toISOString(), code_order: s.id }),
    }).catch((e) => console.error("promo", e));
  }

  if (!(await applyLoyalty(s))) return new Response("db error", { status: 500 }); // Stripe réessaiera

  const res = await fetch(`${SITE_URL}/data/products.json`, { headers: { "Cache-Control": "no-cache" } });
  const catalog = new Map<string, Product>(((await res.json()) as Product[]).map((p) => [p.ref, p]));
  const items = await stripe(`checkout/sessions/${s.id}/line_items?limit=100&expand[]=data.price.product`);
  // Mail « nouvelle commande » (jamais bloquant ; une seule fois par paiement)
  console.log("order mail:", await sendOrderMail(s, items.data ?? []));

  const ship = s.shipping_details ?? s.collected_information?.shipping_details ?? null;
  const cust = s.customer_details ?? {};
  const day = new Date((s.created ?? Date.now() / 1000) * 1000).toISOString().slice(0, 10);

  const rows: Record<string, unknown>[] = [];
  for (const li of items.data ?? []) {
    const meta = li.price?.product?.metadata ?? {};
    const p = catalog.get(String(meta.ref ?? ""));
    const precious = p && PRECIOUS[p.brand_slug];
    if (!p || !precious) continue;
    const unitPrice = Math.round((li.amount_total ?? 0) / (li.quantity || 1)) / 100;
    for (let u = 1; u <= (li.quantity ?? 1); u++) {
      rows.push({
        source: "site",
        ref: p.ref,
        marque: p.brand,
        designation: p.name,
        taille: meta.size || "",
        metal: precious.metal,
        titre: precious.titre,
        poids_g: grams(p.specs?.weight),
        date_vente: day,
        client_nom: ship?.name ?? cust.name ?? "",
        client_adresse: address(ship?.address ?? cust.address),
        commande: s.id,
        prix_vente: unitPrice,
        mode_sortie: "Vente en ligne",
        stripe_session: s.id,
        unite: u,
      });
    }
  }
  if (!rows.length) return new Response("no precious items", { status: 200 });

  // Stripe peut renvoyer le même événement plusieurs fois : la contrainte unique ignore les doublons.
  const ins = await fetch(`${DB_URL}/rest/v1/livre_police?on_conflict=stripe_session,ref,taille,unite`, {
    method: "POST",
    headers: {
      ...DB_AUTH, "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  });
  if (!ins.ok) {
    console.error("insert", ins.status, await ins.text());
    return new Response("db error", { status: 500 }); // Stripe réessaiera
  }
  return new Response(`ok ${rows.length}`, { status: 200 });
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
