/* Page behavior for public/market.js. Shared UI helpers live in shared/features.js. */
(() => {
    'use strict';
    const { api, state, app, status, esc, money, heading, stats, dialog } = window.CampusFeatureUI;
    const postingFees = { property: 20, partial: 5 };
    const localDateTime = (value) => {
        const date = new Date(value);
        const offset = date.getTimezoneOffset() * 60000;
        return new Date(date.getTime() - offset).toISOString().slice(0, 16);
    };
    const displayDateTime = (value) => new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium', timeStyle: 'short'
    }).format(new Date(value));
    const campaignStatus = (campaign) => {
        const now = Date.now();
        if (new Date(campaign.startDate).getTime() > now) return 'Scheduled';
        if (new Date(campaign.endDate).getTime() < now) return 'Ended';
        return 'Active';
    };

    function campaignCards() {
        const campaigns = state.feeCampaigns || [];
        if (!campaigns.length)
            return '<div class="offer-empty"><strong>No fee offers yet</strong><span>Create a limited-time discount for posting fees.</span></div>';
        return `<div class="offer-list">${campaigns.map((campaign) => {
            const base = postingFees[campaign.feeType];
            const discounted = base * (1 - campaign.discount / 100);
            return `<article class="offer-item"><div><span class="badge offer-status offer-status--${campaignStatus(campaign).toLowerCase()}">${campaignStatus(campaign)}</span><h3>${campaign.feeType === 'property' ? 'Property listing fee' : 'Partial rental posting fee'} · ${campaign.discount}% off</h3><p>${campaign.audience === 'new' ? 'New users registered during the eligibility period' : 'All eligible users'} · ${displayDateTime(campaign.startDate)} → ${displayDateTime(campaign.endDate)}</p></div><div class="offer-price"><small>Posting fee</small><span>${money(base)}</span><strong>${money(discounted)}</strong><button type="button" class="secondary offer-edit" data-edit-fee-offer="${esc(campaign.id)}">Edit offer</button></div></article>`;
        }).join('')}</div>`;
    }

    function paintCampaigns() {
        const container = document.getElementById('fee-campaign-list');
        if (container) container.innerHTML = campaignCards();
    }

    function openCampaignDialog({ suggestion = null, campaign = null } = {}) {
        const today = window.CampusToday();
        const nextMonth = new Date(`${today}T12:00:00`);
        nextMonth.setDate(nextMonth.getDate() + (suggestion?.durationDays || 30));
        const startValue = localDateTime(campaign?.startDate ?? new Date());
        const endValue = localDateTime(campaign?.endDate ?? nextMonth);
        const aiNote = suggestion ? `<div class="notice"><strong>AI suggestion · review before saving</strong><p>${esc(suggestion.summary || 'A campaign was suggested from current marketplace data.')}</p>${(suggestion.rationale || []).length ? `<ul>${suggestion.rationale.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}</div>` : '';
        dialog(campaign ? 'Edit posting-fee offer' : 'Add a posting-fee offer', `${aiNote}
            <p class="sample-note">${campaign ? 'Changes apply to future checkouts. Fees already paid stay as recorded.' : 'This offer applies to Campus Mate posting fees.'}</p>
            <form id="fee-campaign-form">
                <div class="form-grid">
                    <label class="field">Fee type<select name="feeType" ${campaign ? 'disabled' : ''}><option value="property">Property listing · JD 20</option><option value="partial">Partial rental · JD 5</option></select></label>
                    <label class="field">Discount percentage<input name="discount" type="number" min="1" max="100" step="1" value="${esc(campaign?.discount ?? suggestion?.discount ?? 50)}" required></label>
                </div>
                <div class="form-grid">
                    <label class="field">Offer starts<input name="startDate" type="datetime-local" min="${startValue}" value="${startValue}" required ${campaign ? 'readonly' : ''}></label>
                    <label class="field">Offer ends<input name="endDate" type="datetime-local" min="${startValue}" value="${endValue}" required></label>
                </div>
                <label class="field">Who can use it?<select name="audience"><option value="all">All users</option><option value="new">Newly registered users</option></select></label>
                <div id="new-user-period" class="form-grid" hidden>
                    <label class="field">Registered from<input name="registeredFrom" type="datetime-local" value="${campaign?.registeredFrom ? localDateTime(campaign.registeredFrom) : startValue}"></label>
                    <label class="field">Registered until<input name="registeredTo" type="datetime-local" value="${campaign?.registeredTo ? localDateTime(campaign.registeredTo) : endValue}"></label>
                </div>
                <div class="fee-preview" id="fee-preview" aria-live="polite"></div>
                <p id="fee-campaign-error" role="alert"></p>
                <button type="submit" class="primary full">${campaign ? 'Save changes' : 'Save offer'}</button>
            </form>`);
        const form = document.getElementById('fee-campaign-form');
        const audience = form.elements.audience;
        const preset = campaign || suggestion;
        if (preset) {
            form.elements.feeType.value = preset.feeType;
            audience.value = preset.audience;
        }
        const newUserPeriod = document.getElementById('new-user-period');
        const preview = document.getElementById('fee-preview');
        const update = () => {
            const base = postingFees[form.elements.feeType.value];
            const discount = Math.max(0, Math.min(100, Number(form.elements.discount.value) || 0));
            newUserPeriod.hidden = audience.value !== 'new';
            form.elements.registeredFrom.required = form.elements.registeredTo.required = !newUserPeriod.hidden;
            preview.innerHTML = `<span>Normal posting fee <s>${money(base)}</s></span><strong>Offer price ${money(base * (1 - discount / 100))}</strong>`;
        };
        form.addEventListener('input', update);
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(form));
            const error = document.getElementById('fee-campaign-error');
            const button = form.querySelector('[type="submit"]');
            button.disabled = true;
            try {
                const datePayload = field => campaign?.[field] && localDateTime(campaign[field]) === data[field]
                    ? campaign[field] : new Date(data[field]).toISOString();
                const payload = {
                    discount: Number(data.discount),
                    endDate: datePayload('endDate'),
                    audience: data.audience,
                    registeredFrom: data.audience === 'new' ? datePayload('registeredFrom') : null,
                    registeredTo: data.audience === 'new' ? datePayload('registeredTo') : null
                };
                const startsAt = campaign?.startDate ?? datePayload('startDate');
                if (new Date(payload.endDate) <= new Date(startsAt)) throw Error('The offer must end after it starts.');
                if (payload.audience === 'new' && new Date(payload.registeredTo) < new Date(payload.registeredFrom))
                    throw Error('The registration eligibility dates are not valid.');
                if (!campaign) Object.assign(payload, { feeType: data.feeType, startDate: startsAt });
                if (api.isDemo) {
                    state.feeCampaigns ||= [];
                    if (campaign) Object.assign(campaign, payload);
                    else state.feeCampaigns.unshift({ id: globalThis.crypto?.randomUUID?.() || String(Date.now()), ...payload });
                } else if (campaign) {
                    await api.editFeeCampaign(campaign.id, payload);
                } else {
                    await api.createFeeCampaign(payload);
                }
                document.getElementById('feature-dialog').close();
                paintCampaigns();
                status.textContent = campaign ? 'Posting-fee offer updated.' : 'Posting-fee offer saved.';
            } catch (failure) {
                error.textContent = failure.message;
                button.disabled = false;
            }
        });
        update();
    }
    async function openPortfolioAdvice(button) {
        button.disabled = true; button.textContent = '✳ Analyzing portfolio…';
        try {
            const advice = await api.getLandlordAiAdvice();
            dialog('AI portfolio advice', `<p>${esc(advice.summary || 'Portfolio analysis complete.')}</p>${advice.activeOffer ? `<p class="notice"><strong>${esc(advice.activeOffer.discount)}% posting offer active</strong> · available until ${displayDateTime(advice.activeOffer.endsAt)}.</p>` : '<p class="sample-note">No property-posting offer is active right now.</p>'}<h3>Properties to consider</h3><ul>${(advice.recommendedAdditions || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>No specific portfolio gap identified.</li>'}</ul><h3>Pricing guidance</h3><ul>${(advice.pricingGuidance || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>Compare current listings before choosing a price.</li>'}</ul><h3>Offer advice</h3><p>${esc(advice.offerAdvice || 'No offer-specific advice available.')}</p><p class="sample-note">${(advice.cautions || []).map(esc).join(' · ') || 'Market suggestions are estimates and do not guarantee demand or occupancy.'}</p>`);
        } catch (error) { status.textContent = error.message; }
        finally { button.disabled = false; button.textContent = '✳ AI portfolio advice'; }
    }
    async function openAdminMarketSummary(button) {
        button.disabled = true; button.textContent = '✳ Analyzing market…';
        try {
            const advice = await api.getAdminMarketSummary();
            dialog('AI market summary', `<p>${esc(advice.summary || 'Market analysis complete.')}</p><h3>Market highlights</h3><ul>${(advice.highlights || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>No clear highlight was identified.</li>'}</ul><h3>Demand by area</h3><ul>${(advice.demandAreas || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>There is not enough request data yet.</li>'}</ul><h3>Campaign observations</h3><ul>${(advice.campaignObservations || []).map(item => `<li>${esc(item)}</li>`).join('') || '<li>No campaign observation was returned.</li>'}</ul><p class="sample-note">${(advice.cautions || []).map(esc).join(' · ') || 'This summary describes current saved data and does not predict future demand.'}</p>`);
        } catch (error) { status.textContent = error.message; }
        finally { button.disabled = false; button.textContent = '✳ AI market summary'; }
    }
    async function openOfferSuggestion(button) {
        button.disabled = true; button.textContent = '✳ Creating suggestion…';
        try {
            const suggestion = await api.getAiFeeCampaignSuggestion();
            openCampaignDialog({ suggestion });
        } catch (error) { status.textContent = error.message; }
        finally { button.disabled = false; button.textContent = '✳ AI suggestion'; }
    }
    async function market() {
        app.innerHTML =
            heading(
                'A little perspective on the market',
                'Compare rent levels and activity across the areas you care about.'
            ) +
            `<p class="sample-note">All market data is illustrative. Area averages use listings in this preview; the trend chart uses sample historical figures.</p><div class="catalog-controls market-controls"><select id="market-period" aria-label="Rental period"><option>Monthly</option><option>Daily</option></select><select id="market-area" aria-label="Area for trend chart"><option>Jubeiha</option><option>Shafa Badran</option><option>Sweileh</option><option>Amman Center</option></select>${api.user().role === 'landlord' ? '<button type="button" class="market-ai-advice" id="market-ai-advice">✳ AI portfolio advice</button>' : api.user().role === 'admin' ? '<button type="button" class="market-ai-advice" id="admin-market-summary">✳ AI market summary</button>' : ''}</div><div id="market-content"></div>`;
        document.getElementById('market-ai-advice')?.addEventListener('click', event => openPortfolioAdvice(event.currentTarget));
        document.getElementById('admin-market-summary')?.addEventListener('click', event => openAdminMarketSummary(event.currentTarget));
        document.getElementById('market-content').addEventListener('click', event => {
            const editButton = event.target.closest('[data-edit-fee-offer]');
            if (!editButton || api.user().role !== 'admin') return;
            const campaign = state.feeCampaigns?.find(item => item.id === editButton.dataset.editFeeOffer);
            if (campaign) openCampaignDialog({ campaign });
        });
        function render() {
            const period = document.getElementById('market-period').value,
                area = document.getElementById('market-area').value,
                properties = state.properties.filter(
                    (p) => p.status === 'published' && p.period === period
                ),
                areas = [...new Set(properties.map((p) => p.area))];
            const values = areas.map((area) => {
                const homes = properties.filter((p) => p.area === area);
                return {
                    area,
                    count: homes.length,
                    average: homes.reduce((n, p) => n + p.price, 0) / homes.length,
                    demand: state.requests.filter(
                        (r) => r.property.area === area && r.property.period === period
                    ).length
                };
            });
            const max = Math.max(1, ...values.map((v) => v.average)),
                target =
                    values.find((v) => v.area === area)?.average || (period === 'Daily' ? 18 : 190),
                trend = [0.93, 0.96, 0.94, 0.99, 1.02, 1].map((n) => Math.round(target * n)),
                high = Math.max(...trend) * 1.1,
                low = Math.min(...trend) * 0.9,
                points = trend.map(
                    (n, i) => `${50 + i * 88},${180 - ((n - low) / (high - low)) * 130}`
                ),
                months = ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'];
            const statCards = stats([
                    ['Listed properties', properties.length],
                    [
                        'Average rent',
                        money(
                            properties.length
                                ? properties.reduce((n, p) => n + p.price, 0) / properties.length
                                : 0
                        ),
                        period === 'Daily' ? 'Per night' : 'Per month'
                    ],
                    [
                        'Housing seekers',
                        state.users.filter((u) => u.role === 'tenant' && u.active).length
                    ],
                    ['Rental requests', state.requests.length]
                ]);
            const offersPanel = api.user().role === 'admin' ? `<section class="panel fee-offers"><div class="fee-offers__heading"><div><span class="eyebrow">POSTING FEE OFFERS</span><h2>Campaigns & discounts</h2><p>Discount posting fees for a limited period.</p></div><div class="row-actions"><button type="button" class="secondary" id="ai-offer-suggestion">✳ AI suggestion</button><button type="button" class="primary" id="add-fee-offer">＋ Add offer</button></div></div><div id="fee-campaign-list">${campaignCards()}</div></section>` : '';
            document.getElementById('market-content').innerHTML =
                `<div class="market-overview-grid market-overview-grid--${api.user().role}"><div class="market-stat-block">${statCards}</div>${offersPanel}</div><div class="split-grid"><section class="panel"><h2>Rent by area</h2><div class="market-bars">${values.map((v) => `<div class="market-bar"><div class="label"><span>${esc(v.area)} · ${v.count} homes</span><strong>${money(v.average)}</strong></div><div class="track"><div class="fill" style="width:${(v.average / max) * 100}%"></div></div></div>`).join('') || '<p>No published listings for this period.</p>'}</div><div class="table-wrap"><table class="data-table"><caption>Area activity</caption><thead><tr><th>Area</th><th>Properties</th><th>Requests</th><th>Average rent</th></tr></thead><tbody>${values.map((v) => `<tr><td>${esc(v.area)}</td><td>${v.count}</td><td>${v.demand}</td><td>${money(v.average)}</td></tr>`).join('')}</tbody></table></div></section><div><section class="panel"><h2>${esc(area)} rent trend</h2><svg class="trend-chart" viewBox="0 0 540 230" role="img" aria-label="Illustrative rent trend from May to October"><title>Sample rent: ${trend.join(', ')} JD</title><path d="M50 185H500 M50 120H500 M50 55H500" fill="none" stroke="#e3ded2"/><polyline points="${points.join(' ')}" fill="none" stroke="#52785a" stroke-width="3"/>${trend.map((n, i) => `<circle cx="${50 + i * 88}" cy="${points[i].split(',')[1]}" r="5" fill="#dfa375"/><text x="${50 + i * 88}" y="215" text-anchor="middle" fill="#6d7972" font-size="11">${months[i]}</text><text x="${50 + i * 88}" y="${Number(points[i].split(',')[1]) - 12}" text-anchor="middle" fill="#173d36" font-size="11">${n}</text>`).join('')}</svg><p>Sample historical series · ${period === 'Daily' ? 'nightly' : 'monthly'} JD</p></section><section class="panel"><h2>Popular housing types</h2>${['Apartment', 'Studio', 'Private room', 'Shared room'].map((type) => `<div class="report-row"><span>${type}</span><strong>${properties.filter((p) => p.type === type).length}</strong></div>`).join('')}<p>Most requested area: ${values.sort((a, b) => b.demand - a.demand)[0]?.demand ? esc(values[0].area) : 'No requests yet'}</p><p>Confirmed stays: ${state.rentals.length} · New session listings: ${state.properties.filter((p) => p.id > 1000).length}</p></section></div></div>`;
            document.getElementById('add-fee-offer')?.addEventListener('click', () => openCampaignDialog());
            document.getElementById('ai-offer-suggestion')?.addEventListener('click', event => openOfferSuggestion(event.currentTarget));
        }
        ['market-period', 'market-area'].forEach((id) =>
            document.getElementById(id).addEventListener('change', render)
        );
        render();
    }

    window.CampusFeatureUI.render({ market });
})();
