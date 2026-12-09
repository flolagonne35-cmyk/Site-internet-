"""Customer reviews → the static site (stars on cards, product pages and for Google).

Usage: python3 scripts/fetch_reviews.py   (before build_product_pages.py, in the sync workflows)

Reads the public reviews table of Supabase (supabase/schema.sql: reviews are publicly
readable, the key below is the public one made for browsers) and writes:
  - data/reviews.json: per product, the average, the number of reviews and the 5 latest
    (rating, text, first name shown, date) — written in the product page for Google;
  - data/products.json: "rating": [average, count] on each reviewed product — cards.
If Supabase cannot be reached, nothing changes (the previous reviews stay on the site).
"""
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRODUCTS = ROOT / 'data' / 'products.json'
OUT = ROOT / 'data' / 'reviews.json'
URL = 'https://yuyfurkzeomniwynfjyj.supabase.co/rest/v1/reviews'
KEY = 'sb_publishable_tLP59OmTBrU7nK-_aF4QXQ_HuPA3laN'   # public key (same as js/account.js)
LATEST = 5


def fetch():
    q = '?select=product_ref,rating,body,created_at,profiles(display_name)&order=created_at.desc&limit=10000'
    req = urllib.request.Request(URL + q, headers={'apikey': KEY, 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode('utf-8'))


def main():
    try:
        rows = fetch()
    except Exception as e:  # noqa: BLE001 — network / Supabase down: keep the current reviews
        print(f'Reviews: Supabase unreachable ({type(e).__name__}) — reviews unchanged.')
        return
    per = {}
    for r in rows:
        ref = str(r.get('product_ref') or '')
        rating = r.get('rating')
        if not ref or not isinstance(rating, int) or not 1 <= rating <= 5:
            continue
        e = per.setdefault(ref, {'sum': 0, 'n': 0, 'items': []})
        e['sum'] += rating
        e['n'] += 1
        if len(e['items']) < LATEST:
            name = ((r.get('profiles') or {}).get('display_name') or '').strip() or 'Client ROLF'
            e['items'].append({'r': rating, 'b': (r.get('body') or '').strip()[:2000], 'a': name[:40], 'd': (r.get('created_at') or '')[:10]})
    out = {ref: {'avg': round(e['sum'] / e['n'], 2), 'n': e['n'], 'items': e['items']} for ref, e in sorted(per.items())}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding='utf-8')

    products = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    changed = 0
    for p in products:
        want = [out[p['ref']]['avg'], out[p['ref']]['n']] if p['ref'] in out else None
        if p.get('rating') != want:
            changed += 1
            if want:
                p['rating'] = want
            else:
                p.pop('rating', None)
    if changed:
        PRODUCTS.write_text(json.dumps(products, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'Reviews: {len(rows)} reviews on {len(out)} products ({changed} products updated).')


if __name__ == '__main__':
    sys.exit(main())
