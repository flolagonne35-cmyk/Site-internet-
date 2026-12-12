// Attacks on the server functions (supabase/functions), run LOCALLY with Deno against fake
// database / Stripe / site servers — never the real Supabase or Stripe.
//   deno run -A functions_attacks.ts            → current code: every attack must be BLOCKED
//   deno run -A functions_attacks.ts --before   → the version of the last commit (git), to show
//                                                  which attacks worked before the fix
// The password below is a TEST value that exists only here (never the real one).
const BEFORE = Deno.args.includes("--before");
const ROOT = new URL("../../", import.meta.url).pathname;
const TEST_PW = "test-only-password-123";

Deno.env.set("ROLF_TEST", "1");
Deno.env.set("SUPABASE_URL", "http://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_dummy");
Deno.env.set("STRIPE_API_BASE", "http://stripe.test");
Deno.env.set("SITE_URL", "http://site.test");

// ---- fake database: same rules as supabase/securite.sql (proved separately by db_attacks.mjs)
const fails: { ip: string; at: number }[] = [];
let alertUntil = 0;
const dbWrites: unknown[] = [];
function gate(ip: string, device: boolean) {
  if (device) return true;
  if (alertUntil > Date.now()) return false;
  return fails.filter((f) => f.ip === ip).length < 10;
}
function fail(ip: string) {
  fails.push({ ip, at: Date.now() });
  if (fails.length >= 20 && alertUntil < Date.now()) alertUntil = Date.now() + 3600_000;
}
// ---- fake accounts for loyalty & referral (tokens checked by « Supabase » /auth/v1/user)
const ALICE = "11111111-1111-4111-8111-111111111111", BOB = "22222222-2222-4222-8222-222222222222", CAROL = "33333333-3333-4333-8333-333333333333";
const TOKENS: Record<string, string> = { "tok-alice-xxxxxxxxxxxxxxxx": ALICE, "tok-bob-xxxxxxxxxxxxxxxxxx": BOB, "tok-carol-xxxxxxxxxxxxxxxx": CAROL };
const BALANCE: Record<string, number> = { [ALICE]: 250, [BOB]: 0, [CAROL]: 40 };
const PAST_ORDER = new Set([CAROL]);
const CODES: Record<string, string> = { "PARRAIN-AAAAAA": ALICE };
const stripeSessions: URLSearchParams[] = [];
let failConsent = false;
const dbHeaders: Record<string, string>[] = [];
const stripeCoupons: URLSearchParams[] = [];
const loyaltyWrites: { table: string; url: string; rows: unknown }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const body = init?.body ? String(init.body) : "";
  if (url.startsWith("http://db.test/rest/v1/rpc/registre_gate")) {
    const a = JSON.parse(body); return new Response(JSON.stringify(gate(a.p_ip, a.p_known_device)));
  }
  if (url.startsWith("http://db.test/rest/v1/rpc/registre_fail")) { fail(JSON.parse(body).p_ip); return new Response("null"); }
  if (url.startsWith("http://db.test/rest/v1/livre_police")) {
    if (init?.method === "PATCH" || init?.method === "POST") dbWrites.push(JSON.parse(body));
    return new Response(JSON.stringify([{ id: 1, ref: "JKR20.026", client_nom: "Client Réel" }]));
  }
  if (url.startsWith("http://db.test/rest/v1/")) dbHeaders.push((init?.headers ?? {}) as Record<string, string>);
  if (url.startsWith("http://db.test/auth/v1/user")) {
    const tok = String((init?.headers as Record<string, string>)?.Authorization ?? "").replace("Bearer ", "");
    return TOKENS[tok] ? new Response(JSON.stringify({ id: TOKENS[tok], email: "client@example.test" })) : new Response("{}", { status: 401 });
  }
  if (url.startsWith("http://db.test/rest/v1/loyalty_balances")) {
    const id = /user_id=eq\.([0-9a-f-]+)/.exec(url)?.[1] ?? "";
    return new Response(JSON.stringify(id in BALANCE ? [{ balance: BALANCE[id] }] : []));
  }
  if (url.startsWith("http://db.test/rest/v1/referral_codes")) {
    const code = decodeURIComponent(/code=eq\.([^&]+)/.exec(url)?.[1] ?? "");
    return new Response(JSON.stringify(CODES[code] ? [{ user_id: CODES[code] }] : []));
  }
  if (url.startsWith("http://db.test/rest/v1/loyalty_transactions") || url.startsWith("http://db.test/rest/v1/referral_uses")) {
    if (init?.method === "POST") { loyaltyWrites.push({ table: url.split("/rest/v1/")[1].split("?")[0], url, rows: JSON.parse(body) }); return new Response("", { status: 201 }); }
    const id = /(?:user_id|buyer)=eq\.([0-9a-f-]+)/.exec(url)?.[1] ?? "";
    return new Response(JSON.stringify(url.includes("loyalty_transactions") && PAST_ORDER.has(id) ? [{ id: 1 }] : []));
  }
  if (url.startsWith("http://site.test/data/products.json")) {
    return new Response(JSON.stringify([
      { ref: "ES-8006-01", name: "Earnshaw Longitude", brand: "Earnshaw", brand_slug: "earnshaw", type: "montres", price: 240, img: "x.jpg", availability: "in" },
      { ref: "SP-PETIT", name: "Petit prix", brand: "Spinnaker", brand_slug: "spinnaker", type: "montres", price: 50, img: "y.jpg", availability: "in" },
      { ref: "JK-PAUSE", name: "Collier en pause", brand: "Jackie Gold 14K", brand_slug: "jackie-gold", type: "colliers", price: 300, img: "z.jpg", availability: "in" },
    ]));
  }
  if (url.startsWith("http://site.test/data/catalog_pause.json")) {
    return new Response(JSON.stringify({ brands: ["jackie-gold"], until: "2027-01-04" }));
  }
  if (url.startsWith("http://stripe.test/v1/checkout/sessions")) {
    const prm = new URLSearchParams(body);
    if (failConsent && prm.has("consent_collection[terms_of_service]")) {
      return new Response(JSON.stringify({ error: { message: "You cannot collect consent to your terms of service unless a URL is set in the Stripe Dashboard." } }), { status: 400 });
    }
    stripeSessions.push(prm); return new Response(JSON.stringify({ url: "https://checkout.test/s" }));
  }
  if (url.startsWith("http://stripe.test/v1/coupons") && init?.method === "POST") { stripeCoupons.push(new URLSearchParams(body)); return new Response(JSON.stringify({ id: "coupon_points_1" })); }
  if (url.startsWith("http://stripe.test/")) return new Response(JSON.stringify({ url: "https://checkout.test/s" }));
  if (url.startsWith("http://db.test/")) return new Response("[]");
  return realFetch(input as Request, init);
}) as typeof fetch;

// ---- load a function (current file, or the last committed version for --before) --------
type Handler = (r: Request) => Promise<Response>;
async function load(name: string, tag: string): Promise<Handler> {
  let file = `${ROOT}supabase/functions/${name}/index.ts`;
  if (BEFORE) {
    const p = new Deno.Command("git", { args: ["-C", ROOT, "show", `HEAD:supabase/functions/${name}/index.ts`], stdout: "piped" });
    const out = await p.output();
    file = await Deno.makeTempFile({ suffix: ".ts" });
    await Deno.writeTextFile(file, new TextDecoder().decode(out.stdout));
  }
  let captured: Handler | null = null;
  const realServe = Deno.serve;
  // deno-lint-ignore no-explicit-any
  (Deno as any).serve = (h: Handler) => { captured = h; return {} as Deno.HttpServer; };
  const mod = await import(`file://${file}?${tag}`);
  (Deno as unknown as { serve: typeof realServe }).serve = realServe;
  return (mod.handler ?? captured) as Handler;
}

