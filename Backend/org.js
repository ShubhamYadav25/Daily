const { randomUUID, randomBytes, createHash, scrypt, timingSafeEqual } = require('crypto');
const { promisify } = require('util');
const { createCache } = require('./cache');
const scryptAsync = promisify(scrypt);

/* Organizations, members, roles and boards — Postgres storage.
   Normalized core: organizations / users / org_memberships (role) /
   sessions / boards / board_members. Board contents stay one JSONB
   document (board_data) for now, exactly like survey templates, so the
   existing board UI JSON drops in unchanged; membership and assignment
   identity live in real tables. Passwords are scrypt hashes; session
   tokens are random and only their SHA-256 hash is stored.
   Individual mode never touches this module — it stays in localStorage. */
const ORG_DDL = [
    `CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE TABLE IF NOT EXISTS org_memberships (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'owner', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, org_id)
)`,
    /* Databases created before the admin role existed: widen the check. */
    `DO $$ BEGIN
  ALTER TABLE org_memberships DROP CONSTRAINT IF EXISTS org_memberships_role_check;
  ALTER TABLE org_memberships ADD CONSTRAINT org_memberships_role_check CHECK (role IN ('admin', 'owner', 'member'));
EXCEPTION WHEN undefined_table THEN NULL; END $$`,
    `CREATE INDEX IF NOT EXISTS org_memberships_org_idx ON org_memberships(org_id)`,
    `CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE TABLE IF NOT EXISTS boards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  board_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  version BIGINT NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE INDEX IF NOT EXISTS boards_org_idx ON boards(org_id)`,
    /* Databases created before optimistic concurrency: add the version. */
    `ALTER TABLE boards ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1`,
    `CREATE TABLE IF NOT EXISTS board_members (
  board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
)`,
    `CREATE INDEX IF NOT EXISTS board_members_user_idx ON board_members(user_id)`,
    /* Invite links: raw token shown once, only its hash stored. Org links
       are admin-only; board links are created by the board manager (admin
       or the board's owner). Joining always grants organization
       membership first — board access is layered on top of it. Member
       invites carry the role the inviter chose and replace silently
       attaching an existing account to another organization. */
    `CREATE TABLE IF NOT EXISTS share_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('org', 'board', 'member')),
  role TEXT,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  board_id UUID REFERENCES boards(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE INDEX IF NOT EXISTS share_tokens_org_idx ON share_tokens(org_id)`,
    /* Older databases: widen the kind check and add the new columns. */
    `ALTER TABLE share_tokens ADD COLUMN IF NOT EXISTS role TEXT`,
    `ALTER TABLE share_tokens ADD COLUMN IF NOT EXISTS max_uses INTEGER`,
    `ALTER TABLE share_tokens ADD COLUMN IF NOT EXISTS uses INTEGER NOT NULL DEFAULT 0`,
    `DO $$ BEGIN
  ALTER TABLE share_tokens DROP CONSTRAINT IF EXISTS share_tokens_kind_check;
  ALTER TABLE share_tokens ADD CONSTRAINT share_tokens_kind_check CHECK (kind IN ('org', 'board', 'member'));
EXCEPTION WHEN undefined_table THEN NULL; END $$`,
    /* Personal data (Vault + Splitwise) follows the same capability idea:
       a signed-in user is addressed by "user:<uuid>" derived from the
       session, while a guest device holds a random "guest:<id>" key. The
       Vault blob is already encrypted client-side, so the server only
       stores ciphertext. Splitwise groups are addressed by a short room
       ID that doubles as the share key: anyone with the ID can open and
       edit the group, and signed-in accounts additionally get a list. */
    `CREATE TABLE IF NOT EXISTS personal_vaults (
  account_key TEXT PRIMARY KEY,
  sealed JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE TABLE IF NOT EXISTS split_groups (
  id TEXT PRIMARY KEY,
  group_data JSONB NOT NULL,
  owner_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE TABLE IF NOT EXISTS split_group_accounts (
  group_id TEXT NOT NULL REFERENCES split_groups(id) ON DELETE CASCADE,
  account_key TEXT NOT NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, account_key)
)`,
    `CREATE INDEX IF NOT EXISTS split_group_accounts_account_idx ON split_group_accounts(account_key)`,
    /* Personal (non-organization) accounts: someone can sign in with just
       an email + password and still get a Vault and Splitwise tied to them.
       These are deliberately separate from organization users so a person
       never needs to create a company to keep their own things. */
    `CREATE TABLE IF NOT EXISTS personal_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE TABLE IF NOT EXISTS personal_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES personal_accounts(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`
];

const SESSION_DAYS = 30;
const MAX_BOARD_BYTES = 2000000;

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function cleanEmail(value) {
    const email = String(value || '').trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'A valid email is required');
    return email;
}

function cleanName(value, label) {
    const name = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!name) fail(400, (label || 'Name') + ' is required');
    return name;
}

function cleanPassword(value) {
    const password = String(value || '');
    if (password.length < 8 || password.length > 200) fail(400, 'Password must be 8-200 characters');
    return password;
}

function cleanRole(value, required) {
    if (value == null || value === '') {
        if (required) fail(400, 'Role is required');
        return 'member';
    }
    if (value !== 'admin' && value !== 'owner' && value !== 'member') fail(400, 'Invalid role');
    return value;
}

function slugify(name) {
    const base = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    return (base || 'org') + '-' + randomBytes(3).toString('hex');
}

/* Personal-data account keys: "user:<uuid>" for organization sessions
   (derived server-side, never trusted from the client) and "guest:<id>"
   for individual mode, where the random id held on the device is the
   capability. */
const ACCOUNT_KEY_RE = /^(guest|user|account):[A-Za-z0-9-]{8,80}$/;

function cleanAccountKey(value) {
    const key = String(value || '').trim();
    if (!ACCOUNT_KEY_RE.test(key)) fail(400, 'A valid account key is required');
    return key;
}

/* Short, unambiguous room IDs: no 0/O or 1/I so they survive being read
   aloud or retyped from a chat message. */
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomId() {
    const bytes = randomBytes(8);
    let out = '';
    for (let i = 0; i < 8; i++) out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    return out;
}

function cleanRoomId(value) {
    const id = String(value || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,24}$/.test(id)) fail(400, 'Enter a valid group ID');
    return id;
}

async function hashPassword(password) {
    const salt = randomBytes(16);
    const derived = await scryptAsync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
    return 'scrypt$16384$8$1$' + salt.toString('base64') + '$' + derived.toString('base64');
}

async function verifyPassword(password, stored) {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (!salt.length || !expected.length) return false;
    const derived = await scryptAsync(String(password), salt, expected.length,
        { N: Number(parts[1]) || 16384, r: Number(parts[2]) || 8, p: Number(parts[3]) || 1 });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
}

function generateTempPassword() {
    let out = '';
    while (out.length < 10) out += randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g, '');
    return out.slice(0, 10);
}

function tokenHash(token) {
    return createHash('sha256').update(String(token)).digest('hex');
}

/* ── Auth rate limiting ─────────────────────────────────────────
   Counters live in the shared cache (Redis when REDIS_URL is set,
   in-process memory otherwise — see Backend/cache.js), so limits
   hold across instances and survive restarts. The per-service
   rateLimitAuth/rateLimitAuthClear implementations are created in
   createOrgService below; clientIp stays module-level. */
const RATE_WINDOW_MS = 10 * 60 * 1000;
function clientIp(request) {
    const forwarded = String(request.headers['x-forwarded-for'] || '');
    const parts = forwarded.split(',').map(v => v.trim()).filter(Boolean);
    const candidate = parts.length ? parts[parts.length - 1] : '';
    if (candidate && candidate.length <= 64 && /^[0-9a-fA-F:.]+$/.test(candidate)) return candidate;
    return (request.socket && request.socket.remoteAddress) || 'unknown';
}


function publicUser(row, role) {
    return {
        id: row.user_id || row.id,
        email: row.email,
        name: row.display_name,
        role,
        mustChangePassword: !!row.must_change_password
    };
}

