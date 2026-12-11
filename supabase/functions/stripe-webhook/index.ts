// ROLF — reçoit les notifications Stripe et remplit le livre de police.
//
// À chaque paiement réussi (checkout.session.completed), chaque bijou Jackie (or 585)
// ou Orus (argent 925) de la commande devient une ligne de public.livre_police :
// une ligne par exemplaire, avec date, client, adresse, n° de commande, prix, métal,
// titre et poids (lus dans data/products.json). Les montres et l'acier sont ignorés.
//
// Secrets :
//   STRIPE_SECRET_KEY        déjà utilisé par create-checkout
//   STRIPE_WEBHOOK_SECRET    whsec_… (Stripe → Développeurs → Webhooks → le point de terminaison)
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY   fournis automatiquement par Supabase

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://flolagonne35-cmyk.github.io/Site-internet-").replace(/\/$/, "");
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
const STRIPE_API = Deno.env.get("STRIPE_API_BASE") ?? "https://api.stripe.com";
const DB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const DB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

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

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  // Taille maximum (un événement Stripe fait quelques Ko) : refusé avant toute lecture
  if (Number(req.headers.get("content-length") ?? "0") > 256 * 1024) return new Response("too large", { status: 413 });
  const payload = await req.text();
  if (payload.length > 256 * 1024) return new Response("too large", { status: 413 });
  if (!(await verify(payload, req.headers.get("stripe-signature")))) return new Response("bad signature", { status: 400 });

  const event = JSON.parse(payload);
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
      headers: { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ code_used_at: new Date().toISOString(), code_order: s.id }),
    }).catch((e) => console.error("promo", e));
  }

  const res = await fetch(`${SITE_URL}/data/products.json`, { headers: { "Cache-Control": "no-cache" } });
  const catalog = new Map<string, Product>(((await res.json()) as Product[]).map((p) => [p.ref, p]));
  const items = await stripe(`checkout/sessions/${s.id}/line_items?limit=100&expand[]=data.price.product`);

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
      apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}`, "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  });
  if (!ins.ok) {
    console.error("insert", ins.status, await ins.text());
    return new Response("db error", { status: 500 }); // Stripe réessaiera
  }
  return new Response(`ok ${rows.length}`, { status: 200 });
});
