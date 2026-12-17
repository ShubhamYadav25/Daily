const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
    createOrgService, handleOrgRequest, isAllowedOrgOrigin, hashPassword, verifyPassword, generateTempPassword
} = require('../Backend/org');

/* In-memory fake for the exact SQL statements Backend/org.js issues.
   Transactions snapshot on BEGIN and restore on ROLLBACK. */
class FakePool {
    constructor() {
        this.tables = { organizations: [], users: [], org_memberships: [], sessions: [], boards: [], board_members: [], share_tokens: [] };
        this.seq = 0;
        this.snapshot = null;
    }
    connect() { return this; }
    release() { }
    nextId(prefix) { return prefix + '-' + (++this.seq); }
    dup() { throw Object.assign(new Error('duplicate key'), { code: '23505' }); }
    userById(id) { return this.tables.users.find(u => u.id === id); }
    memberRow(user, membership) {
        const org = this.tables.organizations.find(o => o.id === membership.org_id);
        return {
            user_id: user.id, id: user.id, email: user.email, display_name: user.display_name,
            password_hash: user.password_hash, must_change_password: user.must_change_password,
            org_id: membership.org_id, role: membership.role,
            org_name: org && org.name, org_slug: org && org.slug
        };
    }
    async query(sql, params = []) {
        const s = sql.replace(/\s+/g, ' ').trim();
        const T = this.tables;
        if (/^(CREATE TABLE|CREATE INDEX|ALTER TABLE|BEGIN|COMMIT|DO\b)/.test(s)) {
            if (s === 'BEGIN') this.snapshot = structuredClone(T);
            if (s === 'COMMIT') this.snapshot = null;
            return { rows: [], rowCount: 0 };
        }
        if (s.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
        if (s === 'ROLLBACK') {
            if (this.snapshot) this.tables = this.snapshot;
            this.snapshot = null;
            return { rows: [], rowCount: 0 };
        }
        if (s.startsWith('INSERT INTO organizations')) {
            const row = { id: this.nextId('org'), name: params[0], slug: params[1], created_at: ++this.seq };
            if (T.organizations.some(o => o.slug === row.slug)) this.dup();
            T.organizations.push(row);
            return { rows: [row], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO users')) {
            if (T.users.some(u => u.email === params[1])) this.dup();
            const row = {
                id: this.nextId('user'), display_name: params[0], email: params[1],
                password_hash: params[2], must_change_password: params[3], created_at: ++this.seq
            };
            T.users.push(row);
            return { rows: [{ id: row.id, email: row.email, display_name: row.display_name, must_change_password: row.must_change_password }], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO org_memberships')) {
            const role = params.length > 2 ? params[2]
                : (s.includes("'admin'") ? 'admin' : s.includes("'member'") ? 'member' : 'owner');
            if (T.org_memberships.some(m => m.user_id === params[0] && m.org_id === params[1])) this.dup();
            T.org_memberships.push({ user_id: params[0], org_id: params[1], role, created_at: ++this.seq });
            return { rows: [], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO sessions')) {
            T.sessions.push({ token_hash: params[0], user_id: params[1], org_id: params[2] });
            return { rows: [], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO boards')) {
            const row = {
                id: this.nextId('board'), org_id: params[0], name: params[1],
                board_data: JSON.parse(params[2]), created_by: params[3], version: 1,
                created_at: ++this.seq, updated_at: 't' + this.seq
            };
            T.boards.push(row);
            return { rows: [{ id: row.id, name: row.name, created_at: row.created_at, updated_at: row.updated_at }], rowCount: 1 };
        }
        if (s.startsWith('INSERT INTO board_members')) {
            if (T.board_members.some(m => m.board_id === params[0] && m.user_id === params[1])) {
                return { rows: [], rowCount: 0 };
            }
            T.board_members.push({ board_id: params[0], user_id: params[1], added_by: params[2] });
            return { rows: [], rowCount: 1 };
        }
        if (s.includes('FROM sessions s')) {
            const session = T.sessions.find(x => x.token_hash === params[0]);
            if (!session) return { rows: [], rowCount: 0 };
            const user = this.userById(session.user_id);
            const membership = T.org_memberships.find(m => m.user_id === user.id && m.org_id === session.org_id);
            if (!user || !membership) return { rows: [], rowCount: 0 };
            return { rows: [this.memberRow(user, membership)], rowCount: 1 };
        }
        if (s.includes('SELECT o.id, o.name, o.slug')) {
            const user = T.users.find(u => u.email === params[0]);
            if (!user) return { rows: [], rowCount: 0 };
            const memberships = T.org_memberships.filter(m => m.user_id === user.id).sort((a, b) => a.created_at - b.created_at);
            const rows = memberships.map(m => {
                const org = T.organizations.find(o => o.id === m.org_id);
                return { id: org.id, name: org.name, slug: org.slug };
            });
            return { rows, rowCount: rows.length };
        }
        if (s.includes('FROM users u JOIN org_memberships')) {
            const user = T.users.find(u => u.email === params[0]);
            if (!user) return { rows: [], rowCount: 0 };
            const memberships = T.org_memberships.filter(m => m.user_id === user.id).sort((a, b) => a.created_at - b.created_at);
            return { rows: memberships.map(m => this.memberRow(user, m)), rowCount: memberships.length };
        }
        if (s.includes('FROM users WHERE email')) {
            const user = T.users.find(u => u.email === params[0]);
            return { rows: user ? [{ id: user.id, email: user.email, display_name: user.display_name, must_change_password: user.must_change_password }] : [], rowCount: user ? 1 : 0 };
        }
        if (s.includes('SELECT password_hash FROM users WHERE id')) {
            const user = this.userById(params[0]);
            return { rows: user ? [{ password_hash: user.password_hash }] : [], rowCount: user ? 1 : 0 };
        }
        if (s.includes('SELECT count(*)::int AS total FROM org_memberships WHERE user_id')) {
            const total = T.org_memberships.filter(m => m.user_id === params[0]).length;
            return { rows: [{ total }], rowCount: 1 };
        }
        if (s.includes('SELECT count(*)::int AS total FROM org_memberships')) {
            const total = T.org_memberships.filter(m => m.org_id === params[0] && m.role === params[1]).length;
            return { rows: [{ total }], rowCount: 1 };
        }
        if (s.includes('SELECT role FROM org_memberships')) {
            const m = T.org_memberships.find(x => x.org_id === params[0] && x.user_id === params[1]);
            return { rows: m ? [{ role: m.role }] : [], rowCount: m ? 1 : 0 };
        }
        if (s.includes('FROM org_memberships m')) {
            const rows = T.org_memberships.filter(m => m.org_id === params[0])
                .sort((a, b) => a.created_at - b.created_at)
                .map(m => { const u = this.userById(m.user_id); return { id: u.id, email: u.email, display_name: u.display_name, role: m.role, must_change_password: u.must_change_password }; });
            return { rows, rowCount: rows.length };
        }
        if (s.includes('SELECT id, name, created_by') && s.includes('FROM boards WHERE org_id')) {
            const rows = T.boards.filter(b => b.org_id === params[0]).sort((a, b) => a.created_at - b.created_at)
                .map(b => ({ id: b.id, name: b.name, created_by: b.created_by, created_at: b.created_at, updated_at: b.updated_at }));
            return { rows, rowCount: rows.length };
        }
        if (s.includes('SELECT board_id, user_id FROM board_members')) {
            const orgBoardIds = new Set(T.boards.filter(b => b.org_id === params[0]).map(b => b.id));
            const rows = T.board_members.filter(m => orgBoardIds.has(m.board_id));
            return { rows, rowCount: rows.length };
        }
        if (s.startsWith('SELECT') && s.includes('FROM boards WHERE id')) {
            const board = T.boards.find(b => b.id === params[0]);
            return { rows: board ? [board] : [], rowCount: board ? 1 : 0 };
        }
        if (s.includes('FROM board_members bm')) {
            const rows = T.board_members.filter(m => m.board_id === params[0]).map(m => {
                const u = this.userById(m.user_id);
                const membership = T.org_memberships.find(x => x.user_id === m.user_id && x.org_id === params[1]);
                return { id: u.id, email: u.email, display_name: u.display_name, role: membership ? membership.role : 'member' };
            }).sort((a, b) => a.display_name.localeCompare(b.display_name));
            return { rows, rowCount: rows.length };
        }
        if (s.includes('SELECT user_id FROM board_members WHERE board_id')) {
            const rows = T.board_members.filter(m => m.board_id === params[0]).map(m => ({ user_id: m.user_id }));
            return { rows, rowCount: rows.length };
        }
        if (s.startsWith('UPDATE org_memberships SET role')) {
            const m = T.org_memberships.find(x => x.org_id === params[1] && x.user_id === params[2]);
            if (m) m.role = params[0];
            return { rows: [], rowCount: m ? 1 : 0 };
        }
        if (s.startsWith('UPDATE users SET password_hash')) {
            const u = this.userById(params[1]);
            if (u) { u.password_hash = params[0]; u.must_change_password = s.includes('must_change_password = true'); }
            return { rows: [], rowCount: u ? 1 : 0 };
        }
        if (s.startsWith('UPDATE boards SET board_data')) {
            const b = T.boards.find(x => x.id === params[1] && x.org_id === params[2]);
            if (!b) return { rows: [], rowCount: 0 };
            if (s.includes('AND version = $4') && b.version !== params[3]) return { rows: [], rowCount: 0 };
            b.board_data = JSON.parse(params[0]);
            b.version = (b.version || 1) + 1;
            b.updated_at = 't' + (++this.seq);
            return { rows: [{ version: b.version, updated_at: b.updated_at }], rowCount: 1 };
        }
        if (s.startsWith('DELETE FROM sessions WHERE token_hash')) {
            const before = T.sessions.length;
            T.sessions = T.sessions.filter(x => x.token_hash !== params[0]);
            return { rows: [], rowCount: before - T.sessions.length };
        }
        if (s.startsWith('DELETE FROM sessions WHERE user_id')) {
            const before = T.sessions.length;
            if (s.includes('token_hash <>')) {
                T.sessions = T.sessions.filter(x => !(x.user_id === params[0] && x.token_hash !== params[1]));
            } else if (s.includes('org_id')) {
                T.sessions = T.sessions.filter(x => !(x.user_id === params[0] && x.org_id === params[1]));
            } else {
                T.sessions = T.sessions.filter(x => x.user_id !== params[0]);
            }
            return { rows: [], rowCount: before - T.sessions.length };
        }
        if (s.startsWith('DELETE FROM board_members WHERE user_id')) {
            const orgBoardIds = new Set(T.boards.filter(b => b.org_id === params[1]).map(b => b.id));
            const before = T.board_members.length;
            T.board_members = T.board_members.filter(m => !(m.user_id === params[0] && orgBoardIds.has(m.board_id)));
            return { rows: [], rowCount: before - T.board_members.length };
        }
        if (s.startsWith('DELETE FROM board_members WHERE board_id')) {
            const before = T.board_members.length;
            T.board_members = T.board_members.filter(m => !(m.board_id === params[0] && m.user_id === params[1]));
            return { rows: [], rowCount: before - T.board_members.length };
        }
        if (s.startsWith('DELETE FROM org_memberships WHERE org_id')) {
            const before = T.org_memberships.length;
            T.org_memberships = T.org_memberships.filter(m => !(m.org_id === params[0] && m.user_id === params[1]));
            return { rows: [], rowCount: before - T.org_memberships.length };
        }
        if (s.startsWith('DELETE FROM boards WHERE id')) {
            const before = T.boards.length;
            T.boards = T.boards.filter(b => !(b.id === params[0] && b.org_id === params[1]));
            T.board_members = T.board_members.filter(m => m.board_id !== params[0]);
            return { rows: [], rowCount: before - T.boards.length };
        }
        if (s.startsWith('INSERT INTO share_tokens')) {
            const memberInvite = s.includes('kind, role, max_uses');
            const row = memberInvite ? {
                id: this.nextId('share'), token_hash: params[0], kind: 'member', role: params[1],
                max_uses: 1, uses: 0, org_id: params[2], board_id: null, created_by: params[3],
                expires_at: 'exp-' + this.seq, revoked_at: null, created_at: ++this.seq
            } : {
                id: this.nextId('share'), token_hash: params[0], kind: params[1], role: null,
                max_uses: params[5], uses: 0, org_id: params[2], board_id: params[3], created_by: params[4],
                expires_at: 'exp-' + this.seq, revoked_at: null, created_at: ++this.seq
            };
            T.share_tokens.push(row);
            return { rows: [{ id: row.id, expires_at: row.expires_at, created_at: row.created_at }], rowCount: 1 };
        }
        if (s.includes('FROM share_tokens st')) {
            const link = T.share_tokens.find(x => x.token_hash === params[0] && !x.revoked_at);
            if (!link) return { rows: [], rowCount: 0 };
            const org = T.organizations.find(o => o.id === link.org_id);
            const board = link.board_id ? T.boards.find(b => b.id === link.board_id) : null;
            return {
                rows: [{
                    share_id: link.id, kind: link.kind, role: link.role, max_uses: link.max_uses, uses: link.uses || 0,
                    org_id: link.org_id, board_id: link.board_id,
                    created_by: link.created_by, org_name: org && org.name, org_slug: org && org.slug,
                    board_name: board ? board.name : null
                }],
                rowCount: 1
            };
        }
        if (s.startsWith('SELECT') && s.includes('FROM share_tokens WHERE id')) {
            const link = T.share_tokens.find(x => x.id === params[0]);
            return { rows: link ? [{ id: link.id, kind: link.kind, org_id: link.org_id, board_id: link.board_id }] : [], rowCount: link ? 1 : 0 };
        }
        if (s.startsWith('SELECT') && s.includes('FROM share_tokens WHERE')) {
            let rows = T.share_tokens.filter(x => x.org_id === params[0]);
            if (s.includes('kind IN')) rows = rows.filter(x => x.kind === 'org' || x.kind === 'member');
            else if (s.includes("kind = 'org'")) rows = rows.filter(x => x.kind === 'org');
            else rows = rows.filter(x => x.board_id === params[1]);
            rows = rows.slice().sort((a, b) => b.created_at - a.created_at)
                .map(x => ({ id: x.id, kind: x.kind, role: x.role, max_uses: x.max_uses, uses: x.uses || 0, board_id: x.board_id, created_by: x.created_by, expires_at: x.expires_at, revoked_at: x.revoked_at, created_at: x.created_at }));
            return { rows, rowCount: rows.length };
        }
        if (s.startsWith('UPDATE share_tokens SET uses')) {
            const link = T.share_tokens.find(x => x.id === params[0]);
            if (!link || (link.max_uses != null && (link.uses || 0) >= link.max_uses)) return { rows: [], rowCount: 0 };
            link.uses = (link.uses || 0) + 1;
            return { rows: [{ uses: link.uses }], rowCount: 1 };
        }
        if (s.startsWith('UPDATE share_tokens SET revoked_at')) {
            const link = T.share_tokens.find(x => x.id === params[0]);
            if (link) link.revoked_at = 'revoked';
            return { rows: [], rowCount: link ? 1 : 0 };
        }
        throw new Error('FakePool: unhandled SQL: ' + s);
    }
}

function makeService() {
    const fake = new FakePool();
    return { fake, service: createOrgService({ getPool: () => fake }) };
}

async function signupAcme(service) {
    return service.signup({
        orgName: 'Acme Logistics', adminName: 'Ada Admin', email: 'ada@acme.test', password: 'admin-pass-1',
        members: [
            { name: 'Dev One', email: 'dev@acme.test' },
            { name: 'Ops Two', email: 'ops@acme.test', password: 'ops-chosen-1' }
        ]
    });
}

test('password hashing verifies correct passwords and rejects wrong ones', async () => {
    const hash = await hashPassword('correct horse battery');
    assert.match(hash, /^scrypt\$16384\$8\$1\$/);
    assert.equal(await verifyPassword('correct horse battery', hash), true);
    assert.equal(await verifyPassword('wrong password', hash), false);
    assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
    assert.ok(generateTempPassword().length >= 8);
});

test('signup creates organization, owner admin and members with temp passwords', async () => {
    const { service } = makeService();
    const result = await signupAcme(service);
    assert.equal(result.org.name, 'Acme Logistics');
    assert.equal(result.user.email, 'ada@acme.test');
    assert.equal(result.user.role, 'admin');
    assert.equal(result.members.length, 2);
    assert.equal(typeof result.tempPasswords['dev@acme.test'], 'string');
    assert.equal(result.tempPasswords['dev@acme.test'].length >= 8, true);
    assert.equal(result.tempPasswords['ops@acme.test'], undefined, 'owner-provided passwords are not echoed');
    const auth = await service.authenticate(result.token);
    assert.equal(auth.role, 'admin');
    assert.equal(auth.orgName, 'Acme Logistics');

    const devLogin = await service.login({ email: 'dev@acme.test', password: result.tempPasswords['dev@acme.test'] });
    assert.equal(devLogin.user.role, 'member');
    assert.equal(devLogin.user.mustChangePassword, true);
    const opsLogin = await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' });
    assert.equal(opsLogin.user.mustChangePassword, false);
});

test('signup rejects a duplicate admin email and rolls back', async () => {
    const { fake, service } = makeService();
    await signupAcme(service);
    await assert.rejects(
        service.signup({ orgName: 'Copycat', adminName: 'Eve', email: 'ADA@acme.test', password: 'password-123' }),
        error => error.status === 409);
    assert.equal(fake.tables.organizations.length, 1);
});

test('login rejects wrong passwords with a generic message', async () => {
    const { service } = makeService();
    await signupAcme(service);
    await assert.rejects(service.login({ email: 'ada@acme.test', password: 'nope-nope-1' }),
        error => error.status === 401 && error.message === 'Invalid email or password');
    await assert.rejects(service.login({ email: 'ghost@acme.test', password: 'nope-nope-1' }),
        error => error.status === 401);
});

test('only owners manage members; temp-password members must change theirs', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const owner = await service.authenticate(signed.token);
    const devLogin = await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] });
    const dev = await service.authenticate(devLogin.token);
    await assert.rejects(
        service.addMember(dev, { name: 'Nope', email: 'nope@acme.test' }),
        error => error.status === 403);

    const added = await service.addMember(owner, { name: 'New Hire', email: 'hire@acme.test', role: 'member' });
    assert.equal(added.tempPassword.length >= 8, true);
    assert.equal(added.member.role, 'member');
    const hireLogin = await service.login({ email: 'hire@acme.test', password: added.tempPassword });
    assert.equal(hireLogin.user.mustChangePassword, true);
    const hire = await service.authenticate(hireLogin.token);
    await service.changePassword(hire, { currentPassword: added.tempPassword, newPassword: 'hire-secret-9' });
    const relogin = await service.login({ email: 'hire@acme.test', password: 'hire-secret-9' });
    assert.equal(relogin.user.mustChangePassword, false);
    await assert.rejects(
        service.changePassword(hire, { currentPassword: 'wrong-wrong', newPassword: 'hire-secret-10' }),
        error => error.status === 400);
});

test('admin maintains the org: last admin is protected and owners cannot manage admins', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    assert.equal(admin.role, 'admin');
    await assert.rejects(service.setMemberRole(admin, admin.userId, 'member'),
        error => error.status === 400 && /only admin/.test(error.message));
    await assert.rejects(service.removeMember(admin, admin.userId),
        error => error.status === 400 && /only admin/.test(error.message));

    const { members } = await service.listMembers(admin);
    const dev = members.find(m => m.email === 'dev@acme.test');
    const ops = members.find(m => m.email === 'ops@acme.test');
    await service.setMemberRole(admin, dev.id, 'owner');
    const after = await service.listMembers(admin);
    assert.equal(after.members.find(m => m.id === dev.id).role, 'owner');

    const devLogin = await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] });
    const devOwner = await service.authenticate(devLogin.token);
    assert.equal(devOwner.role, 'owner');
    await assert.rejects(service.setMemberRole(devOwner, admin.userId, 'member'), error => error.status === 403);
    await assert.rejects(service.setMemberRole(devOwner, ops.id, 'admin'), error => error.status === 403);
    await assert.rejects(
        service.addMember(devOwner, { name: 'Sneaky', email: 'sneaky@acme.test', role: 'admin' }),
        error => error.status === 403);
    await service.setMemberRole(devOwner, ops.id, 'owner');
    const finalMembers = await service.listMembers(admin);
    assert.equal(finalMembers.members.find(m => m.id === ops.id).role, 'owner');
});

