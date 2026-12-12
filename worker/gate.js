// Releases « to the minute » (scripts/release_stage.py). Published only while a product waits for its
// minute (wrangler.gen.jsonc); it runs only for the few addresses listed there.
// Before the minute: the files that mention the product are served in their old version
// (_site/_avant/<stage>/…) and the product's own pages are « not found ». From the minute: the site as
// published. It never changes anything else, and _avant/ itself is never served directly.
import GATE from './gate.gen.json';

const STAGE_DIR = '/_avant/';

function matches(pattern, path) {
  if (pattern === path) return true;
  if (!pattern.includes('*')) return false;
  const re = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  return re.test(path);
}

// _headers (security headers) are not applied by Cloudflare to what a Worker returns: add them here.
function withHeaders(res, path, status) {
  const h = new Headers(res.headers);
  for (const [pattern, values] of GATE.headers || []) {
    if (matches(pattern, path)) for (const [k, v] of Object.entries(values)) h.set(k, v);
  }
  h.set('Cache-Control', 'no-cache');   // the page changes at the minute: browsers ask again
  return new Response(res.body, { status: status ?? res.status, statusText: res.statusText, headers: h });
}

export function stageAt(now, times = GATE.times) {
  const k = times.findIndex((t) => now < t);
  return k;   // -1: every minute has passed
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let path = url.pathname;
    if (path.startsWith(STAGE_DIR)) {
      const nf = await env.ASSETS.fetch(new Request(new URL('/404.html', url), request));
      return withHeaders(nf, '/404.html', 404);
    }
    path = (GATE.alias || {})[path] || path;
    const k = stageAt(Date.now());
    const entry = k >= 0 ? GATE.stages[k][path] : undefined;
    if (entry === 0) {
      const nf = await env.ASSETS.fetch(new Request(new URL('/404.html', url), request));
      return withHeaders(nf, path, 404);
    }
    const target = entry === 1 ? STAGE_DIR + k + path : path;
    const res = await env.ASSETS.fetch(new Request(new URL(target + url.search, url), request));
    return withHeaders(res, path);
  },
};
