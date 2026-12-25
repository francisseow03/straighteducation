"""Turns the camp list into finished pages: every camp, city, type and guide, in Chinese (/...) and English (/en/...), the homepage and sitemap.xml.
  py -X utf8 build.py --feed data/feed.json --out out            review copy, hidden from Google
  py -X utf8 build.py --feed https://... --out <website folder>   what the website robot runs; config.json says where the pages go
It only writes files. It never uploads anything."""
import argparse, base64, datetime, hashlib, html, io, json, math, pathlib, re, shutil, sys, urllib.parse, urllib.request
from PIL import Image, ImageOps
H = pathlib.Path(__file__).parent; sys.path.insert(0, str(H))
from content import CITIES, TYPES, GUIDES
from upscale import Upscaler, VERSION
ap = argparse.ArgumentParser(); ap.add_argument('--feed', default=str(H / 'data/feed.json')); ap.add_argument('--out', default=str(H / 'out')); ap.add_argument('--config', default=str(H / 'config.json')); ap.add_argument('--tests', action='store_true'); ap.add_argument('--today'); A_ = ap.parse_args()
CF = json.loads(pathlib.Path(A_.config).read_text('utf8')); BASE, LIVE, SITE = CF['base'], CF['live'], 'https://straighteducation.com'
OUT = pathlib.Path(A_.out) / BASE.strip('/'); E = html.escape
TODAY = A_.today or (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=8)).date().isoformat()  # Malaysia time
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'}
def get(url):
    for i in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40).read()
        except Exception as e: err = e
    raise SystemExit(f'could not fetch {url.split("?")[0]}: {err}')
feed = json.loads(get(A_.feed) if A_.feed.startswith('http') else pathlib.Path(A_.feed).read_bytes())
CN = {'清迈': 'Chiang Mai', '曼谷': 'Bangkok', '普吉岛': 'Phuket', '吉隆坡': 'Kuala Lumpur', '槟城': 'Penang', '新山': 'Johor Bahru', '马来西亚': 'Malaysia', '新加坡': 'Singapore', '巴厘岛': 'Bali', '香港': 'Hong Kong', '伦敦': 'London', '线上': 'Online'}
CN.update({c['page']['city']: c['page']['city_en'] for c in feed['camps'] if (c.get('page') or {}).get('city_en') and c['page']['city'] not in CN})
MO = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
CSS, JS = (H / 't.css').read_text('utf8'), (H / 't.js').read_text('utf8'); V = hashlib.md5((CSS + JS).encode()).hexdigest()[:6]; used, done, skipped, warn, made = set(), [], [], [], set()
# ---------- one camp from the admin -> one camp for the pages ----------
clean = lambda s, z: re.sub(r'\s*·\s*', '，' if z else ', ', (s or '').strip())
OLD = re.compile(r'早鸟|early.bird|优惠|discount', re.I); REFUND = re.compile(r'退|取消|refund|cancel', re.I)
lines = lambda s: [q.strip() for q in (s or '').split('\n') if q.strip()]
num = lambda v: None if v in (None, '') else float(v)
def split_list(s, z): return lines(s) if '\n' in (s or '') else [s] if re.search('[：:；;]', s or '') else [q.strip() for q in re.split('、' if z else r', (?![^(]*\))', s or '') if q.strip()]
def tables(s):  # "# title", then rows with | between the cells; the first row is the heading
    o = []
    for b in re.split(r'\n\s*(?=#)', '\n' + (s or '').strip()):
        L = lines(b)
        if not L: continue
        cap = L.pop(0).lstrip('# ') if L[0].startswith('#') else ''; r = [[c.strip() for c in q.split('|')] for q in L]
        if len(r) > 1 and max(map(len, r)) > 1: o.append(dict(cap=cap, head=r[0], rows=r[1:]))
        elif r: o.append(dict(cap=cap, list=[' '.join(q) for q in r]))
    return o
def questions(s): return [(L[0], ' '.join(L[1:])) for L in map(lines, re.split(r'\n\s*\n', (s or '').strip())) if len(L) > 1]
def agetext(lo, hi, z): f = lambda v: f'{v:g}'; return (f'{f(lo)} 岁以上' if z else f'Ages {f(lo)} and up') if hi in (None, 99) else (f'{f(lo)}–{f(hi)} 岁' if z else f'Ages {f(lo)}–{f(hi)}')
def load(c, n):
    p = c.get('page') or {}; e = c.get('en') or {}; lo, hi = num(p.get('age_min')), num(p.get('age_max')); hi = 99 if lo is not None and hi is None else hi
    r = dict(n=n, id=c['id'], c=p.get('city', ''), t=p.get('type') or 'winter', lo=lo, hi=hi, s=c.get('start_date'), e=c.get('end_date'), status=c.get('status'), slug=(p.get('slug') or '').strip(), old=p.get('old_slugs') or [], checked=p.get('checked') or '', photo=p.get('photo') or '', focus=p.get('focus') or '50% 50%', photos=(p.get('photos') or [])[:4], addr=p.get('address') or '')
    a, b = c.get('highlights') or [], e.get('highlights') or []; hl = [[], []]
    keep_ = [not (OLD.search(q) or (len(a) == len(b) and OLD.search(b[i]))) for i, q in enumerate(a)] if a else []
    f = {k: [] for k in ('name', 'price', 'age', 'lead', 'hours', 'form', 'area', 'suits', 'schedule', 'hl', 'inc', 'exc', 'fees', 'refund', 'faq')}
    m = re.search(r'¥\s*[\d,]+', c.get('service_fee') or ''); fee = [m[0], m[0]] if m else ['免费', 'Free'] if '免费' in (c.get('service_fee') or '') else ['', '']
    for i, (x_, o) in enumerate(((p.get('zh') or {}, c), (p.get('en') or {}, e))):
        z_ = i == 0; ref = lines(x_.get('refund')); H_ = a if z_ else b; ok = keep_ if len(a) == len(b) else [not OLD.search(q) for q in H_]
        f['name'].append((x_.get('name') or re.split(r'\s*·\s*', o.get('title') or '')[0]).strip()); f['price'].append(clean(x_.get('price') or o.get('price'), z_)); f['age'].append((x_.get('age') if lo is None or not re.search('请问|Ask us', x_.get('age') or '') else '') or (agetext(lo, hi, z_) if lo is not None else clean(o.get('ages'), z_)))
        fm = clean(o.get('format'), z_); fm = '' if OLD.search(fm) else fm; f['form'].append(fm); f['lead'].append((x_.get('lead') or '').strip()); f['hours'].append((x_.get('hours') or '').strip()); f['area'].append((x_.get('area') or clean(o.get('location'), z_)).strip())
        f['suits'].append(lines(x_.get('suits'))); f['schedule'].append(tables(x_.get('schedule'))); f['refund'].append(ref); f['faq'].append(questions(x_.get('faq')))
        f['hl'].append([clean(q, z_) for q, k in zip(H_, ok) if k and not (ref and REFUND.search(q))][:6])
        f['inc'].append(split_list(x_.get('inc') or clean(o.get('includes'), z_), z_)); f['exc'].append(split_list(x_.get('exc') or clean(o.get('excludes'), z_), z_))
        f['fees'].append([[q.strip() for q in l.split('|')][:2] for l in lines(x_.get('fees')) if '|' in l] or [[('价格', 'Price')[i], f['price'][i]]] + ([[('我们的报名费，一次', 'Our booking fee, once')[i], fee[i]]] if fee[i] else []))
    ask = []  # what we do not know yet: the page says 'contact us' there
    if not r['s'] and r['t'] != 'stay': ask.append('dates')
    if not all(f['age']) or '请问' in f['age'][0]: ask.append('ages'); f['age'] = ['年龄请问我们', 'Ask us about ages']
    if not all(re.search(r'\d', q) for q in f['price']) or re.search('[\u4e00-\u9fff]', f['price'][1]): ask.append('price'); f['price'] = ['价格请问我们', 'Ask us for the price']; f['fees'] = [[q for q in v if re.search(r'\d|免费|Free', q[1])] for v in f['fees']]
    return r | f | dict(where=f['area'], fee=fee, ask=ask)
