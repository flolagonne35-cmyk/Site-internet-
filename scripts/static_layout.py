"""Header, menu, search, cart and footer written in the published HTML (_site/), not only by script.

js/layout.js inserts the shared header (« top ») before its own <script> tag and the footer where a
page calls rolfFooter(). Google reads it better when it is already in the HTML, so build_site_dir.py
writes the same HTML at the same places in every published page; js/layout.js sees the header is
there (id="header") and does not add it twice. The pages of the repository are not changed.

Templates: French and English in js/layout.js, the other languages in js/i18n-<lang>.js
(window.ROLF_LAYOUT, made by build_i18n.py). {ALT} = the same page in the other language, computed
like layout.js does (alternate link of the page, else the same file name).
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_DEC = json.JSONDecoder()
_cache = {}


def templates(lang):
    if lang in _cache:
        return _cache[lang]
    if lang in ('fr', 'en'):
        s = (ROOT / 'js' / 'layout.js').read_text(encoding='utf-8')
        i = s.index('(en ? ') + len('(en ? ')
        en, j = _DEC.raw_decode(s, i)
        fr, _ = _DEC.raw_decode(s, s.index(' : ', j) + 3)
        _cache['en'], _cache['fr'] = en, fr
        return _cache[lang]
    s = (ROOT / 'js' / f'i18n-{lang}.js').read_text(encoding='utf-8')
    i = s.index('window.ROLF_LAYOUT = ') + len('window.ROLF_LAYOUT = ')
    _cache[lang], _ = _DEC.raw_decode(s, i)
    return _cache[lang]


def alt_url(html, lang, file):
    """Same as alt() in js/layout.js: the page in French (from English) or English (from any other)."""
    to = 'en' if lang == 'fr' else 'fr'
    m = re.search(r'<link rel="alternate" hreflang="' + to + r'" href="([^"]+)"', html)
    target = m.group(1).split('?')[0].split('#')[0].split('/')[-1] if m else file
    return ('' if lang == 'fr' else '../') + ('' if to == 'fr' else to + '/') + (target or file)


def apply(html, lang, file):
    """The page with its header and footer written in; unchanged when it has no layout.js."""
    m = re.search(r'\n?<script src="(?:\.\./)?js/layout\.js[^"]*"></script>', html)
    if not m or 'id="header"' in html[:m.start()]:
        return html
    T = templates(lang)
    top = T['top'].replace('{ALT}', alt_url(html, lang, file))
    html = html[:m.start()] + '\n' + top + html[m.start():]
    html = html.replace('<script>rolfFooter()</script>', T['compact'])
    html = html.replace('<script>rolfFooter(1)</script>', T['full'])
    html = html.replace('<script>rolfFooter(true)</script>', T['full'])
    return html
