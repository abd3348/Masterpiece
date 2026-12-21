/*
 * Campus Mate → Figma capture.
 * Runs inside a rendered page and returns a JSON tree of editable layers:
 * boxes (fills, gradients, borders, radii, shadows, clipping), text blocks with
 * styled runs, inline SVG, images, form fields, "atoms" (buttons, chips, badges)
 * and "regions" (header, footer, sidebar) so the importer can turn them into
 * components. Clickable elements carry their link target for prototyping.
 */
(function captureDom(options) {
  'use strict';
  options = options || {};
  const doc = document;
  const win = window;
  const SX = win.scrollX;
  const SY = win.scrollY;
  const images = {}; // url -> {w, h} biggest displayed size
  const fonts = {};
  const fixed = [];
  const collapses = [];

  // ---------- colour parsing through canvas (handles rgb, color(), oklch, color-mix) ----------
  const cv = doc.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();
  function color(str) {
    if (!str || str === 'transparent' || str === 'none') return null;
    if (colorCache.has(str)) return colorCache.get(str);
    let out = null;
    const m = str.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
      out = [p[0] / 255, p[1] / 255, p[2] / 255, p.length > 3 ? p[3] : 1];
    } else {
      cx.fillStyle = '#010203';
      cx.fillStyle = str;
      const a = cx.fillStyle;
      cx.fillStyle = '#fefdfc';
      cx.fillStyle = str;
      if (a !== cx.fillStyle) { colorCache.set(str, null); return null; } // not a colour
      cx.clearRect(0, 0, 1, 1);
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      out = [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
    }
    out = out.map((v) => Math.round(v * 1000) / 1000);
    if (out[3] === 0) out = null;
    colorCache.set(str, out);
    return out;
  }

  // ---------- helpers ----------
  const px = (v) => parseFloat(v) || 0;
  const r1 = (v) => Math.round(v * 10) / 10;
  function splitTop(str, sep = ',') {
    const out = [];
    let depth = 0, cur = '';
    for (const ch of str) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === sep && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function absUrl(u) {
    try { return new URL(u, doc.baseURI).href; } catch (e) { return u; }
  }
  function noteImage(url, w, h) {
    const i = images[url] || (images[url] = { w: 0, h: 0 });
    i.w = Math.max(i.w, Math.ceil(w));
    i.h = Math.max(i.h, Math.ceil(h));
  }
  function rect(el) {
    const r = el.getBoundingClientRect();
    return { x: r1(r.left + SX), y: r1(r.top + SY), w: r1(r.width), h: r1(r.height) };
  }
  function label(el) {
    const tag = el.tagName.toLowerCase();
    let s = tag;
    if (el.id) s += '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    if (cls.length) s += '.' + cls.join('.');
    return s;
  }

  // ---------- gradients ----------
  function parseStops(parts, len) {
    const stops = [];
    const pos = (v) => (v == null ? null : v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v) / (len || 1));
    for (const p of parts) {
      const m = p.match(/^(.*?)(?:\s+(-?[\d.]+%|-?[\d.]+px))?(?:\s+(-?[\d.]+%|-?[\d.]+px))?$/);
      if (!m) continue;
      const c = color(m[1].trim());
      stops.push({ c: c || [0, 0, 0, 0], p: pos(m[2]) });
      if (m[3]) stops.push({ c: c || [0, 0, 0, 0], p: pos(m[3]) });
    }
    // distribute missing positions
    if (!stops.length) return stops;
    if (stops[0].p == null) stops[0].p = 0;
    if (stops[stops.length - 1].p == null) stops[stops.length - 1].p = 1;
    for (let i = 1; i < stops.length; i++) {
      if (stops[i].p != null) continue;
      let j = i;
      while (stops[j].p == null) j++;
      const a = stops[i - 1].p, b = stops[j].p;
      for (let k = i; k < j; k++) stops[k].p = a + ((b - a) * (k - i + 1)) / (j - i + 1);
    }
    return stops.map((s) => ({ c: s.c, p: Math.max(0, Math.min(1, s.p)) }));
  }
  const KW = { left: 0, center: 0.5, right: 1, top: 0, bottom: 1 };
  function posPair(txt) {
    const t = txt.trim().split(/\s+/);
    const v = (w, axis) => (w == null ? 0.5 : w.endsWith('%') ? parseFloat(w) / 100 : KW[w] != null ? KW[w] : 0.5);
    if (t.length === 1) { if (t[0] === 'top' || t[0] === 'bottom') return [0.5, KW[t[0]]]; return [v(t[0]), 0.5]; }
    let a = t[0], b = t[1];
    if (a === 'top' || a === 'bottom' || b === 'left' || b === 'right') { const z = a; a = b; b = z; }
    return [v(a), v(b)];
  }
  function gradient(str, r) {
    r = r || { w: 100, h: 100 };
    const lin = str.match(/^(repeating-)?linear-gradient\((.*)\)$/s);
    if (lin) {
      const parts = splitTop(lin[2]);
      let angle = 180;
      const first = parts[0];
      if (/^-?[\d.]+(deg|turn|rad)$/.test(first)) {
        angle = first.endsWith('turn') ? parseFloat(first) * 360 : first.endsWith('rad') ? (parseFloat(first) * 180) / Math.PI : parseFloat(first);
        parts.shift();
      } else if (/^to /.test(first)) {
        const d = first.slice(3).trim();
        const map = { top: 0, right: 90, bottom: 180, left: 270, 'top right': 45, 'right top': 45, 'bottom right': 135, 'right bottom': 135, 'bottom left': 225, 'left bottom': 225, 'top left': 315, 'left top': 315 };
        angle = map[d] != null ? map[d] : 180;
        parts.shift();
      }
      const a = (angle * Math.PI) / 180;
      const len = Math.abs(r.w * Math.sin(a)) + Math.abs(r.h * Math.cos(a));
      return { type: 'linear', angle, stops: parseStops(parts, len) };
    }
    const rad = str.match(/^(repeating-)?radial-gradient\((.*)\)$/s);
    if (rad) {
      const parts = splitTop(rad[2]);
      let at = [0.5, 0.5], circle = false, extent = 'farthest-corner';
      const firstTok = parts[0].split(/\s+(?![^(]*\))/)[0];
      if (!color(firstTok) && !color(parts[0].replace(/\s+-?[\d.]+(%|px)$/, ''))) {
        const head = parts.shift();
        const atm = head.match(/at\s+(.*)$/);
        if (atm) at = posPair(atm[1]);
        circle = /circle/.test(head);
        const ex = head.match(/(closest-side|closest-corner|farthest-side|farthest-corner)/);
        if (ex) extent = ex[1];
      }
      // radius of the gradient ellipse (CSS default: farthest-corner)
      const dx = Math.max(at[0], 1 - at[0]) * r.w, dy = Math.max(at[1], 1 - at[1]) * r.h;
      let rx = dx, ry = dy;
      if (extent === 'farthest-corner') { rx = dx * Math.SQRT2; ry = dy * Math.SQRT2; }
      if (extent.startsWith('closest')) { rx = Math.min(at[0], 1 - at[0]) * r.w; ry = Math.min(at[1], 1 - at[1]) * r.h; }
      if (circle) { const m = extent === 'farthest-corner' ? Math.hypot(dx, dy) : Math.max(rx, ry); rx = ry = m; }
      return { type: 'radial', at, rx: rx / r.w, ry: ry / r.h, stops: parseStops(parts, Math.max(rx, ry)) };
    }
    return null;
  }

  // ---------- box paint ----------
  function bgLayers(cs, r) {
    const fills = [];
    const bc = color(cs.backgroundColor);
    if (bc) fills.push({ type: 'solid', c: bc });
    const bi = cs.backgroundImage;
    if (bi && bi !== 'none') {
      const layers = splitTop(bi);
      const sizes = splitTop(cs.backgroundSize);
      const posx = splitTop(cs.backgroundPositionX);
      const posy = splitTop(cs.backgroundPositionY);
      // CSS lists top layer first; Figma wants bottom first.
      for (let i = layers.length - 1; i >= 0; i--) {
        const l = layers[i];
        const u = l.match(/^url\(["']?(.*?)["']?\)$/);
        if (u) {
          const url = absUrl(u[1]);
          noteImage(url, r.w, r.h);
          fills.push({ type: 'image', url, size: sizes[i] || sizes[0] || 'auto', pos: [posx[i] || posx[0] || '0%', posy[i] || posy[0] || '0%'] });
        } else {
          const g = gradient(l, r);
          if (g) fills.push(g);
        }
      }
    }
    return fills;
  }
  function shadows(str) {
    if (!str || str === 'none') return [];
    return splitTop(str).map((s) => {
      const inset = /\binset\b/.test(s);
      s = s.replace(/\binset\b/, '').trim();
      const cm = s.match(/(rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|#[0-9a-f]+)/i);
      const c = cm ? color(cm[1]) : [0, 0, 0, 0.2];
      const nums = s.replace(cm ? cm[1] : '', '').trim().split(/\s+/).map(px);
      return { inset, c: c || [0, 0, 0, 0], x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0 };
    }).filter((s) => s.c && s.c[3] > 0);
  }
  function radius(cs, r) {
    const one = (v, dim) => (String(v).includes('%') ? (parseFloat(v) / 100) * dim : px(v));
    const rr = [
      one(cs.borderTopLeftRadius.split(' ')[0], r.w),
      one(cs.borderTopRightRadius.split(' ')[0], r.w),
      one(cs.borderBottomRightRadius.split(' ')[0], r.w),
      one(cs.borderBottomLeftRadius.split(' ')[0], r.w)
    ].map((v) => Math.min(r1(v), Math.min(r.w, r.h) / 2));
    return rr.some((v) => v > 0) ? rr : null;
  }
  function border(cs) {
    const sides = ['Top', 'Right', 'Bottom', 'Left'];
    const w = sides.map((s) => (cs['border' + s + 'Style'] === 'none' || cs['border' + s + 'Style'] === 'hidden' ? 0 : px(cs['border' + s + 'Width'])));
    if (!w.some((v) => v > 0)) return null;
    const i = w.findIndex((v) => v > 0);
    const c = color(cs['border' + sides[i] + 'Color']);
    if (!c) return null;
    return { w, c, dash: cs['border' + sides[i] + 'Style'] === 'dashed' || cs['border' + sides[i] + 'Style'] === 'dotted' };
  }
  function paint(el, cs, r, node) {
    const f = bgLayers(cs, r);
    if (f.length) node.fills = f;
    const b = border(cs);
    if (b) node.stroke = b;
    const rad = radius(cs, r);
    if (rad) node.r = rad;
    const sh = shadows(cs.boxShadow);
    if (sh.length) node.fx = sh;
    const op = parseFloat(cs.opacity);
    if (op < 1) node.op = op;
    const clip = cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || cs.clipPath !== 'none';
    if (clip && el !== doc.body && el !== doc.documentElement) node.clip = true;
    const bf = cs.backdropFilter;
    if (bf && bf !== 'none') {
      const m = bf.match(/blur\(([\d.]+)px\)/);
      if (m) (node.fx || (node.fx = [])).push({ bgblur: parseFloat(m[1]) });
    }
    const blend = cs.mixBlendMode;
    if (blend && blend !== 'normal') node.blend = blend;
    return !!(node.fills || node.stroke || node.fx || node.clip);
  }

  // ---------- text ----------
  function fontOf(cs) {
    const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const w = parseInt(cs.fontWeight, 10) || 400;
    const it = cs.fontStyle === 'italic' || cs.fontStyle.startsWith('oblique');
    fonts[fam + '|' + w + '|' + (it ? 1 : 0)] = true;
    return { ff: fam, fw: w, it };
  }
  function runStyle(cs) {
    const f = fontOf(cs);
    const lh = cs.lineHeight === 'normal' ? null : px(cs.lineHeight);
    const ls = cs.letterSpacing === 'normal' ? 0 : px(cs.letterSpacing);
    const deco = cs.textDecorationLine;
    return {
      ff: f.ff, fw: f.fw, it: f.it,
      fs: px(cs.fontSize), lh, ls,
      c: color(cs.color) || [0, 0, 0, 1],
      u: deco.includes('underline') ? 1 : deco.includes('line-through') ? 2 : 0,
      tt: cs.textTransform === 'uppercase' ? 'U' : cs.textTransform === 'lowercase' ? 'L' : cs.textTransform === 'capitalize' ? 'T' : ''
    };
  }
  const INLINE_TAGS = new Set(['span', 'a', 'em', 'strong', 'b', 'i', 'u', 'small', 'mark', 'code', 'abbr', 'time', 'sup', 'sub', 'label', 'q', 's', 'del', 'ins', 'kbd', 'cite', 'data', 'bdi', 'var']);
  function isInlineEl(el) {
    if (el.nodeType !== 1) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return true; // ignorable
    if (cs.display !== 'inline' && cs.display !== 'contents') return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') return true;
    if (!INLINE_TAGS.has(tag)) return false;
    return true;
  }
  function inlineOnly(el) {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) continue;
      if (n.nodeType !== 1) continue;
      if (!isInlineEl(n)) return false;
      if (n.tagName.toLowerCase() !== 'br' && !inlineOnly(n)) return false;
    }
    return true;
  }
  function hasText(el) {
    return /\S/.test(el.textContent || '');
  }
  function collectRuns(el, runs) {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) {
        const raw = n.nodeValue;
        const cs = getComputedStyle(n.parentElement);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        let s = raw;
        if (!/^pre/.test(cs.whiteSpace)) s = s.replace(/\s+/g, ' ');
        if (!s) continue;
        const st = runStyle(cs);
        const last = runs[runs.length - 1];
        if (last && JSON.stringify(last.st) === JSON.stringify(st)) last.s += s;
        else runs.push({ s, st });
      } else if (n.nodeType === 1) {
        const tag = n.tagName.toLowerCase();
        if (tag === 'br') {
          if (runs.length) runs[runs.length - 1].s += '\n';
          continue;
        }
        const cs = getComputedStyle(n);
        if (cs.display === 'none') continue;
        collectRuns(n, runs);
      }
    }
    return runs;
  }
  function textBlock(target, cs, contentNode) {
    // contentNode: element (whole inline content) or a single text node
    const range = doc.createRange();
    range.selectNodeContents(contentNode);
    const rects = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
    if (!rects.length) return null;
    const box = range.getBoundingClientRect();
    let runs;
    if (contentNode.nodeType === 3) {
      let s = contentNode.nodeValue;
      if (!/^pre/.test(cs.whiteSpace)) s = s.replace(/\s+/g, ' ');
      runs = [{ s, st: runStyle(cs) }];
    } else runs = collectRuns(contentNode, []);
    // trim outer whitespace
    if (!runs.length) return null;
    runs[0].s = runs[0].s.replace(/^[ \t]+/, '');
    runs[runs.length - 1].s = runs[runs.length - 1].s.replace(/[\s]+$/, '');
    runs = runs.filter((x) => x.s.length);
    if (!runs.length) return null;
    const tops = new Set(rects.map((q) => Math.round(q.top)));
    // merge line tops that are within 3px
    const lineTops = [...tops].sort((a, b) => a - b).filter((t, i, a) => i === 0 || t - a[i - 1] > 3);
    const lines = lineTops.length;
    const align = cs.textAlign === 'center' ? 'C' : cs.textAlign === 'right' || cs.textAlign === 'end' ? 'R' : cs.textAlign === 'justify' ? 'J' : 'L';
    // width of the box text can wrap into
    const tr = target.getBoundingClientRect();
    const tcs = getComputedStyle(target);
    const innerX = tr.left + px(tcs.paddingLeft) + px(tcs.borderLeftWidth);
    const innerW = tr.width - px(tcs.paddingLeft) - px(tcs.paddingRight) - px(tcs.borderLeftWidth) - px(tcs.borderRightWidth);
    const node = {
      t: 'text',
      x: r1(box.left + SX), y: r1(box.top + SY), w: r1(box.width), h: r1(box.height),
      lines, align, runs,
      name: runs.map((x) => x.s).join('').slice(0, 40)
    };
    if (lines > 1) {
      // wrap width: the block's content box when the text fills it, otherwise the text's own width
      const blockish = !/flex|grid/.test(tcs.display) && contentNode === target;
      node.bx = r1((blockish ? innerX : box.left) + SX);
      node.bw = r1(blockish ? Math.max(innerW, box.width) : box.width + 2);
    }
    if (cs.textOverflow === 'ellipsis') node.ellipsis = true;
    return node;
  }

  // ---------- svg ----------
  const SVG_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'stroke-dasharray'];
  function svgNode(el, r) {
    const clone = el.cloneNode(true);
    const src = [el, ...el.querySelectorAll('*')];
    const dst = [clone, ...clone.querySelectorAll('*')];
    src.forEach((s, i) => {
      const cs = getComputedStyle(s);
      if (cs.display === 'none') { dst[i].setAttribute('display', 'none'); return; }
      for (const p of SVG_PROPS) {
        let v = cs.getPropertyValue(p);
        if (!v) continue;
        if (p === 'fill' || p === 'stroke') {
          if (v === 'none') { dst[i].setAttribute(p, 'none'); continue; }
          if (v.startsWith('url(')) continue;
          const c = color(v);
          if (!c) { dst[i].setAttribute(p, 'none'); continue; }
          dst[i].setAttribute(p, 'rgb(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ')');
          if (c[3] < 1) dst[i].setAttribute(p + '-opacity', String(c[3]));
          continue;
        }
        dst[i].setAttribute(p, v);
      }
      dst[i].removeAttribute('class');
      dst[i].removeAttribute('style');
    });
    clone.setAttribute('width', r.w);
    clone.setAttribute('height', r.h);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', '0 0 ' + r.w + ' ' + r.h);
    return { t: 'svg', ...r, svg: clone.outerHTML, name: el.getAttribute('aria-label') || 'icon' };
  }

  // ---------- clickable / atoms / regions ----------
  function clickInfo(el) {
    const tag = el.tagName.toLowerCase();
    const isLink = tag === 'a' && el.getAttribute('href');
    const isBtn = tag === 'button' || el.getAttribute('role') === 'button' || (tag === 'input' && /submit|button/.test(el.type)) || tag === 'summary';
    if (!isLink && !isBtn) return null;
    const info = { kind: isLink ? 'link' : 'button' };
    if (isLink) {
      const href = el.getAttribute('href');
      info.href = href;
      try {
        const role = win.parent && win.parent.CampusState && win.parent.CampusState.currentUser ? win.parent.CampusState.currentUser.role : 'guest';
        const resolved = win.parent.CampusRoutes && win.parent.CampusRoutes.resolve(href, role);
        if (resolved) info.route = resolved;
      } catch (e) { /* ignore */ }
    }
    if (el.hasAttribute('data-fig-next')) info.next = true;
    return info;
  }
  const ATOM_CLASS = /(^|\s|-)(btn|button|chip|badge|pill|tag|status|primary|secondary|yellow|toggle|tab|filter|count)(\s|-|$)/i;
  function isAtom(el, cs, r) {
    const tag = el.tagName.toLowerCase();
    if (!(tag === 'a' || tag === 'button' || tag === 'span' || tag === 'label' || tag === 'small' || tag === 'strong' || tag === 'div' || tag === 'p')) return false;
    const clickable = tag === 'a' || tag === 'button' || el.getAttribute('role') === 'button';
    if (!clickable && !ATOM_CLASS.test(typeof el.className === 'string' ? el.className : '')) return false;
    if (r.h > 96 || r.w > 560 || r.w < 8 || r.h < 8) return false;
    if (!hasText(el) && !el.querySelector('svg')) return false;
    for (const d of el.querySelectorAll('*')) {
      const t = d.tagName.toLowerCase();
      if (d.closest('svg')) continue;
      if (t === 'svg') continue;
      if (!INLINE_TAGS.has(t) && t !== 'br') return false;
      const dcs = getComputedStyle(d);
      if (dcs.position === 'absolute' || dcs.position === 'fixed') return false;
      if (color(dcs.backgroundColor) || dcs.backgroundImage !== 'none') return false;
    }
    // must paint something (fill, border, shadow) or be clickable with an icon
    const paints = color(cs.backgroundColor) || cs.backgroundImage !== 'none' || border(cs) || shadows(cs.boxShadow).length;
    return !!(paints || (clickable && el.querySelector('svg')));
  }
  function atomNode(el, cs, r) {
    const node = { t: 'atom', ...r, name: label(el), tag: el.tagName.toLowerCase() };
    paint(el, cs, r, node);
    delete node.clip;
    const flex = cs.display.includes('flex');
    const grid = cs.display.includes('grid');
    node.dir = flex && cs.flexDirection.startsWith('column') ? 'V' : 'H';
    node.gap = flex || grid ? px(node.dir === 'V' ? cs.rowGap : cs.columnGap) : 0;
    node.pad = [px(cs.paddingTop), px(cs.paddingRight), px(cs.paddingBottom), px(cs.paddingLeft)].map(r1);
    const ai = cs.alignItems;
    node.ca = ai === 'flex-start' || ai === 'start' ? 'MIN' : ai === 'flex-end' || ai === 'end' ? 'MAX' : 'CENTER';
    const jc = cs.justifyContent;
    if (flex) node.pa = jc === 'space-between' ? 'SPACE_BETWEEN' : jc === 'flex-end' || jc === 'end' ? 'MAX' : jc === 'center' ? 'CENTER' : (cs.textAlign === 'center' ? 'CENTER' : 'MIN');
    else node.pa = cs.textAlign === 'center' ? 'CENTER' : cs.textAlign === 'right' ? 'MAX' : 'MIN';
    if (!flex && el.tagName.toLowerCase() === 'button') node.pa = 'CENTER';
    const kids = [];
    const pushText = (contentNode, ccs) => {
      const tb = textBlock(el, ccs, contentNode);
      if (tb) { delete tb.bx; delete tb.bw; kids.push(tb); }
    };
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { if (/\S/.test(n.nodeValue)) pushText(n, cs); continue; }
      if (n.nodeType !== 1) continue;
      const ncs = getComputedStyle(n);
      if (ncs.display === 'none' || ncs.visibility === 'hidden') continue;
      const tag = n.tagName.toLowerCase();
      if (tag === 'svg') { kids.push(svgNode(n, rect(n))); continue; }
      if (tag === 'br') continue;
      if (n.querySelector('svg')) {
        for (const c of n.childNodes) {
          if (c.nodeType === 3 && /\S/.test(c.nodeValue)) pushText(c, ncs);
          else if (c.nodeType === 1 && c.tagName.toLowerCase() === 'svg') kids.push(svgNode(c, rect(c)));
          else if (c.nodeType === 1 && hasText(c)) pushText(c, getComputedStyle(c));
        }
        continue;
      }
      if (hasText(n)) pushText(n, ncs);
    }
    // gap fallback from child positions when display isn't flex
    if (!flex && kids.length > 1) {
      const a = kids[0], b = kids[1];
      node.gap = r1(Math.max(0, node.dir === 'H' ? b.x - (a.x + a.w) : b.y - (a.y + a.h)));
    }
    node.kids = kids;
    return node;
  }
  function regionOf(el) {
    const tag = el.tagName.toLowerCase();
    const cls = typeof el.className === 'string' ? el.className : '';
    if (tag === 'header' || /(^|\s)(site-header|topbar|app-header|navbar)(\s|$)/.test(cls)) return 'Header';
    if (tag === 'footer' || /(^|\s)site-footer(\s|$)/.test(cls)) return 'Footer';
    if (tag === 'aside' && el.getBoundingClientRect().height > 300) return 'Sidebar';
    return null;
  }

  // ---------- form fields ----------
  function fieldNode(el, cs, r) {
    const tag = el.tagName.toLowerCase();
    const type = (el.type || '').toLowerCase();
    const node = { t: 'box', ...r, name: label(el), field: tag + (type ? ':' + type : '') };
    if (type === 'checkbox' || type === 'radio') {
      const s = Math.min(r.w, r.h);
      const accent = color(cs.accentColor) || [0.09, 0.24, 0.21, 1];
      node.w = node.h = s;
      node.r = type === 'radio' ? [s / 2, s / 2, s / 2, s / 2] : [3, 3, 3, 3];
      if (el.checked) {
        node.fills = [{ type: 'solid', c: accent }];
        node.kids = [{ t: 'svg', x: r.x, y: r.y, w: s, h: s, name: 'check', svg: type === 'radio'
          ? '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '" viewBox="0 0 16 16"><circle cx="8" cy="8" r="3.5" fill="#fff"/></svg>'
          : '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '" viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' }];
      } else {
        node.fills = [{ type: 'solid', c: [1, 1, 1, 1] }];
        node.stroke = { w: [1.5, 1.5, 1.5, 1.5], c: [0.46, 0.46, 0.46, 1] };
      }
      node.state = el.checked ? 'checked' : 'unchecked';
      return node;
    }
    paint(el, cs, r, node);
    delete node.clip;
    let value = '', placeholder = false;
    if (tag === 'select') {
      const o = el.selectedOptions && el.selectedOptions[0];
      value = o ? o.textContent.trim() : '';
    } else {
      value = el.value || '';
      if (type === 'password' && value) value = '•'.repeat(Math.min(value.length, 14));
      if (type === 'date' && value) {
        const d = new Date(value + 'T00:00:00');
        if (!isNaN(d)) value = (d.getMonth() + 1 + '').padStart(2, '0') + '/' + (d.getDate() + '').padStart(2, '0') + '/' + d.getFullYear();
      }
      if (!value) { value = el.getAttribute('placeholder') || ''; placeholder = true; }
    }
    const pl = px(cs.paddingLeft) + px(cs.borderLeftWidth);
    const pr = px(cs.paddingRight) + px(cs.borderRightWidth);
    const st = runStyle(cs);
    if (placeholder) {
      const pc = color(getComputedStyle(el, '::placeholder').color);
      if (pc) st.c = pc;
    }
    const kids = [];
    if (value) {
      const lh = st.lh || st.fs * 1.3;
      const multi = tag === 'textarea';
      kids.push({
        t: 'text', name: placeholder ? 'Placeholder' : 'Value',
        x: r1(r.x + pl), y: r1(multi ? r.y + px(cs.paddingTop) + px(cs.borderTopWidth) : r.y + (r.h - lh) / 2),
        w: r1(r.w - pl - pr - (tag === 'select' ? 18 : 0)), h: r1(lh), lines: multi ? 2 : 1, align: 'L',
        bx: r1(r.x + pl), bw: r1(r.w - pl - pr - (tag === 'select' ? 18 : 0)),
        runs: [{ s: value, st }], clipText: !multi
      });
    }
    if (tag === 'select') {
      const c = st.c;
      const hex = 'rgb(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ')';
      kids.push({ t: 'svg', name: 'chevron', x: r1(r.x + r.w - pr - 14), y: r1(r.y + r.h / 2 - 6), w: 12, h: 12,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="' + hex + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
    }
    node.kids = kids;
    node.clip = true;
    return node;
  }

  // ---------- main walk ----------
  function zKey(cs) {
    if (cs.position === 'static') return 0;
    const z = parseInt(cs.zIndex, 10);
    if (isNaN(z)) return 1;
    return z < 0 ? -1 : 1 + z;
  }
  const SKIP = new Set(['script', 'style', 'template', 'noscript', 'meta', 'link', 'head', 'title', 'option', 'datalist']);
  function walk(el, out, inheritedKey) {
    if (el.nodeType !== 1) return;
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag)) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    if (tag === 'dialog' && !el.open) return;
    const r = rect(el);
    const key = zKey(cs);
    const isFixed = cs.position === 'fixed';
    const target = isFixed ? fixed : out;
    const opacity = parseFloat(cs.opacity);
    if (opacity === 0) return;
    const hidden = cs.visibility === 'hidden';

    if (!hidden && tag === 'svg') { if (r.w < 1 || r.h < 1) return; const n = svgNode(el, r); n.z = key; target.push(n); return; }
    if (!hidden && tag === 'img') {
      if (r.w < 1 || r.h < 1) return;
      const url = absUrl(el.currentSrc || el.src);
      noteImage(url, r.w, r.h);
      const n = { t: 'img', ...r, url, fit: cs.objectFit, name: el.alt || 'image', z: key };
      const rad = radius(cs, r); if (rad) n.r = rad;
      if (parseFloat(cs.opacity) < 1) n.op = parseFloat(cs.opacity);
      target.push(n);
      return;
    }
    if (!hidden && (tag === 'input' || tag === 'textarea' || tag === 'select')) {
      if (el.type === 'hidden' || r.w < 2 || r.h < 2) return;
      if (/^(submit|button)$/.test(el.type)) {
        const n = atomNode(el, cs, r);
        n.kids = [{ t: 'text', ...r, lines: 1, align: 'C', runs: [{ s: el.value, st: runStyle(cs) }], name: el.value }];
        n.click = clickInfo(el); n.z = key; target.push(n); return;
      }
      if (el.type === 'file') { const n = { t: 'box', ...r, name: 'file input', z: key }; paint(el, cs, r, n); target.push(n); return; }
      const n = fieldNode(el, cs, r); n.z = key; target.push(n); return;
    }
    if (!hidden && (tag === 'video' || tag === 'iframe' || tag === 'canvas')) {
      const n = { t: 'box', ...r, name: tag, z: key };
      paint(el, cs, r, n);
      if (tag === 'canvas') {
        try { const data = el.toDataURL('image/png'); n.fills = [{ type: 'image', url: data, size: '100% 100%', pos: ['0%', '0%'] }]; noteImage(data, r.w, r.h); } catch (e) { /* tainted */ }
      } else if (tag === 'video' && el.poster) {
        const url = absUrl(el.poster); noteImage(url, r.w, r.h);
        n.fills = [{ type: 'solid', c: [0, 0, 0, 1] }, { type: 'image', url, size: 'cover', pos: ['50%', '50%'] }];
      } else if (!n.fills) n.fills = [{ type: 'solid', c: [0.1, 0.12, 0.12, 1] }];
      target.push(n);
      return;
    }

    if (!hidden && isAtom(el, cs, r)) {
      const n = atomNode(el, cs, r);
      n.z = key;
      const c = clickInfo(el); if (c) n.click = c;
      target.push(n);
      return;
    }

    const node = { t: 'box', ...r, name: label(el), kids: [], z: key };
    const paints = hidden ? false : paint(el, cs, r, node);
    const click = clickInfo(el);
    if (click) node.click = click;
    const region = regionOf(el);
    if (region) node.region = region;
    if (isFixed) node.fixed = true;
    else if (cs.position === 'sticky') {
      node.sticky = true;
      // a pinned element inside a tall container is a scroll "runway"; Figma shows it collapsed
      const pr = el.parentElement ? rect(el.parentElement) : null;
      if (pr) {
        const start = r.y + r.h, end = pr.y + pr.h;
        if (end - start > 300 && r.h >= 0.6 * win.innerHeight && r.w >= 0.6 * win.innerWidth) collapses.push({ start: r1(start), end: r1(end) });
      }
    }

    if (tag === 'dialog' && el.open) {
      const bd = color(getComputedStyle(el, '::backdrop').backgroundColor);
      if (bd) fixed.push({ t: 'box', x: 0, y: 0, w: win.innerWidth, h: win.innerHeight, name: 'Dialog backdrop', fills: [{ type: 'solid', c: bd }], z: 900, fixed: true, kids: [] });
      node.fixed = true;
    }

    const isInline = cs.display === 'inline';
    if (!hidden && hasText(el) && inlineOnly(el) && !(isInline && el.parentElement && inlineOnly(el.parentElement))) {
      const tb = textBlock(el, cs, el);
      if (tb) node.kids.push(tb);
    } else {
      for (const n of el.childNodes) {
        if (n.nodeType === 3) {
          if (hidden || !/\S/.test(n.nodeValue)) continue;
          const tb = textBlock(el, cs, n);
          if (tb) { tb.z = 0; node.kids.push(tb); }
        } else if (n.nodeType === 1) {
          walk(n, node.kids, key);
        }
      }
    }
    // paint order: negative z, normal flow, positioned
    node.kids = node.kids.map((k, i) => [k, i]).sort((a, b) => (a[0].z || 0) - (b[0].z || 0) || a[1] - b[1]).map((a) => a[0]);

    const keep = paints || node.click || node.region || node.fixed || node.sticky || el === doc.body;
    if (keep) {
      if (isFixed || (tag === 'dialog' && el.open)) fixed.push(node);
      else out.push(node);
    } else {
      // flatten wrapper, keep children (inherit wrapper z for ordering)
      for (const k of node.kids) { if (k.z == null || k.z === 0) k.z = key; out.push(k); }
    }
  }

  // ::before / ::after become real spans while capturing so they get layers too
  const made = [];
  const hideStyle = doc.createElement('style');
  hideStyle.textContent = '[data-fig-pb]::before{content:none!important}[data-fig-pa]::after{content:none!important}';
  for (const el of doc.body.querySelectorAll('*')) {
    if (el.closest('svg') || SKIP.has(el.tagName.toLowerCase()) || /^(input|img|select|textarea|br|hr|iframe|video|canvas)$/i.test(el.tagName)) continue;
    for (const which of ['::before', '::after']) {
      const ps = getComputedStyle(el, which);
      const content = ps.content;
      if (!content || content === 'none' || content === 'normal' || ps.display === 'none') continue;
      let text = '';
      const lit = content.match(/^"((?:[^"\\]|\\.)*)"$/);
      if (lit) text = lit[1].replace(/\\(.)/g, '$1');
      else if (!/^url\(/.test(content)) continue;
      const span = doc.createElement('span');
      for (let i = 0; i < ps.length; i++) {
        const prop = ps[i];
        if (prop === 'content') continue;
        span.style.setProperty(prop, ps.getPropertyValue(prop));
      }
      const img = content.match(/^url\(["']?(.*?)["']?\)$/);
      if (img) { span.style.backgroundImage = 'url("' + img[1] + '")'; span.style.backgroundSize = span.style.backgroundSize || 'contain'; span.style.backgroundRepeat = 'no-repeat'; }
      span.textContent = text;
      span.setAttribute('data-fig-pseudo', which);
      el.setAttribute(which === '::before' ? 'data-fig-pb' : 'data-fig-pa', '');
      if (which === '::before') el.insertBefore(span, el.firstChild); else el.appendChild(span);
      made.push(span);
    }
  }
  if (made.length) doc.head.appendChild(hideStyle);

  const rootKids = [];
  walk(doc.body, rootKids, 0);

  // restore the page
  for (const sp of made) sp.remove();
  for (const el of doc.querySelectorAll('[data-fig-pb],[data-fig-pa]')) { el.removeAttribute('data-fig-pb'); el.removeAttribute('data-fig-pa'); }
  hideStyle.remove();
  const body = rootKids[0] && rootKids[0].name && rootKids[0].name.startsWith('body') ? rootKids[0] : { t: 'box', kids: rootKids };
  const de = doc.documentElement;
  const pageW = Math.max(de.clientWidth, de.scrollWidth > de.clientWidth + 4 ? de.clientWidth : de.scrollWidth);
  const pageH = Math.max(de.scrollHeight, doc.body.scrollHeight);
  const htmlBg = color(getComputedStyle(de).backgroundColor);
  const bodyBg = color(getComputedStyle(doc.body).backgroundColor);
  return {
    title: doc.title,
    w: pageW, h: pageH, vh: win.innerHeight,
    bg: bodyBg || htmlBg || [1, 1, 1, 1],
    root: body,
    fixed,
    collapses,
    images,
    fonts: Object.keys(fonts)
  };
})