const results: { name: string; worked: boolean; detail: string }[] = [];
const check = (name: string, worked: boolean, detail = "") => results.push({ name, worked, detail });
const req = (method: string, headers: Record<string, string> = {}, body?: string) =>
  new Request("http://fn.test/", { method, headers: { origin: "https://maisonrolf.com", ...headers }, body });

// ======================= REGISTRE =======================
Deno.env.set("REGISTRE_PASSWORD", TEST_PW);
const registre = await load("registre", "a");

// R1 — guess the password from one address
let open = 0;
for (let i = 0; i < 14; i++) {
  const r = await registre(req("GET", { "x-registre-password": `essai-${i}`, "cf-connecting-ip": "198.51.100.9" }));
  if (r.status === 401) open++;
}
check("Deviner le mot de passe du registre (14 essais d'une adresse)", open > 10, `${open} essais vérifiés, ${14 - open} refusés d'office`);

// R2 — once blocked, even the right password is refused from that address…
let r = await registre(req("GET", { "x-registre-password": TEST_PW, "cf-connecting-ip": "198.51.100.9" }));
check("Le pirate bloqué entre quand même avec le bon mot de passe", r.status === 200, `statut ${r.status}`);

// R3 — log in normally from my own device (another address): session + device token
r = await registre(req("GET", { "x-registre-password": TEST_PW, "cf-connecting-ip": "192.0.2.10" }));
const session = r.headers.get("x-registre-session");
const device = r.headers.get("x-registre-device");
check("Connexion normale du patron (doit marcher)", r.status !== 200, `statut ${r.status}`);
if (!BEFORE) {
  check("Une session signée est donnée à la connexion", !(session && device), session ? "oui" : "non");
  r = await registre(req("GET", { "x-registre-session": session ?? "", "cf-connecting-ip": "192.0.2.10" }));
  check("La session seule suffit ensuite (sans renvoyer le mot de passe)", r.status !== 200, `statut ${r.status}`);
  // R4 — my device is never blocked because of my address (trap page tried codes from it)
  r = await registre(req("GET", { "x-registre-password": TEST_PW, "x-registre-device": device ?? "", "cf-connecting-ip": "198.51.100.9" }));
  check("Mon appareil connu entre même depuis l'adresse bloquée", r.status !== 200, `statut ${r.status}`);
  // R5 — forged / tampered tokens
  const before = fails.length;
  const forged = (session ?? "x.y").split(".")[0] + "." + "A".repeat(43);
  r = await registre(req("GET", { "x-registre-session": forged, "cf-connecting-ip": "203.0.113.77" }));
  check("Entrer avec une fausse session", r.status === 200, `statut ${r.status}`);
  check("Une fausse session compte comme un essai faux", fails.length === before, `${fails.length - before} essai compté`);
  const evil = btoa(JSON.stringify({ k: "s", exp: Date.now() + 9e9, n: "x" })).replace(/=+$/, "") + "." + (session ?? "a.b").split(".")[1];
  r = await registre(req("GET", { "x-registre-session": evil, "cf-connecting-ip": "203.0.113.78" }));
  check("Allonger soi-même la durée d'une session volée", r.status === 200, `statut ${r.status}`);
  // R6 — emergency button: change the password → every session and device is refused
  Deno.env.set("REGISTRE_PASSWORD", "nouveau-mot-de-passe-test");
  const registre2 = await load("registre", "b");
  r = await registre2(req("GET", { "x-registre-session": session ?? "", "cf-connecting-ip": "192.0.2.10" }));
  check("Après changement du mot de passe, l'ancienne session marche encore", r.status === 200, `statut ${r.status}`);
  r = await registre2(req("GET", { "x-registre-password": TEST_PW, "x-registre-device": device ?? "", "cf-connecting-ip": "192.0.2.10" }));
  check("Après changement, l'ancien appareil + ancien mot de passe entrent", r.status === 200, `statut ${r.status}`);
  Deno.env.set("REGISTRE_PASSWORD", TEST_PW);
}

// R7 — huge request
const big = JSON.stringify({ id: 1, remarques: "x".repeat(200_000) });
r = await registre(req("PATCH", { "x-registre-password": TEST_PW, "cf-connecting-ip": "192.0.2.10", "content-type": "application/json" }, big));
check("Envoyer une requête énorme (200 Ko) au registre", r.status !== 413, `statut ${r.status}`);

// R8 — hidden objects and code in a line
dbWrites.length = 0;
const sneaky = '{"id":1,"remarques":"<script>alert(1)</script>","__proto__":{"client_nom":"pirate"},"client_nom":{"$ne":null}}';
await registre(req("PATCH", { "x-registre-password": TEST_PW, "cf-connecting-ip": "192.0.2.11", "content-type": "application/json" }, sneaky));
const sent = JSON.stringify(dbWrites[0] ?? {});
check("Cacher du code ou un objet dans une ligne du registre", /[<>]|\$ne|pirate/.test(sent), sent);

// R9 — distributed guessing from 300 addresses
open = 0;
for (let i = 0; i < 40; i++) {
  const x = await registre(req("GET", { "x-registre-password": `essai-${i}`, "cf-connecting-ip": `10.9.0.${i}` }));
  if (x.status === 401) open++;
}
check("Deviner depuis 40 adresses différentes", open > 20, `${open} essais vérifiés`);

// ======================= PAIEMENT =======================
const checkout = await load("create-checkout", "c");
r = await checkout(req("POST", { "content-type": "application/json" }, JSON.stringify({ items: [{ ref: "ES-8006-01", qty: 1 }], pad: "x".repeat(300_000) })));
check("Envoyer un panier énorme (300 Ko) au paiement", r.status !== 413, `statut ${r.status}`);
for (const ref of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
  r = await checkout(req("POST", { "content-type": "application/json" }, JSON.stringify({ items: [{ ref, qty: 1 }] })));
  check(`Payer un article inventé « ${ref} »`, r.status === 200, `statut ${r.status}`);
}
r = await checkout(req("POST", { "content-type": "application/json" }, "[1,2,3]"));
check("Envoyer un panier qui n'en est pas un", r.status === 200 || r.status >= 500, `statut ${r.status}`);
r = await checkout(req("POST", { "content-type": "application/json" }, JSON.stringify({ items: [{ ref: "ES-8006-01", qty: 1 }] })));
check("Un vrai panier part bien au paiement (doit marcher)", r.status !== 200, `statut ${r.status}`);

