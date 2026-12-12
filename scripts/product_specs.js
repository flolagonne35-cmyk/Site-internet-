// Specifications table of every product, computed by the site's own code (rolfProductSpecs of
// js/main.js), so that scripts/build_product_pages.py can write it in the HTML of the product pages
// exactly as the page script draws it. Prints {lang: {ref: [[label, value], ...]}} as JSON.
// Usage: node scripts/product_specs.js fr en de es it nl
const vm = require('vm'), fs = require('fs');
function run(lang) {
  const noop = () => {}, el = () => null;
  const elem = { style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, setAttribute: noop, getAttribute: () => null, appendChild: noop, addEventListener: noop, insertAdjacentHTML: noop, querySelector: el, querySelectorAll: () => [], dataset: {} };
  const document = { documentElement: { lang }, getElementById: el, querySelector: el, querySelectorAll: () => [], addEventListener: noop, createElement: () => ({ ...elem }), body: elem, head: elem, cookie: '', readyState: 'loading' };
  const store = {}; const localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v) }, removeItem: k => { delete store[k] } };
  const ctx = { document, localStorage, sessionStorage: localStorage, location: { pathname: '/', search: '', hash: '', href: 'https://maisonrolf.com/' }, navigator: { userAgent: 'node', language: lang }, console, setTimeout: noop, clearTimeout: noop, setInterval: noop, requestAnimationFrame: noop, fetch: () => new Promise(noop), IntersectionObserver: function () { return { observe: noop } }, matchMedia: () => ({ matches: false, addEventListener: noop }), addEventListener: noop, URLSearchParams, Intl, history: { replaceState: noop } };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  if (lang !== 'fr' && lang !== 'en') vm.runInContext(fs.readFileSync(`js/i18n-${lang}.js`, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync('js/main.js', 'utf8') + '\n;globalThis.__specs = rolfProductSpecs;', ctx);
  return ctx.__specs;
}
const P = JSON.parse(fs.readFileSync('data/products.json', 'utf8'));
const out = {};
for (const l of process.argv.slice(2)) {
  const f = run(l);
  out[l] = {};
  for (const p of P) { try { out[l][p.ref] = f(p); } catch (e) { /* no table: the page script draws it */ } }
}
process.stdout.write(JSON.stringify(out));
