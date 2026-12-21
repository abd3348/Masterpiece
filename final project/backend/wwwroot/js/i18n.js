/* Arabic/English switch. The shell owns the preference; every page document is translated in place
   from window.CampusArabic (js/i18n-ar.js) and restored to its original English when switched back. */
(() => {
    'use strict';
    const key = 'campus-lang', documents = new Set([document]);
    const stylesheet = new URL('../css/i18n.css', document.currentScript.src).href;
    const read = () => { try { return localStorage.getItem(key); } catch { return null; } };
    let lang = read() === 'ar' ? 'ar' : 'en';
    const texts = new WeakMap(), attrs = new WeakMap(), observers = new WeakMap(), missing = new Set();
    const attributeNames = ['placeholder', 'aria-label', 'title', 'alt', 'data-label'];
    const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'TEMPLATE', 'script', 'style']);
    const globe = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z"/></svg>';
    const dictionary = () => window.CampusArabic?.phrases || {};
    const patterns = () => window.CampusArabic?.patterns || [];

    const mirror = { '←': '→', '→': '←', '↗': '↖', '↖': '↗' };
    const flip = (symbols) => symbols.replace(/[←→↗↖]/g, (s) => mirror[s]);
    const lead = /^([⌖✓○☀☾✳✎✉ⓘ♡←→↖↗+·/×↺↻•–.\-:,(]+)\s*/u, trail = /\s*([↗↖↺→←↔✓·:,)]+)$/u;
    /* Exact phrase, then a pattern, then the same text without decorations or split into its parts. */
    function find(clean, depth = 0) {
        if (!clean || !/[A-Za-z]/.test(clean)) return clean ? clean : null;
        const words = dictionary();
        if (Object.hasOwn(words, clean)) return words[clean];
        for (const [pattern, replace] of patterns()) {
            const match = clean.match(pattern);
            if (match) return typeof replace === 'function' ? replace(...match) : clean.replace(pattern, replace);
        }
        if (depth > 4) return null;
        const before = clean.match(lead), after = clean.match(trail);
        for (const [cutLead, cutTail] of [[before, after], [before, null], [null, after]]) {
            if (!cutLead && !cutTail) continue;
            const inner = clean.slice(cutLead ? cutLead[0].length : 0, cutTail ? clean.length - cutTail[0].length : clean.length);
            const found = inner && inner !== clean && find(inner, depth + 1);
            if (found != null && found !== false)
                return (cutLead ? flip(cutLead[1]) + (cutLead[0].length > cutLead[1].length ? ' ' : '') : '') + found +
                    (cutTail ? (cutTail[0].length > cutTail[1].length ? ' ' : '') + flip(cutTail[1]) : '');
        }
        for (const separator of [' · ', ' — ', ' | ', ' → ', '; ', ', ']) {
            if (!clean.includes(separator)) continue;
            const parts = clean.split(separator), done = parts.map((part) => find(part.trim(), depth + 1));
            if (done.some((part, i) => part != null && part !== parts[i].trim()))
                return done.map((part, i) => part ?? parts[i].trim()).join(separator === ', ' ? '، ' : separator === '; ' ? '؛ ' : separator);
        }
        const colon = clean.indexOf(': ');
        if (colon > 0) {
            const label = find(clean.slice(0, colon), depth + 1);
            if (label != null) return label + ': ' + (find(clean.slice(colon + 2), depth + 1) ?? clean.slice(colon + 2));
        }
        if (/[.?!]$/.test(clean)) {
            const found = find(clean.slice(0, -1), depth + 1);
            if (found != null) return found + (clean.endsWith('?') ? '؟' : clean.slice(-1));
        }
        return null;
    }
    function lookup(value) {
        const clean = value.replace(/\s+/g, ' ').trim();
        if (!clean || !/[A-Za-z]/.test(clean)) return null;
        const found = find(clean);
        if (found == null || found === clean) { missing.add(clean); return null; }
        return found;
    }
    /* Keeps the surrounding spaces of a text node so inline layout does not collapse. */
    function translate(value) {
        const found = lookup(value);
        if (found == null) return null;
        const lead = value.match(/^\s*/)[0], tail = value.match(/\s*$/)[0];
        return lead + found + tail;
    }
    const ignored = (element) => !element || element.closest('[data-no-translate],[contenteditable="true"]');

    function textNode(node) {
        const parent = node.parentElement;
        if (!parent || skip.has(parent.tagName) || ignored(parent)) return;
        let entry = texts.get(node);
        // The page changed this text after we translated it: the new text becomes the English source.
        if (entry && node.data !== entry.ar && node.data !== entry.en) entry = null;
        if (lang === 'ar') {
            const en = entry ? entry.en : node.data;
            const ar = entry && entry.en === en ? entry.ar : translate(en);
            if (ar == null) { texts.delete(node); return; }
            texts.set(node, { en, ar });
            if (node.data !== ar) node.data = ar;
        } else if (entry) {
            texts.delete(node);
            if (node.data !== entry.en) node.data = entry.en;
        }
    }
    function element(el) {
        if (ignored(el)) return;
        let stored = attrs.get(el);
        for (const name of attributeNames) {
            if (!el.hasAttribute(name)) continue;
            const current = el.getAttribute(name);
            let entry = stored?.[name];
            if (entry && current !== entry.ar && current !== entry.en) entry = null;
            if (lang === 'ar') {
                const en = entry ? entry.en : current;
                const ar = entry ? entry.ar : translate(en);
                if (ar == null) { if (stored) delete stored[name]; continue; }
                stored ??= {}; stored[name] = { en, ar }; attrs.set(el, stored);
                if (current !== ar) el.setAttribute(name, ar);
            } else if (entry) {
                delete stored[name];
                if (current !== entry.en) el.setAttribute(name, entry.en);
            }
        }
        if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) && el.value) {
            const entry = stored?.value;
            if (lang === 'ar') {
                const en = entry && el.value === entry.ar ? entry.en : el.value, ar = translate(en);
                if (ar != null) { stored ??= {}; stored.value = { en, ar }; attrs.set(el, stored); el.value = ar; }
            } else if (entry && el.value === entry.ar) el.value = entry.en;
        }
    }
    function walk(root) {
        if (!root) return;
        if (root.nodeType === 3) return textNode(root);
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        if (root.nodeType === 1) {
            if (skip.has(root.tagName)) return;
            element(root);
        }
        const doc = root.ownerDocument || root;
        const walker = doc.createTreeWalker(root, 5, {
            acceptNode: (node) => node.nodeType === 1 && skip.has(node.tagName)
                ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
        });
        for (let node = walker.nextNode(); node; node = walker.nextNode())
            node.nodeType === 3 ? textNode(node) : element(node);
    }
    function direction(doc) {
        const root = doc.documentElement;
        root.lang = lang;
        root.dir = lang === 'ar' ? 'rtl' : 'ltr';
        root.dataset.lang = lang;
        const title = doc.querySelector('title')?.firstChild;
        if (title) textNode(title);
    }
    function buttons(doc) {
        doc.querySelectorAll('.lang-toggle').forEach((button) => {
            const label = lang === 'ar' ? 'English' : 'العربية';
            button.setAttribute('aria-label', lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية');
            button.title = button.getAttribute('aria-label');
            button.setAttribute('lang', lang === 'ar' ? 'en' : 'ar');
            button.dataset.noTranslate = '';
            button.innerHTML = globe + '<span class="lang-toggle-code">' + (lang === 'ar' ? 'EN' : 'ع') + '</span><span class="lang-toggle-label">' + label + '</span>';
        });
    }
    function observe(doc) {
        if (observers.has(doc)) return;
        let queue = [], scheduled = false;
        const flush = () => {
            scheduled = false;
            const batch = queue; queue = [];
            for (const record of batch) {
                if (record.type === 'childList') record.addedNodes.forEach(walk);
                else if (record.type === 'characterData') textNode(record.target);
                else element(record.target);
            }
        };
        const observer = new MutationObserver((records) => {
            if (lang !== 'ar') return;
            queue.push(...records);
            if (!scheduled) { scheduled = true; queueMicrotask(flush); }
        });
        observer.observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...attributeNames, 'value'] });
        observers.set(doc, observer);
    }
    function update(doc) {
        direction(doc);
        buttons(doc);
        walk(doc.documentElement);
    }
    function alive(doc) { return doc === document || doc.defaultView?.document === doc; }
    /* Native dialogs show translated text too. */
    function dialogs(view) {
        if (!view || view.__campusLangDialogs) return;
        view.__campusLangDialogs = true;
        for (const name of ['alert', 'confirm', 'prompt']) {
            const original = view[name];
            if (typeof original !== 'function') continue;
            view[name] = function (message, ...rest) { return original.call(this, message == null ? message : t(message), ...rest); };
        }
    }
    function attach(doc) {
        documents.add(doc);
        dialogs(doc.defaultView);
        if (!doc.querySelector('link[data-campus-lang]') && doc !== document) {
            const link = doc.createElement('link');
            link.rel = 'stylesheet'; link.href = stylesheet; link.dataset.campusLang = '';
            (doc.head || doc.documentElement).append(link);
        }
        observe(doc);
        update(doc);
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => update(doc), { once: true });
    }
    function apply(next, persist = true) {
        lang = next === 'ar' ? 'ar' : 'en';
        for (const doc of documents) { if (!alive(doc)) { documents.delete(doc); continue; } update(doc); }
        if (persist) try { localStorage.setItem(key, lang); } catch { /* The in-memory choice still works. */ }
        window.dispatchEvent(new CustomEvent('campus-language', { detail: lang }));
    }
    function mount(doc) {
        attach(doc);
        if (doc.querySelector('.lang-toggle')) return;
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'lang-toggle';
        button.addEventListener('click', () => apply(lang === 'ar' ? 'en' : 'ar'));
        const theme = doc.querySelector('.theme-toggle');
        if (theme) {
            theme.after(button);
            if (theme.classList.contains('theme-toggle-floating')) button.classList.add('lang-toggle-floating');
        } else { button.classList.add('lang-toggle-floating'); doc.body.append(button); }
        buttons(doc);
    }
    /* Translates a single string for scripts (alerts, confirms) without touching the DOM. */
    const t = (value) => (lang === 'ar' ? translate(String(value)) ?? String(value) : String(value));
    window.CampusLang = Object.freeze({ attach, mount, apply, t, get lang() { return lang; }, get missing() { return [...missing]; } });
    attach(document);
    window.addEventListener('storage', (event) => { if (event.key === key) apply(event.newValue, false); });
})();
