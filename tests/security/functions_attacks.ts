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
  if (url.startsWith("http://site.test/data/products.json")) {
    return new Response(JSON.stringify([{ ref: "ES-8006-01", name: "Earnshaw Longitude", brand: "Earnshaw", brand_slug: "earnshaw", type: "montres", price: 240, img: "x.jpg", availability: "in" }]));
  }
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

let bad = 0;
for (const x of results) {
  if (x.worked) bad++;
  console.log(`${x.worked ? (BEFORE ? "MARCHE  " : "BRÈCHE  ") : "BLOQUÉE "} ${x.name} — ${x.detail}`);
}
console.log(`\n${BEFORE ? "AVANT" : "APRÈS"} : ${bad} attaque(s) réussie(s) sur ${results.length}`);
Deno.exit(BEFORE ? 0 : bad ? 1 : 0);
