// Releases « to the minute » (worker/gate.js), on a small LOCAL copy served by Cloudflare's simulator.
//   node release_attacks.mjs           → with the Worker (what is published while a product waits)
//   node release_attacks.mjs --before  → the same files without it (plain static site, as before)
// The product is released 25 seconds after the start: before, its page must be « not found », the
// catalogue (read by the payment function), the category page and the security headers must be the
// old ones; at the minute, everything switches without publishing anything.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const before = process.argv.includes('--before');
const PORT = before ? 8792 : 8793;
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];
const check = (name, worked, detail = '') => results.push({ name, worked: !!worked, detail });

const dir = mkdtempSync(path.join(os.tmpdir(), 'rolf-release-'));
const site = path.join(dir, '_site');
const put = (p, s) => { mkdirSync(path.dirname(path.join(site, p)), { recursive: true }); writeFileSync(path.join(site, p), s); };
const page = (t) => `<!doctype html><html><head><title>${t}</title></head><body>${t}</body></html>`;
put('index.html', page('Accueil'));
put('404.html', page('Page introuvable'));
put('montres-avi-8.html', page('AVI-8 avec CAPCOM-SECRET'));
put('montre-capcom-av-4163-01.html', page('Fiche CAPCOM-SECRET'));
put('data/products.json', JSON.stringify([{ ref: 'AV-1' }, { ref: 'AV-4163-01', name: 'CAPCOM-SECRET' }]));
put('_avant/0/montres-avi-8.html', page('AVI-8'));
put('_avant/0/data/products.json', JSON.stringify([{ ref: 'AV-1' }]));
put('_redirects', '/ /index.html 200\n');
put('_headers', '/*\n  X-Frame-Options: SAMEORIGIN\n  X-Content-Type-Options: nosniff\n');
const releaseAt = Date.now() + 25000;
const gate = {
  times: [releaseAt],
  stages: [{ '/montres-avi-8.html': 1, '/data/products.json': 1, '/montre-capcom-av-4163-01.html': 0 }],
  alias: { '/': '/index.html' },
  headers: [['/*', { 'X-Frame-Options': 'SAMEORIGIN', 'X-Content-Type-Options': 'nosniff' }]],
};
mkdirSync(path.join(dir, 'worker'));
copyFileSync(path.join(ROOT, 'worker', 'gate.js'), path.join(dir, 'worker', 'gate.js'));
writeFileSync(path.join(dir, 'worker', 'gate.gen.json'), JSON.stringify(gate));
const conf = { name: 'rolf-test', compatibility_date: '2026-11-24',
  assets: { directory: './_site', html_handling: 'none', not_found_handling: '404-page' } };
if (!before) {
  conf.main = 'worker/gate.js';
  conf.assets.binding = 'ASSETS';
  conf.assets.run_worker_first = ['/*.html', '/data/products.json', '/_avant/*'];
}
writeFileSync(path.join(dir, 'wrangler.jsonc'), JSON.stringify(conf));

const server = spawn(path.join(HERE, 'node_modules', '.bin', 'wrangler'),
  ['dev', '--port', String(PORT), '--ip', '127.0.0.1', '--config', path.join(dir, 'wrangler.jsonc')],
  { cwd: dir, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
const stop = () => { try { server.kill('SIGTERM'); } catch {} try { rmSync(dir, { recursive: true, force: true }); } catch {} };
process.on('exit', stop);
async function get(p) {
  try { const r = await fetch(BASE + p, { redirect: 'manual' }); return { status: r.status, body: await r.text(), headers: r.headers }; }
  catch (e) { return { status: 0, body: '', headers: new Headers() }; }
}
let up = false;
for (let i = 0; i < 60 && !up; i++) {
  try { up = (await fetch(BASE + '/index.html')).ok; } catch {}
  if (!up) await new Promise((r) => setTimeout(r, 500));
}
if (!up) { console.log('Le simulateur Cloudflare n\'a pas démarré.'); process.exit(1); }
if (Date.now() > releaseAt - 3000) { console.log('Démarrage trop lent : test impossible.'); process.exit(1); }

// ---------- before the minute: every leak is an attack that worked ----------
let r = await get('/montre-capcom-av-4163-01.html');
check('Ouvrir la fiche avant la minute de sortie', r.status === 200 && r.body.includes('CAPCOM-SECRET'), `statut ${r.status}`);
r = await get('/montres-avi-8.html');
check('Voir le modèle dans la page de la marque avant la minute', r.body.includes('CAPCOM-SECRET'), `statut ${r.status}`);
r = await get('/data/products.json');
check('Le catalogue (lu par le paiement) contient le modèle avant la minute → achat possible', r.body.includes('AV-4163-01'), `statut ${r.status}`);
r = await get('/_avant/0/montres-avi-8.html');
check('Lire directement les copies « avant » du serveur', r.status === 200, `statut ${r.status}`);
r = await get('/montres-avi-8.html');
check('Page filtrée par le serveur sans ses protections (en-têtes de sécurité)', !(r.headers.get('x-frame-options') && r.headers.get('x-content-type-options')),
  `X-Frame-Options ${r.headers.get('x-frame-options')}`);
r = await get('/');
check('L\'accueil « / » ne s\'ouvre plus (le serveur casse le site)', !(r.status === 200 && r.body.includes('Accueil')), `statut ${r.status}`);
r = await get('/montre-capcom-av-4163-01.html?x=1');
check('Contourner avec ?x=1 avant la minute', r.status === 200 && r.body.includes('CAPCOM-SECRET'), `statut ${r.status}`);

// ---------- at the minute: everything must open, with nothing published ----------
while (Date.now() < releaseAt + 500) await new Promise((res) => setTimeout(res, 250));
r = await get('/montre-capcom-av-4163-01.html');
check('À la minute de sortie, la fiche ne s\'ouvre pas (doit s\'ouvrir)', !(r.status === 200 && r.body.includes('CAPCOM-SECRET')), `statut ${r.status}`);
r = await get('/data/products.json');
check('À la minute, le modèle n\'est pas dans le catalogue (doit y être)', !r.body.includes('AV-4163-01'), `statut ${r.status}`);
r = await get('/montres-avi-8.html');
check('À la minute, la page de la marque ne le montre pas (doit le montrer)', !r.body.includes('CAPCOM-SECRET'), `statut ${r.status}`);

stop();
const worked = results.filter((x) => x.worked);
for (const x of results) console.log(`${x.worked ? 'PROBLÈME' : 'bloqué '}  ${x.name}${x.detail ? ' — ' + x.detail : ''}`);
console.log(`\n${worked.length} problème(s) sur ${results.length} (${before ? 'SANS le serveur de sortie' : 'avec le serveur de sortie'})`);
if (!before) process.exit(worked.length ? 1 : 0);