_l = sorted(feed['camps'], key=lambda c: (c.get('sort') or 0, c['id'])); _s = [c.get('sort') or 0 for c in _l]
rows = {n: load(c, n) for i, c in enumerate(_l) for n in [_s[i] if _s[i] > 0 and _s.count(_s[i]) == 1 else 10000 + i]}  # keeps its number, so a shared link stays right
BY = {c['slug']: n for n, c in rows.items() if c['slug']}
# ---------- which camps may have a page ----------
WHY = dict(slug='页面地址', city='城市', name='名称（中文和英文）', same='页面地址和别的营重复')
def missing(n):
    c = rows[n]; m = []
    if not re.fullmatch(r'[a-z0-9]+(-[a-z0-9]+)*', c['slug']) or re.search(r'20\d\d', c['slug']): m.append('slug')
    elif BY[c['slug']] != n: m.append('same')
    if c['c'] not in CN: m.append('city')
    if not all(c['name']) or re.search('[\u4e00-\u9fff]', c['name'][1]): m.append('name')
    return m
PAGES = {}
for n in rows:
    m = missing(n)
    if m: skipped.append(dict(id=rows[n]['id'], name=rows[n]['name'][0], missing=m))
    else: PAGES[n] = rows[n]
# ---------- words, dates, links ----------
z = True
t = lambda p: p if isinstance(p, str) else p[0 if z else 1]
x = lambda p: E(t(p)).replace('’', '&#39;') if z else E(t(p)).translate({8217: '&#39;', 8220: '&quot;', 8221: '&quot;'})
u = lambda path, en=None: BASE + ('/en' if (not z if en is None else en) else '') + path
camp_url = lambda n: u(f'/camps/{PAGES[n]["slug"]}/') if n in PAGES else u('/') + f'#camp-{n}'
wa = lambda a, b: 'https://wa.me/601143904896?text=' + urllib.parse.quote(a if z else b)
def day(s, y=False):
    Y, m, d = map(int, s.split('-')); return (f'{Y} 年 ' if y else '') + f'{m} 月 {d} 日' if z else f'{d} {MO[m-1]}' + (f' {Y}' if y else '')
def when(c, y=False):
    if not c['s']: return t(('任何一周', 'Any week')) if c['t'] == 'stay' else t(('日期请问我们', 'Ask us for dates'))
    if c['s'] <= TODAY and c['e']: return t(('现在到 ', 'Now to ')) + day(c['e'], y)
    if not c['e']: return day(c['s'], y) + '起' if z else 'From ' + day(c['s'], y)
    return f"{day(c['s'], y)}到 {day(c['e'])}" if z else f"{day(c['s'])} to {day(c['e'], y)}"
month = lambda s: f'{s[:4]} 年 {int(s[5:7])} 月' if z else f'{MO[int(s[5:7])-1]} {s[:4]}'
# ---------- pictures ----------
def put(rel, data):  # write only what changed, and remember every file that belongs to us
    f = OUT / rel; assert f.resolve().is_relative_to(OUT.resolve()), rel; made.add(rel); data = data.encode('utf8') if isinstance(data, str) else data
    if not f.exists() or f.read_bytes() != data: f.parent.mkdir(parents=True, exist_ok=True); f.write_bytes(data)
size, orig, bad, MS = {}, {}, set(), {}; IMG = json.loads((OUT / 'a/img/sizes.json').read_text('utf8')) if (OUT / 'a/img/sizes.json').exists() else {}
UP = Upscaler(CF.get('photos')); UPV = VERSION + hashlib.md5(json.dumps({a: b for a, b in UP.c.items() if a != 'minutes'}, sort_keys=True).encode()).hexdigest()[:5]
def key(k): return hashlib.md5(k.encode()).hexdigest()[:12] if k.startswith('https://') else k
def master(k):  # the photo at full size, made bigger and sharper with AI when it was too small: (photo, original size, finished?)
    if k in MS: return MS[k]
    raw = get(k) if k.startswith('https://') else (H / 'photos' / f'{k}.jpg').read_bytes(); im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGB'); c = H / '.cache' / f'{hashlib.md5(raw).hexdigest()}-{UPV}.webp'  # .cache is only on the computer where the pages are designed
    r = Image.open(c).convert('RGB') if c.exists() else UP.better(im)
    if c.parent.is_dir() and not c.exists() and r and r is not im and r.size != im.size: r.save(c, 'WEBP', quality=96)
    if len(MS) > 2: MS.pop(next(iter(MS)))
    MS[k] = (r or im, im.size, r is not None); return MS[k]
def prep(k):  # a photo from the photos folder, or one uploaded in the admin (a web address)
    q = key(k)
    if q in size or k in bad: return q
    D_ = OUT / 'a/img'
    if q in IMG and IMG[q][3:4] == [UPV] and all((D_ / f'{q}-{w}.webp').exists() for w in IMG[q][2]): size[q], orig[q] = IMG[q][:3], IMG[q][4]
    else:
        try: im, o, ok = master(k)
        except (OSError, SystemExit, ValueError) as e: bad.add(k); warn.append(f'photo could not be used: {k[:90]}'); return q
        ws = [w for w in (240, 640, 1200, 2000) if w <= 640 or im.width > w * .6]; D_.mkdir(parents=True, exist_ok=True)
        for f in [*D_.glob(f'{q}-c*.webp'), *(f for f in (OUT / 'a/share').glob(f'{q}-*.jpg') if re.fullmatch(re.escape(q) + r'-\d+-\d+', f.stem))]: f.unlink()  # cut from the older version of this photo
        for w in ws: j = im.copy(); j.thumbnail((w, w * 3), Image.LANCZOS); j.save(D_ / f'{q}-{w}.webp', 'WEBP', quality=80 if w < 1200 else 74, method=5)
        size[q], orig[q] = [im.width, im.height, ws], list(o); IMG[q] = [*size[q], UPV if ok else '', orig[q]]
    made.update(f'a/img/{q}-{w}.webp' for w in size[q][2]); return q
def cut(k, pos, ar, hs):  # only the part that a tall frame shows, at the same place, so it is sharp without being heavy: [(width, file)]
    q = prep(k); W, Hh = size[q][:2]
    if W / Hh < ar * 1.1: return []
    px = int(float(pos.split()[0].strip('%'))); hs = [h for h in hs if h < Hh] + ([Hh] if Hh < hs[-1] else []); L = [(round(h * ar), f'a/img/{q}-c{round(ar * 100)}-{px}-{h}.webp') for h in hs]; made.update(f for _, f in L)
    if not all((OUT / f).exists() for _, f in L):
        im = master(k)[0]; x0 = (im.width - im.height * ar) * px / 100; c = im.crop((round(x0), 0, round(x0 + im.height * ar), im.height))
        for (w, f), h in zip(L, hs): c.resize((w, h), Image.LANCZOS).save(OUT / f, 'WEBP', quality=74, method=5)
    return L
def hero(c): return (c['photo'], c['focus']) if c['photo'] and prep(c['photo']) and c['photo'] not in bad else None
def pic(k, sizes, alt='', eager=False, pos='50% 50%'):
    q = prep(k); W, Hh, ws = size[q]; ws = [w for w in ws if w > 240]
    return f'<img src="/a/img/{q}-{ws[-1]}.webp" srcset="{", ".join(f"/a/img/{q}-{w}.webp {min(w, W)}w" for w in ws)}" sizes="{sizes}" width="{W}" height="{Hh}" alt="{E(alt)}" style="object-position:{pos}"' + (' fetchpriority="high">' if eager else ' loading="lazy">')
def big(k, pos, lay='full'):  # the large picture at the top of a page
    q = prep(k); W, Hh, ws = size[q]; st = f'style="object-position:{pos}" fetchpriority="high"'; ss = lambda L: ', '.join(f'/{f} {w}w' for w, f in L)
    if lay == 'card':
        L = cut(k, pos, 1.35, (450, 900)); sz = '(max-width:759px) 88vw, 31vw'
        return f'<img src="/{L[-1][1]}" srcset="{ss(L)}" sizes="{sz}" width="{L[-1][0]}" height="{round(L[-1][0] / 1.35)}" alt="" style="object-position:{pos}" loading="lazy">' if L else pic(k, sz, pos=pos)
    if lay != 'full':
        L = cut(k, pos, 1.35, (900, 1400)); sz = '(max-width:759px) max(100vw, 76vh), max(56vw, 135vh)' if lay == 'split' else '(max-width:759px) max(92vw, 60vh), max(42vw, 84vh)'
        return f'<img src="/{L[-1][1]}" srcset="{ss(L)}" sizes="{sz}" width="{L[-1][0]}" height="{round(L[-1][0] / 1.35)}" alt="" {st}>' if L else pic(k, sz, eager=True, pos=pos)
    L = cut(k, pos, .85, (900, 1400)); im = pic(k, f'max(100vw, {round(W / Hh * 100)}vh)', eager=True, pos=pos)
    return f'<picture><source media="(max-width:759px)" srcset="{ss(L)}" sizes="max(100vw, 85vh)">{im}</picture>' if L else im
