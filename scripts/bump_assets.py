"""Stamp a new version on the CSS/JS links of every page so browsers fetch the new files.

Usage: python scripts/bump_assets.py        (version = current date and time)
Run it whenever css/style.css or a js/ file changes, before committing.
"""
import glob
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
version = datetime.now().strftime('%Y%m%d%H%M')
pattern = re.compile(r'((?:\.\./)?(?:css/style\.css|js/(?:main|layout|account)\.js))(\?v=[\w-]+)?(")')
changed = 0
for path in glob.glob(str(ROOT / '*.html')) + glob.glob(str(ROOT / 'en' / '*.html')):
    text = Path(path).read_text(encoding='utf-8')
    new = pattern.sub(lambda m: f'{m.group(1)}?v={version}{m.group(3)}', text)
    if new != text:
        Path(path).write_text(new, encoding='utf-8')
        changed += 1
print(f'{changed} pages stamped with v={version}')
