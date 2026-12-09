(() => {
    'use strict';
    const api = window.CampusAPI,
        page = document.body.dataset.page,
        app = document.getElementById('app'),
        status = document.getElementById('page-status');
    const params = new URLSearchParams(window.CampusRoute.split('?')[1] || '');
    const esc = (value) =>
        String(value ?? '').replace(
            /[&<>"']/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
        );
    const photo = api.photo,
        url = (name, id) =>
            window.CampusRoutes.href(name + '.html?id=' + encodeURIComponent(id), api.user().role),
        money = (value) => `JD ${Number(value).toLocaleString('en-JO')}`;
    const date = (value) =>
        value
            ? new Date(value.length === 10 ? value + 'T12:00:00' : value).toLocaleDateString(
                  'en-GB',
                  { day: 'numeric', month: 'short', year: 'numeric' }
              )
            : '—';
    const stages = ['submitted', 'approved', 'inspection', 'payment', 'active'];
    const labels = {
        submitted: 'Waiting for landlord',
        approved: 'Agreement ready',
        inspection: 'Inspect the apartment',
        payment: 'Confirm direct arrangement',
        active: 'Rental active',
        rejected: 'Request declined',
        closed: 'Rental closed',
        cancelled: 'Cancelled'
    };
    Object.assign(labels, {draft:'Invitation needs attention', 'waiting-roommate':'Waiting for roommate', agreement:'Each tenant must accept', confirmed:'Confirmed · awaiting keys'});
    const demo = api.isDemo
        ? '<p class="demo-label">Preview session · Changes reset on refresh. Rent and deposits are paid directly to the landlord.</p>'
        : '<p class="demo-label">CONNECTED API</p>';
    function heading(title, subtitle = '') {
        document.title = title + ' — Campus Mate';
        return `<div class="breadcrumb"><a href="${window.CampusRoutes.href(api.state.currentUser ? window.CampusAccess.dashboard(api.user().role) : 'public/index.html', api.user().role)}">Home</a> / ${esc(title)}</div>${demo}<div class="page-heading"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div></div>`;
    }
    function progress(r) {
        if (r.workflowVersion >= 2) {
            const keys=['submitted','inspection','agreement','payment','confirmed','active'];
            const index=keys.indexOf(r.status);
            return `<div class="progress-strip" aria-label="Rental progress">${['Landlord review','Inspect home','Individual acceptance','Direct arrangement','Key handover'].map((label,i)=>`<span class="${i<index?'complete':i===index?'now':''}">${i<index?'✓':i+1} ${label}</span>`).join('')}</div>`;
        }
        const active = stages.indexOf(r.status);
        return `<div class="progress-strip" aria-label="Rental progress">${['Request sent', 'Agreement', 'Inspection', 'Direct arrangement', 'Move in'].map((label, i) => `<span class="${i < active ? 'complete' : i === active ? 'now' : ''}" ${i === active ? 'aria-current="step"' : ''}>${i < active ? '✓' : i + 1} ${label}</span>`).join('')}</div>`;
    }
    function summary(p, r, action = '') {
        if (p.status === 'partial') return `<section class="panel sticky"><div class="summary-photo"><img src="${photo(p, 400)}" alt="${esc(p.title)}"><div><h3>${esc(p.title)}</h3><p>${esc(p.area)} · ${esc(p.type)}</p></div></div><div class="cost">${money(p.price)}<small> / day</small></div>${action}<dl class="summary-list"><div><dt>Available from</dt><dd>${date(p.availableFrom)}</dd></div><div><dt>Available until</dt><dd>${date(p.availableTo)}</dd></div></dl><p>Choose your dates below. The current tenant reviews your request. Agree any deposit and payment directly with them.</p></section>`;
        const total = r ? r.total : p.price * 2;
        return `<section class="panel sticky"><div class="summary-photo"><img src="${photo(p, 400)}" alt="${esc(p.title)} interior"><div><h3>${esc(p.title)}</h3><p>${esc(p.area)} · ${esc(p.furnished)}</p></div></div><div class="cost">${money(r?.agreedPrice ?? p.price)}<small> / ${p.period === 'Daily' ? 'night' : 'month'}</small></div>${action}<dl class="summary-list"><div><dt>Rental period</dt><dd>${r ? `${r.duration} ${p.period === 'Daily' ? 'nights' : 'months'}` : 'Choose duration'}</dd></div><div><dt>Start date</dt><dd>${r ? date(r.startDate) : 'Choose move-in date'}</dd></div>${r ? `<div><dt>End date</dt><dd>${date(r.endDate)}</dd></div>` : ''}<div><dt>Security deposit</dt><dd>${money(r?.deposit ?? p.price)}</dd></div><div><dt>Tenant platform fee</dt><dd>None</dd></div><div class="total"><dt>Quoted rent + deposit</dt><dd id="summary-total">${money(total)}</dd></div></dl><p>${p.period === 'Daily' ? 'Stay rent' : 'First rental period'} + refundable deposit. Paid directly to the landlord. Campus Mate does not collect or verify rental payments.</p></section>`;
    }
    function next(r) {
        if (api.isDemo === false && r.tenantId !== api.user().id && ['inspection','payment'].includes(r.status)) return url('rentals',r.id);
        if (r.workflowVersion >= 2 && (['agreement','confirmed'].includes(r.status) || r.status === 'inspection' && r.tenantId !== api.user().id)) return url('rentals',r.id);
        return url(
            {
                submitted: 'requests',
                approved: 'rentals',
                inspection: 'inspection',
                payment: 'payment',
                active: 'rentals',
                closed: 'rentals',
                rejected: 'requests'
            }[r.status] || 'requests',
            r.id
        );
    }
    async function action(button, fn) {
        status.textContent = '';
        button.disabled = true;
        try {
            await fn();
        } catch (error) {
            status.textContent = error.message;
            status.scrollIntoView({ block: 'nearest' });
        } finally {
            button.disabled = false;
        }
    }
    function rentalProgressControl(request, anchor) {
        if (!anchor || api.isDemo || request.tenantId !== api.user().id) return;
        const cancel = ['draft', 'waiting-roommate', 'submitted'].includes(request.status);
        if (!cancel && !['approved', 'inspection', 'agreement', 'payment', 'confirmed'].includes(request.status)) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = cancel ? 'rental-cancel-button' : 'secondary';
        button.textContent = cancel ? 'Cancel request' : 'Back one step';
        const row = anchor.closest('.row-actions');
        if (row) {
            row.append(button);
        } else {
            const actions = document.createElement('div');
            actions.className = 'row-actions rental-stage-actions';
            anchor.before(actions);
            actions.append(anchor, button);
        }
        button.addEventListener('click', () => {
            const modal = document.createElement('dialog');
            modal.className = 'rental-progress-dialog';
            modal.setAttribute('aria-labelledby', 'rental-progress-title');
            modal.setAttribute('aria-describedby', 'rental-progress-description');
            const message = cancel ? 'This request will leave your active applications and stay in your cancelled requests.'
                : request.status === 'confirmed' ? 'Your reserved dates will be released. You’ll need to confirm the arrangement again to reserve them.'
                : 'Approvals or inspection details from later steps may need to be completed again.';
            modal.innerHTML = `
                <h2 id="rental-progress-title">${cancel ? 'Cancel rental request?' : 'Go back one step?'}</h2>
                <p id="rental-progress-description">${message}</p>
                <form method="dialog" class="row-actions rental-progress-dialog-actions">
                    <button class="secondary" value="stay" autofocus>${cancel ? 'Keep request' : 'Stay on this step'}</button>
                    <button class="${cancel ? 'rental-cancel-button' : 'primary'}" value="confirm">${cancel ? 'Cancel request' : 'Go back'}</button>
                </form>`;
            modal.addEventListener('close', () => {
                const confirmed = modal.returnValue === 'confirm';
                modal.remove();
                button.focus();
                if (!confirmed) return;
                return action(button, async () => {
                    const change = cancel ? api.cancelRentalRequest : api.stepBackRentalRequest;
                    const updated = await change(request.id, request.status, request.termsVersion);
                    window.CampusNavigate(cancel ? 'home.html' : next(updated));
                });
            });
            document.body.append(modal);
            modal.showModal();
        });
    }
    function bindForm(id, fn) {
        const form = document.getElementById(id);
        window.CampusValidation.bind(form);
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!window.CampusValidation.check(form)) return;
            action(form.querySelector('[type=submit]'), () => fn(new FormData(form)));
        });
    }
    function empty(title, copy) {
        app.innerHTML =
            heading(title) +
            `<section class="panel empty-panel"><h2>${esc(copy)}</h2><p>Find a space you like and send a rental request to get started.</p><a class="primary" href="properties.html">Find a place ↗</a></section>`;
    }
    function matching(p) {
        const match = api.propertyMatch(p);
        return `<span class="score-pill">${match.score}% compatibility</span><div class="score-reasons">${match.reasons.map((r) => `<span class="${r.matched ? 'matched' : ''}">${r.matched ? '✓' : '○'} ${r.text}</span>`).join('')}</div>`;
    }

    async function stageRequest(expected) {
        const r = await api.getRequest(params.get('id'));
        if (api.isDemo === false && r.tenantId !== api.user().id && ['inspection','payment'].includes(expected)) {
            window.CampusNavigate(url('rentals',r.id));
            return null;
        }
        if (r.status !== expected) {
            window.CampusNavigate(next(r));
            return null;
        }
        return r;
    }

    function render(views) {
        document.getElementById('year').textContent = new Date().getFullYear();
        document.getElementById('global-search').addEventListener('keydown', (event) => {
            if (event.key === 'Enter')
                window.CampusNavigate(
                    'properties.html?q=' + encodeURIComponent(event.target.value)
                );
        });
        views[page]().catch((error) => {
            status.textContent = error.message;
            app.innerHTML =
                '<section class="panel empty-panel"><h2>This page could not be loaded</h2><a class="secondary" href="' +
                window.CampusAccess.dashboard(api.user().role) +
                '">Dashboard</a> <a class="primary" href="properties.html">Explore homes</a></section>';
        });
    }
    window.CampusFlowUI = {
        api,
        page,
        app,
        status,
        params,
        esc,
        photo,
        url,
        money,
        date,
        stages,
        labels,
        demo,
        heading,
        progress,
        summary,
        next,
        action,
        rentalProgressControl,
        bindForm,
        empty,
        matching,
        stageRequest,
        render
    };
})();
