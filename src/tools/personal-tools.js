/*
 * Daily. — Personal tools
 * ------------------------------------------------------------------
 * Vault · Splitwise · Conversion
 *
 * Part of Daily's Personal section (header, with Project Management /
 * Developer / Team / Design / Tool / HR). Loaded as a plain script
 * before React boots; exposes `window.DailyPersonalTools`. Panels
 * receive the host Panel/Icon from index.html. Pure logic lives in
 * `helpers` (unit tested in personal-tools.test.js); storage keys:
 * daily_personal_vault_v1, daily_personal_split_v1.
 *
 *   - Vault: logins, cards, notes and identities encrypted on this
 *     device with AES-256-GCM under a key derived from the user's
 *     master PIN (PBKDF2-SHA256, 600k iterations, random salt). Only
 *     the sealed blob is ever written to storage; the PIN and the
 *     derived key live in memory only and the vault re-locks after
 *     90s idle or when the tab is hidden.
 *   - Splitwise: trip/household groups with members, expenses paid by
 *     one person and split between everyone or a chosen subset, and
 *     simplified settlements ("who pays whom") computed on-device.
 */
(function () {
    'use strict';

    function h(type, props) {
        return window.React.createElement.apply(window.React, arguments);
    }
    function cryptoObj() {
        try {
            var c = (typeof window !== 'undefined' && window.crypto) || (typeof globalThis !== 'undefined' && globalThis.crypto);
            return c || null;
        } catch (e) { return null; }
    }
    function nextId(prefix) {
        try { if (typeof window !== 'undefined' && window.uid) return window.uid(); } catch (e) { }
        return (prefix || 'id') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
    function idFactoryOf(given, prefix) {
        return typeof given === 'function' ? given : function () { return nextId(prefix || 'id'); };
    }
    function loadJson(key, fallback) {
        try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
    }
    function saveJson(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { }
    }

    /* ── Account scope + personal API ────────────────────────────
       Organization sessions are addressed by "user:<id>" (derived on the
       server from the bearer token); individual/guest sessions by
       "guest:<device id>". The same key scopes the local cache while the
       server keeps the authoritative copy. Without any account the tools
       fall back to the legacy unscoped keys. */
    function accountScope(props) {
        var p = props || {};
        if (p.personalSession && p.personalSession.user && p.personalSession.user.id) return 'account:' + p.personalSession.user.id;
        if (p.orgSession && p.orgSession.user && p.orgSession.user.id) return 'user:' + p.orgSession.user.id;
        if (p.guestSession && p.guestSession.id) return 'guest:' + p.guestSession.id;
        return '';
    }
    function guestAccountKey(props) {
        var p = props || {};
        return p.guestSession && p.guestSession.id ? 'guest:' + p.guestSession.id : '';
    }
    function accountPayload(props) {
        var key = guestAccountKey(props);
        return key ? { accountKey: key } : {};
    }
    function scopedKey(baseKey, props) {
        var scope = accountScope(props);
        return scope ? baseKey + ':' + scope : baseKey;
    }
    function personalApiBase(props) {
        /* Match the organization panel's relay choice: a saved relay wins,
           and a page opened from disk defaults to a local backend. */
        var stored = '';
        try { stored = localStorage.getItem('daily_org_relay') || ''; } catch (e) { }
        if (stored) return stored.replace(/\/+$/, '');
        if (typeof location !== 'undefined' && location.protocol === 'file:') return 'http://127.0.0.1:8080';
        return String((props && props.relayBase) || '').replace(/\/+$/, '');
    }
    function personalApiRequest(props, path, opts) {
        var o = opts || {};
        var base = personalApiBase(props);
        if (!base || typeof fetch !== 'function') return Promise.reject(new Error('Personal server unavailable'));
        var headers = { 'Content-Type': 'application/json' };
        var token = props && ((props.personalSession && props.personalSession.token) || (props.orgSession && props.orgSession.token));
        if (token) headers.Authorization = 'Bearer ' + token;
        return fetch(base + '/api/personal' + path, {
            method: o.method || 'GET',
            headers: headers,
            body: o.body == null ? undefined : JSON.stringify(o.body)
        }).then(function (res) {
            return res.json().catch(function () { return null; }).then(function (data) {
                if (!res.ok) {
                    throw Object.assign(new Error((data && data.error) || ('Request failed (' + res.status + ')')), { status: res.status });
                }
                return data;
            });
        });
    }
    function withAccountQuery(path, props) {
        var key = guestAccountKey(props);
        if (!key) return path;
        return path + (path.indexOf('?') === -1 ? '?' : '&') + 'accountKey=' + encodeURIComponent(key);
    }
    function timestampOf(value) {
        var t = Date.parse(value || '');
        return isFinite(t) ? t : 0;
    }
    function downloadText(filename, text, mime) {
        try {
            var a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain' }));
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { } }, 500);
        } catch (e) { }
    }
    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
        return Promise.reject(new Error('clipboard unavailable'));
    }
    function readFileText(file, done) {
        var finish = function (text) { done(text); };
        if (file && typeof file.text === 'function') { file.text().then(finish).catch(function () { done(null); }); return; }
        try {
            var reader = new FileReader();
            reader.onload = function () { finish(String(reader.result || '')); };
            reader.onerror = function () { finish(null); };
            reader.readAsText(file);
        } catch (e) { finish(null); }
    }

    /* Shared panel styles — same tokens as the HR tools. */
    var INPUT = {
        background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8,
        padding: '8px 10px', fontSize: 13, color: 'var(--text)', outline: 'none',
        fontFamily: 'inherit', minWidth: 0, width: '100%'
    };
    var LABEL = { fontSize: 11, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 };
    var HINT = { fontSize: 11, color: 'var(--text3)', lineHeight: 1.55 };
    var CARD = { border: '1px solid var(--border)', borderRadius: 12, background: 'var(--bg3)', padding: '12px 14px' };
    var BTN_SM = { fontSize: 12, padding: '6px 12px' };
    var MEMBER_COLORS = ['#4f8ef7', '#3ecf8e', '#f7c35a', '#a78bfa', '#f76f6f', '#fb923c', '#34d399', '#e879f9', '#60a5fa', '#fbbf24', '#a3e635', '#f472b6'];

    function initialsOf(name) {
        var parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
        return ((parts[0] || '?').charAt(0) + (parts[1] ? parts[1].charAt(0) : '')).toUpperCase();
    }
    function Avatar(props) {
        var size = props.size || 30;
        return h('span', {
            title: props.title || props.name || '', 'aria-hidden': 'true',
            style: {
                width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'inline-flex',
                alignItems: 'center', justifyContent: 'center', background: props.color || 'var(--blue)',
                color: '#12141a', fontSize: Math.round(size * 0.38), fontWeight: 800, lineHeight: 1
            }
        }, initialsOf(props.name));
    }
    function IconTile(props) {
        var size = props.size || 38;
        var tone = props.tone || 'var(--blue)';
        return h('span', {
            'aria-hidden': 'true',
            style: {
                width: size, height: size, borderRadius: 10, flexShrink: 0, display: 'inline-flex',
                alignItems: 'center', justifyContent: 'center', background: tone + '22', color: tone
            }
        }, h(props.Icon, { name: props.icon, size: Math.round(size * 0.52) }));
    }
    function Chip(props) {
        var on = !!props.on;
        /* Called directly as Chip({...}, ...children) at some sites — collect them. */
        var kids = props.children;
        if (kids === undefined) kids = Array.prototype.slice.call(arguments, 1);
        return h('button', {
            key: props.key, type: 'button', 'aria-pressed': on, className: 'btn',
            style: Object.assign({}, BTN_SM, { flexShrink: 0, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5 }, on ? { background: 'var(--blue)', borderColor: 'var(--blue)', color: '#fff', fontWeight: 600 } : null, props.style || {}),
            onClick: props.onClick
        }, kids);
    }

    /* ══════════════════════════════════════════════════════════
       VAULT — pure helpers
       ══════════════════════════════════════════════════════════ */

    var VAULT_KEY = 'daily_personal_vault_v1';
    var VAULT_CATEGORIES = [
        { key: 'login', label: 'Login', icon: 'KeyRound', tone: '#4f8ef7' },
        { key: 'finance', label: 'Finance', icon: 'Wallet', tone: '#3ecf8e' },
        { key: 'card', label: 'Card', icon: 'CreditCard', tone: '#a78bfa' },
        { key: 'note', label: 'Note', icon: 'StickyNote', tone: '#f7c35a' },
        { key: 'identity', label: 'Identity', icon: 'Fingerprint', tone: '#56c8d8' },
        { key: 'other', label: 'Other', icon: 'Lock', tone: '#9a9da6' }
    ];
    function vaultCategory(key) {
        for (var i = 0; i < VAULT_CATEGORIES.length; i++) if (VAULT_CATEGORIES[i].key === key) return VAULT_CATEGORIES[i];
        return VAULT_CATEGORIES[VAULT_CATEGORIES.length - 1];
    }
    function normalizeVaultEntry(e, makeId) {
        var cat = e && e.category && vaultCategory(e.category).key === e.category ? e.category : 'login';
        var now = new Date().toISOString();
        return {
            id: (e && e.id) || makeId(),
            title: String((e && e.title) || '').trim(),
            category: cat,
            username: String((e && e.username) || '').trim(),
            password: String((e && e.password) || ''),
            url: String((e && e.url) || '').trim(),
            note: String((e && e.note) || '').trim(),
            favorite: !!(e && e.favorite),
            createdAt: (e && e.createdAt) || now,
            updatedAt: (e && e.updatedAt) || now,
            passwordUpdatedAt: (e && e.passwordUpdatedAt) || (e && e.password ? (e.updatedAt || now) : '')
        };
    }
    function validateVaultEntry(e) {
        var errors = [];
        if (!e || !String(e.title || '').trim()) errors.push('Give this item a title.');
        return errors;
    }
    var COMMON_PASSWORDS = ['password', 'password1', '123456', '12345678', '123456789', 'qwerty', 'letmein', 'admin', 'welcome', 'iloveyou', 'monkey', 'dragon', 'football', 'sunshine', 'master', 'hello123'];
    function passwordStrength(pw) {
        var s = String(pw || '');
        if (!s) return { score: 0, label: '—', entropy: 0 };
        var pool = 0;
        if (/[a-z]/.test(s)) pool += 26;
        if (/[A-Z]/.test(s)) pool += 26;
        if (/[0-9]/.test(s)) pool += 10;
        if (/[^A-Za-z0-9]/.test(s)) pool += 33;
        var entropy = Math.round(s.length * Math.log2(pool || 1) * 10) / 10;
        var score = entropy < 28 ? 1 : entropy < 40 ? 2 : entropy < 60 ? 3 : entropy < 85 ? 4 : 5;
        if (COMMON_PASSWORDS.indexOf(s.toLowerCase()) !== -1) score = Math.min(score, 1);
        if (/^(.)\1+$/.test(s)) score = Math.min(score, 1);
        var labels = ['', 'Very weak', 'Weak', 'Fair', 'Strong', 'Excellent'];
        return { score: score, label: labels[score], entropy: entropy };
    }
    function defaultRandomInt(n) {
        var c = cryptoObj();
        if (c && c.getRandomValues) {
            var limit = Math.floor(0xffffffff / n) * n;
            var buf = new Uint32Array(1);
            do { c.getRandomValues(buf); } while (buf[0] >= limit);
            return buf[0] % n;
        }
        return Math.floor(Math.random() * n);
    }
    function generatePassword(opts, randIntGiven) {
        var o = opts || {};
        var length = Math.min(64, Math.max(8, parseInt(o.length, 10) || 16));
        var randInt = typeof randIntGiven === 'function' ? randIntGiven : defaultRandomInt;
        var sets = ['abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
        if (o.numbers !== false) sets.push('0123456789');
        if (o.symbols !== false) sets.push('!@#$%^&*()-_=+');
        sets.push(''); /* placeholder removed below */
        sets.pop();
        var all = sets.join('');
        var chars = [];
        /* Guarantee one character from each set, then fill + shuffle. */
        sets.forEach(function (set) { if (chars.length < length) chars.push(set.charAt(randInt(set.length))); });
        while (chars.length < length) chars.push(all.charAt(randInt(all.length)));
        for (var i = chars.length - 1; i > 0; i--) {
            var j = randInt(i + 1);
            var tmp = chars[i]; chars[i] = chars[j]; chars[j] = tmp;
        }
        return chars.join('');
    }
    function duplicatePasswordIds(entries) {
        var seen = {}, out = {};
        (entries || []).forEach(function (e) {
            if (!e.password) return;
            if (seen[e.password]) { out[seen[e.password]] = true; out[e.id] = true; }
            else seen[e.password] = e.id;
        });
        return out;
    }
    function passwordAgeDays(entry, nowMs) {
        if (!entry || !entry.passwordUpdatedAt) return null;
        var t = Date.parse(entry.passwordUpdatedAt);
        if (!isFinite(t)) return null;
        return Math.max(0, Math.floor(((typeof nowMs === 'number' ? nowMs : Date.now()) - t) / 86400000));
    }
    function searchVaultEntries(entries, opts) {
        var o = opts || {};
        var q = String(o.query || '').trim().toLowerCase();
        return (entries || []).filter(function (e) {
            if (o.category && o.category !== 'all' && e.category !== o.category) return false;
            if (o.favoritesOnly && !e.favorite) return false;
            if (!q) return true;
            return [e.title, e.username, e.url, e.note, e.category].join(' ').toLowerCase().indexOf(q) !== -1;
        }).sort(function (a, b) {
            if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
            return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
        });
    }

    /* ══════════════════════════════════════════════════════════
       VAULT — AES-256-GCM seal/open (Web Crypto, secure contexts)
       ══════════════════════════════════════════════════════════ */

    var VAULT_ITERATIONS = 600000;
    function utf8Bytes(text) {
        if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(text));
        var bin = unescape(encodeURIComponent(String(text)));
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
    function bytesToText(bytes) {
        if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
        var bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return decodeURIComponent(escape(bin));
    }
    function b64Encode(bytes) {
        var bin = '', CH = 32768;
        for (var i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
        return btoa(bin);
    }
    function b64Decode(text) {
        var bin = atob(String(text || ''));
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
    function randomBytes(n) {
        var c = cryptoObj();
        var out = new Uint8Array(n);
        if (c && c.getRandomValues) c.getRandomValues(out);
        else for (var i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
        return out;
    }
    function vaultCryptoAvailable() {
        var c = cryptoObj();
        return !!(c && c.subtle && c.subtle.importKey && c.subtle.deriveKey);
    }
    function deriveVaultKey(pin, saltBytes, iterations) {
        var c = cryptoObj();
        if (!c || !c.subtle) return Promise.reject(new Error('Web Crypto unavailable'));
        return c.subtle.importKey('raw', utf8Bytes(String(pin || '')), 'PBKDF2', false, ['deriveKey'])
            .then(function (base) {
                return c.subtle.deriveKey(
                    { name: 'PBKDF2', salt: saltBytes, iterations: iterations || VAULT_ITERATIONS, hash: 'SHA-256' },
                    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            });
    }
    function sealWithKey(key, doc) {
        var c = cryptoObj();
        var iv = randomBytes(12);
        return c.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, utf8Bytes(JSON.stringify(doc)))
            .then(function (buf) { return { iv: iv, data: new Uint8Array(buf) }; });
    }
    function createSealedVault(pin, doc, opts) {
        var iterations = (opts && opts.iterations) || VAULT_ITERATIONS;
        var salt = randomBytes(16);
        return deriveVaultKey(pin, salt, iterations).then(function (key) {
            return sealWithKey(key, doc).then(function (sealed) {
                return {
                    sealed: {
                        v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter: iterations,
                        salt: b64Encode(salt), iv: b64Encode(sealed.iv), data: b64Encode(sealed.data),
                        createdAt: new Date().toISOString()
                    },
                    key: key
                };
            });
        });
    }
    function openSealedVault(pin, sealed) {
        var c = cryptoObj();
        if (!c || !c.subtle) return Promise.reject(new Error('Web Crypto unavailable'));
        if (!sealed || !sealed.salt || !sealed.iv || !sealed.data) return Promise.reject(new Error('Damaged vault file'));
        return deriveVaultKey(pin, b64Decode(sealed.salt), sealed.iter || VAULT_ITERATIONS).then(function (key) {
            return c.subtle.decrypt({ name: 'AES-GCM', iv: b64Decode(sealed.iv) }, key, b64Decode(sealed.data))
                .then(function (buf) { return { doc: JSON.parse(bytesToText(new Uint8Array(buf))), key: key }; });
        });
    }
    function resealVault(key, sealedMeta, doc) {
        return sealWithKey(key, doc).then(function (sealed) {
            return Object.assign({}, sealedMeta, {
                iv: b64Encode(sealed.iv), data: b64Encode(sealed.data),
                updatedAt: new Date().toISOString()
            });
        });
    }
    function isSealedVault(v) {
        return !!(v && v.v === 1 && v.alg === 'AES-256-GCM' && v.salt && v.iv && v.data);
    }

    /* ══════════════════════════════════════════════════════════
       SPLITWISE — pure helpers
       ══════════════════════════════════════════════════════════ */

    var SPLIT_KEY = 'daily_personal_split_v1';
    var EXPENSE_CATEGORIES = [
        { key: 'food', label: 'Food', icon: 'UtensilsCrossed', tone: '#f76f6f', words: ['food', 'pizza', 'burger', 'lunch', 'dinner', 'breakfast', 'restaurant', 'cafe', 'thali', 'biryani', 'meal', 'snack', 'khana'] },
        { key: 'drinks', label: 'Chai & Drinks', icon: 'Coffee', tone: '#fb923c', words: ['chai', 'tea', 'coffee', 'juice', 'soda', 'shake', 'beer', 'drink'] },
        { key: 'ride', label: 'Bike / Ride', icon: 'Bike', tone: '#60a5fa', words: ['bike', 'motorcycle', 'scooter', 'auto', 'rickshaw', 'bicycle'] },
        { key: 'fuel', label: 'Fuel', icon: 'Fuel', tone: '#34d399', words: ['fuel', 'petrol', 'diesel', 'cng', 'gas'] },
        { key: 'travel', label: 'Travel', icon: 'Plane', tone: '#4f8ef7', words: ['flight', 'plane', 'train', 'travel', 'trip', 'cab', 'taxi', 'bus', 'ticket'] },
        { key: 'stay', label: 'Stay', icon: 'BedDouble', tone: '#a78bfa', words: ['hotel', 'stay', 'room', 'rent', 'hostel', 'resort', 'airbnb'] },
        { key: 'shopping', label: 'Shopping', icon: 'ShoppingBag', tone: '#e879f9', words: ['shopping', 'clothes', 'shoes', 'gift', 'market', 'mall', 'amazon'] },
        { key: 'fun', label: 'Fun', icon: 'Ticket', tone: '#f7c35a', words: ['movie', 'fun', 'game', 'party', 'concert', 'bowling', 'show'] },
        { key: 'bills', label: 'Bills', icon: 'ReceiptIndianRupee', tone: '#56c8d8', words: ['bill', 'electricity', 'water', 'wifi', 'internet', 'mobile', 'recharge', 'subscription'] },
        { key: 'other', label: 'Other', icon: 'Tag', tone: '#9a9da6', words: [] }
    ];
    function expenseCategory(key) {
        for (var i = 0; i < EXPENSE_CATEGORIES.length; i++) if (EXPENSE_CATEGORIES[i].key === key) return EXPENSE_CATEGORIES[i];
        return EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];
    }
    function suggestExpenseCategory(title) {
        var t = ' ' + String(title || '').toLowerCase() + ' ';
        for (var i = 0; i < EXPENSE_CATEGORIES.length; i++) {
            var words = EXPENSE_CATEGORIES[i].words;
            for (var j = 0; j < words.length; j++) if (t.indexOf(words[j]) !== -1) return EXPENSE_CATEGORIES[i].key;
        }
        return 'other';
    }
    function groupIcon(name) {
        var t = String(name || '').toLowerCase();
        if (/home|house|flat|ghar/.test(t)) return { icon: 'House', tone: '#3ecf8e' };
        if (/party|birthday|celebr/.test(t)) return { icon: 'PartyPopper', tone: '#f7c35a' };
        if (/wedding|marriage|shaadi/.test(t)) return { icon: 'Heart', tone: '#f76f6f' };
        if (/office|work|team off/.test(t)) return { icon: 'Briefcase', tone: '#60a5fa' };
        if (/trip|travel|vacation|goa|tour|holiday/.test(t)) return { icon: 'Tent', tone: '#a78bfa' };
        return { icon: 'Users', tone: '#4f8ef7' };
    }

    /* Hero backgrounds per season — sky gradient, ridge fills, and a shape. */
    var GROUP_BACKGROUNDS = [
        { key: 'dusk-mountains', label: 'Dusk Mountains', season: 'Summer', shape: 'mountains', sky: 'linear-gradient(180deg,#7b6fd0 0%,#5659c4 38%,#2c3a7d 72%,#1a224e 100%)', far: '#4a4f9e', near: '#171d3d', words: ['trip', 'travel', 'tour', 'trek', 'hike', 'vacation', 'holiday', 'ladakh', 'spiti'] },
        { key: 'sunset-beach', label: 'Sunset Beach', season: 'Summer', shape: 'waves', sky: 'linear-gradient(180deg,#f9a8c9 0%,#fb923c 42%,#2dd4bf 78%,#0f766e 100%)', far: '#0d9488', near: '#134e4a', words: ['goa', 'beach', 'sea', 'palm', 'island', 'coast', 'kerala'] },
        { key: 'spring-meadow', label: 'Spring Meadow', season: 'Spring', shape: 'hills', sky: 'linear-gradient(180deg,#bae6fd 0%,#a7f3d0 45%,#4ade80 100%)', far: '#4caf7d', near: '#166534', words: ['spring', 'garden', 'meadow', 'nature', 'park', 'picnic', 'forest', 'camp'] },
        { key: 'autumn-valley', label: 'Autumn Valley', season: 'Autumn', shape: 'hills', sky: 'linear-gradient(180deg,#fde68a 0%,#fb923c 48%,#b45309 100%)', far: '#c2611f', near: '#572c0d', words: ['autumn', 'fall', 'home', 'flat', 'house', 'ghar'] },
        { key: 'winter-peaks', label: 'Winter Peaks', season: 'Winter', shape: 'mountains', sky: 'linear-gradient(180deg,#cbd5e1 0%,#93c5fd 45%,#e0f2fe 100%)', far: '#7d9bb8', near: '#1e3a5f', words: ['snow', 'winter', 'manali', 'himalay', 'peak', 'shimla', 'kashmir', 'cold'] },
        { key: 'monsoon-mist', label: 'Monsoon Mist', season: 'Monsoon', shape: 'hills', sky: 'linear-gradient(180deg,#94a3b8 0%,#64748b 55%,#334155 100%)', far: '#54657c', near: '#1e293b', words: ['monsoon', 'rain', 'baarish', 'mist', 'kerala'] },
        { key: 'desert-dunes', label: 'Desert Dunes', season: 'Summer', shape: 'dunes', sky: 'linear-gradient(180deg,#fcd34d 0%,#f59e0b 50%,#b45309 100%)', far: '#d97706', near: '#78350f', words: ['desert', 'rajasthan', 'jaisalmer', 'dune', 'safari'] },
        { key: 'aurora-night', label: 'Aurora Night', season: 'Winter', shape: 'mountains', sky: 'linear-gradient(180deg,#22d3ee 0%,#2dd4bf 30%,#312e81 75%,#0b1026 100%)', far: '#3730a3', near: '#070b1d', words: ['aurora', 'night', 'star', 'northern'] },
        { key: 'city-night', label: 'City Night', season: 'Monsoon', shape: 'city', sky: 'linear-gradient(180deg,#6366f1 0%,#a855f7 45%,#1e1b4b 100%)', far: '#4c1d95', near: '#111827', words: ['city', 'mumbai', 'delhi', 'bangalore', 'office', 'work', 'party'] }
    ];
    var BG_SHAPES = {
        mountains: ['M0,185 L180,105 L360,168 L560,88 L760,158 L960,98 L1200,168 L1200,300 L0,300 Z', 'M0,238 L220,168 L420,230 L640,148 L860,220 L1040,178 L1200,228 L1200,300 L0,300 Z'],
        waves: ['M0,190 Q200,150 400,185 T800,180 T1200,190 L1200,300 L0,300 Z', 'M0,245 Q250,210 500,242 T1200,238 L1200,300 L0,300 Z'],
        hills: ['M0,200 Q300,130 600,185 T1200,175 L1200,300 L0,300 Z', 'M0,250 Q350,195 700,240 T1200,235 L1200,300 L0,300 Z'],
        dunes: ['M0,210 Q300,150 650,205 T1200,195 L1200,300 L0,300 Z', 'M0,260 Q400,205 800,255 T1200,250 L1200,300 L0,300 Z'],
        city: ['M0,300 L0,210 L90,210 L90,165 L170,165 L170,225 L260,225 L260,140 L340,140 L340,215 L430,215 L430,180 L520,180 L520,300 Z', 'M560,300 L560,200 L650,200 L650,150 L740,150 L740,220 L830,220 L830,170 L920,170 L920,230 L1010,230 L1010,185 L1200,185 L1200,300 Z']
    };
    function backgroundTheme(key) {
        for (var i = 0; i < GROUP_BACKGROUNDS.length; i++) if (GROUP_BACKGROUNDS[i].key === key) return GROUP_BACKGROUNDS[i];
        return GROUP_BACKGROUNDS[0];
    }
    function suggestBackground(name) {
        var t = String(name || '').toLowerCase();
        /* Specific places/themes (index 1+) beat the generic index-0 mountains. */
        for (var i = 1; i < GROUP_BACKGROUNDS.length; i++) {
            var words = GROUP_BACKGROUNDS[i].words;
            for (var j = 0; j < words.length; j++) if (t.indexOf(words[j]) !== -1) return GROUP_BACKGROUNDS[i].key;
        }
        return 'dusk-mountains';
    }
    function encodeGroupCode(group) {
        return b64Encode(utf8Bytes(JSON.stringify(group || {}))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function buildGroupShareUrl(group, inviterName, baseHref, apiBase) {
        try {
            /* A group with a room ID shares the live group (joins update the
               server); older/local-only groups fall back to the snapshot. */
            var useRoom = !!(group && group.roomId && apiBase);
            var hash = useRoom
                ? '#room=' + encodeURIComponent(group.roomId) + '&api=' + encodeURIComponent(apiBase)
                : '#g=' + encodeGroupCode(group);
            if (inviterName) hash += '&host=' + encodeURIComponent(inviterName);
            var url = new URL('./src/tools/group-share.html' + hash, baseHref || '');
            return url.href;
        } catch (e) { return ''; }
    }
    function buildGroupInviteText(group, inviterName, appUrl, shareUrl) {
        var name = String((group && group.name) || 'your group').trim() || 'your group';
        var host = String(inviterName || '').trim();
        var members = (group && group.members) || [];
        var lines = [];
        lines.push('💸 ' + (host ? host + ' wants you to join' : 'You are invited to join') + ' “' + name + '” on Daily.');
        lines.push('');
        lines.push('Track who paid for what and see exactly who pays whom — no sign-up.');
        if (members.length) lines.push('👥 ' + members.map(function (m) { return m.name; }).join(', '));
        if (group && group.roomId) lines.push('🆔 Group ID: ' + group.roomId);
        lines.push('💰 Total so far: ' + formatMoney(groupTotalCents(group)) + ' across ' + (((group && group.expenses) || []).length) + ' expenses');
        var link = shareUrl || appUrl || '';
        if (link) {
            lines.push('');
            lines.push('🔗 Join “' + name + '” here: ' + link);
        }
        lines.push('');
        lines.push('Open the link, add your name, and tap Join — you’re in.');
        return lines.join('\n');
    }
    function parseAmountToCents(value) {
        var s = String(value == null ? '' : value).replace(/₹/g, '').replace(/,/g, '').trim();
        if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
        var parts = s.split('.');
        var cents = parseInt(parts[0], 10) * 100 + (parts[1] ? parseInt((parts[1] + '0').slice(0, 2), 10) : 0);
        return isFinite(cents) && cents > 0 ? cents : null;
    }
    function centsToInput(cents) {
        var n = Math.round((cents || 0) / 100 * 100) / 100;
        return String(n);
    }
    function formatMoney(cents) {
        var whole = ((cents || 0) % 100) === 0;
        try {
            return '₹' + new Intl.NumberFormat('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format((cents || 0) / 100);
        } catch (e) { return '₹' + centsToInput(cents); }
    }
    function normalizeExpense(e, members, makeId) {
        var memberIds = (members || []).map(function (m) { return m.id; });
        var split = ((e && e.splitBetween) || []).filter(function (id, i, arr) { return memberIds.indexOf(id) !== -1 && arr.indexOf(id) === i; });
        if (!split.length) split = memberIds.slice();
        return {
            id: (e && e.id) || makeId(),
            title: String((e && e.title) || '').trim(),
            category: expenseCategory(e && e.category).key,
            amountCents: Math.max(0, Math.round(parseFloat((e && e.amountCents) || 0) || 0)),
            paidBy: (e && memberIds.indexOf(e.paidBy) !== -1) ? e.paidBy : (memberIds[0] || ''),
            splitBetween: split,
            date: (e && e.date) || new Date().toISOString().slice(0, 10),
            note: String((e && e.note) || '').trim(),
            createdAt: (e && e.createdAt) || new Date().toISOString()
        };
    }
    function validateExpense(e) {
        var errors = [];
        if (!e || !String(e.title || '').trim()) errors.push('Add a title — e.g. “Bike petrol” or “Chai”.');
        if (!e || !e.amountCents || e.amountCents <= 0) errors.push('Enter an amount greater than ₹0.');
        if (!e || !e.paidBy) errors.push('Choose who paid.');
        if (!e || !e.splitBetween || !e.splitBetween.length) errors.push('Choose who this is split between.');
        return errors;
    }
    function normalizeGroup(g, makeId) {
        var seen = {}, members = [];
        ((g && g.members) || []).forEach(function (m, i) {
            var name = String((m && m.name) || '').trim();
            var low = name.toLowerCase();
            if (!name || seen[low]) return;
            seen[low] = 1;
            members.push({ id: (m && m.id) || makeId(), name: name, color: (m && m.color) || MEMBER_COLORS[members.length % MEMBER_COLORS.length] });
            void i;
        });
        var memberIds = members.map(function (m) { return m.id; });
        var payerOf = function (e) { return e && memberIds.indexOf(e.paidBy) !== -1 ? e.paidBy : memberIds[0]; };
        var splitOf = function (e) {
            var s = ((e && e.splitBetween) || []).filter(function (id, i, arr) { return memberIds.indexOf(id) !== -1 && arr.indexOf(id) === i; });
            return s.length ? s : memberIds.slice();
        };
        var expenses = ((g && g.expenses) || []).map(function (e) {
            var n = normalizeExpense(Object.assign({}, e, { paidBy: payerOf(e), splitBetween: splitOf(e) }), members, makeId);
            return n;
        }).filter(function (e) { return e.title && e.amountCents > 0; });
        var settlements = ((g && g.settlements) || []).filter(function (s) {
            return s && memberIds.indexOf(s.fromId) !== -1 && memberIds.indexOf(s.toId) !== -1 && s.fromId !== s.toId && s.amountCents > 0;
        }).map(function (s) {
            return {
                id: s.id || makeId(), fromId: s.fromId, toId: s.toId,
                amountCents: Math.round(s.amountCents),
                date: s.date || new Date().toISOString().slice(0, 10),
                createdAt: s.createdAt || new Date().toISOString()
            };
        });
        return {
            id: (g && g.id) || makeId(),
            roomId: String((g && g.roomId) || ''),
            name: String((g && g.name) || '').trim(),
            backgroundKey: backgroundTheme(g && g.backgroundKey).key === (g && g.backgroundKey)
                ? g.backgroundKey : suggestBackground(g && g.name),
            members: members,
            expenses: expenses,
            settlements: settlements,
            createdAt: (g && g.createdAt) || new Date().toISOString(),
            updatedAt: (g && g.updatedAt) || new Date().toISOString()
        };
    }
    /* Joining a group under your name: if the name is already there
       (case-insensitive), you are matched to that member — never duplicated.
       If it is not there yet, you are added as a new member. */
    function ensureMemberNamed(g, name, makeId) {
        var clean = String(name || '').trim();
        var members = ((g && g.members) || []).slice();
        if (!clean) return { group: g, added: false, member: null };
        var existing = members.filter(function (m) { return m && String(m.name || '').trim().toLowerCase() === clean.toLowerCase(); })[0];
        if (existing) return { group: g, added: false, member: existing };
        var member = { id: makeId(), name: clean, color: MEMBER_COLORS[members.length % MEMBER_COLORS.length] };
        return { group: Object.assign({}, g, { members: members.concat([member]) }), added: true, member: member };
    }
    function validateGroup(g) {
        var errors = [];
        if (!g || !String(g.name || '').trim()) errors.push('Give the trip or group a name.');
        if (!g || !g.members || g.members.length < 2) errors.push('Add at least 2 people to split with.');
        return errors;
    }
    function expenseShares(expense) {
        var people = (expense && expense.splitBetween) || [];
        var out = {};
        if (!people.length) return out;
        var base = Math.floor((expense.amountCents || 0) / people.length);
        var remainder = (expense.amountCents || 0) - base * people.length;
        people.forEach(function (id, i) { out[id] = base + (i < remainder ? 1 : 0); });
        return out;
    }
    function computeBalances(group) {
        var balances = {}, paid = {};
        ((group && group.members) || []).forEach(function (m) { balances[m.id] = 0; paid[m.id] = 0; });
        ((group && group.expenses) || []).forEach(function (e) {
            if (!(e.paidBy in balances)) return;
            balances[e.paidBy] += e.amountCents || 0;
            paid[e.paidBy] += e.amountCents || 0;
            var shares = expenseShares(e);
            Object.keys(shares).forEach(function (id) { if (id in balances) balances[id] -= shares[id]; });
        });
        ((group && group.settlements) || []).forEach(function (s) {
            if (s.fromId in balances) balances[s.fromId] += s.amountCents || 0;
            if (s.toId in balances) balances[s.toId] -= s.amountCents || 0;
        });
        return { balances: balances, paidBy: paid };
    }
    function computeSettlements(balances) {
        var creditors = [], debtors = [];
        Object.keys(balances || {}).forEach(function (id) {
            if (balances[id] > 0) creditors.push({ id: id, amount: balances[id] });
            else if (balances[id] < 0) debtors.push({ id: id, amount: -balances[id] });
        });
        creditors.sort(function (a, b) { return b.amount - a.amount; });
        debtors.sort(function (a, b) { return b.amount - a.amount; });
        var out = [], ci = 0, di = 0;
        while (ci < creditors.length && di < debtors.length) {
            var amt = Math.min(creditors[ci].amount, debtors[di].amount);
            if (amt > 0) out.push({ fromId: debtors[di].id, toId: creditors[ci].id, amountCents: amt });
            creditors[ci].amount -= amt; debtors[di].amount -= amt;
            if (creditors[ci].amount === 0) ci++;
            if (debtors[di].amount === 0) di++;
        }
        return out;
    }
    function groupTotalCents(group) {
        return ((group && group.expenses) || []).reduce(function (sum, e) { return sum + (e.amountCents || 0); }, 0);
    }
    function settlementSummaryText(group) {
        var members = (group && group.members) || [];
        var byId = {};
        members.forEach(function (m) { byId[m.id] = m; });
        var nameOf = function (id) { return (byId[id] && byId[id].name) || 'Someone'; };
        var transfers = computeSettlements(computeBalances(group).balances);
        var lines = [(group && group.name) || 'Splitwise', 'Total spent: ' + formatMoney(groupTotalCents(group)), ''];
        if (!transfers.length) lines.push('All settled up ✓');
        transfers.forEach(function (t) { lines.push(nameOf(t.fromId) + ' → ' + nameOf(t.toId) + ': ' + formatMoney(t.amountCents)); });
        var exps = ((group && group.expenses) || []).slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
        if (exps.length) {
            lines.push('', 'Expenses:');
            exps.forEach(function (e) {
                lines.push('• ' + e.title + ' — ' + formatMoney(e.amountCents) + ' (paid by ' + nameOf(e.paidBy) + ', split: ' + (e.splitBetween || []).map(nameOf).join(', ') + ')');
            });
        }
        return lines.join('\n');
    }

    /* ══════════════════════════════════════════════════════════
       VAULT PANEL
       ══════════════════════════════════════════════════════════ */

    var AUTO_LOCK_MS = 90 * 1000;
    function blankEntry() {
        return { title: '', category: 'login', username: '', password: '', url: '', note: '', favorite: false };
    }
    function Vault(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose, addToast = props.addToast;
        var React = window.React;
        var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useMemo = React.useMemo, useCallback = React.useCallback;

        var accountId = accountScope(props);
        var vaultKey = scopedKey(VAULT_KEY, props);
        var [sealed, setSealed] = useState(function () {
            var v = loadJson(vaultKey, null);
            return isSealedVault(v) ? v : null;
        });
        var keyRef = useRef(null);
        var [unlocked, setUnlocked] = useState(false);
        var [entries, setEntries] = useState([]);
        var [pin, setPin] = useState('');
        var [pinConfirm, setPinConfirm] = useState('');
        var [busy, setBusy] = useState(false);
        var [error, setError] = useState('');
        var [attempts, setAttempts] = useState(0);
        var [query, setQuery] = useState('');
        var [catFilter, setCatFilter] = useState('all');
        var [favOnly, setFavOnly] = useState(false);
        var [draft, setDraft] = useState(null);
        var [visiblePw, setVisiblePw] = useState({});
        var [confirmDeleteId, setConfirmDeleteId] = useState(null);
        var [newPin, setNewPin] = useState('');
        var [newPinConfirm, setNewPinConfirm] = useState('');
        var [showChangePin, setShowChangePin] = useState(false);
        var [accountName, setAccountName] = useState(String(props.displayName || ''));
        var [vaultIdInput, setVaultIdInput] = useState('');
        var syncWarnedRef = useRef(false);
        var isGuest = !!(props.guestSession && !props.personalSession && !props.orgSession);

        function toast(msg, type) { if (addToast) addToast(msg, type); }
        var lockVault = useCallback(function () {
            keyRef.current = null;
            setUnlocked(false);
            setEntries([]);
            setPin(''); setPinConfirm('');
            setDraft(null);
            setVisiblePw({});
            setConfirmDeleteId(null);
            setShowChangePin(false); setNewPin(''); setNewPinConfirm('');
        }, []);

        /* Switching accounts must never leave the previous vault open or
           show its sealed blob under the new account. */
        useEffect(function () {
            lockVault();
            var cached = loadJson(vaultKey, null);
            setSealed(isSealedVault(cached) ? cached : null);
        }, [accountId]);

        /* Auto-lock: idle timeout + tab hidden. */
        useEffect(function () {
            if (!unlocked) return undefined;
            var timer = null;
            function arm() {
                if (timer) clearTimeout(timer);
                timer = setTimeout(lockVault, AUTO_LOCK_MS);
            }
            function onActivity() { arm(); }
            function onVis() { if (document.hidden) lockVault(); }
            arm();
            window.addEventListener('pointerdown', onActivity, { passive: true });
            window.addEventListener('keydown', onActivity);
            document.addEventListener('visibilitychange', onVis);
            return function () {
                if (timer) clearTimeout(timer);
                window.removeEventListener('pointerdown', onActivity);
                window.removeEventListener('keydown', onActivity);
                document.removeEventListener('visibilitychange', onVis);
            };
        }, [unlocked, lockVault]);

        /* Move a pre-account vault into the signed-in account, then
           reconcile with the server: the newest copy wins, otherwise the
           local copy is uploaded. */
        useEffect(function () {
            if (!accountId) return undefined;
            var cancelled = false;
            var legacy = loadJson(VAULT_KEY, null);
            if (isSealedVault(legacy) && !isSealedVault(loadJson(vaultKey, null))) {
                saveJson(vaultKey, legacy);
                setSealed(legacy);
                try { localStorage.removeItem(VAULT_KEY); } catch (e) { }
            }
            personalApiRequest(props, withAccountQuery('/vault', props)).then(function (res) {
                /* Never swap the sealed metadata under an unlocked vault:
                   its key belongs to the blob that was opened. */
                if (cancelled || !res || keyRef.current) return;
                var local = loadJson(vaultKey, null);
                if (res.sealed && isSealedVault(res.sealed)) {
                    if (isSealedVault(local) && timestampOf(local.updatedAt) > timestampOf(res.updatedAt)) {
                        personalApiRequest(props, '/vault', { method: 'POST', body: Object.assign({ sealed: local }, accountPayload(props)) }).catch(function () { });
                    } else {
                        saveJson(vaultKey, res.sealed);
                        setSealed(res.sealed);
                    }
                } else if (isSealedVault(local)) {
                    personalApiRequest(props, '/vault', { method: 'POST', body: Object.assign({ sealed: local }, accountPayload(props)) }).catch(function () { });
                }
            }).catch(function () { });
            return function () { cancelled = true; };
        }, [accountId]);

        function persistSealed(nextSealed) {
            var stamped = Object.assign({}, nextSealed, { updatedAt: new Date().toISOString() });
            setSealed(stamped);
            saveJson(vaultKey, stamped);
            if (!accountId) return;
            personalApiRequest(props, '/vault', { method: 'POST', body: Object.assign({ sealed: stamped }, accountPayload(props)) })
                .catch(function () {
                    if (syncWarnedRef.current) return;
                    syncWarnedRef.current = true;
                    toast('Saved on this device. The server copy could not be updated.', 'info');
                });
        }
        function persistEntries(nextEntries) {
            var key = keyRef.current;
            if (!key) { toast('Vault is locked.', 'error'); return Promise.resolve(false); }
            return resealVault(key, sealed, { entries: nextEntries }).then(function (nextSealed) {
                setEntries(nextEntries);
                persistSealed(nextSealed);
                return true;
            }).catch(function () { toast('Could not save the vault.', 'error'); return false; });
        }
        function setupVault() {
            setError('');
            if (!vaultCryptoAvailable()) { setError('Vault needs a secure context — open Daily over https or localhost (file:// works too).'); return; }
            if (String(pin).length < 6) { setError('Use at least 6 characters — a short passphrase you will remember works best.'); return; }
            if (pin !== pinConfirm) { setError('The two PINs do not match.'); return; }
            setBusy(true);
            createSealedVault(pin, { entries: [] }).then(function (res) {
                keyRef.current = res.key;
                persistSealed(res.sealed);
                setEntries([]);
                setUnlocked(true);
                setPin(''); setPinConfirm('');
                toast('Vault created and locked with your PIN 🔒 Export a backup before switching devices.', 'success');
            }).catch(function () { setError('Could not create the vault on this device.'); })
                .then(function () { setBusy(false); });
        }
        function unlockVault() {
            setError('');
            if (!sealed) return;
            if (!vaultCryptoAvailable()) { setError('Vault needs a secure context — open Daily over https or localhost (file:// works too).'); return; }
            setBusy(true);
            var started = Date.now();
            openSealedVault(pin, sealed).then(function (res) {
                keyRef.current = res.key;
                setEntries(((res.doc && res.doc.entries) || []).map(function (e) { return normalizeVaultEntry(e, function () { return nextId('entry'); }); }));
                setUnlocked(true);
                setPin('');
                setAttempts(0);
                setError('');
            }).catch(function () {
                var delay = Math.max(0, 700 - (Date.now() - started));
                setTimeout(function () {
                    setAttempts(function (a) { return a + 1; });
                    setError('Incorrect PIN. Check and try again' + (attempts >= 2 ? ' — keep the vault backup safe, the PIN cannot be recovered.' : '.'));
                }, delay);
            }).then(function () { setBusy(false); });
        }
        function changePin() {
            setError('');
            if (String(newPin).length < 6) { setError('Use at least 6 characters for the new PIN.'); return; }
            if (newPin !== newPinConfirm) { setError('The new PINs do not match.'); return; }
            setBusy(true);
            createSealedVault(newPin, { entries: entries }).then(function (res) {
                keyRef.current = res.key;
                persistSealed(res.sealed);
                setShowChangePin(false); setNewPin(''); setNewPinConfirm('');
                toast('Vault PIN changed ✓', 'success');
            }).catch(function () { setError('Could not change the PIN.'); })
                .then(function () { setBusy(false); });
        }
        function saveEntry() {
            if (!draft) return;
            var clean = normalizeVaultEntry(draft, function () { return nextId('entry'); });
            var errors = validateVaultEntry(clean);
            if (errors.length) { toast(errors[0], 'error'); return; }
            var now = new Date().toISOString();
            var existing = entries.filter(function (e) { return e.id === clean.id; })[0];
            clean.createdAt = existing ? existing.createdAt : now;
            clean.updatedAt = now;
            clean.passwordUpdatedAt = (!existing || existing.password !== clean.password) ? now : existing.passwordUpdatedAt;
            var next = existing
                ? entries.map(function (e) { return e.id === clean.id ? clean : e; })
                : [clean].concat(entries);
            persistEntries(next).then(function (ok) {
                if (ok) { setDraft(null); toast(existing ? 'Item updated ✓' : 'Added to vault ✓', 'success'); }
            });
        }
        function removeEntry(id) {
            persistEntries(entries.filter(function (e) { return e.id !== id; })).then(function (ok) {
                if (ok) { setConfirmDeleteId(null); toast('Deleted from vault.', 'info'); }
            });
        }
        function toggleFavorite(e) {
            var nextEntries = entries.map(function (x) { return x.id === e.id ? Object.assign({}, x, { favorite: !x.favorite, updatedAt: new Date().toISOString() }) : x; });
            persistEntries(nextEntries);
        }
        function copySecret(text, what) {
            copyText(text).then(function () { toast(what + ' copied — it stays on your clipboard, clear secrets from it when done.', 'success'); })
                .catch(function () { toast('Copy failed — select and copy it manually.', 'error'); });
        }
        function exportBackup() {
            if (!sealed) return;
            downloadText('daily-vault-backup.json', JSON.stringify(sealed, null, 2), 'application/json');
            toast('Encrypted backup downloaded — restore it with “Import backup”. It is useless without your PIN.', 'success');
        }
        function importBackup(file) {
            if (!file) return;
            readFileText(file, function (text) {
                var parsed = null;
                try { parsed = JSON.parse(text || ''); } catch (e) { }
                if (!isSealedVault(parsed)) { toast('That file is not a Daily vault backup.', 'error'); return; }
                lockVault();
                persistSealed(parsed);
                toast('Backup imported — unlock with its PIN.', 'success');
            });
        }

        var visibleEntries = useMemo(function () {
            return searchVaultEntries(entries, { query: query, category: catFilter, favoritesOnly: favOnly });
        }, [entries, query, catFilter, favOnly]);
        var dupIds = useMemo(function () { return duplicatePasswordIds(entries); }, [entries]);
        var weakCount = entries.filter(function (e) { return e.password && passwordStrength(e.password).score <= 2; }).length;
        var cryptoOk = vaultCryptoAvailable();

        /* One-step individual sign-in (name only) when the Vault is opened
           without an account. No email or password is ever added here. */
        function renderAccountGate() {
            return h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '28px 18px', overflowY: 'auto' } },
                h('div', { style: { width: '100%', maxWidth: 380 } },
                    h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: 10 } },
                        h('span', { style: { width: 58, height: 58, borderRadius: 16, background: 'var(--purple-dim)', color: 'var(--purple)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } },
                            h(Icon, { name: 'Vault', size: 28 }))),
                    h('div', { style: { fontSize: 17, fontWeight: 800, textAlign: 'center' } }, 'Sign in to your Vault'),
                    h('div', { style: Object.assign({}, HINT, { textAlign: 'center', marginTop: 6, marginBottom: 14 }) },
                        'Just your name — no email or password. Your Vault is linked to this account, and it comes back when you sign in again on this device.'),
                    error ? h('div', { style: { background: 'var(--red-dim)', color: 'var(--red)', borderRadius: 10, padding: '9px 12px', fontSize: 12, marginBottom: 10, lineHeight: 1.5 } }, error) : null,
                    h('label', { style: LABEL }, h(Icon, { name: 'UserRound', size: 12 }), 'Your name'),
                    h('input', {
                        className: 'finput', value: accountName, placeholder: 'e.g. Alex', autoFocus: true,
                        'aria-label': 'Your name', style: INPUT,
                        onChange: function (e) { setAccountName(e.target.value); },
                        onKeyDown: function (e) { if (e.key === 'Enter') startIndividual(); }
                    }),
                    h('button', {
                        type: 'button', className: 'btn primary', disabled: !String(accountName || '').trim(),
                        style: { width: '100%', marginTop: 16, padding: '10px 14px', fontWeight: 700, background: 'var(--blue)', border: 'none', color: '#fff' },
                        'aria-label': 'Continue as Individual',
                        onClick: startIndividual
                    }, 'Continue as Individual'),
                    h('div', { style: Object.assign({}, HINT, { marginTop: 14, textAlign: 'center' }) },
                        'Already signed in to an organization? Use the account menu in the header first, then reopen the Vault.')));
        }
        function startIndividual() {
            var name = String(accountName || '').trim();
            if (!name) { setError('Enter your name to continue.'); return; }
            if (props.onGuestSignIn) props.onGuestSignIn(name);
        }
        function openVaultById() {
            var id = String(vaultIdInput || '').trim();
            if (!id) return;
            if (!props.onOpenGuestAccount) { setError('Opening a Vault by ID is not available here.'); return; }
            var session = props.onOpenGuestAccount(id);
            if (!session) { setError('That Vault ID looks invalid. Paste the ID shown in the other Vault.'); return; }
            setVaultIdInput('');
            setError('');
        }
        /* Guest mode is convenient but device-bound: recommend an email
           account and show the ID that can open this vault elsewhere. */
        function renderGuestBar() {
            if (!isGuest) return null;
            return h('div', {
                style: {
                    display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap',
                    background: 'var(--amber-dim)', border: '1px solid rgba(247,195,90,.4)',
                    borderRadius: 10, padding: '7px 10px', fontSize: 11.5, lineHeight: 1.5
                }
            },
                h(Icon, { name: 'TriangleAlert', size: 12 }),
                h('span', { style: { color: 'var(--amber)', fontWeight: 700 } }, 'Guest account'),
                props.guestSession ? h('span', { style: { color: 'var(--text3)', display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0 } },
                    'ID',
                    h('code', { style: { overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 150, whiteSpace: 'nowrap', background: 'var(--bg4)', borderRadius: 5, padding: '1px 6px' } }, props.guestSession.id),
                    h('button', {
                        type: 'button', className: 'btn', style: { padding: '2px 6px', fontSize: 10.5 }, 'aria-label': 'Copy Vault ID',
                        onClick: function () { copyText(props.guestSession.id).then(function () { toast('Vault ID copied.', 'success'); }).catch(function () { toast('Copy failed.', 'error'); }); }
                    }, h(Icon, { name: 'Copy', size: 10 }))) : null,
                h('span', { style: { color: 'var(--amber)', flex: '1 1 150px' } }, 'Sign in with email to secure it on any device.'),
                props.onOpenAccount ? h('button', { type: 'button', className: 'btn', style: { padding: '3px 9px', fontSize: 11 }, onClick: props.onOpenAccount }, 'Sign in') : null);
        }
        function renderVaultIdOpener() {
            if (!isGuest) return null;
            return h('div', { style: Object.assign({}, CARD, { marginTop: 12 }) },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--text3)', marginBottom: 6 } },
                    h(Icon, { name: 'Fingerprint', size: 12 }), 'Vault ID'),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    h('input', {
                        className: 'finput', value: vaultIdInput, placeholder: 'Paste a Vault ID to open it here', 'aria-label': 'Vault ID',
                        style: Object.assign({}, INPUT, { flex: '1 1 160px', width: 'auto' }),
                        onChange: function (e) { setVaultIdInput(e.target.value); },
                        onKeyDown: function (e) { if (e.key === 'Enter') openVaultById(); }
                    }),
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, disabled: !String(vaultIdInput || '').trim(), onClick: openVaultById }, 'Open')),
                h('div', { style: Object.assign({}, HINT, { marginTop: 6 }) },
                    'Use the same ID on another device to reach this Vault. Anyone with the ID and your PIN can open it, so keep it private.'));
        }

        function renderPinForm(isSetup) {
            var strength = pin ? passwordStrength(pin) : null;
            return h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '28px 18px', overflowY: 'auto' } },
                h('div', { style: { width: '100%', maxWidth: 380 } },
                    h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: 10 } },
                        h('span', { style: { width: 58, height: 58, borderRadius: 16, background: 'var(--purple-dim)', color: 'var(--purple)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } },
                            h(Icon, { name: 'Vault', size: 28 }))),
                    h('div', { style: { fontSize: 17, fontWeight: 800, textAlign: 'center' } }, isSetup ? 'Create your Vault' : 'Vault locked'),
                    h('div', { style: Object.assign({}, HINT, { textAlign: 'center', marginTop: 6, marginBottom: 14 }) },
                        isSetup
                            ? 'Store emails, passwords, cards and secret notes. Everything is encrypted on this device (AES-256-GCM) before it is saved — your PIN never leaves the device.'
                            : 'Your items are encrypted on this device. Enter your PIN to unlock — it re-locks automatically after 90 seconds idle.'),
                    error ? h('div', { style: { background: 'var(--red-dim)', color: 'var(--red)', borderRadius: 10, padding: '9px 12px', fontSize: 12, marginBottom: 10, lineHeight: 1.5 } }, error) : null,
                    renderGuestBar(),
                    h('label', { style: LABEL }, h(Icon, { name: 'KeyRound', size: 12 }), isSetup ? 'Master PIN' : 'PIN'),
                    h('input', {
                        className: 'finput', type: 'password', autoFocus: true, autoComplete: isSetup ? 'new-password' : 'current-password',
                        value: pin, placeholder: isSetup ? 'Choose a PIN you will remember…' : 'Enter your PIN…',
                        'aria-label': isSetup ? 'New master PIN' : 'Vault PIN',
                        style: INPUT, disabled: busy,
                        onChange: function (e) { setPin(e.target.value); },
                        onKeyDown: function (e) { if (e.key === 'Enter' && !busy) { if (isSetup) setupVault(); else unlockVault(); } }
                    }),
                    strength && pin.length >= 4 ? h('div', { style: { display: 'flex', gap: 4, marginTop: 6, alignItems: 'center' } },
                        [1, 2, 3, 4, 5].map(function (n) {
                            return h('span', { key: n, style: { flex: 1, height: 4, borderRadius: 2, background: n <= strength.score ? (strength.score <= 2 ? 'var(--red)' : strength.score === 3 ? 'var(--amber)' : 'var(--green)') : 'var(--border)' } });
                        }),
                        h('span', { style: { fontSize: 11, color: 'var(--text3)' } }, strength.label)) : null,
                    isSetup ? h('div', { style: { marginTop: 12 } },
                        h('label', { style: LABEL }, 'Confirm PIN'),
                        h('input', {
                            className: 'finput', type: 'password', autoComplete: 'new-password', value: pinConfirm,
                            placeholder: 'Type it again…', 'aria-label': 'Confirm master PIN', style: INPUT, disabled: busy,
                            onChange: function (e) { setPinConfirm(e.target.value); },
                            onKeyDown: function (e) { if (e.key === 'Enter' && !busy) setupVault(); }
                        })) : null,
                    h('button', {
                        type: 'button', className: 'btn primary', disabled: busy || !pin,
                        style: { width: '100%', marginTop: 16, padding: '10px 14px', fontWeight: 700, background: 'var(--blue)', border: 'none', color: '#fff' },
                        'aria-label': isSetup ? 'Create vault' : 'Unlock vault',
                        onClick: isSetup ? setupVault : unlockVault
                    }, busy ? (isSetup ? 'Creating…' : 'Unlocking…') : (isSetup ? 'Create vault' : 'Unlock')),
                    !isSetup ? h('div', { style: { display: 'flex', justifyContent: 'center', marginTop: 12 } },
                        h('label', { className: 'btn', style: Object.assign({}, BTN_SM, { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }) },
                            h(Icon, { name: 'Upload', size: 12 }), ' Import backup',
                            h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Import vault backup', style: { display: 'none' }, onChange: function (e) { importBackup(e.target.files && e.target.files[0]); e.target.value = ''; } }))) : null,
                    renderVaultIdOpener(),
                    h('div', { style: Object.assign({}, HINT, { marginTop: 14, textAlign: 'center' }) },
                        'Forgotten PIN means the vault cannot be recovered — export an encrypted backup from inside once you are in. Keep it somewhere safe.'),
                    !cryptoOk ? h('div', { style: { marginTop: 10, background: 'var(--amber-dim)', color: 'var(--amber)', borderRadius: 10, padding: '9px 12px', fontSize: 12, lineHeight: 1.5 } },
                        'Web Crypto is unavailable in this context. Open Daily over https or localhost (a file:// tab also works) to use the Vault.') : null));
        }

        function renderEntryForm() {
            if (!draft) return null;
            function upd(patch) { setDraft(function (prev) { return prev ? Object.assign({}, prev, patch) : prev; }); }
            var strength = draft.password ? passwordStrength(draft.password) : null;
            return h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }) },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                    h('span', { style: { fontSize: 13.5, fontWeight: 700 } }, draft.id ? 'Edit item' : 'New vault item'),
                    h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' } }, 'Encrypted before saving')),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { flex: '2 1 200px' } },
                        h('label', { style: LABEL }, 'Title *'),
                        h('input', { className: 'finput', value: draft.title, placeholder: 'e.g. Gmail, HDFC Kard, Wi-Fi', 'aria-label': 'Title', style: INPUT, onChange: function (e) { upd({ title: e.target.value }); } })),
                    h('div', { style: { flex: '1 1 140px' } },
                        h('label', { style: LABEL }, 'Category'),
                        h('select', {
                            className: 'fselect', value: draft.category, 'aria-label': 'Category',
                            onChange: function (e) { upd({ category: e.target.value }); }
                        }, VAULT_CATEGORIES.map(function (c) { return h('option', { key: c.key, value: c.key }, c.label); })))),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { flex: '1 1 200px' } },
                        h('label', { style: LABEL }, 'Email / username'),
                        h('input', { className: 'finput', value: draft.username, placeholder: 'you@example.com', 'aria-label': 'Email or username', style: INPUT, autoComplete: 'off', onChange: function (e) { upd({ username: e.target.value }); } })),
                    h('div', { style: { flex: '1 1 160px' } },
                        h('label', { style: LABEL }, 'Website (optional)'),
                        h('input', { className: 'finput', value: draft.url, placeholder: 'https://…', 'aria-label': 'Website', style: INPUT, onChange: function (e) { upd({ url: e.target.value }); } }))),
                h('div', null,
                    h('label', { style: LABEL }, 'Password'),
                    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                        h('input', {
                            className: 'finput', type: visiblePw.__draft ? 'text' : 'password', value: draft.password, placeholder: 'Leave empty for plain notes',
                            'aria-label': 'Password', autoComplete: 'off', style: Object.assign({}, INPUT, { flex: '1 1 200px', width: 'auto' }),
                            onChange: function (e) { upd({ password: e.target.value }); }
                        }),
                        h('button', {
                            type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Show or hide password',
                            onClick: function () { setVisiblePw(function (p) { return Object.assign({}, p, { __draft: !p.__draft }); }); }
                        }, h(Icon, { name: visiblePw.__draft ? 'EyeOff' : 'Eye', size: 13 })),
                        h('button', {
                            type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Generate a strong password',
                            onClick: function () { upd({ password: generatePassword({ length: 18 }) }); }
                        }, h(Icon, { name: 'Dices', size: 13 }), ' Generate')),
                    strength ? h('div', { style: { display: 'flex', gap: 4, marginTop: 6, alignItems: 'center' } },
                        [1, 2, 3, 4, 5].map(function (n) {
                            return h('span', { key: n, style: { flex: 1, height: 4, borderRadius: 2, background: n <= strength.score ? (strength.score <= 2 ? 'var(--red)' : strength.score === 3 ? 'var(--amber)' : 'var(--green)') : 'var(--border)' } });
                        }),
                        h('span', { style: { fontSize: 11, color: 'var(--text3)' } }, strength.label + ' · ' + strength.entropy + ' bits')) : null),
                h('div', null,
                    h('label', { style: LABEL }, 'Comment / notes'),
                    h('textarea', {
                        className: 'finput', value: draft.note, rows: 2, placeholder: 'Anything to remember — recovery hint, last changed, linked account…',
                        'aria-label': 'Comment', style: Object.assign({}, INPUT, { resize: 'vertical' }),
                        onChange: function (e) { upd({ note: e.target.value }); }
                    })),
                h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                    h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text2)', cursor: 'pointer' } },
                        h('input', { type: 'checkbox', checked: !!draft.favorite, 'aria-label': 'Mark as favorite', onChange: function (e) { upd({ favorite: e.target.checked }); } }),
                        'Favorite'),
                    h('span', { style: { marginLeft: 'auto', display: 'flex', gap: 6 } },
                        h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { setDraft(null); } }, 'Cancel'),
                        h('button', { type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700 }), 'aria-label': 'Save vault item', onClick: saveEntry },
                            h(Icon, { name: 'Check', size: 12 }), ' Save'))));
        }

        function renderEntryCard(e) {
            var cat = vaultCategory(e.category);
            var strength = e.password ? passwordStrength(e.password) : null;
            var age = passwordAgeDays(e);
            var warnings = [];
            if (e.password && strength && strength.score <= 2) warnings.push('Weak password');
            if (e.password && dupIds[e.id]) warnings.push('Reused password');
            if (age !== null && age > 180) warnings.push('Password ' + age + 'd old — rotate it');
            var bareUrl = String(e.url || '').replace(/^https?:\/\//i, '');
            var url = e.url && !/[\\\s]/.test(bareUrl) && /^[^\s]+\.[^\s]+$/.test(bareUrl)
                ? (/^https?:\/\//i.test(e.url) ? e.url : 'https://' + e.url) : '';
            return h('div', { key: e.id, style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }) },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 } },
                    h(IconTile, { Icon: Icon, icon: cat.icon, tone: cat.tone }),
                    h('div', { style: { minWidth: 0, flex: 1 } },
                        h('div', { style: { fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, e.title),
                        h('div', { style: { fontSize: 11, color: 'var(--text3)' } }, cat.label + (e.updatedAt ? ' · ' + new Date(e.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''))),
                    h('button', {
                        type: 'button', className: 'btn', style: { padding: '5px 7px', color: e.favorite ? 'var(--amber)' : 'var(--text3)' },
                        'aria-label': (e.favorite ? 'Unstar ' : 'Star ') + e.title, title: e.favorite ? 'Favorite' : 'Mark favorite',
                        onClick: function () { toggleFavorite(e); }
                    }, h(Icon, { name: 'Star', size: 13 }))),
                e.username ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                    h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: "'DM Mono',monospace", fontSize: 12, color: 'var(--text2)' }, title: e.username }, e.username),
                    h('button', { type: 'button', className: 'btn', style: { padding: '4px 8px' }, 'aria-label': 'Copy username ' + e.title, onClick: function () { copySecret(e.username, 'Username'); } }, h(Icon, { name: 'Copy', size: 12 }))) : null,
                e.password ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                    h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: "'DM Mono',monospace", fontSize: 12, color: 'var(--text2)' } },
                        visiblePw[e.id] ? e.password : '••••••••••'),
                    h('button', {
                        type: 'button', className: 'btn', style: { padding: '4px 8px' }, 'aria-label': (visiblePw[e.id] ? 'Hide' : 'Show') + ' password for ' + e.title,
                        onClick: function () { setVisiblePw(function (p) { var n = Object.assign({}, p); n[e.id] = !n[e.id]; return n; }); }
                    }, h(Icon, { name: visiblePw[e.id] ? 'EyeOff' : 'Eye', size: 12 })),
                    h('button', { type: 'button', className: 'btn', style: { padding: '4px 8px' }, 'aria-label': 'Copy password for ' + e.title, onClick: function () { copySecret(e.password, 'Password'); } }, h(Icon, { name: 'Copy', size: 12 }))) : null,
                e.note ? h('div', { style: { fontSize: 12, color: 'var(--text2)', lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, e.note) : null,
                warnings.length ? h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    warnings.map(function (w) {
                        return h('span', { key: w, style: { fontSize: 10.5, color: 'var(--amber)', background: 'var(--amber-dim)', borderRadius: 20, padding: '2px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 } },
                            h(Icon, { name: 'TriangleAlert', size: 10 }), w);
                    })) : null,
                h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', marginTop: 'auto', flexWrap: 'wrap' } },
                    url ? h('a', {
                        className: 'btn', style: Object.assign({}, BTN_SM, { textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }),
                        href: url, target: '_blank', rel: 'noreferrer', 'aria-label': 'Open website for ' + e.title
                    }, h(Icon, { name: 'ExternalLink', size: 12 }), ' Open') : null,
                    h('button', {
                        type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Edit ' + e.title,
                        onClick: function () { setDraft(Object.assign({}, e)); setConfirmDeleteId(null); }
                    }, h(Icon, { name: 'Pencil', size: 12 }), ' Edit'),
                    confirmDeleteId === e.id ? h('span', { style: { display: 'inline-flex', gap: 5, alignItems: 'center', marginLeft: 'auto' } },
                        h('span', { style: { fontSize: 11, color: 'var(--red)' } }, 'Delete?'),
                        h('button', { type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { color: 'var(--red)' }), 'aria-label': 'Confirm delete ' + e.title, onClick: function () { removeEntry(e.id); } }, 'Yes'),
                        h('button', { type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Cancel delete', onClick: function () { setConfirmDeleteId(null); } }, 'No'))
                        : h('button', {
                            type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { color: 'var(--red)', marginLeft: 'auto' }),
                            'aria-label': 'Delete ' + e.title, onClick: function () { setConfirmDeleteId(e.id); }
                        }, h(Icon, { name: 'Trash2', size: 12 }), ' Delete')));
        }

        var body;
        if (!accountId) {
            body = renderAccountGate();
        } else if (!unlocked) {
            body = renderPinForm(!sealed);
        } else {
            body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', overflowY: 'auto', minHeight: 0 } },
                renderGuestBar(),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
                    h('div', { style: { position: 'relative', flex: '1 1 220px', minWidth: 0 } },
                        h('span', { style: { position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--text3)', display: 'inline-flex' } }, h(Icon, { name: 'Search', size: 14 })),
                        h('input', {
                            className: 'finput', value: query, placeholder: 'Search title, email, note…', 'aria-label': 'Search vault',
                            style: Object.assign({}, INPUT, { paddingLeft: 30 }),
                            onChange: function (e) { setQuery(e.target.value); }
                        })),
                    h('button', {
                        type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }),
                        'aria-label': 'Add vault item', onClick: function () { setDraft(blankEntry()); }
                    }, h(Icon, { name: 'Plus', size: 13 }), ' Add item'),
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Lock vault now', title: 'Lock now — also auto-locks after 90s idle', onClick: lockVault },
                        h(Icon, { name: 'Lock', size: 12 }), ' Lock'),
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Download encrypted vault backup', title: 'Download encrypted backup', onClick: exportBackup },
                        h(Icon, { name: 'Download', size: 12 }), ' Backup'),
                    h('label', { className: 'btn', style: Object.assign({}, BTN_SM, { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }), title: 'Restore an encrypted backup' },
                        h(Icon, { name: 'Upload', size: 12 }), ' Import',
                        h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Import vault backup', style: { display: 'none' }, onChange: function (e) { importBackup(e.target.files && e.target.files[0]); e.target.value = ''; } })),
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Change vault PIN', onClick: function () { setShowChangePin(!showChangePin); } },
                        h(Icon, { name: 'KeyRound', size: 12 }), ' Change PIN')),
                h('div', { style: { display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2, flexWrap: 'nowrap' } },
                    Chip({ on: catFilter === 'all', onClick: function () { setCatFilter('all'); } }, 'All · ' + entries.length),
                    VAULT_CATEGORIES.map(function (c) {
                        var n = entries.filter(function (e) { return e.category === c.key; }).length;
                        return Chip({ key: c.key, on: catFilter === c.key, onClick: function () { setCatFilter(c.key); } },
                            h(Icon, { name: c.icon, size: 12 }), ' ' + c.label + (n ? ' · ' + n : ''));
                    }),
                    Chip({ on: favOnly, onClick: function () { setFavOnly(!favOnly); } }, h(Icon, { name: 'Star', size: 12 }), ' Favorites')),
                showChangePin ? h('div', { style: Object.assign({}, CARD, { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }) },
                    h('div', { style: { flex: '1 1 160px' } },
                        h('label', { style: LABEL }, 'New PIN'),
                        h('input', { className: 'finput', type: 'password', value: newPin, 'aria-label': 'New PIN', style: INPUT, autoComplete: 'new-password', onChange: function (e) { setNewPin(e.target.value); } })),
                    h('div', { style: { flex: '1 1 160px' } },
                        h('label', { style: LABEL }, 'Confirm new PIN'),
                        h('input', { className: 'finput', type: 'password', value: newPinConfirm, 'aria-label': 'Confirm new PIN', style: INPUT, autoComplete: 'new-password', onChange: function (e) { setNewPinConfirm(e.target.value); } })),
                    h('button', { type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700 }), disabled: busy, onClick: changePin }, busy ? '…' : 'Change PIN')) : null,
                error && showChangePin ? h('div', { style: { background: 'var(--red-dim)', color: 'var(--red)', borderRadius: 10, padding: '8px 12px', fontSize: 12 } }, error) : null,
                draft ? renderEntryForm() : null,
                error && draft ? h('div', { style: { background: 'var(--red-dim)', color: 'var(--red)', borderRadius: 10, padding: '8px 12px', fontSize: 12 } }, error) : null,
                (weakCount > 0 || Object.keys(dupIds).length > 0)
                    ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5, color: 'var(--amber)' } },
                        h(Icon, { name: 'ShieldCheck', size: 13 }),
                        weakCount > 0 ? h('span', null, weakCount + ' weak password' + (weakCount === 1 ? '' : 's')) : null,
                        Object.keys(dupIds).length > 0 ? h('span', null, Object.keys(dupIds).length + ' reused') : null)
                    : null,
                entries.length === 0
                    ? h('div', { style: { textAlign: 'center', padding: '30px 14px', color: 'var(--text3)' } },
                        h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: 9 } }, h(Icon, { name: 'Vault', size: 32 })),
                        h('div', { style: { fontSize: 13.5, fontWeight: 600, color: 'var(--text2)' } }, 'Nothing in the vault yet'),
                        h('div', { style: { fontSize: 12, marginTop: 4, lineHeight: 1.6 } }, 'Tap “Add item” for your first email + password. Everything stays encrypted on this device — delete the PIN and nobody, not even Daily, can open it.'))
                    : visibleEntries.length === 0
                        ? h('div', { style: { textAlign: 'center', padding: '26px 12px', color: 'var(--text3)', fontSize: 12.5 } }, 'No items match — try a different search or category.')
                        : h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: 12, alignItems: 'start' } },
                            visibleEntries.map(renderEntryCard)),
                null,
                null);
        }

        return h(Panel, { title: 'Vault', icon: 'Vault', onClose: onClose, initW: 980, initH: 720, storageKey: 'personalvault' }, body);
    }

    /* ══════════════════════════════════════════════════════════
       SPLITWISE PANEL
       ══════════════════════════════════════════════════════════ */

    function Splitwise(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose, addToast = props.addToast;
        var React = window.React;
        var useState = React.useState, useMemo = React.useMemo, useEffect = React.useEffect;

        var accountId = accountScope(props);
        var splitKey = scopedKey(SPLIT_KEY, props);
        var [groups, setGroups] = useState(function () {
            var raw = loadJson(splitKey, { groups: [] });
            return ((raw && raw.groups) || []).map(function (g) { return normalizeGroup(g, function () { return nextId('x'); }); });
        });
        var [selectedId, setSelectedId] = useState(null);
        var [newName, setNewName] = useState('');
        var [newMembers, setNewMembers] = useState('');
        var [showNewGroup, setShowNewGroup] = useState(false);
        var [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState(null);
        var [form, setForm] = useState(null);
        var [editingExpenseId, setEditingExpenseId] = useState(null);
        var [catTouched, setCatTouched] = useState(false);
        var [settleDraft, setSettleDraft] = useState(null);
        var [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState(null);
        var [newMemberName, setNewMemberName] = useState('');
        var [showGroupMenu, setShowGroupMenu] = useState(false);
        var [renaming, setRenaming] = useState(false);
        var [renameText, setRenameText] = useState('');
        var [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
        var [showAddPerson, setShowAddPerson] = useState(false);
        var [showShare, setShowShare] = useState(false);
        var [showBgPicker, setShowBgPicker] = useState(false);
        var [bgSeason, setBgSeason] = useState('all');
        var [inviterName, setInviterName] = useState('');
        var [roomInput, setRoomInput] = useState('');
        var [roomBusy, setRoomBusy] = useState(false);
        var [guestNameDraft, setGuestNameDraft] = useState(String(props.displayName || ''));
        var [showPayments, setShowPayments] = useState(false);
        var [isMobile, setIsMobile] = useState(function () {
            return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
        });

        useEffect(function () {
            if (typeof window === 'undefined' || !window.matchMedia) return;
            var mq = window.matchMedia('(max-width: 640px)');
            var onChange = function () { setIsMobile(mq.matches); };
            onChange();
            if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
            return function () {
                if (mq.removeEventListener) mq.removeEventListener('change', onChange); else if (mq.removeListener) mq.removeListener(onChange);
            };
        }, []);

        useEffect(function () {
            setShowGroupMenu(false);
            setRenaming(false);
            setConfirmDeleteGroup(false);
            setShowAddPerson(false);
            setShowShare(false);
            setShowBgPicker(false);
            setForm(null);
            setEditingExpenseId(null);
            setSettleDraft(null);
            setShowPayments(false);
        }, [selectedId]);

        /* Account switches first reload that account's local groups; the
           server merge below then adds the shared ones. This also prevents
           one account's groups from being written into another's store. */
        useEffect(function () {
            if (accountId) {
                /* First sign-in on this device adopts the legacy guest groups. */
                var marker = 'daily_personal_split_migrated:' + accountId;
                var migrated = false;
                try { migrated = localStorage.getItem(marker) === '1'; } catch (e) { }
                if (!migrated) {
                    /* Adopt groups created while signed out on this device:
                       the legacy unscoped store and the guest-scoped store. */
                    var current = loadJson(splitKey, { groups: [] });
                    var currentGroups = (current && current.groups) || [];
                    var seen = {}, merged = [], adopted = [];
                    currentGroups.forEach(function (g) {
                        var key = (g && (g.roomId || g.id)) || JSON.stringify(g);
                        if (seen[key]) return;
                        seen[key] = 1;
                        merged.push(g);
                    });
                    var guestKey = guestAccountKey(props);
                    [SPLIT_KEY, guestKey ? SPLIT_KEY + ':' + guestKey : ''].forEach(function (sourceKey) {
                        if (!sourceKey) return;
                        var legacy = loadJson(sourceKey, null);
                        ((legacy && legacy.groups) || []).forEach(function (g) {
                            var key = (g && (g.roomId || g.id)) || JSON.stringify(g);
                            if (seen[key]) return;
                            seen[key] = 1;
                            merged.push(g);
                            adopted.push(g);
                        });
                    });
                    if (merged.length !== currentGroups.length) {
                        saveJson(splitKey, { groups: merged });
                        /* Link adopted server rooms to this account too, so
                           they follow the account to other devices. */
                        adopted.forEach(function (g) {
                            if (g && g.roomId && personalApiBase(props)) {
                                personalApiRequest(props, '/split-groups/' + encodeURIComponent(g.roomId) + '/join', { method: 'POST', body: {} }).catch(function () { });
                            }
                        });
                    }
                    try { localStorage.setItem(marker, '1'); } catch (e) { }
                }
            }
            var raw = loadJson(splitKey, { groups: [] });
            setGroups(((raw && raw.groups) || []).map(function (g) { return normalizeGroup(g, function () { return nextId('x'); }); }));
            setSelectedId(null);
        }, [accountId]);

        /* Merge server rooms into the local cache without losing a group's
           local id (the open detail keeps pointing at the same entry). */
        function mergeRemoteGroups(rows) {
            var remote = (rows || []).map(function (row) {
                var normalized = normalizeGroup(Object.assign({}, row.group, { roomId: row.id }), function () { return nextId('x'); });
                if (row.updatedAt) normalized.updatedAt = row.updatedAt;
                return normalized;
            });
            setGroups(function (prev) {
                var localByRoom = {};
                prev.forEach(function (g) { if (g.roomId) localByRoom[g.roomId] = g; });
                var merged = remote.map(function (rg) {
                    var local = localByRoom[rg.roomId];
                    delete localByRoom[rg.roomId];
                    if (local && timestampOf(local.updatedAt) > timestampOf(rg.updatedAt)) return local;
                    return local ? Object.assign({}, rg, { id: local.id }) : rg;
                });
                Object.keys(localByRoom).forEach(function (key) { merged.push(localByRoom[key]); });
                saveJson(splitKey, { groups: merged });
                return merged;
            });
        }

        /* Pull the groups associated with the signed-in account and merge
           them with the local cache (newest updatedAt wins). */
        useEffect(function () {
            if (!accountId) return undefined;
            var cancelled = false;
            personalApiRequest(props, withAccountQuery('/split-groups', props)).then(function (res) {
                if (!cancelled && res) mergeRemoteGroups(res.groups);
            }).catch(function () { });
            return function () { cancelled = true; };
        }, [accountId]);

        function toast(msg, type) { if (addToast) addToast(msg, type); }
        var group = useMemo(function () {
            return groups.filter(function (g) { return g.id === selectedId; })[0] || null;
        }, [groups, selectedId]);
        var balancesInfo = useMemo(function () {
            return group ? computeBalances(group) : { balances: {}, paidBy: {} };
        }, [group]);
        var transfers = useMemo(function () {
            return computeSettlements(balancesInfo.balances);
        }, [balancesInfo]);
        var memberById = useMemo(function () {
            var map = {};
            ((group && group.members) || []).forEach(function (m) { map[m.id] = m; });
            return map;
        }, [group]);

        /* Joins and expenses from other devices land in the same room.
           Refresh on focus: pull the account list when signed in, and also
           re-read the open room by ID (guests have no account list). */
        var openRoomId = group && group.roomId;
        useEffect(function () {
            function refresh() {
                if (document.hidden) return;
                refreshRoom(openRoomId, selectedId, false);
                if (accountId) {
                    personalApiRequest(props, withAccountQuery('/split-groups', props)).then(function (res) {
                        if (res) mergeRemoteGroups(res.groups);
                    }).catch(function () { });
                }
            }
            window.addEventListener('focus', refresh);
            document.addEventListener('visibilitychange', refresh);
            return function () {
                window.removeEventListener('focus', refresh);
                document.removeEventListener('visibilitychange', refresh);
            };
        }, [accountId, openRoomId, selectedId, groups]);

        /* The name this device/account joins groups under. */
        function myMemberName() {
            var candidates = [
                props.personalSession && props.personalSession.user && props.personalSession.user.name,
                props.orgSession && props.orgSession.user && props.orgSession.user.name,
                props.guestSession && props.guestSession.name,
                props.displayName && props.displayName !== 'Guest' ? props.displayName : ''
            ];
            for (var i = 0; i < candidates.length; i++) {
                var name = String(candidates[i] || '').trim();
                if (name) return name;
            }
            return '';
        }
        function ensureSelfMember(g) {
            return ensureMemberNamed(g, myMemberName(), function () { return nextId('mbr'); });
        }
        function linkAccountToRoom(roomId, memberName) {
            if (!roomId || !personalApiBase(props)) return;
            var body = accountPayload(props);
            if (memberName) body.memberName = memberName;
            personalApiRequest(props, '/split-groups/' + encodeURIComponent(roomId) + '/join', { method: 'POST', body: body }).catch(function () { });
        }

        function persist(nextGroups) {
            setGroups(nextGroups);
            saveJson(splitKey, { groups: nextGroups });
        }
        function patchGroup(nextGroup) {
            var stamped = Object.assign({}, nextGroup, { updatedAt: new Date().toISOString() });
            persist(groups.map(function (g) { return g.id === stamped.id ? stamped : g; }));
            if (stamped.roomId) {
                personalApiRequest(props, '/split-groups/' + encodeURIComponent(stamped.roomId), { method: 'PUT', body: { group: stamped } })
                    .then(function (res) {
                        if (!res || !res.updatedAt) return;
                        /* Keep the local timestamp on the server clock so later
                           merges compare like with like. */
                        setGroups(function (prev) {
                            var next = prev.map(function (g) { return g.id === stamped.id ? Object.assign({}, g, { updatedAt: res.updatedAt }) : g; });
                            saveJson(splitKey, { groups: next });
                            return next;
                        });
                    })
                    .catch(function () { });
            }
        }
        function createGroup() {
            var names = newMembers.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
            var candidate = normalizeGroup({
                name: newName,
                members: names.map(function (name) { return { name: name }; })
            }, function () { return nextId('m'); });
            var errors = validateGroup(candidate);
            if (errors.length) { toast(errors[0], 'error'); return; }
            var fresh = Object.assign({}, candidate, { id: nextId('grp') });
            persist([fresh].concat(groups));
            setSelectedId(fresh.id);
            setNewName(''); setNewMembers(''); setShowNewGroup(false);
            setSettleDraft(null); setForm(null); setEditingExpenseId(null);
            if (personalApiBase(props)) {
                personalApiRequest(props, '/split-groups', { method: 'POST', body: Object.assign({ group: fresh }, accountPayload(props)) })
                    .then(function (res) {
                        if (!res || !res.id) return;
                        setGroups(function (prev) {
                            var next = prev.map(function (g) { return g.id === fresh.id ? Object.assign({}, g, { roomId: res.id, updatedAt: res.updatedAt || g.updatedAt }) : g; });
                            saveJson(splitKey, { groups: next });
                            return next;
                        });
                        toast('Group ID ' + res.id + ' — ' + (accountId ? 'saved to your account. Share the ID to add people.' : 'remember it to reopen this group.'), 'success');
                    })
                    .catch(function () { toast('Group “' + fresh.name + '” saved on this device. No group ID yet.', 'info'); });
            } else {
                toast('Group “' + fresh.name + '” created on this device. 🎉', 'success');
            }
        }
        function deleteGroup(id) {
            /* Removes the group from this account/device only: the room ID
               may be shared with other people, so it is never destroyed
               from one participant's screen. */
            persist(groups.filter(function (g) { return g.id !== id; }));
            if (selectedId === id) setSelectedId(null);
            setConfirmDeleteGroupId(null);
            toast('Group removed from this device.', 'info');
        }
        function importGroup(file) {
            if (!file) return;
            readFileText(file, function (text) {
                var parsed = null;
                try { parsed = JSON.parse(text || ''); } catch (e) { }
                var raw = parsed && parsed.group ? parsed.group : parsed;
                if (!raw || typeof raw !== 'object') { toast('That file is not a Splitwise group.', 'error'); return; }
                var candidate = normalizeGroup(raw, function () { return nextId('m'); });
                if (validateGroup(candidate).length) { toast('That group file is missing a name or members.', 'error'); return; }
                var fresh = Object.assign({}, candidate, { id: nextId('grp') });
                persist([fresh].concat(groups));
                setSelectedId(fresh.id);
                toast('Group imported: “' + fresh.name + '”.', 'success');
            });
        }
        function exportGroup(g) {
            downloadText(g.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-splitwise.json', JSON.stringify({ group: g }, null, 2), 'application/json');
            toast('Group exported — share the file so everyone has the same numbers.', 'success');
        }
        function copySummary(g) {
            copyText(settlementSummaryText(g)).then(function () { toast('Summary copied — paste it to the group chat ✓', 'success'); })
                .catch(function () { toast('Copy failed on this device.', 'error'); });
        }
        function applyImportedGroup(candidate, sourceLabel) {
            if (!candidate || validateGroup(candidate).length) { toast('That ' + sourceLabel + ' is missing a group name or members.', 'error'); return; }
            var ensured = ensureSelfMember(candidate);
            var fresh = Object.assign({}, ensured.group, { id: nextId('grp') });
            persist([fresh].concat(groups));
            setSelectedId(fresh.id);
            if (ensured.added) toast('Joined “' + fresh.name + '” as ' + ensured.member.name + ' ✓', 'success');
            else if (ensured.member) toast('Welcome back, ' + ensured.member.name + ' — already in “' + fresh.name + '”.', 'info');
            else toast('Joined “' + fresh.name + '” ✓', 'success');
        }
        function shareGroupInvite(text, title) {
            var done = function () { toast('Invite copied — paste it in WhatsApp or your group chat ✓', 'success'); };
            if (navigator.share) {
                navigator.share({ title: title, text: text }).catch(function () { copyText(text).then(done).catch(function () { toast('Could not share — copy the text manually.', 'error'); }); });
                return;
            }
            copyText(text).then(done).catch(function () { toast('Copy failed — select the invite text and copy it manually.', 'error'); });
        }
        function signInGuest() {
            var name = String(guestNameDraft || '').trim();
            if (!name || !props.onGuestSignIn) return;
            props.onGuestSignIn(name);
        }
        /* Give an existing local group a shareable room ID on the server. */
        function ensureRoomId(g) {
            if (!g || g.roomId || !personalApiBase(props)) return;
            personalApiRequest(props, '/split-groups', { method: 'POST', body: Object.assign({ group: g }, accountPayload(props)) })
                .then(function (res) {
                    if (!res || !res.id) return;
                    setGroups(function (prev) {
                        var next = prev.map(function (x) { return x.id === g.id ? Object.assign({}, x, { roomId: res.id, updatedAt: res.updatedAt || x.updatedAt }) : x; });
                        saveJson(splitKey, { groups: next });
                        return next;
                    });
                    toast('Group ID ' + res.id + ' created — share it to add people.', 'success');
                })
                .catch(function () { toast('Could not create a group ID on the server.', 'error'); });
        }
        /* Re-read one room by ID. Used on focus when there is no account
           list to pull (a guest can still own a room) and by the Refresh
           button, which applies the server copy even if timestamps are odd. */
        function refreshRoom(roomId, localId, force) {
            if (!roomId || !localId) return;
            personalApiRequest(props, '/split-groups/' + encodeURIComponent(roomId)).then(function (res) {
                if (!res || !res.group) return;
                var remote = normalizeGroup(Object.assign({}, res.group, { roomId: res.id }), function () { return nextId('x'); });
                if (res.updatedAt) remote.updatedAt = res.updatedAt;
                var local = groups.filter(function (g) { return g.id === localId; })[0];
                if (!local) return;
                if (!force && timestampOf(remote.updatedAt) <= timestampOf(local.updatedAt)) {
                    return;
                }
                setGroups(function (prev) {
                    var next = prev.map(function (g) { return g.id === localId ? Object.assign({}, remote, { id: g.id }) : g; });
                    saveJson(splitKey, { groups: next });
                    return next;
                });
                if (force) toast('Group refreshed from the server ✓', 'success');
            }).catch(function () { if (force) toast('Could not reach the server.', 'error'); });
        }

        /* The room ID is the key: anyone who has it can open and edit the
           group, signed in or not. Signed-in accounts also get it listed. */
        function openByRoomId() {
            var id = String(roomInput || '').trim().toUpperCase();
            if (!id) return;
            var local = groups.filter(function (g) {
                return String(g.roomId || '').toUpperCase() === id || String(g.id).toUpperCase() === id;
            })[0];
            if (local) {
                var ensuredLocal = ensureSelfMember(local);
                if (ensuredLocal.added) {
                    patchGroup(ensuredLocal.group);
                    toast('Joined “' + local.name + '” as ' + ensuredLocal.member.name + ' ✓', 'success');
                } else if (ensuredLocal.member) {
                    toast('Welcome back, ' + ensuredLocal.member.name + ' — already in “' + local.name + '”.', 'info');
                }
                setSelectedId(local.id); setRoomInput('');
                if (local.roomId) linkAccountToRoom(local.roomId, myMemberName());
                return;
            }
            if (!personalApiBase(props)) { toast('No group with that ID on this device.', 'error'); return; }
            setRoomBusy(true);
            personalApiRequest(props, '/split-groups/' + encodeURIComponent(id)).then(function (res) {
                if (!res || !res.group) throw new Error('No group found with that ID');
                var existing = groups.filter(function (g) { return g.roomId === res.id; })[0];
                if (existing) { setSelectedId(existing.id); setRoomInput(''); return; }
                var remote = normalizeGroup(Object.assign({}, res.group, { roomId: res.id }), function () { return nextId('x'); });
                if (res.updatedAt) remote.updatedAt = res.updatedAt;
                var ensured = ensureSelfMember(remote);
                persist([ensured.group].concat(groups));
                setSelectedId(ensured.group.id);
                setRoomInput('');
                if (ensured.added) {
                    toast('Joined “' + remote.name + '” as ' + ensured.member.name + ' ✓', 'success');
                    /* Persist the new member to the shared server copy so
                       everyone sees them (also covers guest joins). */
                    personalApiRequest(props, '/split-groups/' + encodeURIComponent(res.id), { method: 'PUT', body: { group: ensured.group } }).catch(function () { });
                } else if (ensured.member) {
                    toast('Welcome back, ' + ensured.member.name + ' — you were already in “' + remote.name + '”.', 'info');
                } else {
                    toast('Opened “' + remote.name + '” (' + res.id + ').', 'success');
                }
                linkAccountToRoom(res.id, myMemberName());
            }).catch(function (err) {
                toast(err && err.message ? err.message : 'No group found with that ID.', 'error');
            }).then(function () { setRoomBusy(false); });
        }
        function openAddExpense() {
            if (!group || !group.members.length) return;
            setEditingExpenseId(null);
            setCatTouched(false);
            setSettleDraft(null);
            setForm({
                title: '', amount: '', category: 'other',
                paidBy: group.members[0].id, splitMode: 'all',
                participants: group.members.map(function (m) { return m.id; }),
                date: new Date().toISOString().slice(0, 10), note: ''
            });
        }
        function openEditExpense(e) {
            setEditingExpenseId(e.id);
            setCatTouched(true);
            setSettleDraft(null);
            setForm({
                title: e.title, amount: centsToInput(e.amountCents), category: e.category,
                paidBy: e.paidBy, splitMode: 'specific',
                participants: (e.splitBetween || []).slice(),
                date: e.date, note: e.note || ''
            });
        }
        function saveExpense() {
            if (!form || !group) return;
            var participants = form.splitMode === 'all'
                ? group.members.map(function (m) { return m.id; })
                : form.participants;
            var expense = {
                id: editingExpenseId || nextId('exp'),
                title: form.title,
                category: form.category,
                amountCents: parseAmountToCents(form.amount) || 0,
                paidBy: form.paidBy,
                splitBetween: participants,
                date: form.date || new Date().toISOString().slice(0, 10),
                note: form.note,
                createdAt: new Date().toISOString()
            };
            var errors = validateExpense(expense);
            if (errors.length) { toast(errors[0], 'error'); return; }
            var nextExpenses = editingExpenseId
                ? group.expenses.map(function (e) { return e.id === editingExpenseId ? expense : e; })
                : [expense].concat(group.expenses);
            patchGroup(Object.assign({}, group, { expenses: nextExpenses }));
            setForm(null); setEditingExpenseId(null);
            toast(editingExpenseId ? 'Expense updated ✓' : 'Expense added ✓', 'success');
        }
        function removeExpense(id) {
            if (!group) return;
            patchGroup(Object.assign({}, group, { expenses: group.expenses.filter(function (e) { return e.id !== id; }) }));
            setConfirmDeleteExpenseId(null);
            toast('Expense removed.', 'info');
        }
        function saveSettlement() {
            if (!settleDraft || !group) return;
            var amountCents = parseAmountToCents(settleDraft.amount) || 0;
            if (!amountCents) { toast('Enter the amount paid.', 'error'); return; }
            if (settleDraft.fromId === settleDraft.toId) { toast('Payer and receiver must be different people.', 'error'); return; }
            var settlement = {
                id: nextId('settle'), fromId: settleDraft.fromId, toId: settleDraft.toId,
                amountCents: amountCents,
                date: new Date().toISOString().slice(0, 10),
                createdAt: new Date().toISOString()
            };
            patchGroup(Object.assign({}, group, { settlements: (group.settlements || []).concat([settlement]) }));
            setSettleDraft(null);
            toast((memberById[settlement.fromId] || {}).name + ' paid ' + formatMoney(amountCents) + ' ✓', 'success');
        }
        function removeSettlement(id) {
            if (!group) return;
            patchGroup(Object.assign({}, group, { settlements: (group.settlements || []).filter(function (s) { return s.id !== id; }) }));
            toast('Settlement undone.', 'info');
        }
        function addMember() {
            var name = String(newMemberName || '').trim();
            if (!name || !group) return;
            if (group.members.some(function (m) { return m.name.toLowerCase() === name.toLowerCase(); })) { toast('“' + name + '” is already in the group.', 'error'); return; }
            var member = { id: nextId('mbr'), name: name, color: MEMBER_COLORS[group.members.length % MEMBER_COLORS.length] };
            patchGroup(Object.assign({}, group, { members: group.members.concat([member]) }));
            setNewMemberName('');
            toast(name + ' added.', 'success');
        }
        function removeMember(member) {
            if (!group) return;
            var used = group.expenses.some(function (e) { return e.paidBy === member.id || (e.splitBetween || []).indexOf(member.id) !== -1; })
                || (group.settlements || []).some(function (s) { return s.fromId === member.id || s.toId === member.id; });
            if (used) { toast(member.name + ' has expenses or payments in this group, so they cannot be removed without breaking the balances.', 'error'); return; }
            if (group.members.length <= 2) { toast('A group needs at least 2 people.', 'error'); return; }
            patchGroup(Object.assign({}, group, { members: group.members.filter(function (m) { return m.id !== member.id; }) }));
            toast(member.name + ' removed.', 'info');
        }

        function renderGroupCard(g) {
            var meta = groupIcon(g.name);
            var info = computeBalances(g);
            var pending = computeSettlements(info.balances);
            var shown = g.members.slice(0, 5);
            return h('div', { key: g.id, style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }) },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 } },
                    h(IconTile, { Icon: Icon, icon: meta.icon, tone: meta.tone, size: 42 }),
                    h('div', { style: { minWidth: 0, flex: 1 } },
                        h('div', { style: { fontSize: 14.5, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, g.name),
                        h('div', { style: { fontSize: 11.5, color: 'var(--text3)' } },
                            g.members.length + ' people · ' + g.expenses.length + ' expense' + (g.expenses.length === 1 ? '' : 's') + (g.roomId ? ' · ID ' + g.roomId : ''))),
                    pending.length
                        ? h('span', { style: { fontSize: 10.5, fontWeight: 700, color: 'var(--amber)', background: 'var(--amber-dim)', borderRadius: 20, padding: '3px 9px', whiteSpace: 'nowrap' } }, pending.length + ' to settle')
                        : h('span', { style: { fontSize: 10.5, fontWeight: 700, color: 'var(--green)', background: 'var(--green-dim)', borderRadius: 20, padding: '3px 9px', whiteSpace: 'nowrap' } }, 'Settled')),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('span', { style: { display: 'inline-flex' } },
                        shown.map(function (m, i) {
                            return h('span', { key: m.id, style: { marginLeft: i ? -8 : 0, border: '2px solid var(--bg3)', borderRadius: '50%' } },
                                h(Avatar, { name: m.name, color: m.color, size: 28, title: m.name }));
                        }),
                        g.members.length > shown.length ? h('span', { style: { marginLeft: 6, fontSize: 11, color: 'var(--text3)' } }, '+' + (g.members.length - shown.length)) : null),
                    h('span', { style: { marginLeft: 'auto', fontSize: 13, fontWeight: 800 } }, formatMoney(groupTotalCents(g)))),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    h('button', {
                        type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }),
                        'aria-label': 'Open ' + g.name, onClick: function () { setSelectedId(g.id); setForm(null); setSettleDraft(null); setConfirmDeleteExpenseId(null); if (g.roomId) refreshRoom(g.roomId, g.id, false); }
                    }, h(Icon, { name: 'ArrowRight', size: 12 }), ' Open'),
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, 'aria-label': 'Copy summary for ' + g.name, onClick: function () { copySummary(g); } },
                        h(Icon, { name: 'Copy', size: 12 }), ' Summary'),
                    confirmDeleteGroupId === g.id
                        ? h('span', { style: { display: 'inline-flex', gap: 5, alignItems: 'center', marginLeft: 'auto' } },
                            h('span', { style: { fontSize: 11, color: 'var(--red)' } }, 'Delete group?'),
                            h('button', { type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { color: 'var(--red)' }), onClick: function () { deleteGroup(g.id); } }, 'Yes'),
                            h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { setConfirmDeleteGroupId(null); } }, 'No'))
                        : h('button', { type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { color: 'var(--red)', marginLeft: 'auto' }), 'aria-label': 'Delete ' + g.name, onClick: function () { setConfirmDeleteGroupId(g.id); } },
                            h(Icon, { name: 'Trash2', size: 12 }), ' Delete')));
        }

        function renderExpenseForm() {
            if (!form || !group) return null;
            function upd(patch) { setForm(function (prev) { return prev ? Object.assign({}, prev, patch) : prev; }); }
            var amountCents = parseAmountToCents(form.amount);
            var participants = form.splitMode === 'all' ? group.members.map(function (m) { return m.id; }) : form.participants;
            var perPerson = amountCents && participants.length ? Math.floor(amountCents / participants.length) : 0;
            return h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 12 }) },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                    h('span', { style: { fontSize: 13.5, fontWeight: 700 } }, editingExpenseId ? 'Edit expense' : 'Add expense'),
                    h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--text3)', display: isMobile ? 'none' : undefined } }, 'Splits equally between chosen people')),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { flex: isMobile ? '1 1 100%' : '2 1 200px' } },
                        h('label', { style: LABEL }, 'What was it?'),
                        h('input', {
                            className: 'finput', value: form.title, placeholder: 'e.g. Bike petrol, Chai, Dinner', 'aria-label': 'Expense title', style: INPUT, autoFocus: true,
                            onChange: function (e) {
                                var title = e.target.value;
                                if (!catTouched) upd({ title: title, category: suggestExpenseCategory(title) });
                                else upd({ title: title });
                            }
                        })),
                    h('div', { style: { flex: isMobile ? '1 1 100%' : '1 1 130px' } },
                        h('label', { style: LABEL }, 'Amount (₹)'),
                        h('input', {
                            className: 'finput', value: form.amount, placeholder: '0', inputMode: 'decimal', 'aria-label': 'Amount in rupees', style: INPUT,
                            onChange: function (e) { upd({ amount: e.target.value.replace(/[^0-9.]/g, '') }); }
                        }))),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                    h('span', { style: { fontSize: 11, color: 'var(--text3)', whiteSpace: 'nowrap' } },
                        'Category · ' + (expenseCategory(form.category).label)),
                    h('div', { style: { display: 'flex', gap: 5, overflowX: 'auto', paddingBottom: 2, flex: 1, minWidth: 0 } },
                        EXPENSE_CATEGORIES.map(function (c) {
                            var on = form.category === c.key;
                            return h('button', {
                                key: c.key, type: 'button', 'aria-pressed': on, 'aria-label': c.label, title: c.label,
                                className: 'btn',
                                style: {
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, padding: 0, flexShrink: 0,
                                    borderColor: on ? c.tone : 'var(--border)', background: on ? c.tone + '22' : 'var(--bg3)', color: on ? c.tone : 'var(--text2)'
                                },
                                onClick: function () { setCatTouched(true); upd({ category: c.key }); }
                            }, h(Icon, { name: c.icon, size: 16 }));
                        }))),
                h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap' } },
                    h('div', { style: { flex: '1 1 210px', minWidth: 0 } },
                        h('label', { style: LABEL }, 'Who paid?'),
                        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                            group.members.map(function (m) {
                                var on = form.paidBy === m.id;
                                return h('button', {
                                    key: m.id, type: 'button', 'aria-pressed': on, className: 'btn',
                                    style: Object.assign({}, BTN_SM, { display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0, whiteSpace: 'nowrap', borderColor: on ? 'var(--blue)' : 'var(--border)', background: on ? 'var(--blue-dim)' : 'var(--bg3)', color: on ? 'var(--text)' : 'var(--text2)', fontWeight: on ? 700 : 500 }),
                                    'aria-label': m.name + ' paid', onClick: function () { upd({ paidBy: m.id }); }
                                }, h(Avatar, { name: m.name, color: m.color, size: 20 }), m.name);
                            }))),
                    h('div', { style: { flex: '2 1 280px', minWidth: 0 } },
                        h('label', { style: LABEL }, 'Split between' + (participants.length && amountCents ? ' · ≈ ' + formatMoney(perPerson) + ' each' : '')),
                        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                            Chip({ on: form.splitMode === 'all', onClick: function () { upd({ splitMode: 'all' }); } }, h(Icon, { name: 'Users', size: 12 }), ' Everyone'),
                            Chip({ on: form.splitMode === 'specific', onClick: function () { upd({ splitMode: 'specific', participants: form.participants.length ? form.participants : group.members.map(function (m) { return m.id; }) }); } }, h(Icon, { name: 'UserRound', size: 12 }), ' Specific people'),
                            form.splitMode === 'specific' && participants.indexOf(form.paidBy) === -1 && participants.length
                                ? h('span', { style: { fontSize: 11, color: 'var(--text3)' } }, 'payer not included') : null),
                        form.splitMode === 'specific' ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 } },
                            group.members.map(function (m) {
                                var on = form.participants.indexOf(m.id) !== -1;
                                return h('button', {
                                    key: m.id, type: 'button', 'aria-pressed': on, className: 'btn',
                                    style: Object.assign({}, BTN_SM, { display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0, whiteSpace: 'nowrap', opacity: on ? 1 : 0.55, borderColor: on ? 'var(--green)' : 'var(--border)', background: on ? 'var(--green-dim)' : 'var(--bg3)', color: 'var(--text)', fontWeight: on ? 700 : 500 }),
                                    'aria-label': 'Split with ' + m.name,
                                    onClick: function () {
                                        upd({
                                            participants: on
                                                ? form.participants.filter(function (id) { return id !== m.id; })
                                                : form.participants.concat([m.id])
                                        });
                                    }
                                }, h(Avatar, { name: m.name, color: m.color, size: 20 }), m.name,
                                    on ? h(Icon, { name: 'Check', size: 12 }) : null);
                            })) : null)),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { flex: isMobile ? '1 1 100%' : '1 1 150px' } },
                        h('label', { style: LABEL }, 'Date'),
                        h('input', { className: 'finput', type: 'date', value: form.date, 'aria-label': 'Expense date', style: INPUT, onChange: function (e) { upd({ date: e.target.value }); } })),
                    h('div', { style: { flex: isMobile ? '1 1 100%' : '2 1 200px' } },
                        h('label', { style: LABEL }, 'Note (optional)'),
                        h('input', { className: 'finput', value: form.note, placeholder: 'Anything to remember?', 'aria-label': 'Expense note', style: INPUT, onChange: function (e) { upd({ note: e.target.value }); } }))),
                h('div', { style: { display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' } },
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { setForm(null); setEditingExpenseId(null); } }, 'Cancel'),
                    h('button', {
                        type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }),
                        'aria-label': editingExpenseId ? 'Save expense' : 'Add expense', onClick: saveExpense
                    }, h(Icon, { name: editingExpenseId ? 'Check' : 'Plus', size: 12 }), editingExpenseId ? ' Save changes' : ' Add expense')));
        }

        function renderSettlementForm() {
            if (!settleDraft || !group) return null;
            return h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--green)' }) },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700 } },
                    h(Icon, { name: 'CircleCheck', size: 16 }), ' Record a payment'),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: isMobile ? 'stretch' : 'flex-end' } },
                    h('div', { style: { flex: isMobile ? '1 1 100%' : '1 1 150px' } },
                        h('label', { style: LABEL }, 'From'),
                        h('select', {
                            className: 'fselect', value: settleDraft.fromId, 'aria-label': 'Payment from',
                            onChange: function (e) { setSettleDraft(function (p) { return Object.assign({}, p, { fromId: e.target.value }); }); }
                        }, group.members.map(function (m) { return h('option', { key: m.id, value: m.id }, m.name); }))),
                    h('span', { style: { color: 'var(--text3)', paddingBottom: isMobile ? 0 : 10, display: 'inline-flex', alignSelf: isMobile ? 'center' : undefined, width: isMobile ? '100%' : undefined, justifyContent: isMobile ? 'center' : undefined, transform: isMobile ? 'rotate(90deg)' : undefined } }, h(Icon, { name: 'ArrowRight', size: 16 })),
                    h('div', { style: { flex: isMobile ? '1 1 100%' : '1 1 150px' } },
                        h('label', { style: LABEL }, 'To'),
                        h('select', {
                            className: 'fselect', value: settleDraft.toId, 'aria-label': 'Payment to',
                            onChange: function (e) { setSettleDraft(function (p) { return Object.assign({}, p, { toId: e.target.value }); }); }
                        }, group.members.map(function (m) { return h('option', { key: m.id, value: m.id }, m.name); }))),
                    h('div', { style: { flex: isMobile ? '1 1 100%' : '1 1 120px' } },
                        h('label', { style: LABEL }, 'Amount (₹)'),
                        h('input', {
                            className: 'finput', value: settleDraft.amount, inputMode: 'decimal', 'aria-label': 'Settlement amount',
                            style: INPUT, onChange: function (e) { setSettleDraft(function (p) { return Object.assign({}, p, { amount: e.target.value.replace(/[^0-9.]/g, '') }); }); }
                        }))),
                h('div', { style: { display: 'flex', gap: 6, justifyContent: 'flex-end' } },
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { setSettleDraft(null); } }, 'Cancel'),
                    h('button', {
                        type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--green)', border: 'none', color: '#12141a', fontWeight: 700 }),
                        'aria-label': 'Save settlement payment', onClick: saveSettlement
                    }, h(Icon, { name: 'Check', size: 12 }), ' Mark paid')));
        }

        function renderGroupDetail() {
            if (!group) return null;
            var meta = groupIcon(group.name);
            var sortedExpenses = group.expenses.slice().sort(function (a, b) {
                var byDate = String(b.date).localeCompare(String(a.date));
                return byDate || String(b.createdAt).localeCompare(String(a.createdAt));
            });
            function heroBtn(icon, label, onClick, title) {
                return h('button', {
                    type: 'button', className: 'btn', 'aria-label': label, title: title || label,
                    style: {
                        width: isMobile ? 38 : 34, height: isMobile ? 38 : 34, padding: 0, borderRadius: '50%', flexShrink: 0,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        background: 'rgba(13,15,22,0.55)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff'
                    },
                    onClick: onClick
                }, h(Icon, { name: icon, size: 15 }));
            }

            var theme = backgroundTheme(group.backgroundKey);
            var hero = h('div', {
                style: {
                    position: 'relative', borderRadius: 16, overflow: 'hidden', padding: '16px 16px 14px',
                    backgroundColor: '#232a5e',
                    backgroundImage: 'radial-gradient(ellipse at 78% -10%, rgba(255,255,255,0.38), rgba(255,255,255,0) 55%), ' + theme.sky
                }
            },
                h('svg', {
                    'aria-hidden': 'true', focusable: 'false', viewBox: '0 0 1200 300', preserveAspectRatio: 'none',
                    style: { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }
                },
                    h('path', { d: BG_SHAPES[theme.shape][0], fill: theme.far, opacity: '0.75' }),
                    h('path', { d: BG_SHAPES[theme.shape][1], fill: theme.near })),
                h('div', { style: { position: 'relative', display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 10 : 13, alignItems: isMobile ? 'stretch' : 'flex-start', minWidth: 0 } },
                    h('div', { style: { display: 'flex', gap: isMobile ? 10 : 13, alignItems: 'flex-start', minWidth: 0 } },
                    h('span', {
                        'aria-hidden': 'true',
                        style: {
                            width: isMobile ? 44 : 56, height: isMobile ? 44 : 56, borderRadius: isMobile ? 12 : 14, flexShrink: 0, display: 'inline-flex',
                            alignItems: 'center', justifyContent: 'center', color: '#fff',
                            background: 'linear-gradient(145deg, #6db3f7 0%, #2f6fe4 60%, #1d4fb8 100%)',
                            boxShadow: '0 6px 18px rgba(10,14,40,0.45)'
                        }
                    }, h(Icon, { name: meta.icon, size: isMobile ? 21 : 27 })),
                    h('div', { style: { minWidth: 0, flex: 1, paddingTop: 2 } },
                        renaming
                            ? h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' } },
                                h('input', {
                                    className: 'finput', value: renameText, autoFocus: true, 'aria-label': 'Group name',
                                    style: { flex: '1 1 160px', minWidth: 0, background: 'rgba(10,12,20,0.55)', border: '1px solid rgba(255,255,255,0.35)', color: '#fff', fontWeight: 700 },
                                    onChange: function (e) { setRenameText(e.target.value); },
                                    onKeyDown: function (e) {
                                        if (e.key === 'Enter') { var nm = String(renameText || '').trim(); if (nm) patchGroup(Object.assign({}, group, { name: nm })); setRenaming(false); }
                                        if (e.key === 'Escape') setRenaming(false);
                                    }
                                }),
                                heroBtn('Check', 'Save group name', function () { var nm = String(renameText || '').trim(); if (nm) patchGroup(Object.assign({}, group, { name: nm })); setRenaming(false); }),
                                heroBtn('X', 'Cancel rename', function () { setRenaming(false); }))
                            : h('div', { style: { fontSize: isMobile ? 17 : 19, fontWeight: 800, color: '#fff', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, group.name),
                        h('div', { style: { fontSize: 12, color: 'rgba(255,255,255,0.78)', marginTop: 2 } },
                            'Total spent ' + formatMoney(groupTotalCents(group)) + ' · ' + group.members.length + ' people' + (group.expenses.length ? ' · ' + group.expenses.length + ' expenses' : '')),
                        h('div', { style: { display: 'flex', alignItems: 'center', marginTop: 9 } },
                            group.members.slice(0, 5).map(function (m, i) {
                                return h('span', { key: m.id, style: { marginLeft: i ? -9 : 0, border: '2px solid #2b3370', borderRadius: '50%', display: 'inline-flex' } },
                                    h(Avatar, { name: m.name, color: m.color, size: 27, title: m.name }));
                            }),
                            group.members.length > 5 ? h('span', {
                                style: {
                                    marginLeft: -9, width: 27, height: 27, borderRadius: '50%', flexShrink: 0,
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                    background: 'rgba(13,15,22,0.6)', border: '2px solid #2b3370', color: '#fff', fontSize: 10.5, fontWeight: 700
                                }
                            }, '+' + (group.members.length - 5)) : null),
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap', color: 'rgba(255,255,255,0.88)', fontSize: 11 } },
                            h(Icon, { name: 'Hash', size: 11 }),
                            h('span', null, group.roomId ? 'Group ID' : 'Not shared yet'),
                            group.roomId ? h('code', { style: { background: 'rgba(10,12,20,0.5)', border: '1px solid rgba(255,255,255,0.22)', borderRadius: 6, padding: '1px 6px', letterSpacing: .6, fontWeight: 700 } }, group.roomId) : null,
                            group.roomId
                                ? h('button', {
                                    type: 'button', className: 'btn', style: { padding: '2px 7px', fontSize: 10, background: 'rgba(10,12,20,0.5)', border: '1px solid rgba(255,255,255,0.22)', color: '#fff' },
                                    'aria-label': 'Copy group ID',
                                    onClick: function () { copyText(group.roomId).then(function () { toast('Group ID copied.', 'success'); }).catch(function () { toast('Copy failed.', 'error'); }); }
                                }, h(Icon, { name: 'Copy', size: 10 }))
                                : h('button', {
                                    type: 'button', className: 'btn', style: { padding: '2px 7px', fontSize: 10, background: 'rgba(10,12,20,0.5)', border: '1px solid rgba(255,255,255,0.22)', color: '#fff' },
                                    onClick: function () { ensureRoomId(group); }
                                }, 'Create ID')))),
                    h('div', { style: { display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: isMobile ? 'flex-start' : 'flex-end', width: isMobile ? '100%' : undefined } },
                        group.roomId ? heroBtn('RefreshCw', 'Refresh group from server', function () { refreshRoom(group.roomId, group.id, true); }) : null,
                        heroBtn('UserPlus', 'Add a person', function () { setShowAddPerson(!showAddPerson); setShowShare(false); setShowBgPicker(false); setShowGroupMenu(false); }),
                        heroBtn('Image', 'Change background', function () { setShowBgPicker(!showBgPicker); setShowAddPerson(false); setShowShare(false); setShowGroupMenu(false); }),
                        heroBtn('Share2', 'Share group', function () { if (!showShare && !group.roomId) ensureRoomId(group); if (!showShare && !inviterName && group.members[0]) setInviterName(group.members[0].name); setShowShare(!showShare); setShowAddPerson(false); setShowBgPicker(false); setShowGroupMenu(false); }),
                        heroBtn('Pencil', 'Rename group', function () { setRenameText(group.name); setRenaming(true); setShowGroupMenu(false); setShowAddPerson(false); setShowShare(false); setShowBgPicker(false); }),
                        heroBtn('EllipsisVertical', 'Group options', function () { setShowGroupMenu(!showGroupMenu); setConfirmDeleteGroup(false); }))),
                showGroupMenu ? h('div', {
                    style: {
                        position: 'absolute', right: 12, top: 58, width: 210, zIndex: 5,
                        background: 'var(--bg3)', border: '1px solid var(--border2)', borderRadius: 12,
                        padding: 6, boxShadow: '0 10px 28px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', gap: 2
                    }
                },
                    h('button', {
                        type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { justifyContent: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', background: 'transparent' }),
                        onClick: function () { setShowGroupMenu(false); if (!group.roomId) ensureRoomId(group); if (!inviterName && group.members[0]) setInviterName(group.members[0].name); setShowShare(true); setShowAddPerson(false); setShowBgPicker(false); }
                    }, h(Icon, { name: 'Share2', size: 13 }), ' Share group'),
                    h('button', {
                        type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { justifyContent: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', background: 'transparent' }),
                        onClick: function () { setShowGroupMenu(false); copySummary(group); }
                    }, h(Icon, { name: 'Copy', size: 13 }), ' Copy summary'),
                    confirmDeleteGroup
                        ? h('span', { style: { display: 'flex', gap: 6, alignItems: 'center', padding: '4px 6px' } },
                            h('span', { style: { fontSize: 11.5, color: 'var(--red)' } }, 'Delete this group?'),
                            h('button', { type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { color: 'var(--red)' }), onClick: function () { deleteGroup(group.id); } }, 'Yes'),
                            h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { setConfirmDeleteGroup(false); } }, 'No'))
                        : h('button', {
                            type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { justifyContent: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', background: 'transparent', color: 'var(--red)' }),
                            onClick: function () { setConfirmDeleteGroup(true); }
                        }, h(Icon, { name: 'Trash2', size: 13 }), ' Delete group')) : null);

            function renderExpenseRow(e) {
                var cat = expenseCategory(e.category);
                var payer = memberById[e.paidBy];
                var splitMembers = (e.splitBetween || []).map(function (id) { return memberById[id]; }).filter(Boolean);
                return h('div', { key: e.id, style: Object.assign({}, CARD, { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px' }) },
                    h(IconTile, { Icon: Icon, icon: cat.icon, tone: cat.tone, size: 38 }),
                    h('div', { style: { minWidth: 0, flex: 1 } },
                        h('div', { style: { fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, e.title),
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, minWidth: 0 } },
                            h('span', { style: { display: 'inline-flex', alignItems: 'center', flexShrink: 0 } },
                                splitMembers.slice(0, 4).map(function (m, i) {
                                    return h('span', { key: m.id, style: { marginLeft: i ? -6 : 0, border: '2px solid var(--bg3)', borderRadius: '50%', display: 'inline-flex' } },
                                        h(Avatar, { name: m.name, color: m.color, size: 19, title: m.name }));
                                }),
                                splitMembers.length > 4 ? h('span', {
                                    style: {
                                        marginLeft: -6, width: 19, height: 19, borderRadius: '50%', flexShrink: 0,
                                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                        background: 'var(--bg4)', border: '2px solid var(--bg3)', color: 'var(--text2)', fontSize: 8.5, fontWeight: 700
                                    }
                                }, '+' + (splitMembers.length - 4)) : null),
                            h('span', { style: { fontSize: 11, color: 'var(--text3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                                (payer ? payer.name : '?') + ' paid' + (splitMembers.length !== group.members.length && splitMembers.length <= 4
                                    ? ' · ' + splitMembers.map(function (m) { return m.name; }).join(', ') : '') +
                                (e.date ? ' · ' + e.date : '') + (e.note ? ' · ' + e.note : '')))),
                    h('div', { style: { fontWeight: 800, fontSize: 14, whiteSpace: 'nowrap' } }, formatMoney(e.amountCents)),
                    confirmDeleteExpenseId === e.id
                        ? h('span', { style: { display: 'inline-flex', gap: 5, alignItems: 'center', flexShrink: 0 } },
                            h('button', { type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { color: 'var(--red)' }), 'aria-label': 'Confirm delete expense', onClick: function () { removeExpense(e.id); } }, 'Delete?'),
                            h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { setConfirmDeleteExpenseId(null); } }, 'No'))
                        : h('span', { style: { display: 'inline-flex', gap: 6, flexShrink: 0 } },
                            h('button', {
                                type: 'button', className: 'btn', 'aria-label': 'Edit expense ' + e.title, title: 'Edit',
                                style: { width: isMobile ? 36 : 28, height: isMobile ? 36 : 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, flexShrink: 0 },
                                onClick: function () { openEditExpense(e); }
                            }, h(Icon, { name: 'Pencil', size: 12 })),
                            h('button', {
                                type: 'button', className: 'btn', 'aria-label': 'Delete expense ' + e.title, title: 'Delete',
                                style: { width: isMobile ? 36 : 28, height: isMobile ? 36 : 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, color: 'var(--red)', flexShrink: 0 },
                                onClick: function () { setConfirmDeleteExpenseId(e.id); }
                            }, h(Icon, { name: 'Trash2', size: 12 }))));
            }

            function renderExpensesTab() {
                return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
                    renderExpenseForm(),
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                        h('span', { style: { fontSize: 12.5, fontWeight: 800, color: 'var(--text2)' } },
                            'Expenses' + (sortedExpenses.length ? ' · ' + sortedExpenses.length : '')),
                        h('button', {
                            type: 'button', className: 'btn primary',
                            style: { marginLeft: 'auto', background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 11px', fontSize: 12.5 },
                            'aria-label': form ? 'Close expense form' : 'Add expense to ' + group.name,
                            onClick: function () { if (form) { setForm(null); setEditingExpenseId(null); } else { setSettleDraft(null); openAddExpense(); } }
                        }, h(Icon, { name: form ? 'X' : 'Plus', size: 12 }), form ? ' Close' : ' Add Expense')),
                    sortedExpenses.length === 0 && !form
                        ? h('div', { style: { textAlign: 'center', padding: '26px 12px', color: 'var(--text3)' } },
                            h('div', { style: { display: 'flex', justifyContent: 'center', gap: 10, marginBottom: 10 } },
                                h(IconTile, { Icon: Icon, icon: 'Bike', tone: '#60a5fa', size: 44 }),
                                h(IconTile, { Icon: Icon, icon: 'Coffee', tone: '#fb923c', size: 44 }),
                                h(IconTile, { Icon: Icon, icon: 'Tent', tone: '#a78bfa', size: 44 })),
                            h('div', { style: { fontSize: 12.5, lineHeight: 1.6 } }, 'No expenses yet — tap “Add Expense” for the first bike petrol or chai.'))
                        : sortedExpenses.map(renderExpenseRow));
            }

            /* Compact balance: one scrollable row of who-pays-whom chips
               instead of the old Balances + Activity sections. Tapping a
               chip opens the payment form prefilled. */
            function renderBalanceStrip() {
                if (!group.expenses.length && !(group.settlements || []).length) return null;
                return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto', paddingBottom: 2, minHeight: 32 } },
                    h('span', { style: { fontSize: 10.5, fontWeight: 800, letterSpacing: .5, textTransform: 'uppercase', color: 'var(--text3)', flexShrink: 0 } }, 'Balance'),
                    transfers.length
                        ? transfers.slice(0, 4).map(function (t, i) {
                            var from = memberById[t.fromId], to = memberById[t.toId];
                            return h('button', {
                                key: i, type: 'button', className: 'btn', title: 'Record this payment',
                                style: Object.assign({}, BTN_SM, {
                                    display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                                    padding: '4px 9px', fontSize: 11.5, whiteSpace: 'nowrap',
                                    borderColor: 'var(--green-dim)', background: 'var(--green-dim)', color: 'var(--text)'
                                }),
                                'aria-label': 'Settle ' + (from ? from.name : '') + ' to ' + (to ? to.name : ''),
                                onClick: function () { setForm(null); setSettleDraft({ fromId: t.fromId, toId: t.toId, amount: centsToInput(t.amountCents) }); }
                            },
                                h(Avatar, { name: from ? from.name : '?', color: from && from.color, size: 17 }),
                                h('b', { style: { fontWeight: 700 } }, from ? from.name : '?'),
                                h(Icon, { name: 'ArrowRight', size: 11 }),
                                h(Avatar, { name: to ? to.name : '?', color: to && to.color, size: 17 }),
                                h('b', { style: { fontWeight: 700 } }, to ? to.name : '?'),
                                h('span', { style: { fontWeight: 800 } }, formatMoney(t.amountCents)));
                        })
                        : h('span', { style: { fontSize: 12, fontWeight: 600, color: 'var(--green)', flexShrink: 0 } }, 'All settled up ✓'),
                    transfers.length > 4 ? h('span', { style: { fontSize: 11, color: 'var(--text3)', flexShrink: 0 } }, '+' + (transfers.length - 4) + ' more') : null,
                    h('button', {
                        type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { flexShrink: 0, padding: '4px 9px', fontSize: 11.5 }),
                        'aria-label': 'Record a payment',
                        onClick: function () {
                            setForm(null);
                            setSettleDraft({
                                fromId: (transfers[0] && transfers[0].fromId) || group.members[0].id,
                                toId: (transfers[0] && transfers[0].toId) || group.members[1].id,
                                amount: transfers[0] ? centsToInput(transfers[0].amountCents) : ''
                            });
                        }
                    }, h(Icon, { name: 'Plus', size: 12 }), ' Pay'),
                    (group.settlements || []).length ? h('button', {
                        type: 'button', className: 'btn', 'aria-pressed': showPayments,
                        style: Object.assign({}, BTN_SM, { flexShrink: 0, padding: '4px 9px', fontSize: 11.5 }),
                        'aria-label': 'Show recorded payments',
                        onClick: function () { setShowPayments(!showPayments); }
                    }, h(Icon, { name: 'History', size: 12 }), ' Payments · ' + group.settlements.length) : null);
            }

            /* Recorded payments stay reachable (and undoable) without the old
               full Activity section: a compact toggle in the balance strip. */
            function renderPaymentsList() {
                if (!showPayments || !(group.settlements || []).length) return null;
                return h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 12px' }) },
                    group.settlements.slice().reverse().map(function (s) {
                        var from = memberById[s.fromId], to = memberById[s.toId];
                        return h('div', { key: s.id, style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text2)' } },
                            h(Icon, { name: 'CircleCheck', size: 13 }),
                            h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                                (from ? from.name : '?') + ' → ' + (to ? to.name : '?') + ' · ' + formatMoney(s.amountCents) + (s.date ? ' · ' + s.date : '')),
                            h('button', {
                                type: 'button', className: 'btn', style: { padding: '3px 9px', marginLeft: 'auto' },
                                'aria-label': 'Undo this payment', onClick: function () { removeSettlement(s.id); }
                            }, 'Undo'));
                    }));
            }

            var appUrl = '';
            try { if (/^https?:$/.test(location.protocol)) appUrl = location.origin + location.pathname; } catch (e) { }
            var shareUrl = buildGroupShareUrl(group, inviterName, (typeof location !== 'undefined' ? location.href : ''), personalApiBase(props));
            var inviteText = buildGroupInviteText(group, inviterName, appUrl, shareUrl);

            var addPersonPanel = showAddPerson ? h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 10, padding: '10px 12px' }) },
                h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                    h('span', { style: { display: isMobile ? 'none' : 'inline-flex', color: 'var(--text3)', flexShrink: 0 } }, h(Icon, { name: 'Users', size: 15 })),
                    h('input', {
                        className: 'finput', value: newMemberName, placeholder: 'Person name — e.g. John', 'aria-label': 'New member name', autoFocus: true,
                        style: Object.assign({}, INPUT, { flex: 1, minWidth: 0, width: 'auto' }),
                        onChange: function (e) { setNewMemberName(e.target.value); },
                        onKeyDown: function (e) { if (e.key === 'Enter') addMember(); }
                    }),
                    h('button', {
                        type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700 }),
                        disabled: !String(newMemberName || '').trim(), 'aria-label': 'Add member', onClick: addMember
                    }, h(Icon, { name: 'Plus', size: 12 }), ' Add'),
                    h('button', {
                        type: 'button', className: 'btn', style: { padding: '6px 8px', flexShrink: 0 }, 'aria-label': 'Close add person',
                        onClick: function () { setShowAddPerson(false); }
                    }, h(Icon, { name: 'X', size: 13 }))),
                h('div', null,
                    h('div', { style: { fontSize: 11, color: 'var(--text3)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: .5, marginBottom: 6 } },
                        'People in this group · ' + group.members.length),
                    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                        group.members.map(function (m) {
                            return h('div', { key: m.id, style: { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', borderRadius: 8, background: 'var(--bg4)' } },
                                h(Avatar, { name: m.name, color: m.color, size: 24 }),
                                h('span', { style: { flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, m.name),
                                h('button', {
                                    type: 'button', className: 'btn', style: { padding: '4px 8px', flexShrink: 0, color: 'var(--red)', display: 'inline-flex', alignItems: 'center', gap: 4 },
                                    'aria-label': 'Remove ' + m.name + ' from group', title: 'Remove ' + m.name + ' from group',
                                    onClick: function () { removeMember(m); }
                                }, h(Icon, { name: 'X', size: 12 }), ' Remove'));
                        })))) : null;

            var seasonFilters = ['Spring', 'Summer', 'Monsoon', 'Autumn', 'Winter'];
            var bgPickerPanel = showBgPicker ? h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 10 }) },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                    h('span', { style: { fontSize: 12, fontWeight: 800, color: 'var(--text2)', marginRight: 2 } }, 'Background'),
                    Chip({ on: bgSeason === 'all', onClick: function () { setBgSeason('all'); } }, 'All'),
                    seasonFilters.map(function (s) {
                        return Chip({ key: s, on: bgSeason === s, onClick: function () { setBgSeason(s); } }, s);
                    }),
                    h('button', {
                        type: 'button', className: 'btn', style: { padding: '6px 8px', marginLeft: 'auto', flexShrink: 0 }, 'aria-label': 'Close background picker',
                        onClick: function () { setShowBgPicker(false); }
                    }, h(Icon, { name: 'X', size: 13 }))),
                h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(150px, 100%), 1fr))', gap: 8 } },
                    GROUP_BACKGROUNDS.filter(function (t) { return bgSeason === 'all' || t.season === bgSeason; }).map(function (t) {
                        var on = t.key === group.backgroundKey;
                        return h('button', {
                            key: t.key, type: 'button', 'aria-pressed': on, 'aria-label': t.label + ' background, ' + t.season, title: t.label + ' · ' + t.season,
                            style: {
                                position: 'relative', height: 58, borderRadius: 11, overflow: 'hidden', padding: 0, cursor: 'pointer', fontFamily: 'inherit',
                                border: on ? '2px solid var(--blue)' : '1px solid var(--border)', backgroundColor: '#232a5e', backgroundImage: t.sky
                            },
                            onClick: function () { patchGroup(Object.assign({}, group, { backgroundKey: t.key })); }
                        },
                            h('svg', { viewBox: '0 0 1200 300', preserveAspectRatio: 'none', 'aria-hidden': 'true', style: { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' } },
                                h('path', { d: BG_SHAPES[t.shape][0], fill: t.far, opacity: '0.75' }),
                                h('path', { d: BG_SHAPES[t.shape][1], fill: t.near })),
                            h('span', { style: { position: 'absolute', left: 8, top: 6, fontSize: 9.5, fontWeight: 600, color: 'rgba(255,255,255,0.88)', textShadow: '0 1px 6px rgba(0,0,0,0.75)' } }, t.season),
                            h('span', { style: { position: 'absolute', left: 8, bottom: 6, fontSize: 11, fontWeight: 700, color: '#fff', textShadow: '0 1px 6px rgba(0,0,0,0.75)' } }, t.label),
                            on ? h('span', {
                                style: {
                                    position: 'absolute', right: 6, top: 6, width: 18, height: 18, borderRadius: '50%',
                                    background: 'var(--blue)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center'
                                }
                            }, h(Icon, { name: 'Check', size: 11 })) : null);
                    }))) : null;

            var sharePanel = showShare ? h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--blue-dim)' }) },
                h('div', { style: { display: 'flex', gap: 11, alignItems: 'center' } },
                    h('img', { src: './daily-icon.png', alt: 'Daily app logo', width: 46, height: 46, style: { borderRadius: 11, flexShrink: 0, background: 'var(--bg4)' } }),
                    h('div', { style: { flex: 1, minWidth: 0 } },
                        h('div', { style: { fontSize: 13.5, fontWeight: 800 } }, 'Invite to “' + group.name + '”'),
                        h('div', { style: { fontSize: 11.5, color: 'var(--text3)', lineHeight: 1.5, marginTop: 1 } },
                            'Send the link — they preview the group (wallpaper, members, expenses) and tap Join. No sign-up needed.')),
                    h('button', {
                        type: 'button', className: 'btn', style: { padding: '6px 8px', flexShrink: 0 }, 'aria-label': 'Close share panel',
                        onClick: function () { setShowShare(false); }
                    }, h(Icon, { name: 'X', size: 13 }))),
                h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 } },
                    h(Icon, { name: 'Hash', size: 12 }),
                    h('span', { style: { fontWeight: 700 } }, 'Group ID'),
                    group.roomId
                        ? h('code', { style: { background: 'var(--bg4)', borderRadius: 6, padding: '2px 7px', letterSpacing: .6 } }, group.roomId)
                        : h('span', { style: { color: 'var(--text3)' } }, 'not created yet'),
                    group.roomId
                        ? h('button', {
                            type: 'button', className: 'btn', style: BTN_SM,
                            onClick: function () { copyText(group.roomId).then(function () { toast('Group ID copied.', 'success'); }).catch(function () { toast('Copy failed.', 'error'); }); }
                        }, h(Icon, { name: 'Copy', size: 11 }), ' Copy ID')
                        : h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { ensureRoomId(group); } }, 'Create ID'),
                    h('span', { style: { color: 'var(--text3)', fontSize: 11 } }, 'Anyone with this ID can open and edit the group.')),
                !group.roomId ? h('div', { style: Object.assign({}, HINT, { color: 'var(--amber)' }) },
                    'Create the Group ID first — then people who join are added to this same group instead of a private copy.') : null,
                h('div', null,
                    h('label', { style: LABEL }, 'Your name (on the invite)'),
                    h('input', {
                        className: 'finput', value: inviterName, placeholder: 'e.g. Shubham', 'aria-label': 'Your name for the invite',
                        style: INPUT, onChange: function (e) { setInviterName(e.target.value); }
                    })),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    h('button', {
                        type: 'button', className: 'btn primary',
                        style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }),
                        'aria-label': 'Copy share link', title: 'Copy a link people can open to preview and join',
                        disabled: !shareUrl,
                        onClick: function () {
                            var snapshotOnly = !group.roomId;
                            copyText(shareUrl).then(function () {
                                toast(snapshotOnly
                                    ? 'Snapshot link copied — joins will NOT update this group. Create a Group ID first.'
                                    : 'Share link copied — anyone opening it can join this group 🔗',
                                    snapshotOnly ? 'info' : 'success');
                            }).catch(function () { toast('Copy failed — use Share… instead.', 'error'); });
                        }
                    }, h(Icon, { name: 'Link', size: 12 }), group.roomId ? ' Copy link' : ' Copy snapshot link'),
                    h('button', {
                        type: 'button', className: 'btn',
                        style: BTN_SM,
                        'aria-label': 'Share invite', onClick: function () {
                            if (!group.roomId) toast('Snapshot invite: joins will not update this group until a Group ID exists.', 'info');
                            shareGroupInvite(inviteText, 'Join “' + group.name + '” on Daily');
                        }
                    }, h(Icon, { name: 'Share2', size: 12 }), ' Share…'))) : null;

            return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0 } },
                h('button', {
                    type: 'button', className: 'btn',
                    style: Object.assign({}, BTN_SM, { alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 5 }),
                    'aria-label': 'Back to all groups',
                    onClick: function () { setSelectedId(null); setForm(null); setSettleDraft(null); setShowGroupMenu(false); }
                }, h(Icon, { name: 'ArrowLeft', size: 13 }), ' Groups'),
                hero,
                addPersonPanel,
                bgPickerPanel,
                sharePanel,
                renderBalanceStrip(),
                renderPaymentsList(),
                renderSettlementForm(),
                renderExpensesTab());
        }

        function renderAccountCard() {
            return h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 8, borderColor: accountId ? 'var(--border)' : 'var(--amber)' }) },
                h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                    h(Icon, { name: accountId ? 'UserRound' : 'TriangleAlert', size: 14 }),
                    h('span', { style: { fontSize: 12.5, fontWeight: 700 } },
                        accountId
                            ? (props.personalSession && props.personalSession.user ? props.personalSession.user.name
                                : props.orgSession && props.orgSession.user ? props.orgSession.user.name
                                    : props.guestSession ? props.guestSession.name : 'Signed in')
                            : 'Not signed in'),
                    h('span', { style: { fontSize: 11.5, color: 'var(--text3)', flex: '1 1 200px', lineHeight: 1.5 } },
                        accountId
                            ? 'Groups you create are saved to your account and listed here.'
                            : 'Groups live under their group ID. Remember it — it is the only way to reopen a group.')),
                !accountId ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    h('input', {
                        className: 'finput', value: guestNameDraft, placeholder: 'Your name (one step, no email)', 'aria-label': 'Your name to sign in',
                        style: Object.assign({}, INPUT, { flex: isMobile ? '1 1 100%' : '1 1 180px', width: 'auto' }),
                        onChange: function (e) { setGuestNameDraft(e.target.value); },
                        onKeyDown: function (e) { if (e.key === 'Enter') signInGuest(); }
                    }),
                    h('button', { type: 'button', className: 'btn primary', style: BTN_SM, disabled: !String(guestNameDraft || '').trim(), onClick: signInGuest },
                        h(Icon, { name: 'UserRound', size: 12 }), ' Sign in')) : null,
                !props.personalSession && !props.orgSession && props.onOpenAccount
                    ? h('button', {
                        type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { alignSelf: 'flex-start' }),
                        onClick: props.onOpenAccount
                    }, h(Icon, { name: 'KeyRound', size: 12 }), ' Sign in with email')
                    : null,
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    h('input', {
                        className: 'finput', value: roomInput, placeholder: 'Open by group ID — e.g. AB3K7M2Q', 'aria-label': 'Group ID',
                        style: Object.assign({}, INPUT, { flex: isMobile ? '1 1 100%' : '1 1 180px', width: 'auto' }),
                        onChange: function (e) { setRoomInput(e.target.value.toUpperCase()); },
                        onKeyDown: function (e) { if (e.key === 'Enter') openByRoomId(); }
                    }),
                    h('button', { type: 'button', className: 'btn', style: BTN_SM, disabled: roomBusy || !String(roomInput || '').trim(), onClick: openByRoomId },
                        h(Icon, { name: 'ArrowRight', size: 12 }), roomBusy ? ' Opening…' : ' Open')));
        }

        function renderGroupsHome() {
            return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0 } },
                renderAccountCard(),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                    h('span', { style: { fontSize: 12.5, color: 'var(--text3)', flex: '1 1 220px', lineHeight: 1.5 } },
                        'Trips, flatmates, dinners — add who paid, choose who it splits between, and Daily nets it into the fewest “who pays whom” payments.'),
                    h('button', {
                        type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: isMobile ? 'center' : undefined, gap: 5, flex: isMobile ? '1 1 100%' : undefined, minHeight: isMobile ? 40 : undefined }),
                        'aria-label': 'Create a new split group', onClick: function () { setShowNewGroup(!showNewGroup); }
                    }, h(Icon, { name: 'Plus', size: 13 }), ' New group'),
                    h('label', { className: 'btn', style: Object.assign({}, BTN_SM, { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }) },
                        h(Icon, { name: 'Upload', size: 12 }), ' Import group',
                        h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Import splitwise group JSON', style: { display: 'none' }, onChange: function (e) { importGroup(e.target.files && e.target.files[0]); e.target.value = ''; } }))),
                showNewGroup ? h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 10 }) },
                    h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                        h('div', { style: { flex: '1 1 200px' } },
                            h('label', { style: LABEL }, 'Group name *'),
                            h('input', { className: 'finput', value: newName, placeholder: 'e.g. Goa Trip, Flat 402', 'aria-label': 'Group name', style: INPUT, autoFocus: true, onChange: function (e) { setNewName(e.target.value); } })),
                        h('div', { style: { flex: '2 1 260px' } },
                            h('label', { style: LABEL }, 'People *'),
                            h('input', {
                                className: 'finput', value: newMembers, placeholder: 'Shubham, John', 'aria-label': 'Group members, comma separated', style: INPUT,
                                onChange: function (e) { setNewMembers(e.target.value); },
                                onKeyDown: function (e) { if (e.key === 'Enter') createGroup(); }
                            }))),
                    newMembers.trim() ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                        newMembers.split(',').map(function (s) { return s.trim(); }).filter(Boolean).map(function (name, i) {
                            return h('span', { key: name + '-' + i, style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text2)' } },
                                h(Avatar, { name: name, color: MEMBER_COLORS[i % MEMBER_COLORS.length], size: 22 }), name);
                        })) : null,
                    h('div', { style: Object.assign({}, HINT, { display: 'flex', alignItems: 'center', gap: 6 }) },
                        h(Icon, { name: 'Users', size: 13 }), 'At least 2 people. After creating it, share the group ID so others can open and add to the same group.'),
                    h('div', { style: { display: 'flex', gap: 6, justifyContent: 'flex-end' } },
                        h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: function () { setShowNewGroup(false); } }, 'Cancel'),
                        h('button', {
                            type: 'button', className: 'btn primary', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }),
                            'aria-label': 'Create group', onClick: createGroup
                        }, h(Icon, { name: 'Check', size: 12 }), ' Create group'))) : null,
                groups.length === 0 && !showNewGroup
                    ? h('div', { style: { textAlign: 'center', padding: '34px 14px', color: 'var(--text3)' } },
                        h('div', { style: { display: 'flex', justifyContent: 'center', gap: 10, marginBottom: 12 } },
                            h(IconTile, { Icon: Icon, icon: 'Bike', tone: '#60a5fa', size: 46 }),
                            h(IconTile, { Icon: Icon, icon: 'Coffee', tone: '#fb923c', size: 46 }),
                            h(IconTile, { Icon: Icon, icon: 'Tent', tone: '#a78bfa', size: 46 })),
                        h('div', { style: { fontSize: 14, fontWeight: 600, color: 'var(--text2)' } }, 'No trip groups yet'),
                        h('div', { style: { fontSize: 12.5, marginTop: 5, lineHeight: 1.6 } }, 'Create “Goa Trip” with your friends, then add expenses like “Shubham paid ₹100 for bike” — Daily shows exactly who pays whom.'))
                    : h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: 12, alignItems: 'start' } },
                        groups.map(renderGroupCard)));
        }

        var body = h('div', { className: 'splitwise-body', style: { padding: isMobile ? '10px 10px 20px' : '12px 14px', overflowY: 'auto', overflowX: 'hidden', flex: 1, minHeight: 0 } },
            group ? renderGroupDetail() : renderGroupsHome());
        return h(Panel, { title: 'Splitwise', icon: 'ArrowRightLeft', onClose: onClose, initW: 980, initH: 720, storageKey: 'personalsplit' }, body);
    }

    /* ══════════════════════════════════════════════════════════
       CONVERSION — pure helpers (dimension / size / rotate math,
       PDF text grouping, minimal DOCX/XLSX builders). The heavy
       lifting runs in the browser with pdf.js + pdf-lib + JSZip,
       lazy-loaded from CDNs exactly like the PDF Editor — files
       never leave the device.
       ══════════════════════════════════════════════════════════ */

    var CONVERSION_FORMATS = [
        { key: 'pdf', label: 'PDF' },
        { key: 'jpg', label: 'JPG' },
        { key: 'png', label: 'PNG' },
        { key: 'webp', label: 'WebP' },
        { key: 'docx', label: 'Word' },
        { key: 'xlsx', label: 'Excel' },
        { key: 'txt', label: 'Text' },
        { key: 'csv', label: 'CSV' },
        { key: 'md', label: 'Markdown' },
        { key: 'html', label: 'HTML' }
    ];
    var CONVERSION_OFFICE_EXTS = /\.(docx|xlsx|pptx|odt|ods|odp|txt|md|html|htm|csv)$/;
    var CONVERSION_PAPER_MM = { A4: [210, 297], A5: [148, 210], A6: [105, 148], LETTER: [215.9, 279.4], LEGAL: [215.9, 355.6] };
    var CONVERSION_WIDTH_PRESETS = { W800: 800, W1240: 1240, W2480: 2480 };
    var CONVERSION_QUALITY_JPEG = { 1: 95, 2: 90, 3: 85, 4: 80, 5: 72, 6: 64, 7: 55, 8: 46, 9: 38 };
    var CONVERSION_QUALITY_DPI = { 1: 300, 2: 250, 3: 200, 4: 175, 5: 150, 6: 125, 7: 100, 8: 85, 9: 72 };

    function conversionKindOf(name, type) {
        var ext = ('.' + String(name || '').split('.').pop()).toLowerCase();
        if (ext === '.pdf' || type === 'application/pdf') return 'pdf';
        if (/\.(jpe?g|png|webp|bmp|gif|tiff?)$/.test(ext) || String(type || '').indexOf('image/') === 0) return 'image';
        if (CONVERSION_OFFICE_EXTS.test(ext) || /\.(docx|xlsx|pptx|odt|ods|odp)$/.test(ext)) return 'office';
        if (/\.(doc|xls|ppt|rtf)$/.test(ext)) return 'office';
        return 'other';
    }
    function conversionTargetsFor(kind) {
        if (kind === 'pdf') return CONVERSION_FORMATS.map(function (f) { return f.key; }).concat(['extract']);
        /* images: picture formats plus OCR text outputs (Tesseract runs on-device) */
        if (kind === 'image') return ['pdf', 'jpg', 'png', 'webp', 'txt', 'docx', 'xlsx', 'csv', 'md', 'html'];
        if (kind === 'office') return ['pdf'];
        return [];
    }
    function conversionToPt(value, unit) {
        var v = Number(value) || 0;
        if (unit === 'mm') return v / 25.4 * 72;
        if (unit === 'inch') return v * 72;
        return v / 96 * 72; /* px at 96dpi */
    }
    function conversionToPx(value, unit) {
        var v = Number(value) || 0;
        if (unit === 'mm') return v / 25.4 * 150; /* paper presets render at 150dpi for images */
        if (unit === 'inch') return v * 150;
        return v;
    }
    function conversionFitScale(sw, sh, dw, dh, fit) {
        if (!sw || !sh) return [1, 1];
        if (fit === 'stretch') return [dw / sw, dh / sh];
        var s = fit === 'fill' ? Math.max(dw / sw, dh / sh) : Math.min(dw / sw, dh / sh);
        return [s, s];
    }
    function resolveConversionPagePt(o, sw, sh) {
        if (!o || o.dimMode === 'same') return [sw, sh];
        if (o.dimMode === 'preset') {
            if (CONVERSION_PAPER_MM[o.preset]) {
                var m = CONVERSION_PAPER_MM[o.preset];
                return [conversionToPt(m[0], 'mm'), conversionToPt(m[1], 'mm')];
            }
            if (CONVERSION_WIDTH_PRESETS[o.preset]) {
                var tw = conversionToPt(CONVERSION_WIDTH_PRESETS[o.preset], 'px');
                return [tw, tw * sh / Math.max(sw, 1)];
            }
            return [sw, sh];
        }
        var w = o.w ? conversionToPt(o.w, o.unit) : null;
        var hgt = o.h ? conversionToPt(o.h, o.unit) : null;
        if (o.lockRatio) {
            if (w && !hgt) hgt = w * sh / Math.max(sw, 1);
            else if (hgt && !w) w = hgt * sw / Math.max(sh, 1);
        }
        return [w || sw, hgt || sh];
    }
    function resolveConversionImagePx(o, sw, sh) {
        if (!o || o.dimMode === 'same') return [sw, sh];
        if (o.dimMode === 'preset') {
            if (CONVERSION_WIDTH_PRESETS[o.preset]) {
                var tw = CONVERSION_WIDTH_PRESETS[o.preset];
                return [tw, Math.max(1, Math.round(tw * sh / Math.max(sw, 1)))];
            }
            if (CONVERSION_PAPER_MM[o.preset]) {
                var m = CONVERSION_PAPER_MM[o.preset];
                return [Math.max(1, Math.round(conversionToPx(m[0], 'mm'))), Math.max(1, Math.round(conversionToPx(m[1], 'mm')))];
            }
            return [sw, sh];
        }
        var w = o.w ? conversionToPx(o.w, o.unit) : null;
        var hgt = o.h ? conversionToPx(o.h, o.unit) : null;
        if (o.lockRatio) {
            if (w && !hgt) hgt = w * sh / Math.max(sw, 1);
            else if (hgt && !w) w = hgt * sw / Math.max(sh, 1);
        }
        return [Math.max(1, Math.round(w || sw)), Math.max(1, Math.round(hgt || sh))];
    }
    function formatConversionBytes(n) {
        n = Number(n) || 0;
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        return (n / 1048576).toFixed(2) + ' MB';
    }
    function conversionQualityLabel(level) {
        return { 1: '1 — Best quality', 2: '2 — Excellent', 3: '3 — Very good', 4: '4 — Good', 5: '5 — Balanced', 6: '6 — Smaller', 7: '7 — Small', 8: '8 — Very small', 9: '9 — Smallest file' }[level] || ('Level ' + level);
    }
    function xmlEscape(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    }
    function conversionColumnLetter(n) {
        var out = '';
        while (n > 0) { var r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
        return out || 'A';
    }
    /* Group pdf.js text items ({str,x,y,width,hasEOL}) into lines/cells. */
    function pdfTextLines(items) {
        var lines = [], cur = null, prev = null;
        (items || []).forEach(function (it) {
            if (!it || !String(it.str || '').trim()) return;
            if (!cur || cur.hasEOL || Math.abs(it.y - cur.y) > 3) {
                cur = { y: it.y, text: '', cells: [], lastText: '', lastEnd: null };
                lines.push(cur);
            }
            if (cur.lastEnd != null && it.x - cur.lastEnd > 14 && cur.lastText) {
                cur.cells.push(cur.lastText);
                cur.lastText = '';
            }
            cur.lastText = (cur.lastText ? cur.lastText + ' ' : '') + it.str;
            cur.lastEnd = it.x + (Number(it.width) || 0);
            cur.text = (cur.text ? cur.text + ' ' : '') + it.str;
            prev = it;
            cur.hasEOL = !!it.hasEOL;
            if (cur.hasEOL) cur = null;
        });
        return lines.filter(function (l) { return l.text.trim(); }).map(function (l) {
            var cells = l.cells.slice();
            if (l.lastText) cells.push(l.lastText);
            return { text: l.text.replace(/\s+/g, ' ').trim(), cells: cells.length > 1 ? cells : [l.text.replace(/\s+/g, ' ').trim()] };
        });
    }
    function docxDocumentXml(pagesLines) {
        var body = (pagesLines || []).map(function (lines, pi) {
            var out = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Page ' + (pi + 1) + '</w:t></w:r></w:p>';
            (lines || []).forEach(function (line) {
                out += '<w:p><w:r><w:t xml:space="preserve">' + xmlEscape(line.text || line) + '</w:t></w:r></w:p>';
            });
            return out;
        }).join('');
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body +
            '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>';
    }
    var CONVERSION_DOCX_PACKAGE = {
        contentTypes: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        rels: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    };
    function xlsxSheetXml(rows) {
        var body = (rows || []).map(function (row, ri) {
            var cells = (row || []).map(function (val, ci) {
                return '<c r="' + conversionColumnLetter(ci + 1) + (ri + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(val) + '</t></is></c>';
            }).join('');
            return '<row r="' + (ri + 1) + '">' + cells + '</row>';
        }).join('');
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + body + '</sheetData></worksheet>';
    }
    function xlsxWorkbookXml(sheetNames) {
        var sheets = (sheetNames || []).map(function (name, i) {
            return '<sheet name="' + xmlEscape(name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
        }).join('');
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets + '</sheets></workbook>';
    }
    function xlsxWorkbookRelsXml(count) {
        var rels = '';
        for (var i = 1; i <= count; i++) {
            rels += '<Relationship Id="rId' + i + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + i + '.xml"/>';
        }
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels + '</Relationships>';
    }
    function xlsxContentTypesXml(count) {
        var out = '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>';
        for (var i = 1; i <= count; i++) {
            out += '<Override PartName="/xl/worksheets/sheet' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        }
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + out + '</Types>';
    }

    /* ── Same-quality JPEG estimation (reads the DQT segment and finds the
       IJG quality whose scaled quantization table matches best) ── */
    var JPEG_Q_TABLE = [
        16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55,
        14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
        18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
        49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99
    ];
    function estimateJpegQuality(bytes) {
        if (!bytes || bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) return null;
        var table = null, i = 2;
        while (i + 3 < bytes.length) {
            if (bytes[i] !== 0xFF) { i++; continue; }
            var marker = bytes[i + 1];
            if (marker === 0xDA) break; /* SOS: quantization tables are before this */
            var len = (bytes[i + 2] << 8) | bytes[i + 3];
            if (len < 2) break;
            if (marker === 0xDB) { /* DQT */
                var p = i + 4, end = i + 2 + len;
                while (p < end) {
                    var pq = bytes[p] >> 4, tq = bytes[p] & 15;
                    p++;
                    if (pq === 0) { if (tq === 0 && !table) table = Array.prototype.slice.call(bytes.slice(p, p + 64)); p += 64; }
                    else { if (tq === 0 && !table) { var t = []; for (var k = 0; k < 64; k++) t.push((bytes[p + 2 * k] << 8) | bytes[p + 2 * k + 1]); table = t; } p += 128; }
                }
            }
            i += 2 + len;
        }
        if (!table || table.length < 64) return null;
        var zig = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
        var stored = [];
        for (var z = 0; z < 64; z++) stored[zig[z]] = table[z];
        var bestQ = 95, bestErr = Infinity;
        for (var q = 1; q <= 100; q++) {
            var scale = q < 50 ? 5000 / q : 200 - q * 2;
            var err = 0;
            for (var n = 0; n < 64; n++) {
                var v = Math.floor((JPEG_Q_TABLE[n] * scale + 50) / 100);
                if (v < 1) v = 1;
                var d = v - stored[n];
                err += d * d;
                if (err >= bestErr) break;
            }
            if (err < bestErr) { bestErr = err; bestQ = q; }
        }
        return bestQ;
    }
    function isJpegBytes(bytes) { return !!bytes && bytes.length > 2 && bytes[0] === 0xFF && bytes[1] === 0xD8; }
    function linesFromPlainText(text) {
        return String(text || '').split(/\r?\n/).map(function (line) {
            var t = line.trim();
            return { text: t, cells: t ? t.split(/\t| {2,}/).map(function (c) { return c.trim(); }).filter(Boolean) : [] };
        }).filter(function (l) { return l.text; });
    }
    function csvFromPages(pagesLines) {
        function cell(v) {
            var s = String(v == null ? '' : v);
            return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }
        return (pagesLines || []).map(function (lines) {
            return lines.map(function (l) { return (l.cells && l.cells.length ? l.cells : [l.text]).map(cell).join(','); }).join('\n');
        }).join('\n\n');
    }
    function markdownFromPages(pagesLines) {
        function esc(s) { return String(s == null ? '' : s).replace(/\|/g, '\\|'); }
        return (pagesLines || []).map(function (lines, pi) {
            var out = ['## Page ' + (pi + 1), ''];
            var i = 0;
            while (i < lines.length) {
                var line = lines[i];
                if (line.cells && line.cells.length > 1) {
                    var rows = [];
                    var cols = line.cells.length;
                    while (i < lines.length && lines[i].cells && lines[i].cells.length === cols) { rows.push(lines[i].cells); i++; }
                    if (rows.length > 1) {
                        out.push('| ' + rows[0].map(esc).join(' | ') + ' |');
                        out.push('| ' + rows[0].map(function () { return '---'; }).join(' | ') + ' |');
                        rows.slice(1).forEach(function (r) { out.push('| ' + r.map(esc).join(' | ') + ' |'); });
                    } else {
                        out.push(rows[0].map(esc).join(' · '));
                    }
                    out.push('');
                } else {
                    var para = [];
                    while (i < lines.length && !(lines[i].cells && lines[i].cells.length > 1)) { para.push(lines[i].text); i++; }
                    out.push(para.join(' '), '');
                }
            }
            return out.join('\n');
        }).join('\n');
    }
    function htmlFromPages(pagesLines) {
        return (pagesLines || []).map(function (lines, pi) {
            var out = ['<h2>Page ' + (pi + 1) + '</h2>'];
            var i = 0;
            while (i < lines.length) {
                var line = lines[i];
                if (line.cells && line.cells.length > 1) {
                    var rows = [], cols = line.cells.length;
                    while (i < lines.length && lines[i].cells && lines[i].cells.length === cols) { rows.push(lines[i].cells); i++; }
                    out.push('<table>' + rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + xmlEscape(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>');
                } else {
                    out.push('<p>' + xmlEscape(line.text) + '</p>');
                    i++;
                }
            }
            return out.join('\n');
        }).join('\n');
    }
    function paginateLines(lines, perPage) {
        perPage = Math.max(1, perPage || 40);
        var pages = [], cur = [];
        (lines || []).forEach(function (line) {
            if (cur.length >= perPage) { pages.push(cur); cur = []; }
            cur.push(line);
        });
        if (cur.length || !pages.length) pages.push(cur);
        return pages;
    }
    function xmlDecodeEntities(s) {
        return String(s == null ? '' : s)
            .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { try { return String.fromCharCode(parseInt(h, 16)); } catch (e) { return ''; } })
            .replace(/&#(\d+);/g, function (_, d) { try { return String.fromCharCode(parseInt(d, 10)); } catch (e) { return ''; } })
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }
    function xmlTextOf(fragment) {
        return xmlDecodeEntities(String(fragment || '').replace(/<[^>]+>/g, ''));
    }
    function officeDocxLines(xml) {
        var lines = [], re = /<w:p[\s\S]*?<\/w:p>/g, m;
        while ((m = re.exec(String(xml || '')))) {
            var text = '';
            var tre = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g, tm;
            while ((tm = tre.exec(m[0]))) text += tm[1];
            text = xmlDecodeEntities(text).trim();
            if (text) lines.push(text);
        }
        return lines;
    }
    function officeSharedStrings(xml) {
        var out = [], re = /<si[\s>][\s\S]*?<\/si>/g, m;
        while ((m = re.exec(String(xml || '')))) out.push(xmlTextOf(m[0]));
        return out;
    }
    function columnRefIndex(ref) {
        var letters = String(ref || '').match(/^[A-Z]+/);
        if (!letters) return 0;
        var n = 0, s = letters[0];
        for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
        return n - 1;
    }
    function officeXlsxRows(sheetXml, shared) {
        var rows = [], rowRe = /<row[\s\S]*?<\/row>/g, rm;
        while ((rm = rowRe.exec(String(sheetXml || '')))) {
            var cells = [], cellRe = /<c\s+([^>]*)>([\s\S]*?)<\/c>/g, cm;
            while ((cm = cellRe.exec(rm[0]))) {
                var attrs = cm[1], inner = cm[2];
                var refM = attrs.match(/r="([A-Z]+\d+)"/);
                var idx = refM ? columnRefIndex(refM[1]) : cells.length;
                var val = '';
                if (/t="s"/.test(attrs)) {
                    var vm = inner.match(/<v>([\s\S]*?)<\/v>/);
                    val = vm ? (shared[parseInt(vm[1], 10)] || '') : '';
                } else if (/t="inlineStr"/.test(attrs) || /<is>/.test(inner)) {
                    val = xmlTextOf(inner);
                } else {
                    var vm2 = inner.match(/<v>([\s\S]*?)<\/v>/);
                    val = vm2 ? xmlDecodeEntities(vm2[1]) : xmlTextOf(inner);
                }
                cells[idx] = String(val == null ? '' : val).trim();
            }
            while (cells.length && !cells[cells.length - 1]) cells.pop();
            if (cells.some(function (c) { return c; })) rows.push(cells.join('  '));
        }
        return rows;
    }
    function officePptxLines(slideXml) {
        var lines = [], re = /<a:p[\s\S]*?<\/a:p>/g, m;
        while ((m = re.exec(String(slideXml || '')))) {
            var text = '', tre = /<a:t[^>]*>([\s\S]*?)<\/a:t>/g, tm;
            while ((tm = tre.exec(m[0]))) text += tm[1];
            text = xmlDecodeEntities(text).trim();
            if (text) lines.push(text);
        }
        return lines;
    }
    function officeOdtLines(contentXml) {
        var lines = [], re = /<text:(?:p|h)[\s\S]*?<\/text:(?:p|h)>/g, m;
        while ((m = re.exec(String(contentXml || '')))) {
            var text = xmlTextOf(m[0]).replace(/\s+/g, ' ').trim();
            if (text) lines.push(text);
        }
        return lines;
    }
    function officeOdsRows(contentXml) {
        var rows = [], rowRe = /<table:table-row[\s\S]*?<\/table:table-row>/g, rm;
        while ((rm = rowRe.exec(String(contentXml || '')))) {
            var cells = [], cellRe = /<table:table-cell[\s\S]*?<\/table:table-cell>/g, cm;
            while ((cm = cellRe.exec(rm[0]))) {
                var spanM = cm[0].match(/number-columns-repeated="(\d+)"/);
                var val = xmlTextOf(cm[0]).replace(/\s+/g, ' ').trim();
                cells.push(val);
                var rep = spanM ? Math.min(parseInt(spanM[1], 10) - 1, 40) : 0;
                for (var k = 0; k < rep; k++) cells.push('');
            }
            while (cells.length && !cells[cells.length - 1]) cells.pop();
            if (cells.some(function (c) { return c; })) rows.push(cells.join('  '));
        }
        return rows.length ? rows : officeOdtLines(contentXml);
    }

    /* ── Browser engine: pdf.js render + canvas + pdf-lib + JSZip ── */
    var conversionScriptCache = {};
    function loadConversionScript(name, url) {
        if (window[name]) return Promise.resolve(window[name]);
        if (!conversionScriptCache[name]) {
            conversionScriptCache[name] = new Promise(function (resolve, reject) {
                var s = document.createElement('script');
                s.src = url;
                s.onload = function () { window[name] ? resolve(window[name]) : reject(new Error(name + ' could not initialize.')); };
                s.onerror = function () { reject(new Error(name + ' could not be downloaded. Check your connection and retry.')); };
                document.head.appendChild(s);
            }).catch(function (e) { delete conversionScriptCache[name]; throw e; });
        }
        return conversionScriptCache[name];
    }
    function loadConversionDeps() {
        return Promise.all([
            loadConversionScript('pdfjsLib', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'),
            loadConversionScript('PDFLib', 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js'),
            loadConversionScript('JSZip', 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js')
        ]).then(function () {
            if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        });
    }
    function conversionCanvas(w, hgt) {
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hgt));
        return c;
    }
    function canvasToBlobPromise(canvas, type, quality) {
        return new Promise(function (resolve, reject) {
            canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('Could not encode the image.')); }, type, quality);
        });
    }
    function rotateConversionCanvas(src, deg) {
        deg = ((Number(deg) || 0) % 360 + 360) % 360;
        if (!deg) return src;
        var out = conversionCanvas(deg === 180 ? src.width : src.height, deg === 180 ? src.height : src.width);
        var ctx = out.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, out.height);
        if (deg === 90) { ctx.translate(src.height, 0); ctx.rotate(Math.PI / 2); }
        else if (deg === 180) { ctx.translate(src.width, src.height); ctx.rotate(Math.PI); }
        else { ctx.translate(0, src.width); ctx.rotate(-Math.PI / 2); }
        ctx.drawImage(src, 0, 0);
        return out;
    }
    function fitConversionCanvas(src, tw, th, fit) {
        tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
        if (src.width === tw && src.height === th && fit === 'stretch') return src;
        var out = conversionCanvas(tw, th);
        var ctx = out.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, tw, th);
        var sc = conversionFitScale(src.width, src.height, tw, th, fit || 'fit');
        var nw = Math.max(1, Math.round(src.width * sc[0])), nh = Math.max(1, Math.round(src.height * sc[1]));
        if (fit === 'fill') {
            var tmp = conversionCanvas(nw, nh);
            tmp.getContext('2d').drawImage(src, 0, 0, nw, nh);
            ctx.drawImage(tmp, -Math.round((nw - tw) / 2), -Math.round((nh - th) / 2));
        } else {
            ctx.drawImage(src, Math.round((tw - nw) / 2), Math.round((th - nh) / 2), nw, nh);
        }
        return out;
    }
    function scaleConversionCanvas(src, factor) {
        if (factor >= 1) return src;
        var out = conversionCanvas(src.width * factor, src.height * factor);
        out.getContext('2d').drawImage(src, 0, 0, out.width, out.height);
        return out;
    }
    function encodeUnderTarget(canvas, targetBytes, mime, startQuality) {
        var q = startQuality || 88;
        function attempt(cv) {
            var lo = 10, hi = q, best = null;
            function step() {
                if (lo > hi) return Promise.resolve(best);
                var mid = Math.round((lo + hi) / 2);
                return canvasToBlobPromise(cv, mime, mid / 100).then(function (b) {
                    if (b.type && mime === 'image/webp' && b.type !== 'image/webp') { best = { blob: b, quality: mid, fallbackPng: true }; lo = mid + 1; return step(); }
                    if (!targetBytes || b.size <= targetBytes) { best = { blob: b, quality: mid }; lo = mid + 1; }
                    else hi = mid - 1;
                    return step();
                });
            }
            return step();
        }
        function loop(cv, scale) {
            return attempt(cv).then(function (r) {
                if (r) return { blob: r.blob, quality: r.quality, scale: scale, fallbackPng: !!r.fallbackPng };
                if (scale <= 0.3) return canvasToBlobPromise(cv, mime, 0.10).then(function (b) { return { blob: b, quality: 10, scale: scale, fallbackPng: b.type === 'image/png' }; });
                var ns = Math.max(0.3, scale * 0.75);
                return loop(scaleConversionCanvas(canvas, ns), ns);
            });
        }
        return loop(canvas, 1);
    }
    /* sameQ: estimated original JPEG quality (1-100) for 'same' mode, or null */
    function encodeConvertedCanvas(canvas, fmt, o, budgetBytes, sameQ) {
        if (fmt === 'jpg' || fmt === 'webp') {
            var mime = fmt === 'jpg' ? 'image/jpeg' : 'image/webp';
            var label = fmt === 'jpg' ? 'JPEG' : 'WebP';
            if (o.compressMode === 'target' && budgetBytes) {
                return encodeUnderTarget(canvas, budgetBytes, mime, 88).then(function (r) {
                    var fb = r.blob.type && mime === 'image/webp' && r.blob.type !== 'image/webp';
                    return { blob: r.blob, format: fb ? 'png' : fmt, detail: (fb ? 'WebP unsupported in this browser — saved PNG. ' : '') + label + ' quality ' + r.quality + (r.scale < 1 ? ', scaled ' + Math.round(r.scale * 100) + '%' : '') };
                });
            }
            var jq = o.compressMode === 'same' ? (sameQ || 95)
                : o.compressMode === 'quality' ? (CONVERSION_QUALITY_JPEG[o.qualityLevel] || 72) : 88;
            return canvasToBlobPromise(canvas, mime, jq / 100).then(function (b) {
                var fb2 = mime === 'image/webp' && b.type && b.type !== 'image/webp';
                var pre = o.compressMode === 'same' ? 'Same quality — ' : '';
                return { blob: b, format: fb2 ? 'png' : fmt, detail: pre + (fb2 ? 'WebP unsupported in this browser — saved lossless PNG' : label + ' quality ' + jq + (o.compressMode === 'same' && sameQ ? ' (from original)' : '')) };
            });
        }
        /* png: lossless; target/quality only shrink by downscaling */
        var work = canvas;
        if (o.compressMode === 'quality' && o.qualityLevel >= 6) work = scaleConversionCanvas(canvas, Math.pow(0.85, o.qualityLevel - 5));
        return canvasToBlobPromise(work, 'image/png').then(function (b) {
            if (o.compressMode !== 'target' || !budgetBytes || b.size <= budgetBytes) return { blob: b, format: 'png', detail: o.compressMode === 'same' ? 'Same quality — PNG lossless' : 'PNG lossless' };
            var scale = 0.85, cur = work;
            function step() {
                if (scale < 0.3) return { blob: b, format: 'png', detail: 'PNG lossless (target not reached — use JPG or WebP for strict KB limits)' };
                cur = scaleConversionCanvas(work, scale);
                return canvasToBlobPromise(cur, 'image/png').then(function (nb) {
                    if (nb.size <= budgetBytes) return { blob: nb, format: 'png', detail: 'PNG scaled ' + Math.round(scale * 100) + '% to reach target size' };
                    scale *= 0.8; b = nb; return step();
                });
            }
            return step();
        });
    }
    function loadImageCanvas(file) {
        function fromBitmap(bm) {
            var c = conversionCanvas(bm.width, bm.height);
            c.getContext('2d').drawImage(bm, 0, 0);
            return c;
        }
        if (typeof createImageBitmap === 'function') {
            return createImageBitmap(file, { imageOrientation: 'from-image' }).then(fromBitmap).catch(function () {
                return createImageBitmap(file).then(fromBitmap);
            });
        }
        return new Promise(function (resolve, reject) {
            var url = URL.createObjectURL(file), img = new Image();
            img.onload = function () {
                var c = conversionCanvas(img.naturalWidth, img.naturalHeight);
                c.getContext('2d').drawImage(img, 0, 0);
                URL.revokeObjectURL(url); resolve(c);
            };
            img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read image: ' + file.name)); };
            img.src = url;
        });
    }
    function renderPdfPageCanvas(page, dpi) {
        var physical = page.getViewport({ scale: 1 });
        var scale = dpi / 72;
        var maxScale = Math.min(16384 / Math.max(physical.width, physical.height), Math.sqrt(12000000 / Math.max(1, physical.width * physical.height)));
        scale = Math.min(scale, maxScale);
        var viewport = page.getViewport({ scale: scale });
        var canvas = conversionCanvas(viewport.width, viewport.height);
        return page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport, intent: 'print', background: '#ffffff' }).promise.then(function () { return canvas; });
    }
    function conversionStem(name) {
        return String(name || 'file').replace(/\.[^.]*$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'file';
    }
    /* OCR one canvas with Tesseract (already used by Daily's OCR tools).
       state.worker is created lazily and reused across pages. */
    async function ocrCanvasText(canvas, state) {
        await loadConversionScript('Tesseract', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
        if (!state.worker) state.worker = await window.Tesseract.createWorker('eng');
        var result = await state.worker.recognize(canvas);
        return (result && result.data && result.data.text) || '';
    }
    async function stopOcr(state) {
        if (state && state.worker) { try { await state.worker.terminate(); } catch (e) { } state.worker = null; }
    }
    /* Lossless PDF page transform (keeps text/vector/images): rotate, then
       scale+translate the existing content stream into the new page box. */
    function applyLosslessPageTransform(page, o) {
        var mbW = page.getWidth(), mbH = page.getHeight();
        var origRot = ((page.getRotation().angle || 0) % 360 + 360) % 360;
        if (o.rotateDeg) page.setRotation(PDFLib.degrees((origRot + Number(o.rotateDeg)) % 360));
        if (o.dimMode === 'same') return;
        var newRot = (origRot + Number(o.rotateDeg || 0)) % 360;
        var swapped = newRot === 90 || newRot === 270;
        var dispW = swapped ? mbH : mbW, dispH = swapped ? mbW : mbH;
        var dstDisp = resolveConversionPagePt(o, dispW, dispH);
        var dstMbW = swapped ? dstDisp[1] : dstDisp[0], dstMbH = swapped ? dstDisp[0] : dstDisp[1];
        var sc = conversionFitScale(mbW, mbH, dstMbW, dstMbH, o.fitMode);
        page.setSize(dstMbW, dstMbH);
        page.scaleContent(sc[0], sc[1]);
        page.translateContent((dstMbW - mbW * sc[0]) / 2, (dstMbH - mbH * sc[1]) / 2);
    }
    function signatureOfCanvas(canvas) {
        var t = conversionCanvas(16, 16);
        t.getContext('2d').drawImage(canvas, 0, 0, 16, 16);
        var d = t.getContext('2d').getImageData(0, 0, 16, 16).data;
        var s = canvas.width + 'x' + canvas.height + ':';
        for (var i = 0; i < d.length; i += 61) s += d[i] + '.';
        return s;
    }
    /* Shared text-output builders from pagesLines (array of {text,cells}). */
    async function buildTextOutput(pagesLines, o, stem, warnings) {
        if (o.target === 'txt') {
            var text = pagesLines.map(function (ls) { return ls.map(function (l) { return l.text; }).join('\n'); }).join('\n\n');
            return { outputs: [{ blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), name: stem + '_converted.txt' }], warnings: warnings, detail: 'Plain text extracted' };
        }
        if (o.target === 'csv') {
            return { outputs: [{ blob: new Blob([csvFromPages(pagesLines)], { type: 'text/csv;charset=utf-8' }), name: stem + '_converted.csv' }], warnings: warnings, detail: 'Rows from PDF text lines (columns split by spacing)' };
        }
        if (o.target === 'md') {
            return { outputs: [{ blob: new Blob([markdownFromPages(pagesLines)], { type: 'text/markdown;charset=utf-8' }), name: stem + '_converted.md' }], warnings: warnings, detail: 'Markdown with page headings and tables where columns repeat' };
        }
        if (o.target === 'html') {
            var html = '<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>' + xmlEscape(stem) + '</title></head><body>\n' + htmlFromPages(pagesLines) + '\n</body></html>';
            return { outputs: [{ blob: new Blob([html], { type: 'text/html;charset=utf-8' }), name: stem + '_converted.html' }], warnings: warnings, detail: 'HTML with page headings, paragraphs and tables' };
        }
        if (o.target === 'docx') {
            var zip1 = new window.JSZip();
            zip1.file('[Content_Types].xml', CONVERSION_DOCX_PACKAGE.contentTypes);
            zip1.file('_rels/.rels', CONVERSION_DOCX_PACKAGE.rels);
            zip1.file('word/document.xml', docxDocumentXml(pagesLines));
            var zb1 = await zip1.generateAsync({ type: 'blob', compression: 'STORE' });
            return { outputs: [{ blob: zb1, name: stem + '_converted.docx' }], warnings: warnings, detail: 'Editable text (original layout simplified)' };
        }
        var names = pagesLines.map(function (_, i) { return 'Page ' + (i + 1); });
        var zip2 = new window.JSZip();
        zip2.file('[Content_Types].xml', xlsxContentTypesXml(pagesLines.length));
        zip2.file('_rels/.rels', CONVERSION_DOCX_PACKAGE.rels.replace('word/document.xml', 'xl/workbook.xml'));
        zip2.file('xl/workbook.xml', xlsxWorkbookXml(names));
        zip2.file('xl/_rels/workbook.xml.rels', xlsxWorkbookRelsXml(pagesLines.length));
        pagesLines.forEach(function (ls, i) {
            zip2.file('xl/worksheets/sheet' + (i + 1) + '.xml', xlsxSheetXml(ls.map(function (l) { return l.cells; })));
        });
        var zb2 = await zip2.generateAsync({ type: 'blob', compression: 'STORE' });
        return { outputs: [{ blob: zb2, name: stem + '_converted.xlsx' }], warnings: warnings, detail: 'Text lines per page sheet' };
    }
    function asciiSafe(s) {
        return String(s || '').replace(/[^\x20-\x7E]*/g, '');
    }
    function wrapLine(line, maxWidth, font, size) {
        var words = String(line || '').split(/\s+/).filter(Boolean);
        if (!words.length) return [''];
        var out = [], cur = '';
        words.forEach(function (word) {
            var trial = cur ? cur + ' ' + word : word;
            if (cur && font.widthOfTextAtSize(trial, size) > maxWidth) { out.push(cur); cur = word; }
            else cur = trial;
            while (cur && font.widthOfTextAtSize(cur, size) > maxWidth && cur.length > 1) {
                var cut = cur.length - 1;
                while (cut > 1 && font.widthOfTextAtSize(cur.slice(0, cut), size) > maxWidth) cut--;
                out.push(cur.slice(0, cut)); cur = cur.slice(cut);
            }
        });
        if (cur) out.push(cur);
        return out;
    }
    async function linesToPdf(pagesLines, o) {
        var pagePt = o.dimMode === 'same' ? [595.28, 841.89] : resolveConversionPagePt(o, 595.28, 841.89);
        var doc = await PDFLib.PDFDocument.create();
        var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        var size = 11, margin = 48, lineHeight = 15;
        var maxW = pagePt[0] - margin * 2;
        var perPage = Math.max(5, Math.floor((pagePt[1] - margin * 2) / lineHeight));
        var allLines = [];
        pagesLines.forEach(function (ls, pi) {
            if (pi > 0) allLines.push('\f');
            ls.forEach(function (l) { allLines.push(typeof l === 'string' ? l : (l.cells && l.cells.length > 1 ? l.cells.join('  ') : l.text)); });
        });
        var wrapped = [];
        allLines.forEach(function (l) { wrapLine(asciiSafe(l), maxW, font, size).forEach(function (w) { wrapped.push(w); }); });
        var pages = paginateLines(wrapped.filter(function (l) { return l !== '\f'; }), perPage);
        /* paginateLines flattened page breaks; rebuild per original page instead */
        pages = [];
        pagesLines.forEach(function (ls) {
            var flat = [];
            ls.forEach(function (l) { wrapLine(asciiSafe(typeof l === 'string' ? l : (l.cells && l.cells.length > 1 ? l.cells.join('  ') : l.text)), maxW, font, size).forEach(function (w) { flat.push(w); }); });
            paginateLines(flat, perPage).forEach(function (p) { pages.push(p); });
        });
        if (!pages.length) pages = [['']];
        pages.forEach(function (lines) {
            var pg = doc.addPage([pagePt[0], pagePt[1]]);
            if (o.rotateDeg) pg.setRotation(PDFLib.degrees(Number(o.rotateDeg) % 360));
            var y = pagePt[1] - margin;
            lines.forEach(function (line) {
                if (line) pg.drawText(line, { x: margin, y: y, size: size, font: font, color: PDFLib.rgb(0, 0, 0) });
                y -= lineHeight;
            });
        });
        return await doc.save();
    }
    async function officeFileToPagesLines(file) {
        var ext = ('.' + String(file.name || '').split('.').pop()).toLowerCase();
        if (/\.(doc|xls|ppt|rtf)$/.test(ext)) throw new Error('This old format (' + ext + ') cannot be read here — save it as .docx, .xlsx or .pptx first, then convert.');
        if (/\.(txt|md|csv)$/.test(ext)) {
            var text = await file.text();
            if (ext === '.csv') return [text.split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (l) { return { text: l.trim(), cells: l.split(',').map(function (c) { return c.trim(); }) }; })];
            return [linesFromPlainText(text)];
        }
        if (/\.(html|htm)$/.test(ext)) {
            var html = await file.text();
            try {
                var docEl = new DOMParser().parseFromString(html, 'text/html');
                var t = (docEl.body && docEl.body.innerText) || '';
                return [linesFromPlainText(t)];
            } catch (e) {
                return [linesFromPlainText(html.replace(/<[^>]+>/g, '\n'))];
            }
        }
        var zip = await window.JSZip.loadAsync(file);
        function xmlOf(path) {
            var entry = zip.file(path);
            return entry ? entry.async('string') : Promise.resolve(null);
        }
        if (ext === '.docx') {
            var dx = await xmlOf('word/document.xml');
            if (!dx) throw new Error('Could not read this Word document.');
            return [officeDocxLines(dx).map(function (t) { return { text: t, cells: [t] }; })];
        }
        if (ext === '.xlsx') {
            var shared = [];
            var ss = await xmlOf('xl/sharedStrings.xml');
            if (ss) shared = officeSharedStrings(ss);
            var wbXml = await xmlOf('xl/workbook.xml');
            var relsXml = await xmlOf('xl/_rels/workbook.xml.rels');
            var relMap = {};
            if (relsXml) {
                var rre = /<Relationship[^>]*>/g, rm;
                while ((rm = rre.exec(relsXml))) {
                    var idm = rm[0].match(/Id="([^"]+)"/), tgm = rm[0].match(/Target="([^"]+)"/);
                    if (idm && tgm) relMap[idm[1]] = tgm[1].replace(/^\//, '').replace(/^xl\//, '');
                }
            }
            var sheetIds = [];
            if (wbXml) {
                var sre = /<sheet[^>]*r:id="([^"]+)"/g, sm;
                while ((sm = sre.exec(wbXml))) sheetIds.push(sm[1]);
            }
            if (!sheetIds.length) sheetIds = Object.keys(relMap);
            var pages = [];
            for (var si = 0; si < sheetIds.length; si++) {
                var target = relMap[sheetIds[si]];
                var sx = target ? await xmlOf(target.indexOf('xl/') === 0 ? target : 'xl/' + target) : null;
                if (sx) pages.push(officeXlsxRows(sx, shared).map(function (t) { return { text: t, cells: t.split(/\s{2,}/) }; }));
            }
            if (!pages.length) throw new Error('No sheets found in this Excel file.');
            return pages;
        }
        if (ext === '.pptx') {
            var slideFiles = Object.keys(zip.files).filter(function (p) { return /^ppt\/slides\/slide\d+\.xml$/.test(p); })
                .sort(function (a, b) { return parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10); });
            var spages = [];
            for (var pi2 = 0; pi2 < slideFiles.length; pi2++) {
                var sxml = await zip.file(slideFiles[pi2]).async('string');
                spages.push(officePptxLines(sxml).map(function (t) { return { text: t, cells: [t] }; }));
            }
            if (!spages.length) throw new Error('No slides found in this PowerPoint file.');
            return spages;
        }
        var content = await xmlOf('content.xml');
        if (!content) throw new Error('Could not read this OpenDocument file.');
        if (ext === '.ods') return [officeOdsRows(content).map(function (t) { return { text: t, cells: t.split(/\s{2,}/) }; })];
        if (ext === '.odp') {
            var slideRe = /<draw:page[\s\S]*?<\/draw:page>/g, sm2, opages = [];
            while ((sm2 = slideRe.exec(content))) opages.push(officeOdtLines(sm2[0]).map(function (t) { return { text: t, cells: [t] }; }));
            return opages.length ? opages : [officeOdtLines(content).map(function (t) { return { text: t, cells: [t] }; })];
        }
        return [officeOdtLines(content).map(function (t) { return { text: t, cells: [t] }; })];
    }

    async function runConversion(files, o) {
        var kinds = {};
        files.forEach(function (f) { kinds[conversionKindOf(f.name, f.type)] = true; });
        var kindKeys = Object.keys(kinds);
        if (kindKeys.length !== 1 || kindKeys[0] === 'other') {
            if (kindKeys[0] === 'other') throw new Error('Conversion works with PDF, image and Office files on this device. This file type is not supported here.');
            throw new Error('Please choose files of one type at a time: all PDFs, all images, or all Office files.');
        }
        var kind = kindKeys[0];
        if (conversionTargetsFor(kind).indexOf(o.target) === -1) throw new Error('This file type cannot convert to ' + o.target.toUpperCase() + ' here.');
        await loadConversionDeps();
        var warnings = [];
        var TEXT_TARGETS = ['docx', 'xlsx', 'txt', 'csv', 'md', 'html'];
        if (TEXT_TARGETS.indexOf(o.target) !== -1 && (o.dimMode !== 'same' || o.rotateDeg || (o.compressMode !== 'none' && o.compressMode !== 'same'))) {
            warnings.push('Dimension, size and rotation do not apply to Word, Excel, Text, CSV, Markdown or HTML output — they apply to PDF and image output.');
        }
        var targetBytes = o.compressMode === 'target' && o.targetKb ? o.targetKb * 1024 : null;

        if (kind === 'office') {
            var officeOuts = [];
            for (var oi3 = 0; oi3 < files.length; oi3++) {
                var olines = await officeFileToPagesLines(files[oi3]);
                var obytes = await linesToPdf(olines, o);
                officeOuts.push({ blob: new Blob([obytes], { type: 'application/pdf' }), name: conversionStem(files[oi3].name) + '_converted.pdf' });
            }
            if (o.compressMode === 'target' || o.compressMode === 'quality') warnings.push('Size options do not apply to Office conversion — the result is a simple text-layout PDF.');
            warnings.push('Office conversion keeps the text (simple layout) — original formatting and pictures are not preserved. For a faithful copy, use LibreOffice or Word\'s own PDF export.');
            return { outputs: officeOuts, warnings: warnings, detail: 'Simple text-layout PDF generated on this device' };
        }

        if (kind === 'image') {
            var canvases = [], fileBytes = [], sameQs = [];
            for (var ci = 0; ci < files.length; ci++) {
                canvases.push(rotateConversionCanvas(await loadImageCanvas(files[ci]), o.rotateDeg));
                var fb2 = new Uint8Array(await files[ci].arrayBuffer());
                fileBytes.push(fb2);
                sameQs.push(isJpegBytes(fb2) ? estimateJpegQuality(fb2) : null);
            }
            var untouched = o.dimMode === 'same' && !o.rotateDeg;
            function sourceFormat(i) {
                var b = fileBytes[i];
                if (isJpegBytes(b)) return 'jpg';
                if (b.length > 3 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'png';
                if (b.length > 11 && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP') return 'webp';
                return null;
            }
            if (TEXT_TARGETS.indexOf(o.target) !== -1) {
                var ocrState = { worker: null }, opages = [];
                try {
                    for (var ti = 0; ti < canvases.length; ti++) opages.push(linesFromPlainText(await ocrCanvasText(canvases[ti], ocrState)));
                } finally { await stopOcr(ocrState); }
                var builtText = await buildTextOutput(opages, o, files.length === 1 ? conversionStem(files[0].name) : 'images', warnings);
                builtText.detail = 'OCR text from image(s) (free Tesseract, on this device)';
                builtText.previewBlob = await canvasToBlobPromise(scaleConversionCanvas(canvases[0], Math.min(1, 480 / canvases[0].width)), 'image/jpeg', 0.82);
                return builtText;
            }
            if (o.target === 'pdf') {
                var steps = o.compressMode === 'quality' ? [[1, CONVERSION_QUALITY_JPEG[o.qualityLevel] || 72]]
                    : o.compressMode === 'target' ? [[1, 88], [0.85, 80], [0.7, 72], [0.55, 62], [0.4, 52], [0.3, 42]]
                    : o.compressMode === 'same' ? [[1, 95]] : [[1, 88]];
                var built = null;
                for (var si = 0; si < steps.length; si++) {
                    var doc = await PDFLib.PDFDocument.create();
                    for (var ii = 0; ii < canvases.length; ii++) {
                        var src = canvases[ii];
                        var scaled = steps[si][0] < 1 ? scaleConversionCanvas(src, steps[si][0]) : src;
                        var pt = resolveConversionPagePt(o, scaled.width / 96 * 72, scaled.height / 96 * 72);
                        var fitted = fitConversionCanvas(scaled, pt[0] / 72 * 96, pt[1] / 72 * 96, o.fitMode);
                        var qHere = o.compressMode === 'same' ? (sameQs[ii] || 95) : steps[si][1];
                        var jb = await canvasToBlobPromise(fitted, 'image/jpeg', qHere / 100);
                        var emb = await doc.embedJpg(await jb.arrayBuffer());
                        var pg = doc.addPage([pt[0], pt[1]]);
                        pg.drawImage(emb, { x: 0, y: 0, width: pt[0], height: pt[1] });
                    }
                    var bytes = await doc.save();
                    built = { bytes: bytes, scale: steps[si][0], q: steps[si][1] };
                    if (!targetBytes || bytes.length <= targetBytes) break;
                }
                if (targetBytes && built.bytes.length > targetBytes) warnings.push('Smallest PDF still above target size — try a larger KB value.');
                var stem = files.length === 1 ? conversionStem(files[0].name) : 'images';
                var pdfDetail = o.compressMode === 'same'
                    ? 'Same quality — each image keeps its original JPEG quality' + (untouched && o.dimMode === 'same' ? '' : ' (re-encoded only where size/rotation changed)')
                    : 'JPEG quality ' + built.q + (built.scale < 1 ? ', images scaled ' + Math.round(built.scale * 100) + '%' : '');
                return { outputs: [{ blob: new Blob([built.bytes], { type: 'application/pdf' }), name: stem + '_converted.pdf' }], warnings: warnings, detail: pdfDetail, previewBlob: await canvasToBlobPromise(fitConversionCanvas(canvases[0], 480, Math.max(1, Math.round(480 * canvases[0].height / canvases[0].width)), 'fit'), 'image/jpeg', 0.82) };
            }
            var outs = [], detail = '';
            for (var oi = 0; oi < canvases.length; oi++) {
                var outFmt = o.target, encBlob = null, encDetail = '';
                if (o.compressMode === 'same' && untouched && sourceFormat(oi) === o.target) {
                    /* truly unchanged: copy the original bytes, no re-encode at all */
                    encBlob = new Blob([fileBytes[oi]], { type: o.target === 'jpg' ? 'image/jpeg' : o.target === 'webp' ? 'image/webp' : 'image/png' });
                    encDetail = 'Same quality — original file copied unchanged';
                } else {
                    var px = resolveConversionImagePx(o, canvases[oi].width, canvases[oi].height);
                    var fitted2 = fitConversionCanvas(canvases[oi], px[0], px[1], o.fitMode);
                    var budget = targetBytes ? Math.floor(targetBytes / canvases.length) : null;
                    var enc = await encodeConvertedCanvas(fitted2, o.target, o, budget, sameQs[oi]);
                    encBlob = enc.blob; encDetail = enc.detail; outFmt = enc.format || o.target;
                }
                detail = encDetail;
                outs.push({ blob: encBlob, name: conversionStem(files[oi].name) + '_converted.' + outFmt });
            }
            return { outputs: outs, warnings: warnings, detail: detail, previewBlob: outs.length === 1 && outs[0].name.endsWith('.jpg') ? outs[0].blob : await canvasToBlobPromise(scaleConversionCanvas(canvases[0], Math.min(1, 480 / canvases[0].width)), 'image/jpeg', 0.82) };
        }

        /* PDF input */
        var fileBuffers = [];
        for (var bi = 0; bi < files.length; bi++) fileBuffers.push(new Uint8Array(await files[bi].arrayBuffer()));

        async function previewOfPdfBytes(bytes) {
            try {
                var pdoc2 = await window.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
                var pg0 = await pdoc2.getPage(1);
                var cv0 = await renderPdfPageCanvas(pg0, 100);
                pg0.cleanup(); await pdoc2.destroy();
                return await canvasToBlobPromise(scaleConversionCanvas(cv0, Math.min(1, 480 / cv0.width)), 'image/jpeg', 0.82);
            } catch (e) { return null; }
        }

        if (o.target === 'pdf') {
            var stemPdf = files.length === 1 ? conversionStem(files[0].name) : 'merged';
            if (o.compressMode === 'same' || o.compressMode === 'none') {
                /* Lossless: rotate/resize page boxes, merge by copying pages.
                   Text, vectors and embedded images are never rasterized. */
                var outDoc = await PDFLib.PDFDocument.create();
                for (var mi = 0; mi < fileBuffers.length; mi++) {
                    var srcDoc = await PDFLib.PDFDocument.load(fileBuffers[mi].slice(0));
                    srcDoc.getPages().forEach(function (pgx) { applyLosslessPageTransform(pgx, o); });
                    var copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
                    copied.forEach(function (cp) { outDoc.addPage(cp); });
                }
                var mergedBytes = await outDoc.save();
                var how = files.length > 1 ? 'Merged ' + files.length + ' PDFs' : 'Converted';
                return { outputs: [{ blob: new Blob([mergedBytes], { type: 'application/pdf' }), name: stemPdf + '_converted.pdf' }], warnings: warnings, detail: how + ' — lossless, original quality kept (no compression)', previewBlob: await previewOfPdfBytes(mergedBytes) };
            }
            warnings.push('Resizing/compressing a PDF rebuilds pages as images — text will no longer be selectable in the output. Pick "Same quality" to keep the original PDF untouched.');
            var pageCanvases = [], pagePts = [];
            for (var fi2 = 0; fi2 < fileBuffers.length; fi2++) {
                var pdfN = await window.pdfjsLib.getDocument({ data: fileBuffers[fi2].slice(0) }).promise;
                for (var pn = 1; pn <= pdfN.numPages; pn++) {
                    var pageN = await pdfN.getPage(pn);
                    var vpN = pageN.getViewport({ scale: 1 });
                    /* pdf.js viewport already includes the page's own rotation */
                    pagePts.push(resolveConversionPagePt(o, vpN.width, vpN.height));
                    pageCanvases.push(rotateConversionCanvas(await renderPdfPageCanvas(pageN, 300), o.rotateDeg));
                    pageN.cleanup();
                }
                await pdfN.destroy();
            }
            var steps2 = o.compressMode === 'quality' ? [[CONVERSION_QUALITY_DPI[o.qualityLevel] || 150, CONVERSION_QUALITY_JPEG[o.qualityLevel] || 72]]
                : [[200, 85], [175, 80], [150, 72], [125, 64], [100, 55], [85, 46], [72, 38]];
            var built2 = null;
            for (var sj = 0; sj < steps2.length; sj++) {
                var od = await PDFLib.PDFDocument.create();
                for (var pj = 0; pj < pageCanvases.length; pj++) {
                    var twPx = Math.max(1, Math.round(pagePts[pj][0] / 72 * steps2[sj][0]));
                    var thPx = Math.max(1, Math.round(pagePts[pj][1] / 72 * steps2[sj][0]));
                    var jb2 = await canvasToBlobPromise(fitConversionCanvas(pageCanvases[pj], twPx, thPx, o.fitMode), 'image/jpeg', steps2[sj][1] / 100);
                    var emb2 = await od.embedJpg(await jb2.arrayBuffer());
                    var pg2 = od.addPage([pagePts[pj][0], pagePts[pj][1]]);
                    pg2.drawImage(emb2, { x: 0, y: 0, width: pagePts[pj][0], height: pagePts[pj][1] });
                }
                var bb = await od.save();
                built2 = { bytes: bb, dpi: steps2[sj][0], q: steps2[sj][1] };
                if (o.compressMode !== 'target' || !targetBytes || bb.length <= targetBytes) break;
            }
            if (targetBytes && built2.bytes.length > targetBytes) warnings.push('Smallest PDF still above target size — try a larger KB value.');
            return { outputs: [{ blob: new Blob([built2.bytes], { type: 'application/pdf' }), name: stemPdf + '_converted.pdf' }], warnings: warnings, detail: 'Rebuilt at ' + built2.dpi + ' DPI, JPEG quality ' + built2.q, previewBlob: await canvasToBlobPromise(scaleConversionCanvas(pageCanvases[0], Math.min(1, 480 / pageCanvases[0].width)), 'image/jpeg', 0.82) };
        }

        if (o.target === 'extract') {
            var extracted = [], seenSig = {};
            function canvasFromBitmap(bm) {
                var c = conversionCanvas(bm.width, bm.height);
                c.getContext('2d').drawImage(bm, 0, 0);
                return c;
            }
            function canvasFromInline(img) {
                var c = conversionCanvas(img.width, img.height);
                var ctx = c.getContext('2d');
                var out = ctx.createImageData(img.width, img.height);
                var d = img.data;
                for (var px2 = 0; px2 < img.width * img.height; px2++) {
                    var r, g, b;
                    if (img.kind === 1) { r = g = b = d[px2]; }
                    else if (img.kind === 3) { var cc = d[px2 * 4], mm = d[px2 * 4 + 1], yy = d[px2 * 4 + 2], kk = d[px2 * 4 + 3]; r = 255 - Math.min(255, cc + kk); g = 255 - Math.min(255, mm + kk); b = 255 - Math.min(255, yy + kk); }
                    else { r = d[px2 * 3]; g = d[px2 * 3 + 1]; b = d[px2 * 3 + 2]; }
                    out.data[px2 * 4] = r; out.data[px2 * 4 + 1] = g; out.data[px2 * 4 + 2] = b; out.data[px2 * 4 + 3] = 255;
                }
                ctx.putImageData(out, 0, 0);
                return c;
            }
            for (var ei = 0; ei < fileBuffers.length; ei++) {
                var edoc = await window.pdfjsLib.getDocument({ data: fileBuffers[ei].slice(0) }).promise;
                var revOps = {};
                Object.keys(window.pdfjsLib.OPS).forEach(function (k) { revOps[window.pdfjsLib.OPS[k]] = k; });
                for (var ep = 1; ep <= edoc.numPages; ep++) {
                    var epage = await edoc.getPage(ep);
                    var oplist = await epage.getOperatorList();
                    for (var oi4 = 0; oi4 < oplist.fnArray.length; oi4++) {
                        var opName = revOps[oplist.fnArray[oi4]];
                        var exCanvas = null;
                        if (opName === 'paintImageXObject' || opName === 'paintJpegXObject') {
                            var xname = oplist.argsArray[oi4][0];
                            var xobj = await new Promise(function (res2) {
                                var done = false;
                                try { epage.objs.get(xname, function (o3) { if (!done) { done = true; res2(o3); } }); } catch (e3) { if (!done) { done = true; res2(null); } }
                                setTimeout(function () { if (!done) { done = true; res2(null); } }, 3000);
                            });
                            if (xobj && xobj.bitmap) exCanvas = canvasFromBitmap(xobj.bitmap);
                            else if (xobj && xobj.data && xobj.data.length) {
                                var rawBlob = new Blob([xobj.data], { type: 'image/jpeg' });
                                try { exCanvas = await loadImageCanvas(new File([rawBlob], 'x.jpg', { type: 'image/jpeg' })); } catch (e4) { exCanvas = null; }
                            }
                        } else if (opName === 'paintInlineImageXObject') {
                            var idata = oplist.argsArray[oi4][0];
                            if (idata && idata.data) { try { exCanvas = canvasFromInline(idata); } catch (e5) { exCanvas = null; } }
                        }
                        if (!exCanvas) continue;
                        if (o.rotateDeg) exCanvas = rotateConversionCanvas(exCanvas, o.rotateDeg);
                        var sig = signatureOfCanvas(exCanvas);
                        if (seenSig[sig]) continue;
                        seenSig[sig] = true;
                        var exOut = exCanvas, exFmt = 'png', exBlob = null, exDetail = 'PNG lossless at original resolution';
                        if (o.dimMode !== 'same') {
                            var esz = resolveConversionImagePx(o, exCanvas.width, exCanvas.height);
                            exOut = fitConversionCanvas(exCanvas, esz[0], esz[1], o.fitMode);
                        }
                        if (o.compressMode === 'target' || o.compressMode === 'quality') {
                            var eenc = await encodeConvertedCanvas(exOut, 'jpg', o, targetBytes, null);
                            exBlob = eenc.blob; exFmt = eenc.format || 'jpg'; exDetail = eenc.detail;
                        } else {
                            exBlob = await canvasToBlobPromise(exOut, 'image/png');
                        }
                        extracted.push({ blob: exBlob, name: conversionStem(files[ei].name) + '_img' + ('0' + (extracted.length + 1)).slice(-2) + '.' + exFmt, detail: exDetail });
                    }
                    epage.cleanup();
                }
                await edoc.destroy();
            }
            if (!extracted.length) throw new Error('No embedded images found in this PDF (it may be text/vector only). Use JPG conversion to render pages as images.');
            return { outputs: extracted.map(function (x) { return { blob: x.blob, name: x.name }; }), warnings: warnings, detail: 'Extracted ' + extracted.length + ' embedded image(s) — ' + extracted[0].detail, previewBlob: extracted[0].blob && extracted[0].name.endsWith('.jpg') ? extracted[0].blob : null };
        }

        if (o.target === 'jpg' || o.target === 'png' || o.target === 'webp') {
            var allOuts = [], imgDetail = '';
            for (var fi = 0; fi < fileBuffers.length; fi++) {
                var pdoc = await window.pdfjsLib.getDocument({ data: fileBuffers[fi].slice(0) }).promise;
                var streams = [];
                for (var pp = 1; pp <= pdoc.numPages; pp++) {
                    var ppage = await pdoc.getPage(pp);
                    streams.push(rotateConversionCanvas(await renderPdfPageCanvas(ppage, 300), o.rotateDeg));
                    ppage.cleanup();
                }
                await pdoc.destroy();
                for (var qi = 0; qi < streams.length; qi++) {
                    var sz = resolveConversionImagePx(o, streams[qi].width, streams[qi].height);
                    var fc = fitConversionCanvas(streams[qi], sz[0], sz[1], o.fitMode);
                    var enc2 = await encodeConvertedCanvas(fc, o.target, o, targetBytes ? Math.floor(targetBytes / streams.length) : null, o.compressMode === 'same' ? 95 : null);
                    imgDetail = enc2.detail;
                    var nm = conversionStem(files[fi].name) + '_page' + ('0' + (qi + 1)).slice(-2) + '.' + (enc2.format || o.target);
                    allOuts.push({ blob: enc2.blob, name: nm });
                }
            }
            return { outputs: allOuts, warnings: warnings, detail: imgDetail, previewBlob: allOuts.length === 1 && allOuts[0].name.endsWith('.jpg') ? allOuts[0].blob : null };
        }

        if (files.length > 1) throw new Error('Word, Excel, Text, CSV, Markdown and HTML conversion works on one PDF at a time.');
        var doc2 = await window.pdfjsLib.getDocument({ data: fileBuffers[0].slice(0) }).promise;
        var pagesLines = [], ocrState2 = { worker: null }, ocrUsed = false;
        try {
            for (var tp = 1; tp <= doc2.numPages; tp++) {
                var tpage = await doc2.getPage(tp);
                var tc = await tpage.getTextContent();
                var items = (tc.items || []).map(function (it) {
                    return { str: it.str, x: it.transform ? it.transform[4] : 0, y: it.transform ? it.transform[5] : 0, width: it.width || 0, hasEOL: !!it.hasEOL };
                });
                var plines = pdfTextLines(items);
                var chars = plines.reduce(function (s, l) { return s + l.text.length; }, 0);
                if (chars < 8) {
                    /* scanned/image-only page: OCR the rendered page on-device */
                    var oc = await renderPdfPageCanvas(tpage, 300);
                    var otext = await ocrCanvasText(oc, ocrState2);
                    var olines = linesFromPlainText(otext);
                    if (olines.length) { plines = olines; ocrUsed = true; }
                }
                pagesLines.push(plines);
                tpage.cleanup();
            }
        } finally {
            await doc2.destroy();
            await stopOcr(ocrState2);
        }
        if (ocrUsed) warnings.push('One or more scanned pages had no embedded text, so OCR (free Tesseract, on this device) was used — check names/numbers carefully.');
        var builtText2 = await buildTextOutput(pagesLines, o, conversionStem(files[0].name), warnings);
        if (ocrUsed) builtText2.detail = (builtText2.detail || '') + ' · OCR used for scanned page(s)';
        return builtText2;
    }

    /* ══════════════════════════════════════════════════════════
       CONVERSION — panel UI (same tokens/components as Vault &
       Splitwise: Panel, Icon, Chip, INPUT/LABEL/HINT/CARD, .btn).
       ══════════════════════════════════════════════════════════ */
    function Conversion(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose, addToast = props.addToast;
        var React = window.React;
        var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;

        var [isMobile, setIsMobile] = useState(function () {
            return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
        });
        useEffect(function () {
            if (typeof window === 'undefined' || !window.matchMedia) return;
            var mq = window.matchMedia('(max-width: 640px)');
            var onChange = function () { setIsMobile(mq.matches); };
            onChange();
            if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
            return function () {
                if (mq.removeEventListener) mq.removeEventListener('change', onChange); else if (mq.removeListener) mq.removeListener(onChange);
            };
        }, []);

        var [files, setFiles] = useState([]);
        var [target, setTarget] = useState('pdf');
        var [dimMode, setDimMode] = useState('same');
        var [preset, setPreset] = useState('A4');
        var [specW, setSpecW] = useState('');
        var [specH, setSpecH] = useState('');
        var [specUnit, setSpecUnit] = useState('mm');
        var [lockRatio, setLockRatio] = useState(true);
        var [fitMode, setFitMode] = useState('fit');
        var [compressMode, setCompressMode] = useState('none');
        var [targetNum, setTargetNum] = useState('500');
        var [targetUnit, setTargetUnit] = useState('KB');
        var [qualityLevel, setQualityLevel] = useState(5);
        var [rotateDeg, setRotateDeg] = useState(0);
        var [busy, setBusy] = useState(false);
        var [busyText, setBusyText] = useState('');
        var [error, setError] = useState('');
        var [result, setResult] = useState(null);
        var fileInputRef = useRef(null);
        var photoInputRef = useRef(null);
        var previewUrlRef = useRef(null);

        var kinds = {};
        files.forEach(function (f) { kinds[conversionKindOf(f.name, f.type)] = true; });
        var kindKeys = Object.keys(kinds);
        var mixed = kindKeys.length > 1;
        var kind = kindKeys.length === 1 ? kindKeys[0] : null;
        var allowed = kind ? conversionTargetsFor(kind) : CONVERSION_FORMATS.map(function (f) { return f.key; });
        var originalBytes = files.reduce(function (s, f) { return s + f.size; }, 0);
        var textOnly = ['docx', 'xlsx', 'txt', 'csv', 'md', 'html'].indexOf(target) !== -1;
        var sectionOff = textOnly ? { opacity: 0.45, pointerEvents: 'none' } : null;

        useEffect(function () {
            if (kind && conversionTargetsFor(kind).indexOf(target) === -1) {
                var t = conversionTargetsFor(kind);
                if (t.length) setTarget(t[0]);
            }
        }, [kind]);

        function toast(msg, type) { if (addToast) addToast(msg, type); }
        function addFiles(list) {
            var incoming = Array.prototype.slice.call(list || []);
            if (!incoming.length) return;
            setError(''); setResult(null);
            setFiles(function (prev) {
                var next = prev.slice();
                incoming.forEach(function (f) {
                    if (!next.some(function (x) { return x.name === f.name && x.size === f.size; })) next.push(f);
                });
                return next;
            });
        }
        function removeFile(i) {
            setFiles(function (prev) { return prev.filter(function (_, j) { return j !== i; }); });
            setResult(null);
        }
        function clearPreview() {
            if (previewUrlRef.current) { try { URL.revokeObjectURL(previewUrlRef.current); } catch (e) { } previewUrlRef.current = null; }
        }
        useEffect(function () { return clearPreview; }, []);

        function downloadResult() {
            if (!result) return;
            var url = URL.createObjectURL(result.blob);
            var a = document.createElement('a');
            a.href = url; a.download = result.name;
            document.body.appendChild(a); a.click();
            setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { } }, 800);
        }
        function formatChip(f) {
            var ok = allowed.indexOf(f.key) !== -1;
            var on = target === f.key;
            return h('button', {
                key: f.key, type: 'button', className: 'btn', 'aria-pressed': on, disabled: !ok,
                style: Object.assign({}, BTN_SM, { flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: isMobile ? 40 : undefined }, on ? { background: 'var(--blue)', borderColor: 'var(--blue)', color: '#fff', fontWeight: 600 } : null, ok ? null : { opacity: 0.4 }),
                onClick: function () { setTarget(f.key); }
            }, f.label);
        }
        function dimChip(value, label, sub) {
            var on = dimMode === value;
            return h('label', {
                key: value,
                style: Object.assign({}, CARD, { flex: '1 1 0', minWidth: 0, textAlign: 'center', cursor: 'pointer', padding: '10px 8px', background: on ? 'var(--blue-dim)' : 'var(--bg3)', borderColor: on ? 'var(--blue)' : 'var(--border)' })
            },
                h('input', { type: 'radio', name: 'conversion-dim', checked: on, 'aria-label': label, style: { display: 'none' }, onChange: function () { setDimMode(value); } }),
                h('div', { style: { fontSize: 13, fontWeight: 700, color: on ? 'var(--blue)' : 'var(--text)' } }, label),
                h('div', { style: { fontSize: 11, color: 'var(--text3)', marginTop: 2 } }, sub));
        }
        function sectionTitle(text) {
            return h('div', { style: { fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 8 } }, text);
        }

        function doConvert() {
            setError('');
            if (!files.length || mixed || busy) return;
            if (dimMode === 'specific' && !specW && !specH) { setError('Specific size: enter a width, a height, or both.'); return; }
            var targetKb = null;
            if (compressMode === 'target') {
                var n = parseFloat(targetNum);
                if (!n || n <= 0) { setError('Enter a target size (for example 500 KB), or tap a preset below.'); return; }
                targetKb = Math.round(targetUnit === 'MB' ? n * 1024 : n);
            }
            clearPreview();
            setResult(null);
            setBusy(true);
            setBusyText('Converting on this device… large files can take a minute.');
            runConversion(files, {
                target: target, dimMode: dimMode, preset: preset,
                w: specW === '' ? null : Number(specW), h: specH === '' ? null : Number(specH),
                unit: specUnit, lockRatio: lockRatio, fitMode: fitMode,
                compressMode: compressMode, targetKb: targetKb, qualityLevel: Number(qualityLevel), rotateDeg: Number(rotateDeg)
            }).then(function (res) {
                var outputs = res.outputs;
                var deliver = null;
                if (outputs.length === 1) {
                    deliver = outputs[0];
                } else {
                    return loadConversionDeps().then(function () {
                        var zip = new window.JSZip();
                        outputs.forEach(function (o2) { zip.file(o2.name, o2.blob); });
                        return zip.generateAsync({ type: 'blob', compression: 'STORE' }).then(function (zb) {
                            deliver = { blob: zb, name: conversionStem(files[0].name) + '_converted.zip' };
                            finish(deliver, res, outputs[0]);
                        });
                    });
                }
                finish(deliver, res, outputs[0]);
            }).catch(function (e) {
                setError(String((e && e.message) || e || 'Conversion failed.'));
            }).then(function () { setBusy(false); setBusyText(''); });
        }
        function finish(deliver, res, firstOut) {
            var previewUrl = null;
            if (res.previewBlob) { previewUrl = URL.createObjectURL(res.previewBlob); previewUrlRef.current = previewUrl; }
            else if (firstOut && /\.(jpe?g|png)$/i.test(firstOut.name)) { previewUrl = URL.createObjectURL(firstOut.blob); previewUrlRef.current = previewUrl; }
            var saved = originalBytes > 0 ? Math.round(1000 * (originalBytes - deliver.blob.size) / originalBytes) / 10 : 0;
            setResult({ blob: deliver.blob, name: deliver.name, previewUrl: previewUrl, detail: res.detail || '', warnings: res.warnings || [], saved: saved });
            toast('Converted ✓ ' + deliver.name, 'success');
        }

        var savedTxt = result ? (result.saved > 0 ? ' (−' + result.saved + '% smaller)' : result.saved < 0 ? ' (+' + Math.abs(result.saved) + '% larger)' : '') : '';

        var body = h('div', { className: 'conversion-body', style: { padding: isMobile ? '10px 10px 20px' : '12px 14px', overflowY: 'auto', overflowX: 'hidden', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760, width: '100%', margin: '0 auto', boxSizing: 'border-box' } },
            /* intro */
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                h('span', { style: { fontSize: 12.5, color: 'var(--text3)', flex: '1 1 240px', lineHeight: 1.55 } },
                    'Convert a PDF, image or Office file, set the output size, optionally shrink it to a target KB and rotate it — all in one step. Pick Same quality to keep the original quality untouched. Everything runs free in your browser (pdf.js · pdf-lib · Tesseract OCR); files never leave this device.'),
                h('label', { className: 'btn primary', style: Object.assign({}, BTN_SM, { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, justifyContent: isMobile ? 'center' : undefined, flex: isMobile ? '1 1 100%' : undefined, minHeight: isMobile ? 42 : undefined }) },
                    h(Icon, { name: 'Upload', size: 13 }), ' Add files',
                    h('input', { ref: fileInputRef, type: 'file', multiple: true, accept: '.pdf,.jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif,.docx,.xlsx,.pptx,.odt,.ods,.odp,.txt,.md,.html,.htm,.csv,.doc,.xls,.ppt', 'aria-label': 'Choose PDF, image or Office files', style: { display: 'none' }, onChange: function (e) { addFiles(e.target.files); e.target.value = ''; } })),
                h('label', { className: 'btn', style: Object.assign({}, BTN_SM, { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: isMobile ? 'center' : undefined, flex: isMobile ? '1 1 100%' : undefined, minHeight: isMobile ? 42 : undefined }) },
                    h(Icon, { name: 'Image', size: 13 }), ' Take photo',
                    h('input', { ref: photoInputRef, type: 'file', accept: 'image/*', capture: 'environment', 'aria-label': 'Take a photo', style: { display: 'none' }, onChange: function (e) { addFiles(e.target.files); e.target.value = ''; } }))),
            mixed ? h('div', { style: { fontSize: 12.5, color: 'var(--amber)', lineHeight: 1.55 } }, 'Mixed file types selected — please use all PDFs, or all images (they convert separately).') : null,
            kind === 'other' ? h('div', { style: { fontSize: 12.5, color: 'var(--amber)', lineHeight: 1.55 } }, 'This file type is not supported here. Use a PDF, an image (JPG/PNG/WebP…), or an Office file (.docx/.xlsx/.pptx/.odt/.ods/.odp).') : null,
            kind === 'office' ? h('div', { style: HINT }, 'Office files convert to a simple text-layout PDF on this device (formatting/pictures simplified). For a faithful copy, use LibreOffice in the standalone converter.') : null,
            files.length ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                files.map(function (f, i) {
                    var fk = conversionKindOf(f.name, f.type);
                    return h('div', { key: f.name + '-' + i, style: Object.assign({}, CARD, { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px' }) },
                        h(IconTile, { Icon: Icon, icon: fk === 'image' ? 'Image' : 'FileText', tone: fk === 'pdf' ? 'var(--red)' : 'var(--blue)', size: 36 }),
                        h('div', { style: { flex: 1, minWidth: 0 } },
                            h('div', { style: { fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, f.name),
                            h('div', { style: { fontSize: 11, color: 'var(--text3)' } }, formatConversionBytes(f.size) + (fk === 'pdf' ? ' · PDF' : fk === 'image' ? ' · Image' : fk === 'office' ? ' · Office' : ''))),
                        h('button', { type: 'button', className: 'btn', 'aria-label': 'Remove ' + f.name, style: Object.assign({}, BTN_SM, { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 36, minHeight: 36, padding: 0 }), onClick: function () { removeFile(i); } },
                            h(Icon, { name: 'X', size: 13 })));
                })) : null,
            /* format */
            h('div', { style: CARD },
                sectionTitle('Convert to'),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' }, role: 'group', 'aria-label': 'Output format' },
                    CONVERSION_FORMATS.map(formatChip),
                    kind === 'pdf' ? h('button', {
                        type: 'button', className: 'btn', 'aria-pressed': target === 'extract',
                        style: Object.assign({}, BTN_SM, { flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: isMobile ? 40 : undefined }, target === 'extract' ? { background: 'var(--blue)', borderColor: 'var(--blue)', color: '#fff', fontWeight: 600 } : null),
                        onClick: function () { setTarget('extract'); }
                    }, 'Extract images') : null),
                h('div', { style: Object.assign({}, HINT, { marginTop: 8 }) },
                    kind === 'office' ? 'Office files convert to PDF with a simple text layout (see note above).'
                    : kind === 'image' ? 'Images convert to PDF, JPG, PNG or WebP — or OCR them on this device to Text, Word, Excel, CSV, Markdown or HTML.'
                    : kind === 'pdf' && files.length > 1 && target === 'pdf' ? 'Multiple PDFs will be merged into one PDF.'
                    : kind === 'pdf' ? 'PDFs can convert to every format above, or Extract their embedded images at original resolution. Scanned pages are OCRed automatically for text outputs.'
                    : 'Add a PDF, image or Office file to see its conversions.')),
            /* dimension */
            h('div', { style: Object.assign({}, CARD, sectionOff || {}) },
                sectionTitle('Output dimension'),
                h('div', { style: { display: 'flex', gap: 8 } },
                    dimChip('same', 'Same', 'Original size'),
                    dimChip('preset', 'Sample size', 'Ready presets'),
                    dimChip('specific', 'Specific', 'My own W × H')),
                dimMode === 'preset' ? h('div', { style: { marginTop: 10 } },
                    h('label', { style: LABEL }, 'Sample size'),
                    h('select', { className: 'fselect', value: preset, 'aria-label': 'Sample size preset', style: INPUT, onChange: function (e) { setPreset(e.target.value); } },
                        h('option', { value: 'A4' }, 'A4 — 210 × 297 mm'),
                        h('option', { value: 'A5' }, 'A5 — 148 × 210 mm'),
                        h('option', { value: 'A6' }, 'A6 — 105 × 148 mm'),
                        h('option', { value: 'LETTER' }, 'US Letter — 8.5 × 11 in'),
                        h('option', { value: 'LEGAL' }, 'US Legal — 8.5 × 14 in'),
                        h('option', { value: 'W800' }, 'Width 800 px'),
                        h('option', { value: 'W1240' }, 'Width 1240 px (A4 @150dpi)'),
                        h('option', { value: 'W2480' }, 'Width 2480 px (A4 @300dpi)'))) : null,
                dimMode === 'specific' ? h('div', { style: { marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 } },
                    h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                        h('div', { style: { flex: '1 1 110px' } },
                            h('label', { style: LABEL }, 'Width'),
                            h('input', { className: 'finput', type: 'number', inputMode: 'decimal', min: '0', step: 'any', value: specW, placeholder: '210', 'aria-label': 'Width', style: INPUT, onChange: function (e) { setSpecW(e.target.value); } })),
                        h('div', { style: { flex: '1 1 110px' } },
                            h('label', { style: LABEL }, 'Height'),
                            h('input', { className: 'finput', type: 'number', inputMode: 'decimal', min: '0', step: 'any', value: specH, placeholder: '297', 'aria-label': 'Height', style: INPUT, onChange: function (e) { setSpecH(e.target.value); } })),
                        h('div', { style: { flex: '1 1 90px' } },
                            h('label', { style: LABEL }, 'Unit'),
                            h('select', { className: 'fselect', value: specUnit, 'aria-label': 'Dimension unit', style: INPUT, onChange: function (e) { setSpecUnit(e.target.value); } },
                                h('option', { value: 'mm' }, 'mm'), h('option', { value: 'inch' }, 'inch'), h('option', { value: 'px' }, 'px')))),
                    h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--text2)', cursor: 'pointer', minHeight: 36 } },
                        h('input', { type: 'checkbox', checked: lockRatio, onChange: function (e) { setLockRatio(e.target.checked); }, style: { accentColor: 'var(--blue)' } }),
                        'Keep aspect ratio')) : null,
                dimMode !== 'same' ? h('div', { style: { marginTop: 10 } },
                    h('label', { style: LABEL }, 'Fit inside the size'),
                    h('select', { className: 'fselect', value: fitMode, 'aria-label': 'Fit mode', style: INPUT, onChange: function (e) { setFitMode(e.target.value); } },
                        h('option', { value: 'fit' }, 'Fit — whole page/image, white space if needed (recommended)'),
                        h('option', { value: 'fill' }, 'Fill — cover the whole size, crop edges'),
                        h('option', { value: 'stretch' }, 'Stretch — may distort'))) : null),
            /* size */
            h('div', { style: Object.assign({}, CARD, sectionOff || {}) },
                sectionTitle('Reduce file size'),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' }, role: 'group', 'aria-label': 'Compression mode' },
                    h(Chip, { on: compressMode === 'none', onClick: function () { setCompressMode('none'); } }, 'No compression'),
                    h(Chip, { on: compressMode === 'same', onClick: function () { setCompressMode('same'); } }, 'Same quality'),
                    h(Chip, { on: compressMode === 'target', onClick: function () { setCompressMode('target'); } }, 'Target size (KB)'),
                    h(Chip, { on: compressMode === 'quality', onClick: function () { setCompressMode('quality'); } }, 'Quality 1–9')),
                compressMode === 'same' ? h('div', { style: Object.assign({}, HINT, { marginTop: 8 }) },
                    kind === 'pdf' && target === 'pdf'
                        ? 'Original quality kept: PDF pages are copied without re-rendering — text, vectors and embedded images stay untouched, even when you resize or rotate.'
                        : 'Original quality kept: an untouched JPG/PNG/WebP is copied byte-for-byte, and anything resized or rotated is re-encoded at its original JPEG quality — never lowered by a target or slider.') : null,
                compressMode === 'target' ? h('div', { style: { marginTop: 10 } },
                    h('label', { style: LABEL }, 'Get as close as possible to'),
                    h('div', { style: { display: 'flex', gap: 8 } },
                        h('input', { className: 'finput', type: 'number', inputMode: 'numeric', min: '1', value: targetNum, 'aria-label': 'Target size number', style: Object.assign({}, INPUT, { flex: 1 }), onChange: function (e) { setTargetNum(e.target.value); } }),
                        h('select', { className: 'fselect', value: targetUnit, 'aria-label': 'Target size unit', style: Object.assign({}, INPUT, { width: 86, flexShrink: 0 }), onChange: function (e) { setTargetUnit(e.target.value); } },
                            h('option', { value: 'KB' }, 'KB'), h('option', { value: 'MB' }, 'MB'))),
                    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 } },
                        [200, 300, 500, 1024, 2048, 5120].map(function (kb) {
                            return h(Chip, { key: kb, on: targetUnit === 'KB' && Number(targetNum) === kb, onClick: function () { setTargetNum(String(kb)); setTargetUnit('KB'); } }, kb >= 1024 ? (kb / 1024) + ' MB' : kb + ' KB');
                        }))) : null,
                compressMode === 'quality' ? h('div', { style: { marginTop: 10 } },
                    h('label', { style: LABEL }, 'Quality level: ', h('span', { style: { color: 'var(--text)', fontWeight: 600 } }, conversionQualityLabel(Number(qualityLevel)))),
                    h('input', { type: 'range', min: '1', max: '9', step: '1', value: qualityLevel, 'aria-label': 'Quality level 1 to 9', style: { width: '100%', accentColor: 'var(--blue)', minHeight: 40 }, onChange: function (e) { setQualityLevel(Number(e.target.value)); } }),
                    h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text3)' } },
                        h('span', null, '1 · Best quality'), h('span', null, '9 · Smallest file'))) : null),
            /* rotate */
            h('div', { style: Object.assign({}, CARD, sectionOff || {}) },
                sectionTitle('Rotate'),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' }, role: 'group', 'aria-label': 'Rotation degrees clockwise' },
                    [0, 90, 180, 270].map(function (d) {
                        return h(Chip, { key: d, on: rotateDeg === d, onClick: function () { setRotateDeg(d); } }, d === 0 ? '0°' : d + '°');
                    })),
                h('div', { style: Object.assign({}, HINT, { marginTop: 8 }) }, 'Rotation is applied first, then size — 90°/270° swaps width and height.')),
            textOnly ? h('div', { style: HINT }, 'Dimension, size and rotation apply to PDF/JPG/PNG/WebP output — Word, Excel, Text, CSV, Markdown and HTML keep the document content. Scanned pages are OCRed automatically (free, on this device).') : null,
            error ? h('div', { role: 'alert', style: { fontSize: 12.5, color: 'var(--red)', lineHeight: 1.55, border: '1px solid var(--red-dim)', background: 'var(--bg3)', borderRadius: 10, padding: '10px 12px' } }, error) : null,
            busy ? h('div', { style: Object.assign({}, HINT, { display: 'inline-flex', alignItems: 'center', gap: 6 }) },
                h(Icon, { name: 'RefreshCw', size: 13 }), busyText || 'Converting…') : null,
            result ? h('div', { style: Object.assign({}, CARD, { display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'stretch' }) },
                h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
                    h(IconTile, { Icon: Icon, icon: 'Download', tone: 'var(--green)', size: 40 }),
                    h('div', { style: { flex: 1, minWidth: 0 } },
                        h('div', { style: { fontSize: 14, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, result.name),
                        h('div', { style: { fontSize: 12.5, color: 'var(--text2)' } }, formatConversionBytes(originalBytes) + ' → ' + formatConversionBytes(result.blob.size),
                            savedTxt ? h('span', { style: { color: result.saved > 0 ? 'var(--green)' : 'var(--text3)', fontWeight: 700 } }, savedTxt) : null)),
                    h('button', { type: 'button', className: 'btn primary', 'aria-label': 'Download converted file', style: Object.assign({}, BTN_SM, { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: isMobile ? 42 : undefined }), onClick: downloadResult },
                        h(Icon, { name: 'Download', size: 13 }), ' Download')),
                result.previewUrl ? h('img', { src: result.previewUrl, alt: 'Preview of converted file', style: { maxWidth: '100%', maxHeight: 260, borderRadius: 10, border: '1px solid var(--border)', alignSelf: 'center' } }) : null,
                result.detail ? h('div', { style: HINT }, result.detail) : null,
                (result.warnings || []).map(function (w, i) {
                    return h('div', { key: 'w' + i, style: { fontSize: 12, color: 'var(--amber)', lineHeight: 1.55 } }, w);
                }),
                h('button', { type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { alignSelf: 'flex-start' }), onClick: function () { clearPreview(); setResult(null); setFiles([]); } }, 'Convert another file')) : null,
            /* convert action */
            h('button', {
                type: 'button', className: 'btn primary', disabled: busy || !files.length || mixed || kind === 'other',
                'aria-label': 'Convert and download',
                style: { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '11px 16px', fontSize: 14, minHeight: isMobile ? 48 : 40, width: '100%' },
                onClick: doConvert
            }, h(Icon, { name: 'Repeat', size: 14 }), busy ? ' Converting…' : ' Convert & Download'));
        return h(Panel, { title: 'Conversion', icon: 'Repeat', onClose: onClose, initW: 980, initH: 720, storageKey: 'personalconversion' }, body);
    }

    window.DailyPersonalTools = {
        Vault: Vault,
        Splitwise: Splitwise,
        Conversion: Conversion,
        helpers: {
            VAULT_CATEGORIES: VAULT_CATEGORIES,
            normalizeVaultEntry: normalizeVaultEntry,
            validateVaultEntry: validateVaultEntry,
            passwordStrength: passwordStrength,
            generatePassword: generatePassword,
            duplicatePasswordIds: duplicatePasswordIds,
            passwordAgeDays: passwordAgeDays,
            searchVaultEntries: searchVaultEntries,
            vaultCryptoAvailable: vaultCryptoAvailable,
            createSealedVault: createSealedVault,
            openSealedVault: openSealedVault,
            resealVault: resealVault,
            isSealedVault: isSealedVault,
            EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
            expenseCategory: expenseCategory,
            suggestExpenseCategory: suggestExpenseCategory,
            groupIcon: groupIcon,
            GROUP_BACKGROUNDS: GROUP_BACKGROUNDS,
            BG_SHAPES: BG_SHAPES,
            backgroundTheme: backgroundTheme,
            suggestBackground: suggestBackground,
            encodeGroupCode: encodeGroupCode,
            buildGroupInviteText: buildGroupInviteText,
            buildGroupShareUrl: buildGroupShareUrl,
            parseAmountToCents: parseAmountToCents,
            centsToInput: centsToInput,
            formatMoney: formatMoney,
            normalizeExpense: normalizeExpense,
            validateExpense: validateExpense,
            normalizeGroup: normalizeGroup,
            ensureMemberNamed: ensureMemberNamed,
            validateGroup: validateGroup,
            expenseShares: expenseShares,
            computeBalances: computeBalances,
            computeSettlements: computeSettlements,
            groupTotalCents: groupTotalCents,
            settlementSummaryText: settlementSummaryText,
            CONVERSION_FORMATS: CONVERSION_FORMATS,
            conversionKindOf: conversionKindOf,
            conversionTargetsFor: conversionTargetsFor,
            conversionToPt: conversionToPt,
            conversionToPx: conversionToPx,
            resolveConversionPagePt: resolveConversionPagePt,
            resolveConversionImagePx: resolveConversionImagePx,
            formatConversionBytes: formatConversionBytes,
            conversionQualityLabel: conversionQualityLabel,
            pdfTextLines: pdfTextLines,
            docxDocumentXml: docxDocumentXml,
            xlsxSheetXml: xlsxSheetXml,
            xlsxWorkbookXml: xlsxWorkbookXml,
            xlsxWorkbookRelsXml: xlsxWorkbookRelsXml,
            xlsxContentTypesXml: xlsxContentTypesXml,
            xmlEscape: xmlEscape,
            estimateJpegQuality: estimateJpegQuality,
            isJpegBytes: isJpegBytes,
            linesFromPlainText: linesFromPlainText,
            csvFromPages: csvFromPages,
            markdownFromPages: markdownFromPages,
            htmlFromPages: htmlFromPages,
            paginateLines: paginateLines,
            officeDocxLines: officeDocxLines,
            officeSharedStrings: officeSharedStrings,
            officeXlsxRows: officeXlsxRows,
            officePptxLines: officePptxLines,
            officeOdtLines: officeOdtLines,
            officeOdsRows: officeOdsRows,
            CONVERSION_DOCX_PACKAGE: CONVERSION_DOCX_PACKAGE
        }
    };
})();
