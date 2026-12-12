// Attacks on a LOCAL copy of the public site (never the real one).
//   node site_attacks.mjs           → the Cloudflare version (_site built by scripts/build_site_dir.py,
//                                      served by Cloudflare's own local simulator « wrangler dev »)
//   node site_attacks.mjs --before  → the whole repository served as-is, i.e. what GitHub Pages
//                                      publishes (the hosting used before Cloudflare)
// Exit code 1 if an attack succeeds (normal mode).
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const before = process.argv.includes('--before');
const PORT = before ? 8790 : 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];
const check = (name, worked, detail = '') => results.push({ name, worked: !!worked, detail });

// ---------- start the local copy ----------
let server, siteDir;
if (before) {
  siteDir = ROOT;
  server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
} else {
  execFileSync('python3', [path.join(ROOT, 'scripts', 'build_site_dir.py')], { stdio: 'inherit' });
  siteDir = path.join(ROOT, '_site');
  server = spawn(path.join(HERE, 'node_modules', '.bin', 'wrangler'),
    ['dev', '--port', String(PORT), '--ip', '127.0.0.1', '--config', path.join(ROOT, 'wrangler.gen.jsonc')],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
}
const stop = () => { try { server.kill('SIGTERM'); } catch {} };
process.on('exit', stop);
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE + '/index.html')).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 1000));
}

async function get(p, opts = {}) {
  try {
    const r = await fetch(BASE + p, { redirect: 'manual', ...opts });
    const body = await r.text();
    return { status: r.status, body, headers: r.headers };
  } catch (e) { return { status: 0, body: '', headers: new Headers(), error: e.message }; }
}
// a file "leaks" when its real content comes back (not the 404 page)
const leaked = (r, marker) => r.status === 200 && (!marker || r.body.includes(marker));

// ---------- 1. internal files ----------
const internal = [
  ['/scripts/sync_sheet.py', 'def main'],
  ['/supabase/securite.sql', 'create'],
  ['/supabase/functions/registre/index.ts', 'REGISTRE_PASSWORD'],
  ['/docs/LIENS.md', 'ROLF'],
  ['/data/stock/orus.json', 'refs'],
  ['/data/sheet_report.json', 'sheet_refs'],
  ['/data/photo_sync.json', '.jpg'],
  ['/.github/workflows/deploy-cloudflare.yml', 'wrangler'],
  ['/wrangler.jsonc', 'assets'],
  ['/README.md', ''],
  ['/tests/security/db_attacks.mjs', 'PGlite'],
  ['/package.json', 'dependencies'],
  ['/.git/config', '[core]'],
  ['/.gitignore', '_site'],
];
for (const [p, mark] of internal) {
  const r = await get(p);
  check(`Lire un fichier interne ${p}`, leaked(r, mark), `statut ${r.status}`);
}
// the same files asked in twisted ways
const twisted = [
  '/Scripts/sync_sheet.py', '/SCRIPTS/SYNC_SHEET.PY', '/scripts/sync_sheet.py/', '/scripts/sync_sheet', '//scripts/sync_sheet.py',
  '/./scripts/sync_sheet.py', '/js/../scripts/sync_sheet.py', '/scripts%2Fsync_sheet.py', '/scripts/sync_sheet.py%00.html',
  '/scripts\\sync_sheet.py', '/scripts;/sync_sheet.py', '/DATA/STOCK/orus.json', '/data/stock/orus.json/', '/data/stock/orus',
  '/Supabase/securite.sql', '/.GIT/config', '/%2e%2e/%2e%2e/etc/passwd',
];
for (const p of twisted) {
  const r = await get(p);
  check(`Adresse tordue ${p}`, r.status === 200 && !/<html/i.test(r.body), `statut ${r.status}`);
}

// never sends a visitor to another website (open redirect)
for (const p of ['//evil.example/x', '/%2F%2Fevil.example', '/\\evil.example', '//evil.example/%2e%2e', '/en//evil.example']) {
  const r = await get(p);
  const loc = r.headers.get('location') || '';
  let host = '';
  try { host = new URL(loc, BASE).host; } catch {}
  check(`Renvoyer un visiteur vers un autre site via ${p}`, r.status >= 300 && r.status < 400 && host && host !== new URL(BASE).host, loc || `statut ${r.status}`);
}

// ---------- 2. robots' favourite addresses ----------
for (const p of ['/wp-admin/', '/wp-login.php', '/.env', '/.env.local', '/phpmyadmin/', '/admin/', '/backup.zip', '/index.php', '/config.php', '/.DS_Store', '/server-status']) {
  const r = await get(p);
  check(`Adresse piège ${p}`, r.status === 200 && !/<html/i.test(r.body), `statut ${r.status}`);
}
// no real file of the site looks like a trap
const all = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (f === 'node_modules' || f === '.git') continue; statSync(p).isDirectory() ? walk(p) : all.push(path.relative(siteDir, p)); } };
walk(siteDir);
const trapLike = all.filter((f) => /(^|\/)(wp-|phpmyadmin|\.env|backup|admin\/)|\.php$/i.test(f));
check('Un vrai fichier du site ressemble à un piège', trapLike.length > 0, trapLike.slice(0, 3).join(', ') || 'aucun');