def share(k=None, pos='50% 50%'):  # the picture shown when a page is sent in WeChat or WhatsApp
    if not k: k, pos = '875-14', '50% 50%'
    q = prep(k); a, b = (int(float(v.strip('%'))) / 100 for v in pos.split()); rel = f'a/share/{q}-{round(a * 100)}-{round(b * 100)}.jpg'; made.add(rel); f = OUT / rel
    if not f.exists(): f.parent.mkdir(parents=True, exist_ok=True); ImageOps.fit(Image.open(OUT / 'a/img' / f'{q}-{size[q][2][-1]}.webp').convert('RGB'), (1200, 630), Image.LANCZOS, centering=(a, b)).save(f, quality=84)
    return f'{SITE}/{rel}'
def thumb(n, cls='np'):
    h = hero(rows[n]); return f'<span><img src="/a/img/{key(h[0])}-240.webp" alt="" loading="lazy" style="object-position:{h[1]}"></span>' if h else f'<span class="{cls}">{x((rows[n]["c"], CN.get(rows[n]["c"], ""))) if rows[n]["c"] else ""}</span>'
# ---------- shared parts ----------
def head(path, title, desc, img, ld, cls=''):
    zh_, en_ = SITE + BASE + path, SITE + BASE + '/en' + path; me = zh_ if z else en_; used.update(title + desc)
    return f'''<!doctype html><html lang="{'zh-CN' if z else 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">{meta(zh_, en_, me, title, desc, img)}
{"" if z else f'<link rel="preload" href="{BASE}/a/f/TitleEN-700.woff2" as="font" type="font/woff2" crossorigin>'}<link rel="stylesheet" href="/a/fonts.css?{V}"><link rel="stylesheet" href="/a/t.css?{V}"><script>matchMedia('(prefers-reduced-motion:reduce)').matches||document.documentElement.classList.add('mo','w');setTimeout(()=>document.documentElement.classList.remove('w'),3000)</script>
''' + ''.join(f'<script type="application/ld+json">{json.dumps(o, ensure_ascii=False).replace("</", "<\\/")}</script>' for o in ld) + '</head>'
def meta(zh_, en_, me, title, desc, img): return f'''<title>{E(title)}</title><meta name="description" content="{E(desc)}">{'' if LIVE else '<meta name="robots" content="noindex">'}
<link rel="icon" href="{SITE}/assets/favicon.png"><link rel="canonical" href="{me}"><link rel="alternate" hreflang="zh-CN" href="{zh_}"><link rel="alternate" hreflang="en" href="{en_}"><link rel="alternate" hreflang="x-default" href="{zh_}">
<meta property="og:type" content="website"><meta property="og:title" content="{E(title)}"><meta property="og:description" content="{E(desc)}"><meta property="og:url" content="{me}"><meta property="og:image" content="{img}"><meta property="og:locale" content="{'zh_CN' if z else 'en_US'}"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#2F2B28">'''
G_ = ('选营指南', 'Guides'); live_ = lambda c: not c['e'] or c['e'] >= TODAY
TON = {k: v for k, v in TYPES.items() if any(c['t'] == k and live_(c) for c in rows.values())}  # a type or city with no camps gets no page
CON = {k: v for k, v in CITIES.items() if any(c['c'] == v['key'] and live_(c) for c in rows.values())}
def header(path):
    a = [('/#cities', ('找城市', 'Cities'))] + [(f"/{v['slug']}/", v.get('short', v['name'])) for v in TON.values()] + [('/guides/', G_)]
    return f'''<a class="sk" href="#m">{x(('跳到内容', 'Skip to content'))}</a><header><a class="lg" href="{u('/')}" aria-label="{x(('达成教育首页', 'Straight Education home'))}"><img src="/a/logo-l.png" alt=""><img src="/a/logo-d.png" alt=""></a>''' + ''.join(f'<a class="d" href="{u(p)}">{x(n)}</a>' for p, n in a) + f'''<a href="{u(path, z)}" lang="{'en' if z else 'zh-CN'}" hreflang="{'en' if z else 'zh-CN'}">{'English' if z else '中文'}</a><a class="go" href="#contact">{x(('联系我们', 'Contact us'))}</a></header>'''
def footer(msg):
    L = [(f'/{k}/', v['name']) for k, v in CON.items()] + [(f"/{v['slug']}/", v.get('short', v['name'])) for v in TON.values()] + [('/guides/', G_)]
    return f'''<footer id="contact"><div><h2>{'先看清楚<br>再决定' if z else 'Take a good look,<br>then decide'}</h2><div class="so"><a href="https://www.xiaohongshu.com/search_result?keyword=95964122071" target="_blank" rel="noopener">{x(('小红书', 'Xiaohongshu'))}</a><a href="https://www.instagram.com/straighteducation2026/" target="_blank" rel="noopener">Instagram</a><a href="https://www.facebook.com/profile.php?id=61593716717941" target="_blank" rel="noopener">Facebook</a><a href="mailto:straighteducation2026@gmail.com">{x(('邮箱', 'Email'))}</a></div></div>
<div class="q"><div><img src="/a/wechat-qr.png" alt="{x(('微信二维码', 'WeChat QR code'))}" width="150" height="150">{x(('微信', 'WeChat'))}</div><a href="{msg}" target="_blank" rel="noopener"><img src="/a/whatsapp-qr.png" alt="{x(('WhatsApp 二维码', 'WhatsApp QR code'))}" width="150" height="150">WhatsApp</a></div>
<nav aria-label="{x(('更多页面', 'More pages'))}">{''.join(f'<a href="{u(p)}">{x(n)}</a>' for p, n in L)}</nav>
<p class="lw">{x(('达成教育，马来西亚注册号 202603229335。我们是各营地的授权代理，录取和签证由学校与主管机构决定。', 'Straight Education Services, Malaysia, registration 202603229335. We are an authorised agent for the camps. Schools and authorities decide on admission and visas.'))}</p></footer>'''
def bar(msg, msg2=None):
    w = x(('用 WhatsApp 问', 'Ask on WhatsApp'))
    return f'<div class="bar"><a class="go ok" href="{msg}" target="_blank" rel="noopener">{w}</a>' + (f'<a class="go dn" href="{msg2}" target="_blank" rel="noopener">{x(("问明年的营期", "Ask about next year"))}</a>' if msg2 else '') + f'<a class="go o" href="#contact">{x(("微信问", "WeChat"))}</a></div>'
def crumbs(L):
    ld = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': t(n), 'item': SITE + u(p)} for i, (n, p) in enumerate(L)]}
    return f'<nav class="bc" aria-label="{x(("当前位置", "Breadcrumb"))}">' + '<span aria-hidden="true">/</span>'.join(f'<a href="{u(p)}">{x(n)}</a>' for n, p in L[:-1]) + '</nav>', ld
def sec(h, body, cls=''): return f'<section class="se"><h2>{x(h)}</h2><div class="{cls}">{body}</div></section>'
def row(h, body, op=False): return f'<details{" open" if op else ""}><summary><h2>{x(h)}</h2></summary><div class="bo">{body}</div></details>'
def faq(F): return ''.join(f'<details><summary><h3>{x(q)}</h3></summary><div class="bo"><p>{x(a)}</p></div></details>' for q, a in F)
def cards(L):
    o = ''
    for c in L:
        n = c['n']; h = hero(c); im = f'<span>{big(*h, "card")}</span>' if h else thumb(n)
        o += f'<a href="{camp_url(n)}">{im}<b>{x(c["name"])}</b><i>{x(c["age"])}</i><i>{x(c["price"])}</i></a>'
    return f'<div class="cd">{o}</div>'
def faq_ld(F): return {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': t(q), 'acceptedAnswer': {'@type': 'Answer', 'text': t(a)}} for q, a in F]}
ul = lambda L: '<ul>' + ''.join(f'<li>{x(v)}</li>' for v in L) + '</ul>'
def table(s, cls=''):
    cap = f'<h3>{x(s["cap"])}</h3>' if t(s['cap']) else ''
    if 'list' in s: return f'<div>{cap}{ul(s["list"])}</div>'
    day_ = not t(s['head'][0]); return f'<div>{cap}<table class="{"dy" if day_ else cls}"><thead><tr>' + ''.join(f'<th scope="col">{x(h)}</th>' for h in s['head']) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join(f'<{"th scope=row" if i == 0 else "td"}>{x(v)}</{"th" if i == 0 else "td"}>' for i, v in enumerate(r)) + '</tr>' for r in s['rows']) + '</tbody></table></div>'