function createOrgService(options) {
    const getPool = (options && options.getPool) || (() => null);
    // Cache-aside layer (area 1/2/3/7/8): Redis when configured, memory otherwise.
    const cache = (options && options.cache) || createCache({
        url: options && (options.redisUrl || options.redisURL),
        client: options && (options.redisClient || options.redis)
    });
    const SESSION_CACHE_TTL = 900; // seconds; sessions themselves live 30 days in Postgres
    let ddlReady = null;

    async function pool() {
        const candidate = getPool();
        if (!candidate) return null;
        if (!ddlReady) {
            ddlReady = (async () => {
                for (const statement of ORG_DDL) await candidate.query(statement);
                return candidate;
            })().catch(error => { ddlReady = null; throw error; });
        }
        return ddlReady;
    }

    async function withTx(fn) {
        const db = await pool();
        if (!db) fail(503, 'Organization services are currently unavailable. Please try again later.');
        const client = db.connect ? await db.connect() : db;
        try {
            await client.query('BEGIN');
            const result = await fn(client);
            await client.query('COMMIT');
            return result;
        } catch (error) {
            try { await client.query('ROLLBACK'); } catch { }
            throw error;
        } finally {
            if (client !== db && client.release) client.release();
        }
    }

    async function q(sql, params) {
        const db = await pool();
        if (!db) fail(503, 'Organization services are currently unavailable. Please try again later.');
        return db.query(sql, params);
    }

    /* ── Cache helpers ──────────────────────────────────────────
       Sessions are cached by token hash, with a per-user index set
       so bulk revocations (password reset/change, removal, role
       change) can bust every cached session for that user even
       though the caller only knows the user id. */
    async function cacheOrgSession(tokenHashValue, auth) {
        await cache.set('session:' + tokenHashValue, auth, SESSION_CACHE_TTL);
        await cache.sadd('sessionidx:user:' + auth.userId, tokenHashValue, SESSION_CACHE_TTL);
    }
    async function bustUserSessions(userId) {
        if (!userId) return;
        const tokens = await cache.smembers('sessionidx:user:' + userId);
        if (tokens.length) await cache.del(...tokens.map(t => 'session:' + t));
        await cache.del('sessionidx:user:' + userId);
    }
    async function bustOrgLists(orgId) {
        if (orgId) await cache.delPrefix('org:' + orgId + ':');
    }
    async function bustBoardsList(orgId) {
        if (orgId) await cache.delPrefix('org:' + orgId + ':boards:');
    }
    async function bustBoard(boardId) {
        if (boardId) await cache.del('board:' + boardId + ':members');
    }

    /* Fixed-window rate limiting on cache counters (area 3). */
    async function rateLimitHit(key, max) {
        const count = await cache.incr('rl:' + key, RATE_WINDOW_MS / 1000);
        if (count > max) fail(429, 'Too many attempts - please wait a few minutes and try again');
    }
    async function rateLimitAuth(request, action, email, ipMax) {
        await rateLimitHit(action + ':ip:' + clientIp(request), ipMax || 30);
        if (email) await rateLimitHit(action + ':email:' + String(email).trim().toLowerCase(), 10);
    }
    async function rateLimitAuthClear(action, email) {
        if (email) await cache.del('rl:' + action + ':email:' + String(email).trim().toLowerCase());
    }

    /* Roles: admin = organization maintainer (manages members and all
       boards, never assignable to cards), owner = creates/manages boards
       and can be assigned, member = works on assigned boards. */
    function requireManage(auth) {
        if (!auth || (auth.role !== 'admin' && auth.role !== 'owner')) {
            fail(403, 'Only organization admins and owners can do that');
        }
    }

    function requireAdmin(auth) {
        if (!auth || auth.role !== 'admin') fail(403, 'Only organization admins can do that');
    }

    async function createSession(db, userId, orgId) {
        const token = randomBytes(32).toString('base64url');
        await db.query(
            'INSERT INTO sessions(token_hash, user_id, org_id, expires_at) VALUES($1,$2,$3, now() + ($4 || \' days\')::interval)',
            [tokenHash(token), userId, orgId, SESSION_DAYS]);
        return token;
    }

    async function insertUser(db, displayName, email, password, mustChange) {
        const hash = await hashPassword(password);
        const inserted = await db.query(
            'INSERT INTO users(display_name, email, password_hash, must_change_password) VALUES($1,$2,$3,$4) RETURNING id, email, display_name, must_change_password',
            [displayName, email, hash, mustChange]);
        return inserted.rows[0];
    }

    async function signup(input) {
        const orgName = cleanName(input && input.orgName, 'Organization name');
        const adminName = cleanName((input && input.adminName) || (input && input.name), 'Your name');
        const email = cleanEmail(input && input.email);
        const password = cleanPassword(input && input.password);
        const membersInput = Array.isArray(input && input.members) ? input.members.slice(0, 50) : [];
        const seen = new Set([email]);
        const members = membersInput.map(m => {
            const memberEmail = cleanEmail(m && m.email);
            if (seen.has(memberEmail)) fail(400, 'Duplicate member email: ' + memberEmail);
            seen.add(memberEmail);
            return {
                name: cleanName(m && m.name, 'Member name'),
                email: memberEmail,
                role: cleanRole(m && m.role),
                password: m && m.password ? cleanPassword(m.password) : null
            };
        });
        const tempPasswords = {};
        let created;
        try {
            created = await withTx(async db => {
                const org = (await db.query(
                    'INSERT INTO organizations(name, slug) VALUES($1,$2) RETURNING id, name, slug',
                    [orgName, slugify(orgName)])).rows[0];
                const admin = await insertUser(db, adminName, email, password, false);
                await db.query('INSERT INTO org_memberships(user_id, org_id, role) VALUES($1,$2,\'admin\')',
                    [admin.id, org.id]);
                const createdMembers = [];
                for (const member of members) {
                    let memberPassword = member.password;
                    let mustChange = false;
                    if (!memberPassword) {
                        memberPassword = generateTempPassword();
                        mustChange = true;
                        tempPasswords[member.email] = memberPassword;
                    }
                    const user = await insertUser(db, member.name, member.email, member.password || memberPassword, mustChange);
                    await db.query('INSERT INTO org_memberships(user_id, org_id, role) VALUES($1,$2,$3)',
                        [user.id, org.id, member.role]);
                    createdMembers.push(publicUser(user, member.role));
                }
                return { org, admin, members: createdMembers };
            });
        } catch (error) {
            if (error && error.code === '23505') fail(409, 'An account with that email already exists');
            throw error;
        }
        const db = await pool();
        const token = await createSession(db, created.admin.id, created.org.id);
        return {
            token,
            org: { id: created.org.id, name: created.org.name, slug: created.org.slug },
            user: publicUser(created.admin, 'admin'),
            members: created.members,
            tempPasswords
        };
    }

    async function login(input) {
        const email = cleanEmail(input && input.email);
        const password = String((input && input.password) || '');
        if (!password) fail(400, 'Password is required');
        const found = await q(
            'SELECT u.id AS user_id, u.email, u.display_name, u.password_hash, u.must_change_password, m.org_id, m.role, o.name AS org_name, o.slug AS org_slug '
            + 'FROM users u JOIN org_memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.org_id '
            + 'WHERE u.email = $1 ORDER BY m.created_at ASC LIMIT 1', [email]);
        const row = found.rows[0];
        if (!row || !(await verifyPassword(password, row.password_hash))) fail(401, 'Invalid email or password');
        const token = await createSession(await pool(), row.user_id, row.org_id);
        return {
            token,
            org: { id: row.org_id, name: row.org_name, slug: row.org_slug },
            user: publicUser(row, row.role)
        };
    }

    /* Sign-in page step 1: resolve which organization a work email
       belongs to so the form can show that company's logo and name
       before asking for the password. */
    async function lookupOrgByEmail(input) {
        const email = cleanEmail(input && input.email);
        const cached = await cache.get('lookuporg:' + email);
        if (cached) return cached;
        const found = await q(
            'SELECT o.id, o.name, o.slug FROM users u '
            + 'JOIN org_memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.org_id '
            + 'WHERE u.email = $1 ORDER BY m.created_at ASC LIMIT 1', [email]);
        const row = found.rows[0];
        if (!row) fail(404, 'No organization found for this email address');
        const result = { org: { id: row.id, name: row.name, slug: row.slug } };
        await cache.set('lookuporg:' + email, result, 300);
        return result;
    }

    async function authenticate(token) {
        if (!token) return null;
        const th = tokenHash(token);
        const cached = await cache.get('session:' + th);
        if (cached) return cached;
        const found = await q(
            'SELECT u.id AS user_id, u.email, u.display_name, u.must_change_password, m.org_id, m.role, o.name AS org_name, o.slug AS org_slug '
            + 'FROM sessions s JOIN users u ON u.id = s.user_id '
            + 'JOIN org_memberships m ON m.user_id = u.id AND m.org_id = s.org_id '
            + 'JOIN organizations o ON o.id = s.org_id '
            + 'WHERE s.token_hash = $1 AND s.expires_at > now()', [th]);
        const row = found.rows[0];
        if (!row) return null;
        const auth = {
            userId: row.user_id, email: row.email, name: row.display_name,
            mustChangePassword: !!row.must_change_password,
            orgId: row.org_id, orgName: row.org_name, orgSlug: row.org_slug, role: row.role
        };
        await cacheOrgSession(th, auth);
        return auth;
    }

    async function logout(token) {
        if (token) {
            await q('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
            const th = tokenHash(token);
            const hit = await cache.get('session:' + th);
            await cache.del('session:' + th);
            if (hit && hit.userId) await cache.srem('sessionidx:user:' + hit.userId, th);
        }
        return { ok: true };
    }

    /* Member directory visibility: the admin sees everyone. An owner sees
       himself plus the people on boards he created or belongs to — not
       the admin or other owners he has never worked with. A member sees
       himself plus co-members of his boards. Board-picker candidates are
       a separate, managers-only view (all members, minimal fields). */
    async function listMembers(auth, candidates) {
        // Permission check first: it is pure (no DB) and must hold even on a cache hit.
        if (candidates && auth.role !== 'admin' && auth.role !== 'owner') fail(403, 'Only admins and owners can add board members');
        const key = 'org:' + auth.orgId + ':members:' + auth.userId + ':' + auth.role + ':' + (candidates ? 'c' : 'v');
        const cached = await cache.get(key);
        if (cached) return cached;
        const found = await q(
            'SELECT u.id, u.email, u.display_name, m.role, u.must_change_password FROM org_memberships m '
            + 'JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 ORDER BY m.created_at, u.display_name',
            [auth.orgId]);
        const all = found.rows.map(row => publicUser(row, row.role));
        let result;
        if (candidates) {
            result = { members: all };
        } else if (auth.role === 'admin') {
            result = { members: all };
        } else {
            const boards = (await q(
                'SELECT id, name, created_by, created_at, updated_at FROM boards WHERE org_id = $1 ORDER BY created_at',
                [auth.orgId])).rows;
            const memberships = (await q(
                'SELECT board_id, user_id FROM board_members WHERE board_id IN (SELECT id FROM boards WHERE org_id = $1)',
                [auth.orgId])).rows;
            const membersByBoard = {};
            memberships.forEach(row => {
                (membersByBoard[row.board_id] = membersByBoard[row.board_id] || []).push(row.user_id);
            });
            const visible = new Set([auth.userId]);
            boards.forEach(board => {
                const isMine = board.created_by === auth.userId;
                const amMember = (membersByBoard[board.id] || []).includes(auth.userId);
                if (isMine || amMember) {
                    visible.add(board.created_by);
                    (membersByBoard[board.id] || []).forEach(id => visible.add(id));
                }
            });
            result = { members: all.filter(m => visible.has(m.id)) };
        }
        await cache.set(key, result, 60);
        return result;
    }

    /* Admin maintainer action: set any member's password. The member is
       flagged must-change, so the new password is a one-time handover. */
    async function adminResetMemberPassword(auth, targetUserId, newPassword) {
        requireAdmin(auth);
        const password = cleanPassword(newPassword);
        const target = (await q('SELECT role FROM org_memberships WHERE org_id = $1 AND user_id = $2',
            [auth.orgId, targetUserId])).rows[0];
        if (!target) fail(404, 'Member not found');
        /* users (and their password hash) are global across organizations:
           an admin of one org must never be able to reset the credentials of
           somebody who also belongs to another org. */
        const total = (await q('SELECT count(*)::int AS total FROM org_memberships WHERE user_id = $1',
            [targetUserId])).rows[0].total;
        if (total > 1) fail(400, 'This account also belongs to another organization; ask them to reset it themselves');
        const hash = await hashPassword(password);
        await q('UPDATE users SET password_hash = $1, must_change_password = true, updated_at = now() WHERE id = $2',
            [hash, targetUserId]);
        /* the reset is a credential change: kill every existing session */
        await q('DELETE FROM sessions WHERE user_id = $1', [targetUserId]);
        await bustUserSessions(targetUserId);
        await bustOrgLists(auth.orgId); // must_change_password flag is part of the member list
        return { ok: true };
    }

    async function addMember(auth, input) {
        requireManage(auth);
        const name = cleanName(input && input.name, 'Member name');
        const email = cleanEmail(input && input.email);
        const role = cleanRole(input && input.role);
        if (role === 'admin' && auth.role !== 'admin') fail(403, 'Only admins can create admin accounts');
        const providedPassword = input && input.password ? cleanPassword(input.password) : null;
        let created;
        try {
            created = await withTx(async db => {
                const existing = (await db.query('SELECT id, email, display_name, must_change_password FROM users WHERE email = $1', [email])).rows[0];
                if (existing) {
                    const membership = (await db.query(
                        'SELECT role FROM org_memberships WHERE org_id = $1 AND user_id = $2', [auth.orgId, existing.id])).rows[0];
                    if (membership) fail(409, 'That person is already a member of this organization');
                    /* Never attach an existing account silently: hand back a
                       single-use invite the person accepts with their own
                       password (the join page already does this). */
                    const token = randomBytes(24).toString('base64url');
                    const invite = (await db.query(
                        'INSERT INTO share_tokens(token_hash, kind, role, max_uses, org_id, board_id, created_by, expires_at) '
                        + 'VALUES($1,\'member\',$2,1,$3,NULL,$4, now() + interval \'7 days\') RETURNING id, expires_at',
                        [tokenHash(token), role, auth.orgId, auth.userId])).rows[0];
                    return {
                        member: { ...publicUser(existing, role), pending: true },
                        tempPassword: null, existing: true,
                        inviteToken: token, inviteExpiresAt: invite.expires_at
                    };
                }
                const password = providedPassword || generateTempPassword();
                const user = await insertUser(db, name, email, password, !providedPassword);
                await db.query('INSERT INTO org_memberships(user_id, org_id, role) VALUES($1,$2,$3)',
                    [user.id, auth.orgId, role]);
                return {
                    member: publicUser(user, role),
                    tempPassword: providedPassword ? null : password,
                    existing: false
                };
            });
        } catch (error) {
            if (error && error.code === '23505') fail(409, 'An account with that email already exists');
            throw error;
        }
        await bustOrgLists(auth.orgId);
        return created;
    }

    async function roleCount(db, orgId, role) {
        const found = await db.query(
            'SELECT count(*)::int AS total FROM org_memberships WHERE org_id = $1 AND role = $2', [orgId, role]);
        return found.rows[0].total;
    }

    async function setMemberRole(auth, targetUserId, role) {
        requireManage(auth);
        const clean = cleanRole(role, true);
        await withTx(async db => {
            /* serialize role changes per organization so two concurrent
               demotions cannot both see "2 admins" and leave zero */
            await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [auth.orgId]);
            const target = (await db.query(
                'SELECT role FROM org_memberships WHERE org_id = $1 AND user_id = $2', [auth.orgId, targetUserId])).rows[0];
            if (!target) fail(404, 'Member not found');
            if (target.role === 'admin' && auth.role !== 'admin') fail(403, 'Only admins can change admin accounts');
            if (clean === 'admin' && auth.role !== 'admin') fail(403, 'Only admins can grant the admin role');
            if (target.role === 'admin' && clean !== 'admin' && (await roleCount(db, auth.orgId, 'admin')) <= 1) {
                fail(400, 'Cannot demote the only admin of this organization');
            }
            await db.query('UPDATE org_memberships SET role = $1 WHERE org_id = $2 AND user_id = $3',
                [clean, auth.orgId, targetUserId]);
        });
        await bustUserSessions(targetUserId); // cached auth carries the old role
        await bustOrgLists(auth.orgId);
        return { ok: true };
    }

    async function removeMember(auth, targetUserId) {
        requireManage(auth);
        await withTx(async db => {
            /* same per-organization lock as setMemberRole: keeps the
               last-admin check correct under concurrent removals */
            await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [auth.orgId]);
            const target = (await db.query(
                'SELECT role FROM org_memberships WHERE org_id = $1 AND user_id = $2', [auth.orgId, targetUserId])).rows[0];
            if (!target) fail(404, 'Member not found');
            if (target.role === 'admin' && auth.role !== 'admin') fail(403, 'Only admins can remove admin accounts');
            if (target.role === 'admin' && (await roleCount(db, auth.orgId, 'admin')) <= 1) {
                fail(400, 'Cannot remove the only admin of this organization');
            }
            await db.query('DELETE FROM board_members WHERE user_id = $1 AND board_id IN (SELECT id FROM boards WHERE org_id = $2)',
                [targetUserId, auth.orgId]);
            await db.query('DELETE FROM sessions WHERE user_id = $1 AND org_id = $2', [targetUserId, auth.orgId]);
            await db.query('DELETE FROM org_memberships WHERE org_id = $1 AND user_id = $2', [auth.orgId, targetUserId]);
        });
        await bustUserSessions(targetUserId);
        await bustOrgLists(auth.orgId);
        await cache.delPrefix('board:'); // board_members rows for this user were deleted above
        return { ok: true };
    }

    async function changePassword(auth, input, currentToken) {
        const current = String((input && input.currentPassword) || '');
        const next = cleanPassword(input && input.newPassword);
        const found = await q('SELECT password_hash FROM users WHERE id = $1', [auth.userId]);
        const row = found.rows[0];
        if (!row || !(await verifyPassword(current, row.password_hash))) fail(400, 'Current password is incorrect');
        const hash = await hashPassword(next);
        await q('UPDATE users SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2',
            [hash, auth.userId]);
        /* a password change invalidates every other session; the caller's
           own session is kept so the UI does not log itself out */
        if (currentToken) {
            await q('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2',
                [auth.userId, tokenHash(currentToken)]);
        } else {
            await q('DELETE FROM sessions WHERE user_id = $1', [auth.userId]);
        }
        /* Bust every cached session for this user (cache only — the DB
           rows above already revoked the others; the current session
           row survives and simply re-authenticates fresh on next use,
           picking up must_change_password=false). */
        await bustUserSessions(auth.userId);
        return { ok: true };
    }

    function sanitizeBoardData(value) {
        if (value == null) return { cols: [], cards: {} };
        if (typeof value !== 'object' || Array.isArray(value)) fail(400, 'boardData must be an object');
        if (JSON.stringify(value).length > MAX_BOARD_BYTES) fail(413, 'Board data is too large');
        /* Shape validation: one client must not be able to store data that
           crashes every other member's board view (e.g. cols as a string). */
        if (value.cols != null) {
            if (!Array.isArray(value.cols)) fail(400, 'boardData.cols must be an array');
            if (value.cols.length > 200) fail(400, 'Too many columns');
            for (const col of value.cols) {
                if (!col || typeof col !== 'object' || Array.isArray(col) || typeof col.id !== 'string' || !col.id) {
                    fail(400, 'Each column must be an object with an id');
                }
            }
        }
        if (value.cards != null) {
            if (typeof value.cards !== 'object' || Array.isArray(value.cards)) fail(400, 'boardData.cards must be an object');
            const keys = Object.keys(value.cards);
            if (keys.length > 500) fail(400, 'Too many card groups');
            for (const key of keys) {
                const list = value.cards[key];
                if (!Array.isArray(list)) fail(400, 'Each cards entry must be an array');
                if (list.length > 5000) fail(400, 'Too many cards');
                for (const card of list) {
                    if (!card || typeof card !== 'object' || Array.isArray(card)) fail(400, 'Each card must be an object');
                }
            }
        }
        return value;
    }

    async function createBoard(auth, input) {
        requireManage(auth);
        const name = String((input && input.name) || '').trim().replace(/\s+/g, ' ').slice(0, 120);
        if (!name) fail(400, 'Board name is required');
        const boardData = sanitizeBoardData(input && input.boardData);
        const board = await withTx(async db => {
            const inserted = (await db.query(
                'INSERT INTO boards(org_id, name, board_data, created_by) VALUES($1,$2,$3::jsonb,$4) RETURNING id, name, created_at, updated_at',
                [auth.orgId, name, JSON.stringify(boardData), auth.userId])).rows[0];
            await db.query('INSERT INTO board_members(board_id, user_id, added_by) VALUES($1,$2,$3)',
                [inserted.id, auth.userId, auth.userId]);
            return inserted;
        });
        await bustOrgLists(auth.orgId);
        return {
            id: board.id, name: board.name, createdBy: auth.userId,
            memberIds: [auth.userId], version: 1, createdAt: board.created_at, updatedAt: board.updated_at
        };
    }

    async function boardMemberIds(db, boardId) {
        // Only called with the pool (requireBoardAccess), never inside a
        // transaction, so caching the read cannot observe uncommitted rows.
        const key = 'board:' + boardId + ':members';
        const cached = await cache.get(key);
        if (cached) return cached;
        const found = await db.query('SELECT user_id FROM board_members WHERE board_id = $1', [boardId]);
        const ids = found.rows.map(row => row.user_id);
        await cache.set(key, ids, 60);
        return ids;
    }

    async function listBoards(auth) {
        const key = 'org:' + auth.orgId + ':boards:' + auth.userId + ':' + auth.role;
        const cached = await cache.get(key);
        if (cached) return cached;
        const boards = (await q(
            'SELECT id, name, created_by, created_at, updated_at FROM boards WHERE org_id = $1 ORDER BY created_at',
            [auth.orgId])).rows;
        const memberships = (await q(
            'SELECT board_id, user_id FROM board_members WHERE board_id IN (SELECT id FROM boards WHERE org_id = $1)',
            [auth.orgId])).rows;
        const byBoard = {};
        memberships.forEach(row => {
            (byBoard[row.board_id] = byBoard[row.board_id] || []).push(row.user_id);
        });
        /* Admin maintains the whole organization and sees every board.
           An owner sees only his own boards (created by him) plus boards
           he was added to; a member only boards he belongs to. */
        const canSee = board => auth.role === 'admin'
            || board.created_by === auth.userId
            || (byBoard[board.id] || []).includes(auth.userId);
        const result = {
            boards: boards
                .filter(canSee)
                .map(board => ({
                    id: board.id, name: board.name, createdBy: board.created_by,
                    memberIds: byBoard[board.id] || [],
                    createdAt: board.created_at, updatedAt: board.updated_at
                }))
        };
        await cache.set(key, result, 60);
        return result;
    }

    async function fetchBoard(db, auth, boardId) {
        const board = (await db.query(
            'SELECT id, org_id, name, board_data, version, created_by, created_at, updated_at FROM boards WHERE id = $1', [boardId])).rows[0];
        if (!board || board.org_id !== auth.orgId) fail(404, 'Board not found');
        return board;
    }

    async function requireBoardAccess(auth, boardId) {
        const db = await pool();
        const board = await fetchBoard(db, auth, boardId);
        if (auth.role === 'admin' || board.created_by === auth.userId) return board;
        const memberIds = await boardMemberIds(db, boardId);
        if (!memberIds.includes(auth.userId)) fail(403, 'You are not a member of this board');
        return board;
    }

    /* Managing a board's members (or deleting it) is for the admin and
       the owner who created that specific board — not every owner. */
    function requireBoardManager(auth, board) {
        if (auth.role !== 'admin' && board.created_by !== auth.userId) {
            fail(403, 'Only the board owner or an admin can manage this board');
        }
    }

    async function getBoard(auth, boardId) {
        const board = await requireBoardAccess(auth, boardId);
        const members = (await q(
            'SELECT u.id, u.email, u.display_name, m.role FROM board_members bm '
            + 'JOIN users u ON u.id = bm.user_id JOIN org_memberships m ON m.user_id = u.id AND m.org_id = $2 '
            + 'WHERE bm.board_id = $1 ORDER BY u.display_name', [boardId, auth.orgId])).rows;
        return {
            id: board.id, name: board.name, boardData: board.board_data,
            createdBy: board.created_by, version: Number(board.version),
            createdAt: board.created_at, updatedAt: board.updated_at,
            members: members.map(row => publicUser(row, row.role))
        };
    }

    async function saveBoard(auth, boardId, boardData, expectedVersion) {
        await requireBoardAccess(auth, boardId);
        const clean = sanitizeBoardData(boardData);
        const hasVersion = expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '';
        /* Optimistic concurrency: a client that loaded version N can only
           save while the board is still at N. Without this two members
           silently overwrite each other's whole board document. */
        const saved = hasVersion
            ? await q('UPDATE boards SET board_data = $1::jsonb, version = version + 1, updated_at = now() '
                + 'WHERE id = $2 AND org_id = $3 AND version = $4 RETURNING version, updated_at',
                [JSON.stringify(clean), boardId, auth.orgId, Number(expectedVersion)])
            : await q('UPDATE boards SET board_data = $1::jsonb, version = version + 1, updated_at = now() '
                + 'WHERE id = $2 AND org_id = $3 RETURNING version, updated_at',
                [JSON.stringify(clean), boardId, auth.orgId]);
        if (!saved.rows[0]) {
            if (hasVersion) fail(409, 'This board was changed by someone else - reload to get their changes');
            fail(404, 'Board not found');
        }
        await bustBoardsList(auth.orgId); // updated_at is part of the board list payload
        return { ok: true, version: Number(saved.rows[0].version), updatedAt: saved.rows[0].updated_at };
    }

    async function addBoardMember(auth, boardId, userId) {
        if (auth.role === 'member') fail(403, 'Only admins and owners can manage board members');
        const added = await withTx(async db => {
            const board = await fetchBoard(db, auth, boardId);
            requireBoardManager(auth, board);
            const membership = (await db.query(
                'SELECT role FROM org_memberships WHERE org_id = $1 AND user_id = $2', [auth.orgId, userId])).rows[0];
            if (!membership) fail(400, 'That user is not a member of this organization');
            const inserted = await db.query(
                'INSERT INTO board_members(board_id, user_id, added_by) VALUES($1,$2,$3) ON CONFLICT (board_id, user_id) DO NOTHING',
                [boardId, userId, auth.userId]);
            return inserted.rowCount > 0;
        });
        await bustBoard(boardId);
        await bustOrgLists(auth.orgId);
        return { ok: true, added };
    }

    async function removeBoardMember(auth, boardId, userId) {
        if (auth.role === 'member') fail(403, 'Only admins and owners can manage board members');
        const db = await pool();
        const board = await fetchBoard(db, auth, boardId);
        requireBoardManager(auth, board);
        await db.query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [boardId, userId]);
        await bustBoard(boardId);
        await bustOrgLists(auth.orgId);
        return { ok: true };
    }

    async function deleteBoard(auth, boardId) {
        if (auth.role === 'member') fail(403, 'Only admins and owners can delete boards');
        const db = await pool();
        const board = await fetchBoard(db, auth, boardId);
        requireBoardManager(auth, board);
        await db.query('DELETE FROM boards WHERE id = $1 AND org_id = $2', [boardId, auth.orgId]);
        await bustBoard(boardId);
        await bustOrgLists(auth.orgId);
        return { ok: true };
    }

    async function resolveShare(db, token) {
        const found = await db.query(
            'SELECT st.id AS share_id, st.kind, st.role, st.max_uses, st.uses, st.org_id, st.board_id, st.created_by, o.name AS org_name, o.slug AS org_slug, b.name AS board_name '
            + 'FROM share_tokens st JOIN organizations o ON o.id = st.org_id LEFT JOIN boards b ON b.id = st.board_id '
            + 'WHERE st.token_hash = $1 AND st.revoked_at IS NULL AND st.expires_at > now()',
            [tokenHash(token || '')]);
        const row = found.rows[0];
        if (!row) fail(404, 'This invite link is invalid or has expired');
        return row;
    }

    async function createShareLink(auth, input) {
        const kind = input && input.kind === 'board' ? 'board' : 'org';
        const db = await pool();
        let boardId = null;
        if (kind === 'org') {
            requireAdmin(auth);
        } else {
            if (auth.role === 'member') fail(403, 'Only admins and owners can share boards');
            boardId = String((input && input.boardId) || '');
            if (!boardId) fail(400, 'boardId is required');
            const board = await fetchBoard(db, auth, boardId);
            requireBoardManager(auth, board);
        }
        const token = randomBytes(24).toString('base64url');
        const requestedUses = input && input.maxUses != null ? Number(input.maxUses) : 10;
        const maxUses = Number.isFinite(requestedUses) ? Math.max(1, Math.min(1000, Math.floor(requestedUses))) : 10;
        const inserted = (await db.query(
            'INSERT INTO share_tokens(token_hash, kind, org_id, board_id, created_by, max_uses, expires_at) '
            + 'VALUES($1,$2,$3,$4,$5,$6, now() + interval \'30 days\') RETURNING id, expires_at, created_at',
            [tokenHash(token), kind, auth.orgId, boardId, auth.userId, maxUses])).rows[0];
        return {
            id: inserted.id, token, kind, orgId: auth.orgId, boardId, maxUses,
            expiresAt: inserted.expires_at, createdAt: inserted.created_at,
            path: '/?orgShare=' + encodeURIComponent(token)
        };
    }

    function publicShareLink(row) {
        return {
            id: row.id, kind: row.kind, boardId: row.board_id || null, role: row.role || null,
            maxUses: row.max_uses, uses: row.uses,
            createdBy: row.created_by, expiresAt: row.expires_at,
            createdAt: row.created_at, revoked: !!row.revoked_at
        };
    }

    async function listShareLinks(auth, boardId) {
        if (boardId) {
            const db = await pool();
            const board = await fetchBoard(db, auth, boardId);
            requireBoardManager(auth, board);
            const found = await q(
                'SELECT id, kind, role, max_uses, uses, board_id, created_by, expires_at, revoked_at, created_at FROM share_tokens '
                + 'WHERE org_id = $1 AND board_id = $2 ORDER BY created_at DESC', [auth.orgId, boardId]);
            return { links: found.rows.map(publicShareLink) };
        }
        requireAdmin(auth);
        const found = await q(
            'SELECT id, kind, role, max_uses, uses, board_id, created_by, expires_at, revoked_at, created_at FROM share_tokens '
            + 'WHERE org_id = $1 AND kind IN (\'org\', \'member\') ORDER BY created_at DESC', [auth.orgId]);
        return { links: found.rows.map(publicShareLink) };
    }

    async function revokeShareLink(auth, linkId) {
        const db = await pool();
        const link = (await db.query(
            'SELECT id, kind, org_id, board_id FROM share_tokens WHERE id = $1', [linkId])).rows[0];
        if (!link || link.org_id !== auth.orgId) fail(404, 'Share link not found');
        if (link.kind === 'org' || link.kind === 'member') {
            requireAdmin(auth);
        } else {
            if (auth.role === 'member') fail(403, 'Only admins and owners can manage share links');
            const board = await fetchBoard(db, auth, link.board_id);
            requireBoardManager(auth, board);
        }
        await db.query('UPDATE share_tokens SET revoked_at = now() WHERE id = $1', [linkId]);
        // Revocation is by link id, but shareInfo is cached by token hash:
        // bust via the id->tokenHash index written when shareInfo was cached.
        const indexedHash = await cache.get('shareidx:' + linkId);
        if (indexedHash) {
            await cache.del('shareinfo:' + indexedHash);
            await cache.del('shareidx:' + linkId);
        }
        return { ok: true };
    }

    async function shareInfo(input) {
        // Public preview only (org/board names). The transactional
        // resolveShare used by joins always re-reads Postgres, so
        // revoked/exhausted links are still rejected at join time even
        // if this 60s preview entry is briefly stale.
        const key = 'shareinfo:' + tokenHash((input && input.token) || '');
        const cached = await cache.get(key);
        if (cached) return cached;
        const db = await pool();
        const row = await resolveShare(db, input && input.token);
        const result = {
            kind: row.kind,
            role: row.role || 'member',
            org: { id: row.org_id, name: row.org_name, slug: row.org_slug },
            board: row.board_id ? { id: row.board_id, name: row.board_name } : null
        };
        await cache.set(key, result, 60);
        if (row.share_id) await cache.set('shareidx:' + row.share_id, tokenHash((input && input.token) || ''), 60);
        return result;
    }

    /* Joining by link: organization membership is granted FIRST (in the
       same transaction), then board membership for board links — nobody
       lands on a board without being an organization member. */
    async function applyShareJoin(db, share, userId) {
        let added = false;
        const membership = (await db.query(
            'SELECT role FROM org_memberships WHERE org_id = $1 AND user_id = $2', [share.org_id, userId])).rows[0];
        if (!membership) {
            await db.query('INSERT INTO org_memberships(user_id, org_id, role) VALUES($1,$2,$3)',
                [userId, share.org_id, share.role || 'member']);
            added = true;
        }
        if (share.kind === 'board') {
            const inserted = await db.query(
                'INSERT INTO board_members(board_id, user_id, added_by) VALUES($1,$2,$3) ON CONFLICT (board_id, user_id) DO NOTHING',
                [share.board_id, userId, share.created_by]);
            if (inserted.rowCount > 0) added = true;
        }
        return added;
    }

    /* Count a use atomically; an exhausted link rejects the join (the whole
       transaction including any new account rolls back). */
    async function consumeShareUse(db, share) {
        const used = await db.query(
            'UPDATE share_tokens SET uses = uses + 1 WHERE id = $1 AND (max_uses IS NULL OR uses < max_uses) RETURNING uses',
            [share.share_id]);
        if (!used.rows[0]) fail(410, 'This invite link has reached its use limit');
    }

    async function joinByShare(input) {
        const token = String((input && input.token) || '');
        if (!token) fail(400, 'Invite token is required');
        const rawName = String((input && input.name) || '');
        const email = cleanEmail(input && input.email);
        const password = cleanPassword(input && input.password);
        let joined;
        try {
            joined = await withTx(async db => {
                const share = await resolveShare(db, token);
                let user = (await db.query('SELECT id, email, display_name FROM users WHERE email = $1', [email])).rows[0];
                if (user) {
                    /* Already has an account (maybe in this org): password
                       is the proof — join with the existing account. */
                    const full = (await db.query('SELECT password_hash FROM users WHERE id = $1', [user.id])).rows[0];
                    if (!(await verifyPassword(password, full.password_hash))) {
                        fail(401, 'An account with this email already exists — sign in with its password to join.');
                    }
                } else {
                    user = await insertUser(db, cleanName(rawName, 'Your name'), email, password, false);
                }
                if (await applyShareJoin(db, share, user.id)) await consumeShareUse(db, share);
                return { share, user };
            });
        } catch (error) {
            if (error && error.code === '23505') fail(409, 'An account with that email already exists');
            throw error;
        }
        await bustOrgLists(joined.share.org_id);
        if (joined.share.board_id) await bustBoard(joined.share.board_id);
        const db = await pool();
        const sessionToken = await createSession(db, joined.user.id, joined.share.org_id);
        const membership = (await q('SELECT role FROM org_memberships WHERE org_id = $1 AND user_id = $2',
            [joined.share.org_id, joined.user.id])).rows[0];
        return {
            token: sessionToken,
            org: { id: joined.share.org_id, name: joined.share.org_name, slug: joined.share.org_slug },
            user: publicUser({ ...joined.user, display_name: joined.user.display_name, must_change_password: false },
                membership ? membership.role : 'member'),
            joinedBoardId: joined.share.kind === 'board' ? joined.share.board_id : null
        };
    }

    async function joinByShareAuthed(auth, input) {
        const token = String((input && input.token) || '');
        if (!token) fail(400, 'Invite token is required');
        const result = await withTx(async db => {
            const share = await resolveShare(db, token);
            if (await applyShareJoin(db, share, auth.userId)) await consumeShareUse(db, share);
            return share;
        });
        await bustOrgLists(result.org_id);
        if (result.board_id) await bustBoard(result.board_id);
        const db = await pool();
        const sessionToken = await createSession(db, auth.userId, result.org_id);
        const me = await authenticate(sessionToken);
        return {
            token: sessionToken,
            org: { id: result.org_id, name: result.org_name, slug: result.org_slug },
            user: {
                id: me.userId, email: me.email, name: me.name, role: me.role,
                mustChangePassword: me.mustChangePassword
            },
            joinedBoardId: result.kind === 'board' ? result.board_id : null
        };
    }

    /* ── Personal email accounts (no organization needed) ─────── */
    function publicPersonalAccount(row) {
        return { id: row.id, email: row.email, name: row.display_name };
    }

    async function createPersonalSession(accountId) {
        const token = randomBytes(32).toString('base64url');
        await q('INSERT INTO personal_sessions(token_hash, account_id, expires_at) VALUES($1,$2, now() + interval \'365 days\')',
            [tokenHash(token), accountId]);
        return token;
    }

    async function personalSignup(input) {
        const name = cleanName(input && input.name, 'Your name');
        const email = cleanEmail(input && input.email);
        const password = cleanPassword(input && input.password);
        const hash = await hashPassword(password);
        let account;
        try {
            account = (await q(
                'INSERT INTO personal_accounts(display_name, email, password_hash) VALUES($1,$2,$3) RETURNING id, email, display_name',
                [name, email, hash])).rows[0];
        } catch (error) {
            if (error && error.code === '23505') fail(409, 'An account with that email already exists');
            throw error;
        }
        const token = await createPersonalSession(account.id);
        return { token, user: publicPersonalAccount(account) };
    }

    async function personalLogin(input) {
        const email = cleanEmail(input && input.email);
        const password = String((input && input.password) || '');
        if (!password) fail(400, 'Password is required');
        const row = (await q(
            'SELECT id, email, display_name, password_hash FROM personal_accounts WHERE email = $1', [email])).rows[0];
        if (!row || !(await verifyPassword(password, row.password_hash))) fail(401, 'Invalid email or password');
        const token = await createPersonalSession(row.id);
        return { token, user: publicPersonalAccount(row) };
    }

    async function personalAuthenticate(token) {
        if (!token) return null;
        const th = tokenHash(token);
        const cached = await cache.get('psession:' + th);
        if (cached) return cached;
        const row = (await q(
            'SELECT a.id, a.email, a.display_name FROM personal_sessions s '
            + 'JOIN personal_accounts a ON a.id = s.account_id '
            + 'WHERE s.token_hash = $1 AND s.expires_at > now()', [th])).rows[0];
        if (!row) return null;
        const auth = { accountId: row.id, email: row.email, name: row.display_name, accountKey: 'account:' + row.id };
        await cache.set('psession:' + th, auth, SESSION_CACHE_TTL);
        await cache.sadd('sessionidx:account:' + row.id, th, SESSION_CACHE_TTL);
        return auth;
    }

    async function personalLogout(token) {
        if (token) {
            await q('DELETE FROM personal_sessions WHERE token_hash = $1', [tokenHash(token)]);
            const th = tokenHash(token);
            const hit = await cache.get('psession:' + th);
            await cache.del('psession:' + th);
            if (hit && hit.accountId) await cache.srem('sessionidx:account:' + hit.accountId, th);
        }
        return { ok: true };
    }

    /* ── Personal data: Vault + Splitwise ───────────────────────
       The caller passes auth (when a bearer session resolved) or an
       accountKey from the device. Organization accounts always win over
       a client-supplied key so one user can never read another's row. */
    async function personalAccountKey(input, auth) {
        if (auth && auth.userId) return 'user:' + auth.userId;
        if (auth && auth.accountKey) return cleanAccountKey(auth.accountKey);
        return cleanAccountKey(input && input.accountKey);
    }

    function cleanSealedVault(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'A sealed vault object is required');
        if (JSON.stringify(value).length > 2000000) fail(413, 'Vault data is too large');
        return value;
    }

    function cleanGroupData(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Group data is required');
        if (JSON.stringify(value).length > 2000000) fail(413, 'Group data is too large');
        return value;
    }

    async function getPersonalVault(auth, input) {
        const key = await personalAccountKey(input, auth);
        const row = (await q('SELECT sealed, updated_at FROM personal_vaults WHERE account_key = $1', [key])).rows[0];
        return row ? { sealed: row.sealed, updatedAt: row.updated_at } : { sealed: null };
    }

    async function savePersonalVault(auth, input) {
        const key = await personalAccountKey(input, auth);
        const sealed = cleanSealedVault(input && input.sealed);
        const row = (await q(
            'INSERT INTO personal_vaults(account_key, sealed, updated_at) VALUES($1,$2,now()) '
            + 'ON CONFLICT (account_key) DO UPDATE SET sealed = EXCLUDED.sealed, updated_at = now() RETURNING updated_at',
            [key, JSON.stringify(sealed)])).rows[0];
        return { ok: true, updatedAt: row && row.updated_at };
    }

    async function createSplitGroup(auth, input) {
        const group = cleanGroupData(input && input.group);
        /* Link the group to the signed-in account — organization users
           ('user:<id>') and personal email accounts ('account:<id>') alike —
           so it shows up when the same account signs in on another device.
           (Previously personal accounts resolved to a null key here, so
           their groups were never listed for the account.) */
        const key = await personalAccountKey(input, auth);
        for (let attempt = 0; attempt < 6; attempt++) {
            const id = generateRoomId();
            try {
                let updatedAt = null;
                await withTx(async db => {
                    const inserted = await db.query('INSERT INTO split_groups(id, group_data, owner_key) VALUES($1,$2,$3) RETURNING updated_at',
                        [id, JSON.stringify(group), key]);
                    updatedAt = inserted.rows[0] && inserted.rows[0].updated_at;
                    if (key) {
                        await db.query('INSERT INTO split_group_accounts(group_id, account_key) VALUES($1,$2) ON CONFLICT DO NOTHING',
                            [id, key]);
                    }
                });
                return { id, group, updatedAt };
            } catch (error) {
                if (!error || error.code !== '23505') throw error;
            }
        }
        fail(500, 'Could not create a group ID — please try again');
    }

    async function getSplitGroup(id) {
        const row = (await q('SELECT id, group_data, updated_at FROM split_groups WHERE id = $1',
            [cleanRoomId(id)])).rows[0];
        if (!row) fail(404, 'No group found with that ID');
        return { id: row.id, group: row.group_data, updatedAt: row.updated_at };
    }

    async function saveSplitGroup(id, input) {
        const group = cleanGroupData(input && input.group);
        const row = (await q(
            'UPDATE split_groups SET group_data = $2, updated_at = now() WHERE id = $1 RETURNING id, updated_at',
            [cleanRoomId(id), JSON.stringify(group)])).rows[0];
        if (!row) fail(404, 'No group found with that ID');
        return { ok: true, id: row.id, updatedAt: row.updated_at };
    }

    async function joinSplitGroup(auth, id, input) {
        const key = await personalAccountKey(input, auth);
        const roomId = cleanRoomId(id);
        const exists = (await q('SELECT id FROM split_groups WHERE id = $1', [roomId])).rows[0];
        if (!exists) fail(404, 'No group found with that ID');
        await q('INSERT INTO split_group_accounts(group_id, account_key) VALUES($1,$2) ON CONFLICT DO NOTHING',
            [roomId, key]);
        /* If the joiner passes their name, make sure they appear in the
           group's member list exactly once: matched case-insensitively when
           the creator already added them, otherwise appended. */
        const memberName = String((input && input.memberName) || '').trim().slice(0, 80);
        let added = false;
        if (memberName) {
            const row = (await q('SELECT id, group_data, updated_at FROM split_groups WHERE id = $1', [roomId])).rows[0];
            const groupData = (row && row.group_data) || {};
            const members = Array.isArray(groupData.members) ? groupData.members : [];
            const already = members.some(m => m && String(m.name || '').trim().toLowerCase() === memberName.toLowerCase());
            if (!already) {
                groupData.members = members.concat([{ id: 'mbr-' + randomUUID().slice(0, 8), name: memberName, color: null }]);
                await q('UPDATE split_groups SET group_data = $2, updated_at = now() WHERE id = $1',
                    [roomId, JSON.stringify(groupData)]);
                added = true;
            }
        }
        return { ok: true, id: roomId, added: added };
    }

    async function listSplitGroups(auth, input) {
        const key = await personalAccountKey(input, auth);
        const rows = (await q(
            'SELECT g.id, g.group_data, g.updated_at FROM split_groups g '
            + 'JOIN split_group_accounts a ON a.group_id = g.id '
            + 'WHERE a.account_key = $1 ORDER BY g.updated_at DESC', [key])).rows;
        return { groups: rows.map(row => ({ id: row.id, group: row.group_data, updatedAt: row.updated_at })) };
    }

    async function deleteSplitGroup(id) {
        const row = (await q('DELETE FROM split_groups WHERE id = $1 RETURNING id', [cleanRoomId(id)])).rows[0];
        if (!row) fail(404, 'No group found with that ID');
        return { ok: true };
    }

    return {
        pool, signup, login, lookupOrgByEmail, authenticate, logout, listMembers, addMember, adminResetMemberPassword,
        setMemberRole, removeMember, changePassword, createBoard, listBoards,
        getBoard, saveBoard, addBoardMember, removeBoardMember, deleteBoard,
        createShareLink, listShareLinks, revokeShareLink, shareInfo, joinByShare, joinByShareAuthed,
        getPersonalVault, savePersonalVault, createSplitGroup, getSplitGroup, saveSplitGroup,
        joinSplitGroup, listSplitGroups, deleteSplitGroup,
        personalSignup, personalLogin, personalAuthenticate, personalLogout,
        rateLimitAuth, rateLimitAuthClear, cache
    };
}

