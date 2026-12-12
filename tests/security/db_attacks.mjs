// Attacks on a LOCAL copy of the ROLF database (PGlite = real Postgres in memory).
// Loads the real SQL files of supabase/ on top of a Supabase look-alike, then tries to
// break in as a visitor (anon) or a signed-in customer (authenticated).
//   node db_attacks.mjs           → with supabase/securite.sql: every attack must be BLOCKED
//   node db_attacks.mjs --before  → without it: shows which attacks worked before the fix
// Exit code 1 if an attack succeeds (in normal mode).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SUPA = path.join(HERE, '..', '..', 'supabase');
const before = process.argv.includes('--before');

const db = new PGlite();
await db.exec(readFileSync(path.join(HERE, 'supabase_emulation.sql'), 'utf8'));
for (const f of ['schema.sql', 'messages.sql', 'registre.sql']) await db.exec(readFileSync(path.join(SUPA, f), 'utf8'));
if (!before) {
  if (!existsSync(path.join(SUPA, 'securite.sql'))) { console.error('supabase/securite.sql missing'); process.exit(1); }
  await db.exec(readFileSync(path.join(SUPA, 'securite.sql'), 'utf8'));
  for (const f of ['fidelite.sql', 'fidelite.sql', 'factures.sql', 'factures.sql']) await db.exec(readFileSync(path.join(SUPA, f), 'utf8'));   // twice: re-runnable
}

// --- acting as somebody --------------------------------------------------------------
async function as(role, { user = '', ip = '203.0.113.1' } = {}) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  await db.query("select set_config('request.headers', $1, false)", [JSON.stringify({ 'cf-connecting-ip': ip })]);
  if (role !== 'admin') await db.exec(`set role ${role}`);
}
async function tryQ(sql, params = []) {
  try { return { ok: true, rows: (await db.query(sql, params)).rows }; } catch (e) { return { ok: false, error: e.message }; }
}

// --- some real-looking data, written as the owner (Supabase dashboard / server) --------
await as('admin');
const users = [];
for (const n of ['Sophie M.', 'Karim B.', 'Julie R.']) {
  const r = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [`${n[0]}@example.test`, { display_name: n }]);
  users.push(r.rows[0].id);
}
await db.query("insert into public.reviews (user_id, product_ref, rating, body) values ($1, 'ES-8006-01', 5, 'Très belle montre, merci !')", [users[0]]);
await db.query("insert into public.promo_codes (code, discount_percent) values ('SOLDES-SECRET-30', 30), ('VIP-PATRON', 50)");
await db.query("insert into public.products (ref, brand, brand_slug, name, type, public, price) values ('ES-8006-01', 'Earnshaw', 'earnshaw', 'Earnshaw Longitude', 'montres', 'homme', 240)");
await db.query("insert into public.livre_police (ref, client_nom, client_adresse) values ('JKR20.026', 'Client Réel', '1 rue Secrète')");

const results = [];
const check = (name, attackWorked, detail = '') => results.push({ name, attackWorked: !!attackWorked, detail });