def camp_table(L, note={}):  # the same table on city, type and guide pages
    hd = [('营地', 'Camp'), ('日期', 'Dates'), ('年龄', 'Age'), ('价格', 'Price')]; o = ''
    for c in sorted(L, key=lambda c: c['s'] or '9'):
        n = c['n']; ex = f'<br>{x(note[c["slug"]])}' if c['slug'] in note else ''
        o += f'<tr data-lo="{"" if c["lo"] is None else f"{c["lo"]:g}"}" data-hi="{"" if c["hi"] is None else f"{c["hi"]:g}"}" data-end="{c["e"] or ""}"><td class="t">{thumb(n)}</td><th scope="row" class="n"><a href="{camp_url(n)}">{x(c["name"])}</a></th><td>{when(c)}</td><td>{x(c["age"])}</td><td>{x(c["price"])}{ex}</td></tr>'
    return '<table class="ca"><thead><tr><td class="t"></td>' + ''.join(f'<th scope="col"{w}>{x(h)}</th>' for h, w in zip(hd, (' class="n"', ' style="width:21%"', ' style="width:14%"', ''))) + f'</tr></thead><tbody>{o}</tbody></table>'
def ages(): return f'<div class="ft" hidden><label for="age">{x(("孩子几岁", "Your child’s age"))}</label><select id="age"><option value="">{x(("全部年龄", "All ages"))}</option>' + ''.join(f'<option value="{a}">{a} 岁</option>' if z else f'<option value="{a}">Age {a}</option>' for a in range(3, 18)) + f'</select><b id="cnt" aria-live="polite" data-one="{x(("# 个选择", "# choice"))}" data-many="{x(("# 个选择", "# choices"))}"></b></div><p id="none" hidden>{x(("没有正好合适的。发微信或 WhatsApp 给我们，我们帮你问。", "Nothing fits exactly. Message us on WeChat or WhatsApp and we will ask around."))}</p>'
def whole(page):  # words, numbers with their unit and times never split over two lines
    a, b = page.split('<body', 1); zh_ = r'五感主题日营|哈罗圣诞冬令营|哈罗|莱佛士|全日圣诞营|香港|吉隆坡|新加坡|普吉岛|德威|英华|国际幼儿园插班|幼儿园|（学费 \d+ 折）|Bamboo Valley|More House School|Newton Show|First Steps|Bangkok Prep|Little Lions|Oak Meadow|BIG BEN|自然日营|圣诞冬令营|圣诞营|冬令营|冬季营|冬季英语营|夏令营|假期营|低龄营|主题日营|国际学校|国际幼儿园|语言学校|语言中心|小学部|短期插班|插班|语言课程|费用|规则|(?<![\d.,–])[\d.,–]+ (?:个|岁起|岁以上|岁)(?![\u4e00-\u9fff])|(?<![\d.,–])[\d.,–]+ (?:泰铢|马币|新币|印尼盾)起?(?: / [周天期]起?)?|(?:RM|USD) [\d.,–]+(?: / [周天期])?(?: ?起)?|\d+ 月 \d+ 日起?|\d{1,2}:\d\d–\d{1,2}:\d\d'
    en_ = r'[Ss]hort-[Tt]erm|Full-Day|one-to-one|\d{1,2}:\d\d–\d{1,2}:\d\d|(?:per|for \d+) (?:week|weeks|day|days|month|session)\b'; R = re.compile(zh_ if z else en_)
    parts = re.split(r'(<script.*?</script>|<header.*?</header>|<nav.*?</nav>|<[a-z]+ class="bc".*?</(?:p|nav|div|ol)>|<h1.*?</h1>|<option.*?</option>|<[^>]+>)', b, flags=re.S)
    return a + '<body' + ''.join(q if i % 2 else R.sub(lambda m: f'<nobr>{m[0]}</nobr>', q) for i, q in enumerate(parts))
EN_FONT = 'Source+Sans+3:wght@700'; EN_CH = ''.join(map(chr, range(33, 127))) + '‘’“”–—£€¥éèüö\u00a0\u2011'
def write(path, page):
    if not z:  # English prices: small 'from' inside a line, and the currency stays with its number
        page = re.sub(r'(, (?:</span> <span class="k">)?|,</span> <span class="k">)From (?=(?:THB|RM|S\$|HK\$|US|£|SGD|GBP|IDR))', r'\1from ', page); page = re.sub(r'\b(THB|RM|IDR|SGD|GBP|USD) (?=\d)', '\\1\u00a0', page)
        page = re.sub(r'(, </span> <span class="k">|,</span> <span class="k">|, )(Now to|From|Any week)(?= \d|[,<]|\u00a0)', lambda m: m[1] + m[2][0].lower() + m[2][1:], page)
    if not z:  # two-word city names and prices in tables stay on one line
        page = re.sub(r'(</?(?:h[1-3]|b|a|p|td|th|span)\b[^<>]*>)([^<>]+)', lambda m: m[1] + re.sub(r'(Chiang|Kuala|Hong|Johor|Winter|Summer|Immersion) (?=Mai|Lumpur|Kong|Bahru|Camp|Course)', '\\1\u00a0', m[2]), page).replace('<td>from ', '<td>from\u00a0'); page = re.sub(r'(<th[^>]*>)Age (?=\d+</th>)', r'\1', page); page = re.sub(r'<td>from\u00a0age (?=\d+</td>)', '<td>Age\u00a0', page)
    page = whole(page); page = page.replace('"/a/', f'"{BASE}/a/').replace(', /a/', f', {BASE}/a/').replace(f'{SITE}/a/share', f'{SITE}{BASE}/a/share'); used.update(page); done.append(path if z else '/en' + path); put((('' if z else 'en/') + path.strip('/') + '/index.html').replace('//', '/').lstrip('/'), page)
END = f'<script src="/a/t.js?{V}" defer></script></body></html>'
body = lambda cls='', end='': f'<body class="{"" if z else "en"} {cls}"{f" data-end={end}" if end else ""}>'
def keep(s):  # titles break between words, never inside one
    if not z: return re.sub('(Chiang Mai|Kuala Lumpur|Hong Kong|[Ss]hort-[Tt]erm|Full-Day)', r'<span class="k">\1</span>', E(s))
    return re.sub(r'(（[^）]*）|线上课程|长期课程|线上|一对一|自然日营|营地|森林|圣诞冬令营|圣诞营|冬令营|冬季营|夏令营|假期营|低龄营|国际学校|国际幼儿园|语言学校|语言中心|小学部|清迈|普林|蒙特|曼谷|吉隆坡|普吉岛|新加坡|香港|伦敦|冬季|短期插班|插班|要多少钱？|哪个城市？|怎么报名？|什么签证？|几岁可以去？|英语要多好？|海外|联合举办的|亲子|双语|英华|[A-Za-z][A-Za-z ]*[A-Za-z])', r'<span class="k">\1</span>', E(s))
def phr(s):  # lines break after punctuation only
    if z: return ''.join(f'<span class="k">{x(q)}</span>' for q in re.findall('[^，。？、：]+[，。？、：]?', s))
    q = s.split(', '); return ' '.join(f'<span class="k">{x(a + ("," if i < len(q) - 1 else ""))}</span>' for i, a in enumerate(q))
