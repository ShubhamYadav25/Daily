const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'personal-tools.js'), 'utf8');

function api() {
    const context = {
        window: { crypto: webcrypto },
        console, btoa, atob, crypto: webcrypto,
        TextEncoder, TextDecoder, URL, navigator: {}
    };
    context.window.crypto = webcrypto;
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyPersonalTools;
}

test('backend serves personal-tools.js and the app mount cannot crash without it', () => {
    const backend = fs.readFileSync(path.join(__dirname, '..', 'Backend', 'server.js'), 'utf8');
    assert.ok(backend.includes("'/src/tools/personal-tools.js': 'src/tools/personal-tools.js'"),
        'Backend static allowlist must include personal-tools.js or the deferred script 404s');
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(index.includes('src="./src/tools/personal-tools.js?v=1"'));
    assert.ok(index.includes('window.DailyPersonalTools && window.DailyPersonalTools.Vault'), 'Vault mount must be guarded');
    assert.ok(index.includes('window.DailyPersonalTools && window.DailyPersonalTools.Splitwise'), 'Splitwise mount must be guarded');
});

test('Splitwise adapts to mobile widths', () => {
    assert.ok(source.includes("window.matchMedia('(max-width: 640px)')"), 'Splitwise must detect narrow viewports');
    assert.ok(source.includes("className: 'splitwise-body'"), 'Splitwise body carries the mobile CSS hook');
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(index.includes('.splitwise-body .finput'), 'mobile inputs use 16px to stop iOS zoom');
});

test('ensureMemberNamed matches existing names without duplicating and adds new joiners', () => {
    const { helpers } = api();
    let n = 0;
    const makeId = () => 'm' + (++n);
    const group = { name: 'Trip', members: [{ id: 'a', name: 'Alex', color: '#111111' }, { id: 'b', name: 'Sam', color: '#222222' }] };

    const existing = helpers.ensureMemberNamed(group, ' alex ', makeId);
    assert.equal(existing.added, false);
    assert.equal(existing.member.id, 'a');
    assert.equal(existing.group.members.length, 2);

    const joined = helpers.ensureMemberNamed(group, 'Jordan', makeId);
    assert.equal(joined.added, true);
    assert.equal(joined.member.name, 'Jordan');
    assert.equal(joined.member.id, 'm1');
    assert.equal(joined.group.members.length, 3);
    assert.equal(group.members.length, 2);

    const anonymous = helpers.ensureMemberNamed(group, '  ', makeId);
    assert.equal(anonymous.added, false);
    assert.equal(anonymous.member, null);
    assert.ok(source.includes("'aria-label': 'Remove ' + m.name + ' from group'"), 'member removal must be exposed in the UI');
});

function counter(prefix) {
    let n = 0;
    return () => prefix + (++n);
}

/* Values from the vm realm fail deepStrictEqual on prototypes — compare as JSON. */
const plain = (v) => JSON.parse(JSON.stringify(v));

/* ── vault entries ─────────────────────────────────────────── */

test('vault entries normalize, validate and search with favorites first', () => {
    const h = api().helpers;
    const mk = counter('id');
    const entry = h.normalizeVaultEntry({ title: ' Gmail ', category: 'bogus', username: ' me@x.com ' }, mk);
    assert.equal(entry.title, 'Gmail');
    assert.equal(entry.category, 'login'); // unknown category coerced
    assert.equal(entry.username, 'me@x.com');
    assert.ok(entry.id);
    assert.equal(h.validateVaultEntry(entry).length, 0);
    assert.equal(h.validateVaultEntry({ title: ' ' }).length, 1);

    const entries = [
        h.normalizeVaultEntry({ id: 'a', title: 'Bank', category: 'finance', username: 'aman@bank', updatedAt: '2026-01-02T00:00:00Z' }, mk),
        h.normalizeVaultEntry({ id: 'b', title: 'Gmail', category: 'login', username: 'aman@gmail', favorite: true, updatedAt: '2026-01-01T00:00:00Z' }, mk),
        h.normalizeVaultEntry({ id: 'c', title: 'Old note', category: 'note', note: 'wifi secret', updatedAt: '2026-01-03T00:00:00Z' }, mk)
    ];
    assert.deepEqual(h.searchVaultEntries(entries, {}).map(e => e.id), ['b', 'c', 'a']);
    assert.deepEqual(h.searchVaultEntries(entries, { query: 'gmail' }).map(e => e.id), ['b']);
    assert.deepEqual(h.searchVaultEntries(entries, { category: 'finance' }).map(e => e.id), ['a']);
    assert.deepEqual(h.searchVaultEntries(entries, { favoritesOnly: true }).map(e => e.id), ['b']);
    assert.deepEqual(h.searchVaultEntries(entries, { query: 'wifi' }).map(e => e.id), ['c']);
});

