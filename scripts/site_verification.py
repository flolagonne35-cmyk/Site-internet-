"""Put the site-verification meta tags of data/site_verification.json in index.html.

Usage: python3 scripts/site_verification.py
Only the non-empty codes are written, between <!-- verification --> markers, so it can
be run again whenever a code is added or changed (also run by scripts/launch.py --apply).
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BLOCK = re.compile(r'\n?\s*<!-- verification -->.*?<!-- /verification -->', re.S)
CODE = re.compile(r'[A-Za-z0-9_\-=.:]{4,200}')


def main():
    codes = json.loads((ROOT / 'data' / 'site_verification.json').read_text(encoding='utf-8'))
    tags = []
    for name, value in codes.items():
        value = (value or '').strip()
        if name.startswith('_') or not value:
            continue
        if not CODE.fullmatch(value):
            raise SystemExit(f'{name}: paste only the code (the content="…" value), not the whole tag.')
        tags.append(f'  <meta name="{name}" content="{html.escape(value)}" />')
    page = ROOT / 'index.html'
    s = BLOCK.sub('', page.read_text(encoding='utf-8'))
    if tags:
        s = s.replace('</title>', '</title>\n  <!-- verification -->\n' + '\n'.join(tags) + '\n  <!-- /verification -->', 1)
    page.write_text(s, encoding='utf-8')
    print(f'{len(tags)} verification code(s) in index.html')


if __name__ == '__main__':
    main()
