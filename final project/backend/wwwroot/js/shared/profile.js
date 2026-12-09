/* Page behavior for shared/profile.js. Shared UI helpers live in shared/features.js. */
(() => {
    'use strict';
    const { api, app, esc, heading, form, input, select, dialog } = window.CampusFeatureUI;
    async function profile() {
        const me = api.user();
        app.innerHTML =
            heading(
                'Your profile',
                me.role === 'tenant' ? 'Your contact details, work or study life, and housing preferences.' : 'Your contact details and account security.'
            ) +
            `<section class="panel profile-card">
                <header class="profile-card-header">
                    <span class="avatar-circle">${esc(me.firstName[0])}</span>
                    <div><h2>${esc(me.firstName)} ${esc(me.lastName)}</h2><span class="badge">${esc(me.role)}</span></div>
                    ${me.role === 'tenant' ? '<a class="secondary" href="../tenant/preferences.html">Housing preferences</a>' : '<a class="secondary" href="../' + window.CampusAccess.dashboard(me.role) + '">Back to dashboard</a>'}
                </header>
                <form id="profile-form">
                    <div class="profile-fields">
                        ${input('firstName', 'First name', me.firstName, 'name')}
                        ${input('lastName', 'Last name', me.lastName, 'name')}
                        ${input('email', 'Email', me.email, 'email', 'email')}
                        ${input('phone', 'Jordanian mobile', me.phone, 'phone', 'tel')}
                        ${select('city', 'City', ['Amman', 'Irbid', 'Zarqa', 'Aqaba', 'Other'], me.city)}
                        ${me.role === 'tenant' ? select('occupation', 'Occupation', ['Student', 'Employee', 'Intern', 'Expatriate', 'Moving to a new city', 'Other'], me.occupation || 'Employee') : ''}
                        ${me.role === 'tenant' ? '<label class="field profile-destination">Work / study destination<input name="destination" data-regex="title" maxlength="100" value="' + esc(me.destination || '') + '"></label>' : ''}
                    </div>
                    <div class="row-actions profile-save-actions">
                        <button type="submit" class="primary">Save profile</button>
                        <button type="button" class="secondary" id="reset-password" aria-haspopup="dialog">Reset password</button>
                    </div>
                    <p id="profile-success" role="status"></p>
                </form>
                <div class="profile-face-slot"></div>
            </section>`;
        document.getElementById('reset-password').addEventListener('click', resetPassword);
        if (api.isDemo === false) {
            try {
                const face = await import('/js/shared/face-login.js');
                await face.mountProfile(document.querySelector('.profile-face-slot'));
            } catch (error) {
                document.getElementById('profile-success').textContent = error.message;
            }
        }
        form('profile-form', async (data) => {
            await api.updateProfile(Object.fromEntries(data));
            document.getElementById('profile-success').textContent = api.isDemo
                ? 'Profile updated for this session.'
                : 'Profile updated.';
            document.getElementById('profile-success').className = 'success-message';
        });
        if (['tenant', 'landlord'].includes(me.role)) {
            const requests = await api.getNegotiations();
            app.insertAdjacentHTML('beforeend', `<details class="panel" id="negotiated-rent"><summary>Agreed rental price</summary><p>Record the rent discussed with your landlord. A proposed price becomes effective after the landlord confirms it, before the arrangement is confirmed. A changed price resets earlier approvals. Rent and deposits are paid directly.</p><div id="rent-proposals"></div><p id="rent-proposal-status" role="status"></p></details>`);
            const money = (value) => 'JD ' + Number(value).toLocaleString('en-JO');
            document.getElementById('rent-proposals').innerHTML = requests.length ? requests.map((r) => {
                const n = r.negotiation;
                const editable = (r.workflowVersion >= 2 ? ['submitted','inspection','agreement','payment'].includes(r.status) : ['submitted','approved'].includes(r.status) && !r.tenantAccepted) && (me.role !== 'tenant' || r.tenantId === me.id);
                return `<article class="rent-proposal-card"><h3>${esc(r.property.title)}</h3><p>${esc(r.startDate)} → ${esc(r.endDate)} · ${r.property.period === 'Daily' ? 'Daily rent' : 'Monthly rent'}</p><dl class="summary-list"><div><dt>Advertised rent</dt><dd>${money(r.property.price)}</dd></div><div><dt>Effective rent</dt><dd>${money(r.agreedPrice ?? r.property.price)}</dd></div>${n ? `<div><dt>Latest proposed rent</dt><dd>${money(n.price)} · ${esc(n.status)}</dd></div>` : ''}</dl>${editable && me.role === 'tenant' && n?.status !== 'pending' ? `<form data-rent-proposal="${esc(r.id)}"><label class="field">Proposed rent (JD)<input name="price" type="number" min="0.01" max="99999" step="0.01" required value="${esc(r.agreedPrice ?? r.property.price)}"></label><button class="primary" type="submit">Send price for confirmation</button></form>` : ''}${editable && me.role === 'landlord' && n?.status === 'pending' ? `<div class="row-actions"><button class="primary" data-rent-review="${esc(r.id)}" data-accepted="true">Confirm proposed rent</button><button class="secondary" data-rent-review="${esc(r.id)}" data-accepted="false">Decline proposed rent</button></div>` : ''}${!editable ? '<p class="form-help">The price is locked after agreement acceptance or request closure.</p>' : n?.status === 'pending' ? '<p class="form-help">Awaiting landlord confirmation before agreement acceptance.</p>' : ''}</article>`;
            }).join('') : '<p>Your rental requests and negotiated prices will appear here.</p>';
            if (window.CampusRoute?.includes('#negotiated-rent'))
                document.getElementById('negotiated-rent').open = true;
            document.querySelectorAll('[data-rent-proposal]').forEach((element) => element.addEventListener('submit', async (event) => {
                event.preventDefault();
                if (!element.reportValidity()) return;
                const button = element.querySelector('button'); button.disabled = true;
                try { await api.proposeRent(element.dataset.rentProposal, new FormData(element).get('price')); await profile(); }
                catch (error) { document.getElementById('rent-proposal-status').textContent = error.message; }
                finally { button.disabled = false; }
            }));
            document.querySelectorAll('[data-rent-review]').forEach((button) => button.addEventListener('click', async () => {
                button.disabled = true;
                try { await api.reviewRent(button.dataset.rentReview, button.dataset.accepted === 'true'); await profile(); }
                catch (error) { document.getElementById('rent-proposal-status').textContent = error.message; }
                finally { button.disabled = false; }
            }));
        }
    }

    function resetPassword() {
        dialog('Reset password', '<p>Enter your current password to choose a new one.</p><form id="password-reset-form"><label class="field">Current password<input name="currentPassword" type="password" autocomplete="current-password" required></label><label class="field">New password<input name="newPassword" type="password" autocomplete="new-password" data-regex="password" minlength="8" maxlength="64" required aria-describedby="reset-password-help"><small id="reset-password-help">8–64 characters, uppercase, lowercase and a number. No spaces.</small></label><label class="field">Confirm new password<input name="confirmPassword" type="password" autocomplete="new-password" required></label><p id="password-reset-message" class="status-message" role="alert"></p><div class="row-actions"><button type="button" class="secondary" id="password-reset-cancel">Cancel</button><button type="submit" class="primary">Update password</button></div></form>');
        const modal = document.getElementById('feature-dialog');
        modal.setAttribute('aria-label', 'Reset password');
        const passwordForm = document.getElementById('password-reset-form');
        const fields = passwordForm.elements;
        const message = document.getElementById('password-reset-message');
        window.CampusValidation.bind(passwordForm);
        passwordForm.addEventListener('input', () => {
            message.textContent = '';
            fields.confirmPassword.setCustomValidity(fields.confirmPassword.value && fields.confirmPassword.value !== fields.newPassword.value ? 'Passwords do not match.' : '');
        });
        passwordForm.addEventListener('invalid', (event) => {
            message.textContent = event.target.validationMessage;
        }, true);
        document.getElementById('password-reset-cancel').addEventListener('click', () => modal.close());
        passwordForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            fields.confirmPassword.setCustomValidity(fields.confirmPassword.value !== fields.newPassword.value ? 'Passwords do not match.' : '');
            if (!window.CampusValidation.check(passwordForm)) return;
            const button = passwordForm.querySelector('[type="submit"]');
            button.disabled = true;
            message.textContent = '';
            try {
                await api.changePassword({ currentPassword: fields.currentPassword.value, newPassword: fields.newPassword.value });
                passwordForm.reset();
                modal.close();
                const success = document.getElementById('profile-success');
                success.textContent = api.isDemo ? 'Password updated for this session. Use your new password the next time you sign in.' : 'Password updated. Use your new password the next time you sign in.';
                success.className = 'success-message';
            } catch (error) {
                message.textContent = error.message;
            } finally { button.disabled = false; }
        });
        fields.currentPassword.focus();
    }

    window.CampusFeatureUI.profile = profile;
})();