test('password strength scores weak/common/repeated low and long mixed high', () => {
    const h = api().helpers;
    assert.equal(h.passwordStrength('').score, 0);
    assert.equal(h.passwordStrength('password').score, 1);
    assert.equal(h.passwordStrength('aaaaaaaa').score, 1);
    assert.equal(h.passwordStrength('abc').score, 1);
    const strong = h.passwordStrength('Xk9#mqP2$vL8!zR4');
    assert.ok(strong.score >= 4, JSON.stringify(strong));
    assert.ok(strong.entropy > 60);
});

test('generated passwords respect length, character classes and injected randomness', () => {
    const h = api().helpers;
    let n = 0;
    const rand = (max) => (n = (n + 7)) % max;
    const pw = h.generatePassword({ length: 20 }, rand);
    assert.equal(pw.length, 20);
    assert.match(pw, /[a-z]/);
    assert.match(pw, /[A-Z]/);
    assert.match(pw, /[0-9]/);
    assert.match(pw, /[^A-Za-z0-9]/);
    const lettersOnly = h.generatePassword({ length: 12, numbers: false, symbols: false }, rand);
    assert.equal(lettersOnly.length, 12);
    assert.doesNotMatch(lettersOnly, /[0-9]/);
    assert.equal(h.generatePassword({ length: 4 }, rand).length, 8); // clamped minimum
});

test('reused passwords and password age are flagged', () => {
    const h = api().helpers;
    const dup = h.duplicatePasswordIds([
        { id: 'a', password: 'same-one' },
        { id: 'b', password: '' },
        { id: 'c', password: 'same-one' },
        { id: 'd', password: 'unique-pass' }
    ]);
    assert.deepEqual(Object.keys(dup).sort(), ['a', 'c']);
    assert.equal(h.passwordAgeDays({ passwordUpdatedAt: '2026-01-01T00:00:00Z' }, Date.parse('2026-04-11T00:00:00Z')), 100);
    assert.equal(h.passwordAgeDays({ passwordUpdatedAt: '' }), null);
});

/* ── vault crypto ──────────────────────────────────────────── */

test('vault seals with AES-GCM: roundtrip works, wrong PIN and tamper fail', async () => {
    const tools = api();
    const h = tools.helpers;
    assert.equal(h.vaultCryptoAvailable(), true);
    const doc = { entries: [{ id: 'e1', title: 'Gmail', password: 's3cret-pw' }] };
    const { sealed, key } = await h.createSealedVault('correct-horse-battery', doc, { iterations: 2000 });
    assert.equal(h.isSealedVault(sealed), true);
    assert.equal(sealed.alg, 'AES-256-GCM');
    assert.equal(sealed.kdf, 'PBKDF2-SHA256');
    assert.ok(!JSON.stringify(sealed).includes('s3cret-pw'), 'plaintext must not appear in the sealed blob');
    assert.ok(!JSON.stringify(sealed).includes('correct-horse-battery'));

    const opened = await h.openSealedVault('correct-horse-battery', sealed);
    assert.deepEqual(plain(opened.doc), doc);

    await assert.rejects(() => h.openSealedVault('wrong-pin', sealed));
    const tampered = Object.assign({}, sealed, { data: sealed.data.slice(0, -4) + 'AAAA' });
    await assert.rejects(() => h.openSealedVault('correct-horse-battery', tampered));

    const resealed = await h.resealVault(key, sealed, { entries: [] });
    const reopened = await h.openSealedVault('correct-horse-battery', resealed);
    assert.deepEqual(plain(reopened.doc), { entries: [] });
    assert.notEqual(resealed.iv, sealed.iv);
});

