/*
 * Campus Mate Importer — Figma plugin (main thread).
 * Builds editable screens from a capture JSON (Figma/imports/*.json):
 *   - every box, text, icon and image as its own layer (no screenshots)
 *   - buttons / chips / badges as components with a Label property
 *   - header / footer / sidebar as components (one variant per page state)
 *   - click targets wired as prototype interactions + flow starting points
 */
figma.showUI(__html__, { width: 440, height: 560, themeColors: true });

const log = (text, kind) => figma.ui.postMessage({ type: 'log', text, kind: kind || 'info' });

figma.ui.onmessage = async (msg) => {
  if (msg.type === 'import') {
    try {
      await importCapture(msg.data, msg.options || {});
    } catch (err) {
      log('Import stopped: ' + (err && err.stack ? err.stack : err), 'error');
    }
  }
  if (msg.type === 'close') figma.closePlugin();
};

// ------------------------------------------------------------------ helpers
const rgb = (c) => ({ r: c[0], g: c[1], b: c[2] });
const solid = (c) => ({ type: 'SOLID', color: rgb(c), opacity: c[3] == null ? 1 : c[3] });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BLEND = { multiply: 'MULTIPLY', screen: 'SCREEN', overlay: 'OVERLAY', darken: 'DARKEN', lighten: 'LIGHTEN', 'color-dodge': 'COLOR_DODGE', 'color-burn': 'COLOR_BURN', 'hard-light': 'HARD_LIGHT', 'soft-light': 'SOFT_LIGHT', difference: 'DIFFERENCE', exclusion: 'EXCLUSION', hue: 'HUE', saturation: 'SATURATION', color: 'COLOR', luminosity: 'LUMINOSITY' };

function invert(m) {
  const [[a, b, c], [d, e, f]] = m;
  const det = a * e - b * d || 1e-6;
  return [
    [e / det, -b / det, (b * f - c * e) / det],
    [-d / det, a / det, (c * d - a * f) / det]
  ];
}
function stops(list) {
  return list
    .slice()
    .sort((x, y) => x.p - y.p)
    .map((s) => ({ position: clamp(s.p, 0, 1), color: { r: s.c[0], g: s.c[1], b: s.c[2], a: s.c[3] } }));
}
function linearPaint(f, w, h) {
  const t = (f.angle * Math.PI) / 180;
  const dir = { x: Math.sin(t), y: -Math.cos(t) };
  const L = Math.abs(w * dir.x) + Math.abs(h * dir.y) || 1;
  const cx = w / 2, cy = h / 2;
  const s = { x: (cx - (dir.x * L) / 2) / w, y: (cy - (dir.y * L) / 2) / h };
  const e = { x: (cx + (dir.x * L) / 2) / w, y: (cy + (dir.y * L) / 2) / h };
  const v = { x: (-dir.y * L) / w, y: (dir.x * L) / h };
  const o = { x: s.x - 0.5 * v.x, y: s.y - 0.5 * v.y };
  const M = [[e.x - s.x, v.x, o.x], [e.y - s.y, v.y, o.y]];
  return { type: 'GRADIENT_LINEAR', gradientTransform: invert(M), gradientStops: stops(f.stops) };
}
function radialPaint(f) {
  const rx = f.rx || 0.5, ry = f.ry || 0.5;
  const [ax, ay] = f.at || [0.5, 0.5];
  const M = [[2 * rx, 0, ax - rx], [0, 2 * ry, ay - ry]];
  return { type: 'GRADIENT_RADIAL', gradientTransform: invert(M), gradientStops: stops(f.stops) };
}

