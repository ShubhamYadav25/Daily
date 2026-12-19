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
        { key: 'city-night', label: 'City Night', season: 'Monsoon', shape: 'city', sky: 'linear-gradient(180deg,#6366f1 0%,#a855f7 45%,#1e1b4b 100%)', far: '#4c1d95', near: '#111827', words: ['city', 'mumbai', 'delhi', 'bangalore', 'office', 'work', 'party'] },
        { key: 'sunrise-valley', label: 'Sunrise Valley', season: 'Spring', shape: 'hills', sky: 'linear-gradient(180deg,#fbc2eb 0%,#fda4af 35%,#fbbf24 72%,#92400e 100%)', far: '#b45309', near: '#451a03', words: ['sunrise', 'dawn', 'morning', 'valley view'] },
        { key: 'deep-ocean', label: 'Deep Ocean', season: 'Summer', shape: 'waves', sky: 'linear-gradient(180deg,#7dd3fc 0%,#0284c7 45%,#075985 78%,#082f49 100%)', far: '#0369a1', near: '#082f49', words: ['ocean', 'dive', 'underwater', 'andaman', 'lakshadweep', 'snorkel'] },
        { key: 'cherry-blossom', label: 'Cherry Blossom', season: 'Spring', shape: 'hills', sky: 'linear-gradient(180deg,#fce7f3 0%,#f9a8d4 42%,#f472b6 78%,#831843 100%)', far: '#be185d', near: '#500724', words: ['sakura', 'blossom', 'japan', 'pink'] },
        { key: 'emerald-forest', label: 'Emerald Forest', season: 'Monsoon', shape: 'hills', sky: 'linear-gradient(180deg,#a7f3d0 0%,#059669 45%,#064e3b 100%)', far: '#047857', near: '#022c22', words: ['jungle', 'forest walk', 'coorg', 'chikmagalur', 'greenery'] },
        { key: 'volcano-sunset', label: 'Volcano Sunset', season: 'Summer', shape: 'mountains', sky: 'linear-gradient(180deg,#312e81 0%,#be185d 40%,#f97316 75%,#431407 100%)', far: '#7c2d12', near: '#1c0a00', words: ['volcano', 'lava', 'bali', 'sunset trek'] },
        { key: 'misty-lake', label: 'Misty Lake', season: 'Monsoon', shape: 'waves', sky: 'linear-gradient(180deg,#e0f2fe 0%,#7dd3fc 40%,#3b82a6 75%,#0c4a6e 100%)', far: '#0369a1', near: '#082f49', words: ['lake', 'misty lake', 'nainital', 'dal lake'] },
        { key: 'desert-stars', label: 'Desert Stars', season: 'Winter', shape: 'dunes', sky: 'linear-gradient(180deg,#1e1b4b 0%,#4c1d95 35%,#b45309 78%,#451a03 100%)', far: '#92400e', near: '#292524', words: ['desert night', 'stargazing', 'camp desert'] },
        { key: 'pine-snowfall', label: 'Pine Snowfall', season: 'Winter', shape: 'hills', sky: 'linear-gradient(180deg,#e2e8f0 0%,#94a3b8 45%,#475569 100%)', far: '#64748b', near: '#0f172a', words: ['pine', 'snowfall', 'forest snow'] },
        { key: 'rainy-city', label: 'Rainy City', season: 'Monsoon', shape: 'city', sky: 'linear-gradient(180deg,#64748b 0%,#334155 45%,#0ea5e9 82%,#082f49 100%)', far: '#1e293b', near: '#020617', words: ['rainy city', 'pune', 'traffic', 'metro'] },
        { key: 'golden-hour', label: 'Golden Hour', season: 'Autumn', shape: 'mountains', sky: 'linear-gradient(180deg,#fde68a 0%,#f59e0b 38%,#dc2626 78%,#450a0a 100%)', far: '#991b1b', near: '#2a0a0a', words: ['golden hour', 'sunset point', 'evening trek'] }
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

        /* Group ⋯ menu closes on Escape (outside-tap uses a backdrop below) */
        useEffect(function () {
            if (!showGroupMenu) return;
            function onKey(e) { if (e.key === 'Escape') setShowGroupMenu(false); }
            window.addEventListener('keydown', onKey);
            return function () { window.removeEventListener('keydown', onKey); };
        }, [showGroupMenu]);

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
                        width: 34, height: 34, padding: 0, borderRadius: '50%', flexShrink: 0,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        background: 'rgba(13,15,22,0.55)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff'
                    },
                    onClick: onClick
                }, h(Icon, { name: icon, size: 15 }));
            }

            var theme = backgroundTheme(group.backgroundKey);
            var hero = h('div', {
                style: {
                    position: 'relative', borderRadius: 16, overflow: 'hidden', padding: isMobile ? '10px 12px 8px' : '16px 16px 14px',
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
                h('div', { style: { position: 'relative', display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 6 : 13, alignItems: isMobile ? 'stretch' : 'flex-start', minWidth: 0 } },
                    h('div', { style: { display: 'flex', gap: isMobile ? 6 : 13, alignItems: 'flex-start', minWidth: 0 } },
                    h('span', {
                        'aria-hidden': 'true',
                        style: {
                            width: isMobile ? 36 : 56, height: isMobile ? 36 : 56, borderRadius: isMobile ? 10 : 14, flexShrink: 0, display: 'inline-flex',
                            alignItems: 'center', justifyContent: 'center', color: '#fff',
                            background: 'linear-gradient(145deg, #6db3f7 0%, #2f6fe4 60%, #1d4fb8 100%)',
                            boxShadow: '0 6px 18px rgba(10,14,40,0.45)'
                        }
                    }, h(Icon, { name: meta.icon, size: isMobile ? 18 : 27 })),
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
                        h('div', { style: { display: 'flex', alignItems: 'center', marginTop: isMobile ? 5 : 9 } },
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
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: isMobile ? 5 : 8, flexWrap: 'wrap', color: 'rgba(255,255,255,0.88)', fontSize: 11 } },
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
                showGroupMenu ? h('div', { 'aria-hidden': 'true', onClick: function () { setShowGroupMenu(false); }, style: { position: 'fixed', inset: 0, zIndex: 4 } }) : null,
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
                    h(IconTile, { Icon: Icon, icon: cat.icon, tone: cat.tone, size: isMobile ? 32 : 38 }),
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
                                style: { width: isMobile ? 32 : 28, height: isMobile ? 32 : 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, flexShrink: 0 },
                                onClick: function () { openEditExpense(e); }
                            }, h(Icon, { name: 'Pencil', size: 12 })),
                            h('button', {
                                type: 'button', className: 'btn', 'aria-label': 'Delete expense ' + e.title, title: 'Delete',
                                style: { width: isMobile ? 32 : 28, height: isMobile ? 32 : 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, color: 'var(--red)', flexShrink: 0 },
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
        { key: 'html', label: 'HTML' },
        { key: 'pptx', label: 'PowerPoint' },
        { key: 'json', label: 'JSON' },
        { key: 'xml', label: 'XML' },
        { key: 'epub', label: 'EPUB' },
        { key: 'svg', label: 'SVG' },
        { key: 'yaml', label: 'YAML' },
        { key: 'toml', label: 'TOML' },
        { key: 'zip', label: 'ZIP' },
        { key: 'avif', label: 'AVIF' },
        { key: 'bmp', label: 'BMP' },
        { key: 'ico', label: 'ICO' },
        { key: 'gif', label: 'GIF' },
        { key: 'trace', label: 'SVG traced' },
        { key: 'wav', label: 'WAV' },
        { key: 'mp3', label: 'MP3' },
        { key: 'ogg', label: 'OGG' },
        { key: 'm4a', label: 'M4A' },
        { key: 'mp4', label: 'MP4' },
        { key: 'webm', label: 'WebM' },
        { key: 'ttf', label: 'TTF' },
        { key: 'woff', label: 'WOFF' }
    ];
    /* Document/data targets built from grouped text lines (pagesLines). */
    var CONVERSION_TEXT_TARGETS = ['docx', 'xlsx', 'txt', 'csv', 'md', 'html', 'pptx', 'json', 'xml', 'epub'];
    var CONVERSION_OFFICE_EXTS = /\.(docx|xlsx|pptx|odt|ods|odp|txt|md|html|htm|csv)$/;
    var CONVERSION_PAPER_MM = { A4: [210, 297], A5: [148, 210], A6: [105, 148], LETTER: [215.9, 279.4], LEGAL: [215.9, 355.6] };
    var CONVERSION_WIDTH_PRESETS = { W800: 800, W1240: 1240, W2480: 2480 };
    var CONVERSION_QUALITY_JPEG = { 1: 95, 2: 90, 3: 85, 4: 80, 5: 72, 6: 64, 7: 55, 8: 46, 9: 38 };
    var CONVERSION_QUALITY_DPI = { 1: 300, 2: 250, 3: 200, 4: 175, 5: 150, 6: 125, 7: 100, 8: 85, 9: 72 };

    function conversionKindOf(name, type) {
        var ext = ('.' + String(name || '').split('.').pop()).toLowerCase();
        if (ext === '.pdf' || type === 'application/pdf') return 'pdf';
        if (/\.(jpe?g|png|webp|bmp|gif|tiff?|avif|svg|heic|heif)$/.test(ext) || String(type || '').indexOf('image/') === 0) return 'image';
        if (/\.(mp3|wav|ogg|oga|opus|flac|m4a|aac)$/.test(ext) || String(type || '').indexOf('audio/') === 0) return 'audio';
        if (/\.(mp4|webm|mov|mkv|avi|m4v|3gp)$/.test(ext) || String(type || '').indexOf('video/') === 0) return 'video';
        if (ext === '.epub') return 'epub';
        if (/\.(ttf|otf|woff|woff2)$/.test(ext) || String(type || '').indexOf('font/') === 0) return 'font';
        if (CONVERSION_OFFICE_EXTS.test(ext) || /\.(docx|xlsx|pptx|odt|ods|odp)$/.test(ext)) return 'office';
        if (/\.(doc|xls|ppt|rtf)$/.test(ext)) return 'office';
        if (ext === '.zip') return 'archive';
        if (/\.(json|ya?ml|toml|xml)$/.test(ext)) return 'data';
        return 'other';
    }
    function conversionTargetsFor(kind) {
        if (kind === 'pdf') return ['pdf', 'jpg', 'png', 'webp', 'avif', 'docx', 'xlsx', 'txt', 'csv', 'md', 'html', 'pptx', 'json', 'xml', 'epub', 'svg', 'trace', 'extract'];
        /* images: picture formats, SVG wrapper/traced, plus OCR outputs (Tesseract runs on-device) */
        if (kind === 'image') return ['pdf', 'jpg', 'png', 'webp', 'avif', 'bmp', 'ico', 'gif', 'svg', 'trace', 'txt', 'docx', 'xlsx', 'csv', 'md', 'html', 'pptx', 'json', 'xml', 'epub'];
        if (kind === 'audio') return ['wav', 'mp3', 'ogg', 'm4a'];
        if (kind === 'video') return ['mp4', 'webm', 'gif', 'mp3', 'wav', 'jpg', 'png'];
        if (kind === 'epub') return ['pdf', 'docx', 'txt', 'md', 'html', 'pptx', 'json', 'xml', 'epub'];
        if (kind === 'font') return ['ttf', 'woff'];
        /* office files parse to pagesLines, so every text/document builder applies; pdf keeps its text-layout path */
        if (kind === 'office') return ['pdf', 'docx', 'xlsx', 'txt', 'csv', 'md', 'html', 'pptx', 'json', 'xml', 'epub'];
        if (kind === 'archive') return ['extract'];
        if (kind === 'data') return ['json', 'yaml', 'toml', 'xml', 'csv', 'xlsx', 'txt'];
        /* any other file can still be packaged unchanged into a ZIP on this device */
        if (kind === 'other') return ['zip'];
        return [];
    }
    /* "1-3,5" -> sorted unique 1-based page numbers within total; blank -> all pages.
       Throws on malformed / out-of-range input so the user sees the mistake. */
    function parseConversionPageRange(range, total) {
        total = Math.max(0, Number(total) || 0);
        var all = [];
        for (var i = 1; i <= total; i++) all.push(i);
        var s = String(range == null ? '' : range).trim();
        if (!s) return all;
        var picked = {}, parts = s.split(','), pi;
        for (pi = 0; pi < parts.length; pi++) {
            var token = parts[pi].trim();
            if (!token) continue;
            var m = token.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
            if (!m) throw new Error('Page range "' + token + '" is not valid — use pages like 1-3,5.');
            var a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
            if (a < 1 || b < a || b > total) throw new Error('Page range "' + token + '" is outside this file (1–' + total + ').');
            for (var p = a; p <= b; p++) picked[p] = true;
        }
        return all.filter(function (n) { return picked[n]; });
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
    /* ── Proper CSV parsing (quoted commas/quotes/newlines) + row writing ── */
    function parseCsvText(text) {
        var rows = [], row = [], field = '', quoted = false, s = String(text == null ? '' : text), i = 0;
        function endField() { row.push(field); field = ''; }
        function endRow() { endField(); rows.push(row); row = []; }
        while (i < s.length) {
            var ch = s[i];
            if (quoted) {
                if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i += 2; } else { quoted = false; i++; } }
                else { field += ch; i++; }
            } else if (ch === '"' && field === '') { quoted = true; i++; }
            else if (ch === ',') { endField(); i++; }
            else if (ch === '\r') { i++; }
            else if (ch === '\n') { endRow(); i++; }
            else { field += ch; i++; }
        }
        if (quoted) throw new Error('CSV has an unclosed quoted field.');
        if (field !== '' || row.length) endRow();
        return rows.filter(function (r) { return !(r.length === 1 && r[0] === ''); });
    }
    function csvFromRows(rows) {
        function cell(v) {
            var s2 = v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
            return /[",\n]/.test(s2) ? '"' + s2.replace(/"/g, '""') + '"' : s2;
        }
        return (rows || []).map(function (r) { return (r || []).map(cell).join(','); }).join('\n');
    }
    /* Generic data -> flat rows for CSV/XLSX: array of objects (header = union of keys),
       array of arrays, single object (key/value rows), or scalar ([value]). */
    function dataToRows(value) {
        if (Array.isArray(value)) {
            if (!value.length) return [];
            if (value.every(function (v) { return v && typeof v === 'object' && !Array.isArray(v); })) {
                var keys = [];
                value.forEach(function (o) { Object.keys(o).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); }); });
                return [keys].concat(value.map(function (o) { return keys.map(function (k) { return o[k] == null ? '' : o[k]; }); }));
            }
            return value.map(function (v) { return Array.isArray(v) ? v : [v]; });
        }
        if (value && typeof value === 'object') {
            return Object.keys(value).map(function (k) { return [k, value[k] && typeof value[k] === 'object' ? JSON.stringify(value[k]) : value[k]]; });
        }
        return [[value == null ? '' : value]];
    }
    function conversionLineOf(line) {
        if (line && typeof line === 'object') {
            var t = line.text == null ? '' : String(line.text);
            return { text: t, cells: line.cells && line.cells.length ? line.cells.map(function (c) { return String(c == null ? '' : c); }) : [t] };
        }
        var s3 = String(line == null ? '' : line);
        return { text: s3, cells: [s3] };
    }
    function jsonFromPages(pagesLines, stem) {
        return JSON.stringify({
            title: String(stem || ''),
            pages: (pagesLines || []).map(function (lines, pi) {
                return { page: pi + 1, lines: (lines || []).map(conversionLineOf) };
            })
        }, null, 2);
    }
    function xmlFromPages(pagesLines, stem) {
        var out = '<?xml version="1.0" encoding="UTF-8"?>\n<document title="' + xmlEscape(stem || '') + '">';
        (pagesLines || []).forEach(function (lines, pi) {
            out += '<page number="' + (pi + 1) + '">';
            (lines || []).forEach(function (line) {
                var l = conversionLineOf(line);
                out += '<line><text>' + xmlEscape(l.text) + '</text>' + l.cells.map(function (c) { return '<cell>' + xmlEscape(c) + '</cell>'; }).join('') + '</line>';
            });
            out += '</page>';
        });
        return out + '</document>\n';
    }
    function svgWrapperXml(dataUri, w, h) {
        w = Math.max(1, Math.round(Number(w) || 1)); h = Math.max(1, Math.round(Number(h) || 1));
        return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '"><image width="' + w + '" height="' + h + '" preserveAspectRatio="xMidYMid meet" xlink:href="' + xmlEscape(dataUri) + '" href="' + xmlEscape(dataUri) + '"/></svg>';
    }
    /* ── Minimal PPTX builder (one slide per page, text boxes; no images) ── */
    function pptxSlideXml(lines, pageNum) {
        var paras = (lines || []).map(function (line) {
            return '<a:p><a:r><a:t>' + xmlEscape(conversionLineOf(line).text) + '</a:t></a:r></a:p>';
        }).join('') || '<a:p><a:r><a:t></a:t></a:r></a:p>';
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
            '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="274638"/><a:ext cx="8229600" cy="685800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
            '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" b="1" sz="2400"/><a:t>Page ' + (Number(pageNum) || 1) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="1097280"/><a:ext cx="8229600" cy="5029200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
            '<p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>' + paras + '</p:txBody></p:sp>' +
            '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
    }
    var CONVERSION_PPTX_STATIC = {
        theme: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Daily"><a:themeElements><a:clrScheme name="Daily"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Daily"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Daily"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>',
        slideMaster: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="3200"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>',
        slideMasterRels: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>',
        slideLayout: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
        slideLayoutRels: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>',
        slideRels: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>'
    };
    function pptxPresentationXml(count) {
        var slides = '', rels = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>';
        for (var i = 1; i <= count; i++) {
            slides += '<p:sldId id="' + (255 + i) + '" r:id="rId' + (i + 1) + '"/>';
            rels += '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + i + '.xml"/>';
        }
        return {
            presentation: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + slides + '</p:sldIdLst><p:sldSz cx="9144000" cy="6858000" type="screen4x3"/></p:presentation>',
            rels: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels + '</Relationships>'
        };
    }
    function pptxContentTypesXml(count) {
        var out = '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
            '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
            '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
            '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
            '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>';
        for (var i = 1; i <= count; i++) out += '<Override PartName="/ppt/slides/slide' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + out + '</Types>';
    }
    /* EPUB package as [path, content] pairs; mimetype first (stored, per EPUB spec). */
    function epubFiles(pagesLines, stem) {
        stem = String(stem || 'document');
        var chapters = '', spine = '', navItems = '';
        (pagesLines || []).forEach(function (lines, pi) {
            chapters += '<item id="ch' + (pi + 1) + '" href="chapter' + (pi + 1) + '.xhtml" media-type="application/xhtml+xml"/>';
            spine += '<itemref idref="ch' + (pi + 1) + '"/>';
            navItems += '<li><a href="chapter' + (pi + 1) + '.xhtml">Page ' + (pi + 1) + '</a></li>';
        });
        var opf = '<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">daily-conversion</dc:identifier><dc:title>' + xmlEscape(stem) + '</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2024-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' + chapters + '</manifest><spine><itemref idref="nav"/>' + spine + '</spine></package>';
        var files = [
            ['mimetype', 'application/epub+zip'],
            ['META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>']
        ];
        (pagesLines || []).forEach(function (lines, pi) {
            var body = htmlFromPages([lines || []]).replace('<h2>Page 1</h2>', '<h2>Page ' + (pi + 1) + '</h2>');
            files.push(['OEBPS/chapter' + (pi + 1) + '.xhtml', '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Page ' + (pi + 1) + '</title></head><body>\n' + body + '\n</body></html>']);
        });
        files.push(['OEBPS/nav.xhtml', '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>' + xmlEscape(stem) + '</title></head><body><nav epub:type="toc"><ol>' + navItems + '</ol></nav></body></html>']);
        files.push(['OEBPS/content.opf', opf]);
        return files;
    }
    /* ── Data-file conversion (JSON/YAML/TOML/XML/CSV subset, pure JS) ── */
    function dataSplitTopLevel(s, sep) {
        var out = [], depth = 0, quote = '', cur = '', i;
        for (i = 0; i < s.length; i++) {
            var ch = s[i];
            if (quote) { cur += ch; if (ch === quote) quote = ''; continue; }
            if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
            if (ch === '[' || ch === '{') depth++;
            if (ch === ']' || ch === '}') depth--;
            if (ch === sep && depth === 0) { out.push(cur); cur = ''; continue; }
            cur += ch;
        }
        out.push(cur);
        return out;
    }
    function dataScalar(token) {
        var t = String(token == null ? '' : token).trim();
        if (t === '' ) return '';
        if (t[0] === '"' && t[t.length - 1] === '"') { try { return JSON.parse(t); } catch (e) { return t.slice(1, -1); } }
        if (t[0] === "'" && t[t.length - 1] === "'") return t.slice(1, -1).replace(/''/g, "'");
        if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
        if (/^(null|~)$/i.test(t)) return null;
        if (/^-?\d{1,3}(,\d{3})*(\.\d+)?([eE][+-]?\d+)?$/.test(t) || /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
        if (t[0] === '[' && t[t.length - 1] === ']') {
            var inner = t.slice(1, -1).trim();
            return inner ? dataSplitTopLevel(inner, ',').map(dataScalar) : [];
        }
        if (t[0] === '{' && t[t.length - 1] === '}') {
            var body = t.slice(1, -1).trim(), obj = {};
            if (body) dataSplitTopLevel(body, ',').forEach(function (pair) {
                var eq = pair.indexOf('='), co = pair.indexOf(':'), cut = (eq !== -1 && (co === -1 || eq < co)) ? eq : co;
                if (cut === -1) { obj[String(dataScalar(pair))] = null; return; }
                obj[String(dataScalar(pair.slice(0, cut)))] = dataScalar(pair.slice(cut + 1));
            });
            return obj;
        }
        return t;
    }
    function parseSimpleYaml(text) {
        var raw = String(text == null ? '' : text).split(/\r?\n/), entries = [], li;
        for (li = 0; li < raw.length; li++) {
            var line = raw[li].replace(/\t/g, '  '), trimmed = line.trim();
            if (!trimmed || trimmed === '---' || trimmed === '...' || trimmed[0] === '#') continue;
            var hash = line.indexOf(' #');
            if (hash !== -1 && line[0] !== '"' && line[0] !== "'") line = line.slice(0, hash).replace(/\s+$/, '');
            entries.push({ indent: line.length - line.replace(/^ +/, '').length, content: line.trim() });
        }
        if (!entries.length) return null;
        var idx = 0;
        function isItem(e) { return e.content === '-' || e.content.indexOf('- ') === 0; }
        function parseBlock(indent) {
            if (idx >= entries.length) return null;
            if (isItem(entries[idx])) {
                var arr = [];
                while (idx < entries.length && entries[idx].indent === indent && isItem(entries[idx])) {
                    var rest = entries[idx].content.slice(1).trim();
                    if (!rest) {
                        idx++;
                        arr.push(idx < entries.length && entries[idx].indent > indent ? parseBlock(entries[idx].indent) : null);
                    } else if (/^((?:"[^"]+")|(?:'[^']+')|[^:\s][^:]*?)\s*:(?:\s+.*)?$/.test(rest)) {
                        entries[idx] = { indent: indent + 2, content: rest };
                        arr.push(parseBlock(indent + 2));
                    } else { arr.push(dataScalar(rest)); idx++; }
                }
                return arr;
            }
            var obj = {};
            while (idx < entries.length && entries[idx].indent === indent && !isItem(entries[idx])) {
                var m = entries[idx].content.match(/^((?:"[^"]+")|(?:'[^']+')|[^:\s][^:]*?)\s*:(?:\s+(.*))?$/);
                if (!m) throw new Error('YAML line is not understood: ' + entries[idx].content);
                var key = String(dataScalar(m[1])), rest2 = m[2];
                idx++;
                if (rest2 != null && String(rest2).trim() !== '') obj[key] = dataScalar(rest2);
                else if (idx < entries.length && entries[idx].indent > indent) obj[key] = parseBlock(entries[idx].indent);
                else if (idx < entries.length && entries[idx].indent === indent && isItem(entries[idx])) obj[key] = parseBlock(indent);
                else obj[key] = null;
            }
            return obj;
        }
        var value = parseBlock(entries[0].indent);
        if (idx < entries.length) throw new Error('YAML indentation is not consistent near: ' + entries[idx].content);
        return value;
    }
    function yamlScalar(v) {
        if (v == null) return 'null';
        if (typeof v === 'boolean' || typeof v === 'number') return String(v);
        var s4 = String(v);
        if (s4 === '' || /^\s|\s$/.test(s4) || /[\n#:]/.test(s4) || /^(true|false|null|~)$/i.test(s4) || /^-?\d/.test(s4) || /^[-?:,\[\]{}&*!|>'"%@`]/.test(s4)) return JSON.stringify(s4);
        return s4;
    }
    function yamlFromValue(value) {
        function emit(v, ind) {
            var pad = '', i2;
            for (i2 = 0; i2 < ind; i2++) pad += '  ';
            if (Array.isArray(v)) {
                if (!v.length) return [pad + '[]'];
                var lines = [];
                v.forEach(function (item) {
                    if (item && typeof item === 'object') {
                        var sub = emit(item, ind + 1);
                        sub[0] = pad + '- ' + sub[0].slice(pad.length + 2);
                        lines = lines.concat(sub);
                    } else lines.push(pad + '- ' + yamlScalar(item));
                });
                return lines;
            }
            if (v && typeof v === 'object') {
                var keys = Object.keys(v);
                if (!keys.length) return [pad + '{}'];
                var out = [];
                keys.forEach(function (k) {
                    var val = v[k];
                    if (val && typeof val === 'object') {
                        if (Array.isArray(val) && !val.length) out.push(pad + yamlScalar(k) + ': []');
                        else if (!Array.isArray(val) && !Object.keys(val).length) out.push(pad + yamlScalar(k) + ': {}');
                        else { out.push(pad + yamlScalar(k) + ':'); out = out.concat(emit(val, ind + 1)); }
                    } else out.push(pad + yamlScalar(k) + ': ' + yamlScalar(val));
                });
                return out;
            }
            return [pad + yamlScalar(v)];
        }
        return emit(value, 0).join('\n') + '\n';
    }
    function tomlStripComment(line) {
        var quote = '', i;
        for (i = 0; i < line.length; i++) {
            var ch = line[i];
            if (quote) { if (ch === quote) quote = ''; continue; }
            if (ch === '"' || ch === "'") quote = ch;
            else if (ch === '#') return line.slice(0, i).replace(/\s+$/, '');
        }
        return line;
    }
    function parseSimpleToml(text) {
        var root = {}, current = root, lines = String(text == null ? '' : text).split(/\r?\n/), logical = [], li;
        for (li = 0; li < lines.length; li++) {
            var cur = tomlStripComment(lines[li]);
            while (cur.indexOf('[') !== -1 && (cur.match(/\[/g) || []).length > (cur.match(/\]/g) || []).length && li + 1 < lines.length) {
                li++; cur += ' ' + tomlStripComment(lines[li]).trim();
            }
            if (cur.trim()) logical.push(cur.trim());
        }
        function dotted(parts, createArrayTail) {
            var node = root;
            for (var i = 0; i < parts.length; i++) {
                var key = String(dataScalar(parts[i])), last = i === parts.length - 1;
                if (last && createArrayTail) {
                    if (!Array.isArray(node[key])) node[key] = [];
                    var item = {}; node[key].push(item); return item;
                }
                if (Array.isArray(node[key])) node = node[key][node[key].length - 1];
                else {
                    if (!node[key] || typeof node[key] !== 'object') node[key] = {};
                    node = node[key];
                }
            }
            return node;
        }
        logical.forEach(function (line) {
            var arrM = line.match(/^\[\[(.+)\]\]$/), secM = !arrM && line.match(/^\[(.+)\]$/);
            if (arrM) { current = dotted(arrM[1].split('.'), true); return; }
            if (secM) { current = dotted(secM[1].split('.'), false); return; }
            var eq = line.indexOf('=');
            if (eq === -1) throw new Error('TOML line is not understood: ' + line);
            var keys = line.slice(0, eq).split('.'), target = current, ki;
            for (ki = 0; ki < keys.length - 1; ki++) {
                var kk = String(dataScalar(keys[ki]));
                if (!target[kk] || typeof target[kk] !== 'object') target[kk] = {};
                target = target[kk];
            }
            var rawVal = line.slice(eq + 1).trim();
            target[String(dataScalar(keys[keys.length - 1]))] = dataScalar(rawVal.replace(/(\d)_(?=\d)/g, '$1'));
        });
        return root;
    }
    function tomlScalar(v) {
        if (v == null) return '""';
        if (typeof v === 'string') return JSON.stringify(v);
        if (typeof v === 'number' || typeof v === 'boolean') return String(v);
        if (Array.isArray(v)) return '[' + v.map(function (x) { return tomlScalar(x && typeof x === 'object' ? JSON.stringify(x) : x); }).join(', ') + ']';
        return JSON.stringify(v);
    }
    function tomlKey(k) { return /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k); }
    function tomlFromValue(value) {
        var rootObj = (value && typeof value === 'object' && !Array.isArray(value)) ? value : { value: value };
        var out = [];
        function emitTable(obj, path) {
            var scalars = Object.keys(obj).filter(function (k) {
                var v = obj[k];
                return !(v && typeof v === 'object' && (!Array.isArray(v) || (v.length && v.every(function (x) { return x && typeof x === 'object'; }))));
            });
            scalars.forEach(function (k) { out.push(tomlKey(k) + ' = ' + tomlScalar(obj[k])); });
            if (path) out.push('');
            Object.keys(obj).forEach(function (k) {
                var v = obj[k];
                if (v && typeof v === 'object' && !Array.isArray(v)) {
                    var p = path ? path + '.' + tomlKey(k) : tomlKey(k);
                    out.push('[' + p + ']'); emitTable(v, p);
                }
            });
            Object.keys(obj).forEach(function (k) {
                var v = obj[k];
                if (Array.isArray(v) && v.length && v.every(function (x) { return x && typeof x === 'object' && !Array.isArray(x); })) {
                    var p = path ? path + '.' + tomlKey(k) : tomlKey(k);
                    v.forEach(function (item) { out.push('[[' + p + ']]'); emitTable(item, p); });
                }
            });
        }
        emitTable(rootObj, '');
        return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    }
    function parseXmlToValue(xml) {
        var s5 = String(xml == null ? '' : xml).replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
        var rootNode = { tag: '', attrs: {}, children: [], text: '' }, stack = [rootNode], re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/g, m;
        while ((m = re.exec(s5))) {
            if (m[5] != null) { stack[stack.length - 1].text += m[5]; continue; }
            if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
            var node = { tag: m[2], attrs: {}, children: [], text: '' }, are = /([A-Za-z_][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g, am;
            var attrStr = m[3] || '';
            while ((am = are.exec(attrStr))) node.attrs[am[1]] = xmlDecodeEntities(am[2] != null ? am[2] : (am[3] || ''));
            stack[stack.length - 1].children.push(node);
            if (!m[4]) stack.push(node);
        }
        function nodeValue(n) {
            var text = xmlDecodeEntities(n.text).trim();
            if (!n.children.length && !Object.keys(n.attrs).length) return text ? dataScalar(text) : '';
            var obj = {};
            Object.keys(n.attrs).forEach(function (k) { obj['@' + k] = dataScalar(n.attrs[k]); });
            n.children.forEach(function (c) {
                if (obj[c.tag] === undefined) obj[c.tag] = nodeValue(c);
                else { if (!Array.isArray(obj[c.tag])) obj[c.tag] = [obj[c.tag]]; obj[c.tag].push(nodeValue(c)); }
            });
            if (text) obj['#text'] = dataScalar(text);
            return obj;
        }
        if (rootNode.children.length === 1) {
            var r = rootNode.children[0];
            /* <document> is our emitter's synthetic wrapper for multi-key objects: unwrap it so JSON->XML->JSON round-trips */
            if (r.tag === 'document' && !Object.keys(r.attrs).length) return nodeValue(r);
            var outRoot = {}; outRoot[r.tag] = nodeValue(r); return outRoot;
        }
        return { document: rootNode.children.map(nodeValue) };
    }
    function xmlFromValue(value) {
        function elem(tag, v) {
            if (Array.isArray(v)) return v.map(function (x) { return elem(tag, x); }).join('');
            if (v && typeof v === 'object') {
                var attrs = '', inner = '';
                Object.keys(v).forEach(function (k) {
                    if (k[0] === '@') attrs += ' ' + k.slice(1) + '="' + xmlEscape(v[k]) + '"';
                    else if (k === '#text') inner += xmlEscape(v[k]);
                    else inner += elem(k, v[k]);
                });
                return '<' + tag + attrs + '>' + inner + '</' + tag + '>';
            }
            return '<' + tag + '>' + xmlEscape(v == null ? '' : v) + '</' + tag + '>';
        }
        var body;
        if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1) {
            var only = Object.keys(value)[0]; body = elem(only, value[only]);
        } else if (value && typeof value === 'object' && !Array.isArray(value)) {
            body = '<document>' + Object.keys(value).map(function (k) { return elem(k, value[k]); }).join('') + '</document>';
        } else body = elem('document', value);
        return '<?xml version="1.0" encoding="UTF-8"?>\n' + body + '\n';
    }
    function convertDataValue(text, from) {
        if (from === 'json') return JSON.parse(String(text == null ? '' : text));
        if (from === 'yaml' || from === 'yml') return parseSimpleYaml(text);
        if (from === 'toml') return parseSimpleToml(text);
        if (from === 'xml') return parseXmlToValue(text);
        if (from === 'csv') return parseCsvText(text);
        throw new Error('Unsupported data format: ' + from);
    }
    function convertDataText(text, from, target) {
        var value = convertDataValue(text, from);
        if (target === 'json') return JSON.stringify(value, null, 2) + '\n';
        if (target === 'yaml' || target === 'yml') return yamlFromValue(value);
        if (target === 'toml') return tomlFromValue(value);
        if (target === 'xml') return xmlFromValue(value);
        if (target === 'csv') return csvFromRows(dataToRows(value)) + '\n';
        if (target === 'txt') return (typeof value === 'string' ? value : JSON.stringify(value, null, 2)) + '\n';
        throw new Error('Unsupported data target: ' + target);
    }
    /* ── Progress + cancellation plumbing (optional options from the UI) ── */
    function conversionProgress(o, frac, label) {
        if (o && o.onProgress) { try { o.onProgress(Math.max(0, Math.min(1, Number(frac) || 0)), label || ''); } catch (e) { } }
    }
    function throwIfCancelled(o) {
        if (o && o.cancelRef && o.cancelRef.cancelled) throw new Error('Conversion cancelled.');
    }
    /* Group files by conversion kind (for mixed batches in the UI). */
    function groupConversionFiles(files) {
        var groups = {};
        (files || []).forEach(function (f) {
            var k = conversionKindOf(f.name, f.type);
            if (!groups[k]) groups[k] = [];
            groups[k].push(f);
        });
        return groups;
    }
    /* ── TIFF decoding (baseline: uncompressed / PackBits / LZW, 8+16-bit) ── */
    function isTiffBytes(b) {
        return !!b && b.length > 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4D && b[1] === 0x4D && b[2] === 0 && b[3] === 42));
    }
    function isHeicBytes(b) {
        if (!b || b.length < 12) return false;
        var brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
        return /^(heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|mif2|msf1|avif|avis)$/.test(brand);
    }
    function decodeTiffImageData(bytes) {
        var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        var le = b[0] === 0x49;
        function u16(o2) { return dv.getUint16(o2, le); }
        function u32(o2) { return dv.getUint32(o2, le); }
        var ifdOff = u32(4), n = u16(ifdOff), tags = {}, i;
        var typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
        for (i = 0; i < n; i++) {
            var e = ifdOff + 2 + i * 12;
            tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), entry: e };
        }
        function tagValues(tag) {
            var t = tags[tag];
            if (!t) return null;
            var size = (typeSizes[t.type] || 1) * t.count, off = size <= 4 ? t.entry + 8 : u32(t.entry + 8), out = [], k;
            for (k = 0; k < t.count; k++) {
                if (t.type === 3) out.push(u16(off + k * 2));
                else if (t.type === 4) out.push(u32(off + k * 4));
                else if (t.type === 1 || t.type === 7) out.push(b[off + k]);
                else if (t.type === 8) out.push(dv.getInt16(off + k * 2, le));
                else if (t.type === 9) out.push(dv.getInt32(off + k * 4, le));
                else out.push(b[off + k]);
            }
            return out;
        }
        function tagNum(tag, dflt) { var v = tagValues(tag); return v && v.length ? v[0] : dflt; }
        var w = tagNum(256, 0), h = tagNum(257, 0);
        if (!w || !h) throw new Error('TIFF is missing its dimensions.');
        var bitsArr = tagValues(258) || [8], bits = bitsArr[0];
        if (bits !== 8 && bits !== 16) throw new Error('This TIFF uses ' + bits + '-bit samples — 8/16-bit TIFFs are supported here.');
        var spp = tagNum(277, 1), compression = tagNum(259, 1), photo = tagNum(262, 2);
        var planar = tagNum(284, 1), rowsPerStrip = tagNum(278, h) || h;
        var stripOffs = tagValues(273) || [], stripCounts = tagValues(279) || [];
        if (!stripOffs.length) throw new Error('TIFF has no image strips.');
        function packBitsDecode(data, expected) {
            var out = new Uint8Array(expected), oi = 0, p = 0;
            while (p < data.length && oi < expected) {
                var hdr = data[p++];
                if (hdr > 127) hdr -= 256;
                if (hdr >= 0) { var len = hdr + 1; out.set(data.subarray(p, p + len), oi); p += len; oi += len; }
                else if (hdr !== -128) { var len2 = 1 - hdr, val = data[p++]; for (var k2 = 0; k2 < len2 && oi < expected; k2++) out[oi++] = val; }
            }
            return out;
        }
        function lzwDecode(data, expected) {
            var out = new Uint8Array(expected), oi = 0, bitPos = 0;
            function readCode(len) {
                var code = 0, bitsLeft = len;
                while (bitsLeft > 0) {
                    var byteIdx = bitPos >> 3, bitIdx = 7 - (bitPos & 7), take = Math.min(bitsLeft, bitIdx + 1);
                    var shift = bitIdx - take + 1;
                    code = (code << take) | ((data[byteIdx] >> shift) & ((1 << take) - 1));
                    bitPos += take; bitsLeft -= take;
                }
                return code;
            }
            var dict, codeLen, nextCode, prev = null;
            function reset() {
                dict = [];
                for (var i2 = 0; i2 < 256; i2++) dict.push([i2]);
                dict.push(null, null); /* clear, EOI */
                codeLen = 9; nextCode = 258; prev = null;
            }
            reset();
            while (bitPos + codeLen <= data.length * 8 && oi < expected) {
                var code = readCode(codeLen);
                if (code === 256) { reset(); continue; }
                if (code === 257) break;
                var entry;
                if (dict[code]) entry = dict[code];
                else if (prev && code === nextCode) entry = prev.concat(prev[0]);
                else throw new Error('Corrupt LZW data in TIFF.');
                out.set(entry, oi); oi += entry.length;
                if (prev) {
                    dict[nextCode] = prev.concat(entry[0]); nextCode++;
                    if (nextCode === (1 << codeLen) - 1 && codeLen < 12) codeLen++; /* TIFF early-change */
                }
                prev = entry;
            }
            return out;
        }
        var bytesPerSample = bits / 8, planeCount = planar === 2 ? spp : 1;
        var rawChunks = [];
        for (i = 0; i < stripOffs.length; i++) {
            var seg = b.subarray(stripOffs[i], stripOffs[i] + (stripCounts[i] || 0)), expected = w * (planar === 2 ? 1 : spp) * Math.min(rowsPerStrip, h) * bytesPerSample;
            /* last strip of each plane may be shorter (fewer rows) */
            var rowsThis = Math.min(rowsPerStrip, h - (Math.floor(i / planeCount) * rowsPerStrip)), exp2 = w * (planar === 2 ? 1 : spp) * rowsThis * bytesPerSample;
            if (compression === 1) rawChunks.push(seg.subarray(0, exp2));
            else if (compression === 32773) rawChunks.push(packBitsDecode(seg, exp2));
            else if (compression === 5) rawChunks.push(lzwDecode(seg, exp2));
            else throw new Error('TIFF compression ' + compression + ' is not supported here (use uncompressed, PackBits or LZW TIFF).');
            expected = exp2;
        }
        /* sample values: interleaved (planar 1) or plane-major (planar 2) */
        var conv = new Uint8Array(rawChunks.reduce(function (s3, c2) { return s3 + c2.length; }, 0)), co = 0;
        rawChunks.forEach(function (c2) { conv.set(c2, co); co += c2.length; });
        var totalSamples = w * h * spp, sampleVals = new Array(totalSamples);
        function sampleAt(idx) {
            if (bits === 8) return conv[idx];
            return le ? (conv[idx * 2] | (conv[idx * 2 + 1] << 8)) : ((conv[idx * 2] << 8) | conv[idx * 2 + 1]);
        }
        /* predictor 2 (horizontal differencing), per row, per plane when planar */
        if (tagNum(317, 1) === 2) {
            var planeSamples = planar === 2 ? w * h : totalSamples, p;
            for (p = 0; p < planeCount; p++) {
                var baseS = planar === 2 ? p * w * h : 0, strideS = planar === 2 ? 1 : spp, maxV = bits === 16 ? 65535 : 255;
                for (var y2 = 0; y2 < h; y2++) for (var x2 = strideS; x2 < w * strideS; x2++) {
                    var idx2 = baseS + y2 * w * strideS + x2;
                    var cur = sampleAt(idx2), left = sampleAt(idx2 - strideS);
                    sampleVals[idx2] = (cur + left) % (maxV + 1);
                }
            }
            for (i = 0; i < totalSamples; i++) if (sampleVals[i] === undefined) sampleVals[i] = sampleAt(i);
        } else { for (i = 0; i < totalSamples; i++) sampleVals[i] = sampleAt(i); }
        function samp(x3, y3, c3) {
            return sampleVals[planar === 2 ? c3 * w * h + y3 * w + x3 : (y3 * w + x3) * spp + c3];
        }
        function to8(v3) { return bits === 16 ? Math.round(v3 / 257) : v3; }
        var cmap = tagValues(320), data = new Uint8ClampedArray(w * h * 4), px = 0;
        for (var y3 = 0; y3 < h; y3++) for (var x3 = 0; x3 < w; x3++) {
            var r, g, bl, a = 255;
            if (photo === 3 && cmap) {
                var ci = samp(x3, y3, 0), n2 = 1 << bits;
                r = to8(cmap[ci] >>> 0) >> 0; g = to8(cmap[n2 + ci]); bl = to8(cmap[2 * n2 + ci]);
                r = cmap[ci] >> 8; g = cmap[n2 + ci] >> 8; bl = cmap[2 * n2 + ci] >> 8;
            } else if (spp === 1) {
                var gv = to8(samp(x3, y3, 0)); if (photo === 0) gv = 255 - gv;
                r = g = bl = gv;
            } else if (spp === 2) {
                var gv2 = to8(samp(x3, y3, 0)); if (photo === 0) gv2 = 255 - gv2;
                r = g = bl = gv2; a = to8(samp(x3, y3, 1));
            } else {
                r = to8(samp(x3, y3, 0)); g = to8(samp(x3, y3, 1)); bl = to8(samp(x3, y3, 2));
                if (spp >= 4) a = to8(samp(x3, y3, 3));
            }
            data[px++] = r; data[px++] = g; data[px++] = bl; data[px++] = a;
        }
        return { width: w, height: h, data: data };
    }
    /* ── BMP / ICO encoders (pure) ── */
    function bmpFromImageData(width, height, rgba, withAlpha) {
        var bpp = withAlpha ? 32 : 24, rowBytes = Math.ceil(width * (bpp / 8) / 4) * 4, imgSize = rowBytes * height;
        var size = 54 + imgSize, out = new Uint8Array(size), dv = new DataView(out.buffer);
        out[0] = 0x42; out[1] = 0x4D;
        dv.setUint32(2, size, true); dv.setUint32(10, 54, true); dv.setUint32(14, 40, true);
        dv.setInt32(18, width, true); dv.setInt32(22, height, true); dv.setUint16(26, 1, true); dv.setUint16(28, bpp, true);
        dv.setUint32(34, imgSize, true); dv.setInt32(38, 2835, true); dv.setInt32(42, 2835, true);
        var bytesPerPx = bpp / 8;
        for (var y4 = 0; y4 < height; y4++) {
            var srcRow = (height - 1 - y4) * width * 4, dstRow = 54 + y4 * rowBytes;
            for (var x4 = 0; x4 < width; x4++) {
                var si = srcRow + x4 * 4, di = dstRow + x4 * bytesPerPx;
                out[di] = rgba[si + 2]; out[di + 1] = rgba[si + 1]; out[di + 2] = rgba[si];
                if (withAlpha) out[di + 3] = rgba[si + 3];
            }
        }
        return out;
    }
    function icoFromPngs(entries) {
        var count = entries.length, header = 6 + count * 16, total = header, offsets = [], i;
        entries.forEach(function (e) { offsets.push(total); total += e.png.length; });
        var out = new Uint8Array(total), dv = new DataView(out.buffer);
        dv.setUint16(2, 1, true); dv.setUint16(4, count, true);
        entries.forEach(function (e, idx) {
            var o3 = 6 + idx * 16;
            out[o3] = e.width >= 256 ? 0 : e.width; out[o3 + 1] = e.height >= 256 ? 0 : e.height;
            dv.setUint16(o3 + 4, 1, true); dv.setUint16(o3 + 6, 32, true);
            dv.setUint32(o3 + 8, e.png.length, true); dv.setUint32(o3 + 12, offsets[idx], true);
            out.set(e.png, offsets[idx]);
        });
        return out;
    }
    /* ── WAV encoding (PCM16) from an AudioBuffer-like object ── */
    function audioBufferToWavBytes(buffer) {
        var channels = Math.min(2, buffer.numberOfChannels || 1), len = buffer.length, sr = buffer.sampleRate;
        var chanData = [];
        for (var c4 = 0; c4 < channels; c4++) chanData.push(buffer.getChannelData(c4));
        var dataSize = len * channels * 2, out = new Uint8Array(44 + dataSize), dv = new DataView(out.buffer);
        function wStr(o4, s4) { for (var i3 = 0; i3 < s4.length; i3++) out[o4 + i3] = s4.charCodeAt(i3); }
        wStr(0, 'RIFF'); dv.setUint32(4, 36 + dataSize, true); wStr(8, 'WAVE');
        wStr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, channels, true);
        dv.setUint32(24, sr, true); dv.setUint32(28, sr * channels * 2, true); dv.setUint16(32, channels * 2, true); dv.setUint16(34, 16, true);
        wStr(36, 'data'); dv.setUint32(40, dataSize, true);
        var p4 = 44;
        for (var i4 = 0; i4 < len; i4++) for (var c5 = 0; c5 < channels; c5++) {
            var v = Math.max(-1, Math.min(1, chanData[c5][i4] || 0));
            dv.setInt16(p4, Math.round(v < 0 ? v * 0x8000 : v * 0x7FFF), true); p4 += 2;
        }
        return out;
    }
    /* ── Unicode safety for pdf-lib StandardFonts (WinAnsi, Latin-1-ish) ── */
    function isWinAnsiSafeText(s) {
        var str = String(s == null ? '' : s);
        for (var i5 = 0; i5 < str.length; i5++) {
            var code = str.charCodeAt(i5);
            if (code > 255 || (code >= 127 && code <= 159)) return false;
        }
        return true;
    }
    function pagesLinesNeedUnicode(pagesLines) {
        var found = false;
        (pagesLines || []).forEach(function (ls) { (ls || []).forEach(function (l) { if (!isWinAnsiSafeText(typeof l === 'string' ? l : (l && l.text) || '')) found = true; }); });
        return found;
    }
    /* ── Crop percentages -> pixel rect (clamped) ── */
    function resolveConversionCropRect(w, h, left, top, right, bottom) {
        function pct(v) { var n2 = Number(v) || 0; return Math.max(0, Math.min(90, n2)); }
        var x5 = Math.round(w * pct(left) / 100), y5 = Math.round(h * pct(top) / 100);
        var rw = Math.round(w * pct(right) / 100), rh = Math.round(h * pct(bottom) / 100);
        if (x5 > w - 1) x5 = w - 1;
        if (y5 > h - 1) y5 = h - 1;
        var cw = Math.max(1, w - x5 - rw), ch = Math.max(1, h - y5 - rh);
        return { x: x5, y: y5, width: cw, height: ch };
    }
    /* ── OCR languages ── */
    var CONVERSION_OCR_LANGS = [
        { code: 'eng', label: 'English' }, { code: 'hin', label: 'Hindi' },
        { code: 'eng+hin', label: 'English + Hindi' }, { code: 'spa', label: 'Spanish' },
        { code: 'fra', label: 'French' }, { code: 'deu', label: 'German' }, { code: 'ara', label: 'Arabic' }
    ];
    function ocrLangsFor(code) {
        var known = CONVERSION_OCR_LANGS.map(function (l) { return l.code; });
        var c2 = known.indexOf(code) !== -1 ? code : 'eng';
        return c2.split('+').filter(Boolean);
    }
    /* ── EPUB spine parsing (pure) ── */
    function epubSpinePaths(containerXml, opfXml) {
        var cm = String(containerXml || '').match(/full-path="([^"]+)"/);
        var rootPath = cm ? cm[1] : 'OEBPS/content.opf';
        var opfDir = rootPath.indexOf('/') !== -1 ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1) : '';
        var manifest = {}, itemRe = /<item\b[^>]*>/g, im;
        var opf = String(opfXml || '');
        while ((im = itemRe.exec(opf))) {
            var idM = im[0].match(/\bid="([^"]+)"/), hrefM = im[0].match(/\bhref="([^"]+)"/);
            if (idM && hrefM) manifest[idM[1]] = hrefM[1];
        }
        var paths = [], refRe = /<itemref\b[^>]*\bidref="([^"]+)"/g, rm2;
        while ((rm2 = refRe.exec(opf))) { if (manifest[rm2[1]]) paths.push((opfDir + manifest[rm2[1]]).replace(/\.\//g, '')); }
        if (!paths.length) Object.keys(manifest).forEach(function (k) { paths.push(opfDir + manifest[k]); });
        return { rootPath: rootPath, paths: paths };
    }
    /* ── Unit / currency / timezone conversion (pure) ── */
    var CONVERSION_UNIT_CATEGORIES = {
        Length: { mm: { name: 'Millimetres', factor: 0.001 }, cm: { name: 'Centimetres', factor: 0.01 }, m: { name: 'Metres', factor: 1 }, km: { name: 'Kilometres', factor: 1000 }, in: { name: 'Inches', factor: 0.0254 }, ft: { name: 'Feet', factor: 0.3048 }, yd: { name: 'Yards', factor: 0.9144 }, mi: { name: 'Miles', factor: 1609.344 } },
        Weight: { mg: { name: 'Milligrams', factor: 0.000001 }, g: { name: 'Grams', factor: 0.001 }, kg: { name: 'Kilograms', factor: 1 }, t: { name: 'Tonnes', factor: 1000 }, oz: { name: 'Ounces', factor: 0.028349523125 }, lb: { name: 'Pounds', factor: 0.45359237 } },
        Temperature: { C: { name: 'Celsius (°C)' }, F: { name: 'Fahrenheit (°F)' }, K: { name: 'Kelvin (K)' } },
        Area: { mm2: { name: 'Sq millimetres', factor: 0.000001 }, cm2: { name: 'Sq centimetres', factor: 0.0001 }, m2: { name: 'Sq metres', factor: 1 }, ha: { name: 'Hectares', factor: 10000 }, km2: { name: 'Sq kilometres', factor: 1000000 }, in2: { name: 'Sq inches', factor: 0.00064516 }, ft2: { name: 'Sq feet', factor: 0.09290304 }, ac: { name: 'Acres', factor: 4046.8564224 }, mi2: { name: 'Sq miles', factor: 2589988.110336 } },
        Volume: { ml: { name: 'Millilitres', factor: 0.001 }, l: { name: 'Litres', factor: 1 }, tsp: { name: 'Teaspoons', factor: 0.00492892159375 }, tbsp: { name: 'Tablespoons', factor: 0.01478676478125 }, floz: { name: 'Fluid ounces', factor: 0.0295735295625 }, cup: { name: 'Cups (US)', factor: 0.2365882365 }, gal: { name: 'Gallons (US)', factor: 3.785411784 }, m3: { name: 'Cubic metres', factor: 1000 } },
        Speed: { 'm/s': { name: 'Metres/sec', factor: 1 }, 'km/h': { name: 'Km/hour', factor: 1 / 3.6 }, mph: { name: 'Miles/hour', factor: 0.44704 }, 'ft/s': { name: 'Feet/sec', factor: 0.3048 }, kn: { name: 'Knots', factor: 0.514444444 } },
        Time: { ms: { name: 'Milliseconds', factor: 0.001 }, s: { name: 'Seconds', factor: 1 }, min: { name: 'Minutes', factor: 60 }, h: { name: 'Hours', factor: 3600 }, d: { name: 'Days', factor: 86400 }, wk: { name: 'Weeks', factor: 604800 }, yr: { name: 'Years', factor: 31557600 } },
        Data: { bit: { name: 'Bits', factor: 0.125 }, B: { name: 'Bytes', factor: 1 }, KB: { name: 'Kilobytes', factor: 1000 }, MB: { name: 'Megabytes', factor: 1000000 }, GB: { name: 'Gigabytes', factor: 1e9 }, TB: { name: 'Terabytes', factor: 1e12 }, KiB: { name: 'Kibibytes', factor: 1024 }, MiB: { name: 'Mebibytes', factor: 1048576 }, GiB: { name: 'Gibibytes', factor: 1073741824 }, TiB: { name: 'Tebibytes', factor: 1099511627776 } },
        Pressure: { Pa: { name: 'Pascals', factor: 1 }, hPa: { name: 'Hectopascals', factor: 100 }, kPa: { name: 'Kilopascals', factor: 1000 }, bar: { name: 'Bar', factor: 100000 }, psi: { name: 'PSI', factor: 6894.757293168 }, mmHg: { name: 'mmHg', factor: 133.322387415 } },
        Energy: { J: { name: 'Joules', factor: 1 }, kJ: { name: 'Kilojoules', factor: 1000 }, cal: { name: 'Calories', factor: 4.184 }, kcal: { name: 'Kilocalories', factor: 4184 }, kWh: { name: 'Kilowatt-hours', factor: 3600000 }, BTU: { name: 'BTU', factor: 1055.05585262 } },
        Angle: { deg: { name: 'Degrees', factor: Math.PI / 180 }, rad: { name: 'Radians', factor: 1 }, grad: { name: 'Gradians', factor: Math.PI / 200 }, turn: { name: 'Turns', factor: Math.PI * 2 } }
    };
    var CONVERSION_CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD', 'CAD', 'CHF', 'CNY', 'AED', 'SAR', 'PKR', 'BDT', 'LKR', 'NPR', 'SGD', 'HKD', 'NZD', 'ZAR', 'BRL', 'KRW', 'TRY', 'RUB', 'SEK', 'NOK', 'DKK', 'PLN', 'THB', 'MYR', 'IDR'];
    /* Approximate units-per-USD, bundled for offline use; UI refreshes live rates when online. */
    var CONVERSION_FALLBACK_RATES = { USD: 1, EUR: 0.92, GBP: 0.79, INR: 83.3, JPY: 156, AUD: 1.52, CAD: 1.36, CHF: 0.88, CNY: 7.24, AED: 3.67, SAR: 3.75, PKR: 278, BDT: 110, LKR: 297, NPR: 133, SGD: 1.34, HKD: 7.82, NZD: 1.64, ZAR: 18.2, BRL: 5.1, KRW: 1360, TRY: 32.5, RUB: 89, SEK: 10.4, NOK: 10.6, DKK: 6.87, PLN: 3.95, THB: 36.5, MYR: 4.7, IDR: 16200 };
    function convertUnitValue(category, from, to, value, rates) {
        var v = Number(value);
        if (!isFinite(v)) return NaN;
        if (category === 'Temperature') {
            var c = from === 'C' ? v : from === 'F' ? (v - 32) * 5 / 9 : v - 273.15;
            return to === 'C' ? c : to === 'F' ? c * 9 / 5 + 32 : c + 273.15;
        }
        if (category === 'Currency') {
            var r = rates && rates[from] && rates[to] ? rates : CONVERSION_FALLBACK_RATES;
            if (!r[from] || !r[to]) return NaN;
            return v / r[from] * r[to];
        }
        var cat = CONVERSION_UNIT_CATEGORIES[category];
        if (!cat || !cat[from] || !cat[to]) return NaN;
        return v * cat[from].factor / cat[to].factor;
    }
    function formatConvertedValue(v) {
        if (v == null || !isFinite(v)) return '—';
        var a = Math.abs(v);
        if (a !== 0 && (a >= 1e12 || a < 1e-7)) return v.toExponential(6);
        return String(parseFloat(v.toPrecision(10)));
    }
    var CONVERSION_TIMEZONE_FALLBACK = ['UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Tokyo', 'Asia/Singapore', 'Australia/Sydney'];
    function conversionTimezones() {
        try {
            if (Intl.supportedValuesOf) {
                var z2 = Intl.supportedValuesOf('timeZone');
                if (z2 && z2.length) {
                    /* ensure UI defaults are always present even if ICU lists an alias instead (e.g. Asia/Calcutta vs Asia/Kolkata) */
                    CONVERSION_TIMEZONE_FALLBACK.forEach(function (zf) { if (z2.indexOf(zf) === -1) z2.push(zf); });
                    return z2;
                }
            }
        } catch (e) { }
        return CONVERSION_TIMEZONE_FALLBACK.slice();
    }
    function formatZonedTime(ms, zone) {
        return new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(ms));
    }
    /* ── Font helpers: SFNT/WOFF (TTF/OTF <-> WOFF; WOFF2 needs brotli transforms) ── */
    function fontChecksum(bytes) {
        var sum = 0, len = bytes.length, padded = Math.ceil(len / 4) * 4, i;
        for (i = 0; i < padded; i += 4) {
            var word = 0;
            for (var k3 = 0; k3 < 4; k3++) { var idx3 = i + k3; word = (word << 8) | (idx3 < len ? bytes[idx3] : 0); }
            sum = (sum + word) >>> 0;
        }
        return sum >>> 0;
    }
    function parseSfntTableDir(bytes) {
        var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        if (b.length < 12) throw new Error('Font file is too small.');
        var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        var flavor = dv.getUint32(0), num = dv.getUint16(4), tables = [], i;
        for (i = 0; i < num; i++) {
            var o6 = 12 + i * 16, tag = String.fromCharCode(b[o6], b[o6 + 1], b[o6 + 2], b[o6 + 3]);
            tables.push({ tag: tag, checksum: dv.getUint32(o6 + 4), offset: dv.getUint32(o6 + 8), length: dv.getUint32(o6 + 12) });
        }
        return { flavor: flavor, tables: tables, bytes: b };
    }
    function assembleSfnt(flavor, tableList) {
        /* tableList: [{tag, data:Uint8Array}] in directory order; recomputes checksums + head adjustment. */
        var count = tableList.length, headerLen = 12 + count * 16, offset = headerLen, prepared = [], i;
        tableList.forEach(function (t) {
            var paddedLen = Math.ceil(t.data.length / 4) * 4;
            prepared.push({ tag: t.tag, data: t.data, offset: offset, paddedLen: paddedLen });
            offset += paddedLen;
        });
        var out = new Uint8Array(offset), dv = new DataView(out.buffer);
        dv.setUint32(0, flavor >>> 0);
        dv.setUint16(4, count);
        var maxPow = 1, log2 = 0;
        while (maxPow * 2 <= count) { maxPow *= 2; log2++; }
        dv.setUint16(6, maxPow * 16); dv.setUint16(8, log2); dv.setUint16(10, count * 16 - maxPow * 16);
        prepared.forEach(function (t, idx) {
            var o7 = 12 + idx * 16;
            for (var k4 = 0; k4 < 4; k4++) out[o7 + k4] = t.tag.charCodeAt(k4) & 0xFF;
            var copy = t.data.slice();
            if (t.tag === 'head' && copy.length >= 12) { copy[8] = copy[9] = copy[10] = copy[11] = 0; }
            dv.setUint32(o7 + 4, fontChecksum(t.tag === 'head' ? copy : t.data));
            dv.setUint32(o7 + 8, t.offset); dv.setUint32(o7 + 12, t.data.length);
            out.set(t.data, t.offset);
        });
        var adjIdx = -1;
        prepared.forEach(function (t, idx) { if (t.tag === 'head') adjIdx = idx; });
        if (adjIdx !== -1) {
            var headOff = prepared[adjIdx].offset;
            if (prepared[adjIdx].data.length >= 12) {
                dv.setUint32(headOff + 8, (0xB1B0AFBA - fontChecksum(out) + 0x100000000) >>> 0);
            }
        }
        return out;
    }
    function parseWoffHeader(bytes) {
        var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        if (b.length < 44 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'wOFF') throw new Error('Not a WOFF file.');
        var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        return {
            signature: 'wOFF', flavor: dv.getUint32(4), length: dv.getUint32(8), numTables: dv.getUint16(12),
            reserved: dv.getUint16(14), totalSfntSize: dv.getUint32(16), majorVersion: dv.getUint16(20), minorVersion: dv.getUint16(22),
            metaOffset: dv.getUint32(24), metaLength: dv.getUint32(28), metaOrigLength: dv.getUint32(32),
            privOffset: dv.getUint32(36), privLength: dv.getUint32(40)
        };
    }
    function zlibStreamCompress(data, decompress) {
        if (typeof CompressionStream === 'undefined' && typeof DecompressionStream === 'undefined') return Promise.reject(new Error('This browser cannot compress/decompress font tables (CompressionStream unavailable).'));
        var StreamCtor = decompress ? DecompressionStream : CompressionStream;
        if (typeof StreamCtor === 'undefined') return Promise.reject(new Error('This browser lacks ' + (decompress ? 'Decompression' : 'Compression') + 'Stream for font tables.'));
        var stream = new Blob([data]).stream().pipeThrough(new StreamCtor('deflate'));
        return new Response(stream).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
    }
    function rebuildSfntFromWoff(bytes) {
        var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), hdr = parseWoffHeader(b);
        var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), tables = [], p5 = 44, i;
        var entries = [];
        for (i = 0; i < hdr.numTables; i++) {
            var tag = String.fromCharCode(b[p5], b[p5 + 1], b[p5 + 2], b[p5 + 3]);
            entries.push({ tag: tag, offset: dv.getUint32(p5 + 4), compLen: dv.getUint32(p5 + 8), origLen: dv.getUint32(p5 + 12), origChecksum: dv.getUint32(p5 + 16) });
            p5 += 20;
        }
        var chain = Promise.resolve();
        entries.forEach(function (e) {
            chain = chain.then(function () {
                var comp = b.subarray(e.offset, e.offset + e.compLen);
                var done = e.compLen === e.origLen ? Promise.resolve(comp.slice()) : zlibStreamCompress(comp, true);
                return done.then(function (data) {
                    if (data.length !== e.origLen) throw new Error('WOFF table ' + e.tag + ' decompressed to ' + data.length + ' bytes (expected ' + e.origLen + ').');
                    tables.push({ tag: e.tag, data: data });
                });
            });
        });
        return chain.then(function () { return assembleSfnt(hdr.flavor, tables); });
    }
    function encodeWoffFromSfnt(sfntBytes) {
        var parsed = parseSfntTableDir(sfntBytes), b = parsed.bytes, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        var headTable = null;
        parsed.tables.forEach(function (t) { if (t.tag === 'head') headTable = t; });
        var major = 1, minor = 0;
        if (headTable && headTable.length >= 8) { var rev = dv.getUint32(headTable.offset); major = rev >>> 16; minor = rev & 0xFFFF; }
        var compressed = [];
        var chain = Promise.resolve();
        parsed.tables.forEach(function (t) {
            chain = chain.then(function () {
                var data = b.subarray(t.offset, t.offset + t.length);
                var attempt = zlibStreamCompress(data, false).catch(function () { return data.slice(); });
                return attempt.then(function (comp) { compressed.push({ tag: t.tag, comp: comp.length < data.length ? comp : data.slice(), origLen: data.length, checksum: t.checksum }); });
            });
        });
        return chain.then(function () {
            var dirLen = 44 + compressed.length * 20, offset = dirLen, totalSfnt = 12 + compressed.length * 16;
            compressed.forEach(function (c2) { c2.offset = offset; offset += c2.comp.length; totalSfnt += Math.ceil(c2.origLen / 4) * 4; });
            var out = new Uint8Array(offset), odv = new DataView(out.buffer);
            function wStr2(o8, s6) { for (var i6 = 0; i6 < s6.length; i6++) out[o8 + i6] = s6.charCodeAt(i6); }
            wStr2(0, 'wOFF'); odv.setUint32(4, parsed.flavor >>> 0); odv.setUint32(8, out.length);
            odv.setUint16(12, compressed.length); odv.setUint16(14, 0); odv.setUint32(16, totalSfnt);
            odv.setUint16(20, major); odv.setUint16(22, minor);
            compressed.forEach(function (c3, idx) {
                var o9 = 44 + idx * 20;
                wStr2(o9, c3.tag); odv.setUint32(o9 + 4, c3.offset); odv.setUint32(o9 + 8, c3.comp.length);
                odv.setUint32(o9 + 12, c3.origLen); odv.setUint32(o9 + 16, c3.checksum);
                out.set(c3.comp, c3.offset);
            });
            return out;
        });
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
    /* ── Lazy GIF encoder (gif.js), SVG tracer (imagetracer.js) ── */
    function loadGifLib() {
        return loadConversionScript('GIF', 'https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.js').then(function () {
            if (!window.__dailyGifWorkerUrl) {
                if (!window.__dailyGifWorkerPromise) {
                    window.__dailyGifWorkerPromise = fetch('https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.worker.js').then(function (r) {
                        if (!r.ok) throw new Error('gif worker download failed (' + r.status + ')');
                        return r.text();
                    }).then(function (t) {
                        window.__dailyGifWorkerUrl = URL.createObjectURL(new Blob([t], { type: 'application/javascript' }));
                        return window.__dailyGifWorkerUrl;
                    });
                }
                return window.__dailyGifWorkerPromise;
            }
            return window.__dailyGifWorkerUrl;
        });
    }
    function createGifBlob(frames, width, height, o) {
        return loadGifLib().then(function (workerUrl) {
            return new Promise(function (resolve, reject) {
                var gif, settled = false;
                try { gif = new window.GIF({ workers: 2, quality: 10, width: width, height: height, workerScript: workerUrl }); }
                catch (e) { reject(new Error('GIF encoder failed to start.')); return; }
                var poll = setInterval(function () {
                    if (o && o.cancelRef && o.cancelRef.cancelled && !settled) {
                        settled = true; clearInterval(poll);
                        try { gif.abort(); } catch (e) { }
                        reject(new Error('Conversion cancelled.'));
                    }
                }, 200);
                frames.forEach(function (f) { gif.addFrame(f.canvas, { copy: true, delay: f.delay || 120 }); });
                gif.on('finished', function (blob) { if (!settled) { settled = true; clearInterval(poll); resolve(blob); } });
                gif.render();
            });
        }).catch(function (e) { throw new Error('GIF encoder could not be loaded (' + String((e && e.message) || e) + '). Check your connection and retry.'); });
    }
    function encodeGifCanvas(canvas, o) {
        var src = canvas;
        if (!o.keepAlpha) {
            var wc = conversionCanvas(canvas.width, canvas.height), wctx = wc.getContext('2d');
            wctx.fillStyle = '#ffffff'; wctx.fillRect(0, 0, wc.width, wc.height); wctx.drawImage(canvas, 0, 0);
            src = wc;
        }
        return createGifBlob([{ canvas: src, delay: 120 }], src.width, src.height, o).then(function (blob) {
            return { blob: blob, format: 'gif', detail: 'GIF (first frame)' };
        });
    }
    function traceSvgCanvas(canvas) {
        return loadConversionScript('ImageTracer', 'https://cdn.jsdelivr.net/npm/imagetracerjs@1.2.6/imagetracer_v1.2.6.js').then(function () {
            var tracer = window.ImageTracer;
            if (!tracer || !tracer.imagedataToSVG) throw new Error('SVG tracer did not initialize.');
            var imgd = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
            var svg = tracer.imagedataToSVG(imgd, { scale: 1 });
            if (!svg || svg.indexOf('<svg') === -1) throw new Error('SVG tracing produced no output.');
            return { blob: new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), format: 'svg', detail: 'SVG traced to paths from the raster image (ImageTracer, on this device)' };
        }).catch(function (e) { throw new Error('SVG tracer could not be loaded (' + String((e && e.message) || e) + '). Check your connection and retry.'); });
    }
    /* ── Lazy FFmpeg.wasm (video re-encode + audio decode fallback) ── */
    var conversionFfmpegPromise = null, conversionFfmpegProgressCb = null;
    function loadConversionFfmpeg() {
        if (conversionFfmpegPromise) return conversionFfmpegPromise;
        conversionFfmpegPromise = loadConversionScript('FFmpegWASM', 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/umd/ffmpeg.js').then(function () {
            var F = window.FFmpegWASM;
            if (!F || !F.FFmpeg) throw new Error('FFmpegWASM global missing.');
            var ff = new F.FFmpeg();
            try { ff.on('progress', function (ev) { if (conversionFfmpegProgressCb && ev && isFinite(ev.progress)) conversionFfmpegProgressCb(Math.max(0, Math.min(1, ev.progress))); }); } catch (e) { }
            /* Chrome blocks cross-origin Worker scripts: fetch the ffmpeg worker chunk once,
               serve it from a same-origin blob URL, and briefly substitute window.Worker during load() only. */
            var workerBlobP = window.__dailyFfmpegWorkerBlobPromise || (window.__dailyFfmpegWorkerBlobPromise = fetch('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/umd/814.ffmpeg.js').then(function (r) {
                if (!r.ok) throw new Error('ffmpeg worker download failed (' + r.status + ')');
                return r.text();
            }).then(function (t) { return URL.createObjectURL(new Blob([t], { type: 'application/javascript' })); }));
            return workerBlobP.then(function (blobUrl) {
                var OrigWorker = window.Worker, patched = false, loadP;
                try {
                    window.Worker = function (url, opts) {
                        if (String(url).indexOf('814.ffmpeg.js') !== -1) return new OrigWorker(blobUrl);
                        return new OrigWorker(url, opts);
                    };
                    window.Worker.prototype = OrigWorker.prototype;
                    patched = true;
                } catch (e) { }
                try {
                    loadP = ff.load({
                        coreURL: 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js',
                        wasmURL: 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.wasm'
                    });
                } finally {
                    if (patched) { try { window.Worker = OrigWorker; } catch (e) { } }
                }
                return loadP.then(function () { return ff; });
            });
        }).catch(function (e) {
            conversionFfmpegPromise = null;
            throw new Error('FFmpeg could not be loaded (' + String((e && e.message) || e) + '). It downloads ~31 MB once — check your connection and retry, or choose another format.');
        });
        return conversionFfmpegPromise;
    }
    function ffmpegConvert(file, inName, outName, args, o) {
        return loadConversionFfmpeg().then(function (ff) {
            conversionFfmpegProgressCb = function (frac) { conversionProgress(o, 0.1 + 0.8 * frac, 'FFmpeg converting (first run downloads ~31 MB)…'); };
            var bufP = typeof file.arrayBuffer === 'function' ? file.arrayBuffer() : Promise.resolve(file);
            return bufP.then(function (buf) { return ff.writeFile(inName, new Uint8Array(buf)); })
                .then(function () { throwIfCancelled(o); return ff.exec(args); })
                .then(function () { return ff.readFile(outName); })
                .then(function (data) {
                    conversionFfmpegProgressCb = null;
                    var out = data instanceof Uint8Array ? data : new Uint8Array(data);
                    try { ff.deleteFile(inName); } catch (e) { }
                    try { ff.deleteFile(outName); } catch (e) { }
                    return out;
                })
                .catch(function (e) { conversionFfmpegProgressCb = null; throw e; });
        });
    }
    /* ── Audio: WebAudio decode, lamejs MP3, MediaRecorder OGG/M4A ── */
    function audioContextCtor() { return window.AudioContext || window.webkitAudioContext; }
    function decodeAudioFile(file, o) {
        var AC = audioContextCtor();
        function decodeBytes(bytes, ctx) { return ctx.decodeAudioData(bytes.slice(0)); }
        function viaFfmpeg() {
            var ext = ('.' + String(file.name || '').split('.').pop()).toLowerCase();
            return ffmpegConvert(file, 'au_src' + ext, 'au_decoded.wav', ['-i', 'au_src' + ext, '-vn', '-ac', '2', '-ar', '44100', 'au_decoded.wav'], o).then(function (wavBytes) {
                var ctx2 = new AC();
                return decodeBytes(wavBytes.buffer || wavBytes, ctx2).then(function (buffer) { return { buffer: buffer, ctx: ctx2 }; });
            });
        }
        if (!AC) return viaFfmpeg();
        var ctx = new AC();
        var bufP = typeof file.arrayBuffer === 'function' ? file.arrayBuffer() : Promise.resolve(file);
        return bufP.then(function (buf) { return decodeBytes(buf, ctx); })
            .then(function (buffer) { return { buffer: buffer, ctx: ctx }; })
            .catch(function () { try { ctx.close(); } catch (e) { } return viaFfmpeg(); });
    }
    function encodeMp3AudioBuffer(buffer) {
        return loadConversionScript('lamejs', 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js').then(function () {
            var Mp3Encoder = (window.lamejs && window.lamejs.Mp3Encoder) || window.Mp3Encoder;
            if (!Mp3Encoder) throw new Error('MP3 encoder did not initialize.');
            var channels = Math.min(2, buffer.numberOfChannels || 1);
            var enc = new Mp3Encoder(channels, buffer.sampleRate, 128);
            function toInt16(f32) { var out = new Int16Array(f32.length); for (var i = 0; i < f32.length; i++) { var v = Math.max(-1, Math.min(1, f32[i] || 0)); out[i] = Math.round(v < 0 ? v * 0x8000 : v * 0x7FFF); } return out; }
            var left = toInt16(buffer.getChannelData(0)), right = channels > 1 ? toInt16(buffer.getChannelData(1)) : left, parts = [], CH = 1152;
            for (var p6 = 0; p6 < left.length; p6 += CH) {
                var chunk = enc.encodeBuffer(left.subarray(p6, p6 + CH), right.subarray(p6, p6 + CH));
                if (chunk && chunk.length) parts.push(new Uint8Array(chunk));
            }
            var tail = enc.flush();
            if (tail && tail.length) parts.push(new Uint8Array(tail));
            return new Blob(parts, { type: 'audio/mpeg' });
        }).catch(function (e) { throw new Error('MP3 encoder could not be loaded (' + String((e && e.message) || e) + '). Check your connection and retry.'); });
    }
    function pickRecorderMime(candidates) {
        if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
        for (var i = 0; i < candidates.length; i++) if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
        return '';
    }
    function recordAudioBuffer(buffer, target, o) {
        return new Promise(function (resolve, reject) {
            var AC = audioContextCtor();
            if (!AC || typeof MediaRecorder === 'undefined') { reject(new Error('This browser cannot record audio (MediaRecorder unavailable).')); return; }
            var ctx = new AC();
            var mime = pickRecorderMime(target === 'm4a' ? ['audio/mp4', 'audio/aac', 'audio/x-m4a'] : ['audio/ogg;codecs=opus', 'audio/ogg', 'audio/webm;codecs=opus', 'audio/webm']);
            var dest, rec, src;
            try {
                dest = ctx.createMediaStreamDestination();
                src = ctx.createBufferSource(); src.buffer = buffer; src.connect(dest);
                rec = new MediaRecorder(dest.stream, mime ? { mimeType: mime } : undefined);
            } catch (e) { reject(new Error('Audio recording could not start in this browser.')); return; }
            var chunks = [], cancelled = false, done = false;
            var poll = setInterval(function () {
                if (o && o.cancelRef && o.cancelRef.cancelled && !cancelled) { cancelled = true; try { src.stop(); } catch (e) { } if (rec.state !== 'inactive') rec.stop(); }
            }, 200);
            function finish(err) {
                if (done) return; done = true; clearInterval(poll);
                try { ctx.close(); } catch (e) { }
                if (err) reject(err);
                else resolve({ blob: new Blob(chunks, { type: rec.mimeType || mime || 'audio/ogg' }), mime: rec.mimeType || mime || '' });
            }
            rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
            rec.onstop = function () { cancelled ? finish(new Error('Conversion cancelled.')) : finish(null); };
            src.onended = function () { setTimeout(function () { if (rec.state !== 'inactive') rec.stop(); }, 150); };
            var startP = ctx.resume ? ctx.resume().catch(function () { }) : Promise.resolve();
            startP.then(function () { rec.start(200); src.start(); });
        });
    }
    /* ── Video element helpers ── */
    function loadVideoElement(file) {
        return new Promise(function (resolve, reject) {
            var video = document.createElement('video');
            video.muted = true; video.playsInline = true; video.preload = 'auto';
            var url = URL.createObjectURL(file), timer = setTimeout(function () { reject(new Error('Video took too long to open — its codec may not be supported in this browser.')); }, 25000);
            video.onloadedmetadata = function () {
                clearTimeout(timer);
                if (!isFinite(video.duration)) {
                    /* MediaRecorder WebM often reports Infinity duration; seeking far triggers durationchange with the real value (Chrome/FF). */
                    var doneDur = false;
                    var durTimer = setTimeout(function () { if (!doneDur) { doneDur = true; resolve({ video: video, url: url }); } }, 3000);
                    video.ondurationchange = function () {
                        if (isFinite(video.duration) && !doneDur) {
                            doneDur = true; clearTimeout(durTimer);
                            try { video.currentTime = 0; } catch (e) { }
                            resolve({ video: video, url: url });
                        }
                    };
                    try { video.currentTime = 1e7; } catch (e) { }
                    return;
                }
                resolve({ video: video, url: url });
            };
            video.onerror = function () { clearTimeout(timer); reject(new Error('This browser cannot play this video codec (try MP4/WebM with common codecs).')); };
            video.src = url;
        });
    }
    function seekVideoTo(video, time) {
        return new Promise(function (resolve) {
            if (Math.abs(video.currentTime - time) < 0.02 && video.readyState >= 2) { resolve(); return; }
            var done = false, timer = setTimeout(function () { if (!done) { done = true; resolve(); } }, 4000);
            video.addEventListener('seeked', function onSeek() { if (!done) { done = true; clearTimeout(timer); video.removeEventListener('seeked', onSeek); resolve(); } });
            try { video.currentTime = time; } catch (e) { clearTimeout(timer); resolve(); }
        });
    }
    function recordVideoElement(loaded, video, target, o) {
        return new Promise(function (resolve, reject) {
            if (!video.captureStream || typeof MediaRecorder === 'undefined') { reject(new Error('This browser cannot capture video for re-encoding (captureStream unavailable).')); return; }
            var mime = pickRecorderMime(target === 'mp4' ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'] : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']);
            var stream;
            try { stream = video.captureStream(); } catch (e) { reject(new Error('Video capture could not start in this browser.')); return; }
            var rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
            var chunks = [], cancelled = false, done = false, duration = isFinite(video.duration) ? Math.max(0.1, video.duration || 0) : 0;
            var poll = setInterval(function () {
                conversionProgress(o, Math.max(0, Math.min(1, (video.currentTime || 0) / duration)), 'Re-encoding video in real time…');
                if (o && o.cancelRef && o.cancelRef.cancelled && !cancelled) { cancelled = true; try { video.pause(); } catch (e) { } if (rec.state !== 'inactive') rec.stop(); }
            }, 250);
            function finish(err) {
                if (done) return; done = true; clearInterval(poll);
                try { video.pause(); } catch (e) { }
                if (err) reject(err);
                else resolve({ blob: new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' }), mime: rec.mimeType || mime || '' });
            }
            rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
            rec.onstop = function () { cancelled ? finish(new Error('Conversion cancelled.')) : finish(null); };
            video.onended = function () { if (rec.state !== 'inactive') rec.stop(); };
            seekVideoTo(video, 0).then(function () {
                return video.play();
            }).then(function () {
                rec.start(250);
                setTimeout(function () { if (!done && rec.state !== 'inactive') rec.stop(); }, duration > 0 ? duration * 1000 + 6000 : 3600000);
            }).catch(function (e) { finish(new Error('Video playback for re-encoding failed in this browser.')); });
        });
    }
    function recordVideoFileToBlob(file, target, o) {
        return loadVideoElement(file).then(function (loaded) {
            var video = loaded.video;
            return recordVideoElement(loaded, video, target, o).then(function (rec) {
                try { video.pause(); } catch (e) { }
                URL.revokeObjectURL(loaded.url);
                var ext = rec.mime.indexOf('mp4') !== -1 ? 'mp4' : rec.mime.indexOf('webm') !== -1 ? 'webm' : target;
                return { blob: rec.blob, ext: ext, mime: rec.mime };
            }).catch(function (e) {
                try { video.pause(); } catch (err) { }
                URL.revokeObjectURL(loaded.url);
                throw e;
            });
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
    function rotateConversionCanvas(src, deg, preserveAlpha) {
        deg = ((Number(deg) || 0) % 360 + 360) % 360;
        if (!deg) return src;
        if (deg % 90 !== 0) {
            var rad = deg * Math.PI / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
            var outA = conversionCanvas(Math.ceil(src.width * cos + src.height * sin), Math.ceil(src.width * sin + src.height * cos));
            var ctxA = outA.getContext('2d');
            if (!preserveAlpha) { ctxA.fillStyle = '#ffffff'; ctxA.fillRect(0, 0, outA.width, outA.height); }
            ctxA.translate(outA.width / 2, outA.height / 2); ctxA.rotate(rad);
            ctxA.drawImage(src, -src.width / 2, -src.height / 2);
            return outA;
        }
        var out = conversionCanvas(deg === 180 ? src.width : src.height, deg === 180 ? src.height : src.width);
        var ctx = out.getContext('2d');
        if (!preserveAlpha) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, out.height); }
        if (deg === 90) { ctx.translate(src.height, 0); ctx.rotate(Math.PI / 2); }
        else if (deg === 180) { ctx.translate(src.width, src.height); ctx.rotate(Math.PI); }
        else { ctx.translate(0, src.width); ctx.rotate(-Math.PI / 2); }
        ctx.drawImage(src, 0, 0);
        return out;
    }
    /* Flip -> rotate (any angle) -> crop-percent, in that order. */
    function applyImageOpsCanvas(src, o) {
        var c = src;
        if (o && (o.flipH || o.flipV)) {
            var fc = conversionCanvas(c.width, c.height), fctx = fc.getContext('2d');
            fctx.translate(o.flipH ? c.width : 0, o.flipV ? c.height : 0);
            fctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
            fctx.drawImage(c, 0, 0);
            c = fc;
        }
        c = rotateConversionCanvas(c, o ? o.rotateDeg : 0, !!(o && o.keepAlpha));
        if (o && (Number(o.cropLeft) || Number(o.cropTop) || Number(o.cropRight) || Number(o.cropBottom))) {
            var rect = resolveConversionCropRect(c.width, c.height, o.cropLeft, o.cropTop, o.cropRight, o.cropBottom);
            if (rect.width < c.width || rect.height < c.height) {
                var cc = conversionCanvas(rect.width, rect.height);
                cc.getContext('2d').drawImage(c, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
                c = cc;
            }
        }
        return c;
    }
    function fitConversionCanvas(src, tw, th, fit, preserveAlpha) {
        tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
        if (src.width === tw && src.height === th && fit === 'stretch') return src;
        var out = conversionCanvas(tw, th);
        var ctx = out.getContext('2d');
        if (!preserveAlpha) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, tw, th); }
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
                    if (b.type && mime !== 'image/jpeg' && b.type !== mime) { best = { blob: b, quality: mid, fallbackPng: true }; lo = mid + 1; return step(); }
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
        if (fmt === 'bmp') {
            var bmpWork = canvas;
            if (o.compressMode === 'quality' && o.qualityLevel >= 6) bmpWork = scaleConversionCanvas(canvas, Math.pow(0.85, o.qualityLevel - 5));
            function encBmp(cv) {
                var id2 = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
                var bytes = bmpFromImageData(cv.width, cv.height, id2.data, !!o.keepAlpha);
                return { blob: new Blob([bytes], { type: 'image/bmp' }), format: 'bmp', detail: (o.keepAlpha ? 'BMP 32-bit with alpha' : 'BMP 24-bit') };
            }
            var bmpFirst = encBmp(bmpWork);
            if (o.compressMode !== 'target' || !budgetBytes || bmpFirst.blob.size <= budgetBytes) return Promise.resolve(bmpFirst);
            var bmpScale = 0.85, bmpCur = bmpFirst;
            while (bmpScale >= 0.3 && bmpCur.blob.size > budgetBytes) { bmpCur = encBmp(scaleConversionCanvas(bmpWork, bmpScale)); bmpScale *= 0.8; }
            bmpCur.detail += ' (scaled to reach target size)';
            return Promise.resolve(bmpCur);
        }
        if (fmt === 'ico') {
            function icoAttempt(factor) {
                var base = factor < 1 ? scaleConversionCanvas(canvas, factor) : canvas;
                var maxDim = Math.max(base.width, base.height), entries = [], work2 = [];
                [256, 128, 64, 48, 32, 16].forEach(function (sz) {
                    if (sz <= maxDim) entries.push(sz);
                });
                if (!entries.length || entries[0] !== maxDim) entries.unshift(Math.min(256, maxDim));
                var chain2 = Promise.resolve();
                entries.forEach(function (sz) {
                    chain2 = chain2.then(function () {
                        var f2 = sz / maxDim, ec = f2 < 1 ? scaleConversionCanvas(base, f2) : base;
                        return canvasToBlobPromise(ec, 'image/png').then(function (pb) {
                            return pb.arrayBuffer().then(function (ab) { work2.push({ width: ec.width, height: ec.height, png: new Uint8Array(ab) }); });
                        });
                    });
                });
                return chain2.then(function () {
                    var bytes = icoFromPngs(work2);
                    return { blob: new Blob([bytes], { type: 'image/x-icon' }), format: 'ico', detail: 'ICO (' + work2.length + ' size' + (work2.length > 1 ? 's' : '') + ', PNG-compressed)' };
                });
            }
            if (o.compressMode !== 'target' || !budgetBytes) return icoAttempt(1);
            return icoAttempt(1).then(function (r) {
                if (r.blob.size <= budgetBytes) return r;
                return icoAttempt(0.5).then(function (r2) { r2.detail += ' (scaled to reach target size)'; return r2; });
            });
        }
        if (fmt === 'gif') {
            var gifWork = canvas;
            if (o.compressMode === 'quality' && o.qualityLevel >= 6) gifWork = scaleConversionCanvas(canvas, Math.pow(0.85, o.qualityLevel - 5));
            return encodeGifCanvas(gifWork, o).then(function (r) {
                if (o.compressMode !== 'target' || !budgetBytes || r.blob.size <= budgetBytes) return r;
                return encodeGifCanvas(scaleConversionCanvas(gifWork, 0.7), o).then(function (r2) { r2.detail += ' (scaled to reach target size)'; return r2; });
            });
        }
        if (fmt === 'jpg' || fmt === 'webp' || fmt === 'avif') {
            var mime = fmt === 'jpg' ? 'image/jpeg' : fmt === 'avif' ? 'image/avif' : 'image/webp';
            var label = fmt === 'jpg' ? 'JPEG' : fmt === 'avif' ? 'AVIF' : 'WebP';
            if (o.compressMode === 'target' && budgetBytes) {
                return encodeUnderTarget(canvas, budgetBytes, mime, 88).then(function (r) {
                    var fb = r.blob.type && mime !== 'image/jpeg' && r.blob.type !== mime;
                    return { blob: r.blob, format: fb ? 'png' : fmt, detail: (fb ? label + ' unsupported in this browser — saved PNG. ' : '') + label + ' quality ' + r.quality + (r.scale < 1 ? ', scaled ' + Math.round(r.scale * 100) + '%' : '') };
                });
            }
            var jq = o.compressMode === 'same' ? (sameQ || 95)
                : o.compressMode === 'quality' ? (CONVERSION_QUALITY_JPEG[o.qualityLevel] || 72) : 88;
            return canvasToBlobPromise(canvas, mime, jq / 100).then(function (b) {
                var fb2 = mime !== 'image/jpeg' && b.type && b.type !== mime;
                var pre = o.compressMode === 'same' ? 'Same quality — ' : '';
                return { blob: b, format: fb2 ? 'png' : fmt, detail: pre + (fb2 ? label + ' unsupported in this browser — saved lossless PNG' : label + ' quality ' + jq + (o.compressMode === 'same' && sameQ ? ' (from original)' : '')) };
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
        function fromImageEl(blob) {
            return new Promise(function (resolve, reject) {
                var url = URL.createObjectURL(blob), img = new Image();
                img.onload = function () {
                    var c = conversionCanvas(img.naturalWidth, img.naturalHeight);
                    c.getContext('2d').drawImage(img, 0, 0);
                    URL.revokeObjectURL(url); resolve(c);
                };
                img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read image: ' + (file.name || 'image') + ' (codec may not be supported in this browser).')); };
                img.src = url;
            });
        }
        function nativeLoad(blob) {
            if (typeof createImageBitmap === 'function') {
                return createImageBitmap(blob, { imageOrientation: 'from-image' }).then(fromBitmap).catch(function () {
                    return createImageBitmap(blob).then(fromBitmap).catch(function () { return fromImageEl(blob); });
                });
            }
            return fromImageEl(blob);
        }
        var bytesP = (file && typeof file.arrayBuffer === 'function') ? file.arrayBuffer().then(function (ab) { return new Uint8Array(ab); }).catch(function () { return null; }) : Promise.resolve(null);
        return bytesP.then(function (bytes) {
            if (bytes && isTiffBytes(bytes)) {
                var imgd = decodeTiffImageData(bytes);
                var tc = conversionCanvas(imgd.width, imgd.height);
                tc.getContext('2d').putImageData(new ImageData(imgd.data, imgd.width, imgd.height), 0, 0);
                return tc;
            }
            if (bytes && isHeicBytes(bytes)) {
                return loadConversionScript('heic2any', 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js').then(function (mod) {
                    var fn = typeof mod === 'function' ? mod : window.heic2any;
                    if (typeof fn !== 'function') throw new Error('HEIC decoder did not initialize.');
                    return fn({ blob: file, conversion: 'image/jpeg', quality: 0.92 }).then(function (out) {
                        var fb = Array.isArray(out) ? out[0] : out;
                        return nativeLoad(fb);
                    });
                }).catch(function (e) {
                    if (e && /HEIC decoder|Could not read|Unsupported|heic/i.test(String(e.message || e))) throw (e instanceof Error && /HEIC|heic/.test(e.message) ? e : new Error('HEIC conversion failed: ' + String((e && e.message) || e)));
                    throw new Error('HEIC decoder could not be loaded (' + String((e && e.message) || e) + '). Check your connection and retry.');
                });
            }
            return nativeLoad(file);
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
    async function ocrCanvasText(canvas, state, langCode) {
        await loadConversionScript('Tesseract', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
        var langs = ocrLangsFor(langCode), key = langs.join('+');
        if (!state.workers) state.workers = {};
        if (!state.workers[key]) state.workers[key] = await window.Tesseract.createWorker(langs.length === 1 ? langs[0] : langs);
        var result = await state.workers[key].recognize(canvas);
        return (result && result.data && result.data.text) || '';
    }
    async function stopOcr(state) {
        if (state && state.workers) {
            var keys = Object.keys(state.workers);
            for (var i = 0; i < keys.length; i++) { try { await state.workers[keys[i]].terminate(); } catch (e) { } }
            state.workers = {};
        }
        if (state && state.worker) { try { await state.worker.terminate(); } catch (e) { } state.worker = null; }
    }
    /* Lossless PDF page transform (keeps text/vector/images): rotate, then
       scale+translate the existing content stream into the new page box. */
    function applyLosslessPageTransform(page, o) {
        var mbW = page.getWidth(), mbH = page.getHeight();
        var origRot = ((page.getRotation().angle || 0) % 360 + 360) % 360;
        var rotStep = Number(o.rotateDeg) || 0;
        if (rotStep % 90 !== 0) rotStep = Math.round(rotStep / 90) * 90; /* PDF /Rotate is multiples of 90; arbitrary angles need a raster mode */
        if (rotStep) page.setRotation(PDFLib.degrees((origRot + rotStep) % 360));
        if (o.dimMode === 'same') return;
        var newRot = (origRot + rotStep) % 360;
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
        if (o.target === 'json') {
            return { outputs: [{ blob: new Blob([jsonFromPages(pagesLines, stem)], { type: 'application/json;charset=utf-8' }), name: stem + '_converted.json' }], warnings: warnings, detail: 'Structured JSON: pages, lines and cells' };
        }
        if (o.target === 'xml') {
            return { outputs: [{ blob: new Blob([xmlFromPages(pagesLines, stem)], { type: 'application/xml;charset=utf-8' }), name: stem + '_converted.xml' }], warnings: warnings, detail: 'Structured XML: pages, lines and cells' };
        }
        if (o.target === 'pptx') {
            var pres = pptxPresentationXml(pagesLines.length), zipP = new window.JSZip();
            zipP.file('[Content_Types].xml', pptxContentTypesXml(pagesLines.length));
            zipP.file('_rels/.rels', CONVERSION_DOCX_PACKAGE.rels.replace('word/document.xml', 'ppt/presentation.xml'));
            zipP.file('ppt/presentation.xml', pres.presentation);
            zipP.file('ppt/_rels/presentation.xml.rels', pres.rels);
            zipP.file('ppt/theme/theme1.xml', CONVERSION_PPTX_STATIC.theme);
            zipP.file('ppt/slideMasters/slideMaster1.xml', CONVERSION_PPTX_STATIC.slideMaster);
            zipP.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', CONVERSION_PPTX_STATIC.slideMasterRels);
            zipP.file('ppt/slideLayouts/slideLayout1.xml', CONVERSION_PPTX_STATIC.slideLayout);
            zipP.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', CONVERSION_PPTX_STATIC.slideLayoutRels);
            pagesLines.forEach(function (ls, pi) {
                zipP.file('ppt/slides/slide' + (pi + 1) + '.xml', pptxSlideXml(ls, pi + 1));
                zipP.file('ppt/slides/_rels/slide' + (pi + 1) + '.xml.rels', CONVERSION_PPTX_STATIC.slideRels);
            });
            var zbP = await zipP.generateAsync({ type: 'blob', compression: 'STORE' });
            return { outputs: [{ blob: zbP, name: stem + '_converted.pptx' }], warnings: warnings, detail: 'One slide per page (text only, original layout simplified)' };
        }
        if (o.target === 'epub') {
            var zipE = new window.JSZip();
            epubFiles(pagesLines, stem).forEach(function (pair) { zipE.file(pair[0], pair[1]); });
            var zbE = await zipE.generateAsync({ type: 'blob', compression: 'STORE' });
            return { outputs: [{ blob: zbE, name: stem + '_converted.epub' }], warnings: warnings, detail: 'EPUB ebook: one chapter per page (text only)' };
        }
        if (o.target !== 'xlsx') throw new Error('Unsupported text conversion target: ' + o.target);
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
    /* Unicode (non-WinAnsi) text -> canvas-rendered PDF pages (browser fonts cover
       Devanagari/CJK/Arabic etc; text becomes page images, unlike the selectable-text path). */
    async function linesToCanvasPdf(pagesLines, o, pagePt) {
        var doc = await PDFLib.PDFDocument.create();
        var size = 11, margin = 48, lineHeight = 15, scale = 2;
        var maxWpt = pagePt[0] - margin * 2;
        var perPage = Math.max(5, Math.floor((pagePt[1] - margin * 2) / lineHeight));
        var measure = conversionCanvas(10, 10).getContext('2d');
        measure.font = (size * scale) + 'px sans-serif';
        function wrapCanvas(text) {
            var words = String(text || '').split(/\s+/).filter(Boolean), out = [], cur = '';
            if (!words.length) return [''];
            words.forEach(function (word) {
                var trial = cur ? cur + ' ' + word : word;
                if (cur && measure.measureText(trial).width > maxWpt * scale) { out.push(cur); cur = word; } else cur = trial;
                while (cur && measure.measureText(cur).width > maxWpt * scale && cur.length > 1) {
                    var cut = cur.length - 1;
                    while (cut > 1 && measure.measureText(cur.slice(0, cut)).width > maxWpt * scale) cut--;
                    out.push(cur.slice(0, cut)); cur = cur.slice(cut);
                }
            });
            if (cur) out.push(cur);
            return out;
        }
        var pages = [];
        (pagesLines || []).forEach(function (ls) {
            var flat = [];
            (ls || []).forEach(function (l) {
                var txt = typeof l === 'string' ? l : (l.cells && l.cells.length > 1 ? l.cells.join('  ') : (l.text || ''));
                wrapCanvas(txt).forEach(function (w2) { flat.push(w2); });
            });
            paginateLines(flat, perPage).forEach(function (p2) { pages.push(p2); });
        });
        if (!pages.length) pages = [['']];
        for (var pi = 0; pi < pages.length; pi++) {
            var cv = conversionCanvas(Math.round(pagePt[0] * scale), Math.round(pagePt[1] * scale)), ctx = cv.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
            ctx.fillStyle = '#000000'; ctx.font = (size * scale) + 'px sans-serif'; ctx.textBaseline = 'top';
            var y2 = margin * scale;
            pages[pi].forEach(function (line) { if (line) ctx.fillText(line, margin * scale, y2); y2 += lineHeight * scale; });
            var jb = await canvasToBlobPromise(cv, 'image/jpeg', 0.92);
            var emb = await doc.embedJpg(await jb.arrayBuffer());
            var pg = doc.addPage(pagePt);
            if (o.rotateDeg) pg.setRotation(PDFLib.degrees(Number(o.rotateDeg) % 360));
            pg.drawImage(emb, { x: 0, y: 0, width: pagePt[0], height: pagePt[1] });
        }
        return await doc.save();
    }
    async function linesToPdf(pagesLines, o) {
        var pagePt = o.dimMode === 'same' ? [595.28, 841.89] : resolveConversionPagePt(o, 595.28, 841.89);
        if (pagesLinesNeedUnicode(pagesLines)) return linesToCanvasPdf(pagesLines, o, pagePt);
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
            if (ext === '.csv') return [parseCsvText(text).map(function (cells) { return { text: cells.join('  '), cells: cells }; })];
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
        if (kindKeys.length !== 1) {
            throw new Error('Please choose files of one type at a time (the panel groups mixed files for you automatically).');
        }
        var kind = kindKeys[0];
        if (conversionTargetsFor(kind).indexOf(o.target) === -1) throw new Error('This file type cannot convert to ' + o.target.toUpperCase() + ' here.');
        throwIfCancelled(o);
        await loadConversionDeps();
        conversionProgress(o, 0.05, 'Loading converter…');
        var warnings = [];
        var TEXT_TARGETS = CONVERSION_TEXT_TARGETS;
        if (TEXT_TARGETS.indexOf(o.target) !== -1 && (o.dimMode !== 'same' || o.rotateDeg || o.flipH || o.flipV || Number(o.cropLeft) || Number(o.cropTop) || Number(o.cropRight) || Number(o.cropBottom) || (o.compressMode !== 'none' && o.compressMode !== 'same'))) {
            warnings.push('Dimension, size and rotation do not apply to Word, Excel, Text, CSV, Markdown, HTML, PowerPoint, JSON, XML or EPUB output — they apply to PDF and image output.');
        }
        var targetBytes = o.compressMode === 'target' && o.targetKb ? o.targetKb * 1024 : null;

        if (kind === 'archive') {
            var archOuts = [];
            for (var ai = 0; ai < files.length; ai++) {
                var archZip = await window.JSZip.loadAsync(files[ai]);
                var entries = Object.keys(archZip.files).filter(function (p) { return !archZip.files[p].dir; });
                for (var ae = 0; ae < entries.length; ae++) {
                    var entryName = entries[ae].split('/').pop() || ('file' + (ae + 1));
                    archOuts.push({ blob: await archZip.files[entries[ae]].async('blob'), name: entryName });
                }
            }
            if (!archOuts.length) throw new Error('This ZIP contains no files to extract.');
            return { outputs: archOuts, warnings: warnings, detail: 'Extracted ' + archOuts.length + ' file(s) from ZIP (folder paths flattened) — on this device' };
        }

        if (kind === 'other') {
            /* target is 'zip' (validated above): package the originals unchanged */
            var packZip = new window.JSZip(), usedNames = {};
            for (var pi9 = 0; pi9 < files.length; pi9++) {
                var packName = files[pi9].name, suffix = 2;
                while (usedNames[packName]) packName = conversionStem(files[pi9].name) + '_' + (suffix++) + '.' + String(files[pi9].name).split('.').pop();
                usedNames[packName] = true;
                packZip.file(packName, files[pi9]);
            }
            var packBlob = await packZip.generateAsync({ type: 'blob', compression: 'STORE' });
            var packStem = files.length === 1 ? conversionStem(files[0].name) : 'files';
            return { outputs: [{ blob: packBlob, name: packStem + '_converted.zip' }], warnings: warnings, detail: 'Original file(s) packaged into ZIP unchanged — on this device' };
        }

        if (kind === 'data') {
            if (files.length > 1) throw new Error('Data conversion (JSON/YAML/TOML/XML) works on one file at a time.');
            var dataText = await files[0].text();
            var dataExt = ('.' + String(files[0].name || '').split('.').pop()).toLowerCase().slice(1);
            var dataStem = conversionStem(files[0].name);
            if (o.target === 'xlsx') {
                var dataValue = convertDataValue(dataText, dataExt);
                var dataRows = dataToRows(dataValue);
                var dataZip = new window.JSZip();
                dataZip.file('[Content_Types].xml', xlsxContentTypesXml(1));
                dataZip.file('_rels/.rels', CONVERSION_DOCX_PACKAGE.rels.replace('word/document.xml', 'xl/workbook.xml'));
                dataZip.file('xl/workbook.xml', xlsxWorkbookXml(['Sheet1']));
                dataZip.file('xl/_rels/workbook.xml.rels', xlsxWorkbookRelsXml(1));
                dataZip.file('xl/worksheets/sheet1.xml', xlsxSheetXml(dataRows.map(function (r) { return r.map(function (c) { return c && typeof c === 'object' ? JSON.stringify(c) : c; }); })));
                var dataXlsxBlob = await dataZip.generateAsync({ type: 'blob', compression: 'STORE' });
                return { outputs: [{ blob: dataXlsxBlob, name: dataStem + '_converted.xlsx' }], warnings: warnings, detail: 'Excel sheet from ' + dataExt.toUpperCase() + ' data (rows built on this device)' };
            }
            var dataOutText = convertDataText(dataText, dataExt, o.target);
            var dataMime = o.target === 'json' ? 'application/json;charset=utf-8' : o.target === 'xml' ? 'application/xml;charset=utf-8' : 'text/plain;charset=utf-8';
            warnings.push('YAML/TOML here use a simple subset (maps, lists, scalars, arrays, tables) — deeply nested or exotic files may simplify.');
            return { outputs: [{ blob: new Blob([dataOutText], { type: dataMime }), name: dataStem + '_converted.' + o.target }], warnings: warnings, detail: dataExt.toUpperCase() + ' converted to ' + o.target.toUpperCase() + ' (simple subset, on this device)' };
        }

        if (kind === 'audio') {
            var audioOuts = [], audioDetail = '';
            for (var aui = 0; aui < files.length; aui++) {
                throwIfCancelled(o);
                conversionProgress(o, 0.1 + 0.7 * (aui / Math.max(1, files.length)), 'Decoding audio…');
                var dec = await decodeAudioFile(files[aui], o);
                try {
                    var aStem = conversionStem(files[aui].name);
                    if (o.target === 'wav') {
                        var wavBytes = audioBufferToWavBytes(dec.buffer);
                        audioOuts.push({ blob: new Blob([wavBytes], { type: 'audio/wav' }), name: aStem + '_converted.wav' });
                        audioDetail = 'WAV PCM ' + dec.buffer.sampleRate + ' Hz (on this device)';
                    } else if (o.target === 'mp3') {
                        conversionProgress(o, 0.3 + 0.5 * (aui / Math.max(1, files.length)), 'Encoding MP3…');
                        var mp3Blob = await encodeMp3AudioBuffer(dec.buffer);
                        audioOuts.push({ blob: mp3Blob, name: aStem + '_converted.mp3' });
                        audioDetail = 'MP3 128 kbps (on this device)';
                    } else {
                        conversionProgress(o, 0.2 + 0.6 * (aui / Math.max(1, files.length)), 'Recording audio in real time…');
                        var arec = await recordAudioBuffer(dec.buffer, o.target, o);
                        var aExt = arec.mime.indexOf('mp4') !== -1 ? 'm4a' : arec.mime.indexOf('ogg') !== -1 ? 'ogg' : arec.mime.indexOf('webm') !== -1 ? 'webm' : o.target;
                        if (aExt !== o.target) warnings.push('This browser cannot encode ' + o.target.toUpperCase() + ' directly — saved as ' + aExt.toUpperCase() + ' instead (real-time recording, on this device).');
                        audioOuts.push({ blob: arec.blob, name: aStem + '_converted.' + aExt });
                        audioDetail = (aExt === 'm4a' ? 'M4A (AAC)' : aExt === 'ogg' ? 'OGG audio' : 'Audio') + ' recorded on this device';
                    }
                } finally { try { dec.ctx.close(); } catch (e) { } }
            }
            conversionProgress(o, 0.95, 'Done');
            return { outputs: audioOuts, warnings: warnings, detail: audioDetail || 'Audio converted on this device' };
        }

        if (kind === 'video') {
            var videoOuts = [], videoDetail = '';
            for (var vdi = 0; vdi < files.length; vdi++) {
                throwIfCancelled(o);
                var vFile = files[vdi], vStem = conversionStem(vFile.name);
                var vExt = ('.' + String(vFile.name || '').split('.').pop()).toLowerCase();
                conversionProgress(o, 0.08 + 0.15 * (vdi / Math.max(1, files.length)), 'Opening video…');
                if (o.target === 'mp4') {
                    var doneMp4 = false;
                    try {
                        var mp4Bytes = await ffmpegConvert(vFile, 'vid_in' + vExt, 'vid_out.mp4', ['-i', 'vid_in' + vExt, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', 'vid_out.mp4'], o);
                        videoOuts.push({ blob: new Blob([mp4Bytes], { type: 'video/mp4' }), name: vStem + '_converted.mp4' });
                        videoDetail = 'MP4 (H.264/AAC via FFmpeg.wasm, on this device)';
                        doneMp4 = true;
                    } catch (eMp4) {
                        warnings.push('FFmpeg MP4 conversion was unavailable (' + String((eMp4 && eMp4.message) || eMp4) + ') — falling back to real-time browser recording.');
                    }
                    if (!doneMp4) {
                        var mr4 = await recordVideoFileToBlob(vFile, 'mp4', o);
                        if (mr4.ext !== 'mp4') warnings.push('This browser cannot record MP4 — saved as ' + mr4.ext.toUpperCase() + ' instead.');
                        videoOuts.push({ blob: mr4.blob, name: vStem + '_converted.' + mr4.ext });
                        videoDetail = 'Video re-encoded in real time on this device';
                    }
                } else if (o.target === 'webm') {
                    var doneWebm = false;
                    try {
                        var mrw = await recordVideoFileToBlob(vFile, 'webm', o);
                        if (mrw.ext !== 'webm') warnings.push('This browser recorded ' + mrw.ext.toUpperCase() + ' instead of WebM.');
                        videoOuts.push({ blob: mrw.blob, name: vStem + '_converted.' + mrw.ext });
                        videoDetail = 'WebM re-encoded in real time on this device';
                        doneWebm = true;
                    } catch (eWebm) {
                        warnings.push('Browser recording unavailable (' + String((eWebm && eWebm.message) || eWebm) + ') — trying FFmpeg.');
                    }
                    if (!doneWebm) {
                        var webmBytes = await ffmpegConvert(vFile, 'vid_in' + vExt, 'vid_out.webm', ['-i', 'vid_in' + vExt, '-c:v', 'libvpx-vp9', '-b:v', '1200k', '-c:a', 'libopus', 'vid_out.webm'], o);
                        videoOuts.push({ blob: new Blob([webmBytes], { type: 'video/webm' }), name: vStem + '_converted.webm' });
                        videoDetail = 'WebM (VP9/Opus via FFmpeg.wasm, on this device)';
                    }
                } else {
                    var loadedV = await loadVideoElement(vFile);
                    var videoEl = loadedV.video;
                    try {
                        if (!isFinite(videoEl.duration)) throw new Error('Could not determine this video\'s duration (recorded WebM without a duration header) — try MP4/WebM from a camera or editor.');
                        var vDur = Math.max(0.1, videoEl.duration || 0);
                        if (o.target === 'jpg' || o.target === 'png') {
                            conversionProgress(o, 0.35, 'Capturing frame…');
                            await seekVideoTo(videoEl, Math.min(vDur * 0.1, Math.max(0, vDur - 0.05)));
                            throwIfCancelled(o);
                            var fcv = conversionCanvas(videoEl.videoWidth || 640, videoEl.videoHeight || 360);
                            fcv.getContext('2d').drawImage(videoEl, 0, 0);
                            fcv = applyImageOpsCanvas(fcv, o);
                            var fpx = resolveConversionImagePx(o, fcv.width, fcv.height);
                            var ffit = fitConversionCanvas(fcv, fpx[0], fpx[1], o.fitMode, o.target === 'png' ? o.keepAlpha : false);
                            var fenc = await encodeConvertedCanvas(ffit, o.target, o, targetBytes, null);
                            videoOuts.push({ blob: fenc.blob, name: vStem + '_frame.' + (fenc.format || o.target) });
                            videoDetail = 'Frame captured from video — ' + fenc.detail;
                        } else if (o.target === 'gif') {
                            var frameCount = Math.max(8, Math.min(90, Math.round(vDur * 8)));
                            var frameDelay = Math.max(40, Math.round(vDur * 1000 / frameCount));
                            var gw = Math.min(videoEl.videoWidth || 480, 480), gh = Math.max(1, Math.round(gw * (videoEl.videoHeight || 360) / (videoEl.videoWidth || 480)));
                            var frames = [];
                            for (var fr2 = 0; fr2 < frameCount; fr2++) {
                                throwIfCancelled(o);
                                conversionProgress(o, 0.15 + 0.65 * (fr2 / frameCount), 'Capturing GIF frames…');
                                await seekVideoTo(videoEl, vDur * (frameCount === 1 ? 0 : fr2 / (frameCount - 1)) * 0.999);
                                var gcv = conversionCanvas(gw, gh);
                                gcv.getContext('2d').drawImage(videoEl, 0, 0, gw, gh);
                                frames.push({ canvas: gcv, delay: frameDelay });
                            }
                            conversionProgress(o, 0.85, 'Encoding GIF…');
                            var gifBlob = await createGifBlob(frames, gw, gh, o);
                            videoOuts.push({ blob: gifBlob, name: vStem + '_converted.gif' });
                            videoDetail = 'GIF (' + frameCount + ' frames sampled from video, on this device)';
                        } else {
                            conversionProgress(o, 0.35, 'Extracting audio track…');
                            var vDec = await decodeAudioFile(vFile, o);
                            try {
                                if (o.target === 'wav') {
                                    videoOuts.push({ blob: new Blob([audioBufferToWavBytes(vDec.buffer)], { type: 'audio/wav' }), name: vStem + '_audio.wav' });
                                    videoDetail = 'Audio extracted as WAV (on this device)';
                                } else {
                                    var vMp3 = await encodeMp3AudioBuffer(vDec.buffer);
                                    videoOuts.push({ blob: vMp3, name: vStem + '_audio.mp3' });
                                    videoDetail = 'Audio extracted as MP3 128 kbps (on this device)';
                                }
                            } finally { try { vDec.ctx.close(); } catch (e) { } }
                        }
                    } finally {
                        try { videoEl.pause(); } catch (e) { }
                        URL.revokeObjectURL(loadedV.url);
                    }
                }
            }
            conversionProgress(o, 0.97, 'Done');
            return { outputs: videoOuts, warnings: warnings, detail: videoDetail || 'Video converted on this device' };
        }

        if (kind === 'epub') {
            if (files.length > 1) throw new Error('EPUB conversion works on one file at a time.');
            var epubZip = await window.JSZip.loadAsync(files[0]);
            var containerXml = epubZip.file('META-INF/container.xml') ? await epubZip.file('META-INF/container.xml').async('string') : '';
            var spineInfo = epubSpinePaths(containerXml, '');
            var opfXml = epubZip.file(spineInfo.rootPath) ? await epubZip.file(spineInfo.rootPath).async('string') : '';
            spineInfo = epubSpinePaths(containerXml, opfXml);
            var epubPages = [];
            for (var epi2 = 0; epi2 < spineInfo.paths.length; epi2++) {
                throwIfCancelled(o);
                var chapEntry = epubZip.file(spineInfo.paths[epi2]);
                if (!chapEntry) continue;
                var chapHtml = await chapEntry.async('string'), chapText = '';
                try {
                    var chapDoc = new DOMParser().parseFromString(chapHtml, 'text/html');
                    chapText = (chapDoc.body && (chapDoc.body.innerText || chapDoc.body.textContent)) || '';
                } catch (e) { chapText = chapHtml.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '\n'); }
                var chapLines = linesFromPlainText(chapText);
                if (chapLines.length) epubPages.push(chapLines);
            }
            if (!epubPages.length) throw new Error('No readable chapters found in this EPUB.');
            warnings.push('EPUB chapters are converted as text (images and styling are simplified).');
            if (o.target === 'pdf') {
                var epubPdf = await linesToPdf(epubPages, o);
                return { outputs: [{ blob: new Blob([epubPdf], { type: 'application/pdf' }), name: conversionStem(files[0].name) + '_converted.pdf' }], warnings: warnings, detail: 'EPUB chapters as text-layout PDF (on this device)' };
            }
            var epubBuilt = await buildTextOutput(epubPages, o, conversionStem(files[0].name), warnings);
            epubBuilt.detail = 'EPUB chapters converted on this device (text only)';
            return epubBuilt;
        }

        if (kind === 'font') {
            if (files.length > 1) throw new Error('Font conversion works on one file at a time.');
            var fontBytes = new Uint8Array(await files[0].arrayBuffer()), fontStem = conversionStem(files[0].name);
            var isWoff2 = fontBytes.length > 4 && String.fromCharCode(fontBytes[0], fontBytes[1], fontBytes[2], fontBytes[3]) === 'wOF2';
            var isWoff = fontBytes.length > 4 && String.fromCharCode(fontBytes[0], fontBytes[1], fontBytes[2], fontBytes[3]) === 'wOFF';
            if (isWoff2) throw new Error('WOFF2 decoding needs a brotli font transform that is not available here — convert from TTF/OTF or WOFF instead.');
            if (o.target === 'woff') {
                if (isWoff) return { outputs: [{ blob: new Blob([fontBytes], { type: 'font/woff' }), name: fontStem + '_converted.woff' }], warnings: warnings, detail: 'Already WOFF — copied unchanged' };
                var woffBytes = await encodeWoffFromSfnt(fontBytes);
                return { outputs: [{ blob: new Blob([woffBytes], { type: 'font/woff' }), name: fontStem + '_converted.woff' }], warnings: warnings, detail: 'WOFF generated from SFNT font tables (on this device)' };
            }
            var sfntBytes = isWoff ? await rebuildSfntFromWoff(fontBytes) : fontBytes;
            var flavorOut = sfntBytes.length > 4 ? String.fromCharCode(sfntBytes[0], sfntBytes[1], sfntBytes[2], sfntBytes[3]) : '';
            var fontOutExt = flavorOut === 'OTTO' ? 'otf' : 'ttf';
            return { outputs: [{ blob: new Blob([sfntBytes], { type: fontOutExt === 'otf' ? 'font/otf' : 'font/ttf' }), name: fontStem + '_converted.' + fontOutExt }], warnings: warnings, detail: isWoff ? 'WOFF decompressed to ' + fontOutExt.toUpperCase() + ' (on this device)' : 'SFNT font kept as-is (.' + fontOutExt + ')' };
        }

        if (kind === 'office') {
            var officeOuts = [], officeUnicodeWarned = false;
            for (var oi3 = 0; oi3 < files.length; oi3++) {
                throwIfCancelled(o);
                conversionProgress(o, 0.1 + 0.8 * (oi3 / Math.max(1, files.length)), 'Reading document…');
                var olines = await officeFileToPagesLines(files[oi3]);
                if (o.target === 'pdf' && !officeUnicodeWarned && pagesLinesNeedUnicode(olines)) {
                    officeUnicodeWarned = true;
                    warnings.push('Non-Latin text is rendered as page images in this PDF (browser fonts) so characters such as Hindi are preserved — that text is not selectable in the PDF.');
                }
                if (o.target === 'pdf') {
                    var obytes = await linesToPdf(olines, o);
                    officeOuts.push({ blob: new Blob([obytes], { type: 'application/pdf' }), name: conversionStem(files[oi3].name) + '_converted.pdf' });
                } else {
                    var ob = await buildTextOutput(olines, o, conversionStem(files[oi3].name), warnings);
                    officeOuts = officeOuts.concat(ob.outputs);
                }
            }
            if (o.compressMode === 'target' || o.compressMode === 'quality') warnings.push('Size options do not apply to Office conversion — the result is a simple text-layout file.');
            warnings.push('Office conversion keeps the text (simple layout) — original formatting, pictures and formulas are not preserved. For a faithful PDF copy, use LibreOffice or Word\'s own PDF export.');
            return { outputs: officeOuts, warnings: warnings, detail: o.target === 'pdf' ? 'Simple text-layout PDF generated on this device' : 'Document text converted on this device (layout simplified)' };
        }

        if (kind === 'image') {
            var canvases = [], fileBytes = [], sameQs = [];
            for (var ci = 0; ci < files.length; ci++) {
                throwIfCancelled(o);
                conversionProgress(o, 0.08 + 0.3 * (ci / Math.max(1, files.length)), 'Loading image…');
                canvases.push(applyImageOpsCanvas(await loadImageCanvas(files[ci]), o));
                var fb2 = new Uint8Array(await files[ci].arrayBuffer());
                fileBytes.push(fb2);
                sameQs.push(isJpegBytes(fb2) ? estimateJpegQuality(fb2) : null);
            }
            var hasImgOps = !!o.rotateDeg || !!o.flipH || !!o.flipV || !!Number(o.cropLeft) || !!Number(o.cropTop) || !!Number(o.cropRight) || !!Number(o.cropBottom);
            var untouched = o.dimMode === 'same' && !hasImgOps;
            function sourceFormat(i) {
                var b = fileBytes[i];
                if (isJpegBytes(b)) return 'jpg';
                if (b.length > 3 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'png';
                if (b.length > 11 && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP') return 'webp';
                return null;
            }
            if (TEXT_TARGETS.indexOf(o.target) !== -1) {
                var ocrState = { workers: {} }, opages = [];
                try {
                    for (var ti = 0; ti < canvases.length; ti++) {
                        throwIfCancelled(o);
                        conversionProgress(o, 0.35 + 0.5 * (ti / Math.max(1, canvases.length)), 'OCR running on this device…');
                        opages.push(linesFromPlainText(await ocrCanvasText(canvases[ti], ocrState, o.ocrLang)));
                    }
                } finally { await stopOcr(ocrState); }
                var builtText = await buildTextOutput(opages, o, files.length === 1 ? conversionStem(files[0].name) : 'images', warnings);
                var ocrLabel = 'English';
                CONVERSION_OCR_LANGS.forEach(function (l) { if (l.code === (o.ocrLang || 'eng')) ocrLabel = l.label; });
                builtText.detail = 'OCR text (' + ocrLabel + ', free Tesseract on this device)';
                builtText.previewBlob = await canvasToBlobPromise(scaleConversionCanvas(canvases[0], Math.min(1, 480 / canvases[0].width)), 'image/jpeg', 0.82);
                return builtText;
            }
            if (o.target === 'trace') {
                var traceOuts = [], traceDetail = '';
                for (var tri = 0; tri < canvases.length; tri++) {
                    throwIfCancelled(o);
                    conversionProgress(o, 0.4 + 0.5 * (tri / Math.max(1, canvases.length)), 'Tracing SVG paths…');
                    var tpx = resolveConversionImagePx(o, canvases[tri].width, canvases[tri].height);
                    var tfit = fitConversionCanvas(canvases[tri], tpx[0], tpx[1], o.fitMode, o.keepAlpha);
                    var tReduced = false;
                    if (tfit.width > 640) { tfit = scaleConversionCanvas(tfit, 640 / tfit.width); tReduced = true; }
                    var tr2 = await traceSvgCanvas(tfit);
                    traceOuts.push({ blob: tr2.blob, name: conversionStem(files[tri].name) + '_converted.svg' });
                    traceDetail = tr2.detail + (tReduced ? ' (traced at reduced size for speed)' : '');
                }
                return { outputs: traceOuts, warnings: warnings, detail: traceDetail, previewBlob: traceOuts.length === 1 ? traceOuts[0].blob : await canvasToBlobPromise(scaleConversionCanvas(canvases[0], Math.min(1, 480 / canvases[0].width)), 'image/jpeg', 0.82) };
            }
            if (o.target === 'svg') {
                var svgOuts = [];
                for (var svi = 0; svi < canvases.length; svi++) {
                    throwIfCancelled(o);
                    conversionProgress(o, 0.4 + 0.5 * (svi / Math.max(1, canvases.length)), 'Building SVG…');
                    var spx = resolveConversionImagePx(o, canvases[svi].width, canvases[svi].height);
                    var sfit = fitConversionCanvas(canvases[svi], spx[0], spx[1], o.fitMode, o.keepAlpha);
                    var sjb = await canvasToBlobPromise(sfit, 'image/jpeg', 0.92);
                    var sUri = await new Promise(function (res2) { var fr = new FileReader(); fr.onload = function () { res2(String(fr.result)); }; fr.readAsDataURL(sjb); });
                    svgOuts.push({ blob: new Blob([svgWrapperXml(sUri, sfit.width, sfit.height)], { type: 'image/svg+xml;charset=utf-8' }), name: conversionStem(files[svi].name) + '_converted.svg' });
                }
                return { outputs: svgOuts, warnings: warnings, detail: 'SVG wrapper embedding the raster image (not vector-traced)', previewBlob: svgOuts.length === 1 ? svgOuts[0].blob : await canvasToBlobPromise(scaleConversionCanvas(canvases[0], Math.min(1, 480 / canvases[0].width)), 'image/jpeg', 0.82) };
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
                throwIfCancelled(o);
                conversionProgress(o, 0.45 + 0.5 * (oi / Math.max(1, canvases.length)), 'Encoding…');
                var outFmt = o.target, encBlob = null, encDetail = '';
                if (o.compressMode === 'same' && untouched && sourceFormat(oi) === o.target) {
                    /* truly unchanged: copy the original bytes, no re-encode at all */
                    encBlob = new Blob([fileBytes[oi]], { type: o.target === 'jpg' ? 'image/jpeg' : o.target === 'webp' ? 'image/webp' : 'image/png' });
                    encDetail = 'Same quality — original file copied unchanged';
                } else {
                    var px = resolveConversionImagePx(o, canvases[oi].width, canvases[oi].height);
                    var fitted2 = fitConversionCanvas(canvases[oi], px[0], px[1], o.fitMode, o.target === 'png' || o.target === 'webp' || o.target === 'avif' || o.target === 'bmp' ? o.keepAlpha : false);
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
                if (o.rotateDeg && Number(o.rotateDeg) % 90 !== 0) warnings.push('Lossless PDF rotation uses multiples of 90° (rounded) — use JPG/PNG output for arbitrary angles.');
                var splitOuts = [];
                var outDoc = await PDFLib.PDFDocument.create();
                for (var mi = 0; mi < fileBuffers.length; mi++) {
                    var srcDoc = await PDFLib.PDFDocument.load(fileBuffers[mi].slice(0));
                    srcDoc.getPages().forEach(function (pgx) { applyLosslessPageTransform(pgx, o); });
                    var selIdx = parseConversionPageRange(o.pageRange, srcDoc.getPageCount()).map(function (n) { return n - 1; });
                    if (o.splitPages) {
                        for (var spi = 0; spi < selIdx.length; spi++) {
                            var oneDoc = await PDFLib.PDFDocument.create();
                            var oneCopied = await oneDoc.copyPages(srcDoc, [selIdx[spi]]);
                            oneCopied.forEach(function (cp) { oneDoc.addPage(cp); });
                            splitOuts.push({ blob: new Blob([await oneDoc.save()], { type: 'application/pdf' }), name: conversionStem(files[mi].name) + '_page' + ('0' + (selIdx[spi] + 1)).slice(-2) + '.pdf' });
                        }
                    } else {
                        var copied = await outDoc.copyPages(srcDoc, selIdx);
                        copied.forEach(function (cp) { outDoc.addPage(cp); });
                    }
                }
                if (o.splitPages) {
                    if (!splitOuts.length) throw new Error('No pages selected to split.');
                    return { outputs: splitOuts, warnings: warnings, detail: 'Split into ' + splitOuts.length + ' PDF(s) — lossless, original quality kept', previewBlob: await previewOfPdfBytes(new Uint8Array(await splitOuts[0].blob.arrayBuffer())) };
                }
                var mergedBytes = await outDoc.save();
                var how = files.length > 1 ? 'Merged ' + files.length + ' PDFs' : 'Converted';
                return { outputs: [{ blob: new Blob([mergedBytes], { type: 'application/pdf' }), name: stemPdf + '_converted.pdf' }], warnings: warnings, detail: how + ' — lossless, original quality kept (no compression)', previewBlob: await previewOfPdfBytes(mergedBytes) };
            }
            warnings.push('Resizing/compressing a PDF rebuilds pages as images — text will no longer be selectable in the output. Pick "Same quality" to keep the original PDF untouched.');
            if (o.splitPages) warnings.push('Split into separate PDFs applies to lossless (No compression / Same quality) mode — here the selected pages stay in one rebuilt PDF.');
            var pageCanvases = [], pagePts = [];
            for (var fi2 = 0; fi2 < fileBuffers.length; fi2++) {
                var pdfN = await window.pdfjsLib.getDocument({ data: fileBuffers[fi2].slice(0) }).promise;
                var selPages2 = parseConversionPageRange(o.pageRange, pdfN.numPages);
                for (var pnI = 0; pnI < selPages2.length; pnI++) {
                    throwIfCancelled(o);
                    conversionProgress(o, 0.15 + 0.5 * (pnI / Math.max(1, selPages2.length)), 'Rendering PDF pages…');
                    var pn = selPages2[pnI];
                    var pageN = await pdfN.getPage(pn);
                    var vpN = pageN.getViewport({ scale: 1 });
                    /* pdf.js viewport already includes the page's own rotation */
                    pagePts.push(resolveConversionPagePt(o, vpN.width, vpN.height));
                    pageCanvases.push(applyImageOpsCanvas(await renderPdfPageCanvas(pageN, 300), o));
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
                var selEp = parseConversionPageRange(o.pageRange, edoc.numPages);
                for (var epi = 0; epi < selEp.length; epi++) {
                    throwIfCancelled(o);
                    conversionProgress(o, 0.2 + 0.6 * (epi / Math.max(1, selEp.length)), 'Extracting images…');
                    var ep = selEp[epi];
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
                        exCanvas = applyImageOpsCanvas(exCanvas, o);
                        var sig = signatureOfCanvas(exCanvas);
                        if (seenSig[sig]) continue;
                        seenSig[sig] = true;
                        var exOut = exCanvas, exFmt = 'png', exBlob = null, exDetail = 'PNG lossless at original resolution';
                        if (o.dimMode !== 'same') {
                            var esz = resolveConversionImagePx(o, exCanvas.width, exCanvas.height);
                            exOut = fitConversionCanvas(exCanvas, esz[0], esz[1], o.fitMode, o.keepAlpha);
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

        if (o.target === 'jpg' || o.target === 'png' || o.target === 'webp' || o.target === 'avif' || o.target === 'bmp' || o.target === 'ico' || o.target === 'gif') {
            var allOuts = [], imgDetail = '';
            for (var fi = 0; fi < fileBuffers.length; fi++) {
                var pdoc = await window.pdfjsLib.getDocument({ data: fileBuffers[fi].slice(0) }).promise;
                var streams = [];
                var selPp = parseConversionPageRange(o.pageRange, pdoc.numPages);
                for (var ppi = 0; ppi < selPp.length; ppi++) {
                    throwIfCancelled(o);
                    conversionProgress(o, 0.15 + 0.55 * (ppi / Math.max(1, selPp.length)), 'Rendering pages…');
                    var pp = selPp[ppi];
                    var ppage = await pdoc.getPage(pp);
                    streams.push({ canvas: applyImageOpsCanvas(await renderPdfPageCanvas(ppage, 300), o), page: pp });
                    ppage.cleanup();
                }
                await pdoc.destroy();
                for (var qi = 0; qi < streams.length; qi++) {
                    throwIfCancelled(o);
                    var sz = resolveConversionImagePx(o, streams[qi].canvas.width, streams[qi].canvas.height);
                    var fc = fitConversionCanvas(streams[qi].canvas, sz[0], sz[1], o.fitMode, o.target === 'png' || o.target === 'webp' || o.target === 'avif' || o.target === 'bmp' ? o.keepAlpha : false);
                    var enc2 = await encodeConvertedCanvas(fc, o.target, o, targetBytes ? Math.floor(targetBytes / streams.length) : null, o.compressMode === 'same' ? 95 : null);
                    imgDetail = enc2.detail;
                    var nm = conversionStem(files[fi].name) + '_page' + ('0' + streams[qi].page).slice(-2) + '.' + (enc2.format || o.target);
                    allOuts.push({ blob: enc2.blob, name: nm });
                }
            }
            return { outputs: allOuts, warnings: warnings, detail: imgDetail, previewBlob: allOuts.length === 1 && allOuts[0].name.endsWith('.jpg') ? allOuts[0].blob : null };
        }

        if (o.target === 'trace') {
            var tracePdfOuts = [], tracePdfDetail = '';
            for (var tfi = 0; tfi < fileBuffers.length; tfi++) {
                var tdoc = await window.pdfjsLib.getDocument({ data: fileBuffers[tfi].slice(0) }).promise;
                var selT = parseConversionPageRange(o.pageRange, tdoc.numPages);
                for (var tsi = 0; tsi < selT.length; tsi++) {
                    throwIfCancelled(o);
                    conversionProgress(o, 0.2 + 0.65 * (tsi / Math.max(1, selT.length)), 'Tracing pages to SVG paths…');
                    var tpage2 = await tdoc.getPage(selT[tsi]);
                    var tcanv = applyImageOpsCanvas(await renderPdfPageCanvas(tpage2, 300), o);
                    var tsz = resolveConversionImagePx(o, tcanv.width, tcanv.height);
                    var tfit2 = fitConversionCanvas(tcanv, tsz[0], tsz[1], o.fitMode, o.keepAlpha);
                    var tRed2 = false;
                    if (tfit2.width > 640) { tfit2 = scaleConversionCanvas(tfit2, 640 / tfit2.width); tRed2 = true; }
                    var tr3 = await traceSvgCanvas(tfit2);
                    tracePdfOuts.push({ blob: tr3.blob, name: conversionStem(files[tfi].name) + '_page' + ('0' + selT[tsi]).slice(-2) + '.svg' });
                    tracePdfDetail = tr3.detail + (tRed2 ? ' (traced at reduced size for speed)' : '');
                    tpage2.cleanup();
                }
                await tdoc.destroy();
            }
            if (!tracePdfOuts.length) throw new Error('No pages selected for SVG tracing.');
            return { outputs: tracePdfOuts, warnings: warnings, detail: tracePdfDetail, previewBlob: tracePdfOuts.length === 1 ? tracePdfOuts[0].blob : null };
        }

        if (o.target === 'svg') {
            var svgPdfOuts = [];
            for (var sfi = 0; sfi < fileBuffers.length; sfi++) {
                var sdoc = await window.pdfjsLib.getDocument({ data: fileBuffers[sfi].slice(0) }).promise;
                var selS = parseConversionPageRange(o.pageRange, sdoc.numPages);
                for (var ssi = 0; ssi < selS.length; ssi++) {
                    var spage = await sdoc.getPage(selS[ssi]);
                    throwIfCancelled(o);
                    var scanv = applyImageOpsCanvas(await renderPdfPageCanvas(spage, 300), o);
                    var ssz = resolveConversionImagePx(o, scanv.width, scanv.height);
                    var sfit2 = fitConversionCanvas(scanv, ssz[0], ssz[1], o.fitMode, o.keepAlpha);
                    var sjb2 = await canvasToBlobPromise(sfit2, 'image/jpeg', 0.92);
                    var sUri2 = await new Promise(function (res3) { var fr2 = new FileReader(); fr2.onload = function () { res3(String(fr2.result)); }; fr2.readAsDataURL(sjb2); });
                    svgPdfOuts.push({ blob: new Blob([svgWrapperXml(sUri2, sfit2.width, sfit2.height)], { type: 'image/svg+xml;charset=utf-8' }), name: conversionStem(files[sfi].name) + '_page' + ('0' + selS[ssi]).slice(-2) + '.svg' });
                    spage.cleanup();
                }
                await sdoc.destroy();
            }
            if (!svgPdfOuts.length) throw new Error('No pages selected for SVG conversion.');
            return { outputs: svgPdfOuts, warnings: warnings, detail: 'SVG wrapper per page embedding the rendered page image (not vector-traced)', previewBlob: svgPdfOuts.length === 1 ? svgPdfOuts[0].blob : null };
        }

        if (files.length > 1) throw new Error('Word, Excel, Text, CSV, Markdown, HTML, PowerPoint, JSON, XML and EPUB conversion works on one PDF at a time.');
        var doc2 = await window.pdfjsLib.getDocument({ data: fileBuffers[0].slice(0) }).promise;
        var pagesLines = [], ocrState2 = { workers: {} }, ocrUsed = false;
        try {
            var selTp = parseConversionPageRange(o.pageRange, doc2.numPages);
            for (var tpi = 0; tpi < selTp.length; tpi++) {
                throwIfCancelled(o);
                conversionProgress(o, 0.12 + 0.75 * (tpi / Math.max(1, selTp.length)), 'Reading PDF pages…');
                var tp = selTp[tpi];
                var tpage = await doc2.getPage(tp);
                var tc = await tpage.getTextContent();
                var items = (tc.items || []).map(function (it) {
                    return { str: it.str, x: it.transform ? it.transform[4] : 0, y: it.transform ? it.transform[5] : 0, width: it.width || 0, hasEOL: !!it.hasEOL };
                });
                var plines = pdfTextLines(items);
                var chars = plines.reduce(function (s, l) { return s + l.text.length; }, 0);
                if (chars < 8) {
                    /* scanned/image-only page: OCR the rendered page on-device */
                    var oc = applyImageOpsCanvas(await renderPdfPageCanvas(tpage, 300), o);
                    var otext = await ocrCanvasText(oc, ocrState2, o.ocrLang);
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
        var [flipH, setFlipH] = useState(false);
        var [flipV, setFlipV] = useState(false);
        var [cropL, setCropL] = useState('');
        var [cropT, setCropT] = useState('');
        var [cropR, setCropR] = useState('');
        var [cropB, setCropB] = useState('');
        var [keepAlpha, setKeepAlpha] = useState(true);
        var [ocrLang, setOcrLang] = useState('eng');
        var [dragOver, setDragOver] = useState(false);
        var [busyPct, setBusyPct] = useState(0);
        var [pageRange, setPageRange] = useState('');
        var [splitPages, setSplitPages] = useState(false);
        var [busy, setBusy] = useState(false);
        var [busyText, setBusyText] = useState('');
        var [error, setError] = useState('');
        var [result, setResult] = useState(null);
        var fileInputRef = useRef(null);
        var photoInputRef = useRef(null);
        var previewUrlRef = useRef(null);
        var cancelRef = useRef({ cancelled: false });

        var kinds = {};
        files.forEach(function (f) { kinds[conversionKindOf(f.name, f.type)] = true; });
        var kindKeys = Object.keys(kinds);
        var mixed = kindKeys.length > 1;
        var kind = kindKeys.length === 1 ? kindKeys[0] : null;
        var allowed = kind ? conversionTargetsFor(kind) : (mixed ? kindKeys.reduce(function (acc, k) { conversionTargetsFor(k).forEach(function (t) { if (acc.indexOf(t) === -1) acc.push(t); }); return acc; }, []) : CONVERSION_FORMATS.map(function (f) { return f.key; }));
        var originalBytes = files.reduce(function (s, f) { return s + f.size; }, 0);
        var textOnly = CONVERSION_TEXT_TARGETS.indexOf(target) !== -1 || kind === 'archive' || kind === 'data' || kind === 'other' || kind === 'audio' || kind === 'font' || kind === 'epub' || (kind === 'video' && ['mp4', 'webm', 'gif', 'mp3', 'wav'].indexOf(target) !== -1);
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

        function cancelConvert() {
            cancelRef.current.cancelled = true;
            setBusyText('Cancelling…');
        }
        function doConvert() {
            setError('');
            if (!files.length || busy) return;
            if (!textOnly && dimMode === 'specific' && !specW && !specH) { setError('Specific size: enter a width, a height, or both.'); return; }
            if (pageRange && pageRange.trim()) {
                try { parseConversionPageRange(pageRange, 1000000); } catch (e2) { setError(String((e2 && e2.message) || e2)); return; }
            }
            var targetKb = null;
            if (compressMode === 'target') {
                var n = parseFloat(targetNum);
                if (!n || n <= 0) { setError('Enter a target size (for example 500 KB), or tap a preset below.'); return; }
                targetKb = Math.round(targetUnit === 'MB' ? n * 1024 : n);
            }
            clearPreview();
            setResult(null);
            setBusy(true);
            setBusyPct(0);
            cancelRef.current.cancelled = false;
            setBusyText('Converting on this device… large files can take a minute.');
            function makeOpts(groupKind, groupTarget) {
                return {
                    target: groupTarget, dimMode: dimMode, preset: preset,
                    w: specW === '' ? null : Number(specW), h: specH === '' ? null : Number(specH),
                    unit: specUnit, lockRatio: lockRatio, fitMode: fitMode,
                    compressMode: compressMode, targetKb: targetKb, qualityLevel: Number(qualityLevel), rotateDeg: Number(rotateDeg),
                    flipH: flipH, flipV: flipV, cropLeft: Number(cropL) || 0, cropTop: Number(cropT) || 0, cropRight: Number(cropR) || 0, cropBottom: Number(cropB) || 0,
                    keepAlpha: keepAlpha, ocrLang: ocrLang,
                    pageRange: groupKind === 'pdf' ? pageRange.trim() : '', splitPages: groupKind === 'pdf' && groupTarget === 'pdf' ? splitPages : false,
                    cancelRef: cancelRef.current,
                    onProgress: function (frac, label) { setBusyPct(Math.round(frac * 100)); setBusyText((label || 'Converting…') + ' ' + Math.round(frac * 100) + '%'); }
                };
            }
            var runPromise;
            if (!mixed) {
                runPromise = runConversion(files, makeOpts(kind, target));
            } else {
                var groups = groupConversionFiles(files), groupKeys = Object.keys(groups);
                runPromise = groupKeys.reduce(function (chain, gk) {
                    return chain.then(function (acc) {
                        var gTargets = conversionTargetsFor(gk);
                        var gTarget = gTargets.indexOf(target) !== -1 ? target : gTargets[0];
                        return runConversion(groups[gk], makeOpts(gk, gTarget)).then(function (res) {
                            acc.outputs = acc.outputs.concat(res.outputs || []);
                            acc.warnings = acc.warnings.concat(res.warnings || []);
                            acc.detailParts.push((gTarget !== target ? conversionStem(groups[gk][0].name) + ' → .' + gTarget + ': ' : '') + (res.detail || ''));
                            return acc;
                        });
                    });
                }, Promise.resolve({ outputs: [], warnings: [], detailParts: [] })).then(function (acc) {
                    return { outputs: acc.outputs, warnings: acc.warnings, detail: acc.detailParts.join(' · ') };
                });
            }
            runPromise.then(function (res) {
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
                var msg = String((e && e.message) || e || 'Conversion failed.');
                setError(msg === 'Conversion cancelled.' ? 'Conversion cancelled — no file was downloaded.' : msg);
            }).then(function () { setBusy(false); setBusyText(''); setBusyPct(0); cancelRef.current.cancelled = false; });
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

        var body = h('div', {
            className: 'conversion-body',
            onDragOver: function (e) { e.preventDefault(); setDragOver(true); },
            onDragLeave: function () { setDragOver(false); },
            onDrop: function (e) { e.preventDefault(); setDragOver(false); if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files); },
            style: { padding: isMobile ? '10px 10px 20px' : '12px 14px', overflowY: 'auto', overflowX: 'hidden', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760, width: '100%', margin: '0 auto', boxSizing: 'border-box' }
        },
            dragOver ? h('div', { style: { border: '2px dashed var(--blue)', background: 'var(--blue-dim)', color: 'var(--text)', borderRadius: 12, padding: '14px 12px', textAlign: 'center', fontWeight: 700, fontSize: 13 } }, 'Drop files here to add them') : null,
            /* intro */
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                h('span', { style: { fontSize: 12.5, color: 'var(--text3)', flex: '1 1 240px', lineHeight: 1.55 } },
                    'Convert PDF, images, Word, Excel, PowerPoint, EPUB, fonts, audio, video, ZIP and data files. Drop a file, pick a format, convert. Free and private — files stay on your device.'),
                h('label', { className: 'btn primary', style: Object.assign({}, BTN_SM, { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, justifyContent: isMobile ? 'center' : undefined, flex: isMobile ? '1 1 100%' : undefined, minHeight: isMobile ? 42 : undefined }) },
                    h(Icon, { name: 'Upload', size: 13 }), ' Add files',
                    h('input', { ref: fileInputRef, type: 'file', multiple: true, accept: '.pdf,.jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif,.svg,.avif,.heic,.heif,.docx,.xlsx,.pptx,.odt,.ods,.odp,.txt,.md,.html,.htm,.csv,.doc,.xls,.ppt,.zip,.json,.yaml,.yml,.xml,.toml,.epub,.ttf,.otf,.woff,.woff2,.mp3,.wav,.ogg,.oga,.opus,.flac,.m4a,.aac,.mp4,.webm,.mov,.mkv,.avi,.m4v,.3gp', 'aria-label': 'Choose PDF, image, Office, audio, video, ebook, font, ZIP or data files', style: { display: 'none' }, onChange: function (e) { addFiles(e.target.files); e.target.value = ''; } })),
                h('label', { className: 'btn', style: Object.assign({}, BTN_SM, { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: isMobile ? 'center' : undefined, flex: isMobile ? '1 1 100%' : undefined, minHeight: isMobile ? 42 : undefined }) },
                    h(Icon, { name: 'Image', size: 13 }), ' Take photo',
                    h('input', { ref: photoInputRef, type: 'file', accept: 'image/*', capture: 'environment', 'aria-label': 'Take a photo', style: { display: 'none' }, onChange: function (e) { addFiles(e.target.files); e.target.value = ''; } }))),
            mixed ? h('div', { style: HINT }, 'Mixed file types: each group converts with the format you picked when supported, otherwise its best available format (noted in the result) — all outputs bundle into one ZIP.') : null,
            kind === 'other' ? h('div', { style: HINT }, 'This file type has no dedicated converter yet — you can package it unchanged into a ZIP below.') : null,
            kind === 'office' ? h('div', { style: HINT }, 'Office files convert on this device with a simple text layout (formatting/pictures simplified). For a faithful PDF copy, use LibreOffice in the standalone converter.') : null,
            kind === 'data' ? h('div', { style: HINT }, 'Data files use a simple subset (maps, lists, scalars, arrays, tables) — deeply nested or exotic YAML/TOML may simplify.') : null,
            kind === 'audio' ? h('div', { style: HINT }, 'Audio: WAV/MP3 decode on this device; OGG/M4A are recorded in real time (a 3-minute song takes ~3 minutes).') : null,
            kind === 'video' ? h('div', { style: HINT }, 'Video: MP4 uses FFmpeg.wasm (first run downloads ~31 MB, then cached); WebM/GIF/frames/audio run natively. Long videos can take a while — Cancel stops them.') : null,
            kind === 'font' ? h('div', { style: HINT }, 'Fonts: TTF/OTF ↔ WOFF is supported here. WOFF2 cannot be decoded in this panel (needs a brotli transform).') : null,
            kind === 'epub' ? h('div', { style: HINT }, 'EPUB chapters are read as text — images and styling are simplified.') : null,
            files.length ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                files.map(function (f, i) {
                    var fk = conversionKindOf(f.name, f.type);
                    return h('div', { key: f.name + '-' + i, style: Object.assign({}, CARD, { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px' }) },
                        h(IconTile, { Icon: Icon, icon: fk === 'image' ? 'Image' : 'FileText', tone: fk === 'pdf' ? 'var(--red)' : 'var(--blue)', size: 36 }),
                        h('div', { style: { flex: 1, minWidth: 0 } },
                            h('div', { style: { fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, f.name),
                            h('div', { style: { fontSize: 11, color: 'var(--text3)' } }, formatConversionBytes(f.size) + (fk === 'pdf' ? ' · PDF' : fk === 'image' ? ' · Image' : fk === 'office' ? ' · Office' : fk === 'archive' ? ' · ZIP' : fk === 'data' ? ' · Data' : fk === 'audio' ? ' · Audio' : fk === 'video' ? ' · Video' : fk === 'epub' ? ' · EPUB' : fk === 'font' ? ' · Font' : ''))),
                        h('button', { type: 'button', className: 'btn', 'aria-label': 'Remove ' + f.name, style: Object.assign({}, BTN_SM, { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 36, minHeight: 36, padding: 0 }), onClick: function () { removeFile(i); } },
                            h(Icon, { name: 'X', size: 13 })));
                })) : null,
            /* format */
            h('div', { style: CARD },
                sectionTitle('Convert to'),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' }, role: 'group', 'aria-label': 'Output format' },
                    CONVERSION_FORMATS.map(formatChip),
                    (kind === 'pdf' || kind === 'archive' || mixed) ? h('button', {
                        type: 'button', className: 'btn', 'aria-pressed': target === 'extract',
                        style: Object.assign({}, BTN_SM, { flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: isMobile ? 40 : undefined }, target === 'extract' ? { background: 'var(--blue)', borderColor: 'var(--blue)', color: '#fff', fontWeight: 600 } : null),
                        onClick: function () { setTarget('extract'); }
                    }, kind === 'archive' ? 'Extract files' : mixed ? 'Extract' : 'Extract images') : null),
                h('div', { style: Object.assign({}, HINT, { marginTop: 8 }) },
                    mixed ? 'Mixed batch: pick a format any group supports (e.g. PDF or ZIP); other groups use their best format. Results bundle into one ZIP.'
                    : kind === 'audio' ? 'Convert audio to WAV, MP3 (128 kbps), OGG or M4A — decoded and encoded on this device.'
                    : kind === 'video' ? 'Convert video to MP4, WebM, GIF, MP3/WAV audio, or a JPG/PNG frame.'
                    : kind === 'epub' ? 'Convert EPUB chapters to PDF or document/text formats (text only).'
                    : kind === 'font' ? 'Convert between TTF/OTF and WOFF (WOFF2 is not decoded here).'
                    : kind === 'office' ? 'Office files convert to PDF (simple text layout) or to Word, Excel, Text, CSV, Markdown, HTML, PowerPoint, JSON, XML or EPUB — text only, layout simplified.'
                    : kind === 'archive' ? 'Tap Extract files to unpack the ZIP on this device (folder paths are flattened).'
                    : kind === 'data' ? 'Convert this data file to JSON, YAML, TOML, XML, CSV, Excel or Text — simple subset, on this device.'
                    : kind === 'other' ? 'Only ZIP is available for this file type — the original is packaged unchanged.'
                    : kind === 'image' ? 'Images convert to PDF, JPG, PNG, WebP, AVIF, BMP, ICO, GIF or SVG (wrapper/traced) — or OCR them on this device to Text, Word, Excel, CSV, Markdown, HTML, PowerPoint, JSON, XML or EPUB. HEIC and TIFF decode on this device too.'
                    : kind === 'pdf' && files.length > 1 && target === 'pdf' && !splitPages ? 'Multiple PDFs will be merged into one PDF.'
                    : kind === 'pdf' ? 'PDFs can convert to every format above, or Extract their embedded images at original resolution. Use Pages below to convert only some pages, or split PDF output page-by-page. Scanned pages are OCRed automatically for text outputs.'
                    : 'Add a PDF, image, Office, audio, video, ZIP or data file to see its conversions.'),
                (CONVERSION_TEXT_TARGETS.indexOf(target) !== -1 && (kind === 'image' || kind === 'pdf' || mixed)) ? h('div', { style: { marginTop: 10 } },
                    h('label', { style: LABEL }, 'OCR language (for scanned images/pages)'),
                    h('select', { className: 'fselect', value: ocrLang, 'aria-label': 'OCR language', style: INPUT, onChange: function (e) { setOcrLang(e.target.value); } },
                        CONVERSION_OCR_LANGS.map(function (l) { return h('option', { key: l.code, value: l.code }, l.label); })),
                    h('div', { style: Object.assign({}, HINT, { marginTop: 6 }) }, 'First OCR in a language downloads its language data once (free, on this device).')) : null),
            /* pages (PDF only) */
            kind === 'pdf' ? h('div', { style: CARD },
                sectionTitle('Pages'),
                h('label', { style: LABEL }, 'Convert only these pages (blank = all)'),
                h('input', { className: 'finput', type: 'text', inputMode: 'text', value: pageRange, placeholder: 'e.g. 1-3,5', 'aria-label': 'Page range, for example 1-3,5', style: INPUT, onChange: function (e) { setPageRange(e.target.value); } }),
                h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--text2)', cursor: 'pointer', minHeight: 36, marginTop: 8 } },
                    h('input', { type: 'checkbox', checked: splitPages, disabled: target !== 'pdf', onChange: function (e) { setSplitPages(e.target.checked); }, style: { accentColor: 'var(--blue)' } }),
                    'Split PDF output — one PDF per selected page'),
                h('div', { style: Object.assign({}, HINT, { marginTop: 4 }) }, splitPages && target === 'pdf' ? 'Split works lossless with No compression / Same quality; with Target size or Quality, pages stay in one rebuilt PDF.' : 'Page range applies to PDF, image, SVG, extract and text/document outputs.')) : null,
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
                        h('option', { value: 'stretch' }, 'Stretch — may distort'))) : null,
                (target === 'png' || target === 'webp' || target === 'avif' || target === 'bmp' || target === 'svg' || target === 'trace') ? h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--text2)', cursor: 'pointer', minHeight: 36, marginTop: 10 } },
                    h('input', { type: 'checkbox', checked: keepAlpha, onChange: function (e) { setKeepAlpha(e.target.checked); }, style: { accentColor: 'var(--blue)' } }),
                    'Keep transparency (letterbox corners stay transparent instead of white)') : null),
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
            /* rotate / flip / crop */
            h('div', { style: Object.assign({}, CARD, sectionOff || {}) },
                sectionTitle('Rotate, flip & crop'),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }, role: 'group', 'aria-label': 'Rotation degrees clockwise' },
                    [0, 90, 180, 270].map(function (d) {
                        return h(Chip, { key: d, on: rotateDeg === d, onClick: function () { setRotateDeg(d); } }, d === 0 ? '0°' : d + '°');
                    }),
                    h('div', { style: { flex: '1 1 110px', minWidth: 100 } },
                        h('input', { className: 'finput', type: 'number', inputMode: 'decimal', min: '0', max: '359', step: 'any', value: rotateDeg === 0 ? '' : rotateDeg, placeholder: 'Custom °', 'aria-label': 'Custom rotation angle in degrees', style: INPUT, onChange: function (e) { setRotateDeg(e.target.value === '' ? 0 : Number(e.target.value)); } }))),
                h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8 } },
                    h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--text2)', cursor: 'pointer', minHeight: 36 } },
                        h('input', { type: 'checkbox', checked: flipH, onChange: function (e) { setFlipH(e.target.checked); }, style: { accentColor: 'var(--blue)' } }), 'Flip horizontal'),
                    h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--text2)', cursor: 'pointer', minHeight: 36 } },
                        h('input', { type: 'checkbox', checked: flipV, onChange: function (e) { setFlipV(e.target.checked); }, style: { accentColor: 'var(--blue)' } }), 'Flip vertical')),
                h('label', { style: LABEL }, 'Crop — percent trimmed from each edge (after flip/rotate)'),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { flex: '1 1 70px' } }, h('label', { style: LABEL }, 'Left %'), h('input', { className: 'finput', type: 'number', inputMode: 'decimal', min: '0', max: '90', step: 'any', value: cropL, placeholder: '0', 'aria-label': 'Crop left percent', style: INPUT, onChange: function (e) { setCropL(e.target.value); } })),
                    h('div', { style: { flex: '1 1 70px' } }, h('label', { style: LABEL }, 'Top %'), h('input', { className: 'finput', type: 'number', inputMode: 'decimal', min: '0', max: '90', step: 'any', value: cropT, placeholder: '0', 'aria-label': 'Crop top percent', style: INPUT, onChange: function (e) { setCropT(e.target.value); } })),
                    h('div', { style: { flex: '1 1 70px' } }, h('label', { style: LABEL }, 'Right %'), h('input', { className: 'finput', type: 'number', inputMode: 'decimal', min: '0', max: '90', step: 'any', value: cropR, placeholder: '0', 'aria-label': 'Crop right percent', style: INPUT, onChange: function (e) { setCropR(e.target.value); } })),
                    h('div', { style: { flex: '1 1 70px' } }, h('label', { style: LABEL }, 'Bottom %'), h('input', { className: 'finput', type: 'number', inputMode: 'decimal', min: '0', max: '90', step: 'any', value: cropB, placeholder: '0', 'aria-label': 'Crop bottom percent', style: INPUT, onChange: function (e) { setCropB(e.target.value); } }))),
                h('div', { style: Object.assign({}, HINT, { marginTop: 8 }) }, 'Order: flip → rotate (any angle) → crop → resize. Lossless PDF rotation stays in 90° steps.')),
            textOnly ? h('div', { style: HINT }, 'Dimension, size, rotation and crop apply to PDF/JPG/PNG/WebP/AVIF/BMP/ICO/GIF/SVG output (and video frames) — Word, Excel, Text, CSV, Markdown, HTML, PowerPoint, JSON, XML, EPUB, ZIP, data, audio and font outputs keep the content as-is. Scanned pages are OCRed automatically (free, on this device).') : null,
            error ? h('div', { role: 'alert', style: { fontSize: 12.5, color: 'var(--red)', lineHeight: 1.55, border: '1px solid var(--red-dim)', background: 'var(--bg3)', borderRadius: 10, padding: '10px 12px' } }, error) : null,
            busy ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                h('div', { style: Object.assign({}, HINT, { display: 'inline-flex', alignItems: 'center', gap: 6 }) },
                    h(Icon, { name: 'RefreshCw', size: 13 }), busyText || 'Converting…'),
                h('div', { style: { height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }, role: 'progressbar', 'aria-valuenow': busyPct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
                    h('div', { style: { height: '100%', width: busyPct + '%', background: 'var(--blue)', transition: 'width 0.2s ease' } })),
                h('button', { type: 'button', className: 'btn', style: Object.assign({}, BTN_SM, { alignSelf: 'flex-start' }), onClick: cancelConvert }, 'Cancel conversion')) : null,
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
                type: 'button', className: 'btn primary', disabled: busy || !files.length,
                'aria-label': 'Convert and download',
                style: { background: 'var(--blue)', border: 'none', color: '#fff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '11px 16px', fontSize: 14, minHeight: isMobile ? 48 : 40, width: '100%' },
                onClick: doConvert
            }, h(Icon, { name: 'Repeat', size: 14 }), busy ? ' Converting…' : ' Convert & Download'));
        return h(Panel, { title: 'Conversion', icon: 'Repeat', onClose: onClose, initW: 980, initH: 720, storageKey: 'personalconversion' }, body);
    }

    /* ══════════════════════════════════════════════════════════
       UNITS — unit, currency and time-zone converter (Personal).
       Pure client-side math; currency refreshes live rates when
       online and falls back to bundled approximate rates offline.
       ══════════════════════════════════════════════════════════ */
    function Units(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose;
        var React = window.React;
        var useState = React.useState, useEffect = React.useEffect;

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

        var [unitCat, setUnitCat] = useState('Length');
        var [unitFrom, setUnitFrom] = useState('km');
        var [unitTo, setUnitTo] = useState('mi');
        var [unitVal, setUnitVal] = useState('1');
        var [fxRates, setFxRates] = useState(null);
        var [fxStatus, setFxStatus] = useState('');
        var [tzFrom, setTzFrom] = useState('UTC');
        var [tzTo, setTzTo] = useState('Asia/Kolkata');
        var [tzWhen, setTzWhen] = useState('');
        useEffect(function () {
            try {
                var rawFx = localStorage.getItem('personal-conversion-fx');
                if (rawFx) { var savedFx = JSON.parse(rawFx); if (savedFx && savedFx.rates) { setFxRates(savedFx.rates); setFxStatus('Cached exchange rates loaded — tap Refresh for live rates.'); } }
            } catch (e) { }
        }, []);

        function refreshFxRates() {
            setFxStatus('Loading live exchange rates…');
            fetch('https://open.er-api.com/v6/latest/USD').then(function (r) {
                if (!r.ok) throw new Error('rates ' + r.status);
                return r.json();
            }).then(function (j) {
                if (!j || !j.rates) throw new Error('bad rates');
                setFxRates(j.rates);
                setFxStatus('Live rates loaded' + (j.time_last_update_utc ? ' · updated ' + j.time_last_update_utc : '') + '.');
                try { localStorage.setItem('personal-conversion-fx', JSON.stringify({ rates: j.rates, at: Date.now() })); } catch (e) { }
            }).catch(function () {
                setFxRates(CONVERSION_FALLBACK_RATES);
                setFxStatus('Live rates unavailable — using bundled approximate rates.');
            });
        }

        function sectionTitle(text) {
            return h('div', { style: { fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 8 } }, text);
        }
        var unitCodes = unitCat === 'Currency' ? CONVERSION_CURRENCY_CODES : unitCat === 'Time zone' ? [] : Object.keys(CONVERSION_UNIT_CATEGORIES[unitCat] || {});
        var unitResultVal = unitCat !== 'Time zone' ? convertUnitValue(unitCat, unitFrom, unitTo, unitVal, fxRates) : NaN;
        var tzMs = tzWhen ? new Date(tzWhen).getTime() : NaN;
        var tzOptions = conversionTimezones();

        var body = h('div', { className: 'conversion-body', style: { padding: isMobile ? '10px 10px 20px' : '12px 14px', overflowY: 'auto', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 560, width: '100%', margin: '0 auto', boxSizing: 'border-box' } },
            h('div', { style: { fontSize: 12.5, color: 'var(--text3)', lineHeight: 1.55 } },
                'Convert units, currencies and time zones. Runs free on this device.'),
            h('div', { style: CARD },
                sectionTitle('Units, currency & time zones'),
                h('label', { style: LABEL }, 'Category'),
                h('select', {
                    className: 'fselect', value: unitCat, 'aria-label': 'Conversion category', style: INPUT,
                    onChange: function (e) {
                        var v = e.target.value; setUnitCat(v);
                        if (v === 'Currency') { setUnitFrom('USD'); setUnitTo('INR'); if (!fxRates) refreshFxRates(); }
                        else if (v !== 'Time zone') { var ks = Object.keys(CONVERSION_UNIT_CATEGORIES[v] || {}); if (ks.length > 1) { setUnitFrom(ks[0]); setUnitTo(ks[1]); } }
                    }
                },
                    Object.keys(CONVERSION_UNIT_CATEGORIES).map(function (k) { return h('option', { key: k, value: k }, k); }),
                    h('option', { value: 'Currency' }, 'Currency'),
                    h('option', { value: 'Time zone' }, 'Time zone')),
                unitCat === 'Time zone' ? h('div', { style: { marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 } },
                    h('label', { style: LABEL }, 'Date & time (read from your browser clock)'),
                    h('input', { className: 'finput', type: 'datetime-local', value: tzWhen, 'aria-label': 'Date and time', style: INPUT, onChange: function (e) { setTzWhen(e.target.value); } }),
                    h('div', { style: { display: 'flex', gap: 8 } },
                        h('div', { style: { flex: 1 } }, h('label', { style: LABEL }, 'From zone'), h('select', { className: 'fselect', value: tzFrom, 'aria-label': 'From time zone', style: INPUT, onChange: function (e) { setTzFrom(e.target.value); } }, tzOptions.map(function (z) { return h('option', { key: z, value: z }, z.replace(/_/g, ' ')); }))),
                        h('button', { type: 'button', className: 'btn', 'aria-label': 'Swap time zones', style: Object.assign({}, BTN_SM, { alignSelf: 'flex-end', flexShrink: 0 }), onClick: function () { var f2 = tzFrom; setTzFrom(tzTo); setTzTo(f2); } }, 'Swap'),
                        h('div', { style: { flex: 1 } }, h('label', { style: LABEL }, 'To zone'), h('select', { className: 'fselect', value: tzTo, 'aria-label': 'To time zone', style: INPUT, onChange: function (e) { setTzTo(e.target.value); } }, tzOptions.map(function (z) { return h('option', { key: z, value: z }, z.replace(/_/g, ' ')); })))),
                    h('div', { style: { fontSize: 15, fontWeight: 700, color: 'var(--text)', lineHeight: 1.5 } }, isFinite(tzMs) ? formatZonedTime(tzMs, tzFrom) + '  →  ' + formatZonedTime(tzMs, tzTo) : 'Pick a date & time above')) : h('div', { style: { marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 } },
                    h('label', { style: LABEL }, unitCat === 'Currency' ? 'Amount' : 'Value'),
                    h('input', { className: 'finput', type: 'number', inputMode: 'decimal', step: 'any', value: unitVal, 'aria-label': 'Amount to convert', style: INPUT, onChange: function (e) { setUnitVal(e.target.value); } }),
                    h('div', { style: { display: 'flex', gap: 8 } },
                        h('div', { style: { flex: 1 } }, h('label', { style: LABEL }, 'From'), h('select', { className: 'fselect', value: unitFrom, 'aria-label': 'From unit', style: INPUT, onChange: function (e) { setUnitFrom(e.target.value); } }, unitCodes.map(function (code) { var udef = (CONVERSION_UNIT_CATEGORIES[unitCat] || {})[code]; return h('option', { key: code, value: code }, udef ? udef.name + ' (' + code + ')' : code); }))),
                        h('button', { type: 'button', className: 'btn', 'aria-label': 'Swap units', style: Object.assign({}, BTN_SM, { alignSelf: 'flex-end', flexShrink: 0 }), onClick: function () { var f3 = unitFrom; setUnitFrom(unitTo); setUnitTo(f3); } }, 'Swap'),
                        h('div', { style: { flex: 1 } }, h('label', { style: LABEL }, 'To'), h('select', { className: 'fselect', value: unitTo, 'aria-label': 'To unit', style: INPUT, onChange: function (e) { setUnitTo(e.target.value); } }, unitCodes.map(function (code) { var udef = (CONVERSION_UNIT_CATEGORIES[unitCat] || {})[code]; return h('option', { key: code, value: code }, udef ? udef.name + ' (' + code + ')' : code); })))),
                    h('div', { style: { fontSize: 16, fontWeight: 700, color: 'var(--text)', lineHeight: 1.5 } }, (unitVal === '' ? '—' : unitVal + ' ' + unitFrom + ' = ' + formatConvertedValue(unitResultVal) + ' ' + unitTo)),
                    unitCat === 'Currency' ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                        h('button', { type: 'button', className: 'btn', style: BTN_SM, onClick: refreshFxRates }, 'Refresh live rates'),
                        h('span', { style: HINT }, fxStatus || 'Bundled approximate rates — refresh for live rates.')) : null)));
        return h(Panel, { title: 'Units', icon: 'Ruler', onClose: onClose, initW: 560, initH: 560, storageKey: 'personalunits' }, body);
    }

    window.DailyPersonalTools = {
        Vault: Vault,
        Splitwise: Splitwise,
        Conversion: Conversion,
        Units: Units,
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
            CONVERSION_DOCX_PACKAGE: CONVERSION_DOCX_PACKAGE,
            CONVERSION_TEXT_TARGETS: CONVERSION_TEXT_TARGETS,
            parseConversionPageRange: parseConversionPageRange,
            parseCsvText: parseCsvText,
            csvFromRows: csvFromRows,
            dataToRows: dataToRows,
            jsonFromPages: jsonFromPages,
            xmlFromPages: xmlFromPages,
            svgWrapperXml: svgWrapperXml,
            pptxSlideXml: pptxSlideXml,
            pptxPresentationXml: pptxPresentationXml,
            pptxContentTypesXml: pptxContentTypesXml,
            epubFiles: epubFiles,
            parseSimpleYaml: parseSimpleYaml,
            yamlFromValue: yamlFromValue,
            parseSimpleToml: parseSimpleToml,
            tomlFromValue: tomlFromValue,
            parseXmlToValue: parseXmlToValue,
            xmlFromValue: xmlFromValue,
            convertDataValue: convertDataValue,
            convertDataText: convertDataText,
            groupConversionFiles: groupConversionFiles,
            isTiffBytes: isTiffBytes,
            isHeicBytes: isHeicBytes,
            decodeTiffImageData: decodeTiffImageData,
            bmpFromImageData: bmpFromImageData,
            icoFromPngs: icoFromPngs,
            audioBufferToWavBytes: audioBufferToWavBytes,
            isWinAnsiSafeText: isWinAnsiSafeText,
            pagesLinesNeedUnicode: pagesLinesNeedUnicode,
            resolveConversionCropRect: resolveConversionCropRect,
            ocrLangsFor: ocrLangsFor,
            CONVERSION_OCR_LANGS: CONVERSION_OCR_LANGS,
            epubSpinePaths: epubSpinePaths,
            CONVERSION_UNIT_CATEGORIES: CONVERSION_UNIT_CATEGORIES,
            CONVERSION_CURRENCY_CODES: CONVERSION_CURRENCY_CODES,
            CONVERSION_FALLBACK_RATES: CONVERSION_FALLBACK_RATES,
            convertUnitValue: convertUnitValue,
            formatConvertedValue: formatConvertedValue,
            conversionTimezones: conversionTimezones,
            formatZonedTime: formatZonedTime,
            fontChecksum: fontChecksum,
            parseSfntTableDir: parseSfntTableDir,
            assembleSfnt: assembleSfnt,
            parseWoffHeader: parseWoffHeader,
            rebuildSfntFromWoff: rebuildSfntFromWoff,
            encodeWoffFromSfnt: encodeWoffFromSfnt
        }
    };
})();