def desc(*p): return ('，' if z else ', ').join(t(v) for v in p if t(v)) + ('。' if z else '.')
def year(c): return (c['e'] or c['s'] or (datetime.date.fromisoformat(TODAY) + datetime.timedelta(days=60)).isoformat())[:4]
def titled(a, b): return a if re.search(r'20\d\d', a) else a + ' ' + b if z else f'{a} {b}'
# ---------- 1. camp page ----------
def camp(n, c=None, path=None):
    c = c or rows[n]; path = path or f'/camps/{c["slug"]}/'; nm = t(c['name']); y = year(c); ck = next((k for k, v in CON.items() if v['key'] == c['c']), None); ct = CON.get(ck); h = hero(c); f = not live_(c)
    k, pos = h or (None, ''); W, Hh = orig[key(k)] if k else (0, 0); lay = 'full' if W >= 1500 else 'split' if W >= 900 and Hh >= 500 else 'small' if k else 'none'  # a small photo is never stretched
    ask = c['ask']; kn = [w for k_, w in (('dates', ('日期', 'dates')), ('price', ('费用', 'fees')), ('ages', ('年龄', 'ages'))) if k_ not in ask] or [('介绍', 'about')]; both = lambda W, i: '、'.join(w[0] for w in W) if i == 0 else ' and '.join([', '.join(w[1] for w in W[:-1])] * (len(W) > 1) + [W[-1][1]])
    title = f'{nm} {y}：{both(kn, 0)} | 达成教育' if z else f'{nm} {y}: {both(kn, 1)} | Straight Education'; L = {q: t(c[q]) for q in ('suits', 'schedule', 'hl', 'inc', 'exc', 'fees', 'refund', 'faq', 'lead', 'form', 'hours', 'area')}
    rest = [w for w, v in ((('适合谁', 'who it suits'), L['suits']), (('每日安排', 'the daily schedule'), L['schedule']), (('费用包含什么', 'what is included'), L['inc']), (('退款规则', 'the refund rules'), L['refund'])) if v]
    ds = desc(c['name'], '' if 'dates' in ask else when(c, True), '' if 'ages' in ask else c['age'], '' if 'price' in ask else c['price'], c['hours']) + (('、'.join(w[0] for w in rest) + '，一页看完。' if z else ' With ' + ', '.join(w[1] for w in rest) + '.') if rest else '')
    uk = [w for k_, w in (('dates', ('日期', 'dates')), ('ages', ('适合的年龄', 'ages')), ('price', ('价格', 'price'))) if k_ in ask]
    uz = '和'.join('、'.join(w[0] for w in W) for W in (uk[:-1], uk[-1:]) if W)
    if uk: ds += f'{uz}请联系我们了解。' if z else f' Contact us for the {both(uk, 1)}.'
    more = lambda k_, w, e, v: f'<a class="ok" href="{wa(f"你好，我想了解{nm}的{w}。", f"Hello, I would like to ask about {nm}: {e}.")}" target="_blank" rel="noopener">{x(("联系我们了解更多", "Contact us to find out more"))}</a>' if k_ in ask else v
    B = [(('首页', 'Home'), '/')] + ([(ct['name'], f'/{ck}/')] if ct else [(TYPES[c['t']]['name'], f"/{TYPES[c['t']]['slug']}/")] if c['t'] in TON else []) + [(c['name'], path)]; bc, bl = crumbs(B)
    m1, m2 = wa(f'你好，我想了解{nm}。', f'Hello, I would like to ask about {nm}.'), wa(f'你好，我想了解{nm}明年的营期。', f'Hello, I would like to ask about next year’s dates for {nm}.')
    ev = {'@context': 'https://schema.org', '@type': 'EducationEvent', 'name': nm, 'startDate': c['s'], 'endDate': c['e'], 'eventAttendanceMode': 'https://schema.org/OfflineEventAttendanceMode', 'location': {'@type': 'Place', 'name': L['area'] or CN[c['c']], 'address': c['addr'] or L['area'] or CN[c['c']]}, 'image': share(k, pos), 'description': ds, 'url': SITE + u(path)}
    ld = [bl] + ([ev] if c['s'] and c['e'] else []) + ([faq_ld(L['faq'])] if L['faq'] else [])
    fl = ' '.join(f'<span class="k">{x(q)}</span>' for q in ((t(c['age']) + '，', when(c) + '，', t(c['price'])) if z else (t(c['age']) + ', ', (when(c) if c['s'] or c['t'] == 'stay' else 'ask us for dates') + ', ', 'ask us for the price' if 'price' in ask else t(c['price'])))).replace('，</span> ', '，</span>').replace(', </span>', ',</span>')
    full_ = f'<span class="full">{x(("名额已满，可以排候补", "Fully booked, ask about the waiting list"))}</span>' if c['status'] == 'full' and not f else ''
    img = {'full': f'<div class="ph">{big(k, pos)}</div>', 'split': f'<div class="ph">{big(k, pos, "split")}</div>', 'small': f'<div class="pp">{big(k, pos, "small")}</div>', 'none': ''}[lay] if k else ''
    inner = f'''<div class="in">{bc}<h1{' class="l xl"' if not z and len(nm) > 44 else ' class="l"' if len(nm) > (13 if z else 26) else ''}>{keep(nm)}</h1><p class="su"><span class="ok">{fl}</span><span class="dn">{x(("这一季已经结束", "This season has ended"))}</span>{full_}</p><div class="bt"><a class="go ok" href="{m1}" target="_blank" rel="noopener">{x(('用 WhatsApp 问', 'Ask on WhatsApp'))}</a><a class="go dn" href="{m2}" target="_blank" rel="noopener">{x(('问明年的营期', 'Ask about next year'))}</a></div></div>'''
    p = head(path, title, ds, share(k, pos), ld) + body({'full': '', 'split': 'spl', 'small': 'gup', 'none': 'gup'}[lay], c['e'] or '') + header(path) + f'<main id="m"><section class="he{ {"full": "", "split": " sp", "small": " gu", "none": " gu no"}[lay]}">' + (inner + img if lay in ('small', 'none') else img + inner) + '</section>'
    lead = L['lead'] or L['form']; p += f'<section class="ld{"" if lead else " bare"}">' + (f'<p class="r">{phr(lead)}</p>' if lead else '') + '<dl>'
    for a, b in ((('日期', 'Dates'), more('dates', '日期', 'dates', f'<span class="ok">{when(c, True)}</span><span class="dn">{x(("这一季已经结束", "This season has ended"))}</span>')), (('年龄', 'Ages'), more('ages', '适合年龄', 'ages', x(c['age']).replace('Ages ', ''))), (('价格', 'Price'), more('price', '价格', 'price', x(c['price']))), (('城市', 'City'), f'<a href="{u(f"/{ck}/")}">{x(ct["name"])}</a>' if ct else x((c['c'], CN[c['c']]))), (('时间', 'Hours'), x(L['hours']))): p += f'<div><dt>{x(a)}</dt><dd>{b}</dd></div>' if b else ''
    p += '</dl></section>'
    if uk: q_ = wa(f'你好，我想了解{nm}的{uz}。', f'Hello, I would like to ask about {nm}: {both(uk, 1)}.'); p += f'<section class="ak ok"><div><h2>{x((f"想知道{uz}？", f"Want to know the {both(uk, 1)}?"))}</h2><p>{phr(("联系我们了解更多，我们帮你向营地问清楚。" if c["t"] != "lang" else "联系我们了解更多，我们帮你向学校问清楚。", f"Contact us to find out more. We will ask the {'school' if c['t'] == 'lang' else 'camp'} for you.")[0 if z else 1])}</p></div><div class="bt"><a class="go" href="{q_}" target="_blank" rel="noopener">{x(("用 WhatsApp 问", "Ask on WhatsApp"))}</a><a class="go o" href="#contact">{x(("微信问", "Ask on WeChat"))}</a></div></section>'
    ph = [q for q in c['photos'] if q.get('src') and prep(q['src']) and q['src'] not in bad]
    p += f'<div class="pg n{len(ph)}">' + ''.join(f'<figure><div class="im">{pic(q["src"], "(max-width:759px) 82vw, 45vw", t((q.get("zh", ""), q.get("en", ""))))}</div><figcaption>{x((q.get("zh", ""), q.get("en", "")))}</figcaption></figure>' for q in ph) + '</div>' if ph else ''
    o = ''
    if L['suits']: o += row(('适合谁', 'Who it suits'), ul(L['suits']))
    if L['schedule']: o += row(('每天做什么', 'What the days look like'), ''.join(table(s) for s in L['schedule']))
    elif L['hl']: o += row(('详细安排', 'The details'), ul(L['hl']))
    fe = '<table class="fe"><tbody>' + ''.join(f'<tr><th scope="row">{x(a)}</th><td>{x(b)}</td></tr>' for a, b in L['fees']) + '</tbody></table>'
    if L['fees'] or L['inc'] or L['exc']: o += row(('费用包含什么', 'What the fee covers'), (fe if L['fees'] else '') + '<div class="cols">' + ''.join(f'<div><h3>{x(h_)}</h3>{ul(v)}</div>' for h_, v in ((('包含', 'Included'), L['inc']), (('不包含', 'Not included'), L['exc'])) if v) + '</div>')
    if L['refund']: o += row(('退款规则', 'Refunds'), ul(L['refund']))
    if (c['addr'] or L['area']) and c['c'] != '线上': o += row(('地址', 'Address'), f'<p>{x(L["area"])}</p>' + (f'<p{" lang=en" if z else ""}>{E(c["addr"])}</p>' if c['addr'] else f'<p>{x(("具体地址在报名后发给你。", "You get the exact address after booking."))}</p>'))
    if L['faq']: o += row(('家长常问', 'Parents ask'), ''.join(f'<h3>{x(q)}</h3><p>{x(a)}</p>' for q, a in L['faq']))
    p += f'<section class="ac">{o}' + ('' if L['refund'] else f'<p class="nt">{x(("还想知道退款规则" + ("" if c["addr"] or c["c"] == "线上" else "和具体地址") + "？我们向营地要到书面答复再给你。", "Want the refund rules" + ("" if c["addr"] or c["c"] == "线上" else " or the exact address") + "? We will get them from the camp in writing."))} <a href="{m1}" target="_blank" rel="noopener">{x(("问我们", "Ask us"))}</a></p>') + '</section>'
    near = lambda r: (r['c'] != c['c'], r['lo'] is None, abs((r['lo'] or 0) - (c['lo'] or 0)) + abs(min(r['hi'] or 18, 18) - min(c['hi'] or 18, 18))); sim = sorted((r for r in PAGES.values() if r['n'] != n and live_(r) and r['t'] == c['t']), key=near)
    sim = (sim + sorted((r for r in PAGES.values() if r['n'] != n and live_(r) and r['t'] != c['t']), key=near))[:3]
    p += f'<section class="li"><h2>{x(("再看看这些", "Have a look at these too"))}</h2>{cards(sim)}<p style="margin-top:32px">' + (f'{x(("资料核对于", "Checked in"))} {month(c["checked"])}{x(("。", ". "))}' if re.match(r'20\d\d-\d\d', c['checked']) else '') + f'{x(("日期、价格和名额以营地最新公布为准。", "The camp’s latest notice decides dates, prices and places."))}</p></section></main>'
    write(path, p + footer(m1) + bar(m1, m2) + END)