test('company lookup by email returns the organization for the sign-in page', async () => {
    const { service } = makeService();
    await signupAcme(service);
    const found = await service.lookupOrgByEmail({ email: 'DEV@acme.test' });
    assert.equal(found.org.name, 'Acme Logistics');
    assert.ok(found.org.slug);
    await assert.rejects(service.lookupOrgByEmail({ email: 'ghost@acme.test' }),
        error => error.status === 404);
});

test('removing a member also removes board access and sessions', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const owner = await service.authenticate(signed.token);
    const board = await service.createBoard(owner, { name: 'Shipments' });
    const { members } = await service.listMembers(owner);
    const ops = members.find(m => m.email === 'ops@acme.test');
    await service.addBoardMember(owner, board.id, ops.id);
    const opsLogin = await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' });
    await service.removeMember(owner, ops.id);
    assert.equal(await service.authenticate(opsLogin.token), null);
    const detail = await service.getBoard(owner, board.id);
    assert.equal(detail.members.some(m => m.id === ops.id), false);
});

test('boards: owners create, members must be added, saves require membership', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const owner = await service.authenticate(signed.token);
    const devLogin = await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] });
    const dev = await service.authenticate(devLogin.token);
    const { members } = await service.listMembers(owner);
    const ops = members.find(m => m.email === 'ops@acme.test');

    await assert.rejects(service.createBoard(dev, { name: 'Dev board' }), error => error.status === 403);
    const board = await service.createBoard(owner, { name: 'Operations', boardData: { cols: [{ id: 'c1', label: 'To Do' }], cards: {} } });
    assert.deepEqual(board.memberIds, [owner.userId]);

    await assert.rejects(service.getBoard(dev, board.id), error => error.status === 403);
    assert.equal((await service.listBoards(dev)).boards.length, 0);
    assert.equal((await service.listBoards(owner)).boards.length, 1);

    await assert.rejects(service.addBoardMember(dev, board.id, ops.id), error => error.status === 403);
    await assert.rejects(service.addBoardMember(owner, board.id, 'user-999'), error => error.status === 400);
    assert.equal((await service.addBoardMember(owner, board.id, ops.id)).added, true);
    assert.equal((await service.addBoardMember(owner, board.id, ops.id)).added, false);

    const opsLogin = await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' });
    const opsAuth = await service.authenticate(opsLogin.token);
    const detail = await service.getBoard(opsAuth, board.id);
    assert.equal(detail.boardData.cols[0].label, 'To Do');
    assert.ok(detail.members.some(m => m.id === ops.id && m.name === 'Ops Two'));

    await service.saveBoard(opsAuth, board.id, { cols: [{ id: 'c1', label: 'Doing' }], cards: { c1: [{ id: 'k1', task: 'Ship it' }] } });
    const saved = await service.getBoard(owner, board.id);
    assert.equal(saved.boardData.cols[0].label, 'Doing');
    assert.equal(saved.boardData.cards.c1[0].task, 'Ship it');

    await assert.rejects(service.saveBoard(dev, board.id, { cols: [], cards: {} }), error => error.status === 403);

    /* Admin maintains every board even when not a board member. */
    await service.removeBoardMember(owner, board.id, owner.userId);
    const adminView = await service.getBoard(owner, board.id);
    assert.equal(adminView.name, 'Operations');
    assert.equal(adminView.members.some(m => m.id === owner.userId), false);

    await service.deleteBoard(owner, board.id);
    await assert.rejects(service.getBoard(owner, board.id), error => error.status === 404);
});

