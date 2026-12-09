/* Page behavior for landlord/dashboard.js. Shared UI helpers live in shared/features.js. */
(() => {
    'use strict';
    const {
        api,
        state,
        rules,
        app,
        status,
        params,
        esc,
        money,
        date,
        link,
        labels,
        heading,
        empty,
        stats,
        form,
        action,
        dialog,
        input,
        select,
        activity
    } = window.CampusFeatureUI;
    let ownerMap;
    async function mountOwnerMap(properties) {
        const container = document.getElementById('owner-properties-map');
        const card = document.getElementById('owner-map-card');
        if (!container || !card) return;
        const located = properties.filter(item => {
            if (item.latitude == null || item.longitude == null || item.latitude === '' || item.longitude === '') return false;
            const latitude = Number(item.latitude);
            const longitude = Number(item.longitude);
            return Number.isFinite(latitude)
                && Number.isFinite(longitude)
                && latitude >= 29 && latitude <= 34
                && longitude >= 34 && longitude <= 40;
        });
        if (!located.length) { container.innerHTML = '<p class="owner-map-empty">Add a map location to a property to see it here.</p>'; return; }
        try {
            const maplibre = await window.CampusLocationPicker.loadLibrary();
            if (!container.isConnected) return;
            ownerMap?.remove();
            const map = new maplibre.Map({ container, style:'https://tiles.openfreemap.org/styles/bright', center:[35.9106,31.9539], zoom:9, attributionControl:true });
            ownerMap = map;
            map.addControl(new maplibre.NavigationControl({ showCompass:false }), 'top-left');
            const bounds = new maplibre.LngLatBounds();
            let selected = 0;
            let browsed = false;
            const markers = [];
            const navigation = document.createElement('nav');
            navigation.className = 'owner-map-navigation';
            navigation.setAttribute('aria-label', 'Browse property locations');
            navigation.innerHTML = `<button type="button" data-map-previous aria-label="Previous property">‹</button><span aria-live="polite"></span><button type="button" data-map-next aria-label="Next property">›</button>`;
            const counter = navigation.querySelector('span');
            const previous = navigation.querySelector('[data-map-previous]');
            const next = navigation.querySelector('[data-map-next]');
            previous.disabled = next.disabled = located.length < 2;
            container.closest('.owner-property-map-panel').querySelector('.owner-property-map-heading').append(navigation);
            const show = property => {
                card.classList.remove('is-visible');
                card.innerHTML = `<a href="${link('property', property.id)}" aria-label="View ${esc(property.title)}"><img src="${api.photo(property, 300)}" alt=""><div><strong>${esc(property.title)}</strong><span>${money(property.price)} / ${property.period === 'Daily' ? 'night' : 'month'}</span><small class="owner-map-status owner-map-status--${esc(property.status)}">${esc(labels[property.status] || property.status)}</small></div></a>`;
                requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('is-visible')));
            };
            const selectProperty = (index, move = true) => {
                selected = (index + located.length) % located.length;
                const property = located[selected];
                counter.textContent = `${selected + 1} / ${located.length}`;
                markers.forEach((marker, i) => {
                    marker.classList.toggle('is-selected', i === selected);
                    marker.setAttribute('aria-pressed', String(i === selected));
                    marker.style.zIndex = i === selected ? '2' : '1';
                });
                show(property);
                if (move) {
                    browsed = true;
                    map.easeTo({ center: [Number(property.longitude), Number(property.latitude)], zoom: 14,
                        padding: { top: 30, bottom: 120, left: 25, right: 25 }, duration: 550 });
                }
            };
            previous.addEventListener('click', () => selectProperty(selected - 1));
            next.addEventListener('click', () => selectProperty(selected + 1));
            located.forEach((property, index) => {
                const point = [Number(property.longitude), Number(property.latitude)];
                bounds.extend(point);
                const marker = document.createElement('button');
                marker.type='button'; marker.className=`owner-map-marker owner-map-marker--${property.status}`;
                marker.setAttribute('aria-label', property.title); marker.innerHTML='<span></span>';
                marker.addEventListener('click', event => { event.stopPropagation(); selectProperty(index); });
                markers.push(marker);
                new maplibre.Marker({ element:marker, anchor:'bottom' }).setLngLat(point).addTo(map);
            });
            selectProperty(0, false);
            map.on('load', () => {
                if (!browsed) map.fitBounds(bounds, { padding:{ top:65,bottom:130,left:55,right:55 }, maxZoom:14, duration:0 });
            });
            map.on('click', () => card.classList.remove('is-visible'));
        } catch (error) { container.innerHTML = `<p class="owner-map-empty">${esc(error.message)}</p>`; }
    }
    function paginateOwnerList(section, rows, pageSize, label) {
        if (!section || rows.length <= pageSize) return;
        let page = 1;
        const pages = Math.ceil(rows.length / pageSize);
        const nav = document.createElement('nav');
        nav.className = 'owner-pagination';
        nav.setAttribute('aria-label', label + ' pages');
        section.append(nav);
        const paint = () => {
            const start = (page - 1) * pageSize;
            rows.forEach((row, index) => row.hidden = index < start || index >= start + pageSize);
            nav.innerHTML = `<span class="owner-pagination__summary">Showing ${start + 1}–${Math.min(start + pageSize, rows.length)} of ${rows.length}</span><div><button type="button" data-owner-page="previous" ${page === 1 ? 'disabled' : ''}>← Previous</button>${Array.from({ length: pages }, (_, index) => `<button type="button" data-owner-page="${index + 1}" ${page === index + 1 ? 'aria-current="page"' : ''}>${index + 1}</button>`).join('')}<button type="button" data-owner-page="next" ${page === pages ? 'disabled' : ''}>Next →</button></div>`;
        };
        nav.addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            page = button.dataset.ownerPage === 'previous' ? page - 1 : button.dataset.ownerPage === 'next' ? page + 1 : Number(button.dataset.ownerPage);
            paint();
            section.scrollIntoView({ block: 'start', behavior: 'smooth' });
        });
        paint();
    }
    async function landlord() {
        const me = api.user(),
            owned = state.properties.filter((p) => p.ownerId === me.id && p.status !== 'deleted' && !['changes-requested','suspended'].includes(p.reviewStatus)),
            requests = state.requests.filter((r) => r.property.ownerId === me.id),
            rentals = state.rentals.filter((r) => r.request.property.ownerId === me.id),
            tab = document.body.dataset.tab || params.get('tab') || 'overview';
        const title =
            { requests: 'Your rental requests', bookings: 'Rental arrangements', notifications: 'Notifications' }[tab] ||
            'Manage your properties';
        const copy =
            {
                requests: 'Review tenant requests and their chosen roommates.',
                bookings: 'Follow tenant arrangements and rental dates. Rent is paid directly to you.',
                notifications: 'Updates about your listings, rental requests and negotiated offers.'
            }[tab] || 'Publish each property for JD 20. Tenants pay rent and deposits directly to you.';
        const heroAction =
            tab === 'overview'
                ? '<a class="secondary" href="../landlord/add-property.html">+ Add a property</a>'
                : tab === 'requests'
                  ? '<a class="secondary" href="../landlord/bookings.html">View bookings</a>'
                  : '<a class="secondary" href="../landlord/requests.html">Review requests</a>';
        const intro = heading(title, copy, heroAction);
        const removed = state.properties.filter((p) => p.ownerId === me.id && p.reviewStatus !== 'owner-deleted'
            && (p.status === 'deleted' || ['changes-requested','suspended'].includes(p.reviewStatus)));
        const notifications = ['overview', 'notifications'].includes(tab) ? await api.getNotifications() : [];
        const propertyFeeQuote = tab === 'overview' ? await api.getFeeQuote('property') : null;
        const unread = notifications.filter((notification) => !notification.read);
        const notificationSummary = tab === 'overview' && unread.length
            ? `<a class="panel owner-notification-summary" href="../landlord/dashboard.html?tab=notifications"><span class="notification-bell" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg></span><span class="notification-summary-copy"><strong>${unread.length} unread notification${unread.length === 1 ? '' : 's'}</strong><span>New updates are waiting for you.</span></span><span class="notification-summary-link">View notifications <span aria-hidden="true">↗</span></span></a>`
            : '';
        const propertyCallout = tab === 'overview' ? propertyFeeQuote?.discount
            ? `<section class="owner-property-callout owner-property-callout--offer"><div class="owner-property-callout__badge"><strong>${propertyFeeQuote.discount}%</strong><span>OFF</span></div><div><span class="eyebrow">LIMITED-TIME POSTING OFFER</span><h2>List your next property for less</h2><p>Your property posting fee is now <s>${money(propertyFeeQuote.originalAmount)}</s> <strong>${money(propertyFeeQuote.amount)}</strong>. The discount is applied securely at checkout.</p></div><div class="owner-property-callout__actions"><button type="button" class="owner-property-callout__ai" data-portfolio-advice>✳ AI portfolio advice</button><a class="owner-property-callout__action" href="../landlord/add-property.html">+ Add property <span aria-hidden="true">↗</span></a></div></section>`
            : `<section class="owner-property-callout"><div class="owner-property-callout__icon" aria-hidden="true">⌂</div><div><span class="eyebrow">YOUR NEXT SPACE</span><h2>Ready to share another home?</h2><p>Create a clear property listing, reach housing seekers and manage every request from one place.</p></div><div class="owner-property-callout__actions"><button type="button" class="owner-property-callout__ai" data-portfolio-advice>✳ AI portfolio advice</button><a class="owner-property-callout__action" href="../landlord/add-property.html">+ Add property <span aria-hidden="true">↗</span></a></div></section>`
            : '';
        app.innerHTML =
            notificationSummary +
            propertyCallout +
            (tab === 'notifications' ? `<section class="panel owner-notifications notifications-page"><div class="section-heading"><h2>Notifications</h2>${unread.length ? `<span class="badge">${unread.length} unread</span>` : ''}</div>${unread.length ? unread.map((n) => `<article class="notification-card unread"><span class="badge warning-badge">New · ${esc(n.type?.startsWith('rental') ? 'Rental update' : n.type==='account-status'?'Account update':'Listing update')}</span><h3>${esc(n.propertyTitle || 'Property notification')}</h3><p>${esc(n.text)}</p><small>${date(n.date)}</small><div class="row-actions notification-actions">${(api.isDemo || ['listing-request-changes','listing-suspend'].includes(n.type)) && state.properties.some((p) => String(p.id) === String(n.propertyId) && p.ownerId === me.id) ? `<a class="primary" data-edit-notification="${esc(n.id)}" href="${link('add-property', n.propertyId)}">Edit listing <span aria-hidden="true">↗</span></a>` : n.route ? `<a class="secondary" href="../${esc(n.route)}">View details</a>` : ''}<button class="secondary" data-read-notification="${esc(n.id)}">Mark as read</button></div></article>`).join('') : '<div class="notifications-empty" role="status"><strong>You’re all caught up.</strong><p>No unread notifications.</p></div>'}</section>` : '') +
            (tab === 'overview'
                ? stats([
                      ['Your properties', owned.length],
                      ['Awaiting review', requests.filter((r) => r.status === 'submitted').length],
                      ['Active rentals', rentals.filter((r) => r.status === 'active').length],
                      [
                          'Listing fees',
                          money(
                              owned.reduce((n, p) => n + (p.listingFee?.status === 'paid' ? p.listingFee.amount : 0), 0)
                          )
                      ]
                  ])
                : '') +
            (tab === 'requests'
                ? ownerRequests(requests)
                : tab === 'bookings'
                  ? ownerBookings(rentals)
                  : tab === 'notifications'
                    ? ''
                    : `<div class="owner-overview-top"><section class="owner-property-map-panel"><div class="owner-property-map-heading"><div><span class="eyebrow">PROPERTY MAP</span><h3>Your property locations</h3></div><div class="owner-map-legend"><span><i class="published"></i>Published</span><span><i class="pending"></i>Review / paused</span></div></div><div class="owner-property-map"><div id="owner-properties-map"></div><article id="owner-map-card" class="owner-map-card" aria-live="polite"></article></div></section><section class="panel owner-latest-requests"><h2>Latest requests</h2>${ownerRequests(requests.slice(0, 3))}</section></div><section class="owner-spaces-list"><div class="section-heading"><h2>Your spaces</h2><a href="market.html">Compare market rents ↗</a></div><div class="owner-property-grid">${owned.length ? owned.map((p) => `<section class="panel owner-property-card"><div class="summary-photo"><img src="${api.photo(p, 400)}" alt="${esc(p.title)}"><div><h3>${esc(p.title)}</h3><p>${esc(p.area)} · ${money(p.price)} / ${p.period === 'Daily' ? 'night' : 'month'}</p></div></div><span class="badge ${p.status === 'pending' ? 'warning-badge' : ''}">${labels[p.status]}</span><p>${p.listingFee ? `Listing fee: ${money(p.listingFee.amount)} &middot; ${p.listingFee.status}${p.listingFee.simulated ? ' (demo)' : ''}` : 'Existing sample listing'}</p><p>Rule-based risk: ${p.risk}/100 · ${p.riskReasons.map(esc).join(' · ')}</p><div class="row-actions"><a class="secondary" href="${link('property', p.id)}">View listing</a><a class="secondary" href="${link('add-property', p.id)}">Edit listing</a>${p.listingFee?.status === 'unpaid' ? `<button class="primary" data-listing-fee="${p.id}">Pay listing fee &middot; JD 20</button>` : ''}<button class="secondary" data-listing="${p.id}" ${api.isDemo && ['pending', 'awaiting-fee'].includes(p.status) ? 'disabled' : ''}>${api.isDemo ? p.status === 'archived' ? 'Publish' : 'Pause listing' : p.ownerWantsPublished ? 'Pause publication' : 'Request publication'}</button>${api.isDemo ? '' : `<button class="secondary" data-market-advice="${p.id}">✳ AI market advice</button>`}</div></section>`).join('') : empty('Your first property starts here', '<a href="add-property.html" class="primary">Add a property</a>')}</div></section>`);
        if (tab === 'overview' && removed.length) app.insertAdjacentHTML('beforeend', '<section class="panel owner-corrections"><h2>Listings to correct</h2>' + removed.map((p) => '<article class="moderation-record"><span class="badge warning-badge">' + (p.reviewStatus === 'suspended' ? 'Advertisement suspended' : 'Changes requested') + '</span><h3>' + esc(p.title) + '</h3><p><strong>' + esc(p.moderation?.reason || 'Admin review') + '</strong></p><p>' + esc(p.moderation?.notes || 'Update the listing details before resubmitting.') + '</p><p>Posting fee: ' + (p.listingFee?.status === 'paid' ? money(p.listingFee.amount) + ' paid · retained' : 'Not paid') + '</p><a class="secondary" href="' + link('add-property', p.id) + '">Edit & resubmit ↗</a></article>').join('') + '</section>');
        if (tab === 'overview') {
            if (!api.isDemo) {
                app.querySelectorAll('.owner-property-card [data-listing]').forEach(button =>
                    addDeleteListingButton(button.closest('.row-actions'), button.dataset.listing)
                );
                app.querySelectorAll('.owner-corrections > .moderation-record').forEach((card, index) =>
                    addDeleteListingButton(card.querySelector('a'), removed[index].id)
                );
            }
            void mountOwnerMap([...owned, ...removed]);
            app.querySelectorAll('.owner-latest-requests > .panel:nth-of-type(n+3)').forEach((item) => item.remove());
            const spaces = app.querySelector('.owner-spaces-list');
            const propertyCards = spaces ? [...spaces.querySelectorAll('.owner-property-card')] : [];
            paginateOwnerList(spaces, propertyCards, 2, 'Properties');
            const corrections = app.querySelector('.owner-corrections');
            paginateOwnerList(corrections, corrections ? [...corrections.querySelectorAll(':scope > .moderation-record')] : [], 2, 'Listings to correct');
            if (spaces && corrections) spaces.append(corrections);
        }
        action('[data-read-notification]', async (b) => {
            await api.markNotificationRead(b.dataset.readNotification);
            await landlord();
        });
        action('[data-approve-request]', async (b) => {
            await api.reviewRequest(b.dataset.approveRequest, true, Number(b.dataset.version));
            await landlord();
        });
        action('[data-reject-request]', async (b) => {
            await api.reviewRequest(b.dataset.rejectRequest, false, Number(b.dataset.version));
            await landlord();
        });
        document.querySelectorAll('[data-listing-fee]').forEach((button) => {
            const property = owned.find((item) => String(item.id) === button.dataset.listingFee);
            if (property?.listingFee) button.innerHTML = property.listingFee.discount
                ? `Pay listing fee &middot; <s>${money(property.listingFee.originalAmount)}</s> <strong>${money(property.listingFee.amount)}</strong> <span class="fee-discount-label">${property.listingFee.discount}% off</span>`
                : `Pay listing fee &middot; ${money(property.listingFee.amount)}`;
        });
        action('[data-listing-fee]', async (b) => {
            await payFee(b.dataset.listingFee);
            if (api.isDemo) await landlord();
        });
        action('[data-listing]', async (b) => {
            const p = owned.find((p) => String(p.id) === b.dataset.listing);
            await api.setListingStatus(p.id, (api.isDemo ? p.status === 'archived' : !p.ownerWantsPublished) ? 'published' : 'archived');
            await landlord();
        });
        action('[data-delete-property]', (button) => {
            const property = [...owned, ...removed].find(p => String(p.id) === button.dataset.deleteProperty);
            if (!property) return;
            dialog('Delete listing?', `
                <p><strong>${esc(property.title)}</strong> will be removed from search. Unconfirmed applications will be cancelled. Confirmed and active rentals will stay on record.</p>
                <p class="notice"><strong>Any posting fee already paid is non-refundable.</strong></p>
                <form id="delete-property-form">
                    <p id="delete-property-error" role="alert"></p>
                    <div class="row-actions">
                        <button class="secondary" type="button" id="keep-property">Keep listing</button>
                        <button class="primary danger" type="submit">Delete listing</button>
                    </div>
                </form>`);
            const modal = document.getElementById('feature-dialog');
            const keep = document.getElementById('keep-property');
            keep.addEventListener('click', () => modal.close());
            keep.focus();
            const form = document.getElementById('delete-property-form');
            form.addEventListener('submit', async event => {
                event.preventDefault();
                const submit = form.querySelector('[type="submit"]');
                const error = document.getElementById('delete-property-error');
                if (submit.disabled) return;
                submit.disabled = true;
                error.textContent = '';
                try {
                    await api.deleteProperty(property.id);
                    modal.close();
                } catch (failure) {
                    error.textContent = failure.message;
                    submit.disabled = false;
                    return;
                }
                await landlord().catch(failure => { status.textContent = failure.message; });
            });
        });
        action('[data-market-advice]', async (button) => {
            button.disabled = true; button.textContent = '✳ Analyzing market…';
            try {
                const advice = await api.getMarketAdvice(button.dataset.marketAdvice);
                dialog('AI market advice', `<p class="sample-note">Local Ollama analysis · ${advice.rangeSource === 'comparable-listings-fallback' ? 'price range calculated from comparable listings because AI did not return valid numbers.' : 'AI price range validated before display.'} Verify against current listings and an in-person inspection.</p><div class="report-row"><span>Suggested rent range</span><strong>${money(advice.suggestedLow)}–${money(advice.suggestedHigh)}</strong></div><h3>Why</h3><p>${esc(advice.rationale || advice.summary || 'No rationale returned.')}</p><h3>Listing improvements</h3><ul>${(advice.improvements || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>No specific improvement identified.</li>'}</ul><p class="sample-note">${esc(advice.limitations || '')}</p>`);
            } finally { button.disabled = false; button.textContent = '✳ AI market advice'; }
        });
        action('[data-portfolio-advice]', async (button) => {
            button.textContent = '✳ Analyzing portfolio…';
            try {
                const advice = await api.getLandlordAiAdvice();
                dialog('AI portfolio advice', `<p>${esc(advice.summary || 'Portfolio analysis complete.')}</p>${advice.activeOffer ? `<p class="notice"><strong>${esc(advice.activeOffer.discount)}% posting offer active</strong> · available until ${date(advice.activeOffer.endsAt)}.</p>` : '<p class="sample-note">No property-posting offer is active right now.</p>'}<h3>Properties to consider</h3><ul>${(advice.recommendedAdditions || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>No specific portfolio gap identified.</li>'}</ul><h3>Pricing guidance</h3><ul>${(advice.pricingGuidance || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>Compare current listings before choosing a price.</li>'}</ul><h3>Offer advice</h3><p>${esc(advice.offerAdvice || 'No offer-specific advice available.')}</p><p class="sample-note">${(advice.cautions || []).map(esc).join(' · ') || 'Market suggestions are estimates and do not guarantee demand or occupancy.'}</p>`);
            } finally { button.textContent = '✳ AI portfolio advice'; }
        });
        action('[data-tenant-chat]', (b) => {
            const r = requests.find(r => r.id === b.dataset.tenantChat);
            window.CampusNavigate('messages.html?owner=' + encodeURIComponent(r.propertyId) + '&tenant=' + encodeURIComponent(r.tenantId));
        });
        action('[data-request-details]', (button) => {
            const request = requests.find(r => r.id === button.dataset.requestDetails);
            if (request) openOwnerRequestDetails(request);
        });
        if(tab==='bookings'&&api.isDemo===false) await window.CampusAmendmentsUI.mount(app,rentals,landlord);
    }
    function addDeleteListingButton(anchor, id) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary danger';
        button.dataset.deleteProperty = id;
        button.textContent = 'Delete listing';
        if (anchor.matches('.row-actions')) {
            anchor.append(button);
        } else {
            const actions = document.createElement('div');
            actions.className = 'row-actions';
            anchor.before(actions);
            actions.append(anchor, button);
        }
    }
    function ownerRequests(items) {
        return items.length
            ? items
                  .map(
                      (r) =>
                          `<section class="panel owner-request-card">
                              <span class="badge owner-request-status">${esc(ownerRequestStatus(r.status))}</span>
                              <h3>${esc(r.tenantName)}</h3>
                              <p class="owner-request-property">${esc(r.property.title)}</p>
                              <div class="row-actions"><button type="button" class="secondary" data-request-details="${esc(r.id)}">View details</button></div>
                          </section>`
                  )
                  .join('')
            : empty('No rental requests yet');
    }
    function ownerRequestStatus(status) {
        return labels[status] || { cancelled: 'Cancelled', rejected: 'Declined', draft: 'Draft',
            'waiting-roommate': 'Waiting for roommate', upcoming: 'Awaiting key handover' }[status]
            || status.replace(/-/g, ' ').replace(/^./, letter => letter.toUpperCase());
    }
    function openOwnerRequestDetails(r) {
        const roommate = r.roommateName || state.roommates.find(person => person.id === r.roommateId)?.name || 'Selected roommate';
        const fields = [
            ['Tenant', r.tenantName],
            ['Property', r.property.title],
            ['Status', ownerRequestStatus(r.status)],
            ['Occupancy', r.roommate ? 'With roommate: ' + roommate : 'Renting alone'],
            ['Start date', date(r.startDate)],
            ['End date', date(r.endDate)],
            ['Duration', r.duration + (r.property.period === 'Daily' ? ' nights' : ' months')],
            ['Whole-home rent', money(r.agreedPrice ?? r.property.price) + (r.property.period === 'Daily' ? ' / night' : ' / month')],
            ['Security deposit', money(r.deposit)],
            ['Terms version', r.termsVersion || 1],
            ['Landlord approval', r.landlordAccepted ? 'Accepted' : 'Pending']
        ];
        if (r.negotiation) fields.push(['Proposed rent', money(r.negotiation.price) + ' · ' + ownerRequestStatus(r.negotiation.status)]);
        dialog('Rental request details', `<div class="owner-request-details">
            <dl>${fields.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
            <div class="owner-request-message"><h3>Tenant message</h3><p>${esc(r.message || 'No message provided.')}</p></div>
            <p role="alert" id="request-detail-error"></p>
            <div class="row-actions">
                ${r.status === 'submitted' ? '<button type="button" class="primary" data-detail-approved="true">Approve application & these terms</button><button type="button" class="secondary danger" data-detail-approved="false">Decline</button>' : ''}
                ${!['cancelled','rejected','closed'].includes(r.status) ? '<button type="button" class="secondary" id="request-detail-meeting">Book a meeting</button>' : ''}
                ${r.negotiation?.status === 'pending' ? '<a class="secondary" href="profile.html#negotiated-rent">Review proposed rent</a>' : ''}
            </div></div>`);
        const modal = document.getElementById('feature-dialog');
        modal.setAttribute('aria-label', 'Rental request details');
        modal.querySelectorAll('[data-detail-approved]').forEach(button => button.addEventListener('click', async () => {
            const decisions = modal.querySelectorAll('[data-detail-approved]');
            decisions.forEach(control => { control.disabled = true; });
            const error = document.getElementById('request-detail-error');
            error.textContent = '';
            try {
                await api.reviewRequest(r.id, button.dataset.detailApproved === 'true', r.termsVersion || 1);
                modal.close();
                await landlord();
            } catch (failure) {
                error.textContent = failure.message;
                decisions.forEach(control => { control.disabled = false; });
            }
        }));
        document.getElementById('request-detail-meeting')?.addEventListener('click', () => {
            modal.close();
            window.CampusNavigate('messages.html?owner=' + encodeURIComponent(r.propertyId) + '&tenant=' + encodeURIComponent(r.tenantId));
        });
    }
    function ownerBookings(items) {
        if (!items.length) return empty('Arrangements appear after tenants confirm directly agreed terms');
        return `<section class="panel"><h2>Rental arrangements</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Tenants / property</th><th>Dates</th><th>Full rent / deposit</th><th>Status</th><th>Condition</th></tr></thead><tbody>${items.map(item=>{
            const r=item.request;
            return `<tr><td>${esc(r.tenantName)}${r.roommateName?' & '+esc(r.roommateName):''}<small>${esc(r.property.title)}</small></td><td>${date(r.startDate)}<small>Until ${date(item.endDate)}</small></td><td>${money(r.agreedPrice??r.property.price)} / ${r.property.period==='Daily'?'night':'month'}<small>Deposit: ${money(r.deposit)} · whole home, not per person</small><small>Paid directly; not verified by Campus Mate</small></td><td><span class="badge">${labels[item.status]||esc(item.status)}</span></td><td>${item.status==='upcoming'?'Awaiting key handover':`<a class="secondary" href="${link('condition',item.id)}">Reports & comparison</a>`}</td></tr>`;
        }).join('')}</tbody></table></div></section>`;
    }
    async function payFee(id) {
        if (api.isDemo) {
            const accepted = await new Promise((resolve) => {
                dialog('Listing fee - JD 20', '<p>Pay once to publish this property advertisement. Rent is paid directly to the landlord.</p><p class="sample-note">Demo confirmation only. No money is charged.</p><button class="primary full" id="confirm-listing-fee">Simulate listing fee &middot; JD 20</button>');
                const modal = document.getElementById('feature-dialog');
                modal.addEventListener('close', () => resolve(false), { once: true });
                document.getElementById('confirm-listing-fee').addEventListener('click', () => { resolve(true); modal.close(); }, { once: true });
            });
            if (!accepted) return;
            await api.payListingFee(id);
        } else {
            const result = await api.payListingFee(id);
            const target = new URL(result.checkoutUrl);
            const localTest = target.protocol === 'http:' && target.origin === window.parent.location.origin && ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) && /^\/billing\/(?:development\/[^/]+|stripe\/(?:checkout\/[^/]+|return))$/.test(target.pathname);
            if (target.protocol !== 'https:' && !localTest) throw Error('Listing fee checkout must use HTTPS.');
            window.parent.location.assign(target.href);
        }
    }

    async function addProperty() {
        const existing = params.get('id') ? await api.getProperty(params.get('id')) : null;
        const feeQuote = existing ? null : await api.getFeeQuote('property');
        if (existing && existing.ownerId !== api.user().id)
            throw Error('Choose one of your own properties.');
        app.innerHTML =
            heading(
                'A new place, a new possibility',
                existing ? 'Update your advertisement. Editing the same paid listing has no additional posting fee.' : 'Share your home for JD 20 per advertisement. Rent and deposits are paid directly to you.'
            ) +
            `<div class="split-grid"><section class="panel"><form id="property-form">${input('title', 'Listing title', '', 'title', 'text', 'maxlength="100" placeholder="Bright apartment in Jubeiha"')}<div class="form-row">${select('city', 'City', ['Amman', 'Irbid', 'Zarqa', 'Aqaba'])}${select('area', 'Area', ['Jubeiha', 'Shafa Badran', 'Sweileh', 'Amman Center', 'Irbid university district', 'Zarqa', 'Aqaba'])}</div><div class="form-grid">${select('type', 'Housing type', ['Apartment', 'Studio', 'Private room', 'Shared room'])}${select('period', 'Rental period', ['Monthly', 'Daily'])}${select('furnished', 'Furniture', ['Furnished', 'Partly furnished', 'Unfurnished'])}</div><div class="form-grid">${input('price', 'Rent (JD)', '', 'money', 'number', 'min="1" max="99999" step="0.01" placeholder="190"')}${input('beds', 'Bedrooms', 2, 'integer', 'number', 'min="1" max="20"')}${input('baths', 'Bathrooms', 1, 'integer', 'number', 'min="1" max="20"')}${input('size', 'Size (m²)', 85, 'integer', 'number', 'min="5" max="9999"')}${input('availableFrom', 'Available from', window.CampusToday(), 'date', 'date')}${input('availableTo', 'Available until', '2030-12-31', 'date', 'date')}</div><label class="field">Description<textarea name="description" data-regex="text" required minlength="10" maxlength="3000" placeholder="Describe the home, transport and facilities."></textarea></label><h3>Amenities</h3><div class="check-grid">${['Wi-Fi', 'Air conditioning', 'Kitchen', 'Parking', 'Balcony', 'Washing machine'].map((a) => `<label><input type="checkbox" name="amenities" value="${a}" ${a === 'Wi-Fi' ? 'checked' : ''}>${a}</label>`).join('')}</div><label class="field">Property photos<input type="file" id="property-photos" accept="image/jpeg,image/png,image/webp,image/gif" multiple required><small class="form-help">Up to 6 photos · JPG, PNG, WEBP, GIF · 10 MB each</small></label><div id="photo-previews" class="media-previews"></div><label class="field">Walkthrough video (optional)<input type="file" id="property-video" accept="video/mp4,video/webm,video/quicktime"><small class="form-help">MP4, WEBM or MOV · up to 100 MB</small></label><div id="video-preview" class="media-previews"></div><button type="submit" class="primary full">Continue to listing fee &middot; JD 20</button></form></section><aside><section class="panel"><h2>A clear listing builds trust</h2><p>Include accurate prices, dates, furniture and useful photos.</p><p class="sample-note">Rule-based checks can flag suspicious pricing or payment language for review. Image and video content is not automatically analyzed.</p><p>${api.isDemo ? 'Files are previewed locally. Refreshing clears this demo session.' : 'Your listing, uploads and correction history are saved to your account.'}</p></section><section class="panel"><h2>Listing fee &middot; JD 20</h2><p>One fee for each new property advertisement. Editing an existing paid advertisement does not charge another fee. Rent and deposits are agreed and paid directly between landlord and tenant.</p><p class="sample-note">${api.isDemo ? 'Demo: the fee confirmation is simulated; no money is charged.' : 'Payment is handled by the listing fee provider. Publication requires server confirmation.'}</p><h2>What happens next?</h2><div class="score-reasons"><span>1. Validate the listing fields</span><span>2. Preview your media</span><span>3. Calculate a sample risk score</span><span>4. Pay the JD 20 listing fee</span><span>5. Publish or wait for admin review, then receive requests</span></div></section></aside></div>`;
        const propertyForm = document.getElementById('property-form');
        if (feeQuote) {
            const offerLabel = feeQuote.discount ? ` <s>${money(feeQuote.originalAmount)}</s> · ${feeQuote.discount}% offer` : '';
            propertyForm.querySelector('[type=submit]').innerHTML = feeQuote.discount
                ? `Continue to listing fee &middot; <s>${money(feeQuote.originalAmount)}</s> <strong>${money(feeQuote.amount)}</strong> <span class="fee-discount-label">${feeQuote.discount}% off</span>`
                : `Continue to listing fee &middot; ${money(feeQuote.amount)}`;
            const intro = app.querySelector('.page-heading p');
            if (intro) intro.innerHTML = `Share your home for ${money(feeQuote.amount)} per advertisement.${offerLabel} Rent and deposits are paid directly to you.`;
            const feeHeading = [...app.querySelectorAll('aside h2')].find((heading) => heading.textContent.startsWith('Listing fee'));
            if (feeHeading) feeHeading.innerHTML = `Listing fee &middot; ${feeQuote.discount ? `<s>${money(feeQuote.originalAmount)}</s> ` : ''}${money(feeQuote.amount)}`;
        }
        const areaField = propertyForm.elements.area;
        areaField.closest('.form-row').outerHTML = `<label class="field">Property location<div id="property-location-picker"></div><small class="form-help">Search by name or place the pin accurately on the map.</small></label><input type="hidden" name="city"><input type="hidden" name="area"><input type="hidden" name="latitude"><input type="hidden" name="longitude">`;
        const propertyLocation = window.CampusLocationPicker.mount({
            root: '#property-location-picker',
            title: 'Choose the property location',
            hint: 'Search or choose directly on the map',
            onChange(locations) {
                const location = locations[0];
                propertyForm.elements.city.value = location?.city || '';
                propertyForm.elements.area.value = location?.label || '';
                propertyForm.elements.latitude.value = location?.latitude ?? '';
                propertyForm.elements.longitude.value = location?.longitude ?? '';
            }
        });
        if (existing?.latitude != null && existing?.longitude != null) {
            propertyLocation.setValue([{ label: existing.area, city: existing.city, latitude: existing.latitude, longitude: existing.longitude }]);
            propertyForm.elements.city.value = existing.city;
            propertyForm.elements.area.value = existing.area;
            propertyForm.elements.latitude.value = existing.latitude;
            propertyForm.elements.longitude.value = existing.longitude;
        }
        if (existing) {
            if (['removed','changes-requested'].includes(existing.moderation?.decision)) document.getElementById('property-form').insertAdjacentHTML('afterbegin', '<div class="notice correction-instructions"><strong>Administrator instructions: ' + esc(existing.moderation.reason) + '</strong><p>' + esc(existing.moderation.notes) + '</p><p>Resubmission requires admin approval. Your paid posting fee is retained.</p></div>');
        }
        const photos = [...(existing?.photos || [])];
        if (existing && api.isDemo && !photos.length)
            photos.push({ name: 'Sample interior', url: api.photo(existing) });
        let video = existing?.video || null;
        const photoInput = document.getElementById('property-photos');
        const photoPreviews = document.getElementById('photo-previews');
        const photoCount = document.createElement('small');
        photoCount.id = 'property-photo-count';
        photoCount.className = 'form-help';
        photoCount.setAttribute('role', 'status');
        photoPreviews.before(photoCount);
        const photoError = document.createElement('p');
        photoError.id = 'property-photo-error';
        photoError.className = 'form-help';
        photoError.setAttribute('role', 'alert');
        photoError.hidden = true;
        photoPreviews.after(photoError);
        photoInput.required = false;
        photoInput.setAttribute('aria-describedby', 'property-photo-count property-photo-error');
        function renderPhotos() {
            photoCount.textContent = `${photos.length} of 6 photos selected. You can add photos in several batches.`;
            photoInput.setCustomValidity(photos.length ? '' : 'Choose at least one photo.');
            photoPreviews.innerHTML = photos.map((photo, index) => `
                <div class="property-photo-thumb">
                    <img src="${esc(photo.url)}" alt="${esc(photo.name || 'Property photo')}">
                    <button type="button" class="property-photo-remove" data-remove-photo="${index}" aria-label="Remove photo ${index + 1}">×</button>
                </div>`).join('');
        }
        function showPhotoError(message = '') {
            photoError.textContent = message;
            photoError.hidden = !message;
        }
        renderPhotos();
        photoPreviews.addEventListener('click', event => {
            const button = event.target.closest('[data-remove-photo]');
            if (!button) return;
            const index = Number(button.dataset.removePhoto);
            const [removed] = photos.splice(index, 1);
            if (removed.file) window.CampusMedia.revoke(removed.url);
            showPhotoError();
            renderPhotos();
            const remainingButtons = photoPreviews.querySelectorAll('[data-remove-photo]');
            (remainingButtons[Math.min(index, remainingButtons.length - 1)] || photoInput).focus();
        });
        if (existing) {
            const f = document.getElementById('property-form');
            for (const name of [
                'title',
                'type',
                'period',
                'furnished',
                'price',
                'beds',
                'baths',
                'size',
                'availableFrom',
                'availableTo',
                'description'
            ])
                f.elements[name].value = existing[name];
            f.querySelectorAll('[name=amenities]').forEach(
                (input) => (input.checked = existing.amenities.includes(input.value))
            );
            if (video)
                document.getElementById('video-preview').innerHTML =
                    '<video controls preload="metadata" src="' + video.url + '"></video>';
            f.querySelector('[type=submit]').textContent = existing.moderation?.decision === 'removed' ? 'Save changes & resubmit for review' : 'Save listing changes';
        }
        photoInput.addEventListener('change', () => {
            const files = [...photoInput.files];
            photoInput.value = '';
            if (!files.length) return;
            try {
                const fileKey = file => JSON.stringify([file.name, file.size, file.lastModified]);
                const seen = new Set(photos.filter(photo => photo.file).map(photo => fileKey(photo.file)));
                const additions = files.filter(file => {
                    const key = fileKey(file);
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                if (photos.length + additions.length > 6) throw Error('Choose up to six photos in total. Remove a photo before adding more.');
                additions.forEach(file => rules.media(file, 'image'));
                photos.push(...additions.map(file => ({
                    name: file.name,
                    url: window.CampusMedia.create(file),
                    file
                })));
                showPhotoError();
                renderPhotos();
            } catch (error) {
                showPhotoError(error.message);
            }
        });
        document.getElementById('property-video').addEventListener('change', (event) => {
            try {
                if (!event.target.files.length) {
                    if (video && video.url !== existing?.video?.url)
                        window.CampusMedia.revoke(video.url);
                    video = null;
                    event.target.setCustomValidity('');
                    document.getElementById('video-preview').innerHTML = '';
                    return;
                }
                const file = event.target.files[0];
                rules.media(file, 'video');
                if (video && video.url !== existing?.video?.url)
                    window.CampusMedia.revoke(video.url);
                video = { name: file.name, url: window.CampusMedia.create(file), file };
                event.target.setCustomValidity('');
                document.getElementById('video-preview').innerHTML =
                    `<video controls preload="metadata" src="${esc(video.url)}"></video>`;
            } catch (error) {
                event.target.setCustomValidity(error.message);
                status.textContent = error.message;
            }
        });
        let pendingListing = null;
        form('property-form', async (data) => {
            if (!photos.length) throw Error('Choose at least one photo.');
            if (!propertyLocation.getValue().length) throw Error('Choose the property location on the map.');
            const values = {
                ...Object.fromEntries(data),
                amenities: data.getAll('amenities'),
                photos: [...photos],
                video
            };
            if (existing) await api.editProperty(existing.id, values);
            else {
                if (!pendingListing) pendingListing = await api.addProperty(values);
                else await api.editProperty(pendingListing.id, values);
                await payFee(pendingListing.id);
                if (!api.isDemo) return;
            }
            window.CampusNavigate('landlord.html');
        });
    }

    Object.assign(window.CampusFeatureUI, { landlord, addProperty });
})();
