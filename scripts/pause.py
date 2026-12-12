"""Brands on pause (data/paused_brands.json): hidden everywhere until a date, data kept.

is_paused(p) is used by every « is this product on sale » rule of the build scripts.
write_state() writes data/catalog_pause.json, read by the site (js/main.js) and by the payment
function (supabase/functions/create-checkout): the pause starts and ends for all of them at the
same rebuild, so the site never links to a page that is not built yet.
"""
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
CONF = ROOT / 'data' / 'paused_brands.json'
STATE = ROOT / 'data' / 'catalog_pause.json'


def paused_brands(today=None):
    try:
        c = json.loads(CONF.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return set()
    today = today or datetime.now(ZoneInfo('Europe/Paris')).date().isoformat()
    return set(c.get('brands') or []) if today < str(c.get('until') or '') else set()


PAUSED = paused_brands()


def is_paused(p):
    return p.get('brand_slug') in PAUSED


def write_state(pages=None):
    """pages: category pages that exist only without the pause (written by build_category_pages)."""
    c = json.loads(CONF.read_text(encoding='utf-8')) if CONF.exists() else {}
    if pages is None and STATE.exists():
        pages = json.loads(STATE.read_text(encoding='utf-8')).get('pages') or []
    state = {'brands': sorted(PAUSED), 'until': c.get('until') if PAUSED else None,
             'pages': sorted(pages or []) if PAUSED else []}
    text = json.dumps(state, ensure_ascii=False) + '\n'
    if not STATE.exists() or STATE.read_text(encoding='utf-8') != text:
        STATE.write_text(text, encoding='utf-8')
    return state


def site_launched():
    """True once scripts/launch.py has opened the site to search engines (index.html indexable).
    Generated pages then drop the « noindex » of their template (product.html stays private)."""
    import re
    return not re.search(r'<meta name="robots" content="noindex', (ROOT / 'index.html').read_text(encoding='utf-8'))


def open_if_launched(html_):
    """Removes « noindex, nofollow » from a generated page once the site is launched."""
    import re
    # Launched: the page opens to search engines, with large image previews allowed (Discover, Images)
    return re.sub(r'<meta name="robots" content="noindex, nofollow" />', '<meta name="robots" content="max-image-preview:large" />', html_, count=1) if site_launched() else html_


# Pages never listed in sitemap.xml (they stay out of search engines, see scripts/launch.py PRIVATE)
PRIVATE_PAGES = ('registre.html', 'commande-confirmee.html', 'product.html', '404.html')
# CGV, mentions légales et Fidélité : ouvertes à Google le 12/12/2026 (demande de Florian)


def is_private_url(block):
    """True for a sitemap <url> block whose address is a private page (any language)."""
    import re
    m = re.search(r'<loc>[^<]*/([^/<]+)</loc>', block)
    return bool(m) and m.group(1) in PRIVATE_PAGES