test('owners see and manage only their own boards; admin sees all', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const initial = await service.listMembers(admin);
    const dev = initial.members.find(m => m.email === 'dev@acme.test');
    const ops = initial.members.find(m => m.email === 'ops@acme.test');
    await service.setMemberRole(admin, dev.id, 'owner');
    await service.setMemberRole(admin, ops.id, 'owner');
    const devAuth = await service.authenticate((await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] })).token);
    const opsAuth = await service.authenticate((await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' })).token);

    const devBoard = await service.createBoard(devAuth, { name: 'Dev standup' });
    const opsBoard = await service.createBoard(opsAuth, { name: 'Ops board' });
    const adminBoard = await service.createBoard(admin, { name: 'Admin board' });

    assert.deepEqual((await service.listBoards(admin)).boards.map(b => b.id).sort(),
        [devBoard.id, opsBoard.id, adminBoard.id].sort());
    assert.deepEqual((await service.listBoards(devAuth)).boards.map(b => b.id), [devBoard.id]);
    assert.deepEqual((await service.listBoards(opsAuth)).boards.map(b => b.id), [opsBoard.id]);

    await assert.rejects(service.getBoard(devAuth, opsBoard.id), error => error.status === 403);
    await assert.rejects(service.addBoardMember(devAuth, opsBoard.id, ops.id), error => error.status === 403);
    await assert.rejects(service.deleteBoard(devAuth, opsBoard.id), error => error.status === 403);
    assert.equal((await service.getBoard(admin, opsBoard.id)).name, 'Ops board');

    /* Once added, an owner works on that board like any member. */
    await service.addBoardMember(opsAuth, opsBoard.id, dev.id);
    assert.deepEqual((await service.listBoards(devAuth)).boards.map(b => b.id).sort(),
        [devBoard.id, opsBoard.id].sort());
    const shared = await service.getBoard(devAuth, opsBoard.id);
    assert.equal(shared.name, 'Ops board');
    await assert.rejects(service.addBoardMember(devAuth, opsBoard.id, admin.userId), error => error.status === 403);
});

