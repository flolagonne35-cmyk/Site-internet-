"""List the visible texts of a page (to build a translation map). Usage: python3 scripts/extract_texts.py en/index.html"""
import re, sys, json, html as H
s = open(sys.argv[1], encoding='utf-8').read()
s = re.sub(r'<script(?![^>]*ld\+json)[^>]*>.*?</script>|<style.*?</style>|<svg.*?</svg>', ' ', s, flags=re.S)
out = []
for t in re.findall(r'>([^<>]+)<', s) + re.findall(r'(?:content|title|placeholder|alt|aria-label)="([^"]{4,})"', s):
    t = t.strip()
    if re.search(r'[A-Za-z]{3}', t) and not t.startswith(('http', '{', 'width=', '#')) and t not in out:
        out.append(t)
print(json.dumps(out, ensure_ascii=False, indent=0))
