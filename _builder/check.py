"""Looks through the finished pages before anything is published. Stops the publishing (exit code 1) when something is wrong.
  py -X utf8 check.py --out out [--before old-status.json]"""
import argparse, collections, html, json, pathlib, re, sys, urllib.parse
H = pathlib.Path(__file__).parent; ap = argparse.ArgumentParser(); ap.add_argument('--out', default=str(H / 'out')); ap.add_argument('--config', default=str(H / 'config.json')); ap.add_argument('--before'); a = ap.parse_args()
C = json.loads(pathlib.Path(a.config).read_text('utf8')); BASE, SITE = C['base'], 'https://straighteducation.com'; ROOT = pathlib.Path(a.out); OUT = ROOT / BASE.strip('/'); bad = []; T, D = collections.defaultdict(list), collections.defaultdict(list)
files = json.loads((OUT / 'a/files.json').read_text('utf8')); pages = [f for f in files if f.endswith('.html')]; CJK = re.compile('[\u4e00-\u9fff]')
def there(u): f = ROOT / urllib.parse.unquote(u.split('#')[0].split('?')[0]).lstrip('/'); return (f / 'index.html').exists() if u.split('#')[0].split('?')[0].endswith('/') else f.exists()
one = lambda s, p: (re.search(p, s) or [None, ''])[1]; n = 0
for f in pages:
    s = (OUT / f).read_text('utf8'); e = lambda m: bad.append(f'{f}: {m}')
    if 'http-equiv="refresh"' in s: continue
    n += 1; en = f.startswith('en/'); me = SITE + BASE + '/' + f[:-10]
    if one(s, '<html lang="([^"]+)"') != ('en' if en else 'zh-CN'): e('wrong language mark')
    vis = re.sub(r'<(script|style|noscript)\b.*?</\1>', '', s, flags=re.S)
    if f not in ('index.html', 'en/index.html') and len(re.findall(r'<h1\b', vis)) != 1: e('needs exactly one main title')
    t, d = html.unescape(one(s, '<title>(.*?)</title>')), html.unescape(one(s, '<meta name="description" content="([^"]*)"')); T[t].append(f); D[d].append(f)
    if not t or not d: e('no title or Google description')
    if one(s, '<link rel="canonical" href="([^"]+)"') != me: e('wrong canonical address')
    alt = dict(re.findall(r'hreflang="([^"]+)" href="(https[^"]+)"', s)); pair = 'zh-CN' if en else 'en'
    if not there(alt.get(pair, '/none').replace(SITE, '')): e('the other language is missing')
    if ('noindex' in s) == C['live'] and not f.startswith(('test-', 'en/test-')): e('Google setting does not match config.json')
    if re.search(r'/[a-z-]*20\d\d[a-z-]*/', '/' + f): e('year in the address')
    if en and f != 'en/index.html':
        w = re.sub(r'<[^>]*lang="zh-CN"[^>]*>[^<]*<', '<', vis); w = [q for q in re.findall('[^<>]+', w) if CJK.search(q)]
        if w: e('Chinese on the English page: ' + w[0][:40])
    if '{' in re.sub(r'<[^>]+>', '', vis) and f not in ('index.html', 'en/index.html'): e('unfinished text')
    for u in set(re.findall(r'(?:href|src)="(/[^"]*)"', vis)) | {q.strip().split(' ')[0] for v in re.findall('srcset="([^"]+)"', vis) for q in v.split(',')} | {one(s, 'og:image" content="([^"]+)"').replace(SITE, '')}:
        if not there(u): e('dead link ' + u)
for m, k in ((T, 'title'), (D, 'description')):
    for v, L in m.items():
        if len(L) > 1: bad.append(f'same {k} on {", ".join(L)}: {v[:60]}')
sm = re.findall('<loc>(.*?)</loc>', (OUT / 'sitemap.xml').read_text('utf8'))
for u in sm:
    if not there(u.replace(SITE, '')) and u.rstrip('/').replace('/en', '') != SITE: bad.append('sitemap lists a page that is not there: ' + u)
st = json.loads((OUT / 'a/status.json').read_text('utf8'))
if a.before and pathlib.Path(a.before).exists():
    b = len(json.loads(pathlib.Path(a.before).read_text('utf8')).get('pages', {}))
    if b and len(st['pages']) < b * .7: bad.append(f'only {len(st["pages"])} camp pages, there were {b}. Stopped in case the camp list did not load properly.')
if not st['pages']: bad.append('no camp pages at all')
big = max(((OUT / f).stat().st_size, f) for f in files); print(f'{n} pages checked, {len(sm)} in the sitemap, {sum((OUT / f).stat().st_size for f in files) >> 20} MB, biggest file {big[1]} {big[0] >> 10} KB'); print(*(bad or ['all good']), sep='\n'); sys.exit(bool(bad))
