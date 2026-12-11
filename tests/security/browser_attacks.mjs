// Code hidden in the catalogue data must be shown as text, never run — checked in a real browser
// (Playwright / Chromium) on a COPY of the public site with a booby-trapped products.json.
// Exit code 1 if the code runs.
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules', 'playwright'))); }

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
execFileSync('python3', [path.join(ROOT, 'scripts', 'build_site_dir.py')], { stdio: 'ignore' });
const dir = mkdtempSync(path.join(os.tmpdir(), 'rolf-xss-'));
cpSync(path.join(ROOT, '_site'), dir, { recursive: true });

const PAY = (n) => `<img src=x onerror="window.__pwned=${n}"><script>window.__pwned=${n}</script>"'\``;
const products = JSON.parse(readFileSync(path.join(dir, 'data', 'products.json'), 'utf8'));
const model = products.find((p) => !p.retired && p.availability === 'in' && p.type === 'montres' && p.img);
const evil = { ...model, ref: 'ZZXSS-1', name: 'ZZXSS ' + PAY(1), name_en: 'ZZXSS ' + PAY(2), desc: PAY(3), desc_en: PAY(4),
  brand: model.brand, specs: { ...(model.specs || {}), collection: PAY(5) }, slug: 'zzxss-1', slug_en: 'zzxss-1' };
products.unshift(evil);
writeFileSync(path.join(dir, 'data', 'products.json'), JSON.stringify(products));

const PORT = 8792;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: dir, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const B = `http://127.0.0.1:${PORT}`;

const results = [];
const browser = await chromium.launch();
const page = await browser.newPage();
let dialogs = 0;
page.on('dialog', (d) => { dialogs++; d.dismiss(); });
async function visit(url, act) {
  await page.goto(B + url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  if (act) await act();
  await page.waitForTimeout(800);
  const pwned = await page.evaluate(() => window.__pwned);
  const shown = await page.evaluate(() => document.body.innerText.includes('ZZXSS'));
  return { pwned, shown };
}
let r = await visit('/collection.html');
results.push(['Code caché dans un produit (catalogue)', !!r.pwned, `exécuté : ${r.pwned ?? 'non'}, produit affiché : ${r.shown}`]);
r = await visit('/index.html', async () => {
  await page.click('#searchBtn').catch(() => {});
  await page.fill('#searchInput', 'ZZXSS').catch(() => {});
  await page.waitForTimeout(800);
});
results.push(['Code caché dans un produit (recherche)', !!r.pwned, `exécuté : ${r.pwned ?? 'non'}, produit affiché : ${r.shown}`]);
r = await visit('/product.html?ref=ZZXSS-1');
results.push(['Code caché dans un produit (fiche produit)', !!r.pwned, `exécuté : ${r.pwned ?? 'non'}, produit affiché : ${r.shown}`]);
r = await visit('/en/product.html?ref=ZZXSS-1');
results.push(['Code caché dans un produit (fiche anglaise)', !!r.pwned, `exécuté : ${r.pwned ?? 'non'}, produit affiché : ${r.shown}`]);
r = await visit('/product.html?ref=ZZXSS-1', async () => { await page.click('#addToCartBtn').catch(() => {}); await page.click('#cartBtn').catch(() => {}); });
results.push(['Code caché dans un produit (panier)', !!r.pwned, `exécuté : ${r.pwned ?? 'non'}`]);
r = await visit('/product.html?ref=%3Cimg%20src=x%20onerror=window.__pwned=9%3E');
results.push(['Code caché dans l\'adresse de la page', !!r.pwned, `exécuté : ${r.pwned ?? 'non'}`]);
results.push(['Une fenêtre d\'alerte s\'ouvre', dialogs > 0, `${dialogs} fenêtre(s)`]);
await browser.close();
server.kill();
rmSync(dir, { recursive: true, force: true });

let bad = 0;
for (const [name, worked, detail] of results) { if (worked) bad++; console.log(`${worked ? 'BRÈCHE  ' : 'BLOQUÉE '} ${name} — ${detail}`); }
console.log(`\nNAVIGATEUR : ${bad} attaque(s) réussie(s) sur ${results.length}`);
process.exit(bad ? 1 : 0);