// ------------------------------------------------------------------ fonts
const WEIGHT_WORDS = [['thin', 100], ['hairline', 100], ['extralight', 200], ['extra light', 200], ['ultralight', 200], ['light', 300], ['regular', 400], ['normal', 400], ['book', 400], ['medium', 500], ['semibold', 600], ['semi bold', 600], ['demibold', 600], ['extrabold', 800], ['extra bold', 800], ['ultrabold', 800], ['bold', 700], ['black', 900], ['heavy', 900]];
function styleWeight(style) {
  const s = style.toLowerCase();
  for (const [w, v] of WEIGHT_WORDS) if (s.replace('italic', '').trim().startsWith(w) || s.includes(w)) return v;
  return 400;
}
const FAMILY_FALLBACK = {
  georgia: ['Georgia', 'Gelasio', 'Playfair Display', 'Noto Serif'],
  arial: ['Arial', 'Arimo', 'Inter'],
  helvetica: ['Helvetica', 'Arimo', 'Inter'],
  monospace: ['Roboto Mono', 'Source Code Pro', 'Inter'],
  'sans-serif': ['Inter'],
  serif: ['Noto Serif', 'Playfair Display'],
  'system-ui': ['Inter']
};
let fontIndex = null;
const fontCache = new Map();
async function buildFontIndex() {
  if (fontIndex) return;
  fontIndex = new Map();
  for (const f of await figma.listAvailableFontsAsync()) {
    const key = f.fontName.family.toLowerCase();
    if (!fontIndex.has(key)) fontIndex.set(key, []);
    fontIndex.get(key).push(f.fontName);
  }
}
async function resolveFont(ff, fw, it) {
  const id = ff + '|' + fw + '|' + (it ? 1 : 0);
  if (fontCache.has(id)) return fontCache.get(id);
  const families = [ff].concat(FAMILY_FALLBACK[ff.toLowerCase()] || []).concat(['Inter']);
  let chosen = null;
  for (const fam of families) {
    const list = fontIndex.get(fam.toLowerCase());
    if (!list) continue;
    let best = null, score = 1e9;
    for (const fn of list) {
      const italic = /italic|oblique/i.test(fn.style);
      const sc = Math.abs(styleWeight(fn.style) - fw) + (italic === !!it ? 0 : 1000);
      if (sc < score) { score = sc; best = fn; }
    }
    if (best) { chosen = best; break; }
  }
  if (!chosen) chosen = { family: 'Inter', style: 'Regular' };
  try {
    await figma.loadFontAsync(chosen);
  } catch (e) {
    chosen = { family: 'Inter', style: 'Regular' };
    await figma.loadFontAsync(chosen);
  }
  if (chosen.family.toLowerCase() !== ff.toLowerCase() && !missingFonts.has(ff)) {
    missingFonts.add(ff);
    log('Font "' + ff + '" is not available in Figma, using ' + chosen.family + '.', 'warn');
  }
  fontCache.set(id, chosen);
  return chosen;
}
const missingFonts = new Set();

// ------------------------------------------------------------------ images
let ASSETS = {};
const hashCache = new Map();
async function imageHash(url) {
  if (hashCache.has(url)) return hashCache.get(url);
  const a = ASSETS[url];
  let hash = null;
  try {
    if (a && a.b64) hash = figma.createImage(figma.base64Decode(a.b64)).hash;
    else if (a && a.url && /^https?:/.test(a.url) && !/localhost|127\.0\.0\.1/.test(a.url)) hash = (await figma.createImageAsync(a.url)).hash;
  } catch (e) {
    log('Image not loaded: ' + url.slice(0, 80), 'warn');
  }
  hashCache.set(url, hash);
  return hash;
}
function scaleModeFor(size) {
  if (size === 'contain') return 'FIT';
  if (size === 'cover') return 'FILL';
  if (/^100% 100%$/.test(size)) return 'CROP';
  return 'FILL';
}

