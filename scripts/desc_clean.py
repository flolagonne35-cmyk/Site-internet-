"""Supplier descriptions cut off in the source catalogue end with « … » (e.g. « Boitier en acier
inoxydable… »). The site never shows a cut sentence: the dots and the unfinished end are removed.
Used by scripts/sync_sheet.py on every sync (all languages), so a cut text never comes back."""
import re

KEYS = ('desc', 'desc_en', 'desc_de', 'desc_es', 'desc_it', 'desc_nl')
# words a cut sentence often ends on (« … alliant », « … de », « … dont »)
DANGLING = {'de', 'du', 'des', 'et', 'à', 'a', 'au', 'aux', 'en', 'avec', 'dont', 'pour', 'par', 'sur', 'votre', 'vos',
            'le', 'la', 'les', 'un', 'une', 'alliant', 'and', 'with', 'of', 'the', 'a', 'to', 'for', 'und', 'mit', 'der',
            'die', 'das', 'y', 'con', 'el', 'los', 'e', 'di', 'il', 'en', 'met', 'het', 'van', 'een'}
AVAILABLE = re.compile(r',?\s*(Disponible|Available|Erhältlich|Verfügbar|Disponibles?|Disponibile|Beschikbaar)\b.*$', re.I)


def clean(text):
    t = (text or '').rstrip()
    if not t.endswith(('…', '...')):
        return text
    t = t.rstrip('.… ').rstrip()
    t = AVAILABLE.sub('', t).rstrip(' ,;:')          # « Disponible : 40, 42,5… » → sizes are in the size selector
    # prose: keep up to the last complete sentence
    if '. ' in t and not t.endswith('.'):
        head = t[:t.rfind('. ') + 1]
        if len(head) >= 40:
            return head
    words = t.split()
    while words and words[-1].lower().strip(',;:') in DANGLING:
        words.pop()
    return ' '.join(words).rstrip(' ,;:')


def clean_products(products):
    """Cleans every description in place; returns how many texts were fixed."""
    n = 0
    for p in products:
        for k in KEYS:
            if p.get(k):
                c = clean(p[k])
                if c != p[k]:
                    p[k] = c
                    n += 1
    return n
