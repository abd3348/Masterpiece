'use strict';
(async () => {
    const api = window.CampusAPI;
    const esc = (value) =>
        String(value ?? '').replace(
            /[&<>"']/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
        );
    const listings = (await api.getProperties())
        .map((p) => ({ ...p, tags: [p.furnished, p.type], match: api.propertyMatch(p) }))
        .sort((a, b) => b.match.score - a.match.score);
    let saved = window.CampusState.saved;
    let preferences = {};
    preferences = api.profile();
    if (window.CampusState.firstName)
        document.getElementById('user-name').textContent = ', ' + window.CampusState.firstName;
    document.getElementById('year').textContent = new Date().getFullYear();
    const profile = document.getElementById('profile');
    const profileRows = [
        [
            'Budget',
            preferences.minBudget != null
                ? `JD ${preferences.minBudget} – ${preferences.maxBudget}`
                : 'JD 150 – 200'
        ],
        [
            'Areas',
            Array.isArray(preferences.areas) && preferences.areas.length
                ? preferences.areas.join(', ')
                : 'Jubeiha, Shafa Badran, Sweileh'
        ],
        ['Work / study', preferences.destination || 'University of Jordan'],
        [
            'Lifestyle',
            [
                preferences.sleep || 'Quiet evenings',
                preferences.cleanliness != null
                    ? `Tidiness ${preferences.cleanliness}/5`
                    : 'Very tidy'
            ].join(', ')
        ],
        ['Smoking', preferences.smoking || 'Non-smoker'],
        [
            'Housing',
            [preferences.furnishing || 'Furnished', preferences.housing || 'Apartment'].join(' ')
        ]
    ];
    profileRows.forEach(([label, value]) => {
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value;
        row.append(dt, dd);
        profile.append(row);
    });
    let period = 'All';
    let favoritesOnly = false;
    const search = document.getElementById('search');
    function render() {
        const query = search.value.trim().toLowerCase();
        const filtered = listings.filter(
            (item) =>
                (period === 'All' || item.period === period) &&
                (!favoritesOnly || saved.includes(item.id)) &&
                `${item.title} ${item.area}`.toLowerCase().includes(query)
        );
        const visibleHomes = filtered.slice(0, 4);
        document.getElementById('property-grid').innerHTML = visibleHomes
            .map(
                (item) =>
                    `<article class="property"><div class="photo"><a href="property.html?id=${encodeURIComponent(item.id)}"><img src="${api.photo(item, 800)}" alt="${esc(item.title)} interior" loading="lazy"></a><span class="period">${esc(item.period)}</span><button class="save" data-save="${esc(item.id)}" aria-pressed="${saved.includes(item.id)}" aria-label="Save ${esc(item.title)}">${saved.includes(item.id) ? '♥' : '♡'}</button></div><div class="property-info"><h3><a href="property.html?id=${encodeURIComponent(item.id)}">${esc(item.title)} ↗</a></h3><p>⌖ ${esc(item.area)}</p><span class="price">JD ${Number(item.price)} <small>/ ${item.period === 'Daily' ? 'night' : 'month'}</small></span><span class="score-pill">${item.match.score}% data match</span><div class="score-reasons">${item.match.reasons
                        .filter((r) => r.matched)
                        .slice(0, 3)
                        .map((r) => `<span class="matched">✓ ${r.text}</span>`)
                        .join(
                            ''
                        )}</div><div class="tags">${item.tags.map((tag) => `<span>✓ ${esc(tag)}</span>`).join('')}</div></div><div class="property-foot">${item.period === 'Daily' ? '◷ Flexible short stays' : '☀ Explore a place that fits you'}</div></article>`
            )
            .join('');
        document.getElementById('empty').hidden = filtered.length > 0;
        document.getElementById('listing-status').textContent = filtered.length > visibleHomes.length
            ? `Showing ${visibleHomes.length} of ${filtered.length} ${favoritesOnly ? 'saved' : 'available'} homes`
            : `${filtered.length} ${favoritesOnly ? 'saved' : api.isDemo ? 'sample' : 'available'} homes`;
    }
    search.addEventListener('input', render);
    document.addEventListener('keydown', (event) => {
        if (
            event.key === '/' &&
            !event.ctrlKey &&
            !event.metaKey &&
            !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
        ) {
            event.preventDefault();
            search.focus();
        }
    });
    document.querySelectorAll('[data-period]').forEach((button) =>
        button.addEventListener('click', () => {
            period = button.dataset.period;
            document.querySelectorAll('[data-period]').forEach((item) => {
                const active = item === button;
                item.classList.toggle('selected', active);
                item.setAttribute('aria-pressed', String(active));
            });
            render();
        })
    );
    document.getElementById('favorites').addEventListener('click', (event) => {
        favoritesOnly = !favoritesOnly;
        event.currentTarget.classList.toggle('active', favoritesOnly);
        event.currentTarget.setAttribute('aria-pressed', String(favoritesOnly));
        document.getElementById('properties').scrollIntoView();
        render();
    });
    document.getElementById('property-grid').addEventListener('click', async (event) => {
        const button = event.target.closest('[data-save]');
        if (!button) return;
        const id = listings.find((item) => String(item.id) === button.dataset.save)?.id;
        if (id == null) return;
        try {
            button.disabled = true;
            await api.setFavorite(id, !saved.includes(id));
            saved = api.state.saved;
            render();
        } catch (error) {
            document.getElementById('listing-status').textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
    const dialog = document.getElementById('dialog');
    function openDialog(title, content) {
        document.getElementById('dialog-title').textContent = title;
        document.getElementById('dialog-body').innerHTML = content;
        dialog.showModal();
    }
    document.getElementById('close-dialog').addEventListener('click', () => dialog.close());
    let rentalDestination = 'properties.html';
    document
        .getElementById('review')
        .addEventListener('click', () => window.CampusNavigate(rentalDestination));
    document
        .getElementById('message-landlord')
        .addEventListener('click', () =>
            window.CampusNavigate('messages.html?owner=' + (current?.propertyId || 124))
        );
    document
        .querySelectorAll('[data-person]')
        .forEach((button) =>
            button.addEventListener('click', () => window.CampusNavigate('roommates.html'))
        );

    render();
    const propertiesSection = document.getElementById('properties');
    const propertyActions = document.createElement('div');
    propertyActions.className = 'home-property-actions';
    const allHomesLink = document.createElement('a');
    allHomesLink.className = 'home-explore-link';
    allHomesLink.href = '../public/properties.html';
    allHomesLink.innerHTML = 'Explore all homes <span aria-hidden="true">↗</span>';
    propertyActions.append(allHomesLink);
    propertiesSection.insertBefore(propertyActions, document.getElementById('property-grid'));
    if (!api.isDemo && typeof api.getAiRecommendations === 'function') {
        const aiPicks = document.createElement('button');
        aiPicks.type = 'button'; aiPicks.className = 'ai-picks-button'; aiPicks.textContent = '✳ AI picks';
        document.querySelector('#properties .filters')?.append(aiPicks);
        aiPicks.addEventListener('click', async () => {
            aiPicks.disabled = true; aiPicks.textContent = '✳ Analyzing…';
            try {
                const result = await api.getAiRecommendations();
                const homeScores = new Map((result.homes || []).map(item => [String(item.id), item]));
                listings.forEach(item => {
                    const aiMatch = homeScores.get(String(item.id));
                    if (aiMatch) item.match = { score: Number(aiMatch.score) || item.match.score, reasons: (aiMatch.reasons || []).map(text => ({ matched:true, text })) };
                });
                listings.sort((a, b) => (homeScores.has(String(b.id)) ? b.match.score : -1) - (homeScores.has(String(a.id)) ? a.match.score : -1));
                render();
                document.getElementById('listing-status').textContent += ' · ranked by local AI';
            } catch (error) { document.getElementById('listing-status').textContent = error.message; }
            finally { aiPicks.disabled = false; aiPicks.textContent = '✳ AI picks'; }
        });
    }
    const requests = await api.getRequests();
    const partialFeeQuote = await api.getFeeQuote('partial');
    const current =
        requests.find((r) =>
            ['draft','waiting-roommate','submitted','approved','inspection','agreement','payment','confirmed'].includes(r.status)
        ) || requests.find((r) => r.status === 'active');
    const rental = document.getElementById('rental');
    // An open session may still use an older CampusPages template after a code update.
    // Create the new controls when missing, without requiring a refresh that resets demo data.
    let partialOffer = document.getElementById('offer-partial-rental');
    if (!partialOffer) {
        partialOffer = document.createElement('a');
        partialOffer.id = 'offer-partial-rental';
        partialOffer.className = 'muted-button';
        partialOffer.textContent = 'Offer a partial rental ↗';
        partialOffer.href = '../tenant/sublets.html';
        document.getElementById('review').after(partialOffer);
    }
    let partialHelp = document.getElementById('partial-rental-help');
    if (!partialHelp) {
        partialHelp = document.createElement('p');
        partialHelp.id = 'partial-rental-help';
        partialHelp.className = 'partial-rental-help';
        partialHelp.textContent = 'Offer a private or shared room for 1–30 days within your rental dates. A JD 5 publishing fee applies.';
        rental.append(partialHelp);
    }
    partialOffer.hidden = true;
    partialHelp.hidden = true;
    rental.hidden = false;
    if (!current) {
        document.getElementById('rental-title').textContent =
            'No rental application in progress';
        document.getElementById('rental-description').textContent =
            'Explore homes and send a request. Your rental progress will appear here.';
        rental.querySelector('.eyebrow').textContent = 'YOUR RENTAL JOURNEY';
        rental.querySelector('dl').hidden = true;
        rental.querySelector('.timeline').hidden = true;
        document.getElementById('message-landlord').hidden = true;
        document.getElementById('review').textContent = 'Find a place ↗';
    } else {
        const descriptions = {
            draft:'Your roommate invitation needs attention. Choose another person or apply alone.',
            'waiting-roommate':'Waiting for your roommate to accept. The landlord has not received the application yet.',
            agreement:'The checklist is ready. Each tenant must accept the final agreement individually.',
            confirmed:'Your rental is confirmed. Receive the keys, then confirm move-in to activate it.',
            submitted: 'Your request was sent. Waiting for the landlord to review it.',
            approved: 'The landlord approved your request. Review your agreement to continue.',
            inspection: 'Your agreement is accepted. Check and document the apartment condition.',
            payment: 'Your condition report is saved. Confirm your direct arrangement with the landlord.',
            active: 'Your rental is active. Arrange handover and confirm receipt of your keys.'
        };
        const destinations = {
            draft:'requests', 'waiting-roommate':'requests', agreement:'rentals', confirmed:'rentals',
            submitted: 'requests',
            approved: 'rentals',
            inspection: 'inspection',
            payment: 'payment',
            active: 'rentals',
            closed: 'rentals',
            rejected: 'requests'
        };
        rentalDestination = `${destinations[current.status] || 'requests'}.html?id=${encodeURIComponent(current.id)}`;
        document.getElementById('rental-title').textContent =
            `${current.property.title}, ${current.property.area}`;
        document.getElementById('rental-description').textContent =
            (current.workflowVersion >= 2 && current.status === 'inspection' ? 'The landlord approved your application. Inspect the home before accepting the final agreement.' : descriptions[current.status]) || 'View your request for the latest update.';
        rental.querySelector('.eyebrow').textContent = api.isDemo
            ? 'ACTIVE APPLICATION · DEMO'
            : 'ACTIVE APPLICATION';
        const values = [
            current.startDate,
            `${current.duration} ${current.property.period === 'Daily' ? 'nights' : 'months'}`,
            `JD ${current.agreedPrice ?? current.property.price}`
        ];
        rental.querySelectorAll('dd').forEach((item, index) => (item.textContent = values[index]));
        const stageKeys=current.workflowVersion>=2?['submitted','inspection','agreement','payment','confirmed','active']:['submitted','approved','inspection','payment','active'];
        const stageIndex=stageKeys.indexOf(current.status);
        rental.querySelector('.timeline').innerHTML = (current.workflowVersion>=2?['Landlord review','Inspection','Individual acceptance','Direct arrangement','Key handover']:['Landlord review','Agreement','Condition report','Direct arrangement','Move-in check'])
            .map(
                (label, index) =>
                    `<li class="${index < stageIndex ? 'done' : index === stageIndex ? 'current' : ''}" ${index === stageIndex ? 'aria-current="step"' : ''}><span class="step">${index < stageIndex ? '✓' : index + 1}</span><strong>${label}</strong><small>${index < stageIndex ? 'Completed' : index === stageIndex ? 'Current step' : 'Upcoming'}</small></li>`
            )
            .join('');
        document.getElementById('review').textContent =
            current.status === 'submitted' ? 'View request ↗' : 'Continue rental ↗';
        if (api.isDemo === false && current.tenantId !== api.user().id && ['approved','inspection','agreement','payment','confirmed'].includes(current.status)) {
            rentalDestination = 'rentals.html?id=' + encodeURIComponent(current.id);
            const waiting = {
                inspection: `Waiting for ${current.tenantName} to inspect the home and record the checklist. You will accept your own agreement after that.`,
                payment: `Waiting for ${current.tenantName} to confirm the direct arrangement with the landlord. Your agreement acceptance is already saved.`,
                confirmed: `Waiting for ${current.tenantName} to receive the keys and confirm move-in. Your rental is confirmed.`
            }[current.status];
            if (waiting) {
                rental.querySelector('.eyebrow').textContent = 'WAITING FOR YOUR ROOMMATE';
                document.getElementById('rental-description').textContent = waiting;
                document.getElementById('review').textContent = 'View application status ↗';
            } else if (current.status === 'agreement') {
                document.getElementById('review').textContent = current.roommateAccepted ? 'View application status ↗' : 'Review & accept my agreement ↗';
                if (current.roommateAccepted) document.getElementById('rental-description').textContent = `Your acceptance is saved. Waiting for ${current.tenantName} to accept the same agreement.`;
            }
        }
        if (api.isDemo === false && current.status === 'draft') {
            rental.querySelector('.timeline').hidden = true;
            rental.querySelector('.eyebrow').textContent = {declined:'ROOMMATE DECLINED',cancelled:'INVITATION CANCELLED',expired:'INVITATION EXPIRED'}[current.invitationStatus] || 'INVITATION NEEDS ATTENTION';
            document.getElementById('rental-description').textContent = current.invitationStatus === 'declined'
                ? `${current.roommateName || 'The invited roommate'} declined your invitation. Choose another person or apply alone. The landlord has not received the application.`
                : 'This invitation is no longer pending. Choose another roommate or apply alone.';
            document.getElementById('review').textContent = 'Choose another roommate ↗';
            rentalDestination = 'roommates.html?' + new URLSearchParams({edit:current.id,propertyId:String(current.propertyId),startDate:current.startDate,duration:String(current.duration),message:current.message||''});
            const alone = document.createElement('a');
            alone.id = 'apply-alone-instead';
            alone.className = 'muted-button';
            alone.href = 'request.html?edit=' + encodeURIComponent(current.id) + '&alone=1';
            alone.textContent = 'Apply alone instead';
            document.getElementById('review').after(alone);
        }
        if (current.status === 'active') {
            const rentals = await api.getRentals();
            const activeRental = rentals.find((item) => item.request.id === current.id);
            if (activeRental?.moveInComplete) {
                document.getElementById('rental-description').textContent =
                    'Your rental is active and your move-in is confirmed. View your agreement, rental dates and condition reports, or offer a room for a short stay.';
                rental.querySelector('.eyebrow').textContent = 'MOVE-IN COMPLETE · YOUR ACTIVE RENTAL';
                document.getElementById('review').textContent = 'View my rental ↗';
                rentalDestination = 'rentals.html?id=' + encodeURIComponent(activeRental.id);
                rental.querySelectorAll('.timeline li').forEach((item) => {
                    item.className = 'done';
                    item.removeAttribute('aria-current');
                    item.querySelector('.step').textContent = '✓';
                    item.querySelector('small').textContent = 'Completed';
                });
                const timeline = rental.querySelector('.timeline');
                timeline.hidden = true;
                const arrival = document.createElement('div');
                arrival.id = 'move-in-arrival';
                arrival.className = `move-in-arrival${partialFeeQuote.discount ? ' move-in-arrival--offer' : ''}`;
                arrival.innerHTML = partialFeeQuote.discount
                    ? `<div class="partial-offer-highlight"><div class="partial-offer-highlight__discount"><strong>${partialFeeQuote.discount}%</strong><span>OFF</span></div><div class="arrival-copy"><span class="arrival-kicker">LIMITED-TIME PARTIAL RENTAL OFFER</span><strong>Share your room for less.</strong><span>Publish a partial rental for <s>JD ${Number(partialFeeQuote.originalAmount)}</s> <b>JD ${Number(partialFeeQuote.amount)}</b>. Your discount is applied automatically.</span></div></div>`
                    : `<div class="arrival-copy arrival-copy--welcome"><span class="arrival-kicker">MOVE-IN COMPLETE</span><strong>Welcome home.</strong><span>Keys received. Settle in and enjoy your next chapter.</span></div>`;
                timeline.after(arrival);
                const today = typeof window.CampusToday === 'function'
                    ? window.CampusToday()
                    : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman' }).format(new Date());
                if (activeRental.status === 'active' && (api.isDemo || activeRental.request.tenantId === api.user().id) && (activeRental.endDate || current.endDate) > today) {
                    partialOffer.href = '../tenant/sublets.html?rentalId=' + encodeURIComponent(activeRental.id);
                    partialOffer.hidden = false;
                    partialHelp.hidden = false;
                    partialHelp.innerHTML = partialFeeQuote.discount
                        ? `Limited-time offer: publish a private or shared room for <s>JD ${Number(partialFeeQuote.originalAmount)}</s> <strong>JD ${Number(partialFeeQuote.amount)}</strong> · ${partialFeeQuote.discount}% off.`
                        : `Offer a private or shared room for 1–30 days within your rental dates. A JD ${Number(partialFeeQuote.amount)} publishing fee applies.`;
                    partialOffer.classList.toggle('partial-offer-active', Boolean(partialFeeQuote.discount));
                }
            }
        }
    }
    document.querySelector('.preview').textContent =
        (api.isDemo ? 'Frontend demo · ' : 'Connected account · ') + 'Matching uses your preferences';
    const roommatesSection = document.getElementById('roommates');
    roommatesSection.innerHTML =
        '<div class="section-heading"><div><h2>Roommates for you</h2><p>Compatibility based on budget, sleep, work, noise, cleanliness and smoking.</p></div><a href="roommates.html">Explore people ↗</a></div>' +
        api.state.roommates
            .filter(person=>person.userId!==api.user().id)
            .map((person) => ({ person, match: api.roommateMatch(person) }))
            .sort((a, b) => b.match.score - a.match.score)
            .slice(0, 4)
            .map(
                ({ person, match }) =>
                    '<article class="person" data-roommate-id="' + esc(person.id) + '"><span class="avatar">' +
                    esc(person.name[0]) +
                    '</span><div><h3>' +
                    esc(person.name) +
                    ' <small>· ' +
                    esc(person.occupation) +
                    '</small></h3><p>' +
                    esc(person.area) +
                    ' · ' +
                    match.score +
                    '% compatibility</p></div><a class="contact" href="roommates.html">Meet them ↗</a></article>'
            )
            .join('');
    document.querySelector('.layout')?.after(roommatesSection);
    const messagesPanel = document.getElementById('messages');
    messagesPanel.innerHTML =
        '<h2>Stay connected</h2><p>Book a video meeting with a landlord or your future roommate.</p><a class="secondary" href="messages.html">View meetings ↗</a>';
})().catch((error) => {
    const message = document.createElement('p');
    message.className = 'note';
    message.setAttribute('role', 'alert');
    message.textContent = `Could not load the dashboard: ${error.message}`;
    document.querySelector('main').prepend(message);
});