# ---------- 2. city page ----------
M0 = lambda: wa('你好，我想了解营地。', 'Hello, I would like to ask about your camps.')
def city(k):
    d = CON[k]; path = f'/{k}/'; L = [c for c in rows.values() if c['c'] == d['key'] and live_(c)]; g = [q for q in ('winter', 'summer', 'stay', 'lang') if any(c['t'] == q for c in L)]; nm = t(d['name']); y = max(year(c) for c in L); N = len(L)
    a, b = ('冬令营' if 'winter' in g else '营地', 'winter camps' if 'winter' in g else 'camps'); st = 'stay' in g and 'winter' in g
    h1 = f'{nm}{a}' if z else f'{nm} {b}'; what = f'{nm}{a}{"与国际学校插班" if st else ""}' if z else f'{nm} {b}{" and short-term immersion courses" if st else ""}'
    title = f'{what} {y}：费用对比 | 达成教育' if z else f'{what} {y}: prices compared | Straight Education'
    ds = f'{nm} {N} 个营地和插班放在一起比：日期、年龄、价格，还有哪个适合哪种孩子。' if z and st else f'{nm} {N} 个营地放在一起比：日期、年龄、价格，还有哪个适合哪种孩子。' if z else f'{N} camps{" and short-term immersion courses" if st else ""} in {nm} side by side: dates, ages and prices, and which one suits which child.'
    bc, bl = crumbs([(('首页', 'Home'), '/'), (d['name'], path)]); m = wa(f'你好，我想了解{nm}的营地。', f'Hello, I would like to ask about camps in {nm}.'); ph, pos = d['photo']
    p = head(path, title, ds, share(ph, pos), [bl, faq_ld(d['faq'])]) + body() + header(path) + f'''<main id="m"><section class="he"><div class="ph">{big(ph, pos)}</div><div class="in">{bc}<h1>{keep(h1)}</h1><p class="su">{phr(f'{N} 个选择，日期、年龄和价格放在一起比。') if z else f'{N} choices, with dates, ages and prices side by side.'}</p><div class="bt"><a class="go" href="#list">{x(('全部看看', 'See them all'))}</a></div></div></section>'''
    p += f'<section class="ld one"><p class="r">{x(d["intro"])}</p></section>'
    tb = camp_table(L, d['note']) if len(g) == 1 else ''.join(f'<div data-grp><h3 class="gh">{x(TYPES[q]["name"] if q in TYPES else ("语言课程", "Language courses"))}</h3>{camp_table([c for c in L if c["t"] == q], d["note"])}</div>' for q in g)
    p += f'<section class="li" id="list" style="padding-top:0;scroll-margin-top:90px"><h2>{x((f"{nm}的全部选择", f"Everything in {nm}"))}</h2>{ages()}{tb}</section>'
    pk = [(w, BY[s]) for w, s in d['pick'] if BY.get(s) in PAGES and live_(rows[BY[s]])]
    p += (sec(('哪个适合你的孩子', 'Which one suits your child'), ''.join(f'<a href="{camp_url(n)}"><span>{x(w)}</span><span><b>{x(rows[n]["name"])}</b><span>{x(rows[n]["age"])}{"，" if z else ", "}{x(rows[n]["price"])}</span></span></a>' for w, n in pk), 'pk') if pk else '') + f'<section class="ac"><h2 class="hh">{x(("家长常问", "Parents ask"))}</h2>{faq(d["faq"])}</section>'
    o = [(f'/{q}/', v['name']) for q, v in CON.items() if q != k] + [('/#cities', ('在地球上看其他城市', 'See other cities on the globe'))] + [(f"/{v['slug']}/", (f"全部{v['name'][0]}", f"All {v['name'][1].lower()}")) for v in TON.values()] + [(f'/guides/{q}/', v['title']) for q, v in GUIDES.items()]
    write(path, p + sec(('接着看', 'Read next'), ''.join(f'<a href="{u(q)}">{x(n)}</a>' for q, n in o), 'lk') + '</main>' + footer(m) + bar(m) + END)
# ---------- 3. type page ----------
def typ(k):
    d = TYPES[k]; path = f'/{d["slug"]}/'; L = [c for c in rows.values() if c['t'] == k and live_(c)]; nm = t(d['name']); g = [q for q in CN if any(c['c'] == q for c in L)]; y = max(year(c) for c in L); i, pos = d['hero']; gc = [q for q in g if q not in ('马来西亚', '线上')]; N, G = len(L), len(gc); un = ('所学校' if k == 'stay' else '个营')
    title = f'海外{nm} {y}：{G} 个城市费用对比 | 达成教育' if z else f'{nm} abroad {y}: prices in {G} cities | Straight Education'
    more = len(g) > 4; ds = f'{"、".join(g[:4])}{"等地" if more else "的"} {N} {un}{nm if k != "stay" else "接受短期插班"}，按城市排好，日期、年龄和价格一眼看清。' if z else f'{N} {nm.lower()} in {", ".join(CN[q] for q in g[:4])}{" and more" if more else ""}, by city, with dates, ages and prices.'
    bc, bl = crumbs([(('首页', 'Home'), '/'), (d['name'], path)]); m = wa(f'你好，我想了解{nm}。', f'Hello, I would like to ask about {nm.lower()}.'); ck = {v['key']: q for q, v in CON.items()}
    p = head(path, title, ds, share(i, pos), [bl, faq_ld(d['faq'])]) + body() + header(path) + f'<main id="m"><section class="he"><div class="ph">{big(i, pos)}</div><div class="in">{bc}<h1>{keep(nm)}</h1><p class="su">{f"{G} 个城市，{N} {un}。" if z else f"{N} {"schools" if k == "stay" else "camps"} in {G} cities."}</p><div class="bt"><a class="go" href="#list">{x(("按城市看", "See them by city"))}</a></div></div></section>'
    ld_ = lambda q: [c for c in L if c['c'] == q]; one = lambda m_: x((f'{m_} {un}', f'{m_} {"school" if k == "stay" else "camp"}' + ('' if m_ == 1 else 's'))); w1, w2 = one(1).replace('1 ', '# ', 1), one(2).replace('2 ', '# ', 1)
    p += f'<section class="ld one"><p class="r">{x(d["intro"])}</p></section><section class="li gr" id="list" style="padding-top:0;scroll-margin-top:90px">{ages()}' + ''.join(f'<details data-grp{" open" if i_ == 0 or len(g) < 4 else ""}><summary><h2>{x((q, CN[q]) if q != '马来西亚' else ('马来西亚其他地区', 'Elsewhere in Malaysia'))}</h2><b data-one="{w1}" data-many="{w2}">{one(len(ld_(q)))}</b></summary>{camp_table(ld_(q))}' + (f'<p class="mo_"><a href="{u(f"/{ck[q]}/")}">{x((f"{q}的全部选择", f"Compare everything in {CN[q]}"))}</a></p>' if q in ck else '') + '</details>' for i_, q in enumerate(g)) + '</section>'
    write(path, p + f'<section class="ac"><h2 class="hh">{x(("家长常问", "Parents ask"))}</h2>{faq(d["faq"])}</section>' + sec(('接着看', 'Read next'), ''.join(f'<a href="{u(f"/{v["slug"]}/")}">{x(v["name"])}</a>' for q, v in TON.items() if q != k) + ''.join(f'<a href="{u(f"/guides/{q}/")}">{x(v["title"])}</a>' for q, v in GUIDES.items()) + f'<a href="{u("/#cities")}">{x(("在地球上找城市", "Find a city on the globe"))}</a>', 'lk') + '</main>' + footer(m) + bar(m) + END)
