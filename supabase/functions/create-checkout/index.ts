// Mode réel activé le 12/12/2026 (clés live dans les secrets GitHub).
// ROLF — creates a Stripe Checkout Session from the visitor's cart.
//
// The browser sends only references, sizes and quantities. Every price, name and
// availability is re-read here from data/products.json on the live site, so a
// visitor cannot change what they pay by editing the page.
//
// Secrets (set by .github/workflows/deploy-checkout.yml):
//   STRIPE_SECRET_KEY   sk_test_... while testing, sk_live_... once the account is validated
// Provided automatically by Supabase (welcome codes, table public.newsletter):
//   SUPABASE_URL, SUPABASE_SECRET_KEYS (or the legacy SUPABASE_SERVICE_ROLE_KEY)
// Optional:
//   SITE_URL            defaults to https://maisonrolf.com
//   ALLOWED_ORIGINS     comma-separated, defaults to the GitHub Pages origin + maisonrolf.com

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://maisonrolf.com").replace(/\/$/, "");
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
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
// Newsletter welcome code: ROLF10-XXXXXX, one per subscriber, 10 % off the items, single use.
const WELCOME_COUPON = "ROLF-BIENVENUE-10";
const WELCOME_CODE = /^ROLF10-[A-Z0-9]{6}$/;
// Loyalty (keep in sync with supabase/fidelite.sql, stripe-webhook and the « Mon compte » page):
// 1 point per euro paid for the items; 100 points = 5 € off, by steps of 100, at payment.
export const POINTS_STEP = 100;
export const POINTS_STEP_CENTS = 500;
// Referral: PARRAIN-XXXXXX, 10 € off a signed-in customer's FIRST order of 80 € or more.
const REFERRAL_CODE = /^PARRAIN-[A-Z0-9]{6}$/;
const REFERRAL_COUPON = "ROLF-PARRAINAGE-10";
export const REFERRAL_CENTS = 1000;
export const REFERRAL_MIN_CENTS = 8000;
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://maisonrolf.com,https://www.maisonrolf.com,https://rolf.flolagonne35.workers.dev,https://flolagonne35-cmyk.github.io").split(",").map((s) => s.trim());

// Shipping rules — keep in sync with SHIPPING in js/main.js and the "Livraison & retours" page.
// Same grid as Ocarat (standard home delivery), final prices (no VAT charged: art. 293 B).
// Other destinations (USA…) are on quote: no online payment.
const Z = (cents: number, freeFromCents: number | null, days: [number, number], countries: string[], fr: string, en: string) =>
  ({ cents, freeFromCents, days, countries, label: { fr, en } });
