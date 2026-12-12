"""Manufacturer warranty by brand: 2 years on watches, 1 year on jewellery, except the brands below.

Jacques du Manoir and JDM Military watches: 5 years (Florian, 12/12/2026). The page texts are written
with « 2 years »; for these brands the words are switched to « 5 years » once the page is built.
"""
import re

FIVE_YEAR_BRANDS = {'jdm-military', 'jacques-du-manoir'}
TWO = {'fr': '2 ans', 'en': '2-year', 'de': '2 Jahre', 'es': '2 años', 'it': '2 anni', 'nl': '2 jaar'}
FIVE = {'fr': '5 ans', 'en': '5-year', 'de': '5 Jahre', 'es': '5 años', 'it': '5 anni', 'nl': '5 jaar'}
MIX = {'fr': '2 à 5 ans selon la marque', 'en': '2- to 5-year (by brand)', 'de': '2 bis 5 Jahre (je nach Marke)',
       'es': '2 a 5 años según la marca', 'it': '2-5 anni a seconda del marchio', 'nl': '2 tot 5 jaar (per merk)'}


def five_years(p):
    return p.get('type') == 'montres' and p.get('brand_slug') in FIVE_YEAR_BRANDS


def _sub(text, lang, new):
    return re.sub(r'(?<![\d.,])' + re.escape(TWO[lang]), new, text)


def product_page(html_, p, lang):
    """Every « 2 years » of a product page becomes « 5 years » for a 5-year brand."""
    return _sub(html_, lang, FIVE[lang]) if five_years(p) else html_


def for_items(text, items, lang):
    """The warranty words of a page listing several products."""
    watches = [p for p in items if p.get('type') == 'montres']
    n = sum(1 for p in watches if five_years(p))
    if not n:
        return text
    return _sub(text, lang, FIVE[lang] if n == len(watches) == len(items) else MIX[lang])
