// Many carts through the REAL payment function (supabase/functions/create-checkout), run
// LOCALLY: the catalogue is the real data/products.json, Stripe and the database are fakes
// (nothing leaves this computer, no real payment, no real key).
//   deno run -A checkout_carts.ts
// Checks, for thousands of random carts: the amount sent to Stripe is the catalogue price
// (never what the browser says), delivery cost, unavailable items refused, ring sizes,
// limits, the welcome code, and that the shop's page and the function agree on delivery.
const ROOT = new URL("../../", import.meta.url).pathname;
const CATALOG = JSON.parse(await Deno.readTextFile(`${ROOT}data/products.json`));

Deno.env.set("ROLF_TEST", "1");
Deno.env.set("SUPABASE_URL", "http://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_dummy");
Deno.env.set("STRIPE_API_BASE", "http://stripe.test");
Deno.env.set("SITE_URL", "http://site.test");

let lastSession: URLSearchParams | null = null;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith("http://site.test/data/products.json")) return new Response(JSON.stringify(CATALOG));
  if (url.startsWith("http://stripe.test/v1/checkout/sessions")) {
    lastSession = new URLSearchParams(String(init?.body ?? ""));
    return new Response(JSON.stringify({ url: "https://checkout.test/s" }));
  }
  if (url.startsWith("http://stripe.test/v1/promotion_codes?")) return new Response(JSON.stringify({ data: [] }));
  if (url.startsWith("http://stripe.test/v1/promotion_codes")) return new Response(JSON.stringify({ id: "promo_1", active: true, max_redemptions: 1, times_redeemed: 0 }));
  if (url.startsWith("http://stripe.test/v1/coupons")) return new Response(JSON.stringify({ id: "ROLF-BIENVENUE-10" }));
  if (url.startsWith("http://db.test/rest/v1/newsletter")) {
    const code = decodeURIComponent(url.split("code=eq.")[1]?.split("&")[0] ?? "");
    if (code === "ROLF10-ABC123") return new Response(JSON.stringify([{ code, code_used_at: null }]));
    if (code === "ROLF10-USED00") return new Response(JSON.stringify([{ code, code_used_at: "2026-12-01" }]));
    return new Response("[]");
  }
  return realFetch(input as Request, init);
}) as typeof fetch;