export const SHIPPING = {
  FR: Z(790, 7000, [2, 4], ["FR", "MC"], "Livraison France — 48 h", "Delivery France — 48 h"),
  BE: Z(690, null, [2, 4], ["BE"], "Livraison Belgique — 48 h", "Delivery Belgium — 48 h"),
  EU: Z(1500, null, [5, 8], ["AT", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"], "Livraison Union européenne", "Delivery European Union"),
  CH: Z(1800, null, [5, 8], ["CH", "LI"], "Livraison Suisse (droits de douane éventuels à la charge du destinataire)", "Delivery Switzerland (any customs duties paid by the recipient)"),
  EUX: Z(1800, null, [5, 8], ["GB", "NO", "IS", "TR", "RS", "SM", "AD", "ME", "AL", "MK", "BA"], "Livraison Europe hors UE (droits de douane éventuels à la charge du destinataire)", "Delivery Europe outside the EU (any customs duties paid by the recipient)"),
  DOM: Z(2508, null, [5, 7], ["GP", "MQ", "GF", "RE", "YT", "PF", "PM", "BL", "MF"], "Livraison Outre-mer (taxes locales éventuelles à la charge du destinataire)", "Delivery French overseas (any local taxes paid by the recipient)"),
  AM: Z(3500, null, [3, 8], ["CA", "MX", "BR", "AR", "CL", "CO", "PE", "UY"], "Livraison Amériques (droits de douane éventuels à la charge du destinataire)", "Delivery Americas (any customs duties paid by the recipient)"),
  AS: Z(3500, null, [5, 7], ["CN", "JP", "IN", "SG", "AE", "SA", "HK", "KR", "TW", "TH", "MY", "QA", "KW", "BH", "OM"], "Livraison Asie et Moyen-Orient (droits de douane éventuels à la charge du destinataire)", "Delivery Asia & Middle East (any customs duties paid by the recipient)"),
  PAC: Z(4900, null, [5, 10], ["NC", "AU", "NZ", "PH", "WF"], "Livraison Pacifique (droits de douane éventuels à la charge du destinataire)", "Delivery Pacific (any customs duties paid by the recipient)"),
};
type ZoneKey = keyof typeof SHIPPING;

type Product = {
  ref: string; name: string; name_en?: string; brand: string; brand_slug: string; type: string; price: number;
  img?: string; availability?: string; retired?: boolean; sizes_in_stock?: string[]; specs?: Record<string, string>;
};

let catalog: Map<string, Product> | null = null;
let catalogAt = 0;

async function getCatalog(): Promise<Map<string, Product>> {
  if (catalog && Date.now() - catalogAt < 10 * 60 * 1000) return catalog;
  const res = await fetch(`${SITE_URL}/data/products.json`, { headers: { "Cache-Control": "no-cache" } });
  if (!res.ok) throw new Error(`catalogue ${res.status}`);
  const list: Product[] = await res.json();
  // Brands on pause (data/catalog_pause.json, written by the site build): not for sale.
  // Note: GitHub only looks at the first 300 changed files to start the deploy of this function —
  // after a very large commit, push a small change here so it is deployed.
  let paused = new Set<string>();
  try {
    const pr = await fetch(`${SITE_URL}/data/catalog_pause.json`, { headers: { "Cache-Control": "no-cache" } });
    if (pr.ok) paused = new Set(((await pr.json())?.brands ?? []).map(String));
  } catch { /* no pause file: nothing paused */ }
  for (const p of list) if (paused.has(p.brand_slug)) p.retired = true;
  catalog = new Map(list.map((p) => [p.ref, p]));
  catalogAt = Date.now();
  return catalog;
}

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Vary": "Origin",
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });
}

// Stripe's API takes form-encoded nested fields: line_items[0][price_data][currency]=eur
function formEncode(obj: unknown, prefix = "", out = new URLSearchParams()): URLSearchParams {
  if (obj === null || obj === undefined) return out;
  if (Array.isArray(obj)) obj.forEach((v, i) => formEncode(v, `${prefix}[${i}]`, out));
  else if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) formEncode(v, prefix ? `${prefix}[${k}]` : k, out);
  } else out.append(prefix, String(obj));
  return out;
}

