"""
Capture a Campus Mate user journey into a Figma import file.

Runs the standalone site (index.html) in Chrome, walks the journey defined in a
flow file, serializes every screen with capture-dom.js and writes one JSON file
that the "Campus Mate Importer" Figma plugin turns into components, screens and
prototype links.

Usage (from the project root, with the site served on http://localhost:8765):
    python Figma/capture/capture_flow.py Figma/capture/flows/individual.json Figma/imports/individual-cycle.json
"""
import asyncio, base64, hashlib, io, json, os, sys, urllib.parse
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CAMPUS_URL', 'http://localhost:8765/index.html')
SITE_ROOT = os.environ.get('CAMPUS_ROOT', os.getcwd())
CHROME = os.environ.get('CHROME_PATH')
VIEW_W, VIEW_H = 1440, 900

STOP_MOTION = """
*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important;
  transition-duration: 0s !important; transition-delay: 0s !important; scroll-behavior: auto !important; caret-color: transparent !important; }
"""


async def run_step(pg, step):
    kind = step['do']
    frame = pg.frame_locator('#campus-page')
    if kind == 'goto':
        await pg.evaluate('(r) => window.CampusNavigate(r)', step['route'])
    elif kind == 'click':
        await frame.locator(step['sel']).first.click()
    elif kind == 'fill':
        await frame.locator(step['sel']).first.fill(step['value'])
    elif kind == 'select':
        await frame.locator(step['sel']).first.select_option(step['value'])
    elif kind == 'check':
        loc = frame.locator(step['sel']).first
        if not await loc.is_checked():
            await loc.click()
    elif kind == 'wait':
        pass
    await pg.wait_for_timeout(step.get('ms', 900))


async def settle(pg):
    """Trigger scroll reveals, stop motion and return to the top of the page."""
    fr = pg.frames[1]
    await fr.add_style_tag(content=STOP_MOTION)
    h = await fr.evaluate('document.documentElement.scrollHeight')
    y = 0
    while y < h:
        await fr.evaluate('(y) => window.scrollTo(0, y)', y)
        await pg.wait_for_timeout(120)
        y += VIEW_H // 2
    await fr.evaluate('window.scrollTo(0, 0)')
    await pg.wait_for_timeout(500)
    # elements still waiting for an intersection observer: show them as they appear once revealed
    await fr.evaluate("""() => {
        for (const el of document.querySelectorAll('.reveal,[data-reveal],.fade-in,.animate')) {
            el.classList.add('visible', 'is-visible', 'revealed', 'in-view', 'show');
        }
        // Campus Mate home: text reveals switch off again once they leave the viewport
        for (const el of document.querySelectorAll('.text-reveal-ready')) el.classList.add('text-reveal-visible');
    }""")
    await pg.wait_for_timeout(200)


async def main(flow_path, out_path):
    flow = json.load(open(flow_path))
    capture_js = open(os.path.join(HERE, 'capture-dom.js')).read().strip().rstrip(';')
    screens, shots = [], []
    async with async_playwright() as p:
        launch = {'args': ['--no-sandbox']}
        if CHROME:
            launch['executable_path'] = CHROME
        browser = await p.chromium.launch(**launch)
        pg = await browser.new_page(viewport={'width': VIEW_W, 'height': VIEW_H})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(BASE + '#' + urllib.parse.quote(flow.get('startRoute', 'public/index.html'), safe=''))
        await pg.wait_for_timeout(1500)
        for i, sc in enumerate(flow['screens']):
            for step in sc.get('before', []):
                await run_step(pg, step)
            await settle(pg)
            fr = pg.frames[1]
            route = await pg.evaluate('window.CampusRoute')
            nxt = sc.get('next')
            if nxt:
                await pg.frame_locator('#campus-page').locator(nxt['sel']).first.evaluate(
                    "(el, id) => el.setAttribute('data-fig-next', id)", nxt['to'])
            data = await fr.evaluate(capture_js + '({})')
            data.update(id=sc['id'], name=sc['name'], route=route, group=sc.get('group', ''), note=sc.get('note', ''))
            shot = os.path.join(os.path.dirname(out_path), 'reference', sc['id'] + '.png')
            os.makedirs(os.path.dirname(shot), exist_ok=True)
            await pg.screenshot(path=shot)
            screens.append(data)
            print(f"[{i + 1}/{len(flow['screens'])}] {sc['id']:28s} {route}  {data['w']}x{data['h']}", flush=True)
            if nxt and nxt.get('click', True):
                await pg.frame_locator('#campus-page').locator(nxt['sel']).first.click()
                await pg.wait_for_timeout(nxt.get('ms', 1500))
        await browser.close()
        if errors:
            print('page errors:', errors[:5])
    build(flow, screens, out_path)