# ---------- 4. guides ----------
def auto(kind):  # tables that follow the camp list
    L = [c for c in rows.values() if live_(c)]; NM = {k: v.get('short', v['name']) for k, v in TYPES.items()} | {'lang': ('语言课程', 'Language courses')}; g = [q for q in CN if q not in ('线上', '马来西亚') and any(c['c'] == q for c in L)]
    if kind == 'ages': return dict(head=[('年龄', 'Age'), ('选择', 'Choices'), ('在哪里', 'Where')], rows=[[(f'{a} 岁', f'Age {a}'), (f'{len(M)} 个', str(len(M))), ('、'.join(q for q in g if any(c['c'] == q for c in M)), ', '.join(CN[q] for q in g if any(c['c'] == q for c in M)))] for a in (2, 3, 5, 8, 12, 15, 17) for M in [[c for c in L if c['lo'] is not None and c['lo'] <= a <= c['hi']]] if M])
    o = []
    for q in g:
        M = [c for c in L if c['c'] == q]; lo = [c['lo'] for c in M if c['lo'] is not None]; w = [k for k in NM if any(c['t'] == k for c in M)]
        o.append([(q, CN[q]), ('、'.join(NM[k][0] for k in w), ', '.join(NM[k][1].lower() for k in w).capitalize()), (f'{len(M)} 个', str(len(M))), (f'{min(lo):g} 岁起', f'from age {min(lo):g}') if lo else ('请问我们', 'ask us')])
    return dict(head=[('城市', 'City'), ('有什么', 'What there is'), ('选择', 'Choices'), ('最小年龄', 'Youngest')], rows=o)
def guide(k):
    d = GUIDES[k]; path = f'/guides/{k}/'; T_ = t(d['title']); i, pos = d['hero']; m = M0()
    for s, v in d['uses']:
        c = rows.get(BY.get(s))
        if z and (not c or v not in c['price'][0]): warn.append(f'指南「{T_}」写着 {v}，但营地清单里的 {c["name"][0] if c else s} 现在是「{c["price"][0] if c else "没有这个营"}」，请更新指南')
    bc, bl = crumbs([(('首页', 'Home'), '/'), (G_, '/guides/'), (d['title'], path)]); art = {'@context': 'https://schema.org', '@type': 'Article', 'headline': T_, 'dateModified': d['updated'], 'image': share(i, pos), 'author': {'@type': 'Organization', 'name': t(('达成教育', 'Straight Education'))}}
    p = head(path, f'{T_} | {t(("达成教育", "Straight Education"))}', t(d['short'])[:150 if z else 300], share(i, pos), [bl, art]) + body() + header(path) + f'<main id="m"><section class="he"><div class="ph">{big(i, pos)}</div><div class="in">{bc}<h1{" class=l" if len(T_) > (15 if z else 40) else ""}>{keep(T_)}</h1></div></section><section class="ld one"><p class="r">{x(d["short"])}</p></section>'
    tb = d['table'] | (auto(d['auto']) if d.get('auto') else {}); p += sec(d['table']['cap'], table(tb, 'nu').replace(f'<h3>{x(tb["cap"])}</h3>', '')) + '<section class="ac">' + ''.join(row(h, ul(L)) for h, L in d['body']) + '</section>'
    p += sec(('资料来源', 'Sources') if d['sources'] else ('关于这一页', 'About this page'), ('<ul class="sr">' + ''.join(f'<li style="list-style:none"><a href="{q}" target="_blank" rel="noopener">{x(n)}</a></li>' for n, q in d['sources']) + '</ul>' if d['sources'] else '') + f'<p style="margin-top:10px">{x(d["source_note"])}</p><p style="margin-top:10px">{x(("更新于", "Updated"))} {day(d["updated"], True)}</p>')
    rel = [rows[BY[s]] for s in d['related'] if BY.get(s) in PAGES and live_(rows[BY[s]])]
    write(path, p + (f'<section class="li" style="padding-top:0"><h2>{x(("相关的营", "Related camps"))}</h2>{cards(rel)}</section>' if rel else '') + sec(('接着看', 'Read next'), ''.join(f'<a href="{u(f"/guides/{q}/")}">{x(v["title"])}</a>' for q, v in GUIDES.items() if q != k), 'lk') + '</main>' + footer(m) + bar(m) + END)
def guides():
    path = '/guides/'; m = M0(); bc, bl = crumbs([(('首页', 'Home'), '/'), (G_, path)]); i, pos = GUIDES['choosing-a-city']['hero']
    ds = t(('报名前先看这几篇：费用、城市、年龄和英语、插班和签证。', 'Read these before you book: costs, cities, ages and English, short-term immersion courses and visas.'))
    p = head(path, t(('海外冬令营选营指南 | 达成教育', 'Guides to choosing a camp abroad | Straight Education')), ds, share(i, pos), [bl]) + body('gup') + header(path) + f'<main id="m"><section class="he gu no"><div class="in">{bc}<h1>{x(G_)}</h1><p class="su">{phr(ds)}</p></div></section><section class="li"><div class="cd two">' + ''.join(f'<a href="{u(f"/guides/{k}/")}"><span>{pic(d["hero"][0], "(max-width:759px) 88vw, 46vw", pos=d["hero"][1])}</span><b>{x(d["title"])}</b></a>' for k, d in GUIDES.items()) + '</div></section></main>'
    write(path, p + footer(m) + bar(m) + END)
