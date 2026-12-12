"""Weekly SEO check of the LIVE site, like a search engine robot would see it (no AI, free).

Usage: python3 scripts/seo_report.py [--site https://maisonrolf.com] [--out reports/seo] [--limit N]

Reads robots.txt and sitemap.xml, then every page of the sitemap (6 at a time, politely), and checks:
  P0 (critical, the run fails → GitHub emails the owner): a sitemap page that does not answer 200, a page
     closed to search engines (noindex), a canonical pointing elsewhere, broken structured data (JSON-LD),
     robots.txt closing the site;
  P1 (important): title / description missing or too long, not exactly one H1, the same title or
     description on several pages, hreflang not reciprocal, internal links leading nowhere;
  P2 (improvements): images without alt text, category and guide pages with very little text.
Writes reports/seo/<date>.md (readable report) and adds a line to reports/seo/history.json, so the next
report shows what changed. Only reads public pages: nothing is bought, sent or changed on the site.
Not checked here (needs Google's own data — Search Console): which pages Google actually indexed,
impressions, clicks, positions.
"""
import argparse
import json
import re
import sys
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

ROOT = Path(__file__).resolve().parent.parent
UA = {'User-Agent': 'ROLF-seo-report/1.0 (+https://maisonrolf.com)'}
TITLE_MAX, DESC_MAX = 60, 155
THIN_WORDS = 120          # category and guide pages: below this, little to rank with
PRODUCT_PREFIX = re.compile(r'^/(?:[a-z]{2}/)?(?:montre|bague|collier|bracelet|boucles|pendentif|watch|ring|necklace|earrings|'
                            r'pendant|uhr|ring|kette|armband|ohrringe|anhanger|reloj|anillo|collar|pulsera|pendientes|colgante|'
                            r'orologio|anello|collana|bracciale|orecchini|ciondolo|horloge|ketting|armband|oorbellen|hanger|'
                            r'ecouteurs|earphones|kopfhorer|auriculares|auricolari|oordopjes)-')


def fetch(url, method='GET', timeout=30):
    req = urllib.request.Request(url, headers=UA, method=method)

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status, r.read().decode('utf-8', 'replace') if method == 'GET' else '', dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, '', dict(e.headers or {})
    except Exception as e:  # network error
        return 0, str(e), {}


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.desc, self.robots, self.canonical = None, None, '', None
        self.hreflang, self.h1, self.links, self.jsonld = {}, 0, set(), []
        self.img_no_alt, self.words = 0, 0
        self._in, self._buf, self._skip = None, [], 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'title':
            self._in, self._buf = 'title', []
        elif tag == 'meta' and a.get('name', '').lower() == 'description':
            self.desc = a.get('content', '')
        elif tag == 'meta' and a.get('name', '').lower() == 'robots':
            self.robots = (a.get('content') or '').lower()
        elif tag == 'link' and (a.get('rel') or '').lower() == 'canonical':
            self.canonical = a.get('href')
        elif tag == 'link' and (a.get('rel') or '').lower() == 'alternate' and a.get('hreflang'):
            self.hreflang[a['hreflang']] = a.get('href')
        elif tag == 'h1':
            self.h1 += 1
        elif tag == 'a' and a.get('href'):
            self.links.add(a['href'])
        elif tag == 'img' and not (a.get('alt') or '').strip():
            self.img_no_alt += 1
        elif tag == 'script' and (a.get('type') or '') == 'application/ld+json':
            self._in, self._buf = 'jsonld', []
        if tag in ('script', 'style', 'header', 'footer', 'nav'):
            self._skip += 1

    def handle_endtag(self, tag):
        if tag == 'title' and self._in == 'title':
            self.title, self._in = ''.join(self._buf).strip(), None
        elif tag == 'script' and self._in == 'jsonld':
            self.jsonld.append(''.join(self._buf))
            self._in = None
        if tag in ('script', 'style', 'header', 'footer', 'nav') and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if self._in:
            self._buf.append(data)
        elif not self._skip:
            self.words += len(data.split())


