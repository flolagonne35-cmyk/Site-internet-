// ROLF — creates a Stripe Checkout Session from the visitor's cart.
//
// The browser sends only references, sizes and quantities. Every price, name and
// availability is re-read here from data/products.json on the live site, so a
// visitor cannot change what they pay by editing the page.
//
// Secrets (set by .github/workflows/deploy-checkout.yml):
//   STRIPE_SECRET_KEY   sk_test_... while testing, sk_live_... once the account is validated
// Provided automatically by Supabase (welcome codes, table public.newsletter):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Optional:
//   SITE_URL            defaults to https://maisonrolf.com
//   ALLOWED_ORIGINS     comma-separated, defaults to the GitHub Pages origin + maisonrolf.com

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://maisonrolf.com").replace(/\/$/, "");
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const STRIPE_API = Deno.env.get("STRIPE_API_BASE") ?? "https://api.stripe.com";
const DB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const DB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Newsletter welcome code: ROLF10-XXXXXX, one per subscriber, 10 % off the items, single use.
const WELCOME_COUPON = "ROLF-BIENVENUE-10";
const WELCOME_CODE = /^ROLF10-[A-Z0-9]{6}$/;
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
    headers: { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}` },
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

const MAX_BODY = 10 * 1024;   // 10 Ko : un panier de 50 articles en fait moins de 4

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (!STRIPE_KEY) return json({ error: "Paiement non configuré." }, 503, origin);

  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) return json({ error: "Requête trop grande." }, 413, origin);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "Requête trop grande." }, 413, origin);
  let body: { items?: { ref?: string; size?: string; qty?: number }[]; zone?: string; lang?: string; promo?: string };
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

  // Welcome code (newsletter): checked before the payment page opens
  const promoCode = String(body.promo ?? "").trim().toUpperCase();
  let discounts: { promotion_code: string }[] | undefined;
  if (promoCode) {
    if (!WELCOME_CODE.test(promoCode)) return json({ error: t("Ce code de réduction n'existe pas.", "This discount code doesn't exist.") }, 400, origin);
    const w = await welcomeDiscount(promoCode);
    if (w.error === "unknown") return json({ error: t("Ce code de réduction n'existe pas.", "This discount code doesn't exist.") }, 400, origin);
    if (w.error === "used") return json({ error: t("Ce code de réduction a déjà été utilisé.", "This discount code has already been used.") }, 409, origin);
    if (w.error) return json({ error: t("Le code de réduction ne peut pas être vérifié pour l'instant. Réessayez dans un instant.", "The discount code can't be checked right now. Please try again shortly.") }, 502, origin);
    discounts = [{ promotion_code: w.id! }];
  }

  const freeFrom = zone.freeFromCents;
  const shippingCents = freeFrom !== null && subtotalCents >= freeFrom ? 0 : zone.cents;
  const base = lang === "fr" ? SITE_URL : `${SITE_URL}/${lang}`;
  const session = {
    mode: "payment",
    locale: lang,
    line_items: lineItems,
    success_url: `${base}/commande-confirmee.html?session_id={CHECKOUT_SESSION_ID}`,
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
    custom_text: {
      submit: {
        message: t(
          "En validant, vous acceptez nos conditions générales de vente (maisonrolf.com/cgv.html). TVA non applicable, art. 293 B du CGI.",
          "By paying, you accept our terms & conditions of sale (maisonrolf.com/cgv.html). VAT not applicable, art. 293 B of the French Tax Code.",
        ),
      },
    },
    metadata: { zone: zoneKey, items: summary.join(", ").slice(0, 500), ...(discounts ? { promo: promoCode } : {}) },
    payment_intent_data: { description: `ROLF — ${summary.join(", ")}`.slice(0, 1000) },
  };

  const res = await fetch(`${STRIPE_API}/v1/checkout/sessions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: formEncode(session),
  });
  const data = await res.json();
  if (!res.ok) {
    console.error("stripe", res.status, JSON.stringify(data?.error ?? data));
    return json({ error: t("Le paiement n'a pas pu démarrer. Réessayez dans un instant.", "Payment could not be started. Please try again shortly.") }, 502, origin);
  }
  return json({ url: data.url }, 200, origin);
}

if (!Deno.env.get("ROLF_TEST")) Deno.serve(handler);