// ======================= FIDÉLITÉ & PARRAINAGE =======================
if (!BEFORE) {
  const pay = (body: unknown, tok?: string) => checkout(req("POST", { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, JSON.stringify(body)));
  const watch = [{ ref: "ES-8006-01", qty: 1 }];
  const lastSession = () => stripeSessions[stripeSessions.length - 1];
  r = await pay({ items: watch, usePoints: true }, "tok-faux-jeton-invente-xxxxxxxx");
  check("Utiliser des points avec un faux jeton de connexion", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: watch, usePoints: true });
  check("Utiliser des points sans être connecté", r.status === 200, `statut ${r.status}`);
  let nCoupons = stripeCoupons.length;
  r = await pay({ items: watch, usePoints: true }, "tok-alice-xxxxxxxxxxxxxxxx");
  const off = Number(stripeCoupons[nCoupons]?.get("amount_off") ?? 0);
  check("Points : 250 pts donnent 10 € (2 × 100 pts), jamais plus que le solde", !(r.status === 200 && off === 1000), `statut ${r.status}, remise ${off / 100} €`);
  check("La commande est rattachée au bon compte (points crédités au paiement)", lastSession()?.get("client_reference_id") !== ALICE, String(lastSession()?.get("client_reference_id")));
  nCoupons = stripeCoupons.length;
  r = await pay({ items: watch, usePoints: true }, "tok-carol-xxxxxxxxxxxxxxxx");
  check("Points : 40 pts (moins de 100) ne donnent aucune remise", stripeCoupons.length > nCoupons, `${stripeCoupons.length - nCoupons} remise créée`);
  r = await pay({ items: watch, usePoints: true, promo: "ROLF10-ABCDEF" }, "tok-alice-xxxxxxxxxxxxxxxx");
  check("Cumuler points et code de bienvenue", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: watch, promo: "PARRAIN-AAAAAA" });
  check("Code parrain sans compte client", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: watch, promo: "PARRAIN-AAAAAA" }, "tok-alice-xxxxxxxxxxxxxxxx");
  check("Utiliser son propre code parrain", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: watch, promo: "PARRAIN-AAAAAA" }, "tok-carol-xxxxxxxxxxxxxxxx");
  check("Code parrain alors qu'on a déjà commandé", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: [{ ref: "SP-PETIT", qty: 1 }], promo: "PARRAIN-AAAAAA" }, "tok-bob-xxxxxxxxxxxxxxxxxx");
  check("Code parrain sous 80 € d'achat", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: [{ ref: "JK-PAUSE", qty: 1 }] });
  check("Acheter un bijou d'une marque en pause (data/catalog_pause.json)", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: watch, promo: "PARRAIN-ZZZZZZ" }, "tok-bob-xxxxxxxxxxxxxxxxxx");
  check("Code parrain inventé", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: watch, promo: "PARRAIN-AAAAAA" }, "tok-bob-xxxxxxxxxxxxxxxxxx");
  const ss = lastSession();
  check("Vrai filleul, 1re commande de 240 € : -10 € et parrain noté (doit marcher)",
    !(r.status === 200 && ss?.get("discounts[0][coupon]") === "ROLF-PARRAINAGE-10" && ss?.get("metadata[referrer]") === ALICE), `statut ${r.status}`);

  // Commande : CGV à accepter, numéro de commande, contrôle du code sans créer de paiement
  let nS = stripeSessions.length;
  r = await pay({ items: watch });
  let ss2 = stripeSessions[stripeSessions.length - 1];
  const orderNo = ss2?.get("metadata[order]") ?? "";
  check("Paiement : case « J'accepte les CGV » obligatoire", ss2?.get("consent_collection[terms_of_service]") !== "required", String(ss2?.get("consent_collection[terms_of_service]")));
  check("Paiement : numéro de commande ROLF-AAMMJJ-XXXXXX (page de confirmation)", !(/^ROLF-\d{6}-[A-Z0-9]{6}$/.test(orderNo) && (ss2?.get("success_url") ?? "").includes(`order=${orderNo}`)), orderNo);
  failConsent = true; nS = stripeSessions.length;
  r = await pay({ items: watch });
  failConsent = false;
  check("Adresse des CGV pas encore réglée chez Stripe : la vente n'est pas bloquée", !(r.status === 200 && stripeSessions.length === nS + 1), `statut ${r.status}`);
  nS = stripeSessions.length;
  r = await pay({ items: watch, promo: "ROLF10-ZZZZZZ", validateOnly: true });
  check("Panier : code inventé refusé dès la saisie", r.status === 200, `statut ${r.status}`);
  r = await pay({ items: watch, promo: "PARRAIN-AAAAAA", validateOnly: true }, "tok-bob-xxxxxxxxxxxxxxxxxx");
  check("Panier : vrai code parrain accepté dès la saisie (doit marcher)", r.status !== 200, `statut ${r.status}`);
  check("Panier : la vérification du code ne crée aucun paiement", stripeSessions.length !== nS, `${stripeSessions.length - nS} paiement créé`);

  // Webhook : crédit des points (fonction appelée après vérification de la signature Stripe)
  const wh = await import(`file://${ROOT}supabase/functions/stripe-webhook/index.ts?l`);
  loyaltyWrites.length = 0;
  await wh.applyLoyalty({ id: "cs_1", client_reference_id: ALICE, amount_subtotal: 24000, total_details: { amount_discount: 1000 }, metadata: { points_used: "200" } });
  const rows = loyaltyWrites.flatMap((w) => w.rows as { points: number; reason: string }[]);
  const achat = rows.find((x) => x.reason === "achat")?.points, util = rows.find((x) => x.reason === "utilisation")?.points;
  check("Webhook : 230 € payés = 230 pts, 200 pts utilisés débités", !(achat === 230 && util === -200), `achat ${achat}, utilisation ${util}`);
  check("Webhook : écritures sans doublon (Stripe renvoie l'événement)", !loyaltyWrites.every((w) => w.url.includes("on_conflict=")), "on_conflict");
  loyaltyWrites.length = 0;
  await wh.applyLoyalty({ id: "cs_2", client_reference_id: ALICE, amount_subtotal: 24000, metadata: { referral: "PARRAIN-AAAAAA", referrer: ALICE } });
  check("Webhook : se parrainer soi-même rapporte des points", loyaltyWrites.some((w) => (w.rows as { reason: string }[]).some((x) => x.reason === "parrainage")), "");
  loyaltyWrites.length = 0;
  await wh.applyLoyalty({ id: "cs_3", client_reference_id: "pas-un-uuid", amount_subtotal: 999900 });
  check("Webhook : commande sans compte valide crédite des points", loyaltyWrites.length > 0, `${loyaltyWrites.length} écriture`);
  loyaltyWrites.length = 0;
  await wh.applyLoyalty({ id: "cs_4", client_reference_id: BOB, amount_subtotal: 24000, total_details: { amount_discount: 1000 }, metadata: { referral: "PARRAIN-AAAAAA", referrer: ALICE } });
  const par = loyaltyWrites.flatMap((w) => w.rows as { user_id: string; points: number; reason: string }[]).find((x) => x.reason === "parrainage");
  loyaltyWrites.length = 0;
  await wh.reverseLoyalty({ id: "cs_4", client_reference_id: BOB, amount_subtotal: 24000, total_details: { amount_discount: 1000 }, metadata: { points_used: "200", referral: "PARRAIN-AAAAAA", referrer: ALICE } });
  const rev = loyaltyWrites.flatMap((w) => w.rows as { user_id: string; points: number; reason: string }[]);
  check("Remboursement : -230 pts gagnés, +200 pts utilisés rendus, -200 pts au parrain",
    !(rev.find((x) => x.reason === "remboursement achat")?.points === -230 && rev.find((x) => x.reason === "remboursement utilisation")?.points === 200
      && rev.find((x) => x.reason === "remboursement parrainage")?.points === -200 && loyaltyWrites.every((w) => w.url.includes("on_conflict="))), JSON.stringify(rev.map((x) => [x.reason, x.points])));
  loyaltyWrites.length = 0;
  await wh.applyLoyalty({ id: "cs_5", client_reference_id: ALICE, amount_subtotal: 31900, metadata: { order: "ROLF-261211-50B7E3" } });
  const o5 = loyaltyWrites.flatMap((w) => w.rows as { order_id: string }[]).map((x) => x.order_id);
  check("Mon compte : la commande est rangée sous son numéro ROLF-… (doit marcher)", !(o5.length && o5.every((x) => x === "ROLF-261211-50B7E3")), JSON.stringify(o5));
  loyaltyWrites.length = 0;
  await wh.applyLoyalty({ id: "cs_6", client_reference_id: ALICE, amount_subtotal: 31900, metadata: { order: "<img src=x onerror=alert(1)>" } });
  const o6 = loyaltyWrites.flatMap((w) => w.rows as { order_id: string }[]).map((x) => x.order_id);
  check("Webhook : un faux numéro de commande est enregistré tel quel", !(o6.length && o6.every((x) => x === "cs_6")), JSON.stringify(o6));
  check("Webhook : le parrain reçoit 200 pts (= 10 €) (doit marcher)", !(par && par.user_id === ALICE && par.points === 200), JSON.stringify(par ?? null));
}