const mod = await import(`file://${ROOT}supabase/functions/create-checkout/index.ts`);
const handler = mod.handler as (r: Request) => Promise<Response>;
const call = async (body: unknown) => {
  lastSession = null;
  const r = await handler(new Request("http://fn.test/", {
    method: "POST", headers: { origin: "https://maisonrolf.com", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: r.status, data: await r.json(), session: lastSession as URLSearchParams | null };
};

// ---- what the function must do (written here independently)
type P = { ref: string; price: number; type: string; availability?: string; retired?: boolean; img?: string; sizes_in_stock?: string[]; specs?: Record<string, string> };
const buyable = (p: P) => (p.availability ?? "in") !== "out" && !p.retired && !!p.img;
const sizesOf = (p: P) => ((p.availability ?? "in") === "in" && p.sizes_in_stock?.length ? p.sizes_in_stock : String(p.specs?.size ?? "").split(/[,;]\s*/).filter(Boolean));
const ok: P[] = CATALOG.filter(buyable);
const ko: P[] = CATALOG.filter((p: P) => !buyable(p));

// the shop page (js/main.js) and the function must use the same delivery prices
const mainJs = await Deno.readTextFile(`${ROOT}js/main.js`);
const fnTs = await Deno.readTextFile(`${ROOT}supabase/functions/create-checkout/index.ts`);
let seed = 20261211;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

const results: { name: string; good: boolean; detail: string }[] = [];
const check = (name: string, good: boolean, detail = "") => results.push({ name, good, detail });

// zones of the page (js/main.js) and of the payment function: same prices, same countries
const pageLit = mainJs.slice(mainJs.indexOf("const SHIPPING = ") + 17, mainJs.indexOf("};", mainJs.indexOf("const SHIPPING = ")) + 1);
const PAGE: Record<string, { cost?: number; freeFrom?: number | null; countries?: string[]; quote?: boolean }> = new Function("return " + pageLit)();
const FN = (mod as { SHIPPING: Record<string, { cents: number; freeFromCents: number | null; countries: string[] }> }).SHIPPING;
const ZONES = Object.keys(FN);
// prices decided by the owner on 11/12/2026 (Ocarat grid, final prices)
const EXPECT: Record<string, number> = { FR: 790, BE: 690, EU: 1500, CH: 1800, EUX: 1800, DOM: 2508, AM: 3500, AS: 3500, PAC: 4900 };
{
  const bad = ZONES.filter((z) => {
    const a = PAGE[z], b = FN[z];
    return !a || Math.round((a.cost ?? -1) * 100) !== b.cents || b.cents !== EXPECT[z] ||
      (a.freeFrom ?? null) !== (b.freeFromCents === null ? null : b.freeFromCents / 100) || (a.countries ?? []).join() !== b.countries.join();
  });
  const all = ZONES.flatMap((z) => FN[z].countries);
  check("La page et la fonction annoncent la même livraison (10 zones, mêmes prix, mêmes pays)", bad.length === 0 && Object.keys(PAGE).length === ZONES.length + 1, bad.length ? `différent : ${bad.join(", ")}` : `${ZONES.length} zones payantes + « sur devis »`);
  check("Aucun pays dans deux zones", new Set(all).size === all.length);
  check("USA indisponible en ligne (comme Ocarat)", !all.includes("US"));
}
check("Adresse du site par défaut = maisonrolf.com", /Deno\.env\.get\("SITE_URL"\) \?\? "https:\/\/maisonrolf\.com"/.test(fnTs));

// 1) random good carts
const N = 2000;
let bad = 0, firstBad = "";
for (let i = 0; i < N; i++) {
  const n = 1 + Math.floor(rnd() * 6);
  const items = [];
  for (let k = 0; k < n; k++) {
    const p = pick(ok);
    const sizes = p.type === "bagues" ? sizesOf(p) : [];
    items.push({ ref: p.ref, qty: 1 + Math.floor(rnd() * 3), size: sizes.length ? pick(sizes) : "", price: 0.01 /* what a cheater sends */ });
  }
  const zone = pick(["FR", "FR", "FR", "BE", "EU", "CH", "EUX", "DOM", "AM", "AS", "PAC"]);
  const lang = pick(["fr", "en", "de", "es", "it", "nl"]);
  const r = await call({ items, zone, lang });
  let expect = 0;
  for (const it of items) expect += Math.round(CATALOG.find((p: P) => p.ref === it.ref).price * 100) * it.qty;
  const ship = zone === "FR" && expect >= 7000 ? 0 : EXPECT[zone];
  let got = 0, gotShip = -1;
  if (r.session) {
    for (let k = 0; k < items.length; k++) got += Number(r.session.get(`line_items[${k}][price_data][unit_amount]`)) * Number(r.session.get(`line_items[${k}][quantity]`));
    gotShip = Number(r.session.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"));
  }
  const success = r.session?.get("success_url") ?? "";
  const goodUrl = success.startsWith(lang === "fr" ? "http://site.test/commande-confirmee.html" : `http://site.test/${lang}/commande-confirmee.html`);
  if (r.status !== 200 || got !== expect || gotShip !== ship || !goodUrl) {
    bad++;
    if (!firstBad) firstBad = `panier ${JSON.stringify(items)} ${zone}: statut ${r.status} ${JSON.stringify(r.data)} payé ${got} attendu ${expect}, livraison ${gotShip} attendu ${ship}`;
  }
}
check(`${N} paniers au hasard (1 à 6 articles, FR/Europe, 6 langues) : bon montant, bonne livraison`, bad === 0, bad ? `${bad} faux — ex. ${firstBad}` : "prix lus dans le catalogue, jamais ceux du navigateur");

// 2) zones (Ocarat grid)
const cheap = ok.filter((p) => p.type !== "bagues").sort((a, b) => a.price - b.price)[0];
const amount = (r: { session: URLSearchParams | null }) => r.session?.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]");
const countries = (r: { session: URLSearchParams | null }) => r.session ? [...r.session.entries()].filter(([k]) => k.startsWith("shipping_address_collection")).map(([, v]) => v) : [];
{
  const r = await call({ items: [{ ref: cheap.ref, qty: 1 }], zone: "FR" });
  check("France, petit panier : 7,90 €", amount(r) === "790", `${cheap.price} €`);
  check("France : seulement France et Monaco à la page de paiement", countries(r).join() === "FR,MC", countries(r).join());
  const at70 = ok.find((p) => p.type !== "bagues" && p.price >= 70 && p.price < 80);
  if (at70) check("France : offerte dès 70 €", amount(await call({ items: [{ ref: at70.ref, qty: 1 }], zone: "FR" })) === "0", `${at70.price} €`);
  check("Belgique : 6,90 €", amount(await call({ items: [{ ref: cheap.ref, qty: 3 }], zone: "BE" })) === "690");
  const eu = await call({ items: [{ ref: cheap.ref, qty: 10 }], zone: "EU" });
  check("Union européenne : 15,00 € même pour un gros panier, sans la France ni la Belgique", amount(eu) === "1500" && !countries(eu).some((c) => c === "FR" || c === "BE"), countries(eu).length + " pays");
  const ch = await call({ items: [{ ref: cheap.ref, qty: 1 }], zone: "CH" });
  check("Suisse : 18,00 € et mention des droits de douane", amount(ch) === "1800" && /douane/.test(ch.session?.get("shipping_options[0][shipping_rate_data][display_name]") ?? ""));
  check("Pacifique : 49,00 €", amount(await call({ items: [{ ref: cheap.ref, qty: 1 }], zone: "PAC" })) === "4900");
  check("Ancien panier « EU1 » : Union européenne", amount(await call({ items: [{ ref: cheap.ref, qty: 1 }], zone: "EU1" })) === "1500");
  check("Zone piégée « constructor » / « __proto__ » : traitée comme France, jamais un prix inventé", amount(await call({ items: [{ ref: cheap.ref, qty: 1 }], zone: "constructor" })) === "790" && amount(await call({ items: [{ ref: cheap.ref, qty: 1 }], zone: "__proto__" })) === "790");
  const w = await call({ items: [{ ref: cheap.ref, qty: 1 }], zone: "WORLD" });
  check("Autres pays (USA…) : refusé en ligne, « sur devis » (aucun paiement)", w.status === 400 && !w.session && /devis/.test(w.data.error ?? ""), w.data.error ?? "");
}

// 3) unavailable items are refused
let accepted = 0;
for (const p of ko) { const r = await call({ items: [{ ref: p.ref, qty: 1, size: sizesOf(p)[0] ?? "" }], zone: "FR" }); if (r.status === 200) accepted++; }
check(`${ko.length} articles indisponibles (rupture, retirés, sans photo) : tous refusés`, accepted === 0, accepted ? `${accepted} acceptés` : "");
{
  const r = await call({ items: [{ ref: ok[0].ref, qty: 1 }, { ref: ko[0].ref, qty: 1 }], zone: "FR" });
  check("Panier mélangé (un article en rupture) : refusé avec un message clair", r.status === 409 && /disponible/.test(r.data.error ?? ""), r.data.error ?? "");
}

// 4) ring sizes
const ring = ok.find((p) => p.type === "bagues" && sizesOf(p).length);
if (ring) {
  const s = sizesOf(ring);
  const good = await call({ items: [{ ref: ring.ref, qty: 1, size: s[0] }] });
  const none = await call({ items: [{ ref: ring.ref, qty: 1, size: "" }] });
  const fake = await call({ items: [{ ref: ring.ref, qty: 1, size: "99" }] });
  check("Bague : taille en stock acceptée, et écrite sur la commande", good.status === 200 && /Taille/.test(good.session?.get("line_items[0][price_data][product_data][name]") ?? ""));
  check("Bague sans taille : refusée", none.status === 400);
  check("Bague avec une taille inexistante : refusée", fake.status === 400);
}

// 5) limits and odd quantities
const w = ok.find((p) => p.type !== "bagues")!;
check("Quantité 0 refusée", (await call({ items: [{ ref: w.ref, qty: 0 }] })).status === 400);
check("Quantité négative refusée", (await call({ items: [{ ref: w.ref, qty: -3 }] })).status === 400);
check("Quantité 11 refusée (maximum 10)", (await call({ items: [{ ref: w.ref, qty: 11 }] })).status === 400);
check("Quantité texte refusée", (await call({ items: [{ ref: w.ref, qty: "beaucoup" }] })).status === 400);
{
  const r = await call({ items: [{ ref: w.ref, qty: 2.9 }] });
  check("Quantité 2,9 → 2 (jamais plus que demandé)", r.status === 200 && r.session?.get("line_items[0][quantity]") === "2");
}
check("Panier vide refusé", (await call({ items: [] })).status === 400);
check("51 lignes refusées (maximum 50)", (await call({ items: Array.from({ length: 51 }, () => ({ ref: w.ref, qty: 1 })) })).status === 400);
check("Référence inconnue refusée", (await call({ items: [{ ref: "N-EXISTE-PAS", qty: 1 }] })).status === 400);
{
  const r = await call({ items: [{ ref: w.ref, qty: 1 }], zone: "MARS" });
  check("Zone inconnue → France (jamais une livraison inventée)", r.status === 200 && r.session?.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]") !== null);
}

// 6) welcome code
{
  const r = await call({ items: [{ ref: w.ref, qty: 1 }], promo: "rolf10-abc123" });
  check("Code bienvenue valide (même tapé en minuscules) : appliqué", r.status === 200 && r.session?.get("discounts[0][promotion_code]") === "promo_1" && !r.session?.has("allow_promotion_codes"));
  check("Code déjà utilisé : refusé", (await call({ items: [{ ref: w.ref, qty: 1 }], promo: "ROLF10-USED00" })).status === 409);
  check("Code inconnu : refusé", (await call({ items: [{ ref: w.ref, qty: 1 }], promo: "ROLF10-ZZZZZZ" })).status === 400);
  check("Code inventé (mauvais format) : refusé", (await call({ items: [{ ref: w.ref, qty: 1 }], promo: "GRATUIT100" })).status === 400);
  const none = await call({ items: [{ ref: w.ref, qty: 1 }] });
  check("Sans code : le client peut en taper un sur la page Stripe", none.session?.get("allow_promotion_codes") === "true");
}

// 7) the checkout page mentions the terms and VAT
{
  const r = await call({ items: [{ ref: w.ref, qty: 1 }], lang: "fr" });
  const msg = r.session?.get("custom_text[submit][message]") ?? "";
  check("Page de paiement : CGV et « TVA non applicable » affichés", /cgv/.test(msg) && /293 B/.test(msg));
  check("Téléphone demandé (pour le transporteur)", r.session?.get("phone_number_collection[enabled]") === "true");
}

let failed = 0;
for (const r of results) {
  console.log(`${r.good ? "OK     " : "ÉCHEC  "} ${r.name}${r.detail ? " — " + r.detail : ""}`);
  if (!r.good) failed++;
}
console.log(`\nPANIERS : ${failed} problème(s) sur ${results.length} vérifications`);
Deno.exit(failed ? 1 : 0);
