// Runs every security test on LOCAL copies. Exit code 1 if a single attack succeeds or a test
// cannot run: the publish workflow (.github/workflows/deploy-cloudflare.yml) then puts nothing online.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const deno = process.env.DENO_BIN || 'deno';
const suites = [
  ['Base de données (copie locale PGlite)', 'node', ['db_attacks.mjs']],
  ['Données des robots (Sheet, stock, Excel)', 'python3', ['data_attacks.py']],
  ['Fonctions serveur (registre, paiement)', deno, ['run', '-A', 'functions_attacks.ts']],
  ['Paiement : 2000 paniers (copie locale, faux Stripe)', deno, ['run', '-A', 'checkout_carts.ts']],
  ['Site public (simulateur Cloudflare)', 'node', ['site_attacks.mjs']],
  ['Sorties à la minute près (simulateur Cloudflare)', 'node', ['release_attacks.mjs']],
  ['Navigateur (code caché dans les données)', 'node', ['browser_attacks.mjs']],
];
let failed = 0;
for (const [label, cmd, args] of suites) {
  console.log(`\n=== ${label} ===`);
  const r = spawnSync(cmd, args, { cwd: HERE, stdio: 'inherit', timeout: 15 * 60 * 1000 });
  if (r.status !== 0) { failed++; console.log(`>>> ÉCHEC : ${label} (code ${r.status ?? r.error?.message})`); }
}
console.log(failed ? `\n${failed} série(s) en échec : RIEN NE DOIT ÊTRE MIS EN LIGNE.` : '\nToutes les séries passent.');
process.exit(failed ? 1 : 0);
