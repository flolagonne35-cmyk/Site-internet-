"""Titles and descriptions that fit in Google's results (about 60 and 155 characters).

Never cut in the middle of a word or with « … »: the least useful end clauses are removed first
(« retours 30 jours », « livraison offerte… »), the name, the price and the brand are kept."""
import re

TITLE_MAX = 60
DESC_MAX = 155


def fit_desc(text, limit=DESC_MAX):
    t = (text or '').strip()
    while len(t) > limit:
        body = t.rstrip('.').rstrip()
        cut = max(body.rfind(', '), body.rfind('. '), body.rfind(' — '), body.rfind(' : '))
        if cut <= 40:
            break
        t = body[:cut].rstrip(' ,;:—') + '.'
    return t


def fit_title(candidates, limit=TITLE_MAX):
    """The first candidate that fits, else the shortest one."""
    cands = [c for c in candidates if c]
    for c in cands:
        if len(c) <= limit:
            return c
    return min(cands, key=len)
