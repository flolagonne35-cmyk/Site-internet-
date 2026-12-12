"""Releases « to the minute » (data/release_dates.json « 2026-12-18 17:00 »).

The site is static: a page can only change when the site is published again, and GitHub's schedules
are not on time. So the site is published ALREADY RELEASED, and the server (worker/gate.js, a small
Cloudflare Worker) shows the old version of the few files that mention the product until its minute:

  * scripts/build_site_dir.py builds _site as usual (the product on sale), then calls build();
  * build() rebuilds the site in a temporary copy with the product still hidden, and keeps every file
    that differs under _site/_avant/<stage>/ (category pages, home, sitemap, feeds, catalogue,
    neighbouring product pages); files that exist only in the released site (the product's own pages)
    are « not found » before the minute;
  * worker/gate.gen.json lists those files and the minutes; wrangler.gen.jsonc (the configuration that
    is published) runs the Worker first for those addresses only. With nothing waiting, it is the plain
    wrangler.jsonc: no code runs at all, like before.

At the minute the Worker simply serves the released files: nothing has to be published at that moment.
Several minutes → several stages (stage k = before the k-th minute).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import release  # noqa: E402

STAGE_DIR = '_avant'
GATE_JSON = ROOT / 'worker' / 'gate.gen.json'
CONFIG_OUT = ROOT / 'wrangler.gen.jsonc'
BUILDERS = ['build_product_pages.py', 'build_category_pages.py', 'build_feeds.py', 'build_home_selection.py']
SKIP_COPY = {'.git', 'node_modules', '_site', '.wrangler', 'tests', '__pycache__', '.stage', 'worker'}
UNCHANGED = ('images/', 'fonts/', 'css/', 'js/')   # never changed by the builders: not compared
MAX_EXACT = 90                                     # Cloudflare: 100 patterns at most in run_worker_first


def pending(products, holds, now=None):
    """{release minute (UTC): [refs]} of the products on sale whose minute has not come yet."""
    now = now or datetime.now(timezone.utc)
    out = {}
    for p in products:
        if p.get('retired') or (p.get('availability') or 'in') == 'out':
            continue
        h = release.hold_for(p, holds)
        if isinstance(h, datetime) and h > now:
            out.setdefault(h.astimezone(timezone.utc), []).append(p['ref'])
    return dict(sorted(out.items()))


def page_paths(p):
    langs = {'slug': '', 'slug_en': 'en/', 'slug_de': 'de/', 'slug_es': 'es/', 'slug_it': 'it/', 'slug_nl': 'nl/'}
    return {'/' + d + p[k] + '.html' for k, d in langs.items() if p.get(k)}


def build_variant(hidden, work):
    """The site as it is before the minute: same repository, these refs hidden. Returns its _site."""
    for f in ROOT.iterdir():
        if f.name in SKIP_COPY:
            continue
        dst = work / f.name
        if f.name == 'images':
            dst.symlink_to(f.resolve(), target_is_directory=True)
        elif f.is_dir():
            shutil.copytree(f, dst, symlinks=True, ignore=shutil.ignore_patterns('__pycache__'))
        else:
            shutil.copy2(f, dst)
    data = work / 'data' / 'products.json'
    products = json.loads(data.read_text(encoding='utf-8'))
    for p in products:
        if p['ref'] in hidden:
            p['availability'] = 'out'
            p['restock'] = None
    data.write_text(json.dumps(products, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    env = {**os.environ, 'ROLF_STAGE': 'variant'}
    for b in BUILDERS + ['build_site_dir.py']:
        subprocess.run([sys.executable, str(work / 'scripts' / b)], cwd=work, env=env, check=True,
                       stdout=subprocess.DEVNULL)
    return work / '_site'


def files(site):
    out = {}
    for f in site.rglob('*'):
        if f.is_file():
            rel = f.relative_to(site).as_posix()
            if not rel.startswith(UNCHANGED) and not rel.startswith(STAGE_DIR + '/'):
                out['/' + rel] = f
    return out


def read_headers(site):
    """_site/_headers as [[pattern, {name: value}]] (the Worker must send them itself)."""
    rules, cur = [], None
    f = site / '_headers'
    for line in (f.read_text(encoding='utf-8').splitlines() if f.is_file() else []):
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        if not line[0].isspace():
            cur = [line.strip(), {}]
            rules.append(cur)
        elif cur and ':' in line:
            k, v = line.strip().split(':', 1)
            cur[1][k.strip()] = v.strip()
    return rules


def aliases(site):
    """« / → /index.html » rewrites (status 200) of _redirects: Cloudflare does not apply them to the Worker."""
    out = {}
    f = site / '_redirects'
    for line in (f.read_text(encoding='utf-8').splitlines() if f.is_file() else []):
        parts = line.split()
        if len(parts) == 3 and parts[2] == '200':
            out[parts[0]] = parts[1]
    return out


def write_config(gate):
    base = (ROOT / 'wrangler.jsonc').read_text(encoding='utf-8')
    if not gate:
        CONFIG_OUT.write_text('// Generated by scripts/release_stage.py: nothing waits for its minute.\n' + base, encoding='utf-8')
        return
    conf = json.loads(re.sub(r'^\s*//.*$', '', base, flags=re.M))
    gated = {p for st in gate['stages'] for p in st}
    gated |= {a for a, t in gate['alias'].items() if t in gated}
    paths = sorted(gated)
    if len(paths) > MAX_EXACT:   # every page, plus the other gated files one by one
        paths = ['/*.html'] + sorted(p for p in gated if not p.endswith('.html'))
    conf['main'] = 'worker/gate.js'
    conf['assets']['binding'] = 'ASSETS'
    conf['assets']['run_worker_first'] = paths + ['/' + STAGE_DIR + '/*']
    CONFIG_OUT.write_text('// Generated by scripts/release_stage.py: products wait for their minute.\n'
                          + json.dumps(conf, indent=1), encoding='utf-8')


def build(site, now=None):
    """Called by build_site_dir.py once _site is complete. Returns the number of products waiting."""
    products = json.loads((ROOT / 'data' / 'products.json').read_text(encoding='utf-8'))
    waits = pending(products, release.load_holds(), now)
    shutil.rmtree(site / STAGE_DIR, ignore_errors=True)
    GATE_JSON.parent.mkdir(exist_ok=True)
    if not waits:
        GATE_JSON.write_text('{"times": [], "stages": [], "alias": {}, "headers": []}\n', encoding='utf-8')
        write_config(None)
        return 0
    by_ref = {p['ref']: p for p in products}
    main = files(site)
    times, stages, wanted = [], [], set()
    minutes = list(waits)
    for k, t in enumerate(minutes):
        hidden = {r for t2 in minutes[k:] for r in waits[t2]}
        with tempfile.TemporaryDirectory(dir=ROOT.parent) as tmp:
            before = files(build_variant(hidden, Path(tmp)))
            stage = {}
            for path, f in main.items():
                g = before.get(path)
                if g is None:
                    stage[path] = 0
                elif g.read_bytes() != f.read_bytes():
                    dst = site / STAGE_DIR / str(k) / path.lstrip('/')
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(g, dst)
                    stage[path] = 1
        # Rule: every page of a waiting product is « not found » before its minute
        missing = [x for r in hidden for x in page_paths(by_ref[r]) if stage.get(x) != 0]
        if missing:
            raise SystemExit(f'release_stage: pages still visible before the minute: {missing[:3]}')
        times.append(int(t.timestamp() * 1000))
        stages.append(stage)
        wanted |= set(stage)
        print(f'release_stage: before {t:%Y-%m-%d %H:%M} UTC, {len(hidden)} product(s) hidden, '
              f'{sum(1 for v in stage.values() if v)} file(s) kept in their old version, '
              f'{sum(1 for v in stage.values() if not v)} not found')
    gate = {'times': times, 'stages': stages, 'alias': aliases(site), 'headers': read_headers(site)}
    GATE_JSON.write_text(json.dumps(gate, ensure_ascii=False), encoding='utf-8')
    write_config(gate)
    return sum(len(v) for v in waits.values())


if __name__ == '__main__':
    print(build(ROOT / '_site'), 'product(s) waiting for their minute')