/* ── splitwise amounts & categories ────────────────────────── */

test('amount parsing converts rupees to exact integer cents', () => {
    const h = api().helpers;
    assert.equal(h.parseAmountToCents('100'), 10000);
    assert.equal(h.parseAmountToCents('₹1,250.50'), 125050);
    assert.equal(h.parseAmountToCents('10.5'), 1050);
    assert.equal(h.parseAmountToCents('10.555'), null);
    assert.equal(h.parseAmountToCents('0'), null);
    assert.equal(h.parseAmountToCents('-50'), null);
    assert.equal(h.parseAmountToCents('abc'), null);
    assert.equal(h.formatMoney(10000), '₹100');
    assert.equal(h.formatMoney(125050), '₹1,250.50');
    assert.equal(h.centsToInput(1050), '10.5');
});

test('expense category is suggested from the title keywords', () => {
    const h = api().helpers;
    assert.equal(h.suggestExpenseCategory('Bike petrol'), 'ride');
    assert.equal(h.suggestExpenseCategory('Chai at the tapri'), 'drinks');
    assert.equal(h.suggestExpenseCategory('Hotel for 2 nights'), 'stay');
    assert.equal(h.suggestExpenseCategory('Pizza dinner'), 'food');
    assert.equal(h.suggestExpenseCategory('Flight to Goa'), 'travel');
    assert.equal(h.suggestExpenseCategory('Something random'), 'other');
    assert.equal(h.expenseCategory('food').icon, 'UtensilsCrossed');
    assert.equal(h.groupIcon('Goa Trip').icon, 'Tent');
    assert.equal(h.groupIcon('Flat 402').icon, 'House');
});

/* ── splitwise groups, shares, balances, settlements ───────── */

function tripGroup(h) {
    return h.normalizeGroup({
        name: 'Goa Trip',
        members: [{ name: 'Shubham' }, { name: 'Aman' }, { name: 'Nishant' }, { name: 'Priya' }]
    }, counter('id'));
}

test('groups normalize members (deduped, colored) and validate', () => {
    const h = api().helpers;
    const g = tripGroup(h);
    assert.deepEqual(plain(g.members.map(m => m.name)), ['Shubham', 'Aman', 'Nishant', 'Priya']);
    assert.ok(g.members.every(m => m.id && m.color));
    assert.equal(h.validateGroup(g).length, 0);
    assert.ok(h.validateGroup({ name: ' ', members: [] }).length >= 2);
    const dup = h.normalizeGroup({ name: 'X', members: [{ name: 'Aman' }, { name: 'aman' }, { name: 'Raj' }] }, counter('id'));
    assert.equal(dup.members.length, 2);
});

test('equal shares distribute remainder cents exactly', () => {
    const h = api().helpers;
    const shares = h.expenseShares({ amountCents: 10000, splitBetween: ['a', 'b', 'c'] });
    assert.deepEqual(plain(shares), { a: 3334, b: 3333, c: 3333 });
    assert.equal(Object.values(shares).reduce((s, v) => s + v, 0), 10000);
});