// ------------------------------------------------------------------ paints
async function paints(list, w, h) {
  const out = [];
  for (const f of list || []) {
    if (f.type === 'solid') out.push(solid(f.c));
    else if (f.type === 'linear') out.push(linearPaint(f, w, h));
    else if (f.type === 'radial') out.push(radialPaint(f));
    else if (f.type === 'image') {
      const a = ASSETS[f.url];
      if (a && a.svg) continue; // handled as a vector child
      const hash = await imageHash(f.url);
      if (hash) {
        const p = { type: 'IMAGE', imageHash: hash, scaleMode: scaleModeFor(f.size) };
        if (p.scaleMode === 'CROP') p.imageTransform = [[1, 0, 0], [0, 1, 0]];
        out.push(p);
      }
    }
  }
  return out;
}
function effects(list) {
  const out = [];
  for (const s of list || []) {
    if (s.bgblur) { out.push({ type: 'BACKGROUND_BLUR', radius: s.bgblur, visible: true }); continue; }
    out.push({
      type: s.inset ? 'INNER_SHADOW' : 'DROP_SHADOW',
      color: { r: s.c[0], g: s.c[1], b: s.c[2], a: s.c[3] },
      offset: { x: s.x, y: s.y },
      radius: s.blur,
      spread: s.spread,
      visible: true,
      blendMode: 'NORMAL'
    });
  }
  return out;
}
async function applyBox(node, n) {
  node.fills = await paints(n.fills, n.w, n.h);
  if (n.stroke) {
    node.strokes = [solid(n.stroke.c)];
    node.strokeAlign = 'INSIDE';
    const [t, r, b, l] = n.stroke.w;
    if (t === r && r === b && b === l) node.strokeWeight = t;
    else {
      node.strokeTopWeight = t; node.strokeRightWeight = r; node.strokeBottomWeight = b; node.strokeLeftWeight = l;
    }
    if (n.stroke.dash) node.dashPattern = [4, 4];
  } else node.strokes = [];
  if (n.r) {
    node.topLeftRadius = n.r[0]; node.topRightRadius = n.r[1]; node.bottomRightRadius = n.r[2]; node.bottomLeftRadius = n.r[3];
  }
  const fx = effects(n.fx);
  if (fx.length) node.effects = fx;
  if (n.op != null) node.opacity = n.op;
  if (n.blend && BLEND[n.blend]) node.blendMode = BLEND[n.blend];
}

// ------------------------------------------------------------------ build
let REACTIONS = [];
let ATOM_MAINS = {};
let REGION_MAINS = {};
let stats = { layers: 0, text: 0, images: 0, instances: 0 };

async function buildText(n, ox, oy) {
  const t = figma.createText();
  const fonts = [];
  for (const r of n.runs) fonts.push(await resolveFont(r.st.ff, r.st.fw, r.st.it));
  t.fontName = fonts[0];
  const chars = n.runs.map((r) => r.s).join('');
  t.characters = chars || ' ';
  let i = 0;
  n.runs.forEach((r, k) => {
    const a = i, b = i + r.s.length;
    i = b;
    if (b <= a) return;
    const st = r.st;
    t.setRangeFontName(a, b, fonts[k]);
    t.setRangeFontSize(a, b, Math.max(1, st.fs));
    t.setRangeFills(a, b, [solid(st.c)]);
    t.setRangeLineHeight(a, b, st.lh ? { unit: 'PIXELS', value: st.lh } : { unit: 'AUTO' });
    if (st.ls) t.setRangeLetterSpacing(a, b, { unit: 'PIXELS', value: st.ls });
    if (st.u) t.setRangeTextDecoration(a, b, st.u === 1 ? 'UNDERLINE' : 'STRIKETHROUGH');
    if (st.tt) t.setRangeTextCase(a, b, st.tt === 'U' ? 'UPPER' : st.tt === 'L' ? 'LOWER' : 'TITLE');
  });
  t.textAlignHorizontal = n.align === 'C' ? 'CENTER' : n.align === 'R' ? 'RIGHT' : n.align === 'J' ? 'JUSTIFIED' : 'LEFT';
  t.name = (n.name || chars).slice(0, 60);
  if (n.bw) {
    t.textAutoResize = 'HEIGHT';
    t.resize(Math.max(1, n.bw), Math.max(1, t.height));
    t.x = n.bx - ox;
  } else {
    t.textAutoResize = 'WIDTH_AND_HEIGHT';
    if (n.align === 'C') t.x = n.x + n.w / 2 - t.width / 2 - ox;
    else if (n.align === 'R') t.x = n.x + n.w - t.width - ox;
    else t.x = n.x - ox;
  }
  t.y = n.y + n.h / 2 - t.height / 2 - oy;
  stats.text++;
  return t;
}