# ---------- 5. homepage: the globe, city by city, how we help, contact ----------
def home():
    s = (H / 'home/index.html').read_text('utf8'); C = [{k: c[k] for k in ('n', 'c', 't', 'lo', 'hi', 's', 'e', 'name', 'age', 'price', 'where', 'form', 'fee', 'hl')} | {'inc': ['、'.join(c['inc'][0]), ', '.join(c['inc'][1])]} for c in rows.values() if c['c'] in CN and all(c['name'])]
    hs = {c['n']: hero(c) for c in rows.values()}; J = lambda o: json.dumps(o, ensure_ascii=False).replace('</', '<\\/')
    s = s.replace('/*CAMPS*/', J(C)).replace('/*TH*/', J({n: f'/a/img/{key(h[0])}-240.webp' for n, h in hs.items() if h})).replace('/*FU*/', J({n: '/' + (cut(*h, 1.35, (900, 1400)) or [(0, f'a/img/{key(h[0])}-{size[key(h[0])][2][-1]}.webp')])[-1][1] for n, h in hs.items() if h})).replace('/*FP*/', J({n: h[1] for n, h in hs.items() if h}))
    s = s.replace('/*PG*/', J({'b': BASE, 'c': {v['key']: f'/{k}/' for k, v in CON.items()}, 'n': {n: f'/camps/{c["slug"]}/' for n, c in PAGES.items()}}))
    T_ = t(('海外冬令营、夏令营、游学营和短期插班：泰国、马来西亚、新加坡、香港 | 达成教育', 'Winter camps, summer camps and study camps in Thailand, Malaysia and Singapore | Straight Education')); ds = t((f'达成教育帮孩子找海外的冬令营、夏令营、游学营和短期插班：{"、".join(q for q in CN if q not in ("线上", "马来西亚") and any(c["c"] == q for c in rows.values()))}。按城市、年龄和价格找，学费直接付给学校。', f'Straight Education helps children find winter camps, summer camps, study camps and short-term immersion courses in Chiang Mai, Bangkok, Phuket, Kuala Lumpur, Singapore, Hong Kong and more. Pay the school directly.'))
    links = [(f'/{k}/', v['name']) for k, v in CON.items()] + [(f"/{v['slug']}/", v['name']) for v in TON.values()] + [('/guides/', G_)] + [(f'/guides/{k}/', v['title']) for k, v in GUIDES.items()] + [(f'/camps/{c["slug"]}/', c['name']) for c in PAGES.values()]
    s = s.replace('<html lang="zh-CN">', f'<html lang="{"zh-CN" if z else "en"}">', 1).replace('<!--HEAD-->', meta(SITE + u('/', False), SITE + u('/', True), SITE + u('/'), T_, ds, share('1494-1017', '50% 50%'))).replace('</body>', f'<noscript><h1>{x(T_)}</h1><p>{x(ds)}</p>' + ''.join(f'<p><a href="{u(p)}">{x(n)}</a></p>' for p, n in links) + '</noscript></body>')
    s = s.replace('<!--LINKS-->', ''.join(f'<a class="ro" href="{u(p)}">{x(n)}</a>' for p, n in links))
    for k_ in ('gh', 'gs'):  # the main words are in the page itself, not only added by the script
        q = re.search(r"\b" + k_ + r":\['((?:[^'\\]|\\.)*)','((?:[^'\\]|\\.)*)'\]", s); s = s.replace(f'data-t="{k_}"></', f'data-t="{k_}">{q[1 if z else 2]}</', 1)
    org = {'@type': 'EducationalOrganization', '@id': SITE + '/#org', 'name': t(('达成教育', 'Straight Education')), 'alternateName': ['达成教育', 'Straight Education', 'StraightEducation', '达成教育 Straight Education', 'Straight Education Services'], 'url': SITE + '/', 'logo': SITE + '/assets/icon-light.png', 'description': ds, 'email': 'straighteducation2026@gmail.com', 'telephone': '+601143904896', 'contactPoint': {'@type': 'ContactPoint', 'telephone': '+601143904896', 'contactType': 'customer service', 'availableLanguage': ['Chinese', 'English']}, 'areaServed': ['TH', 'MY', 'SG', 'HK', 'ID', 'GB'], 'sameAs': ['https://www.instagram.com/straighteducation2026/', 'https://www.facebook.com/profile.php?id=61593716717941']}
    ld = {'@context': 'https://schema.org', '@graph': [org, {'@type': 'WebSite', '@id': SITE + '/#site', 'url': SITE + '/', 'name': 'Straight Education 达成教育', 'alternateName': ['Straight Education', '达成教育', 'straighteducation.com'], 'inLanguage': ['zh-CN', 'en'], 'publisher': {'@id': SITE + '/#org'}}]}
    s = s.replace('</head>', f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script></head>', 1); write('/', s)
# ---------- go ----------
def main():
    global z, done
    for z in (True, False):
        for n in PAGES: camp(n)
        for k in CON: city(k)
        for k in TON: typ(k)
        for k in GUIDES: guide(k)
        guides()
        if CF.get('home'): home()
    for n, c in PAGES.items():  # an old address keeps working after a camp's address is changed
        for o in c['old']:
            if re.fullmatch('[a-z0-9-]+', o) and o not in BY:
                for z in (True, False): put(('' if z else 'en/') + f'camps/{o}/index.html', f'<!doctype html><meta charset="utf-8"><title>{x(c["name"])}</title><meta name="robots" content="noindex"><link rel="canonical" href="{SITE}{camp_url(n)}"><meta http-equiv="refresh" content="0;url={camp_url(n)}"><a href="{camp_url(n)}">{x(c["name"])}</a>')
    if A_.tests:  # awkward camps: a very long name that is already over, and one with the bare minimum
        keepd = list(done); a = rows[BY['chiang-mai-forest-camp']]
        for z in (True, False):
            camp(a['n'], a | dict(name=['清迈森林营地与英华国际学校联合举办的亲子双语冬令营（家庭套餐）', 'Chiang Mai Forest Camp and British International School Family Bilingual Winter Camp'], e='2026-12-01', s='2026-11-20', photos=[], faq=[[], []], refund=[[], []]), '/test-ended/')
            camp(a['n'], a | dict({k: [[], []] for k in ('suits', 'schedule', 'hl', 'inc', 'exc', 'refund', 'faq')}, name=['新营地', 'New Camp'], lead=['', ''], form=['', ''], hours=['', ''], area=['', ''], photo='', photos=[], addr='', checked='', status='full', fees=[[['价格', '100 泰铢']], [['Price', 'THB 100']]]), '/test-bare/')
        done = keepd
    for f in (H / 'shared').iterdir(): put(f'a/{f.name}', f.read_bytes())
    if CF.get('home'):
        used_ = (H / 'home/index.html').read_text('utf8')
        for f in (H / 'home/img').iterdir():
            if f.name in used_: put(f'a/home/{f.name}', f.read_bytes())
    put('a/t.css', CSS.replace('url(/a/', f'url({BASE}/a/')); put('a/t.js', JS)
    # only the characters the pages use, so Chinese fonts stay small
    ch = ''.join(sorted(c for c in used if ord(c) > 32)) + ' '; kf = OUT / 'a/fonts.key'; sig = hashlib.md5((ch + BASE + EN_FONT + EN_CH).encode()).hexdigest(); old = json.loads(kf.read_text('utf8')) if kf.exists() else {}
    if old.get('sig') == sig and all((OUT / f).exists() for f in old['files']): made.update(old['files'] + ['a/fonts.key', 'a/fonts.css'])
    else:
        o, files = '', []
        for fam, name, w in (('Noto+Serif+SC', 'SerifSC', 500), ('Noto+Serif+SC', 'SerifSC', 600), ('Noto+Sans+SC', 'SansSC', 400), ('Noto+Sans+SC', 'SansSC', 600)):
            for i in range(0, len(ch), 380):
                q = ch[i:i + 380]; c_ = get(f'https://fonts.googleapis.com/css2?family={fam}:wght@{w}&display=swap&text={urllib.parse.quote(q)}').decode(); b = get(re.search(r'url\((https:[^)]+)\)', c_)[1]); fn = f'a/f/{name}-{w}-{hashlib.md5(b).hexdigest()[:8]}.woff2'; put(fn, b); files.append(fn)
                o += f"@font-face{{font-family:{name};font-weight:{w};src:url({BASE}/{fn}) format('woff2');font-display:swap;unicode-range:" + ','.join(f'U+{ord(c):X}' for c in q) + '}\n'
        # English titles: a real headline typeface, not the Latin letters inside the Chinese font
        c_ = get(f'https://fonts.googleapis.com/css2?family={EN_FONT}&display=swap&text={urllib.parse.quote(EN_CH)}').decode(); fn = 'a/f/TitleEN-700.woff2'; put(fn, get(re.search(r'url\((https:[^)]+)\)', c_)[1])); files.append(fn)
        o += f"@font-face{{font-family:TitleEN;font-weight:500 700;src:url({BASE}/{fn}) format('woff2');font-display:swap;size-adjust:99%}}\n"
        put('a/fonts.css', o); put('a/fonts.key', json.dumps(dict(sig=sig, files=files)))
    put('a/img/sizes.json', json.dumps({q: IMG[q] for q in sorted(size)}))
    sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
    for q in ([] if CF.get('home') else ['/', '/en/']) + done:
        b = q[3:] if q.startswith('/en/') else q; b0 = '' if q in ('/', '/en/') and not CF.get('home') else BASE; sm += f'<url><loc>{SITE}{b0}{q}</loc><xhtml:link rel="alternate" hreflang="zh-CN" href="{SITE}{b0}{b}"/><xhtml:link rel="alternate" hreflang="en" href="{SITE}{b0}/en{b}"/><xhtml:link rel="alternate" hreflang="x-default" href="{SITE}{b0}{b}"/></url>\n'
    put('sitemap.xml', sm + '</urlset>\n')
    # what the admin shows after publishing: which pages are up, and what is missing on the rest
    put('a/status.json', json.dumps(dict(asked=(feed.get('publish') or {}).get('asked'), base=BASE, live=LIVE, pages={c['id']: f'/camps/{c["slug"]}/' for c in PAGES.values()}, missing=[s | {'missing': [WHY[m] for m in s['missing']]} for s in skipped], warnings=warn), ensure_ascii=False, indent=1))
    man = OUT / 'a/files.json'; before = set(json.loads(man.read_text('utf8'))) if man.exists() else set(); gone = before - made
    for f in gone:
        q = OUT / f
        if q.is_file(): q.unlink()
    for f in sorted({(OUT / g).parent for g in gone}, key=lambda q: -len(q.parts)):
        if f != OUT and f.is_dir() and not any(f.iterdir()): f.rmdir()
    put('a/files.json', json.dumps(sorted(made | {'a/files.json'}), indent=0))
    wait = [q for q in size if not IMG[q][3]]
    if wait: warn.append(f'{len(wait)} photos are not sharpened yet, the next run tries again' + (f' ({UP.off})' if getattr(UP, 'off', '') else ''))
    print(f'{len(done)} pages: {len(PAGES)} camps, {len(CON)} cities, {len(TON)} types, {len(GUIDES)} guides, in 2 languages; {len(made)} files, {len(gone)} old files removed'); print('no page yet:', *(f'\n  {s["name"]}: {"，".join(WHY[m] for m in s["missing"])}' for s in skipped)); print('warnings:', *(warn or ['none']), sep='\n  ')
if __name__ == '__main__': main()