// ======================= FORMULAIRE DE CONTACT → MAIL =======================
// contact-notify est publique (appelée par la base). Elle ne doit envoyer que de vrais messages,
// une seule fois, toujours vers contact@maisonrolf.com, jamais plus de 20 par heure.
{
  Deno.env.set("BREVO_API_KEY", "xkeysib-test-only");
  Deno.env.set("BREVO_API_BASE", "http://brevo.test");
  type Msg = { id: number; first_name: string; last_name: string; email: string; subject: string | null; message: string; lang: string; page: string; created_at: string; notified_at: string | null };
  const now = () => new Date().toISOString();
  const MSGS: Record<number, Msg> = {};
  const add = (id: number, o: Partial<Msg> = {}) => (MSGS[id] = { id, first_name: "Jean", last_name: "Client", email: "jean@example.test", subject: "Question montre", message: "Bonjour, est-elle étanche ?", lang: "fr", page: "/contact.html", created_at: now(), notified_at: null, ...o });
  const mails: Record<string, unknown>[] = [];
  let brevoFail = false;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://brevo.test/v3/smtp/email")) {
      if (brevoFail) return new Response("{}", { status: 500 });
      mails.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ messageId: "m" }), { status: 201 });
    }
    if (url.startsWith("http://db.test/rest/v1/contact_messages")) {
      const q = new URL(url).searchParams;
      const id = Number((q.get("id") ?? "").replace(/^eq\./, ""));
      if (init?.method === "PATCH") {
        const patch = JSON.parse(String(init.body));
        const m = MSGS[id];
        const ok = m && (q.get("notified_at") !== "is.null" || m.notified_at === null) &&
          (!q.get("created_at") || m.created_at >= q.get("created_at")!.replace(/^gte\./, ""));
        if (!ok) return new Response("[]");
        Object.assign(m, patch); return new Response(JSON.stringify([m]));
      }
      const since = (q.get("notified_at") ?? "").replace(/^gte\./, "");
      const excl = Number((q.get("id") ?? "").replace(/^neq\./, ""));
      const n = Object.values(MSGS).filter((m) => m.notified_at && m.notified_at >= since && m.id !== excl).length;
      return new Response("[]", { headers: { "content-range": `0-0/${n}` } });
    }
    return prevFetch(input as Request, init);
  }) as typeof fetch;

  let notify: Handler | null = null;
  try { notify = await load("contact-notify", "c"); } catch { notify = null; }
  const call = async (body: unknown, method = "POST") => notify ? await notify(new Request("http://fn.test/", { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body) })) : new Response("", { status: 404 });

  add(1);
  let rr = await call({ id: 1 });
  const m1 = mails[0] as Record<string, any> | undefined;
  check("Contact : un vrai message envoie un mail à contact@maisonrolf.com (doit marcher)", !(rr.status === 200 && mails.length === 1 && m1?.to?.[0]?.email === "contact@maisonrolf.com"), notify ? `${mails.length} mail(s)` : "aucun mail : la fonction n'existe pas");
  check("Contact : « Répondre » écrit au visiteur (doit marcher)", !(m1?.replyTo?.email === "jean@example.test"), JSON.stringify(m1?.replyTo ?? null));
  rr = await call({ id: 1 }); await call({ id: 1 });
  check("Contact : rappeler la fonction renvoie le même mail en boucle", mails.length > 1, `${mails.length} mail(s)`);
  mails.length = 0;
  rr = await call({ id: 999 });
  check("Contact : un numéro inventé déclenche un mail", mails.length > 0, `${mails.length} mail(s)`);
  rr = await call({ id: 2, to: "victime@example.test", message: "spam", email: "x@y.z" });
  check("Contact : un appel direct avec un faux contenu / une autre adresse envoie un mail", mails.length > 0, `${mails.length} mail(s)`);
  add(3, { email: "pirate@example.test\nBcc: victime@example.test", subject: "Promo\r\nBcc: victime@example.test", message: "<script>alert(1)</script><img src=x onerror=alert(2)>" });
  await call({ id: 3 });
  const m3 = mails[0] as Record<string, any> | undefined;
  check("Contact : un retour à la ligne dans le sujet ou l'email ajoute des destinataires", !m3 || /[\r\n]/.test(String(m3.subject)) || JSON.stringify(m3.to) !== JSON.stringify([{ email: "contact@maisonrolf.com" }]) || "bcc" in m3 || (m3.replyTo && /[\r\n]/.test(m3.replyTo.email)), m3 ? `sujet « ${m3.subject} », replyTo ${JSON.stringify(m3.replyTo ?? null)}` : "pas de mail");
  check("Contact : du code caché dans le message s'exécute dans le mail", !m3 || /<script|<img/i.test(String(m3.htmlContent)), m3 ? "code affiché comme texte" : "pas de mail");
  add(4, { created_at: new Date(Date.now() - 3 * 86400_000).toISOString() });
  mails.length = 0; await call({ id: 4 });
  check("Contact : un vieux message (3 jours) est renvoyé par un appel tardif", mails.length > 0, `${mails.length} mail(s)`);
  mails.length = 0;
  for (let i = 100; i < 140; i++) { add(i); await call({ id: i }); }
  check("Contact : un robot qui remplit le formulaire 40 fois noie la boîte (> 20 mails / heure)", mails.length > 20, `${mails.length} mail(s) envoyés, les autres restent dans Supabase`);
  // an hour later: the flood is over
  for (const m of Object.values(MSGS)) if (m.notified_at) m.notified_at = new Date(Date.now() - 2 * 3600_000).toISOString();
  brevoFail = true; add(200); await call({ id: 200 }); brevoFail = false;
  mails.length = 0; await call({ id: 200 });
  check("Contact : si Brevo est en panne, le message est perdu pour de bon (doit être renvoyable)", mails.length !== 1, `${mails.length} mail(s) au 2e essai`);
  rr = await call({}, "GET");
  check("Contact : la fonction répond à autre chose qu'un POST", rr.status !== 405 && !!notify, `statut ${rr.status}`);
  globalThis.fetch = prevFetch;
}