test('share links: admin shares org, board owner shares board, joining grants membership first', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const initial = await service.listMembers(admin);
    const dev = initial.members.find(m => m.email === 'dev@acme.test');
    const ops = initial.members.find(m => m.email === 'ops@acme.test');
    await service.setMemberRole(admin, dev.id, 'owner');
    const devAuth = await service.authenticate((await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] })).token);
    const board = await service.createBoard(devAuth, { name: 'Dev standup' });

    /* Org-wide link: admin only, owners cannot mint one. */
    await assert.rejects(service.createShareLink(devAuth, { kind: 'org' }), error => error.status === 403);
    const orgLink = await service.createShareLink(admin, { kind: 'org' });
    assert.equal(orgLink.kind, 'org');
    assert.ok(orgLink.token.length >= 24);

    /* Board link: the board's owner (and admin) only. */
    const opsAuth = await service.authenticate((await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' })).token);
    await assert.rejects(service.createShareLink(opsAuth, { kind: 'board', boardId: board.id }), error => error.status === 403);
    const boardLink = await service.createShareLink(devAuth, { kind: 'board', boardId: board.id });
    assert.equal(boardLink.kind, 'board');
    assert.equal(boardLink.boardId, board.id);

    const info = await service.shareInfo({ token: boardLink.token });
    assert.equal(info.org.name, 'Acme Logistics');
    assert.equal(info.board.name, 'Dev standup');

    /* Outsider joins by board link: organization membership first, then board. */
    const joined = await service.joinByShare({
        token: boardLink.token, name: 'Out Sider', email: 'out@personal.test', password: 'outsider-pass-1'
    });
    assert.equal(joined.org.name, 'Acme Logistics');
    assert.equal(joined.user.role, 'member');
    assert.equal(joined.joinedBoardId, board.id);
    const joinedAuth = await service.authenticate(joined.token);
    assert.equal((await service.getBoard(joinedAuth, board.id)).name, 'Dev standup');
    assert.ok((await service.listBoards(joinedAuth)).boards.some(b => b.id === board.id));

    /* Wrong password for an existing email joining by link is rejected. */
    await assert.rejects(service.joinByShare({
        token: boardLink.token, name: 'Out Sider', email: 'out@personal.test', password: 'wrong-password'
    }), error => error.status === 401);
    /* Existing account + correct password (no name needed) joins fine. */
    const rejoined = await service.joinByShare({
        token: boardLink.token, email: 'out@personal.test', password: 'outsider-pass-1'
    });
    assert.equal(rejoined.joinedBoardId, board.id);

    /* Org link joins the organization only — no board access. */
    const orgJoined = await service.joinByShare({
        token: orgLink.token, name: 'Org Only', email: 'orgonly@personal.test', password: 'orgonly-pass-1'
    });
    assert.equal(orgJoined.joinedBoardId, null);
    const orgAuth = await service.authenticate(orgJoined.token);
    assert.equal((await service.listBoards(orgAuth)).boards.length, 0);

    /* Signed-in user joins another org by board link (membership first). */
    const other = await service.signup({ orgName: 'Other Co', adminName: 'Ollie', email: 'ollie@other.test', password: 'other-pass-11', members: [] });
    const switched = await service.joinByShareAuthed(
        await service.authenticate(other.token), { token: boardLink.token });
    assert.equal(switched.org.name, 'Acme Logistics');
    assert.equal(switched.joinedBoardId, board.id);
    const switchedAuth = await service.authenticate(switched.token);
    assert.ok((await service.listBoards(switchedAuth)).boards.some(b => b.id === board.id));

    /* Revoking kills the link for info and joins. */
    await service.revokeShareLink(devAuth, boardLink.id);
    await assert.rejects(service.shareInfo({ token: boardLink.token }), error => error.status === 404);
    assert.equal((await service.listShareLinks(devAuth, board.id)).links[0].revoked, true);
    await assert.rejects(service.revokeShareLink(opsAuth, orgLink.id), error => error.status === 403);
});