async function stripeCall(path: string, method = "GET", params?: unknown) {
  const res = await fetch(`${STRIPE_API}/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params ? formEncode(params) : undefined,
  });
  return { ok: res.ok, status: res.status, data: await res.json() };
}

// The welcome code must belong to a subscriber and be unused. It becomes a Stripe promotion
// code limited to ONE redemption, so Stripe itself refuses a second use (even two open tabs).
async function welcomeDiscount(code: string): Promise<{ id?: string; error?: "unknown" | "used" | "down" }> {
  if (!DB_URL || !DB_KEY) return { error: "down" };
  const q = await fetch(`${DB_URL}/rest/v1/newsletter?code=eq.${encodeURIComponent(code)}&select=code,code_used_at`, {
    headers: { ...DB_AUTH },
  });
  if (!q.ok) return { error: "down" };
  const rows = await q.json();
  if (!rows.length) return { error: "unknown" };
  if (rows[0].code_used_at) return { error: "used" };
  const coupon = await stripeCall(`coupons/${WELCOME_COUPON}`);
  if (!coupon.ok) {
    const made = await stripeCall("coupons", "POST", { id: WELCOME_COUPON, percent_off: 10, duration: "once", name: "Bienvenue -10 %" });
    if (!made.ok && made.data?.error?.code !== "resource_already_exists") { console.error("coupon", JSON.stringify(made.data)); return { error: "down" }; }
  }
  const found = await stripeCall(`promotion_codes?code=${encodeURIComponent(code)}&limit=1`);
  let promo = found.ok ? found.data?.data?.[0] : null;
  if (!promo) {
    let made = await stripeCall("promotion_codes", "POST", { promotion: { type: "coupon", coupon: WELCOME_COUPON }, code, max_redemptions: 1 });
    // accounts on an older Stripe API version take the coupon directly
    if (!made.ok && made.status === 400) made = await stripeCall("promotion_codes", "POST", { coupon: WELCOME_COUPON, code, max_redemptions: 1 });
    if (!made.ok) { console.error("promotion_code", JSON.stringify(made.data)); return { error: "down" }; }
    promo = made.data;
  }
  if (!promo.active || (promo.max_redemptions && promo.times_redeemed >= promo.max_redemptions)) return { error: "used" };
  return { id: promo.id };
}

// Database read with the server key (never sent to the browser)
async function dbRows(path: string): Promise<Record<string, unknown>[] | null> {
  if (!DB_URL || !DB_KEY) return null;
  const r = await fetch(`${DB_URL}/rest/v1/${path}`, { headers: { ...DB_AUTH } });
  return r.ok ? await r.json() : null;
}

// The signed-in customer, checked by Supabase itself from the session token the page sends.
// A forged or expired token gives nobody: the order is then a guest order (no points).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
async function signedInUser(req: Request): Promise<{ id: string; email: string } | null> {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(auth);
  if (!m || !DB_URL || !DB_KEY) return null;
  try {
    const r = await fetch(`${DB_URL}/auth/v1/user`, { headers: { apikey: DB_KEY, Authorization: `Bearer ${m[1]}` } });
    if (!r.ok) return null;
    const u = await r.json();
    return u && typeof u.id === "string" && UUID.test(u.id) ? { id: u.id, email: String(u.email ?? "") } : null;
  } catch { return null; }
}

async function ensureCoupon(id: string, params: Record<string, unknown>): Promise<boolean> {
  const c = await stripeCall(`coupons/${id}`);
  if (c.ok) return true;
  const made = await stripeCall("coupons", "POST", { id, ...params });
  if (!made.ok && made.data?.error?.code !== "resource_already_exists") { console.error("coupon", JSON.stringify(made.data)); return false; }
  return true;
}

const MAX_BODY = 10 * 1024;   // 10 Ko : un panier de 50 articles en fait moins de 4

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (!STRIPE_KEY) return json({ error: "Paiement non configuré." }, 503, origin);

  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) return json({ error: "Requête trop grande." }, 413, origin);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "Requête trop grande." }, 413, origin);
  let body: { items?: { ref?: string; size?: string; qty?: number }[]; zone?: string; lang?: string; promo?: string; usePoints?: boolean; validateOnly?: boolean };
  try { body = JSON.parse(raw); } catch { return json({ error: "Requête invalide." }, 400, origin); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Requête invalide." }, 400, origin);

  // Site language: fr, en, de (es, it, nl later). Messages: French for fr, English otherwise.
  const lang = ["en", "de", "es", "it", "nl"].includes(String(body.lang)) ? String(body.lang) : "fr";
  const t = (fr: string, en: string) => (lang === "fr" ? fr : en);
  if (body.zone === "WORLD") return json({ error: t("Livraison sur devis pour cette destination : contactez-nous.", "Delivery on quote for this destination: please contact us.") }, 400, origin);
  const z = String(body.zone ?? "FR");
  const zoneKey: ZoneKey = z === "EU1" || z === "EU2" ? "EU" : (Object.hasOwn(SHIPPING, z) ? z as ZoneKey : "FR");
  const zone = SHIPPING[zoneKey];
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0 || items.length > 50) return json({ error: t("Panier vide ou trop grand.", "Cart is empty or too large.") }, 400, origin);

  let products: Map<string, Product>;
  try { products = await getCatalog(); } catch (e) {
    console.error(e);
    return json({ error: t("Catalogue momentanément indisponible.", "Catalogue temporarily unavailable.") }, 502, origin);
  }

  // Business days before shipping, per item — keep in sync with product.html.
  const leadDays = (p: Product) =>
    p.availability === "order" || p.availability === "preorder" ? 15
      : p.brand_slug === "jackie-gold" ? 15 : p.brand_slug === "orus-bijoux" ? 10 : 0;
  let maxLead = 0;
  const lineItems: unknown[] = [];
  let subtotalCents = 0;
  const summary: string[] = [];
  for (const it of items) {
    const p = products.get(String(it.ref ?? ""));
    const qty = Math.floor(Number(it.qty));
    if (!p) return json({ error: t("Un article du panier n'existe plus. Retirez-le puis réessayez.", "An item in your cart no longer exists. Remove it and try again.") }, 400, origin);
    if (!(qty >= 1 && qty <= 10)) return json({ error: t("Maximum 10 exemplaires par article.", "Maximum 10 of each item.") }, 400, origin);
    const name = lang === "fr" ? p.name : (((p as Record<string, unknown>)[`name_${lang}`] as string | undefined) ?? p.name_en ?? p.name);
    if ((p.availability ?? "in") === "out" || p.retired || !p.img) {
      return json({ error: t(`« ${name} » n'est plus disponible. Retirez-le du panier.`, `“${name}” is no longer available. Please remove it from your cart.`) }, 409, origin);
    }
    let size = String(it.size ?? "").trim().slice(0, 10);
    if (p.type === "bagues") {
      const allowed = (p.availability ?? "in") === "in" && p.sizes_in_stock?.length
        ? p.sizes_in_stock : String(p.specs?.size ?? "").split(/[,;]\s*/).filter(Boolean);
      if (allowed.length && !allowed.includes(size)) {
        return json({ error: t(`Choisissez une taille disponible pour « ${name} ».`, `Please choose an available size for “${name}”.`) }, 400, origin);
      }
    } else size = "";
    const unit = Math.round(p.price * 100);
    if (!(unit > 0)) return json({ error: t("Prix invalide.", "Invalid price.") }, 400, origin);
    subtotalCents += unit * qty;
    maxLead = Math.max(maxLead, leadDays(p));
    summary.push(`${p.ref}${size ? ` T${size}` : ""} x${qty}`);
    const lead = leadDays(p);
    const status = p.availability === "preorder" ? t(" · Précommande", " · Pre-order")
      : p.availability === "order" ? t(" · Expédié sous 10 à 15 jours", " · Ships in 10–15 days")
      : lead ? t(` · Expédié sous ${lead} jours`, ` · Ships within ${lead} days`) : "";
    lineItems.push({
      quantity: qty,
      price_data: {
        currency: "eur",
        unit_amount: unit,
        product_data: {
          name: size ? `${name} — ${t("Taille", "Size")} ${size}` : name,
          description: `${t("Réf.", "Ref.")} ${p.ref}${status}`,
          ...(p.img ? { images: [`${SITE_URL}/images/products/${encodeURIComponent(p.img)}`] } : {}),
          metadata: { ref: p.ref, size },
        },
      },
    });
  }

  // Signed-in customer (optional): earns points, can spend them, can use a referral code
  const user = await signedInUser(req);
  const extraMeta: Record<string, string> = {};
  const promoCode = String(body.promo ?? "").trim().toUpperCase();
  const usePoints = body.usePoints === true;
  let discounts: ({ promotion_code: string } | { coupon: string })[] | undefined;
  if (promoCode && usePoints) {
    return json({ error: t("Un seul avantage par commande : code de réduction ou points fidélité.", "One benefit per order: a discount code or loyalty points.") }, 400, origin);
  }
  if (REFERRAL_CODE.test(promoCode)) {
    if (!user) return json({ error: t("Connectez-vous à votre compte ROLF pour utiliser un code de parrainage.", "Sign in to your ROLF account to use a referral code.") }, 401, origin);
    if (subtotalCents < REFERRAL_MIN_CENTS) return json({ error: t("Le code de parrainage est valable dès 80 € d'achat.", "The referral code applies from €80 of purchases.") }, 400, origin);
    const owner = await dbRows(`referral_codes?code=eq.${encodeURIComponent(promoCode)}&select=user_id`);
    const past = await dbRows(`loyalty_transactions?user_id=eq.${user.id}&reason=eq.achat&select=id&limit=1`);
    const used = await dbRows(`referral_uses?buyer=eq.${user.id}&select=order_id&limit=1`);
    if (!owner || !past || !used) return json({ error: t("Le code ne peut pas être vérifié pour l'instant. Réessayez dans un instant.", "The code can't be checked right now. Please try again shortly.") }, 502, origin);
    if (!owner.length) return json({ error: t("Ce code de parrainage n'existe pas.", "This referral code doesn't exist.") }, 400, origin);
    if (owner[0].user_id === user.id) return json({ error: t("Vous ne pouvez pas utiliser votre propre code de parrainage.", "You can't use your own referral code.") }, 400, origin);
    if (past.length || used.length) return json({ error: t("Le parrainage est réservé à une première commande.", "Referral codes are for a first order only.") }, 409, origin);
    if (!(await ensureCoupon(REFERRAL_COUPON, { amount_off: REFERRAL_CENTS, currency: "eur", duration: "once", name: "Parrainage -10 €" }))) {
      return json({ error: t("Le code ne peut pas être vérifié pour l'instant. Réessayez dans un instant.", "The code can't be checked right now. Please try again shortly.") }, 502, origin);
    }
    discounts = [{ coupon: REFERRAL_COUPON }];
    extraMeta.referral = promoCode;
    extraMeta.referrer = String(owner[0].user_id);
  } else if (promoCode) {
    if (!WELCOME_CODE.test(promoCode)) return json({ error: t("Ce code de réduction n'existe pas.", "This discount code doesn't exist.") }, 400, origin);
    const w = await welcomeDiscount(promoCode);
    if (w.error === "unknown") return json({ error: t("Ce code de réduction n'existe pas.", "This discount code doesn't exist.") }, 400, origin);
    if (w.error === "used") return json({ error: t("Ce code de réduction a déjà été utilisé.", "This discount code has already been used.") }, 409, origin);
    if (w.error) return json({ error: t("Le code de réduction ne peut pas être vérifié pour l'instant. Réessayez dans un instant.", "The discount code can't be checked right now. Please try again shortly.") }, 502, origin);
    discounts = [{ promotion_code: w.id! }];
    extraMeta.promo = promoCode;
  } else if (usePoints) {
    if (!user) return json({ error: t("Connectez-vous à votre compte ROLF pour utiliser vos points.", "Sign in to your ROLF account to use your points.") }, 401, origin);
    const bal = await dbRows(`loyalty_balances?user_id=eq.${user.id}&select=balance`);
    if (!bal) return json({ error: t("Vos points ne peuvent pas être lus pour l'instant. Réessayez dans un instant.", "Your points can't be read right now. Please try again shortly.") }, 502, origin);
    const balance = Math.floor(Number(bal[0]?.balance ?? 0));
    // at least 1 € left to pay on the items
    const steps = Math.max(0, Math.min(Math.floor(balance / POINTS_STEP), Math.floor((subtotalCents - 100) / POINTS_STEP_CENTS)));
    if (steps > 0) {
      const made = await stripeCall("coupons", "POST", { amount_off: steps * POINTS_STEP_CENTS, currency: "eur", duration: "once", max_redemptions: 1, name: `Points fidélité (${steps * POINTS_STEP} pts)` });
      if (!made.ok) { console.error("points coupon", JSON.stringify(made.data)); return json({ error: t("Le paiement n'a pas pu démarrer. Réessayez dans un instant.", "Payment could not be started. Please try again shortly.") }, 502, origin); }
      discounts = [{ coupon: made.data.id }];
      extraMeta.points_used = String(steps * POINTS_STEP);
    }
  }

  // Cart check only (« Apply » in the cart): the code is valid for this cart, nothing is created
  if (body.validateOnly === true) {
    return json({ ok: true, kind: extraMeta.referral ? "referral" : extraMeta.promo ? "welcome" : extraMeta.points_used ? "points" : "none" }, 200, origin);
  }

  // Order number, shown on the confirmation page and on the payment (Stripe dashboard, receipt)
  const day = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const orderNo = `ROLF-${day}-${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;

  const freeFrom = zone.freeFromCents;
  const shippingCents = freeFrom !== null && subtotalCents >= freeFrom ? 0 : zone.cents;
  const base = lang === "fr" ? SITE_URL : `${SITE_URL}/${lang}`;
  const session = {
    mode: "payment",
    locale: lang,
    line_items: lineItems,
    success_url: `${base}/commande-confirmee.html?order=${orderNo}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/index.html?panier=1`,
    shipping_address_collection: { allowed_countries: zone.countries },
    shipping_options: [{
      shipping_rate_data: {
        type: "fixed_amount",
        display_name: zone.label[lang === "fr" ? "fr" : "en"],
        fixed_amount: { amount: shippingCents, currency: "eur" },
        delivery_estimate: { minimum: { unit: "business_day", value: zone.days[0] + maxLead }, maximum: { unit: "business_day", value: zone.days[1] + maxLead } },
      },
    }],
    phone_number_collection: { enabled: true },
    billing_address_collection: "auto",
    // Stripe accepts either a code typed on its page or a discount applied here, not both
    ...(discounts ? { discounts } : { allow_promotion_codes: true }),
    // The customer must tick « I accept the terms of sale » (Stripe: needs the terms URL in Settings → Public details)
    consent_collection: { terms_of_service: "required" },
    custom_text: {
      terms_of_service_acceptance: {
        message: t(
          "J'accepte les [conditions générales de vente](https://maisonrolf.com/cgv.html) et je reconnais avoir pris connaissance de mon droit de rétractation de 14 jours.",
          "I accept the [terms and conditions of sale](https://maisonrolf.com/en/cgv.html) and acknowledge my 14-day right of withdrawal.",
        ),
      },
      submit: {
        message: t(
          "En validant, vous acceptez nos conditions générales de vente (maisonrolf.com/cgv.html). TVA non applicable, art. 293 B du CGI.",
          "By paying, you accept our terms & conditions of sale (maisonrolf.com/cgv.html). VAT not applicable, art. 293 B of the French Tax Code.",
        ),
      },
    },
    // signed-in customer: points are credited to this account when the payment is confirmed
    ...(user ? { client_reference_id: user.id, ...(user.email ? { customer_email: user.email } : {}) } : {}),
    metadata: { order: orderNo, zone: zoneKey, items: summary.join(", ").slice(0, 500), ...extraMeta },
    payment_intent_data: { description: `Commande ${orderNo} — ${summary.join(", ")}`.slice(0, 1000), metadata: { order: orderNo } },
  };

  const create = (sess: unknown) => fetch(`${STRIPE_API}/v1/checkout/sessions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: formEncode(sess),
  });
  let res = await create(session);
  let data = await res.json();
  // Terms URL not yet set in the Stripe dashboard: never block a sale for it (the terms stay
  // written on the payment button); the log says what to set.
  if (!res.ok && /terms of service|terms_of_service|consent/i.test(String(data?.error?.message ?? ""))) {
    console.error("consent_collection refused — set the terms URL in Stripe → Settings → Public details:", data?.error?.message);
    const { consent_collection: _c, ...rest } = session;
    const { terms_of_service_acceptance: _m, ...ct } = session.custom_text;
    res = await create({ ...rest, custom_text: ct });
    data = await res.json();
  }
  if (!res.ok) {
    console.error("stripe", res.status, JSON.stringify(data?.error ?? data));
    return json({ error: t("Le paiement n'a pas pu démarrer. Réessayez dans un instant.", "Payment could not be started. Please try again shortly.") }, 502, origin);
  }
  return json({ url: data.url }, 200, origin);
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