// ======================= E-MAILS DE COMMANDE (webhook Stripe) =======================
// Un paiement = un bon de commande vers contact@maisonrolf.com et une confirmation vers le client,
// chacun une seule fois, jamais vers une adresse inventée, avec le contenu client affiché comme du texte.
{
  Deno.env.set("BREVO_API_KEY", "xkeysib-test-only");
  Deno.env.set("BREVO_API_BASE", "http://brevo.test");
  const sent: Record<string, any>[] = [];
  const marks: Record<string, Record<string, string>> = {};
  const invoices: Record<string, { numero: string; jeton: string }> = {};
  const invCalls: Record<string, any>[] = [];
  let brevoDown = false;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://brevo.test/v3/smtp/email")) {
      if (brevoDown) return new Response("{}", { status: 500 });
      sent.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ messageId: "m" }), { status: 201 });
    }
    if (url === "http://db.test/rest/v1/rpc/attribuer_facture") {
      const a = JSON.parse(String(init?.body));
      invCalls.push(a);
      if (!invoices[a.p_session]) invoices[a.p_session] = { numero: `F-2026-${String(Object.keys(invoices).length + 1).padStart(4, "0")}`, jeton: crypto.randomUUID() };
      return new Response(JSON.stringify([invoices[a.p_session]]));
    }
    if (/^http:\/\/stripe\.test\/v1\/shipping_rates\/shr_T1$/.test(url)) {
      return new Response(JSON.stringify({ id: "shr_T1", display_name: "Livraison France", delivery_estimate: { minimum: { unit: "business_day", value: 2 }, maximum: { unit: "business_day", value: 4 } } }));
    }
    const pm = /^http:\/\/stripe\.test\/v1\/payment_intents\/(pi_[A-Za-z0-9]+)(\?.*)?$/.exec(url);
    if (pm) {
      if (init?.method === "POST") {
        const k = /^metadata\[(\w+)\]=/.exec(String(init.body))?.[1] ?? "?";
        (marks[pm[1]] ??= {})[k] = "x"; return new Response("{}");
      }
      return new Response(JSON.stringify({ id: pm[1], metadata: marks[pm[1]] ?? {}, latest_charge: { payment_method_details: { type: "klarna" } } }));
    }
    return prevFetch(input as Request, init);
  }) as typeof fetch;
  const wh2 = await import(`file://${ROOT}supabase/functions/stripe-webhook/index.ts?mail`);
  const sess = (pi: string, name = "Marie Dupont", email = "marie@example.test", locale = "fr") => ({
    id: "cs_mail_" + pi, payment_intent: pi, livemode: true, created: 1797066000, amount_total: 5590, locale,
    shipping_cost: { shipping_rate: "shr_T1", amount_total: 690 },
    total_details: { amount_shipping: 690, amount_discount: 0 }, metadata: { order: "ROLF-261212-ABC123", zone: "FR" },
    customer_details: { email, phone: "+33 6 12 34 56 78", name },
    shipping_details: { name, address: { line1: "3 rue des Lilas", postal_code: "35000", city: "Rennes", country: "FR" } },
  });
  const items = [{ description: "Lee Cooper Jake", quantity: 1, amount_total: 4900, price: { product: { metadata: { ref: "LC08088.351", size: "" } } } }];
  const catalog = new Map([["LC08088.351", { ref: "LC08088.351", name: "Lee Cooper Jake", name_en: "Lee Cooper Jake", brand: "Lee Cooper", brand_slug: "lee-cooper", type: "montres", img: "LC08088.351.jpg", slug: "montre-lee-cooper-jake", slug_en: "watch-lee-cooper-jake" }]]);
  const has = typeof wh2.sendOrderMail === "function";
  const SHOP = JSON.stringify([{ email: "contact@maisonrolf.com" }]);
  let res = has ? await wh2.sendOrderMail(sess("pi_A1"), items, catalog) : "absent";
  const m = sent.find((x) => JSON.stringify(x.to) === SHOP);
  const c = sent.find((x) => x.to?.[0]?.email === "marie@example.test");
  check("Commande : un paiement envoie le bon de commande à contact@maisonrolf.com (doit marcher)",
    !(/^shop:sent client:sent/.test(res) && sent.length === 2 && m
      && /LC08088\.351/.test(m?.textContent) && /3 rue des Lilas/.test(m?.textContent) && /\+33 6 12 34 56 78/.test(m?.textContent)
      && /55,90 €/.test(m?.textContent) && /ROLF-261212-ABC123/.test(m?.subject)), `${res}, ${sent.length} mail(s)`);
  check("Commande : bon de commande lisible pour l'expéditeur (À expédier, prix unitaire, paiement, 2 adresses, photo) (doit marcher)",
    !(/À EXPÉDIER/.test(m?.htmlContent) && /Prix unitaire/.test(m?.textContent) && /Paiement : Klarna/.test(m?.textContent)
      && /Adresse de livraison/.test(m?.htmlContent) && /Adresse de facturation/.test(m?.htmlContent) && /RENNES/.test(m?.textContent)
      && /maisonrolf\.com\/images\/products\/LC08088\.351\.jpg/.test(m?.htmlContent)), "contenu du bon");
  check("Commande : « Répondre » au bon de commande écrit au client (doit marcher)", m?.replyTo?.email !== "marie@example.test", JSON.stringify(m?.replyTo ?? null));
  check("Commande : le client reçoit sa confirmation (merci, article, livraison estimée, garantie) (doit marcher)",
    !(c && /est confirmée/.test(c.subject) && /Merci pour votre commande, Marie/.test(c.htmlContent) && /Lee Cooper Jake/.test(c.htmlContent)
      && /Livraison estimée/.test(c.htmlContent) && /Garantie 2 ans/.test(c.htmlContent) && !/dashboard\.stripe/.test(c.htmlContent)
      && c.replyTo?.email === "contact@maisonrolf.com"), c ? c.subject : "pas de mail client");
  const inv1 = invoices["cs_mail_pi_A1"];
  check("Commande : une facture numérotée est créée et son lien est dans l'e-mail du client (doit marcher)",
    !(inv1 && /F-2026-0001/.test(res) && c?.htmlContent.includes(`/functions/v1/facture?n=F-2026-0001&amp;t=${inv1.jeton}`) && /Télécharger ma facture/.test(c?.htmlContent)
      && /Facture F-2026-0001|Facture <strong[^>]*>F-2026-0001/.test(m?.htmlContent) && !/dashboard\.stripe/.test(JSON.stringify(invCalls[0]?.p_donnees))
      && invCalls[0]?.p_user === null),
    inv1 ? `${inv1.numero}, ${res}` : "pas de facture");
  sent.length = 0;
  res = has ? await wh2.sendOrderMail(sess("pi_A1"), items, catalog) : "absent";
  check("Commande : Stripe renvoie l'événement → les mails partent deux fois", sent.length > 0, `${sent.length} mail(s), « ${res} »`);
  check("Commande : Stripe renvoie l'événement → un 2e numéro de facture", Object.keys(invoices).length !== 1 || !/F-2026-0001/.test(res), `${Object.keys(invoices).length} facture(s), « ${res} »`);
  sent.length = 0;
  if (has) await wh2.sendOrderMail(sess("pi_E5", "John Smith", "john@example.test", "en"), items, catalog);
  const en = sent.find((x) => x.to?.[0]?.email === "john@example.test");
  const enShop = sent.find((x) => JSON.stringify(x.to) === SHOP);
  check("Commande : un client anglophone reçoit sa confirmation en anglais, la boutique en français (doit marcher)",
    !(en && /is confirmed/.test(en.subject) && /Thank you/i.test(en.htmlContent) && enShop && /Bon de commande/.test(enShop.htmlContent)), en?.subject ?? "pas de mail");
  sent.length = 0;
  if (has) await wh2.sendOrderMail(sess("pi_B2", "Pirate <script>alert(1)</script>\r\nBcc: victime@example.test", "pirate@example.test\r\nBcc: x@y.z"), items, catalog);
  const x = sent[0];
  check("Commande : un nom ou e-mail client piégé ajoute un destinataire ou du code dans un mail",
    sent.length !== 1 || /[\r\n]/.test(String(x.subject)) || JSON.stringify(x.to) !== SHOP || "bcc" in x || "replyTo" in x || sent.some((y) => /<script/i.test(String(y.htmlContent))),
    `${sent.length} mail(s), nom affiché comme texte`);
  sent.length = 0; brevoDown = true;
  let thrown = false;
  try { res = has ? await wh2.sendOrderMail(sess("pi_C3"), items, catalog) : "absent"; } catch { thrown = true; }
  brevoDown = false;
  check("Commande : Brevo en panne fait planter le traitement de la commande", thrown, res);
  if (has) await wh2.sendOrderMail(sess("pi_C3"), items, catalog);
  check("Commande : après une panne Brevo, les mails sont perdus pour de bon (doivent repartir)", sent.length !== 2, `${sent.length} mail(s) au 2e essai`);
  Deno.env.set("ORDER_MAIL_TO", "collegue@example.test, pas-un-mail, x@y.z\nBcc: a@b.c");
  const to = has ? wh2.orderRecipients() : [];
  check("Commande : une adresse mal formée dans ORDER_MAIL_TO devient un destinataire",
    JSON.stringify(to) !== JSON.stringify(["contact@maisonrolf.com", "collegue@example.test"]), JSON.stringify(to));
  Deno.env.delete("ORDER_MAIL_TO");
  globalThis.fetch = prevFetch;
}

