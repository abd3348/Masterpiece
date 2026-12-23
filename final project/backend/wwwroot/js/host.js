/* Page host for server-rendered MVC screens (/Account/Login, /Tenant/Rentals, ...).
   Each screen is a normal page: it creates the shared state, loads the bootstrap snapshot
   synchronously (so page scripts always see ready data), and navigates with real URLs. */
(() => {
    'use strict';
    if (window.parent !== window && window.parent.CampusState) return; // legacy shell frame
    if (window.CampusConfig?.renderMode !== 'mvc') return;
    window.CampusHost = true;

    const controllers = { public: 'Home', auth: 'Account', tenant: 'Tenant', landlord: 'Landlord', admin: 'Admin' };
    const sections = Object.fromEntries(Object.entries(controllers).map(([s, c]) => [c.toLowerCase(), s]));
    const kebab = (word) => word.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
    const pascal = (page) =>
        page.replace(/\.html$/, '').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');

    // 'auth/login.html?x=1#a' -> '/Account/Login?x=1#a'
    window.CampusUrl = (route) => {
        const [, path, query = '', anchor = ''] = route.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
        const [section, page = 'index.html'] = path.split('/');
        return '/' + (controllers[section] || section) + '/' + pascal(page) + query + anchor;
    };
    // '/Account/Login' or '/html/auth/login.html' -> 'auth/login.html'
    function routeFromPath(pathname) {
        const legacy = pathname.match(/^\/html\/([^/]+\/[^/]+\.html)$/i);
        if (legacy) return legacy[1];
        const m = pathname.match(/^\/(Home|Account|Tenant|Landlord|Admin)\/([A-Za-z]+)\/?$/i);
        return m ? sections[m[1].toLowerCase()] + '/' + kebab(m[2]) + '.html' : 'public/index.html';
    }

    const state = window.CampusCreateState({ users: [], properties: [], roommates: [] });
    window.CampusState = state;
    window.CampusMedia = {
        create: (file) => URL.createObjectURL(file),
        revoke: (url) => URL.revokeObjectURL(url)
    };
    window.CampusReady = Promise.resolve();

    try {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', new URL(window.CampusConfig.apiBaseUrl.replace(/\/$/, '') + '/bootstrap', location.href).href, false);
        xhr.withCredentials = true;
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.send();
        if (xhr.status < 200 || xhr.status >= 300) throw new Error('Request failed (' + xhr.status + ').');
        window.CampusTransport.applySnapshot(state, JSON.parse(xhr.responseText));
    } catch (error) {
        document.addEventListener('DOMContentLoaded', () => {
            const panel = document.createElement('section');
            panel.id = 'connection-error';
            panel.innerHTML = '<h1>Campus Mate</h1><p role="alert"></p><button>Try again</button>';
            panel.querySelector('p').textContent = error.message;
            panel.querySelector('button').addEventListener('click', () => location.reload());
            document.body.replaceChildren(panel);
        });
    }

    const role = state.currentUser?.role;
    const requested = routeFromPath(location.pathname) + location.search + location.hash;
    let route = window.CampusRoutes.resolve(requested, role) || 'public/index.html';
    const allowed = window.CampusAccess.route(route, state.currentUser);
    if (allowed !== route) {
        document.documentElement.style.display = 'none';
        location.replace(window.CampusUrl(allowed));
        route = allowed;
    }
    window.CampusRoute = route;

    window.CampusNavigate = (target) => {
        const next = window.CampusRoutes.resolve(target, state.currentUser?.role) || 'public/index.html';
        const url = window.CampusUrl(next);
        if (url === location.pathname + location.search + location.hash) location.reload();
        else location.assign(url);
    };
})();
