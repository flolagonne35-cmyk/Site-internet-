"""Product descriptions in other languages, phrase by phrase.

English descriptions (desc_en) are lists of short phrases separated by commas
(« Women's watch, Swiss quartz movement…, Black sunray dial… »). Each distinct phrase is
translated once in data/i18n/phrases/<lang>.json; a product gets desc_<lang> only when
every phrase of its description is translated (never half English).

  python3 scripts/phrases.py export          → data/i18n/phrases_en.json (all phrases, most used first)
  python3 scripts/phrases.py todo de 400     → prints the next 400 untranslated phrases (JSON)
  python3 scripts/phrases.py apply           → writes desc_<lang> into data/products.json
"""
import json
import re, re, sys, collections
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
PRODUCTS = ROOT / 'data' / 'products.json'
SPLIT = re.compile(r',\s*(?![^()]*\))')


def phrases(text):
    return [p.strip() for p in SPLIT.split(text or '') if p.strip()]


def export():
    d = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    c = collections.Counter(ph for p in d if not p.get('retired') for ph in phrases(p.get('desc_en')))
    out = [k for k, _ in c.most_common()]
    (ROOT / 'data' / 'i18n' / 'phrases_en.json').write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding='utf-8')
    return out


def table(lang):
    f = ROOT / 'data' / 'i18n' / 'phrases' / f'{lang}.json'
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}


def todo(lang, n):
    t = table(lang)
    print(json.dumps([p for p in export() if p not in t][:n], ensure_ascii=False, indent=0))


def apply():
    d = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    langs = [f.stem for f in (ROOT / 'data' / 'i18n' / 'phrases').glob('*.json')]
    for lang in langs:
        t = table(lang)
        done = 0
        for p in d:
            ph = phrases(p.get('desc_en'))
            if ph and all(x in t for x in ph):
                p['desc_' + lang] = ', '.join(t[x] for x in ph)
                done += 1
            else:
                p.pop('desc_' + lang, None)
        print(f'{lang}: {done} products with a full description')
    # Names: data/i18n/names/<lang>.json translates the words of name_en (type, stones…), longest first
    for f in (ROOT / 'data' / 'i18n' / 'names').glob('*.json'):
        lang, words = f.stem, json.loads(f.read_text(encoding='utf-8'))
        pat = re.compile(r'\b(' + '|'.join(re.escape(w) for w in sorted(words, key=len, reverse=True)) + r')\b')
        named = 0
        for p in d:
            if p.get('type') == 'montres':  # watch model names (Pearl, Diamond, Triple…) stay as the brand wrote them
                p.pop('name_' + lang, None)
                continue
            en = p.get('name_en') or p['name']
            tr = pat.sub(lambda m: words[m.group(1)], en)
            if tr != en:
                p['name_' + lang] = tr
                named += 1
            else:
                p.pop('name_' + lang, None)
        print(f'{lang}: {named} translated names')
    PRODUCTS.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'export': print(len(export()), 'phrases')
    elif cmd == 'todo': todo(sys.argv[2], int(sys.argv[3]))
    elif cmd == 'apply': apply()