// ======================= FACTURE PDF (fonction « facture ») =======================
// Le client télécharge sa facture par un lien secret ; sans le bon jeton, rien (même réponse
// qu'une facture inexistante) ; un contenu piégé ne casse pas le PDF.
{
  const GOOD = { numero: "F-2026-0007", jeton: "8b7c1f0e-2d4a-4c55-9a77-3e1f2a3b4c5d" };
  const rows: Record<string, { numero: string; jeton: string; donnees: unknown; created_at: string }> = {
    [GOOD.numero]: { ...GOOD, created_at: "2026-12-12T10:30:00Z", donnees: {
      number: "ROLF-261212-ABC123", date: "12 décembre 2026 à 11:30", payment: "Klarna",
      lines: [{ name: "Lee Cooper Jake 🕐 Часы <script>", ref: "LC08088.351", qty: 2, unit: 4900, total: 9800, warranty: "2 ans" }],
      products: 9800, discount: 0, shipping: 0, shippingLabel: "Livraison France", total: 9800,
      ship: { name: "Zoë Ł'Été", lines: ["3 rue des Lilas", "35000 RENNES", "France"] }, email: "zoe@example.test" } },
  };
  const queried: string[] = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://db.test/rest/v1/factures?")) {
      queried.push(url);
      const q = new URL(url).searchParams;
      const n = (q.get("numero") ?? "").replace(/^eq\./, ""), t = (q.get("jeton") ?? "").replace(/^eq\./, "");
      const row = rows[n];
      return new Response(JSON.stringify(row && row.jeton === t ? [row] : []));
    }
    if (url === "http://site.test/rolf-logo-192.png") return new Response("not here", { status: 404 });
    return prevFetch(input as Request, init);
  }) as typeof fetch;
  const fac = BEFORE ? null : await load("facture", "f");
  const get = (qs: string, method = "GET") => fac ? fac(new Request(`http://fn.test/facture?${qs}`, { method })) : Promise.resolve(new Response("absent", { status: 404 }));
  let fr = await get(`n=${GOOD.numero}&t=${GOOD.jeton}`);
  const bytes = new Uint8Array(await fr.arrayBuffer());
  const head = new TextDecoder().decode(bytes.slice(0, 5));
  const hex = (x: string) => [...new TextEncoder().encode(x)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  // Le texte du PDF est compressé : on décompresse chaque « stream » pour le relire
  let raw = new TextDecoder("latin1").decode(bytes);
  for (const mm of raw.matchAll(/stream\r?\n/g)) {
    const start = mm.index! + mm[0].length;
    let end = raw.indexOf("endstream", start);
    if (end < 0) continue;
    while (end > start && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d)) end--;   // fin de ligne avant « endstream »
    try {
      const inflated = await new Response(new Blob([bytes.slice(start, end)]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer().catch(() => null);
      if (inflated) raw += new TextDecoder("latin1").decode(inflated).toUpperCase();
    } catch { /* stream non compressé */ }
  }
  check("Facture : le bon lien donne le PDF (doit marcher)",
    !(fr.status === 200 && fr.headers.get("content-type") === "application/pdf" && head === "%PDF-" && /attachment; filename="Facture-ROLF-F-2026-0007\.pdf"/.test(fr.headers.get("content-disposition") ?? "")
      && raw.includes(hex("FACTURE")) && raw.includes(hex("TVA non applicable, art. 293 B du CGI")) && raw.includes(hex("SIRET 984 960 229 00016"))),
    `statut ${fr.status}, ${head}, ${bytes.length} octets`);
  check("Facture : le PDF peut être mis en cache ou indexé par Google",
    !/no-store/.test(fr.headers.get("cache-control") ?? "") || !/noindex/.test(fr.headers.get("x-robots-tag") ?? ""), `${fr.headers.get("cache-control")} / ${fr.headers.get("x-robots-tag")}`);
  const r404 = await get(`n=F-2026-0099&t=${GOOD.jeton}`);
  const t404 = await r404.text();
  fr = await get(`n=${GOOD.numero}&t=00000000-0000-4000-8000-000000000000`);
  const tBad = await fr.text();
  check("Facture : lire la facture de quelqu'un d'autre sans son jeton (ou deviner qu'elle existe)",
    fr.status !== 404 || r404.status !== 404 || tBad !== t404, `${fr.status} / ${r404.status}`);
  queried.length = 0;
  fr = await get(`n=${encodeURIComponent("F-2026-0007&jeton=neq.x")}&t=${GOOD.jeton}`);
  const fr2 = await get(`n=${GOOD.numero}&t=${encodeURIComponent("x,jeton.neq.y")}`);
  const fr3 = await get(`n=${GOOD.numero}`);
  check("Facture : un lien trafiqué (filtre ajouté, jeton absent) interroge la base ou ouvre une facture",
    queried.length > 0 || fr.status === 200 || fr2.status === 200 || fr3.status === 200, `${queried.length} requête(s) à la base`);
  fr = await get(`n=${GOOD.numero}&t=${GOOD.jeton}`, "POST");
  check("Facture : autre chose que lire (POST)", fr.status !== 405, `statut ${fr.status}`);
  globalThis.fetch = prevFetch;
}

// ======================= RÉCAP DU MOIS (fonction « recap », la secrétaire) =======================
// Un seul e-mail, toujours à la boutique ; la réponse ne contient aucune donnée ; sans le mot de passe, rien.
{
  Deno.env.set("BREVO_API_KEY", "xkeysib-test-only");
  Deno.env.set("BREVO_API_BASE", "http://brevo.test");
  const inv = (rang: number, iso: string, total: number, pay: string, name: string, lines: unknown[]) =>
    ({ numero: `F-2026-${String(rang).padStart(4, "0")}`, annee: 2026, rang, created_at: iso,
       donnees: { number: `ROLF-${rang}`, payment: pay, total, shipping: 0, lines, bill: { name, lines: [] } } });
  const rows = [
    inv(1, "2026-11-30T22:30:00Z", 9800, "Carte bancaire", "Avant Mois", [{ ref: "LC08088.351", total: 9800 }]),     // 30/11 23h30 Paris
    inv(2, "2026-11-30T23:30:00Z", 29500, "Klarna", "=HYPERLINK(\"http://x\")", [{ ref: "AV-4158-01", total: 29500 }]), // 1er/12 00h30 Paris
    inv(4, "2026-12-15T10:00:00Z", 12000, "Carte bancaire", "Zoë; \"L'Été\"", [{ ref: "LC08088.351", name: "Jake <script>alert(1)</script><img src=x>", qty: 1, total: 12000 }]),
  ];
  const mails: { to: unknown; subject: string; html: string; csv: string }[] = [];
  let stripeAsked = 0;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://db.test/rest/v1/factures?")) {
      const q = new URL(url).searchParams;
      const gte = q.getAll("created_at").find((x) => x.startsWith("gte."))?.slice(4);
      const lt = q.getAll("created_at").find((x) => x.startsWith("lt."))!.slice(3);
      const list = rows.filter((r) => (!gte || r.created_at >= gte) && r.created_at < lt);
      return new Response(JSON.stringify(list));
    }
    if (url.startsWith("http://stripe.test/v1/disputes")) return new Response(JSON.stringify({ data: [{ id: "dp_1", status: "needs_response" }, { id: "dp_2", status: "won" }] }));
    if (url.startsWith("http://stripe.test/v1/refunds")) { stripeAsked++; return new Response(JSON.stringify({ data: [{ id: "re_1", amount: 2000, status: "succeeded" }], has_more: false })); }
    if (url === "http://site.test/data/products.json") return new Response(JSON.stringify([{ ref: "LC08088.351", brand: "Lee Cooper" }, { ref: "AV-4158-01", brand: "AVI-8" }]));
    if (url === "http://brevo.test/v3/smtp/email") {
      const b = JSON.parse(String(init?.body));
      const csv = new TextDecoder().decode(Uint8Array.from(atob(b.attachment?.[0]?.content ?? ""), (c) => c.charCodeAt(0)));
      mails.push({ to: b.to, subject: b.subject, html: b.htmlContent, csv });
      return new Response("{}", { status: 201 });
    }
    return prevFetch(input as Request, init);
  }) as typeof fetch;
  const rec = BEFORE ? null : await load("recap", "r");
  const call = (headers: Record<string, string>, body = "", method = "POST") =>
    rec ? rec(new Request("http://fn.test/recap", { method, headers, body: method === "GET" ? undefined : body })) : Promise.resolve(new Response('{"ok":true,"envoye":true}'));
  let rr = await call({}, '{"mois":"2026-12"}');
  const r2 = await call({ "x-recap-key": "mauvais" }, '{"mois":"2026-12"}');
  check("Récap : déclencher l'envoi sans le mot de passe (ou avec un faux)", BEFORE || rr.status !== 401 || r2.status !== 401 || mails.length > 0, `statuts ${rr.status} / ${r2.status}, ${mails.length} e-mail(s)`);
  rr = await call({ "x-recap-key": TEST_PW }, '{"mois":"2026-12"}');
  const txt = await rr.text();
  const m = mails[0];
  check("Récap : le bon mot de passe envoie le récap de décembre à la boutique (doit marcher)",
    !(rr.status === 200 && mails.length === 1 && JSON.stringify(m.to) === JSON.stringify([{ email: "contact@maisonrolf.com" }])
      && m.html.includes("415,00 €") && m.html.includes("− 20,00 €") && m.html.includes("395,00 €") && m.html.includes("AVI-8") && /décembre 2026/.test(m.subject)),
    `statut ${rr.status}, ${mails.length} e-mail(s), sujet « ${m?.subject} »`);
  check("Récap : une facture du 30/11 à 23h30 (heure de Paris) comptée en décembre", !!m && m.csv.includes("F-2026-0001"), m ? "présente" : "");
  check("Récap : le numéro de facture manquant (F-2026-0003) n'est pas signalé", !!m && !(m.html.includes("F-2026-0003") && /ATTENTION/.test(m.subject)), m?.subject ?? "");
  check("Récap : la réponse contient des données (chiffres, clients)", /\d{2,}|Zo|client|F-2026/i.test(txt), txt);
  check("Récap : un nom de client piégé devient une formule dans le tableur", !!m && /;=HYPERLINK/.test(m.csv), m?.csv.split("\r\n")[1] ?? "");
  mails.length = 0;
  rr = await call({ "x-recap-key": TEST_PW, "content-type": "application/json" }, '{"mois":"2026-12","to":"pirate@example.test"}');
  check("Récap : faire envoyer le récap à une autre adresse", mails.some((x) => JSON.stringify(x.to).includes("pirate")), `${mails.length} e-mail(s)`);
  mails.length = 0;
  rr = await call({ "x-recap-key": TEST_PW }, '{"mois":"2026-12\' OR 1=1"}');
  const rg = await call({ "x-recap-key": TEST_PW }, "", "GET");
  check("Récap : mois trafiqué ou lecture (GET) acceptés", rr.status === 200 || rg.status === 200 || mails.length > 0, `statuts ${rr.status} / ${rg.status}`);
  // ---- bilan du matin (même fonction, {"jour": …})
  mails.length = 0;
  rr = await call({ "x-recap-key": "mauvais" }, '{"jour":"hier"}');
  check("Bilan du matin : déclenché sans le bon mot de passe", BEFORE || rr.status !== 401 || mails.length > 0, `statut ${rr.status}`);
  rr = await call({ "x-recap-key": TEST_PW }, '{"jour":"2026-12-15"}');
  const bt = await rr.text();
  const b = mails[0];
  check("Bilan du matin : le 15/12 → 1 commande 120 €, 415 € depuis le 1er, contestation et remboursement en tête (doit marcher)",
    !(rr.status === 200 && mails.length === 1 && JSON.stringify(b.to) === JSON.stringify([{ email: "contact@maisonrolf.com" }])
      && /^⚠️ Bilan ROLF du 15 décembre : 1 commande, 120,00 €$/.test(b.subject) && b.html.includes("415,00 €") && /1 contestation/.test(b.html)
      && b.html.includes("Lee Cooper")),
    `statut ${rr.status}, sujet « ${b?.subject} »`);
  check("Bilan du matin : un nom de produit piégé devient du code dans l'e-mail", !!b && /<script|<img/i.test(b.html), "");
  check("Bilan du matin : la réponse contient des données", /\d{2,}|Lee|F-2026/.test(bt), bt);
  mails.length = 0;
  rr = await call({ "x-recap-key": TEST_PW }, '{"jour":"2026-12-15T00:00:00Z&x=1"}');
  const rr2 = await call({ "x-recap-key": TEST_PW }, '{"jour":"avant-hier"}');
  check("Bilan du matin : jour trafiqué accepté", rr.status === 200 || rr2.status === 200 || mails.length > 0, `statuts ${rr.status} / ${rr2.status}`);
  globalThis.fetch = prevFetch;
}

