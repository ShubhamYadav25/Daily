const test = require('node:test');
const assert = require('node:assert/strict');
const { createOrgService, cleanAccountKey, cleanRoomId, generateRoomId } = require('../Backend/org');

/* In-memory fake for the personal-data SQL issued by Backend/org.js
   (Vault blobs + Splitwise rooms). Transactions snapshot on BEGIN. */
class PersonalFakePool {
    constructor() {
        this.tables = {
            personal_vaults: [], split_groups: [], split_group_accounts: [],
            personal_accounts: [], personal_sessions: []
        };
        this.seq = 0;
        this.snapshot = null;
    }
    connect() { return this; }
    release() { }
    nextId(prefix) { return prefix + '-' + (++this.seq); }
    dup() { throw Object.assign(new Error('duplicate key'), { code: '23505' }); }
    async query(sql, params = []) {
        const s = sql.replace(/\s+/g, ' ').trim();
        const T = this.tables;
        if (/^(CREATE TABLE|CREATE INDEX|ALTER TABLE|BEGIN|COMMIT|DO\b)/.test(s)) {
            if (s === 'BEGIN') this.snapshot = structuredClone(T);
            if (s === 'COMMIT') this.snapshot = null;
            return { rows: [], rowCount: 0 };
        }
        if (s === 'ROLLBACK') {
            if (this.snapshot) this.tables = this.snapshot;
            this.snapshot = null;
            return { rows: [], rowCount: 0 };
        }
        if (s.startsWith('INSERT INTO personal_vaults')) {
            const row = T.personal_vaults.find(v => v.account_key === params[0]);
            const sealed = JSON.parse(params[1]);
            const updated_at = ++this.seq;
            if (row) { row.sealed = sealed; row.updated_at = updated_at; }
            else T.personal_vaults.push({ account_key: params[0], sealed, updated_at });
            return { rows: [{ updated_at }], rowCount: 1 };
        }
        if (s.startsWith('SELECT sealed, updated_at FROM personal_vaults')) {
            const row = T.personal_vaults.find(v => v.account_key === params[0]);
            return { rows: row ? [{ sealed: row.sealed, updated_at: row.updated_at }] : [], rowCount: row ? 1 : 0 };
        }
        if (s.startsWith('INSERT INTO split_groups')) {
            if (T.split_groups.some(g => g.id === params[0])) this.dup();
            const row = { id: params[0], group_data: JSON.parse(params[1]), owner_key: params[2], updated_at: ++this.seq };
            T.split_groups.push(row);
            return { rows: [{ updated_at: row.updated_at }], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO split_group_accounts')) {
            if (T.split_group_accounts.some(a => a.group_id === params[0] && a.account_key === params[1])) {
                return { rows: [], rowCount: 0 };
            }
            T.split_group_accounts.push({ group_id: params[0], account_key: params[1] });
            return { rows: [], rowCount: 1 };
        }
        if (s.startsWith('SELECT id, group_data, updated_at FROM split_groups WHERE id')) {
            const row = T.split_groups.find(g => g.id === params[0]);
            return { rows: row ? [{ id: row.id, group_data: row.group_data, updated_at: row.updated_at }] : [], rowCount: row ? 1 : 0 };
        }
        if (s.startsWith('UPDATE split_groups')) {
            const row = T.split_groups.find(g => g.id === params[0]);
            if (!row) return { rows: [], rowCount: 0 };
            row.group_data = JSON.parse(params[1]);
            row.updated_at = ++this.seq;
            return { rows: [{ id: row.id, updated_at: row.updated_at }], rowCount: 1 };
        }
        if (s.startsWith('SELECT id FROM split_groups WHERE id')) {
            const row = T.split_groups.find(g => g.id === params[0]);
            return { rows: row ? [{ id: row.id }] : [], rowCount: row ? 1 : 0 };
        }
        if (s.startsWith('SELECT g.id, g.group_data, g.updated_at FROM split_groups g')) {
            const rows = T.split_group_accounts
                .filter(a => a.account_key === params[0])
                .map(a => T.split_groups.find(g => g.id === a.group_id))
                .filter(Boolean)
                .sort((a, b) => b.updated_at - a.updated_at)
                .map(g => ({ id: g.id, group_data: g.group_data, updated_at: g.updated_at }));
            return { rows, rowCount: rows.length };
        }
        if (s.startsWith('DELETE FROM split_groups WHERE id')) {
            const idx = T.split_groups.findIndex(g => g.id === params[0]);
            if (idx === -1) return { rows: [], rowCount: 0 };
            const [row] = T.split_groups.splice(idx, 1);
            T.split_group_accounts = T.split_group_accounts.filter(a => a.group_id !== row.id);
            return { rows: [{ id: row.id }], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO personal_accounts')) {
            if (T.personal_accounts.some(a => a.email === params[1])) this.dup();
            const row = { id: this.nextId('paccount'), display_name: params[0], email: params[1], password_hash: params[2] };
            T.personal_accounts.push(row);
            return { rows: [{ id: row.id, email: row.email, display_name: row.display_name }], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO personal_sessions')) {
            T.personal_sessions.push({ token_hash: params[0], account_id: params[1] });
            return { rows: [], rowCount: 1 };
        }
        if (s.startsWith('SELECT id, email, display_name, password_hash FROM personal_accounts')) {
            const row = T.personal_accounts.find(a => a.email === params[0]);
            return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        }
        if (s.startsWith('SELECT a.id, a.email, a.display_name FROM personal_sessions')) {
            const session = T.personal_sessions.find(x => x.token_hash === params[0]);
            const account = session && T.personal_accounts.find(a => a.id === session.account_id);
            return {
                rows: account ? [{ id: account.id, email: account.email, display_name: account.display_name }] : [],
                rowCount: account ? 1 : 0
            };
        }
        if (s.startsWith('DELETE FROM personal_sessions')) {
            T.personal_sessions = T.personal_sessions.filter(x => x.token_hash !== params[0]);
            return { rows: [], rowCount: 1 };
        }
        throw new Error('PersonalFakePool: unsupported SQL: ' + s);
    }
}

function service() {
    const pool = new PersonalFakePool();
    return { pool, svc: createOrgService({ getPool: () => pool }) };
}

const GUEST_A = { accountKey: 'guest:device-aaaaaaaa' };
const GUEST_B = { accountKey: 'guest:device-bbbbbbbb' };

test('account keys and room IDs are validated and room IDs are unambiguous', () => {
    assert.equal(cleanAccountKey('guest:device-1234'), 'guest:device-1234');
    assert.equal(cleanAccountKey('user:0b7c4a2e-1111-2222-3333-444455556666'), 'user:0b7c4a2e-1111-2222-3333-444455556666');
    assert.throws(() => cleanAccountKey('hacker'), /valid account key/);
    assert.throws(() => cleanAccountKey(''), /valid account key/);
    const id = generateRoomId();
    assert.match(id, /^[A-Z0-9]{8}$/);
    assert.doesNotMatch(id, /[01OI]/);
    assert.equal(cleanRoomId(' ab12cd34 '), 'AB12CD34');
    assert.throws(() => cleanRoomId('!!'), /valid group ID/);
});

test('vault blobs are stored per account and never leak across accounts', async () => {
    const { svc } = service();
    const sealed = { v: 1, alg: 'AES-256-GCM', salt: 's', iv: 'i', data: 'ciphertext' };
    await svc.savePersonalVault(null, { ...GUEST_A, sealed });
    assert.deepEqual((await svc.getPersonalVault(null, GUEST_A)).sealed, sealed);
    assert.equal((await svc.getPersonalVault(null, GUEST_B)).sealed, null);

    /* An authenticated account always wins over a client-supplied key. */
    const auth = { userId: 'user-1' };
    await svc.savePersonalVault(auth, { accountKey: GUEST_B.accountKey, sealed: { ...sealed, data: 'other' } });
    assert.equal((await svc.getPersonalVault(auth, {})).sealed.data, 'other');
    assert.equal((await svc.getPersonalVault(null, GUEST_B)).sealed, null);

    await assert.rejects(() => svc.savePersonalVault(null, { ...GUEST_A, sealed: null }), /sealed vault object/);
});

test('split groups get a unique room ID, open without login, and list per account', async () => {
    const { svc } = service();
    const created = await svc.createSplitGroup(null, {
        ...GUEST_A,
        group: { name: 'Goa Trip', members: [{ id: 'm1', name: 'A' }, { id: 'm2', name: 'B' }], expenses: [] }
    });
    assert.match(created.id, /^[A-Z0-9]{8}$/);

    /* Anyone with the ID can open it, signed in or not. */
    const opened = await svc.getSplitGroup(created.id.toLowerCase());
    assert.equal(opened.group.name, 'Goa Trip');

    /* Only the creating account has it in its list. */
    assert.deepEqual((await svc.listSplitGroups(null, GUEST_A)).groups.map(g => g.id), [created.id]);
    assert.deepEqual((await svc.listSplitGroups(null, GUEST_B)).groups, []);

    /* The ID is the edit key; updates are visible to the next reader. */
    await svc.saveSplitGroup(created.id, { group: { ...opened.group, name: 'Goa Trip 2026' } });
    assert.equal((await svc.getSplitGroup(created.id)).group.name, 'Goa Trip 2026');

    /* Joining associates it with another account. */
    await svc.joinSplitGroup(null, created.id, GUEST_B);
    assert.deepEqual((await svc.listSplitGroups(null, GUEST_B)).groups.map(g => g.id), [created.id]);

    await assert.rejects(() => svc.getSplitGroup('ZZZZZZZZ'), /No group found/);
    await svc.deleteSplitGroup(created.id);
    await assert.rejects(() => svc.getSplitGroup(created.id), /No group found/);
});

test('groups created while signed in with a personal account list on other devices, and joins dedupe by name', async () => {
    const { svc } = service();
    const acct = await svc.personalSignup({ name: 'Alex', email: 'alex2@example.com', password: 'long-enough-pw' });
    const auth = await svc.personalAuthenticate(acct.token);
    assert.equal(auth.accountKey, 'account:' + acct.user.id);

    /* Created while signed in: linked to the personal account. */
    const created = await svc.createSplitGroup(auth, {
        group: { name: 'Flat 402', members: [{ id: 'm1', name: 'Alex' }, { id: 'm2', name: 'Sam' }], expenses: [] }
    });

    /* A fresh login (another device) lists the group for the same account. */
    const login2 = await svc.personalLogin({ email: 'alex2@example.com', password: 'long-enough-pw' });
    const auth2 = await svc.personalAuthenticate(login2.token);
    assert.deepEqual((await svc.listSplitGroups(auth2, {})).groups.map(g => g.id), [created.id]);

    /* Joining with a name already in the group (any case) adds no duplicate. */
    await svc.joinSplitGroup(auth2, created.id, { memberName: 'alex' });
    let opened = await svc.getSplitGroup(created.id);
    assert.equal(opened.group.members.length, 2);

    /* Joining with a new name appends that person exactly once. */
    await svc.joinSplitGroup(null, created.id, { accountKey: 'guest:device-cccccccc', memberName: 'Jordan' });
    await svc.joinSplitGroup(null, created.id, { accountKey: 'guest:device-cccccccc', memberName: 'Jordan' });
    opened = await svc.getSplitGroup(created.id);
    assert.equal(opened.group.members.length, 3);
    assert.ok(opened.group.members.some(m => m.name === 'Jordan'));
    assert.deepEqual((await svc.listSplitGroups(null, { accountKey: 'guest:device-cccccccc' })).groups.map(g => g.id), [created.id]);
});

test('personal email accounts sign up, log in, expire on logout and scope their vault', async () => {
    const { svc } = service();
    const created = await svc.personalSignup({ name: 'Alex', email: 'alex@example.com', password: 'long-enough-pw' });
    assert.ok(created.token);
    assert.equal(created.user.name, 'Alex');
    assert.equal(created.user.email, 'alex@example.com');

    await assert.rejects(
        () => svc.personalSignup({ name: 'Alex', email: 'alex@example.com', password: 'long-enough-pw' }),
        /already exists/);
    await assert.rejects(
        () => svc.personalLogin({ email: 'alex@example.com', password: 'wrong-password' }),
        /Invalid email or password/);

    const login = await svc.personalLogin({ email: 'alex@example.com', password: 'long-enough-pw' });
    const me = await svc.personalAuthenticate(login.token);
    assert.equal(me.accountKey, 'account:' + created.user.id);
    assert.equal(await svc.personalAuthenticate('not-a-token'), null);

    await svc.personalLogout(login.token);
    assert.equal(await svc.personalAuthenticate(login.token), null);

    /* The personal account key isolates its Vault from guest devices. */
    const sealed = { v: 1, alg: 'AES-256-GCM', salt: 's', iv: 'i', data: 'personal-cipher' };
    await svc.savePersonalVault(me, { sealed });
    assert.equal((await svc.getPersonalVault(me, {})).sealed.data, 'personal-cipher');
    assert.equal((await svc.getPersonalVault(null, GUEST_A)).sealed, null);
});