# ---------------------------------------------------------------- post-processing
def route_base(r):
    return (r or '').split('?')[0].split('#')[0]


def resolve_links(flow, screens):
    """Turn hrefs and flow 'next' marks into screen ids."""
    order = {s['id']: i for i, s in enumerate(screens)}
    by_base = {}
    for s in screens:
        by_base.setdefault(route_base(s['route']), []).append(s['id'])
    nexts = {sc['id']: sc.get('next', {}).get('to') for sc in flow['screens']}

    def target_for(cur, route):
        cands = by_base.get(route_base(route))
        if not cands:
            return None
        i = order[cur]
        after = [c for c in cands if order[c] > i]
        if after:
            return after[0]
        before = [c for c in cands if order[c] <= i]
        return before[-1] if before else None

    count = 0

    def visit(node, cur):
        nonlocal count
        c = node.get('click')
        if c:
            to = None
            if c.get('next'):
                to = nexts.get(cur)
            elif c.get('route'):
                to = target_for(cur, c['route'])
            if to and to != cur:
                c['to'] = to
                count += 1
        for k in node.get('kids', []) or []:
            visit(k, cur)

    for s in screens:
        visit(s['root'], s['id'])
        for f in s['fixed']:
            visit(f, s['id'])
    return count


def strip_meta(node):
    """Signature of a node tree for component grouping (structure + geometry, no text/colours)."""
    t = node['t']
    if t == 'text':
        return 'T'
    if t == 'svg':
        return 'S'
    if t == 'img':
        return 'I'
    if t == 'atom':
        return 'A' + atom_sig(node)[:8]
    kids = ','.join(strip_meta(k) for k in node.get('kids', []) or [])
    return 'B[' + kids + ']'


def geom(node, ox, oy):
    out = [round(node['x'] - ox), round(node['y'] - oy), round(node['w']), round(node['h'])]
    for k in node.get('kids', []) or []:
        if k['t'] in ('text',):
            continue
        out += geom(k, ox, oy)
    return out


def style_key(node):
    keys = ('fills', 'stroke', 'r', 'fx', 'op', 'pad', 'gap', 'dir', 'ca', 'pa', 'tag')
    return {k: node.get(k) for k in keys}


def atom_sig(node):
    kid_desc = []
    for k in node.get('kids', []):
        if k['t'] == 'text':
            st = dict(k['runs'][0]['st'])
            kid_desc.append(['T', st])
        elif k['t'] == 'svg':
            kid_desc.append(['S', hashlib.md5(k['svg'].encode()).hexdigest()[:10], round(k['w']), round(k['h'])])
    payload = json.dumps([style_key(node), kid_desc], sort_keys=True)
    return hashlib.md5(payload.encode()).hexdigest()[:12]


def collect_atoms(screens):
    atoms = {}

    def visit(node, where):
        if node['t'] == 'atom':
            sig = atom_sig(node)
            node['sig'] = sig
            a = atoms.setdefault(sig, {'sig': sig, 'count': 0, 'main': node, 'where': where})
            a['count'] += 1
        for k in node.get('kids', []) or []:
            visit(k, where)

    for s in screens:
        visit(s['root'], s['id'])
        for f in s['fixed']:
            visit(f, s['id'])
    named = {}
    for a in atoms.values():
        m = a['main']
        texts = [k['runs'][0]['s'] for k in m.get('kids', []) if k['t'] == 'text']
        base = (m.get('tag') or 'atom')
        cls = m['name'].split('.', 1)[1].replace('.', ' ') if '.' in m['name'] else ''
        kind = 'Button' if base in ('button', 'a') else 'Badge'
        title = (cls or (texts[0] if texts else 'icon'))[:28].strip()
        name = f"{kind} / {title}"
        n = named.get(name, 0)
        named[name] = n + 1
        a['name'] = name if n == 0 else f"{name} {n + 1}"
    return atoms


def collect_regions(screens):
    groups = {}
    for s in screens:
        for holder in [s['root']['kids'] if s['root'].get('kids') else [], s['fixed']]:
            stack = list(holder)
            while stack:
                n = stack.pop()
                if n.get('region'):
                    sig = hashlib.md5((n['region'] + strip_meta(n) + json.dumps(geom(n, n['x'], n['y']))).encode()).hexdigest()[:12]
                    n['regionSig'] = sig
                    g = groups.setdefault(n['region'] + '|' + s.get('group', ''), {})
                    g.setdefault(sig, {'sig': sig, 'main': n, 'screen': s['id'], 'screenName': s['name'], 'uses': 0})
                    g[sig]['uses'] += 1
                    continue
                stack.extend(n.get('kids', []) or [])
    out = []
    for key, variants in groups.items():
        region, group = key.split('|')
        out.append({'name': f"{region} / {group or 'Site'}", 'region': region, 'variants': list(variants.values())})
    return out