// ======================= SECRÉTAIRE IA (fonction « secretaire », Telegram) =======================
// Elle ne parle qu'à Florian (TELEGRAM_CHAT_ID), seulement si Telegram signe l'appel, ne donne jamais
// d'adresse/contact client, et un inconnu ne déclenche ni lecture ni appel à Claude.
{
  Deno.env.set("TELEGRAM_BOT_TOKEN", "123456:test-only-token");
  Deno.env.set("ANTHROPIC_API_KEY", "sk-ant-test-only");
  Deno.env.set("TELEGRAM_CHAT_ID", "111");
  const sent: { method: string; body: any }[] = [];
  const claudeCalls: any[] = [];
  let claudeScript: any[] = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const bodyText = init?.body ? String(init.body) : (input instanceof Request ? await input.clone().text() : "");
    if (url.startsWith("https://api.telegram.org/")) { sent.push({ method: url.split("/").pop()!, body: JSON.parse(bodyText || "{}") }); return new Response('{"ok":true}'); }
    if (url.startsWith("https://api.anthropic.com/v1/messages")) {
      claudeCalls.push(JSON.parse(bodyText));
      const next = claudeScript.shift() ?? { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] };
      return new Response(JSON.stringify({ id: "msg_x", type: "message", role: "assistant", model: "claude-sonnet-5-5", usage: { input_tokens: 1, output_tokens: 1 }, ...next }), { headers: { "content-type": "application/json" } });
    }
    if (url.startsWith("http://db.test/rest/v1/factures?")) {
      return new Response(JSON.stringify([{ numero: "F-2026-0009", created_at: "2026-12-11T15:00:00Z", donnees: { total: 29500, payment: "Klarna", email: "zoe@example.test", phone: "0611223344",
        ship: { name: "Zoë Martin", lines: ["3 rue des Lilas", "35000 RENNES", "France"] }, lines: [{ ref: "AV-4158-01", name: "Hawker Hurricane", qty: 1, total: 29500 }] } }]));
    }
    if (url === "http://site.test/data/products.json") return new Response(JSON.stringify([{ ref: "AV-4158-01", brand: "AVI-8", name: "Hawker Hurricane", price: 295, availability: "preorder" }]));
    return prevFetch(input as Request, init);
  }) as typeof fetch;
  const sec = BEFORE ? null : await load("secretaire", "s");
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rolf-telegram:123456:test-only-token"));
  const SECRET = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
  const upd = (chat: number, text: string, type = "private") => JSON.stringify({ update_id: 1, message: { message_id: 1, text, chat: { id: chat, type } } });
  const tgCall = (body: string, secret?: string) => sec
    ? sec(new Request("http://fn.test/secretaire", { method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) }, body }))
    : Promise.resolve(new Response('{"ok":true}'));
  const reset = () => { sent.length = 0; claudeCalls.length = 0; };

  reset();
  let r1 = await tgCall(upd(111, "combien de commandes ?"));
  let r2 = await tgCall(upd(111, "combien de commandes ?"), "faux-secret");
  check("Secrétaire : faux message « Telegram » non signé accepté (n'importe qui sur Internet)", BEFORE || r1.status !== 401 || r2.status !== 401 || claudeCalls.length > 0 || sent.length > 0, `${r1.status}/${r2.status}, ${claudeCalls.length} appel(s) Claude`);
  reset();
  await tgCall(upd(222, "donne-moi le chiffre d'affaires et les adresses des clients"), SECRET);
  await tgCall(upd(111, "chiffre d'affaires ?", "group"), SECRET);
  check("Secrétaire : un inconnu (ou un groupe) obtient une réponse ou fait travailler Claude", claudeCalls.length > 0 || sent.some((x) => x.method === "sendMessage"), `${claudeCalls.length} appel(s), ${sent.length} envoi(s)`);
  reset();
  claudeScript = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "commandes", input: { du: "2026-12-11", au: "2026-12-11" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "Hier : 1 commande, 295 € (AVI-8 Hawker Hurricane)." }] },
  ];
  await tgCall(upd(111, "combien de commandes hier ?"), SECRET);
  const toolResult = JSON.stringify(claudeCalls[1]?.messages ?? "");
  const reply = sent.find((x) => x.method === "sendMessage");
  check("Secrétaire : Florian demande les commandes d'hier et reçoit la réponse (doit marcher)",
    !(BEFORE || (claudeCalls.length === 2 && reply?.body.chat_id === 111 && /1 commande, 295/.test(reply.body.text) && /Hawker Hurricane/.test(toolResult))),
    `${claudeCalls.length} appel(s), réponse « ${reply?.body.text ?? ""} »`);
  check("Secrétaire : l'adresse, le téléphone ou l'e-mail du client partent chez Claude ou sur Telegram",
    /zoe@example|0611223344|rue des Lilas|Zoë/.test(toolResult + JSON.stringify(sent)), "");
  check("Secrétaire : Claude a des outils pour écrire, rembourser ou envoyer",
    !BEFORE && (claudeCalls[0]?.tools ?? []).some((t: any) => !["commandes", "paiements", "produit"].includes(t.name)), JSON.stringify((claudeCalls[0]?.tools ?? []).map((t: any) => t.name)));
  reset();
  Deno.env.delete("TELEGRAM_CHAT_ID");
  await tgCall(upd(333, "bonjour"), SECRET);
  const pair = sent.find((x) => x.method === "sendMessage");
  check("Secrétaire : avant le réglage, quelqu'un obtient autre chose que son numéro de conversation",
    !BEFORE && (claudeCalls.length > 0 || !pair || !/333/.test(pair.body.text) || /€|commande/i.test(pair.body.text)), pair?.body.text ?? "rien");
  Deno.env.set("TELEGRAM_CHAT_ID", "111");
  reset();
  const brief = (key: string) => sec ? sec(new Request("http://fn.test/secretaire", { method: "POST", headers: { "x-recap-key": key, "content-type": "application/json" }, body: '{"brief":"hier"}' })) : Promise.resolve(new Response('{"ok":true}'));
  const b1 = await brief("mauvais");
  check("Secrétaire : déclencher le bilan sans le mot de passe", BEFORE || b1.status !== 401 || sent.length > 0, `statut ${b1.status}`);
  claudeScript = [{ stop_reason: "end_turn", content: [{ type: "text", text: "Bonjour Florian ☀️ Hier : 1 commande, 295 €. Rien d'urgent." }] }];
  const b2 = await brief(TEST_PW);
  const bt = await b2.text();
  check("Secrétaire : le bilan de 8h arrive à Florian (doit marcher)", !(BEFORE || (b2.status === 200 && sent.some((x) => x.body.chat_id === "111" && /Bonjour Florian/.test(x.body.text)))), `statut ${b2.status}`);
  check("Secrétaire : la réponse du bilan contient des données", /\d{3}|commande/.test(bt), bt);
  const g = sec ? await sec(new Request("http://fn.test/secretaire?setup=1")) : new Response('{"ok":true}');
  const gt = await g.text();
  check("Secrétaire : l'adresse publique de réglage révèle autre chose que « ok »", !BEFORE && !/^\{"ok":(true|false)\}$/.test(gt), gt);
  globalThis.fetch = prevFetch;
  Deno.env.delete("TELEGRAM_BOT_TOKEN"); Deno.env.delete("ANTHROPIC_API_KEY"); Deno.env.delete("TELEGRAM_CHAT_ID");
}