test('member directory is scoped: owners see self and their board people, admin sees all', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const initial = await service.listMembers(admin);
    const dev = initial.members.find(m => m.email === 'dev@acme.test');
    const ops = initial.members.find(m => m.email === 'ops@acme.test');
    await service.setMemberRole(admin, dev.id, 'owner');
    const devAuth = await service.authenticate((await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] })).token);

    const devScoped = (await service.listMembers(devAuth)).members.map(m => m.id);
    assert.deepEqual(devScoped, [dev.id], 'owner with no boards sees only himself');
    assert.equal((await service.listMembers(devAuth, true)).members.length, 3, 'candidates still list everyone for managers');
    const opsAuth = await service.authenticate((await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' })).token);
    await assert.rejects(service.listMembers(opsAuth, true), error => error.status === 403);

    const board = await service.createBoard(devAuth, { name: 'Dev board' });
    await service.addBoardMember(devAuth, board.id, ops.id);
    const afterAdd = (await service.listMembers(devAuth)).members.map(m => m.id).sort();
    assert.deepEqual(afterAdd, [dev.id, ops.id].sort(), 'board member becomes visible, admin stays hidden');
    assert.equal((await service.listMembers(admin)).members.length, 3);
});

test('admin can reset any member password (owner cannot)', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const initial = await service.listMembers(admin);
    const dev = initial.members.find(m => m.email === 'dev@acme.test');
    await service.setMemberRole(admin, dev.id, 'owner');
    const devAuth = await service.authenticate((await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] })).token);
    await assert.rejects(service.adminResetMemberPassword(devAuth, dev.id, 'owner-set-pass-1'), error => error.status === 403);

    await service.adminResetMemberPassword(admin, dev.id, 'admin-reset-42');
    await assert.rejects(service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] }),
        error => error.status === 401);
    const relogin = await service.login({ email: 'dev@acme.test', password: 'admin-reset-42' });
    assert.equal(relogin.user.mustChangePassword, true);
});