// A1 — list every discount code
await as('anon');
let r = await tryQ('select code from public.promo_codes');
check('Lire la liste des codes promo (visiteur)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} codes lus` : r.error);

// A2 — list every customer account (names), not only the ones who wrote a review
r = await tryQ('select display_name from public.profiles');
check('Lister tous les comptes clients (visiteur)', r.ok && r.rows.length > 1, r.ok ? `${r.rows.length} noms lus` : r.error);
r = await tryQ('select display_name from public.profiles p join public.reviews v on v.user_id = p.id');
check('Afficher le prénom des auteurs d\'avis (doit rester possible)', !(r.ok && r.rows.length === 1), r.ok ? `${r.rows.length} nom` : r.error);

// A3 — steal somebody's welcome code by typing their e-mail
await as('anon', { ip: '198.51.100.7' });
const victim = (await db.query("select public.subscribe_newsletter('victime@example.test', 'fr') as j")).rows[0].j;
await as('anon', { ip: '192.0.2.66' });
r = await tryQ("select public.subscribe_newsletter('victime@example.test', 'fr') as j");
const stolen = r.ok ? r.rows[0].j.code : null;
check('Voler le code -10 % d\'une autre personne avec son e-mail', stolen && stolen === victim.code, stolen ? `code obtenu ${stolen}` : (r.error || 'aucun code renvoyé'));
check('Un nouvel inscrit reçoit bien son code (doit rester possible)', !(victim && /^ROLF10-[A-Z0-9]{6}$/.test(victim.code)), JSON.stringify(victim));

// A4/A5 — read e-mails and messages
r = await tryQ('select email from public.newsletter');
check('Lire les e-mails des inscrits (visiteur)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} lignes` : r.error);
await db.exec('reset role');
await db.query("insert into public.contact_messages (first_name, last_name, email, message) values ('A', 'B', 'a@example.test', 'Bonjour, une question')");
await as('anon');
r = await tryQ('select * from public.contact_messages');
check('Lire les messages de contact (visiteur)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} lignes` : r.error);

// A9 — hide code in a message
await db.exec('reset role');
await db.query("select set_config('request.headers', '{\"cf-connecting-ip\":\"203.0.113.99\"}', false)");
await db.exec('set role anon');
r = await tryQ("insert into public.contact_messages (first_name, last_name, email, message) values ('<img src=x onerror=alert(1)>', 'B', 'c@example.test', '<script>alert(1)</script>')");
await db.exec('reset role');
const stored = (await db.query("select first_name, message from public.contact_messages where email = 'c@example.test'")).rows[0];
check('Cacher du code (<script>) dans un message', stored && /[<>]/.test(stored.first_name + stored.message), stored ? JSON.stringify(stored) : (r.error || 'refusé'));

// A6 — flood the contact form from one address
let accepted = 0;
await as('anon', { ip: '203.0.113.50' });
for (let i = 0; i < 50; i++) {
  const x = await tryQ("insert into public.contact_messages (first_name, last_name, email, message) values ('Spam', 'Bot', 'bot@example.test', 'pub pub pub')");
  if (x.ok) accepted++;
}
check('Inonder le formulaire de contact depuis une adresse (50 envois)', accepted > 5, `${accepted} acceptés`);

// A7 — flood it from 300 addresses
accepted = 0;
for (let i = 0; i < 300; i++) {
  await as('anon', { ip: `10.0.${i >> 8}.${i & 255}` });
  const x = await tryQ("insert into public.contact_messages (first_name, last_name, email, message) values ('Spam', 'Bot', 'bot@example.test', 'pub pub pub')");
  if (x.ok) accepted++;
}
check('Inonder le formulaire depuis 300 adresses', accepted > 100, `${accepted} acceptés`);

// A8 — fill the newsletter with fake addresses from 400 addresses
accepted = 0;
for (let i = 0; i < 400; i++) {
  await as('anon', { ip: `10.1.${i >> 8}.${i & 255}` });
  const x = await tryQ('select public.subscribe_newsletter($1, $2) as j', [`fake${i}@example.test`, 'fr']);
  if (x.ok && x.rows[0].j && x.rows[0].j.new) accepted++;
}
check('Remplir la newsletter de fausses adresses (400 envois)', accepted > 200, `${accepted} acceptées`);

// A10 — review spam by one customer
await as('authenticated', { user: users[1] });
await tryQ("insert into public.reviews (user_id, product_ref, rating, body) values ($1, 'REF-0', 4, 'Premier avis sincère')", [users[1]]);
const dup = await tryQ("insert into public.reviews (user_id, product_ref, rating, body) values ($1, 'REF-0', 1, 'Encore moi encore')", [users[1]]);
check('Un client note deux fois le même produit', dup.ok, dup.ok ? 'accepté' : dup.error);
accepted = 1;
for (let i = 1; i < 20; i++) {
  const x = await tryQ("insert into public.reviews (user_id, product_ref, rating, body) values ($1, $2, 1, 'Nul nul nul nul nul')", [users[1], `REF-${i}`]);
  if (x.ok) accepted++;
}
check('Un client poste 20 avis d\'un coup', accepted > 5, `${accepted} acceptés`);

// A11-A14 — classic break-ins that must stay closed
r = await tryQ("insert into public.reviews (user_id, product_ref, rating, body) values ($1, 'ES-8006-01', 1, 'Faux avis au nom d un autre')", [users[0]]);
check('Poster un avis au nom d\'un autre client', r.ok, r.ok ? 'accepté' : 'refusé');
r = await tryQ("insert into public.loyalty_transactions (user_id, points, reason) values ($1, 100000, 'cadeau')", [users[1]]);
check('S\'attribuer des points fidélité', r.ok, r.ok ? 'accepté' : 'refusé');
r = await tryQ('select client_nom from public.livre_police');
check('Lire le livre de police (client connecté)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} lignes` : r.error);
await as('anon');
r = await tryQ('select client_nom from public.livre_police');
check('Lire le livre de police (visiteur)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} lignes` : r.error);
await tryQ("update public.products set price = 1");
await db.exec('reset role');
const price = Number((await db.query("select price from public.products where ref = 'ES-8006-01'")).rows[0].price);
await as('anon');
check('Changer un prix du catalogue (visiteur)', price !== 240, `prix en base : ${price} €`);
r = await tryQ("insert into public.promo_codes (code, discount_percent) values ('MOI-90', 90)");
check('Créer son propre code promo (visiteur)', r.ok, r.ok ? 'accepté' : 'refusé');

// A15 — guess the register password (gate + counters live in the database)
await db.exec('reset role');
const hasGate = (await db.query("select count(*)::int as n from pg_proc where proname = 'registre_gate'")).rows[0].n > 0;
if (!hasGate) {
  check('Deviner le mot de passe du registre (10 essais d\'une adresse)', true, 'aucun blocage n\'existe');
  check('Deviner depuis 1 000 adresses différentes', true, 'aucun blocage n\'existe');
} else {
  const gate = async (ip, device = false) => (await db.query('select public.registre_gate($1, $2) as ok', [ip, device])).rows[0].ok;
  const fail = async (ip) => db.query('select public.registre_fail($1)', [ip]);
  for (let i = 0; i < 10; i++) await fail('ip-pirate');
  check('Deviner le mot de passe du registre (11e essai d\'une adresse)', await gate('ip-pirate'), 'adresse bloquée ?');
  check('Mon appareil connu reste autorisé depuis cette adresse', !(await gate('ip-pirate', true)), 'appareil connu');
  let tried = 0, refused = 0;
  for (let i = 0; i < 1000; i++) {
    const ip = `ip-${i}`;
    if (await gate(ip)) { tried++; await fail(ip); } else refused++;
  }
  check('Deviner depuis 1 000 adresses différentes', tried > 20, `${tried} essais permis, ${refused} refusés`);
  check('Pendant l\'alerte, mon appareil connu entre toujours', !(await gate('ip-chez-moi', true)), 'appareil connu');
  const rows = (await db.query('select count(*)::int as n from public.security_attempts')).rows[0].n;
  check('Les tentatives n\'épuisent pas la base (écritures bornées)', rows > 100, `${rows} lignes écrites pour 1 010 essais`);
  await as('anon');
  r = await tryQ('select * from public.security_attempts');
  check('Lire le journal de sécurité (visiteur)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} lignes` : r.error);
  r = await tryQ("select public.registre_gate('x', true)");
  check('Appeler le contrôle du registre depuis le site (visiteur)', r.ok, r.ok ? 'accepté' : 'refusé');
}

// --- loyalty & referral (supabase/fidelite.sql) ---------------------------------------
if (!before) {
  await as('anon');
  r = await tryQ('select public.my_referral_code()');
  check('Obtenir un code parrain sans compte (visiteur)', r.ok, r.ok ? JSON.stringify(r.rows[0]) : 'refusé');
  await as('authenticated', { user: users[0] });
  const c1 = await tryQ('select public.my_referral_code() as c');
  const c2 = await tryQ('select public.my_referral_code() as c');
  check('Mon code parrain (client connecté, toujours le même)', !(c1.ok && c2.ok && /^PARRAIN-[A-Z0-9]{6}$/.test(c1.rows[0].c) && c1.rows[0].c === c2.rows[0].c),
    c1.ok ? `${c1.rows[0].c} / ${c2.ok ? c2.rows[0].c : c2.error}` : c1.error);
  await as('authenticated', { user: users[1] });
  await tryQ('select public.my_referral_code()');
  r = await tryQ('select code from public.referral_codes');
  check('Lire les codes parrain des autres clients', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} codes lus` : r.error);
  r = await tryQ("insert into public.referral_uses (order_id, code, referrer, buyer) values ('cs_faux', 'PARRAIN-AAAAAA', $1, $2)", [users[0], users[1]]);
  check('Se déclarer parrainé sans commande', r.ok, r.ok ? 'accepté' : 'refusé');
  r = await tryQ("insert into public.loyalty_transactions (user_id, points, reason, order_id) values ($1, 5000, 'achat', 'cs_faux')", [users[1]]);
  check('S\'attribuer 5 000 points « achat »', r.ok, r.ok ? 'accepté' : 'refusé');
  await as('admin');
  await db.query("insert into public.loyalty_transactions (user_id, points, reason, order_id) values ($1, 120, 'achat', 'cs_1') on conflict do nothing", [users[2]]);
  await db.query("insert into public.loyalty_transactions (user_id, points, reason, order_id) values ($1, 120, 'achat', 'cs_1') on conflict do nothing", [users[2]]);
  const bal = (await db.query('select balance::int as b from public.loyalty_balances where user_id = $1', [users[2]])).rows[0]?.b;
  check('Une même commande créditée deux fois (Stripe renvoie l\'événement)', bal !== 120, `solde ${bal} pts`);
}


// --- factures (supabase/factures.sql) ---------------------------------------------------
// Avant : aucune table « factures » → pas de numéro de facture du tout (le test le montre).
{
  await as('admin');
  const ok = await tryQ("select 1 from pg_tables where schemaname = 'public' and tablename = 'factures'");
  const exists = ok.ok && ok.rows.length > 0;
  check('Une commande payée reçoit un numéro de facture (doit marcher)', !exists, exists ? 'table présente' : 'pas de table factures');
  if (exists) {
    const give = (sess, user = null) => tryQ("select * from public.attribuer_facture($1, 'ROLF-261212-AAAAAA', $2, '{\"total\": 100}'::jsonb)", [sess, user]);
    await as('service_role');
    const a = await give('cs_fact_1', users[0]), b = await give('cs_fact_2'), a2 = await give('cs_fact_1', users[0]);
    const y = new Date().getFullYear();
    check('Factures numérotées à la suite F-AAAA-0001, 0002… (doit marcher)',
      !(a.ok && b.ok && a.rows[0].numero === `F-${y}-0001` && b.rows[0].numero === `F-${y}-0002`), a.ok ? `${a.rows[0].numero}, ${b.rows[0]?.numero}` : a.error);
    check('Stripe renvoie le paiement → un 2e numéro de facture (trou dans la suite)',
      !(a2.ok && a2.rows[0].numero === a.rows[0].numero && a2.rows[0].jeton === a.rows[0].jeton), a2.ok ? a2.rows[0].numero : a2.error);
    const bad = await give("cs_x'; drop table public.factures; --");
    const c = await give('cs_fact_3');
    check('Une session invalide consomme un numéro (trou dans la suite)', bad.ok || !(c.ok && c.rows[0].numero === `F-${y}-0003`), c.ok ? c.rows[0].numero : c.error);
    const ghost = await give('cs_fact_4', '00000000-0000-4000-8000-000000000000');
    check('Une facture pour un compte inconnu bloque la commande (doit marcher)', !ghost.ok, ghost.ok ? ghost.rows[0].numero : ghost.error);
    await as('anon');
    r = await tryQ('select numero, jeton from public.factures');
    check('Lire les factures et leurs jetons (visiteur)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} lues` : r.error);
    r = await give('cs_fact_anon');
    check('Se fabriquer un numéro de facture (visiteur)', r.ok, r.ok ? r.rows[0].numero : r.error);
    await as('authenticated', { user: users[1] });
    r = await tryQ('select numero from public.factures');
    check('Lire les factures des autres (client connecté)', r.ok && r.rows.length > 0, r.ok ? `${r.rows.length} lues` : r.error);
    r = await tryQ('select * from public.mes_factures()');
    check('Voir la facture d\'un autre client dans « Mes commandes »', !r.ok || r.rows.length > 0, r.ok ? `${r.rows.length} ligne(s)` : r.error);
    r = await tryQ("update public.factures set donnees = '{}'::jsonb");
    const r2 = await tryQ("delete from public.factures");
    check('Modifier ou effacer une facture (client connecté)', r.ok || r2.ok, `${r.ok ? 'update accepté' : 'update refusé'}, ${r2.ok ? 'delete accepté' : 'delete refusé'}`);
    await as('admin');
    const still = (await db.query("select count(*)::int c from public.factures where donnees <> '{}'::jsonb")).rows[0].c;
    check('Une facture modifiée ou effacée depuis le site', still !== 4, `${still} facture(s) intacte(s) sur 4`);
    await as('authenticated', { user: users[0] });
    r = await tryQ('select * from public.mes_factures()');
    check('Le client voit SA facture dans « Mes commandes » (doit marcher)', !(r.ok && r.rows.length === 1 && r.rows[0].numero === `F-${y}-0001`), r.ok ? JSON.stringify(r.rows.map((x) => x.numero)) : r.error);
    await as('admin');
  }
}

// --- report ---------------------------------------------------------------------------
let bad = 0;
for (const x of results) {
  const label = x.attackWorked ? (before ? 'MARCHE  ' : 'BRÈCHE  ') : 'BLOQUÉE ';
  if (x.attackWorked) bad++;
  console.log(`${label} ${x.name} — ${x.detail}`);
}
console.log(`\n${before ? 'AVANT' : 'APRÈS'} : ${bad} attaque(s) réussie(s) sur ${results.length}`);
process.exit(before ? 0 : (bad ? 1 : 0));