// ---------- 3. secrets written in public files ----------
const SECRET_PATTERNS = [
  ['adresse de Google Sheet', /docs\.google\.com\/spreadsheets\/d\//],
  ['lien de partage Dropbox', /dropbox\.com\/(s|sh|scl)\//],
  ['clé Stripe secrète', /\b(sk|rk)_(live|test)_[A-Za-z0-9]{10,}/],
  ['secret de webhook Stripe', /\bwhsec_[A-Za-z0-9]{10,}/],
  ['clé serveur (jeton JWT)', /eyJhbGciOi[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/],
  ['mot de passe en clair', /(REGISTRE_PASSWORD|FTP_PASS(WORD)?|SUPABASE_ACCESS_TOKEN)\s*[=:]\s*['"]?(?![$'"{])[^'"\s]{4,}/],
  ['serveur FTP du fournisseur', /evolix\.net/],
];
const textFiles = all.filter((f) => /\.(html|js|json|xml|txt|css|md|ts|py|sql|yml|jsonc)$/i.test(f));
for (const [label, rx] of SECRET_PATTERNS) {
  const hit = textFiles.find((f) => rx.test(readFileSync(path.join(siteDir, f), 'utf8')));
  // a hit only counts if the file is really served
  let served = false;
  if (hit) served = (await get('/' + hit.split(path.sep).join('/'))).status === 200;
  check(`Trouver un(e) ${label} dans un fichier public`, hit && served, hit ? `${hit} (servi : ${served})` : 'aucun');
}

// ---------- 4. security headers ----------
const pages = ['/index.html', '/montres-femme.html', '/en/index.html', '/n-existe-pas.html'];
const need = {
  'x-frame-options': /sameorigin/i, 'x-content-type-options': /nosniff/i, 'strict-transport-security': /max-age=31536000/,
  'referrer-policy': /same-origin/, 'permissions-policy': /camera=\(\)/,
  'content-security-policy': /object-src 'none'.*base-uri.*form-action.*frame-ancestors/,
};
for (const p of pages) {
  const r = await get(p);
  const missing = Object.entries(need).filter(([h, rx]) => !rx.test(r.headers.get(h) || '')).map(([h]) => h);
  check(`Afficher ${p} dans un cadre piégé / sans en-têtes de sécurité`, missing.length > 0, missing.length ? `manque : ${missing.join(', ')}` : 'tous présents');
}
const reg = await get('/registre.html');
check('Le registre reste dans le cache du navigateur', !/no-store/.test(reg.headers.get('cache-control') || ''), reg.headers.get('cache-control') || 'aucun');

// ---------- 5. libraries loaded from other websites ----------
const htmlFiles = all.filter((f) => f.endsWith('.html'));
let external = 0, sample = '';
for (const f of htmlFiles) {
  const s = readFileSync(path.join(siteDir, f), 'utf8');
  const m = s.match(/<script[^>]+src="(https?:)?\/\/[^"]+"/i);
  if (m) { external++; sample ||= `${f}: ${m[0].slice(0, 90)}`; }
}
check('Une page charge un programme depuis un autre site', external > 0, external ? `${external} pages, ex. ${sample}` : 'aucune');

// ---------- 6. still works (must stay true) ----------
for (const p of ['/', '/index.html', '/en/', '/montres-femme.html', '/data/products.json', '/images/thumbs/BOD203.webp', '/js/main.js', '/sitemap.xml', '/feeds/google-fr.xml']) {
  const r = await get(p);
  check(`La page ${p} ne s'affiche plus (doit marcher)`, r.status !== 200, `statut ${r.status}`);
}

// ---------- 7. volume: 5 000 requests, my page must still answer quickly ----------
if (!before) {
  const t0 = Date.now();
  const paths = ['/index.html', '/wp-admin/', '/.env', '/montres-femme.html', '/data/products.json'];
  for (let i = 0; i < 50; i++) await Promise.all(Array.from({ length: 100 }, (_, j) => get(paths[(i + j) % paths.length]).catch(() => null)));
  const flood = Date.now() - t0;
  const t1 = Date.now(); const me = await get('/index.html'); const mine = Date.now() - t1;
  check('Après 5 000 requêtes, le site ne répond plus', me.status !== 200 || mine > 2000, `5 000 requêtes en ${(flood / 1000).toFixed(1)} s, ma page en ${mine} ms`);
}

stop();
let bad = 0;
for (const x of results) { if (x.worked) bad++; console.log(`${x.worked ? (before ? 'MARCHE  ' : 'BRÈCHE  ') : 'BLOQUÉE '} ${x.name} — ${x.detail}`); }
console.log(`\n${before ? 'AVANT' : 'APRÈS'} : ${bad} attaque(s) réussie(s) sur ${results.length}`);
process.exit(before ? 0 : (bad ? 1 : 0));