def sitemap_urls(site):
    st, body, _ = fetch(site + '/sitemap.xml')
    if st != 200:
        return st, []
    return st, re.findall(r'<loc>([^<]+)</loc>', body)


def check_page(url):
    st, body, headers = fetch(url)
    res = {'url': url, 'status': st}
    if st != 200:
        return res
    p = Page()
    try:
        p.feed(body)
    except Exception:
        pass
    bad_json = 0
    for j in p.jsonld:
        try:
            json.loads(j)
        except ValueError:
            bad_json += 1
    res.update(title=p.title, desc=p.desc, robots=p.robots + ' ' + (headers.get('X-Robots-Tag') or '').lower(),
               canonical=p.canonical, hreflang=p.hreflang, h1=p.h1, links=sorted(p.links), jsonld=len(p.jsonld),
               bad_json=bad_json, img_no_alt=p.img_no_alt, words=p.words)
    return res


def run(site, limit=None):
    issues = defaultdict(list)   # (level, label) → [url or detail]
    rst, robots, _ = fetch(site + '/robots.txt')
    if rst != 200 or re.search(r'^Disallow:\s*/\s*$', robots, re.M):
        issues[('P0', 'robots.txt ferme le site ou ne répond pas')].append(f'statut {rst}')
    sst, urls = sitemap_urls(site)
    if sst != 200 or not urls:
        issues[('P0', 'sitemap.xml illisible')].append(f'statut {sst}')
    urls = urls[:limit] if limit else urls
    with ThreadPoolExecutor(6) as ex:
        pages = list(ex.map(check_page, urls))
    host = urlparse(site).netloc
    known = {p['url'] for p in pages}
    by_url = {p['url']: p for p in pages}
    by_title, by_desc = defaultdict(list), defaultdict(list)
    targets = Counter()
    for p in pages:
        u = p['url']
        if p['status'] != 200:
            issues[('P0', 'Page du sitemap qui ne répond pas 200')].append(f"{u} (statut {p['status']})")
            continue
        if 'noindex' in p['robots']:
            issues[('P0', 'Page du sitemap fermée à Google (noindex)')].append(u)
        if p['canonical'] and urljoin(u, p['canonical']) != u:
            issues[('P0', 'Canonical qui pointe ailleurs')].append(f"{u} → {p['canonical']}")
        if p['bad_json']:
            issues[('P0', 'Données structurées (JSON-LD) illisibles')].append(u)
        if not p['canonical']:
            issues[('P1', 'Canonical absent')].append(u)
        if not p['title']:
            issues[('P1', 'Titre absent')].append(u)
        elif len(p['title']) > TITLE_MAX and (' — ' in p['title'] or ' | ' in p['title']):   # a long product name alone: nothing to cut
            issues[('P1', f'Titre trop long (> {TITLE_MAX} caractères)')].append(f"{u} ({len(p['title'])})")
        if not p['desc']:
            issues[('P1', 'Description absente')].append(u)
        elif len(p['desc']) > DESC_MAX:
            issues[('P1', f'Description trop longue (> {DESC_MAX} caractères)')].append(f"{u} ({len(p['desc'])})")
        if p['h1'] != 1:
            issues[('P1', 'Pas exactement un titre H1')].append(f"{u} ({p['h1']})")
        if p['title']:
            by_title[p['title']].append(u)
        if p['desc']:
            by_desc[p['desc']].append(u)
        for lang, href in p['hreflang'].items():
            if lang == 'x-default' or not href or href == u:
                continue
            other = by_url.get(href)
            if other and other.get('hreflang') is not None and u not in other['hreflang'].values():
                issues[('P1', 'hreflang non réciproque')].append(f'{u} → {href}')
        for l in p['links']:
            t = urljoin(u, l).split('#')[0]
            pr = urlparse(t)
            if pr.netloc == host and pr.scheme in ('http', 'https') and not pr.query:
                targets[t] += 1
        if p['img_no_alt']:
            issues[('P2', 'Images sans texte alternatif')].append(f"{u} ({p['img_no_alt']})")
        path = urlparse(u).path
        if not PRODUCT_PREFIX.match(path) and p['words'] < THIN_WORDS:
            issues[('P2', f'Page catégorie ou guide avec peu de texte (< {THIN_WORDS} mots)')].append(f"{u} ({p['words']} mots)")
    for t, us in by_title.items():
        if len(us) > 1:
            issues[('P1', 'Même titre sur plusieurs pages')].append(f'« {t} » : ' + ', '.join(us[:4]) + (' …' if len(us) > 4 else ''))
    for d, us in by_desc.items():
        if len(us) > 1:
            issues[('P1', 'Même description sur plusieurs pages')].append(', '.join(us[:4]) + (' …' if len(us) > 4 else ''))
    unknown = [t for t in targets if t not in known and not t.endswith('/')][:300]
    with ThreadPoolExecutor(6) as ex:
        heads = list(ex.map(lambda t: (t, fetch(t, 'HEAD')[0]), unknown))
    for t, st in heads:
        if st not in (200, 301, 302, 308):
            issues[('P1', 'Lien interne vers une adresse qui ne répond pas')].append(f'{t} (statut {st})')
    stats = {'pages': len(pages), 'ok': sum(1 for p in pages if p['status'] == 200),
             'P0': sum(len(v) for (lvl, _), v in issues.items() if lvl == 'P0'),
             'P1': sum(len(v) for (lvl, _), v in issues.items() if lvl == 'P1'),
             'P2': sum(len(v) for (lvl, _), v in issues.items() if lvl == 'P2')}
    return stats, issues