test('admin password reset revokes sessions and refuses accounts shared with another org', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const dev = (await service.listMembers(admin)).members.find(m => m.email === 'dev@acme.test');
    const devSession = await service.login({ email: 'dev@acme.test', password: signed.tempPasswords['dev@acme.test'] });
    assert.ok(await service.authenticate(devSession.token));

    await service.adminResetMemberPassword(admin, dev.id, 'admin-reset-77');
    assert.equal(await service.authenticate(devSession.token), null, 'sessions are revoked by a reset');

    /* The same account joins a second organization; its credentials are
       global, so the first org's admin must not be able to reset them. */
    const other = await service.signup({ orgName: 'Other Co', adminName: 'Ollie', email: 'ollie@other.test', password: 'other-pass-11', members: [] });
    const otherAdmin = await service.authenticate(other.token);
    const link = await service.createShareLink(otherAdmin, { kind: 'org' });
    await service.joinByShare({ token: link.token, email: 'dev@acme.test', password: 'admin-reset-77' });
    await assert.rejects(service.adminResetMemberPassword(admin, dev.id, 'another-reset-1'),
        error => error.status === 400 && /another organization/.test(error.message));
});

test('changing a password revokes the other sessions but keeps the current one', async () => {
    const { service } = makeService();
    await signupAcme(service);
    const s1 = await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' });
    const s2 = await service.login({ email: 'ops@acme.test', password: 'ops-chosen-1' });
    const auth1 = await service.authenticate(s1.token);
    await service.changePassword(auth1, { currentPassword: 'ops-chosen-1', newPassword: 'ops-new-pass-2' }, s1.token);
    assert.ok(await service.authenticate(s1.token), 'the current session stays usable');
    assert.equal(await service.authenticate(s2.token), null, 'the other session is revoked');
});