test('balances net a trip into simplified who-pays-whom settlements', () => {
    const h = api().helpers;
    const g = tripGroup(h);
    const [shubham, aman, nishant, priya] = g.members;
    const withExpenses = Object.assign({}, g, {
        expenses: [
            // Shubham paid 100 for bike, split between everyone
            h.normalizeExpense({ title: 'Bike', amountCents: 10000, paidBy: shubham.id, splitBetween: g.members.map(m => m.id), category: 'ride' }, g.members, counter('e')),
            // Aman paid 200 for chai, split between everyone
            h.normalizeExpense({ title: 'Chai', amountCents: 20000, paidBy: aman.id, splitBetween: g.members.map(m => m.id), category: 'drinks' }, g.members, counter('e')),
            // Nishant paid 300 only for Shubham + Nishant (specific people)
            h.normalizeExpense({ title: 'Snacks', amountCents: 30000, paidBy: nishant.id, splitBetween: [shubham.id, nishant.id], category: 'food' }, g.members, counter('e'))
        ]
    });
    const { balances, paidBy } = h.computeBalances(withExpenses);
    assert.equal(paidBy[shubham.id], 10000);
    assert.equal(paidBy[aman.id], 20000);
    assert.equal(paidBy[nishant.id], 30000);
    // Bike 10000/4 = 2500 each; chai 20000/4 = 5000 each; snacks 30000/2 = 15000 each.
    // Shubham: +10000 -2500 -5000 -15000 = -12500; Aman: +20000 -2500 -5000 = +12500
    // Nishant: +30000 -2500 -5000 -15000 = +7500; Priya: -2500 -5000 = -7500
    assert.equal(balances[shubham.id], -12500);
    assert.equal(balances[aman.id], 12500);
    assert.equal(balances[nishant.id], 7500);
    assert.equal(balances[priya.id], -7500);
    assert.equal(Object.values(balances).reduce((s, v) => s + v, 0), 0);

    const transfers = h.computeSettlements(balances);
    const totalMoved = transfers.reduce((s, t) => s + t.amountCents, 0);
    assert.equal(totalMoved, 20000); // only what is actually owed
    assert.ok(transfers.every(t => balances[t.fromId] < 0 && balances[t.toId] > 0));
    const priyaPays = transfers.filter(t => t.fromId === priya.id);
    assert.equal(priyaPays.reduce((s, t) => s + t.amountCents, 0), 7500);
    const shubhamPays = transfers.filter(t => t.fromId === shubham.id);
    assert.equal(shubhamPays.reduce((s, t) => s + t.amountCents, 0), 12500);

    // Recording every suggested payment settles everyone fully.
    const settled = Object.assign({}, withExpenses, {
        settlements: transfers.map((t, i) => ({
            id: 's' + i, fromId: t.fromId, toId: t.toId, amountCents: t.amountCents, date: '2026-01-05'
        }))
    });
    const after = h.computeBalances(settled).balances;
    assert.equal(after[priya.id], 0);
    assert.equal(Object.values(after).filter(v => v !== 0).length, 0);
});

test('backgrounds suggest by group name and survive normalization', () => {
    const h = api().helpers;
    assert.equal(h.suggestBackground('Goa Trip'), 'sunset-beach');
    assert.equal(h.suggestBackground('Manali snow trip'), 'winter-peaks');
    assert.equal(h.suggestBackground('Flat 402'), 'autumn-valley');
    assert.equal(h.suggestBackground('Office party'), 'city-night');
    assert.equal(h.suggestBackground('Random name'), 'dusk-mountains');
    assert.equal(h.backgroundTheme('nope').key, 'dusk-mountains');
    const seasons = new Set(h.GROUP_BACKGROUNDS.map(b => b.season));
    assert.ok(seasons.has('Spring') && seasons.has('Summer') && seasons.has('Autumn') && seasons.has('Winter'));
    const g = h.normalizeGroup({ name: 'Goa Trip', backgroundKey: 'aurora-night', members: [{ name: 'A' }, { name: 'B' }] }, counter('id'));
    assert.equal(g.backgroundKey, 'aurora-night');
    const g2 = h.normalizeGroup({ name: 'Goa Trip', members: [{ name: 'A' }, { name: 'B' }] }, counter('id'));
    assert.equal(g2.backgroundKey, 'sunset-beach');
});

