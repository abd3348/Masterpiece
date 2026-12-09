/* Maps the frontend service methods to the documented ASP.NET JSON contract. */
(() => {
    'use strict';
    if (window.CampusConfig?.mode !== 'api') return;
    const api = window.CampusAPI,
        transport = window.CampusTransport;
    api.isDemo = false;
    const key = (value) => encodeURIComponent(value);
    const version = (id) => api.state.requests.find((r) => r.id === id)?.termsVersion;
    const pick = (data, fields) =>
        Object.fromEntries(
            fields.filter((field) => data[field] !== undefined).map((field) => [field, data[field]])
        );
    function safePayload(value) {
        if (typeof value === 'string' && value.startsWith('blob:'))
            throw new Error('Upload the file first; browser blob URLs cannot be sent to the API.');
        if (Array.isArray(value)) value.forEach(safePayload);
        else if (value && typeof value === 'object') Object.values(value).forEach(safePayload);
        return value;
    }
    async function read(path) {
        return transport.request(path);
    }
    async function mutate(path, method, body) {
        const result = await transport.request(path, {
            method,
            body: body === undefined ? undefined : safePayload(body)
        });
        await transport.hydrate(api.state);
        return result;
    }
    async function media(item) {
        if (!item) return null;
        if (item.file) {
            window.CampusValidation.media(
                item.file,
                item.file.type.startsWith('image/') ? 'image' : 'video'
            );
            const data = new window.parent.FormData();
            data.append('file', item.file, item.name || item.file.name);
            const result = await transport.request('/media', { method: 'POST', body: data });
            const base = new URL(
                window.CampusConfig.apiBaseUrl,
                window.parent?.location?.href || location.href
            );
            let url;
            try {
                url = result?.url ? new URL(result.url, base) : null;
            } catch (_) {}
            if (!result?.id || !url || !['http:', 'https:'].includes(url.protocol))
                throw new Error('The media endpoint must return an id and an HTTP(S) URL.');
            return { id: result.id, name: result.name || item.name, url: url.href };
        }
        if (!item.id) throw new Error('Existing media must include its server id.');
        return pick(item, ['id', 'name', 'url']);
    }
    async function listing(data) {
        const body = pick(data, [
            'title',
            'city',
            'area',
            'latitude',
            'longitude',
            'type',
            'period',
            'furnished',
            'description',
            'availableFrom',
            'availableTo',
            'amenities'
        ]);
        for (const field of ['price', 'beds', 'baths', 'size']) body[field] = Number(data[field]);
        body.photos = await Promise.all(data.photos.map(media));
        body.video = await media(data.video);
        return body;
    }
    Object.assign(api, {
        submitSupport: (data) => mutate('/support-requests', 'POST', pick(data, ['name', 'email', 'topic', 'message'])),
        getSubletListings: () => read('/me/partial-offers'),
        getSubletRequests: () => read('/me/partial-requests'),
        createSubletListing: (data) => mutate('/partial-offers', 'POST', { ...pick(data, ['rentalId', 'occupancy', 'startDate', 'endDate', 'notes']), roomNumber: Number(data.roomNumber), price: Number(data.price) }),
        editSubletListing: (id, data) => mutate('/partial-offers/' + key(id), 'PUT', { ...pick(data, ['startDate', 'endDate', 'notes']), price: Number(data.price) }),
        deleteSubletListing: (id) => mutate('/partial-offers/' + key(id), 'DELETE'),
        reviewSubletRequest: (id, approved) => mutate('/partial-requests/' + key(id) + '/review', 'POST', { approved }),
        paySubletListingFee: (id) => mutate('/partial-offers/' + key(id) + '/listing-fee/checkout', 'POST'),
        getPublicSubletListings: () => read('/partial-offers'),
        getSubletOffer: (id) => read('/partial-offers/' + key(id)),
        createSubletRequest: (id, data) => mutate('/partial-offers/' + key(id) + '/requests', 'POST', pick(data, ['startDate', 'endDate'])),
        reviewListingAnalysis: (id) => mutate('/admin/properties/' + key(id) + '/analysis', 'POST'),
        getFeeCampaigns: () => read('/admin/fee-campaigns'),
        createFeeCampaign: (data) => mutate('/admin/fee-campaigns', 'POST', data),
        editFeeCampaign: (id, data) => mutate('/admin/fee-campaigns/' + key(id), 'PUT', data),
        getFeeQuote: (feeType) => read('/posting-fees/quote?feeType=' + key(feeType)),
        getNotifications: () => read('/me/notifications'),
        markNotificationRead: (id) => mutate('/me/notifications/' + key(id) + '/read', 'POST'),
        analyzePropertyVideo: (id) => transport.request('/properties/' + key(id) + '/video-analysis', { method: 'POST', timeoutMs: 300000 }),
        getAiRecommendations: () => transport.request('/me/ai-recommendations', { method: 'POST', timeoutMs: 120000 }),
        getAiPropertyMatch: (id) => transport.request('/properties/' + key(id) + '/ai-match', { method: 'POST', timeoutMs: 120000 }),
        getAiRoommateMatch: (id) => transport.request('/roommate-profiles/' + key(id) + '/ai-match', { method: 'POST', timeoutMs: 120000 }),
        getMarketAdvice: (id) => transport.request('/properties/' + key(id) + '/market-advice', { method: 'POST', timeoutMs: 120000 }),
        getLandlordAiAdvice: () => transport.request('/me/landlord-ai-advice', { method: 'POST', timeoutMs: 120000 }),
        getAdminMarketSummary: () => transport.request('/admin/market-summary', { method: 'POST', timeoutMs: 120000 }),
        getAiFeeCampaignSuggestion: () => transport.request('/admin/fee-campaign-suggestion', { method: 'POST', timeoutMs: 120000 }),
        getNegotiations: () => read('/me/rent-negotiations'),
        proposeRent: (id, price) => mutate('/rental-requests/' + key(id) + '/rent-proposal', 'PUT', { price: Number(price) }),
        reviewRent: (id, accepted) => mutate('/rental-requests/' + key(id) + '/rent-proposal/review', 'POST', { accepted }),
        register: (data) =>
            mutate('/auth/register', 'POST', {
                ...pick(data, [
                    'role',
                    'firstName',
                    'lastName',
                    'email',
                    'phone',
                    'password',
                    'city',
                    'occupation'
                ]),
                destination: data.destination || data.university || ''
            }),
        login: (data) => mutate('/auth/login', 'POST', pick(data, ['email', 'password'])),
        logout: () => mutate('/auth/logout', 'POST'),
        resetPreferences: () => mutate('/me/preferences', 'DELETE'),
        getPreferences: () => read('/me/preferences'),
        savePreferences: (data) => mutate('/me/preferences', 'PUT', data),
        getProperties: () => read('/properties'),
        getProperty: (id) => read('/properties/' + key(id)),
        getRequests: () => read('/rental-requests'),
        getRequest: (id) => read('/rental-requests/' + key(id)),
        setRoommateFavorite: (id, saved) => mutate('/me/roommate-favorites/' + key(id), saved ? 'PUT' : 'DELETE'),
        editRentalRequest: (id, data) => mutate('/rental-requests/' + key(id), 'PUT', data),
        respondRoommateInvitation: (id, accepted, termsVersion) => mutate('/rental-requests/' + key(id) + '/roommate-response', 'POST', { accepted, version: termsVersion }),
        cancelRoommateInvitation: (id, termsVersion = version(id)) => mutate('/rental-requests/' + key(id) + '/cancel-invitation', 'POST', {version:termsVersion}),
        stepBackRentalRequest: (id, status, termsVersion) =>
            mutate('/rental-requests/' + key(id) + '/step-back', 'POST', { status, version: termsVersion }),
        cancelRentalRequest: (id, status, termsVersion) =>
            mutate('/rental-requests/' + key(id) + '/cancel', 'POST', { status, version: termsVersion }),
        createRequest: async (data) => {
            const person = api.validateRoommate(data);
            return mutate('/rental-requests', 'POST', {
                ...pick(data, ['propertyId', 'startDate', 'duration', 'message']),
                roommate: data.roommate === true,
                roommateId: person?.id || null
            });
        },
        reviewRequest: (id, approved, termsVersion = version(id)) =>
            mutate('/rental-requests/' + key(id) + '/review', 'POST', {
                approved,
                acceptedTerms: approved,
                version: termsVersion
            }),
        signAgreement: (id, termsVersion = version(id)) =>
            mutate('/rental-requests/' + key(id) + '/agreement', 'POST', { accepted: true, version: termsVersion }),
        saveInspection: (id, data, termsVersion = version(id)) =>
            mutate('/rental-requests/' + key(id) + '/inspection', 'POST', { ...data, version: termsVersion }),
        confirmArrangement: (id, termsVersion) =>
            mutate('/rental-requests/' + key(id) + '/confirm-arrangement', 'POST', termsVersion === undefined ? undefined : { version: termsVersion }),
        getRentals: () => read('/rentals'),
        getRentalAmendments: () => read('/rental-amendments'),
        proposeRentalAmendment: (id, data) => mutate('/rentals/' + key(id) + '/amendments', 'POST', data),
        respondRentalAmendment: (id, accepted) => mutate('/rental-amendments/' + key(id) + '/response', 'POST', { accepted }),
        completeMoveIn: (id, termsVersion) =>
            mutate('/rentals/' + key(id) + '/move-in', 'POST', { confirmed: true, version: termsVersion }),
        saveCondition: async (id, phase, report) =>
            mutate('/rentals/' + key(id) + '/conditions/' + key(phase), 'PUT', {
                items: report.items,
                notes: report.notes,
                video: await media(report.video)
            }),
        closeRental: (id) => mutate('/rentals/' + key(id) + '/close', 'POST', { confirmed: true }),
        addProperty: async (data) => mutate('/properties', 'POST', await listing(data)),
        payListingFee: (id) => mutate('/properties/' + key(id) + '/listing-fee/checkout', 'POST'),
        getMeetings: () => read('/meetings'),
        createMeeting: (data) => mutate('/meetings', 'POST', pick(data, ['kind', 'targetId', 'peerId', 'title', 'startsAt', 'duration'])),
        reviewMeeting: (id, accepted) => mutate('/meetings/' + key(id) + '/response', 'POST', { accepted }),
        cancelMeeting: (id) => mutate('/meetings/' + key(id) + '/cancel', 'POST'),
        getMeetingRoom: (id) => read('/meetings/' + key(id) + '/room'),
        simulateMeetingResponse: () => { throw new Error('Simulation is unavailable in API mode.'); },
        editProperty: async (id, data) =>
            mutate('/properties/' + key(id), 'PUT', await listing(data)),
        moderateProperty: (id, keep, reason = '', notes = '') =>
            mutate('/admin/properties/' + key(id) + '/review', 'POST', { keep, reason, notes }),
        reportProperty: (id, data) =>
            mutate('/properties/' + key(id) + '/reports', 'POST', pick(data, ['reason', 'notes'])),
        toggleUser: (id) => {
            const account = api.state.users.find((user) => user.id === id);
            if (!account) throw new Error('User not found.');
            return mutate('/admin/users/' + key(id) + '/status', 'PUT', {
                active: !account.active
            });
        },
        setAccountStatus: (id, data) => mutate('/admin/users/' + key(id) + '/status', 'PUT', data),
        reviewListingDecision: (id, data) => mutate('/admin/properties/' + key(id) + '/review', 'POST', data),
        contact: (personId) => mutate('/roommate-contacts', 'POST', { personId }),
        acceptContact: (id) => mutate('/roommate-contacts/' + key(id) + '/accept', 'POST'),
        changePassword: (data) => mutate('/me/password', 'PUT', pick(data, ['currentPassword', 'newPassword'])),
        updateProfile: (data) =>
            mutate(
                '/me/profile',
                'PUT',
                pick(data, [
                    'firstName',
                    'lastName',
                    'email',
                    'phone',
                    'city',
                    'occupation',
                    'destination'
                ].filter((field) => api.user().role === 'tenant' || !['occupation', 'destination'].includes(field)))
            ),
        setFavorite: (id, saved) => mutate('/me/favorites/' + key(id), saved ? 'PUT' : 'DELETE'),
        addReview: (id, data) =>
            mutate('/properties/' + key(id) + '/reviews', 'POST', {
                rating: Number(data.rating),
                text: data.text
            }),
        setListingStatus: (id, status) =>
            mutate('/properties/' + key(id) + '/status', 'PUT', { status }),
        deleteProperty: (id) => mutate('/properties/' + key(id), 'DELETE'),
        resolveReport: (id, data) => mutate('/admin/reports/' + key(id) + '/resolve', 'POST', data),
        askAssistant: (text) =>
            transport.request('/assistant/messages', { method: 'POST', body: { text }, timeoutMs: 23000 })
    });
    window.CampusAccess.install(api);
})();