test('board data shapes are validated so one client cannot break the board for everyone', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const board = await service.createBoard(admin, { name: 'Shape check' });
    for (const bad of [
        { cols: 'not-an-array', cards: {} },
        { cols: [], cards: 42 },
        { cols: [], cards: { TODO: 'not-an-array' } },
        { cols: [{ label: 'no id' }], cards: {} }
    ]) {
        await assert.rejects(service.saveBoard(admin, board.id, bad), error => error.status === 400, JSON.stringify(bad));
    }
    await service.saveBoard(admin, board.id, { cols: [{ id: 'TODO', label: 'To do' }], cards: { TODO: [{ id: 'c1', task: 'ok' }] } });
    assert.equal((await service.getBoard(admin, board.id)).boardData.cards.TODO[0].task, 'ok');
});

test('adding an existing account creates a single-use invite instead of attaching it', async () => {
    const { service } = makeService();
    const acme = await signupAcme(service);
    const admin = await service.authenticate(acme.token);
    await service.signup({ orgName: 'Other Co', adminName: 'Ollie', email: 'ollie@other.test', password: 'other-pass-11', members: [] });

    const added = await service.addMember(admin, { name: 'Ollie', email: 'ollie@other.test', role: 'owner' });
    assert.equal(added.existing, true);
    assert.equal(added.tempPassword, null);
    assert.equal(typeof added.inviteToken, 'string');
    assert.equal((await service.listMembers(admin)).members.some(m => m.email === 'ollie@other.test'), false, 'not attached yet');

    const joined = await service.joinByShare({ token: added.inviteToken, email: 'ollie@other.test', password: 'other-pass-11' });
    const joinedAuth = await service.authenticate(joined.token);
    assert.equal(joinedAuth.orgName, 'Acme Logistics');
    assert.equal(joinedAuth.role, 'owner');

    await assert.rejects(
        service.joinByShare({ token: added.inviteToken, name: 'Second', email: 'second@other.test', password: 'second-pass-1' }),
        error => error.status === 410);
});

test('share links enforce their use limit', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const link = await service.createShareLink(admin, { kind: 'org', maxUses: 1 });
    assert.equal(link.maxUses, 1);
    await service.joinByShare({ token: link.token, name: 'One', email: 'one@join.test', password: 'one-pass-1' });
    await assert.rejects(
        service.joinByShare({ token: link.token, name: 'Two', email: 'two@join.test', password: 'two-pass-2' }),
        error => error.status === 410);
});

test('board saves are versioned: a stale write is rejected instead of overwriting', async () => {
    const { service } = makeService();
    const signed = await signupAcme(service);
    const admin = await service.authenticate(signed.token);
    const board = await service.createBoard(admin, { name: 'Versioned' });
    const loaded = await service.getBoard(admin, board.id);
    const saved = await service.saveBoard(admin, board.id, { cols: [], cards: {} }, loaded.version);
    assert.equal(saved.version, loaded.version + 1);
    await assert.rejects(service.saveBoard(admin, board.id, { cols: [], cards: {} }, loaded.version),
        error => error.status === 409);
    const fresh = await service.getBoard(admin, board.id);
    await service.saveBoard(admin, board.id, { cols: [], cards: { TODO: [{ id: 'x', task: 'after conflict' }] } }, fresh.version);
});