function svgNode(svg, n, ox, oy) {
  let node;
  try {
    node = figma.createNodeFromSvg(svg);
    node.clipsContent = false;
    if (Math.abs(node.width - n.w) > 0.5 || Math.abs(node.height - n.h) > 0.5) node.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
  } catch (e) {
    node = figma.createRectangle();
    node.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
    node.fills = [];
  }
  node.name = n.name || 'icon';
  node.x = n.x - ox;
  node.y = n.y - oy;
  return node;
}

async function buildImage(n, ox, oy) {
  const a = ASSETS[n.url];
  if (a && a.svg) {
    const frame = figma.createFrame();
    frame.name = n.name || 'image';
    frame.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
    frame.fills = [];
    frame.clipsContent = true;
    frame.x = n.x - ox; frame.y = n.y - oy;
    try {
      const v = figma.createNodeFromSvg(a.svg);
      const s = n.fit === 'contain' ? Math.min(n.w / v.width, n.h / v.height) : Math.max(n.w / v.width, n.h / v.height);
      v.rescale(s);
      v.x = (n.w - v.width) / 2; v.y = (n.h - v.height) / 2;
      frame.appendChild(v);
    } catch (e) { /* keep empty frame */ }
    if (n.r) { frame.topLeftRadius = n.r[0]; frame.topRightRadius = n.r[1]; frame.bottomRightRadius = n.r[2]; frame.bottomLeftRadius = n.r[3]; }
    stats.images++;
    return frame;
  }
  const rect = figma.createRectangle();
  rect.name = n.name || 'image';
  rect.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
  rect.x = n.x - ox; rect.y = n.y - oy;
  const hash = await imageHash(n.url);
  if (hash) rect.fills = [{ type: 'IMAGE', imageHash: hash, scaleMode: n.fit === 'contain' ? 'FIT' : 'FILL' }];
  else rect.fills = [solid([0.85, 0.87, 0.83, 1])];
  if (n.r) { rect.topLeftRadius = n.r[0]; rect.topRightRadius = n.r[1]; rect.bottomRightRadius = n.r[2]; rect.bottomLeftRadius = n.r[3]; }
  if (n.op != null) rect.opacity = n.op;
  stats.images++;
  return rect;
}

async function addSvgBackgrounds(frame, n) {
  for (const f of n.fills || []) {
    if (f.type !== 'image') continue;
    const a = ASSETS[f.url];
    if (!a || !a.svg) continue;
    try {
      const v = figma.createNodeFromSvg(a.svg);
      v.name = 'background';
      const s = f.size === 'contain' ? Math.min(n.w / v.width, n.h / v.height) : Math.max(n.w / v.width, n.h / v.height);
      v.rescale(s);
      v.x = (n.w - v.width) / 2; v.y = (n.h - v.height) / 2;
      frame.insertChild(0, v);
    } catch (e) { /* ignore */ }
  }
}

function queueReaction(node, n) {
  if (n.click && n.click.to) REACTIONS.push({ node, to: n.click.to });
}

async function buildNode(n, ox, oy, ctx) {
  stats.layers++;
  if (n.t === 'text') return buildText(n, ox, oy);
  if (n.t === 'svg') return svgNode(n.svg, n, ox, oy);
  if (n.t === 'img') return buildImage(n, ox, oy);
  if (n.t === 'atom') {
    const main = ATOM_MAINS[n.sig];
    if (main && !(ctx && ctx.inAtomMain === n.sig)) {
      const inst = main.comp.createInstance();
      inst.x = n.x - ox; inst.y = n.y - oy;
      inst.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
      await overrideAtom(inst, n, main);
      stats.instances++;
      queueReaction(inst, n);
      return inst;
    }
  }
  if (n.regionSig && REGION_MAINS[n.regionSig] && !(ctx && ctx.inRegion === n.regionSig)) {
    const main = REGION_MAINS[n.regionSig];
    const inst = main.comp.createInstance();
    inst.x = n.x - ox; inst.y = n.y - oy;
    await overrideTree(inst, n, main.data);
    stats.instances++;
    queueReaction(inst, n);
    return inst;
  }
  const frame = figma.createFrame();
  frame.name = n.region ? n.region : n.name || 'box';
  frame.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
  frame.x = n.x - ox; frame.y = n.y - oy;
  frame.clipsContent = !!n.clip;
  await applyBox(frame, n);
  await addSvgBackgrounds(frame, n);
  for (const k of n.kids || []) {
    const child = await buildNode(k, n.x, n.y, ctx);
    frame.appendChild(child);
  }
  queueReaction(frame, n);
  return frame;
}

