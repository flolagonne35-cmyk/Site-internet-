"""Launch day: open the site to search engines on its own domain — one command.

Usage:  python3 scripts/launch.py https://maisonrolf.com        (dry run: shows what would change)
        python3 scripts/launch.py https://maisonrolf.com --apply
        python3 scripts/launch.py https://maisonrolf.com --apply --addresses-only
            (step 1 only: every address on the domain, the site stays closed to search engines)

  1. replaces the GitHub Pages address by the domain everywhere (pages, sitemap,
     product page builder, Supabase functions defaults);
  2. removes « noindex, nofollow » from every public page (private pages keep it:
     registre.html, commande-confirmee.html, fidelite.html, product.html?ref=…);
  3. writes robots.txt allowing everything, with the sitemap address;
  4. writes CNAME (GitHub Pages custom domain).
Then: commit, push, and follow docs/LANCEMENT.md.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OLD = 'https://flolagonne35-cmyk.github.io/Site-internet-/'
# Pages kept out of search engines. Legal notice and terms: required and reachable from every page's
# footer, but not shown in Google results (they carry the owner's name and address).
PRIVATE = {'registre.html', 'commande-confirmee.html', 'fidelite.html', 'product.html', '404.html',
           'mentions-legales.html', 'cgv.html'}
NOINDEX = re.compile(r'\s*<meta name="robots" content="noindex, nofollow" />')


def main(domain, apply, addresses_only=False):
    if not re.fullmatch(r'https://[a-z0-9.-]+\.[a-z]{2,}', domain):
        sys.exit('Domain must look like https://maisonrolf.com (no trailing slash).')
    new = domain + '/'
    changed = opened = 0
    files = list(ROOT.glob('*.html')) + [f for d in ('en', 'de', 'es', 'it', 'nl') for f in ROOT.glob(d + '/*.html')] + [
            ROOT / 'sitemap.xml', ROOT / 'robots.txt',
            ROOT / 'scripts' / 'build_product_pages.py', ROOT / 'scripts' / 'build_category_pages.py', ROOT / 'scripts' / 'translate_pages.py', ROOT / 'scripts' / 'build_feeds.py',
            *ROOT.glob('feeds/*.xml'),
            ROOT / 'supabase' / 'functions' / 'registre' / 'index.ts', ROOT / 'supabase' / 'functions' / 'create-checkout' / 'index.ts',
            ROOT / 'supabase' / 'functions' / 'stripe-webhook' / 'index.ts']
    for f in files:
        if not f.exists():
            continue
        s = f.read_text(encoding='utf-8')
        t = s.replace(OLD, new).replace(OLD.rstrip('/'), domain)
        if f.suffix == '.html' and f.name not in PRIVATE and not addresses_only:
            t2 = NOINDEX.sub('', t)
            opened += t2 != t
            t = t2
        if t != s:
            changed += 1
            if apply:
                f.write_text(t, encoding='utf-8')
    robots = f'User-agent: *\nAllow: /\nDisallow: /registre.html\nDisallow: /commande-confirmee.html\n\nSitemap: {new}sitemap.xml\n'
    host = domain.split('://', 1)[1]
    if apply and addresses_only:
        print(f'Applied: {changed} files with the new address. Still closed to search engines (noindex + robots.txt).')
        return
    if apply:
        (ROOT / 'robots.txt').write_text(robots, encoding='utf-8')
        (ROOT / 'CNAME').write_text(host + '\n', encoding='utf-8')
        import site_verification
        site_verification.main()
    print(f"{'Applied' if apply else 'Dry run'}: {changed} files with the new address, {opened} pages opened to search engines, "
          f"robots.txt + CNAME ({host}).")
    if not apply:
        print('Nothing written. Add --apply to do it.')
    else:
        print('Next: commit + push, wait for the site to be online, then run: python3 scripts/indexnow.py --all')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1].rstrip('/'), '--apply' in sys.argv[2:], '--addresses-only' in sys.argv[2:])