test('http handler: OPTIONS, 503 without database, and a login round-trip', async () => {
    function mockExchange(method, url, body) {
        const req = new EventEmitter();
        req.method = method;
        req.url = url;
        req.headers = {};
        const res = {
            headers: {},
            setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
            removeHeader(k) { delete this.headers[k.toLowerCase()]; },
            writeHead(status) { this.status = status; },
            end(payload) { this.body = payload ? JSON.parse(payload) : null; }
        };
        return { req, res, body };
    }
    async function call(service, method, url, body, headers = {}) {
        const { req, res } = mockExchange(method, url, body);
        Object.assign(req.headers, headers);
        const pending = handleOrgRequest(req, res, url, service);
        setTimeout(() => {
            req.emit('data', Buffer.from(JSON.stringify(body || {})));
            req.emit('end');
        }, 25);
        await pending;
        return res;
    }

    const noDb = createOrgService({ getPool: () => null });
    const unavailable = await call(noDb, 'POST', '/api/org/login', { email: 'a@b.co', password: 'password-1' });
    assert.equal(unavailable.status, 503);

    const { service } = makeService();
    const options = await call(service, 'OPTIONS', '/api/org/login', {});
    assert.equal(options.status, 204);
    assert.match(options.headers['access-control-allow-headers'], /Authorization/);

    const signed = await call(service, 'POST', '/api/org/signup', {
        orgName: 'Globex', adminName: 'Gina', email: 'gina@globex.test', password: 'globex-pass-1', members: []
    });
    assert.equal(signed.status, 201);
    assert.equal(signed.body.user.role, 'admin');
    const logged = await call(service, 'POST', '/api/org/login', { email: 'gina@globex.test', password: 'globex-pass-1' });
    assert.equal(logged.status, 200);
    assert.equal(logged.body.org.name, 'Globex');

    /* A temporary password only unlocks account settings over HTTP. */
    const initech = await call(service, 'POST', '/api/org/signup', {
        orgName: 'Initech', adminName: 'Ivy', email: 'ivy@initech.test', password: 'initech-pass-1',
        members: [{ name: 'Temp User', email: 'temp@initech.test', role: 'member' }]
    });
    const tempPassword = initech.body.tempPasswords['temp@initech.test'];
    const tempLogin = await call(service, 'POST', '/api/org/login', { email: 'temp@initech.test', password: tempPassword });
    const tempAuth = { authorization: 'Bearer ' + tempLogin.body.token };
    const blocked = await call(service, 'GET', '/api/org/boards', null, tempAuth);
    assert.equal(blocked.status, 403);
    assert.match(blocked.body.error, /change your temporary password/);
    assert.equal((await call(service, 'GET', '/api/org/me', null, tempAuth)).status, 200);
    const changed = await call(service, 'POST', '/api/org/change-password',
        { currentPassword: tempPassword, newPassword: 'temp-own-pass-1' }, tempAuth);
    assert.equal(changed.status, 200);
    assert.equal((await call(service, 'GET', '/api/org/boards', null, tempAuth)).status, 200);

    /* Sign-in also sets an httpOnly cookie; cookie requests need CSRF checks. */
    assert.match(logged.headers['set-cookie'] || '', /daily_org_token=/);
    assert.match(logged.headers['set-cookie'] || '', /HttpOnly/);
    const cookie = 'daily_org_token=' + encodeURIComponent(logged.body.token);
    const viaCookie = await call(service, 'GET', '/api/org/me', null, { cookie });
    assert.equal(viaCookie.status, 200);
    assert.equal(viaCookie.body.org.name, 'Globex');
    const csrf = await call(service, 'POST', '/api/org/boards', { name: 'Evil' }, { cookie, origin: 'https://evil.example' });
    assert.equal(csrf.status, 403);
    const sameOrigin = await call(service, 'POST', '/api/org/boards', { name: 'Fine' }, { cookie, origin: 'http://localhost:5173' });
    assert.equal(sameOrigin.status, 201);
    const loggedOut = await call(service, 'POST', '/api/org/logout', {}, { cookie });
    assert.match(loggedOut.headers['set-cookie'] || '', /Max-Age=0/);

    /* Brute-force protection: the 11th attempt for one email is 429. */
    for (let attempt = 0; attempt < 10; attempt++) {
        const wrong = await call(service, 'POST', '/api/org/login', { email: 'brute@example.test', password: 'wrong-password' });
        assert.equal(wrong.status, 401);
    }
    const limited = await call(service, 'POST', '/api/org/login', { email: 'brute@example.test', password: 'wrong-password' });
    assert.equal(limited.status, 429);

    for (const origin of ['null', 'http://localhost:5173', 'http://127.0.0.1:8080', 'https://daily-six-sand.vercel.app']) {
        const pre = await call(service, 'OPTIONS', '/api/org/signup', {}, { origin });
        assert.equal(pre.status, 204, origin);
        assert.equal(pre.headers['access-control-allow-origin'], origin, origin);
        assert.equal(pre.headers['access-control-allow-credentials'], 'true', origin);
    }
    const evil = await call(service, 'OPTIONS', '/api/org/signup', {}, { origin: 'https://evil.example' });
    assert.equal(evil.status, 204);
    assert.equal(evil.headers['access-control-allow-origin'], undefined);
});

test('organization CORS allowlist covers file, localhost and production origins only', () => {
    assert.equal(isAllowedOrgOrigin('null'), true);
    assert.equal(isAllowedOrgOrigin('http://localhost:5500'), true);
    assert.equal(isAllowedOrgOrigin('https://localhost'), true);
    assert.equal(isAllowedOrgOrigin('http://127.0.0.1:3000'), true);
    assert.equal(isAllowedOrgOrigin('https://daily-six-sand.vercel.app'), true);
    assert.equal(isAllowedOrgOrigin('https://evil.example'), false);
    assert.equal(isAllowedOrgOrigin('http://localhost.evil.example'), false);
    assert.equal(isAllowedOrgOrigin('https://daily-six-sand.vercel.app.evil.example'), false);
    assert.equal(isAllowedOrgOrigin(''), false);
    assert.equal(isAllowedOrgOrigin(undefined), false);
});