// ---------------- atoms (buttons, chips, badges) as auto-layout components
async function buildAtomMain(a) {
  const n = a.node;
  const c = figma.createComponent();
  c.name = a.name;
  c.layoutMode = n.dir === 'V' ? 'VERTICAL' : 'HORIZONTAL';
  c.primaryAxisSizingMode = 'FIXED';
  c.counterAxisSizingMode = 'FIXED';
  const sw = n.stroke ? n.stroke.w : [0, 0, 0, 0];
  c.paddingTop = Math.max(0, n.pad[0] + sw[0]);
  c.paddingRight = Math.max(0, n.pad[1] + sw[1]);
  c.paddingBottom = Math.max(0, n.pad[2] + sw[2]);
  c.paddingLeft = Math.max(0, n.pad[3] + sw[3]);
  c.itemSpacing = n.gap || 0;
  c.primaryAxisAlignItems = n.pa || 'CENTER';
  c.counterAxisAlignItems = n.ca || 'CENTER';
  c.resize(Math.max(1, n.w), Math.max(1, n.h));
  c.clipsContent = false;
  await applyBox(c, n);
  const textKeys = [];
  for (const k of n.kids || []) {
    let child;
    if (k.t === 'text') {
      child = await buildText(Object.assign({}, k, { bw: null }), 0, 0);
      c.appendChild(child);
      const key = c.addComponentProperty(textKeys.length ? 'Label ' + (textKeys.length + 1) : 'Label', 'TEXT', child.characters);
      child.componentPropertyReferences = { characters: key };
      textKeys.push(key);
    } else if (k.t === 'svg') {
      child = svgNode(k.svg, k, 0, 0);
      c.appendChild(child);
    }
  }
  c.description = 'From the Campus Mate site (' + n.name + '). Used ' + a.count + '× in this import.';
  return { comp: c, data: n, textKeys };
}
async function overrideAtom(inst, n, main) {
  const props = {};
  let ti = 0;
  for (const k of n.kids || []) {
    if (k.t !== 'text') continue;
    const key = main.textKeys[ti++];
    if (key) props[key] = k.runs.map((r) => r.s).join('');
  }
  if (Object.keys(props).length) {
    try { inst.setProperties(props); } catch (e) { /* keep main text */ }
  }
}

// ---------------- regions (header, footer, sidebar) as components with overrides
async function overrideTree(fig, data, mainData) {
  if (!fig || !data || !mainData) return;
  if (data.t === 'text' && fig.type === 'TEXT') {
    const chars = data.runs.map((r) => r.s).join('');
    const mainChars = mainData.runs ? mainData.runs.map((r) => r.s).join('') : '';
    if (chars !== mainChars || JSON.stringify(data.runs) !== JSON.stringify(mainData.runs)) {
      const fonts = fig.getRangeAllFontNames(0, fig.characters.length);
      for (const f of fonts) await figma.loadFontAsync(f);
      if (chars !== mainChars) fig.characters = chars || ' ';
      fig.fills = [solid(data.runs[0].st.c)];
    }
    return;
  }
  if (data.t === 'atom' && fig.type === 'INSTANCE') {
    const want = ATOM_MAINS[data.sig];
    const current = want ? await fig.getMainComponentAsync() : null;
    if (want && current && current.id !== want.comp.id) {
      try { fig.swapComponent(want.comp); } catch (e) { /* keep */ }
    }
    if (want) await overrideAtom(fig, data, want);
    return;
  }
  if (data.t === 'box' && 'fills' in fig) {
    if (JSON.stringify(data.fills || null) !== JSON.stringify(mainData.fills || null)) fig.fills = await paints(data.fills, data.w, data.h);
    if (JSON.stringify(data.stroke || null) !== JSON.stringify(mainData.stroke || null)) fig.strokes = data.stroke ? [solid(data.stroke.c)] : [];
    if ((data.op == null ? 1 : data.op) !== (mainData.op == null ? 1 : mainData.op)) fig.opacity = data.op == null ? 1 : data.op;
  }
  const kids = data.kids || [];
  const mk = mainData.kids || [];
  if ('children' in fig) {
    for (let i = 0; i < kids.length && i < fig.children.length; i++) await overrideTree(fig.children[i], kids[i], mk[i]);
  }
}
async function buildRegionMain(region, variant) {
  const n = variant.main;
  const c = figma.createComponent();
  c.resize(Math.max(1, n.w), Math.max(1, n.h));
  c.clipsContent = !!n.clip;
  await applyBox(c, n);
  for (const k of n.kids || []) c.appendChild(await buildNode(k, n.x, n.y, { inRegion: n.regionSig }));
  c.name = variant.screenName;
  return { comp: c, data: n };
}

