"""Tell Bing, Yandex, Seznam, Naver and Yep (IndexNow) which pages are new or changed.

Usage: python3 scripts/indexnow.py [--all]

Does nothing while the site is closed to search engines (robots.txt « Disallow: / », before launch).
After launch: sends the sitemap addresses whose <lastmod> is today (or every address with --all,
e.g. on launch day). The key is public by design: it is the file <key>.txt at the site root,
which proves the site is ours. Google does not use IndexNow (it reads sitemap.xml).
"""
import json
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEY = 'de3f55e44ccd684f7724c81ba47df02c'


def main(send_all):
    robots = (ROOT / 'robots.txt').read_text(encoding='utf-8') if (ROOT / 'robots.txt').exists() else ''
    if re.search(r'^Disallow:\s*/\s*$', robots, re.M):
        print('Site not launched yet (robots.txt blocks everything): nothing sent.')
        return
    sm = (ROOT / 'sitemap.xml').read_text(encoding='utf-8')
    today = date.today().isoformat()
    urls = [loc for block in re.findall(r'<url>.*?</url>', sm, re.S)
            for loc in re.findall(r'<loc>([^<]+)</loc>', block)
            if send_all or f'<lastmod>{today}</lastmod>' in block]
    # products waiting for their release minute (scripts/release_stage.py): their pages are « not found » until then
    import json, sys
    sys.path.insert(0, str(ROOT / 'scripts'))
    import release, release_stage
    products = json.loads((ROOT / 'data' / 'products.json').read_text(encoding='utf-8'))
    by_ref = {p['ref']: p for p in products}
    waiting = {x for refs in release_stage.pending(products, release.load_holds()).values()
               for r in refs for x in release_stage.page_paths(by_ref[r])}
    urls = [u for u in urls if re.sub(r'^https?://[^/]+', '', u) not in waiting]
    if not urls:
        print('No page changed today.')
        return
    sys.path.insert(0, str(ROOT / 'scripts'))
    from build_product_pages import BASE as root   # the site address (scripts/launch.py sets the domain)
    host = re.match(r'https?://([^/]+)', root).group(1)
    for i in range(0, len(urls), 10000):
        body = json.dumps({'host': host, 'key': KEY, 'keyLocation': root + KEY + '.txt', 'urlList': urls[i:i + 10000]}).encode()
        req = urllib.request.Request('https://api.indexnow.org/indexnow', data=body,
                                     headers={'Content-Type': 'application/json; charset=utf-8'})
        with urllib.request.urlopen(req, timeout=60) as r:
            print(f'IndexNow: {len(urls[i:i + 10000])} addresses sent → HTTP {r.status}')


if __name__ == '__main__':
    main('--all' in sys.argv)
