"""Rule 3 — daily check of the live site (run every morning by .github/workflows/monitor.yml).

Only reads public addresses, like a visitor: nothing is bought or changed. If one check fails,
the GitHub run fails and GitHub sends an email to the owner of the repository.

  1. home, watches page and one product page answer (200) with their content;
  2. the catalogue (data/products.json) loads and has products on sale;
  3. the brand-pause file loads (data/catalog_pause.json);
  4. http → https and www → maisonrolf.com redirect (301);
  5. the payment function accepts a real watch in stock (« validateOnly »: no payment created);
  6. the security certificate is valid for at least 14 more days.

Usage: python3 scripts/monitor.py [--site https://maisonrolf.com]
"""
import datetime
import json
import os
import socket
import ssl
import sys
import urllib.error
import urllib.request

SITE = 'https://maisonrolf.com'
CHECKOUT = 'https://yuyfurkzeomniwynfjyj.supabase.co/functions/v1/create-checkout'
UA = {'User-Agent': 'ROLF-monitor/1.0'}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def get(url, follow=True, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers={**UA, **(headers or {})})
    opener = urllib.request.build_opener() if follow else urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(req, timeout=30) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


def main(argv):
    site = argv[argv.index('--site') + 1].rstrip('/') if '--site' in argv else SITE
    host = site.split('://', 1)[1]
    results = []

    def check(name, ok, detail=''):
        results.append((bool(ok), name, detail))

    def safe(name, fn):
        try:
            fn()
        except Exception as e:      # network error, bad JSON… = the check fails
            check(name, False, f'{type(e).__name__}: {e}')

    products = []

    def pages():
        for path, needle in (('/', b'ROLF'), ('/montres.html', b'productsGrid')):
            st, _, body = get(site + path + '?monitor=1')
            check(f'Page {path} répond', st == 200 and needle in body, f'HTTP {st}')

    def catalogue():
        st, _, body = get(site + '/data/products.json?monitor=1')
        data = json.loads(body)
        products.extend(data)
        pause = set()
        st2, _, b2 = get(site + '/data/catalog_pause.json?monitor=1')
        try:
            pause = set(json.loads(b2).get('brands') or [])
            check('Fichier de pause des marques lisible', st2 == 200)
        except ValueError:
            check('Fichier de pause des marques lisible', False, f'HTTP {st2}, pas du JSON')
        on_sale = [p for p in data if not p.get('retired') and p.get('img')
                   and (p.get('availability') or 'in') != 'out' and p.get('brand_slug') not in pause]
        check('Catalogue chargé avec des produits en vente', st == 200 and len(on_sale) >= 100, f'{len(on_sale)} en vente')
        watch = next((p for p in on_sale if p.get('type') == 'montres' and (p.get('availability') or 'in') == 'in' and p.get('slug')), None)
        if not watch:
            check('Une montre en stock trouvée', False)
            return
        st3, _, body3 = get(f"{site}/{watch['slug']}.html?monitor=1")
        check(f"Fiche produit {watch['slug']}.html répond", st3 == 200 and watch['ref'].encode() in body3, f'HTTP {st3}')
        payload = json.dumps({'items': [{'ref': watch['ref'], 'qty': 1}], 'zone': 'FR', 'lang': 'fr', 'validateOnly': True}).encode()
        st4, _, body4 = get(CHECKOUT, data=payload, headers={'Content-Type': 'application/json', 'Origin': SITE})
        try:
            ok4 = st4 == 200 and json.loads(body4).get('ok') is True
        except ValueError:
            ok4 = False
        check('Le paiement accepte une montre en stock (aucun paiement créé)', ok4, f'HTTP {st4} {body4[:120]!r}')

    def redirects():
        for url, want in ((f'http://{host}/', f'https://{host}/'), (f'https://www.{host}/', f'https://{host}/')):
            st, h, _ = get(url, follow=False)
            loc = (h.get('Location') or '') if h else ''
            check(f'Redirection {url} → {want}', st in (301, 308) and loc.startswith(want), f'HTTP {st} → {loc}')

    def certificate():
        ctx = ssl.create_default_context()
        with socket.create_connection((host, 443), timeout=20) as s, ctx.wrap_socket(s, server_hostname=host) as t:
            end = datetime.datetime.strptime(t.getpeercert()['notAfter'], '%b %d %H:%M:%S %Y %Z')
        days = (end - datetime.datetime.utcnow()).days
        check('Certificat HTTPS valable encore 14 jours au moins', days >= 14, f'{days} jours')

    safe('Pages principales', pages)
    safe('Catalogue et paiement', catalogue)
    safe('Redirections', redirects)
    safe('Certificat HTTPS', certificate)

    bad = [r for r in results if not r[0]]
    lines = [f"{'OK ' if ok else 'KO '} {name}" + (f' — {d}' if d and not ok else '') for ok, name, d in results]
    print('\n'.join(lines))
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as fh:
            fh.write(('## ⚠️ Problème sur maisonrolf.com\n\n' if bad else '## maisonrolf.com : tout va bien\n\n')
                     + '\n'.join(f'- {l}' for l in lines) + '\n')
    print(f"\n{len(results) - len(bad)}/{len(results)} vérifications OK")
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
