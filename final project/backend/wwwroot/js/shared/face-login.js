const api = window.CampusTransport;
if (!document.querySelector('link[data-face-style]')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/css/shared/face-login.css';
    style.dataset.faceStyle = '';
    document.head.append(style);
}

const request = (path, method = 'GET', body) =>
    api.request(path, { method, body, timeoutMs: 25000 });

function modal(title) {
    const dialog = document.createElement('dialog');
    dialog.className = 'face-dialog';
    dialog.setAttribute('aria-label', title);
    const heading = document.createElement('h2');
    heading.textContent = title;
    dialog.append(heading);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.showModal();
    return dialog;
}

async function camera(start, enrollment) {
    const dialog = modal(enrollment ? 'Register your face' : 'Sign in with your face');
    dialog.insertAdjacentHTML('beforeend', `
        <p class="face-instruction" aria-live="polite">Preparing camera…</p>
        <div class="face-preview"><video autoplay muted playsinline></video><div class="face-guide"></div></div>
        <p class="face-hint" role="status"></p>
        <p class="face-check-progress"></p>
        <div class="face-actions"><button type="button" class="secondary">Cancel</button></div>`);
    const video = dialog.querySelector('video');
    const instruction = dialog.querySelector('.face-instruction');
    const hint = dialog.querySelector('.face-hint');
    const progress = dialog.querySelector('.face-check-progress');
    const cancel = dialog.querySelector('button');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    let stream;
    let stopped = false;
    const cleanup = () => {
        stopped = true;
        stream?.getTracks().forEach(track => track.stop());
        video.srcObject = null;
    };
    dialog.addEventListener('close', cleanup, { once: true });
    window.addEventListener('pagehide', cleanup, { once: true });
    cancel.addEventListener('click', () => dialog.close());
    const messages = {
        center: 'Look straight at the camera',
        'turn-left': 'Turn slightly toward this arrow ←',
        'turn-right': 'Turn slightly toward this arrow →',
        closer: 'Move a little closer to the camera'
    };
    try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera access needs localhost or HTTPS and a supported browser.');
        stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false
        });
        if (stopped) { cleanup(); return null; }
        video.srcObject = stream;
        await video.play();
        let stage = start.stage;
        let changes = 0;
        while (!stopped) {
            instruction.textContent = messages[stage] || 'Hold still briefly';
            progress.textContent = `Step ${Math.min(changes + 1, 4)} of 4`;
            await new Promise(resolve => setTimeout(resolve, 450));
            if (stopped) return null;
            const context = canvas.getContext('2d');
            const scale = Math.max(640 / video.videoWidth, 480 / video.videoHeight);
            const width = video.videoWidth * scale;
            const height = video.videoHeight * scale;
            context.drawImage(video, (640 - width) / 2, (480 - height) / 2, width, height);
            const image = canvas.toDataURL('image/jpeg', .75).split(',')[1];
            const frame = await request('/face/' + start.sessionId + '/frame', 'POST', { image });
            if (stopped) return null;
            hint.textContent = frame.message;
            if (frame.complete) break;
            if (frame.stage !== stage) changes++;
            stage = frame.stage;
        }
        if (stopped) return null;
        stream.getTracks().forEach(track => track.stop());
        instruction.textContent = 'Finishing verification…';
        const result = await request((enrollment ? '/me/face/' : '/auth/face/') + start.sessionId + '/complete', 'POST');
        if (stopped) return null;
        dialog.close();
        return result;
    } catch (error) {
        cleanup();
        if (!dialog.open) return null;
        instruction.textContent = 'Face verification could not finish';
        hint.textContent = error.name === 'NotAllowedError' ? 'Allow camera access to continue, or use your password.' : error.message;
        cancel.textContent = 'Close';
        return null;
    } finally {
        window.removeEventListener('pagehide', cleanup);
        stream?.getTracks().forEach(track => track.stop());
    }
}

export async function login(email) {
    const start = await request('/auth/face/challenge', 'POST', { email });
    const user = await camera(start, false);
    if (user) await api.hydrate(window.CampusState);
    return user;
}

export async function mountProfile(container) {
    const data = await request('/me/face');
    const section = document.createElement('section');
    section.className = 'panel face-profile';
    section.innerHTML = `<h2>Face login</h2>
        <p>${data.enrolled ? 'Your face is registered for this account.' : 'Register your face to sign in with your email and camera.'}</p>
        <p class="form-help">Local face login uses camera movement checks. Password sign-in is always available.</p>
        <div class="row-actions"><button type="button" class="secondary" data-enroll-face>${data.enrolled ? 'Register face again' : 'Register face'}</button>
        ${data.enrolled ? '<button type="button" class="secondary danger" data-remove-face>Remove face</button>' : ''}</div>
        <p class="face-profile-status" role="status"></p>`;
    container.after(section);
    const status = section.querySelector('[role="status"]');
    const register = section.querySelector('[data-enroll-face]');
    register.disabled = !data.available;
    if (!data.available) status.textContent = 'Camera sign-in is available in local development when the face service is configured.';
    function credentials(removing) {
        const dialog = modal(removing ? 'Remove face login' : 'Register face login');
        dialog.insertAdjacentHTML('beforeend', `
            <form class="face-credentials">
                <label>Current password<input type="password" name="password" required maxlength="128" autocomplete="current-password"></label>
                ${removing ? '<p>Removing your face will sign you out. You can sign back in with your password.</p>'
                    : '<p>The camera will ask you to look forward, turn slightly and move closer. Your face template is stored encrypted.</p><p class="form-help">Movement checks may be bypassed by recordings or a virtual camera. This local feature is for development use.</p><label class="face-consent"><input type="checkbox" name="consent" required> I agree to register my face for this account.</label>'}
                <p role="alert"></p>
                <div class="face-actions"><button type="button" class="secondary" data-cancel>Cancel</button>
                    <button type="submit" class="primary">${removing ? 'Remove face' : 'Open camera'}</button></div>
            </form>`);
        dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
        dialog.querySelector('input').focus();
        const form = dialog.querySelector('form');
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (!form.reportValidity()) return;
            const button = form.querySelector('[type="submit"]');
            button.disabled = true;
            try {
                const password = form.elements.password.value;
                if (removing) {
                    await request('/me/face', 'DELETE', { password });
                    await api.hydrate(window.CampusState);
                    dialog.close();
                    window.CampusNavigate('auth/login.html');
                    return;
                }
                const start = await request('/me/face/challenge', 'POST', { password, consent: true });
                form.reset();
                dialog.close();
                const result = await camera(start, true);
                if (result) {
                    section.remove();
                    await mountProfile(container);
                }
            } catch (error) {
                form.querySelector('[role="alert"]').textContent = error.message;
                button.disabled = false;
            }
        });
    }
    register.addEventListener('click', () => credentials(false));
    section.querySelector('[data-remove-face]')?.addEventListener('click', () => credentials(true));
}