def embed_images(screens):
    """Local files become base64 (resized for their largest on-screen size); remote URLs stay URLs."""
    from PIL import Image
    want = {}
    for s in screens:
        for url, d in s['images'].items():
            w = want.setdefault(url, {'w': 0, 'h': 0})
            w['w'] = max(w['w'], d['w'])
            w['h'] = max(w['h'], d['h'])
    assets, total = {}, 0
    for url, d in want.items():
        key = hashlib.md5(url.encode()).hexdigest()[:12]
        entry = {'url': url}
        local = None
        if url.startswith('data:'):
            head, b64 = url.split(',', 1)
            entry = {'mime': head[5:].split(';')[0], 'b64': b64}
        else:
            pu = urllib.parse.urlparse(url)
            if pu.hostname in ('localhost', '127.0.0.1'):
                local = os.path.join(SITE_ROOT, urllib.parse.unquote(pu.path.lstrip('/')))
        if local and os.path.exists(local):
            if local.lower().endswith('.svg'):
                entry = {'svg': open(local, encoding='utf-8').read()}
            else:
                im = Image.open(local)
                scale = min(1.0, max(2 * d['w'] / im.width, 2 * d['h'] / im.height, 0.05))
                if scale < 1:
                    im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.LANCZOS)
                buf = io.BytesIO()
                if im.mode in ('RGBA', 'LA', 'P') and 'A' in im.getbands() or (im.mode == 'P' and 'transparency' in im.info):
                    im.save(buf, 'PNG')
                    mime = 'image/png'
                else:
                    im.convert('RGB').save(buf, 'JPEG', quality=86)
                    mime = 'image/jpeg'
                entry = {'mime': mime, 'b64': base64.b64encode(buf.getvalue()).decode(), 'file': os.path.basename(local)}
        elif local:
            entry = {'missing': url}
        total += len(entry.get('b64', ''))
        assets[url] = {'key': key, **entry}
    return assets, total


def collapse_runways(s):
    """Remove the empty scroll distance behind pinned (sticky) sections."""
    runs = []
    for c in sorted(s.get('collapses', []), key=lambda c: c['start']):
        if runs and c['start'] < runs[-1]['end']:
            runs[-1]['end'] = max(runs[-1]['end'], c['end'])
        else:
            runs.append(dict(c))
    for c in reversed(runs):
        start, end = c['start'], c['end']
        amount = end - start

        def fix(node):
            kids = []
            for k in node.get('kids', []) or []:
                top, bottom = k['y'], k['y'] + k['h']
                if top >= start - 0.5 and bottom <= end + 0.5 and top < end - 0.5:
                    continue  # lives only in the runway
                if top >= end - 0.5:
                    shift(k, -amount)
                else:
                    if bottom > start and bottom >= end - 0.5:
                        k['h'] = max(start - top, k['h'] - amount)
                    fix(k)
                kids.append(k)
            if 'kids' in node:
                node['kids'] = kids

        def shift(node, d):
            node['y'] = round(node['y'] + d, 1)
            for k in node.get('kids', []) or []:
                shift(k, d)

        root = s['root']
        if root.get('h', 0) > start:
            root['h'] = max(start, root['h'] - amount)
        fix(root)
        s['h'] = round(s['h'] - amount)
    s.pop('collapses', None)
    return sum(c['end'] - c['start'] for c in runs)


def build(flow, screens, out_path):
    for s in screens:
        saved = collapse_runways(s)
        if saved:
            print(f"  {s['id']}: collapsed {round(saved)}px of pinned scroll runway")
    links = resolve_links(flow, screens)
    atoms = collect_atoms(screens)
    regions = collect_regions(screens)
    assets, size = embed_images(screens)
    fonts = sorted({f for s in screens for f in s['fonts']})
    for s in screens:
        s.pop('images', None)
        s.pop('fonts', None)
    out = {
        'format': 'campus-mate-figma/1',
        'name': flow['name'],
        'viewport': {'w': VIEW_W, 'h': VIEW_H},
        'fonts': fonts,
        'assets': assets,
        'atoms': [{'sig': a['sig'], 'name': a['name'], 'count': a['count'], 'node': a['main']} for a in atoms.values()],
        'regions': regions,
        'screens': screens,
        'flows': flow.get('flows', []),
        'helpers': flow.get('helpers', [])
    }
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f"\nwrote {out_path}: {len(screens)} screens, {len(atoms)} atom components, "
          f"{sum(len(r['variants']) for r in regions)} region variants, {links} prototype links, "
          f"{len(assets)} images ({size // 1024} KB embedded), fonts: {fonts}")


if __name__ == '__main__':
    asyncio.run(main(sys.argv[1], sys.argv[2]))