// ------------------------------------------------------------------ pages & layout
async function ensurePage(name, replace) {
  const existing = figma.root.children.find((p) => p.name === name);
  if (existing && replace) {
    if (figma.currentPage === existing) await figma.setCurrentPageAsync(figma.root.children.find((p) => p !== existing) || figma.createPage());
    existing.remove();
  } else if (existing) return existing;
  const p = figma.createPage();
  p.name = name;
  return p;
}
function label(text, x, y, size) {
  const t = figma.createText();
  t.fontName = { family: 'Inter', style: 'Bold' };
  t.characters = text;
  t.fontSize = size || 32;
  t.x = x; t.y = y;
  t.fills = [solid([0.11, 0.19, 0.17, 1])];
  return t;
}

async function importCapture(data, options) {
  if (!data || data.format !== 'campus-mate-figma/1') throw new Error('This file is not a Campus Mate capture (format campus-mate-figma/1).');
  ASSETS = data.assets || {};
  REACTIONS = []; ATOM_MAINS = {}; REGION_MAINS = {};
  stats = { layers: 0, text: 0, images: 0, instances: 0 };
  hashCache.clear();
  log('Importing "' + data.name + '": ' + data.screens.length + ' screens…');
  await buildFontIndex();
  await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });
  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });

  const replace = options.replace !== false;
  const compPage = await ensurePage('Components · ' + data.name, replace);
  const screenPage = await ensurePage('Screens · ' + data.name, replace);

  // components
  await figma.setCurrentPageAsync(compPage);
  compPage.appendChild(label('Buttons, chips & badges', 0, -120, 40));
  let x = 0, y = 0, rowH = 0;
  const atoms = (data.atoms || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  for (const a of atoms) {
    const main = await buildAtomMain(a);
    ATOM_MAINS[a.sig] = main;
    if (x + main.comp.width > 1800) { x = 0; y += rowH + 48; rowH = 0; }
    main.comp.x = x; main.comp.y = y;
    x += main.comp.width + 48;
    rowH = Math.max(rowH, main.comp.height);
  }
  log(atoms.length + ' button / badge components created.');

  let ry = y + rowH + 240;
  for (const region of data.regions || []) {
    compPage.appendChild(label(region.name, 0, ry, 40));
    ry += 80;
    const mains = [];
    for (const v of region.variants) {
      const m = await buildRegionMain(region, v);
      REGION_MAINS[v.sig] = m;
      mains.push(m);
    }
    if (mains.length > 1) {
      mains.forEach((m) => { m.comp.name = 'Page=' + m.comp.name.replace(/[=,]/g, ' '); });
      const set = figma.combineAsVariants(mains.map((m) => m.comp), compPage);
      set.name = region.name;
      set.layoutMode = 'VERTICAL';
      set.itemSpacing = 40;
      set.paddingTop = set.paddingBottom = set.paddingLeft = set.paddingRight = 40;
      set.x = 0; set.y = ry;
      ry += set.height + 160;
    } else {
      mains[0].comp.name = region.name;
      mains[0].comp.x = 0; mains[0].comp.y = ry;
      ry += mains[0].comp.height + 160;
    }
  }
  log((data.regions || []).length + ' header / footer components created.');

  // screens
  await figma.setCurrentPageAsync(screenPage);
  const SCREEN = {};
  let sx = 0;
  for (const s of data.screens) {
    const frame = figma.createFrame();
    frame.name = s.name;
    frame.resize(s.w, Math.max(s.h, s.vh || 900));
    frame.x = sx; frame.y = 0;
    frame.clipsContent = true;
    const bodyFills = await paints(s.root.fills, s.w, s.h);
    frame.fills = [solid(s.bg)].concat(bodyFills);
    for (const k of s.root.kids || []) frame.appendChild(await buildNode(k, 0, 0, null));
    // fixed elements stay on screen while the prototype scrolls
    let fixedCount = 0;
    for (const f of s.fixed || []) {
      const node = await buildNode(f, 0, 0, null);
      node.name = (node.name || 'Fixed') + ' (fixed)';
      frame.appendChild(node);
      fixedCount++;
    }
    for (const h of (data.helpers || []).filter((h) => h.screen === s.id)) {
      const chip = figma.createFrame();
      chip.layoutMode = 'HORIZONTAL'; chip.primaryAxisSizingMode = 'AUTO'; chip.counterAxisSizingMode = 'AUTO';
      chip.name = 'Prototype helper (not part of the site)';
      chip.paddingTop = chip.paddingBottom = 12; chip.paddingLeft = chip.paddingRight = 18;
      chip.cornerRadius = 999;
      chip.fills = [solid([0.96, 0.62, 0.2, 1])];
      const t = figma.createText();
      t.fontName = { family: 'Inter', style: 'Bold' };
      t.characters = h.label; t.fontSize = 14;
      chip.appendChild(t);
      frame.appendChild(chip);
      chip.x = 24; chip.y = (s.vh || 900) - chip.height - 24;
      fixedCount++;
      REACTIONS.push({ node: chip, to: h.to });
    }
    if (fixedCount) {
      try { frame.numberOfFixedChildren = fixedCount; } catch (e) {
        for (const c of frame.children.slice(-fixedCount)) { try { c.scrollBehavior = 'FIXED'; } catch (e2) { /* ignore */ } }
      }
    }
    SCREEN[s.id] = frame;
    sx += s.w + 200;
    log('Built ' + s.name);
  }

  // prototype links
  let linked = 0, skipped = 0, lastReactionError = '';
  for (const r of REACTIONS) {
    const dest = SCREEN[r.to];
    if (!dest) continue;
    const transition = { type: 'DISSOLVE', easing: { type: 'EASE_OUT' }, duration: 0.2 };
    const base = { type: 'NODE', destinationId: dest.id, navigation: 'NAVIGATE', transition };
    const attempts = [
      [{ trigger: { type: 'ON_CLICK' }, actions: [Object.assign({ resetScrollPosition: true }, base)] }],
      [{ trigger: { type: 'ON_CLICK' }, actions: [Object.assign({ preserveScrollPosition: false }, base)] }],
      [{ trigger: { type: 'ON_CLICK' }, action: Object.assign({ preserveScrollPosition: false }, base) }]
    ];
    let ok = false;
    for (const a of attempts) {
      try { await r.node.setReactionsAsync(a); ok = true; break; } catch (e) { lastReactionError = String(e); }
    }
    if (ok) linked++; else skipped++;
  }
  screenPage.flowStartingPoints = (data.flows || [])
    .filter((f) => SCREEN[f.start])
    .map((f) => ({ nodeId: SCREEN[f.start].id, name: f.name }));

  figma.viewport.scrollAndZoomIntoView([SCREEN[data.screens[0].id]]);
  log('Done: ' + data.screens.length + ' screens, ' + stats.layers + ' layers, ' + stats.text + ' text layers, ' + stats.instances + ' component instances, ' + linked + ' prototype links' + (skipped ? ' (' + skipped + ' skipped)' : '') + '.', 'ok');
  if (skipped) log('Some links could not be set: ' + lastReactionError, 'warn');
  log('Press Present (▶) on the "' + screenPage.name + '" page and pick a flow to click through.', 'ok');
}