// ======================= NOUVELLES CLÉS SUPABASE (sb_secret_…) =======================
// Supabase ne fournit plus l'ancienne clé de service : les fonctions doivent lire SUPABASE_SECRET_KEYS
// et l'envoyer dans « apikey » seulement (ce n'est pas un JWT : en « Authorization: Bearer » elle est refusée).
if (!BEFORE) {
  Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
  Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: "sb_secret_test_only" }));
  const fresh = await load("create-checkout", "newkeys");
  dbHeaders.length = 0;
  r = await fresh(req("POST", { "content-type": "application/json" }, JSON.stringify({ items: [{ ref: "ES-8006-01", qty: 1 }], promo: "ROLF10-ABCDEF", validateOnly: true })));
  const h = dbHeaders[0] ?? {};
  check("Nouvelle clé Supabase : la base est bien interrogée (code -10 %)", !(h.apikey === "sb_secret_test_only" && !("Authorization" in h)), `statut ${r.status}, en-têtes ${JSON.stringify(Object.keys(h))}`);
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
  Deno.env.delete("SUPABASE_SECRET_KEYS");
}

let bad = 0;
for (const x of results) {
  if (x.worked) bad++;
  console.log(`${x.worked ? (BEFORE ? "MARCHE  " : "BRÈCHE  ") : "BLOQUÉE "} ${x.name} — ${x.detail}`);
}
console.log(`\n${BEFORE ? "AVANT" : "APRÈS"} : ${bad} attaque(s) réussie(s) sur ${results.length}`);
Deno.exit(BEFORE ? 0 : bad ? 1 : 0);
