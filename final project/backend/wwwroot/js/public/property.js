/* Behavior for this page. Dynamic cards remain in JavaScript. */
(() => {
    'use strict';
    const {
        api,
        app,
        status,
        params,
        esc,
        photo,
        url,
        money,
        date,
        heading,
        summary,
        bindForm,
        matching
    } = window.CampusFlowUI;
    function photoGallery(title, photos) {
        const label = esc(title);
        const remaining = photos.length - 1;
        return `<section class="listing-photo-gallery${remaining ? ' listing-photo-gallery--more' : ''}" aria-label="Property photos">
            <button class="listing-photo-cover" id="listing-photo-cover" type="button" aria-haspopup="dialog" aria-label="Open cover photo">
                <img src="${esc(photos[0])}" alt="${label} · cover photo">
            </button>
            ${remaining ? `<button class="listing-photo-more" id="listing-photo-more" type="button" aria-haspopup="dialog" aria-label="Browse ${remaining} more ${remaining === 1 ? 'photo' : 'photos'}">
                <img src="${esc(photos[1])}" alt="">
                <span class="listing-photo-count">+${remaining}</span>
            </button>` : ''}
        </section>`;
    }
    function openPhotoGallery(title, photos, start, trigger) {
        const dialog = document.createElement('dialog');
        dialog.className = 'listing-photo-viewer';
        dialog.setAttribute('aria-label', title + ' photos');
        dialog.innerHTML = `<header class="listing-photo-viewer-bar">
            <p data-photo-position aria-live="polite"></p>
            <button class="secondary" type="button" data-close-photo autofocus>Close</button>
        </header>
        <img class="listing-photo-viewer-image">
        ${photos.length > 1 ? `<div class="listing-photo-viewer-actions">
            <button class="secondary" type="button" data-previous-photo>← Previous</button>
            <button class="secondary" type="button" data-next-photo>Next →</button>
        </div>` : ''}`;
        const image = dialog.querySelector('img');
        const position = dialog.querySelector('[data-photo-position]');
        let index = start;
        function show(offset = 0) {
            index = (index + offset + photos.length) % photos.length;
            image.src = photos[index];
            image.alt = `${title} · photo ${index + 1}`;
            position.textContent = `Photo ${index + 1} of ${photos.length}`;
        }
        dialog.querySelector('[data-close-photo]').addEventListener('click', () => dialog.close());
        dialog.querySelector('[data-previous-photo]')?.addEventListener('click', () => show(-1));
        dialog.querySelector('[data-next-photo]')?.addEventListener('click', () => show(1));
        dialog.addEventListener('keydown', event => {
            if (photos.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            show(event.key === 'ArrowLeft' ? -1 : 1);
        });
        dialog.addEventListener('close', () => {
            dialog.remove();
            trigger.focus();
        });
        show();
        document.body.append(dialog);
        dialog.showModal();
    }
    async function property() {
        const p = params.get('offer') ? await api.getSubletOffer(params.get('offer')) : await api.getProperty(params.get('id') || 124);
        const currentUser = api.user?.() || {};
        const isAdmin = currentUser.role === 'admin';
        const isLandlord = currentUser.role === 'landlord';
        const isOwner = isLandlord && String(p.ownerId) === String(currentUser.id);
        if (isLandlord) {
            const footerLink = document.querySelector('footer a');
            if (footerLink) { footerLink.href = '../landlord/dashboard.html'; footerLink.textContent = 'Back to my properties ↗'; }
        }
        const preferenceMatch = currentUser.role !== 'tenant' ? '' : api.isDemo
            ? matching(p)
            : '<div id="ai-preference-match" aria-live="polite" aria-busy="true"><span class="score-pill">✳ AI is analyzing your preferences…</span><p class="sample-note">The property page is ready; only this score is still loading.</p></div>';
        if (isAdmin) {
            const footerLink = document.querySelector?.('footer a');
            if (footerLink) { footerLink.href = '../admin/dashboard.html?tab=reports'; footerLink.textContent = 'Back to reports'; }
        }
        const reports = isAdmin ? (api.state?.reports || []).filter((r) => String(r.propertyId) === String(p.id)) : [];
        const reportId = reports.find((r) => r.id === params.get('report'))?.id;
        const adminSummary = isAdmin ? '<aside class="panel sticky admin-listing-review"><span class="badge">Administration · Listing review</span><h2>Review this listing</h2><p>' + esc(p.title) + ' · ' + esc(p.landlord) + '</p><p>Asking rent: ' + money(p.price) + ' · Listing risk: ' + esc(p.risk) + '/100</p>' + reports.map((r) => '<article><span class="badge">' + (r.status === 'open' ? 'Open report' : 'Solved') + '</span><h3>' + esc(r.reason) + '</h3><p>' + esc(r.notes) + '</p>' + (r.status === 'open' ? '<button class="secondary full" data-admin-solve="' + esc(r.id) + '">Mark solved</button>' : '') + '</article>').join('') + '<button id="admin-delete-listing" type="button" class="primary danger full">Delete listing</button><a class="secondary full" href="../admin/dashboard.html?tab=reports">Back to reports</a><p id="admin-review-status" role="status"></p></aside>' : '';
        const ownerSummary = isOwner ? `<aside class="panel sticky owner-listing-tools"><span class="badge">Owner view · ${esc(p.reviewStatus || p.status)}</span><h2>Manage this listing</h2><div class="summary-photo"><img src="${esc(api.photo(p, 300))}" alt=""><div><strong>${esc(p.title)}</strong><p>${esc(p.area)} · ${esc(p.furnished)}</p></div></div><p class="owner-listing-price">${money(p.price)} <small>/ ${p.period === 'Daily' ? 'night' : 'month'}</small></p><div class="report-row"><span>Publication</span><strong>${esc(p.status)}</strong></div><div class="report-row"><span>Posting fee</span><strong>${p.listingFee ? `${money(p.listingFee.amount)} · ${esc(p.listingFee.status)}` : 'Not available'}</strong></div><div class="owner-listing-actions"><a class="primary full" href="${url('add-property', p.id)}">Edit listing ↗</a><button class="secondary full" id="owner-toggle-listing">${p.ownerWantsPublished ? 'Pause publication' : 'Request publication'}</button><button class="secondary full" id="owner-market-advice">✳ AI market advice</button><a class="secondary full" href="../landlord/dashboard.html">Back to my properties</a></div><p id="owner-listing-status" role="status"></p></aside>` : '';
        const sideSummary = isAdmin ? adminSummary : isOwner ? ownerSummary : isLandlord ? '<aside class="panel sticky"><span class="badge">Landlord preview</span><h2>Tenant-facing listing</h2><p>This property belongs to another owner. Rental actions are available only to tenant accounts.</p><a class="secondary full" href="../landlord/dashboard.html">Back to my properties</a></aside>' : summary(p, null, p.status === 'published' ? `<a class="primary full" href="${url('request', p.id)}">Request to rent ↗</a>` : p.status === 'partial' ? '<a class="primary full" href="#partial-request-form">Request this room ↗</a>' : '<p>Listing is not accepting rental requests.</p>');
        const uploadedPhotos = Array.isArray(p.photos)
            ? p.photos.map((item) => item?.url).filter(Boolean)
            : [];
        const photos = uploadedPhotos.length ? uploadedPhotos : [photo(p)];
        app.innerHTML =
            heading(p.title, `${p.area}, ${p.city} · A space for your next chapter.`) +
            `${photoGallery(p.title, photos)}<div class="flow-layout"><div><section class="panel"><span class="badge">${p.status === 'published' ? 'Available listing' : 'Preview · ' + esc(p.status)}</span><h2>${esc(p.title)}</h2><div class="facts"><span>${p.beds}<small>Bedrooms</small></span><span>${p.baths}<small>Bathrooms</small></span><span>${p.size} m²<small>Size</small></span><span>${esc(p.furnished)}<small>${esc(p.type)}</small></span></div></section><section class="panel"><h2>About this place</h2><p>${esc(p.description)}</p><p>${date(p.availableFrom)} → ${date(p.availableTo)} · ${p.period === 'Daily' ? 'Short stays welcome' : 'Monthly rental'}</p>${isAdmin || isLandlord ? '' : preferenceMatch + '<p class="sample-note">AI compares this listing with your saved housing preferences. The score describes preference compatibility only—not listing safety or quality.</p>'}</section><section class="panel"><h2>What's included</h2><div class="amenities">${p.amenities.map((a) => `<span>✓ ${esc(a)}</span>`).join('')}</div></section><section class="panel"><h2>Property walkthrough</h2>${p.video ? `<video class="condition-video" controls preload="metadata" src="${esc(p.video.url)}"></video>` : '<div class="media-placeholder">No walkthrough uploaded for this sample home. Landlords can add a video with a new listing.</div>'}</section><section class="panel"><h2>Video analysis</h2><button class="primary" id="analyze-video" type="button" aria-controls="video-analysis-result" aria-expanded="false" ${p.video?.url ? "" : "disabled"}>✳ AI · Analyze property video</button><p id="video-analysis-status" role="status">${p.video?.url ? "Request a report about the uploaded walkthrough." : "A walkthrough video must be uploaded before analysis is available."}</p><div id="video-analysis-result" hidden></div></section><section class="panel"><h2>${isAdmin || isLandlord ? 'Listing owner' : 'Your landlord'}</h2><h3>${esc(p.landlord)}</h3>${isAdmin || isLandlord ? '<p>Owner identity shown on the tenant-facing listing.</p>' : `<p>Discuss the home, agreement and handover arrangements.</p><a class="secondary" href="messages.html?owner=${p.id}">Book a meeting</a>`}</section><section class="panel"><h2>Reviews</h2><div id="property-reviews"></div>${isAdmin || isLandlord ? '' : `<form id="review-form"><label class="field">Your rating<select name="rating" aria-label="Your rating"><option value="5">5 · Excellent</option><option value="4">4 · Good</option><option value="3">3 · Average</option><option value="2">2 · Fair</option><option value="1">1 · Poor</option></select></label><label class="field">Your experience<textarea name="text" required data-regex="text" maxlength="1000" placeholder="Share a short review."></textarea></label><button class="secondary" type="submit">${api.isDemo ? 'Add demo review' : 'Add review'}</button></form>`}</section>${isAdmin || isLandlord ? '' : `<section class="panel"><h2>Report a concern</h2><form id="report-form"><label class="field">Reason<select name="reason"><option>Suspicious pricing</option><option>Misleading photos</option><option>Incorrect details</option><option>Other concern</option></select></label><label class="field">Details<textarea name="notes" data-regex="text" required maxlength="1500" placeholder="Describe the concern for the admin."></textarea></label><button class="secondary" type="submit">Submit report</button><p id="report-success" role="status"></p></form></section>`}</div>${sideSummary}</div>`;
        document.getElementById('listing-photo-cover')?.addEventListener('click', event =>
            openPhotoGallery(p.title, photos, 0, event.currentTarget));
        document.getElementById('listing-photo-more')?.addEventListener('click', event =>
            openPhotoGallery(p.title, photos, 1, event.currentTarget));
        if (!api.isDemo && api.user?.()?.role === 'tenant' && p.status !== 'partial') {
            void (async () => {
                const target = document.getElementById('ai-preference-match');
                if (!target) return;
                try {
                    const match = await api.getAiPropertyMatch(p.id);
                    target.innerHTML = `<span class="score-pill">${esc(match.score)}% AI preference match</span><div class="score-reasons">${(match.reasons || []).map(reason => `<span class="matched" dir="auto">✓ ${esc(reason)}</span>`).join('')}</div>`;
                } catch {
                    target.innerHTML = '<p class="sample-note">AI preference match is currently unavailable. The rest of the property page remains available.</p>';
                } finally { target.setAttribute('aria-busy', 'false'); }
            })();
        }
        document.getElementById('analyze-video').addEventListener('click', async (event) => {
            const button = event.currentTarget;
            const result = document.getElementById('video-analysis-result');
            const message = document.getElementById('video-analysis-status');
            button.disabled = true;
            button.textContent = api.isDemo ? '✳ AI · Preparing demo report…' : '✳ AI · Analyzing video…';
            result.hidden = true;
            button.setAttribute('aria-expanded', 'false');
            result.setAttribute('aria-busy', 'true');
            message.textContent = api.isDemo ? 'Preparing demo report…' : 'Analyzing video…';
            try {
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const report = await api.analyzePropertyVideo(p.id);
                result.innerHTML = '<p class="sample-note">' + esc(report.demo ? 'Demo report · No video content was analyzed.' : 'AI generated observations · Review against the video and an in-person inspection.') + '</p><p dir="auto">' + esc(report.summary) + '</p>' +
                    [['Visible condition', report.condition], ['Furniture', report.furniture], ['Maintenance', report.maintenance], ['Limitations', report.limitations]].map(([label, value]) => '<div class="report-row"><span>' + label + '</span><span dir="auto">' + esc(value || 'Not assessed') + '</span></div>').join('');
                const estimate = api.estimate(p);
                result.insertAdjacentHTML('beforeend', '<div class="report-row"><span>Sample rent range (listing data)</span><strong>' + money(estimate.low) + '–' + money(estimate.high) + '</strong></div><p>Asking rent: ' + money(p.price) + '</p><p>Rule-based listing risk: ' + esc(p.risk) + '/100</p>');
                result.hidden = false;
                button.setAttribute('aria-expanded', 'true');
                message.textContent = report.demo ? 'Demo report ready.' : 'Analysis complete.';
                button.textContent = '✳ AI · Analyze again';
            } catch (error) {
                message.textContent = error.message;
                button.textContent = '✳ AI · Retry analysis';
            } finally {
                button.disabled = false;
                result.setAttribute('aria-busy', 'false');
            }
        });
        if (p.status === 'partial' && api.user().role === 'tenant') {
            app.insertAdjacentHTML('beforeend', `<section class="panel partial-request-panel"><h2>Request this partial rental</h2><p>The current tenant reviews and accepts your request.</p><form id="partial-request-form"><label class="field">Start date<input name="startDate" type="date" min="${esc(p.availableFrom > window.CampusToday() ? p.availableFrom : window.CampusToday())}" max="${esc(p.availableTo)}" value="${esc(p.availableFrom > window.CampusToday() ? p.availableFrom : window.CampusToday())}" required></label><label class="field">End date<input name="endDate" type="date" min="${esc(p.availableFrom)}" max="${esc(p.availableTo)}" value="${esc(p.availableTo)}" required></label><button class="primary" type="submit">Send request to current tenant</button><p id="partial-request-status" role="status"></p></form></section>`);
            bindForm('partial-request-form', async (data) => {
                await api.createSubletRequest(p.partialOffer.id, Object.fromEntries(data));
                document.getElementById('partial-request-status').textContent = 'Request sent. The current tenant must accept it.';
            });
        }
        const renderReviews = () =>
            (document.getElementById('property-reviews').innerHTML = p.reviews
                .map(
                    (r) =>
                        `<div class="report-row"><div><strong>${esc(r.name)} · ${r.rating}/5</strong><p>${esc(r.text)}</p></div></div>`
                )
                .join(''));
        renderReviews();
        if (isAdmin) {
            if (api.isDemo === false) { document.getElementById('admin-delete-listing').textContent='Review advertisement action'; document.querySelectorAll('[data-admin-solve]').forEach(button=>button.textContent='Record investigation outcome'); }
            const message = document.getElementById('admin-review-status');
            document.getElementById('admin-delete-listing').addEventListener('click', async (event) => {
                const button = event.currentTarget; button.disabled = true;
                try { await window.CampusModeration.review({ id: p.id, reportId, allowApproval: false, onComplete: () => window.CampusNavigate('admin/dashboard.html?tab=reports') }); }
                catch (error) { message.textContent = error.message; }
                finally { button.disabled = false; }
            });
            document.querySelectorAll('[data-admin-solve]').forEach((button) => button.addEventListener('click', async () => {
                button.disabled = true;
                try { await window.CampusModeration.resolveReport(button.dataset.adminSolve, async () => { await property(); document.getElementById('admin-review-status').textContent = 'Investigation outcome recorded and reporter notified.'; }); }
                catch (error) { message.textContent = error.message; button.disabled = false; }
                finally { button.disabled = false; }
            }));
            return;
        }
        if (isLandlord) {
            if (isOwner) {
                const ownerStatus = document.getElementById('owner-listing-status');
                document.getElementById('owner-toggle-listing')?.addEventListener('click', async (event) => {
                    const button = event.currentTarget; button.disabled = true;
                    try { await api.setListingStatus(p.id, p.ownerWantsPublished ? 'archived' : 'published'); window.location.reload(); }
                    catch (error) { ownerStatus.textContent = error.message; button.disabled = false; }
                });
                document.getElementById('owner-market-advice')?.addEventListener('click', async (event) => {
                    const button = event.currentTarget; button.disabled = true; button.textContent = '✳ Analyzing market…';
                    try {
                        const advice = await api.getMarketAdvice(p.id);
                        ownerStatus.innerHTML = `<div class="owner-advice-result"><strong>Suggested range: ${money(advice.suggestedLow)}–${money(advice.suggestedHigh)}</strong><p>${esc(advice.rationale || advice.summary || '')}</p><small>${esc(advice.limitations || 'Verify against current listings and an in-person inspection.')}</small></div>`;
                    } catch (error) { ownerStatus.textContent = error.message; }
                    finally { button.disabled = false; button.textContent = '✳ AI market advice'; }
                });
            }
            return;
        }
        bindForm('review-form', async (data) => {
            const updated = await api.addReview(p.id, Object.fromEntries(data));
            p.reviews = Array.isArray(updated?.reviews) ? updated.reviews : (await api.getProperty(p.id)).reviews;
            document.getElementById('review-form').reset();
            renderReviews();
        });
        bindForm('report-form', async (data) => {
            await api.reportProperty(p.id, Object.fromEntries(data));
            document.getElementById('report-success').textContent = api.isDemo
                ? 'Report submitted to the admin preview.'
                : 'Report submitted.';
            document.getElementById('report-form').reset();
        });
    }
    window.CampusFlowUI.render({ property: property });
})();