def report(stats, issues, previous, site):
    today = date.today().isoformat()
    lines = [f'# Rapport SEO du {today} — {site}', '',
             f"Pages du sitemap lues : **{stats['pages']}** (répondent bien : {stats['ok']}).", '',
             '| Niveau | Problèmes | Semaine précédente |', '|---|---|---|']
    for lvl, label in (('P0', 'Critique'), ('P1', 'Important'), ('P2', 'Amélioration')):
        prev = previous.get(lvl, '—') if previous else '—'
        lines.append(f'| {lvl} {label} | {stats[lvl]} | {prev} |')
    lines += ['', 'Ce rapport lit le site comme un robot. Il ne dit **pas** quelles pages Google a réellement '
              'indexées : cela demande les données de Google Search Console.', '']
    for lvl in ('P0', 'P1', 'P2'):
        group = [(label, v) for (l, label), v in sorted(issues.items()) if l == lvl]
        if not group:
            continue
        lines.append(f'## {lvl}')
        for label, v in group:
            lines.append(f'### {label} — {len(v)}')
            lines += [f'- {x}' for x in v[:15]]
            if len(v) > 15:
                lines.append(f'- … et {len(v) - 15} autre(s)')
            lines.append('')
    if not issues:
        lines.append('Aucun problème trouvé.')
    return '\n'.join(lines) + '\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--site', default='https://maisonrolf.com')
    ap.add_argument('--out', default=str(ROOT / 'reports' / 'seo'))
    ap.add_argument('--limit', type=int)
    a = ap.parse_args()
    site = a.site.rstrip('/')
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    hist_file = out / 'history.json'
    history = json.loads(hist_file.read_text(encoding='utf-8')) if hist_file.is_file() else []
    stats, issues = run(site, a.limit)
    md = report(stats, issues, history[-1] if history else None, site)
    (out / f'{date.today().isoformat()}.md').write_text(md, encoding='utf-8')
    history = [h for h in history if h.get('date') != date.today().isoformat()]
    history.append({'date': date.today().isoformat(), **stats})
    hist_file.write_text(json.dumps(history[-104:], indent=1), encoding='utf-8')
    print(md)
    sys.exit(1 if stats['P0'] else 0)


if __name__ == '__main__':
    main()