test('group share link carries the group and the invite text is link-only', () => {
    const h = api().helpers;
    const g = h.normalizeGroup({
        name: 'Goa Trip 🏖',
        members: [{ name: 'Shubham ₹' }, { name: 'Aman' }]
    }, counter('id'));
    const withExp = Object.assign({}, g, {
        expenses: [h.normalizeExpense({ title: 'Chai', amountCents: 20000, paidBy: g.members[0].id, splitBetween: g.members.map(m => m.id) }, g.members, counter('e'))]
    });
    assert.ok(h.encodeGroupCode(withExp).length > 40);
    const shareUrl = h.buildGroupShareUrl(withExp, 'Shubham', 'http://localhost:8130/index.html');
    assert.ok(shareUrl.startsWith('http://localhost:8130/src/tools/group-share.html#g='), shareUrl);
    assert.ok(shareUrl.includes('&host=Shubham'));
    assert.equal(h.buildGroupShareUrl(withExp, '', 'not a url'), '');

    /* A group with a room ID shares the live room instead of a snapshot,
       and carries the relay so the join page can update the shared copy. */
    const roomGroup = Object.assign({}, withExp, { roomId: 'AB3K7M2Q' });
    const roomUrl = h.buildGroupShareUrl(roomGroup, 'Shubham', 'http://localhost:8130/index.html', 'https://relay.test');
    assert.ok(roomUrl.startsWith('http://localhost:8130/src/tools/group-share.html#room=AB3K7M2Q'), roomUrl);
    assert.ok(roomUrl.includes('&api=' + encodeURIComponent('https://relay.test')), roomUrl);
    assert.ok(roomUrl.includes('&host=Shubham'));
    assert.ok(h.buildGroupShareUrl(roomGroup, '', 'http://localhost:8130/index.html').startsWith('http://localhost:8130/src/tools/group-share.html#g='),
        'without a relay the room link falls back to the snapshot');
    assert.equal(h.normalizeGroup(roomGroup, counter('id')).roomId, 'AB3K7M2Q', 'room ID survives normalization');

    const invite = h.buildGroupInviteText(withExp, 'Shubham', 'http://localhost:8130/index.html', shareUrl);
    assert.match(invite, /Shubham wants you to join/);
    assert.match(invite, /Daily/);
    assert.ok(invite.includes('Join “Goa Trip 🏖” here: ' + shareUrl));
    assert.ok(!invite.includes('Import invite code'), 'no invite-code instructions');
    assert.ok(!invite.split('\n').includes(h.encodeGroupCode(withExp)), 'no standalone raw code line in the invite text');
});

test('group share landing page exists, is served by the backend, and joins into local storage', () => {
    const pagePath = path.join(__dirname, '..', 'src', 'tools', 'group-share.html');
    assert.ok(fs.existsSync(pagePath));
    const page = fs.readFileSync(pagePath, 'utf8');
    assert.ok(page.includes('daily_personal_split_v1'), 'join must persist into the Splitwise store');
    assert.ok(page.includes('daily_personal_open_split'), 'join must flag the app to open Splitwise');
    assert.ok(page.includes('Join group'));
    assert.ok(page.includes('id="joinName"'), 'join asks for your name');
    assert.ok(page.includes('applyJoinerName'), 'joiner name is added or matched, never duplicated');
    assert.ok(page.includes("get('room')"), 'room-ID invites are supported');
    assert.ok(page.includes('/api/personal'), 'room joins talk to the personal API');
    assert.ok(page.includes("method: 'PUT'"), 'joins update the shared room copy so the creator sees the member');
    assert.ok(page.includes('Enter your name so the group shows who joined'), 'room joins require a name so the member is visible to everyone');
    assert.ok(page.includes('daily_org_session') && page.includes('daily_guest_session'), 'local save matches the app account scope');
    assert.ok(!page.includes('Recent expenses'), 'no recent-expenses section');
    assert.ok(page.includes('Who pays whom'));
    assert.ok(page.includes('daily-icon.png'), 'branding logo');
    assert.ok(page.includes('sunset-beach') && page.includes('winter-peaks'), 'wallpaper themes');
    const backend = fs.readFileSync(path.join(__dirname, '..', 'Backend', 'server.js'), 'utf8');
    assert.ok(backend.includes("'/src/tools/group-share.html': 'src/tools/group-share.html'"));
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(index.includes("localStorage.getItem('daily_personal_open_split')"));
});

test('expense validation and summary text', () => {
    const h = api().helpers;
    assert.ok(h.validateExpense({ title: '', amountCents: 0, paidBy: '', splitBetween: [] }).length >= 3);
    const g = tripGroup(h);
    const [a, b] = g.members;
    const ok = h.normalizeExpense({ title: 'Chai', amountCents: 20000, paidBy: a.id, splitBetween: [a.id, b.id] }, g.members, counter('e'));
    assert.equal(h.validateExpense(ok).length, 0);
    const withExp = Object.assign({}, g, { expenses: [ok] });
    const text = h.settlementSummaryText(withExp);
    assert.match(text, /Total spent: ₹200/);
    assert.match(text, new RegExp(b.name + ' → ' + a.name + ': ₹100'));
    assert.match(text, /Chai — ₹200/);
});