/* Allowed browser origins for the organization API: the app opened
   from a local file (serialized origin "null"), any localhost dev port,
   and the production Vercel deployment. DAILY_ALLOWED_ORIGINS (comma
   separated) extends the list without a code change. Other origins get
   no CORS headers — note the top-level handler sets '*' first, so the
   org handler explicitly replaces or removes it. */
function isAllowedOrgOrigin(origin) {
    if (!origin) return false;
    if (origin === 'null') return true;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
    if (origin === 'https://daily-six-sand.vercel.app') return true;
    return String(process.env.DAILY_ALLOWED_ORIGINS || '')
        .split(',').map(value => value.trim()).filter(Boolean).includes(origin);
}

function handleOrgRequest(request, response, pathname, service) {
    const origin = request.headers.origin || '';
    if (origin && isAllowedOrgOrigin(origin)) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
        /* Cookie sessions are only readable cross-origin with credentials. */
        response.setHeader('Access-Control-Allow-Credentials', 'true');
    } else if (response.removeHeader) {
        response.removeHeader('Access-Control-Allow-Origin');
    }
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    response.setHeader('Cache-Control', 'no-store');
    const replyJson = (status, obj) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(obj));
    };
    if (request.method === 'OPTIONS') {
        response.writeHead(204);
        response.end();
        return Promise.resolve(true);
    }
    const readBody = () => new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        let tooBig = false;
        request.on('data', chunk => {
            size += chunk.length;
            if (size > 3000000) { tooBig = true; chunks.length = 0; }
            else if (!tooBig) chunks.push(chunk);
        });
        request.on('end', () => {
            if (tooBig) return reject(Object.assign(new Error('Request too large'), { status: 413 }));
            try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
            catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
        });
    });
    const bearerToken = () => {
        const header = String(request.headers.authorization || '');
        return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    };
    /* The session can arrive as a bearer token (file://, desktop, API
       clients) or as the httpOnly cookie set on sign-in. The cookie keeps
       the token out of localStorage, where any XSS could read it. */
    const cookieToken = () => {
        for (const part of String(request.headers.cookie || '').split(';')) {
            const eq = part.indexOf('=');
            if (eq < 0 || part.slice(0, eq).trim() !== 'daily_org_token') continue;
            const value = part.slice(eq + 1).trim();
            try { return decodeURIComponent(value); } catch { return value; }
        }
        return '';
    };
    const authToken = () => bearerToken() || cookieToken();
    const setSessionCookie = token => {
        if (!token || !response.setHeader) return;
        const secure = /^https:\/\//i.test(origin);
        const attrs = [
            'daily_org_token=' + encodeURIComponent(token), 'Path=/', 'HttpOnly',
            'Max-Age=' + SESSION_DAYS * 24 * 60 * 60, 'SameSite=' + (secure ? 'None' : 'Lax')
        ];
        if (secure) attrs.push('Secure');
        response.setHeader('Set-Cookie', attrs.join('; '));
    };
    const clearSessionCookie = () => {
        if (response.setHeader) response.setHeader('Set-Cookie', 'daily_org_token=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax');
    };
    const authRateLimit = async (action, email, ipMax) => {
        if (service.rateLimitAuth) await service.rateLimitAuth(request, action, email, ipMax);
    };
    const authRateLimitClear = async (action, email) => {
        if (service.rateLimitAuthClear) await service.rateLimitAuthClear(action, email);
    };
    async function requireAuth() {
        const auth = await service.authenticate(authToken());
        if (!auth) fail(401, 'Sign in required');
        /* A temporary password only unlocks the account settings: every
           other endpoint waits until the user has set their own password. */
        if (auth.mustChangePassword && pathname !== '/api/org/me' && pathname !== '/api/org/change-password') {
            fail(403, 'You must change your temporary password before continuing');
        }
        return auth;
    }
    return (async () => {
        const db = await service.pool().catch(() => null);
        if (!db) {
            console.error('organization endpoint unavailable: DATABASE_URL is not set');
            return replyJson(503, { error: 'Organization services are currently unavailable. Please try again later.' }), true;
        }
        try {
            let m;
            /* Cookie-backed sessions need CSRF protection: a cross-site
               form can POST with the cookie attached even though CORS hides
               the response. Bearer requests are not affected. */
            if (!bearerToken() && cookieToken() && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
                const referer = String(request.headers.referer || '');
                let source = origin;
                if (!source && referer) { try { source = new URL(referer).origin; } catch { } }
                if (source && !isAllowedOrgOrigin(source)) fail(403, 'Cross-origin request blocked');
            }
            if (pathname === '/api/org/signup' && request.method === 'POST') {
                const body = await readBody();
                await authRateLimit('signup', body && body.email, 10);
                const result = await service.signup(body);
                await authRateLimitClear('signup', body && body.email);
                setSessionCookie(result.token);
                return replyJson(201, result), true;
            }
            if (pathname === '/api/org/login' && request.method === 'POST') {
                const body = await readBody();
                await authRateLimit('login', body && body.email, 30);
                const result = await service.login(body);
                await authRateLimitClear('login', body && body.email);
                setSessionCookie(result.token);
                return replyJson(200, result), true;
            }
            if (pathname === '/api/org/lookup' && request.method === 'POST') {
                const body = await readBody();
                await authRateLimit('lookup', body && body.email, 60);
                return replyJson(200, await service.lookupOrgByEmail(body)), true;
            }
            if (pathname === '/api/org/logout' && request.method === 'POST') {
                await readBody().catch(() => ({}));
                const result = await service.logout(authToken());
                clearSessionCookie();
                return replyJson(200, result), true;
            }
            if (pathname === '/api/org/me' && request.method === 'GET') {
                const auth = await requireAuth();
                return replyJson(200, {
                    user: { id: auth.userId, email: auth.email, name: auth.name, role: auth.role, mustChangePassword: auth.mustChangePassword },
                    org: { id: auth.orgId, name: auth.orgName, slug: auth.orgSlug }
                }), true;
            }
            if (pathname === '/api/org/change-password' && request.method === 'POST') {
                const auth = await requireAuth();
                return replyJson(200, await service.changePassword(auth, await readBody(), authToken())), true;
            }
            if (pathname === '/api/org/share-info' && request.method === 'POST') {
                return replyJson(200, await service.shareInfo(await readBody())), true;
            }
            if (pathname === '/api/org/join' && request.method === 'POST') {
                const body = await readBody();
                await authRateLimit('join', body && body.email, 30);
                const result = await service.joinByShare(body);
                setSessionCookie(result.token);
                return replyJson(201, result), true;
            }
            if (pathname === '/api/org/join-auth' && request.method === 'POST') {
                const auth = await requireAuth();
                const result = await service.joinByShareAuthed(auth, await readBody());
                setSessionCookie(result.token);
                return replyJson(200, result), true;
            }
            if (pathname === '/api/org/share-link' && request.method === 'POST') {
                const auth = await requireAuth();
                return replyJson(201, await service.createShareLink(auth, await readBody())), true;
            }
            if (pathname === '/api/org/share-links' && request.method === 'GET') {
                const auth = await requireAuth();
                const boardId = new URL(request.url, 'http://localhost').searchParams.get('boardId') || '';
                return replyJson(200, await service.listShareLinks(auth, boardId || null)), true;
            }
            if ((m = pathname.match(/^\/api\/org\/share-links\/([^/]+)$/)) && request.method === 'DELETE') {
                const auth = await requireAuth();
                return replyJson(200, await service.revokeShareLink(auth, decodeURIComponent(m[1]))), true;
            }
            if (pathname === '/api/org/members' && request.method === 'GET') {
                const auth = await requireAuth();
                const candidates = new URL(request.url, 'http://localhost').searchParams.get('candidates') === '1';
                return replyJson(200, await service.listMembers(auth, candidates)), true;
            }
            if ((m = pathname.match(/^\/api\/org\/members\/([^/]+)\/password$/)) && request.method === 'POST') {
                const auth = await requireAuth();
                const body = await readBody();
                return replyJson(200, await service.adminResetMemberPassword(auth, decodeURIComponent(m[1]), body.newPassword)), true;
            }
            if (pathname === '/api/org/members' && request.method === 'POST') {
                const auth = await requireAuth();
                return replyJson(201, await service.addMember(auth, await readBody())), true;
            }
            if ((m = pathname.match(/^\/api\/org\/members\/([^/]+)$/)) && request.method === 'PATCH') {
                const auth = await requireAuth();
                const body = await readBody();
                return replyJson(200, await service.setMemberRole(auth, decodeURIComponent(m[1]), body.role)), true;
            }
            if ((m = pathname.match(/^\/api\/org\/members\/([^/]+)$/)) && request.method === 'DELETE') {
                return replyJson(200, await service.removeMember(await requireAuth(), decodeURIComponent(m[1]))), true;
            }
            if (pathname === '/api/org/boards' && request.method === 'GET') {
                return replyJson(200, await service.listBoards(await requireAuth())), true;
            }
            if (pathname === '/api/org/boards' && request.method === 'POST') {
                const auth = await requireAuth();
                return replyJson(201, await service.createBoard(auth, await readBody())), true;
            }
            if ((m = pathname.match(/^\/api\/org\/boards\/([^/]+)\/members\/([^/]+)$/)) && request.method === 'DELETE') {
                const auth = await requireAuth();
                return replyJson(200, await service.removeBoardMember(auth, decodeURIComponent(m[1]), decodeURIComponent(m[2]))), true;
            }
            if ((m = pathname.match(/^\/api\/org\/boards\/([^/]+)\/members$/)) && request.method === 'POST') {
                const auth = await requireAuth();
                const body = await readBody();
                return replyJson(200, await service.addBoardMember(auth, decodeURIComponent(m[1]), body.userId)), true;
            }
            if ((m = pathname.match(/^\/api\/org\/boards\/([^/]+)$/)) && request.method === 'GET') {
                return replyJson(200, await service.getBoard(await requireAuth(), decodeURIComponent(m[1]))), true;
            }
            if ((m = pathname.match(/^\/api\/org\/boards\/([^/]+)$/)) && request.method === 'PUT') {
                const auth = await requireAuth();
                const body = await readBody();
                return replyJson(200, await service.saveBoard(auth, decodeURIComponent(m[1]), body.boardData, body.boardVersion)), true;
            }
            if ((m = pathname.match(/^\/api\/org\/boards\/([^/]+)$/)) && request.method === 'DELETE') {
                return replyJson(200, await service.deleteBoard(await requireAuth(), decodeURIComponent(m[1]))), true;
            }
            /* ── Personal accounts + personal data ────────────────────
               A bearer token can be an organization session OR a personal
               email account; without one, the device's guest account key
               identifies the Vault/Splitwise owner. Splitwise room IDs are
               themselves the access key. */
            if (pathname === '/api/personal/signup' && request.method === 'POST') {
                const body = await readBody();
                await authRateLimit('personal-signup', body && body.email, 10);
                return replyJson(201, await service.personalSignup(body)), true;
            }
            if (pathname === '/api/personal/login' && request.method === 'POST') {
                const body = await readBody();
                await authRateLimit('personal-login', body && body.email, 30);
                const result = await service.personalLogin(body);
                await authRateLimitClear('personal-login', body && body.email);
                return replyJson(200, result), true;
            }
            if (pathname === '/api/personal/logout' && request.method === 'POST') {
                await readBody().catch(() => ({}));
                return replyJson(200, await service.personalLogout(bearerToken())), true;
            }
            if (pathname === '/api/personal/me' && request.method === 'GET') {
                const me = await service.personalAuthenticate(bearerToken());
                if (!me) fail(401, 'Sign in required');
                return replyJson(200, { user: { id: me.accountId, email: me.email, name: me.name } }), true;
            }
            const personalAuth = async () => {
                const token = bearerToken();
                if (!token) return null;
                try { const org = await service.authenticate(token); if (org) return org; } catch { }
                try { const account = await service.personalAuthenticate(token); if (account) return account; } catch { }
                return null;
            };
            const accountKeyFromQuery = () => new URL(request.url, 'http://localhost').searchParams.get('accountKey') || '';
            if (pathname === '/api/personal/vault' && request.method === 'GET') {
                return replyJson(200, await service.getPersonalVault(await personalAuth(), { accountKey: accountKeyFromQuery() })), true;
            }
            if (pathname === '/api/personal/vault' && request.method === 'POST') {
                return replyJson(200, await service.savePersonalVault(await personalAuth(), await readBody())), true;
            }
            if (pathname === '/api/personal/split-groups' && request.method === 'GET') {
                return replyJson(200, await service.listSplitGroups(await personalAuth(), { accountKey: accountKeyFromQuery() })), true;
            }
            if (pathname === '/api/personal/split-groups' && request.method === 'POST') {
                return replyJson(201, await service.createSplitGroup(await personalAuth(), await readBody())), true;
            }
            if ((m = pathname.match(/^\/api\/personal\/split-groups\/([^/]+)\/join$/)) && request.method === 'POST') {
                return replyJson(200, await service.joinSplitGroup(await personalAuth(), decodeURIComponent(m[1]), await readBody())), true;
            }
            if ((m = pathname.match(/^\/api\/personal\/split-groups\/([^/]+)$/)) && request.method === 'GET') {
                return replyJson(200, await service.getSplitGroup(decodeURIComponent(m[1]))), true;
            }
            if ((m = pathname.match(/^\/api\/personal\/split-groups\/([^/]+)$/)) && request.method === 'PUT') {
                return replyJson(200, await service.saveSplitGroup(decodeURIComponent(m[1]), await readBody())), true;
            }
            if ((m = pathname.match(/^\/api\/personal\/split-groups\/([^/]+)$/)) && request.method === 'DELETE') {
                return replyJson(200, await service.deleteSplitGroup(decodeURIComponent(m[1]))), true;
            }
            replyJson(404, { error: 'Not found' });
            return true;
        } catch (error) {
            if (error && error.status) return replyJson(error.status, { error: error.message }), true;
            console.error('organization endpoint failed', error && error.message);
            return replyJson(500, { error: 'Organization request failed' }), true;
        }
    })();
}

module.exports = {
    ORG_DDL, createOrgService, handleOrgRequest, isAllowedOrgOrigin,
    hashPassword, verifyPassword, generateTempPassword, slugify,
    cleanAccountKey, generateRoomId, cleanRoomId
};
