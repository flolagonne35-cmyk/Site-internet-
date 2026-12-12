"""Shared helpers for sitemap.xml (written by build_product_pages.py, then build_category_pages.py).

Each <url> block carries a short fingerprint of what the page shows (« <!-- product h=1a2b3c4d --> »).
<lastmod> only moves to today when that fingerprint changes (price, stock, text, photos): Google
ignores a date that changes every day for nothing, and IndexNow only receives the pages that changed.
"""
import hashlib
import json
import re
from datetime import date

IMAGE_NS = 'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'
HEAD = ('<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n'
        '        xmlns:xhtml="http://www.w3.org/1999/xhtml"\n'
        f'        {IMAGE_NS}>\n')


def fingerprint(*parts):
    return hashlib.md5(json.dumps(parts, ensure_ascii=False, sort_keys=True, default=str).encode()).hexdigest()[:8]


def old_dates(xml):
    """{address: (fingerprint or None, lastmod)} read from the current sitemap."""
    out = {}
    for b in re.findall(r'<url>.*?</url>', xml or '', flags=re.S):
        loc = re.search(r'<loc>([^<]+)</loc>', b)
        lm = re.search(r'<lastmod>([^<]+)</lastmod>', b)
        h = re.search(r'<!-- \w+ h=([0-9a-f]{8}) -->', b)
        if loc:
            out[loc.group(1)] = (h.group(1) if h else None, lm.group(1) if lm else None)
    return out


def lastmod(loc, h, olds, today=None):
    """Keep the previous date while the page shows the same thing; today when it changed or is new."""
    today = today or date.today().isoformat()
    old_h, old_lm = olds.get(loc, (None, None))
    if old_lm and (old_h == h or old_h is None):   # no fingerprint yet (older sitemap): date kept as it was
        return old_lm
    return today


def image_tags(urls):
    return ''.join(f'    <image:image><image:loc>{u}</image:loc></image:image>\n' for u in urls)
