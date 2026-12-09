(() => {
    'use strict';
    const JORDAN = { center: [31.9539, 35.9106], zoom: 9.5, bounds: [[29.0, 34.7], [33.5, 39.4]] };
    let libraryPromise;
    let dialog;
    let map;
    let marker;
    let active;
    let candidate;
    let lastRequest = 0;
    let pointRequest = 0;

    function enableRtlText(library) {
        if (library?.getRTLTextPluginStatus?.() === 'unavailable') {
            library.setRTLTextPlugin(
                'https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js',
                true
            );
        }
        return library;
    }

    function loadMapLibrary() {
        if (window.maplibregl) return Promise.resolve(enableRtlText(window.maplibregl));
        if (libraryPromise) return libraryPromise;
        libraryPromise = new Promise((resolve, reject) => {
            if (!document.querySelector('link[data-campus-maplibre]')) {
                const css = document.createElement('link');
                css.rel = 'stylesheet'; css.href = 'https://unpkg.com/maplibre-gl@5.7.1/dist/maplibre-gl.css';
                css.dataset.campusMaplibre = 'true'; document.head.append(css);
            }
            const script = document.createElement('script');
            script.src = 'https://unpkg.com/maplibre-gl@5.7.1/dist/maplibre-gl.js';
            script.crossOrigin = ''; script.onload = () => resolve(enableRtlText(window.maplibregl));
            script.onerror = () => reject(Error('The map could not be loaded. Check your internet connection.'));
            document.head.append(script);
        });
        return libraryPromise;
    }

    function placeName(item) {
        const a = item.address || {};
        const area = a.neighbourhood || a.suburb || a.city_district || a.quarter || a.village || a.town || a.city;
        const city = a.city || a.town || a.village || a.county || 'Jordan';
        return { label: area && area !== city ? `${area}, ${city}` : (area || item.display_name?.split(',').slice(0, 2).join(',') || city), city };
    }

    async function osm(path) {
        const wait = Math.max(0, 1050 - (Date.now() - lastRequest));
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        lastRequest = Date.now();
        const response = await fetch(`https://nominatim.openstreetmap.org/${path}`, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw Error('Location search is temporarily unavailable.');
        return response.json();
    }

    function ensureDialog() {
        if (dialog) return dialog;
        dialog = document.createElement('dialog');
        dialog.className = 'location-picker-dialog';
        dialog.innerHTML = `<div class="location-picker-dialog__head"><div><h2>Choose a location</h2><p>Search by name or place the pin directly on the map.</p></div><button type="button" class="location-picker-dialog__close" aria-label="Close">×</button></div><form class="location-picker-dialog__search"><input type="search" maxlength="120" placeholder="University of Jordan, Khalda, Abdoun…" aria-label="Search for a location"><button type="submit">Search</button></form><div class="location-picker-dialog__results"></div><div class="location-picker-dialog__map" id="campus-location-map"></div><p class="location-picker-dialog__status" role="status"></p><div class="location-picker-dialog__foot"><div class="location-picker-dialog__selected"><strong>No point selected yet</strong><small>Tap anywhere on the map</small></div><button type="button" class="location-picker-dialog__confirm" disabled>Use this location</button></div>`;
        document.body.append(dialog);
        dialog.querySelector('.location-picker-dialog__close').onclick = () => dialog.close();
        dialog.addEventListener('cancel', (event) => event.preventDefault());
        dialog.querySelector('form').addEventListener('submit', search);
        dialog.querySelector('.location-picker-dialog__confirm').onclick = confirm;
        return dialog;
    }

    function setCandidate(value, move = true) {
        candidate = value;
        const selected = dialog.querySelector('.location-picker-dialog__selected');
        selected.innerHTML = `<strong>${escapeText(value.label)}</strong><small>${value.latitude.toFixed(5)}, ${value.longitude.toFixed(5)}</small>`;
        dialog.querySelector('.location-picker-dialog__confirm').disabled = false;
        if (marker) marker.setLngLat([value.longitude, value.latitude]);
        else marker = new window.maplibregl.Marker({ draggable: false })
            .setLngLat([value.longitude, value.latitude])
            .addTo(map);
        if (move) map.flyTo({ center: [value.longitude, value.latitude], zoom: Math.max(map.getZoom(), 15) });
    }

    async function choosePoint(point) {
        const request = ++pointRequest;
        const status = dialog.querySelector('.location-picker-dialog__status');
        setCandidate({
            label: 'Selected location',
            city: 'Jordan',
            latitude: Number(point.lat),
            longitude: Number(point.lng)
        }, true);
        status.textContent = 'Finding the place name…';
        try {
            const item = await osm(`reverse?format=jsonv2&lat=${point.lat}&lon=${point.lng}&zoom=18&addressdetails=1`);
            if (request !== pointRequest) return;
            const name = placeName(item);
            setCandidate({ ...name, latitude: Number(point.lat), longitude: Number(point.lng) }, false);
            status.textContent = '';
        } catch (error) {
            if (request !== pointRequest) return;
            setCandidate({ label: `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`, city: 'Jordan', latitude: Number(point.lat), longitude: Number(point.lng) }, false);
            status.textContent = error.message;
        }
    }

    async function search(event) {
        event.preventDefault();
        const query = dialog.querySelector('input').value.trim();
        const results = dialog.querySelector('.location-picker-dialog__results');
        const status = dialog.querySelector('.location-picker-dialog__status');
        if (query.length < 2) { status.textContent = 'Type at least two characters.'; return; }
        status.textContent = 'Searching…'; results.replaceChildren();
        try {
            const items = await osm(`search?format=jsonv2&countrycodes=jo&limit=5&addressdetails=1&q=${encodeURIComponent(query)}`);
            if (!items.length) { status.textContent = 'No matching place was found in Jordan.'; return; }
            items.forEach((item) => {
                const name = placeName(item);
                const button = document.createElement('button');
                button.type = 'button'; button.className = 'location-picker-dialog__result';
                button.textContent = item.display_name;
                button.onclick = () => { setCandidate({ ...name, latitude: Number(item.lat), longitude: Number(item.lon) }); results.replaceChildren(); status.textContent = ''; };
                results.append(button);
            });
            status.textContent = 'Choose a result, or tap the map.';
        } catch (error) { status.textContent = error.message; }
    }

    function confirm() {
        if (!candidate || !active) return;
        active.add(candidate);
        dialog.close();
    }

    function escapeText(value) { const span = document.createElement('span'); span.textContent = value; return span.innerHTML; }

    async function open(controller) {
        active = controller; candidate = null; ensureDialog();
        dialog.querySelector('.location-picker-dialog__results').replaceChildren();
        dialog.querySelector('.location-picker-dialog__status').textContent = '';
        dialog.querySelector('.location-picker-dialog__confirm').disabled = true;
        dialog.querySelector('.location-picker-dialog__selected').innerHTML = '<strong>No point selected yet</strong><small>Tap anywhere on the map</small>';
        dialog.showModal();
        try {
            await loadMapLibrary();
            if (!map) {
                map = new window.maplibregl.Map({
                    container: 'campus-location-map',
                    style: 'https://tiles.openfreemap.org/styles/bright',
                    center: [JORDAN.center[1], JORDAN.center[0]],
                    zoom: JORDAN.zoom,
                    maxBounds: [[JORDAN.bounds[0][1], JORDAN.bounds[0][0]], [JORDAN.bounds[1][1], JORDAN.bounds[1][0]]],
                    attributionControl: true
                });
                map.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), 'top-left');
                map.on('click', (e) => choosePoint({ lat: e.lngLat.lat, lng: e.lngLat.lng }));
            }
            setTimeout(() => map.resize(), 80);
            const current = controller.getValue()[0];
            if (current) setCandidate(current);
        } catch (error) { dialog.querySelector('.location-picker-dialog__status').textContent = error.message; }
    }

    function mount(options) {
        const root = typeof options.root === 'string' ? document.querySelector(options.root) : options.root;
        let values = [];
        root.classList.add('location-picker');
        root.innerHTML = `<button type="button" class="location-picker__trigger"><span><strong>${options.title || 'Choose on map'}</strong><small>${options.hint || 'Search or drop a pin'}</small></span><span class="location-picker__pin" aria-hidden="true">⌖</span></button><div class="location-picker__selections" aria-live="polite"></div>`;
        const render = () => {
            const box = root.querySelector('.location-picker__selections'); box.replaceChildren();
            values.forEach((value, index) => {
                const chip = document.createElement('span'); chip.className = 'location-picker__chip';
                chip.append(document.createTextNode(value.label));
                const remove = document.createElement('button'); remove.type = 'button'; remove.setAttribute('aria-label', `Remove ${value.label}`); remove.textContent = '×';
                remove.onclick = () => { values.splice(index, 1); render(); options.onChange?.(values); };
                chip.append(remove); box.append(chip);
            });
        };
        const controller = {
            getValue: () => values.map((x) => ({ ...x })),
            setValue: (next) => { values = (Array.isArray(next) ? next : []).filter((x) => x && Number.isFinite(Number(x.latitude)) && Number.isFinite(Number(x.longitude))).map((x) => ({ label: String(x.label), city: String(x.city || 'Jordan'), latitude: Number(x.latitude), longitude: Number(x.longitude) })); render(); },
            add: (value) => { if (options.multiple && values.length >= (options.max || 5)) return; values = options.multiple ? [...values.filter((x) => Math.abs(x.latitude - value.latitude) > .00001 || Math.abs(x.longitude - value.longitude) > .00001), value] : [value]; render(); options.onChange?.(values); }
        };
        root.querySelector('.location-picker__trigger').onclick = () => open(controller);
        controller.setValue(options.value || []);
        return controller;
    }
    window.CampusLocationPicker = { mount, loadLibrary: loadMapLibrary };
})();
