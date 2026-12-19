const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { mergeRecords, validRecords, recordsEqual, createEngine } = require('../src/core/sync-engine');
const { diffChars } = require('diff');
const { randomUUID, createHash } = require('crypto');
const { Pool } = require('pg');
const { createFileSharing, iceConfiguration } = require('./file-sharing');
const { createOrgService, handleOrgRequest } = require('./org');
const { createCache } = require('./cache');

/* Load Backend/.env when the server is launched directly (npm start /
   node server.js). Node does not read .env on its own, so without this
   DATABASE_URL and TELEGRAM_* were silently missing on local runs and
   feedback never reached Postgres or Telegram. Values already present
   in the real environment (e.g. Render dashboard) always win. */
function loadEnvFile(file) {
    const target = file || path.join(__dirname, '.env');
    let raw;
    try {
        raw = fs.readFileSync(target, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return {};
        throw error;
    }
    const loaded = {};
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!match) continue;
        const key = match[1];
        let value = match[2].trim();
        if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"'))
            || (value.startsWith("'") && value.endsWith("'")))) {
            value = value.slice(1, -1);
        }
        if (process.env[key] === undefined) process.env[key] = value;
        loaded[key] = process.env[key];
    }
    return loaded;
}

/* Anonymous surveys & polls (HR section) — Postgres storage.
   One surveys row per survey/poll (template kept once as JSONB), one
   responses row per respondent: UNIQUE(survey_id, respondent_hash) makes
   repeats/vote-changes update in place instead of duplicating, and every
   count is derived by aggregation — no counter columns to drift apart.
   Respondents are identified only by a SHA-256 hash of a client-held
   random device token; the raw token and any identity never reach the DB. */
const SURVEY_DDL = [
    `CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('survey', 'poll')),
  title TEXT NOT NULL,
  template JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  mgmt_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE TABLE IF NOT EXISTS responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_id TEXT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  respondent_hash TEXT NOT NULL,
  answers JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (survey_id, respondent_hash)
)`,
    `CREATE INDEX IF NOT EXISTS responses_survey_idx ON responses(survey_id)`
];

/* Feedback messages are stored durably first; Telegram is a best-effort
   notification on top. Without this table, missing Telegram env vars
   meant submissions were lost (503) even though the database that the
   rest of the app already uses was right there. */
const FEEDBACK_DDL = [
    `CREATE TABLE IF NOT EXISTS feedback_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  name TEXT,
  email TEXT,
  rating INTEGER NOT NULL DEFAULT 0,
  view TEXT,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`,
    `CREATE INDEX IF NOT EXISTS feedback_messages_created_idx ON feedback_messages(created_at DESC)`
];

/* Public per-question aggregates for a survey from raw answer objects.
   Deliberately mirrors the client-side analysis shape, computes counts
   only — free-text values never leave the server through this path. */
function aggregateSurveyAnswers(template, answerList) {
    const questions = (template && template.questions) || [];
    return questions.map(q => {
        const answers = answerList.map(a => (a ? a[q.id] : undefined));
        const base = { questionId: q.id, type: q.type, label: q.label };
        if (q.type === 'rating' || q.type === 'nps') {
            const max = q.type === 'nps' ? 10 : (q.scaleMax || 5);
            const min = q.type === 'nps' ? 0 : 1;
            const vals = answers.filter(v => typeof v === 'number' && isFinite(v));
            const distribution = [];
            for (let n = min; n <= max; n++) distribution.push({ value: n, count: vals.filter(v => v === n).length });
            const out = Object.assign({}, base, {
                count: vals.length,
                average: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null,
                distribution
            });
            if (q.type === 'nps') {
                const prom = vals.filter(v => v >= 9).length;
                const det = vals.filter(v => v <= 6).length;
                out.npsScore = vals.length ? Math.round((prom - det) / vals.length * 100) : null;
                out.promoters = prom;
                out.passives = vals.length - prom - det;
                out.detractors = det;
            }
            return out;
        }
        if (q.type === 'choice' || q.type === 'multi') {
            const counts = {};
            answers.forEach(a => {
                const arr = q.type === 'multi' ? (Array.isArray(a) ? a : []) : (a ? [a] : []);
                arr.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
            });
            const answered = answers.filter(a => (q.type === 'multi' ? (Array.isArray(a) && a.length) : !!a)).length;
            return Object.assign({}, base, {
                count: answered,
                distribution: (q.options || []).map(o => {
                    const c = counts[o.id] || 0;
                    return { optionId: o.id, text: o.text, count: c, pct: answered ? Math.round(c / answered * 1000) / 10 : 0 };
                })
            });
        }
        if (q.type === 'yesno') {
            const yes = answers.filter(a => a === 'yes').length;
            const no = answers.filter(a => a === 'no').length;
            return Object.assign({}, base, { count: yes + no, yes, no, yesPct: (yes + no) ? Math.round(yes / (yes + no) * 1000) / 10 : 0 });
        }
        return Object.assign({}, base, { count: answers.filter(a => String(a == null ? '' : a).trim()).length });
    });
}

function createSyncServer(options) {
    // Shared cache: Redis when REDIS_URL / an injected client is present,
    // in-process memory otherwise (see Backend/cache.js). One instance is
    // shared by feedback/surveys, the org service and realtime fan-out.
    const cache = (options && options.cache) || createCache({
        url: options && (options.redisUrl || options.redisURL),
        client: options && (options.redisClient || options.redis)
    });
    const fileSharing = createFileSharing({ cache });
    let surveyPool = (options && options.surveyPool) || null;
    let surveyPoolReady = null;
    function getSurveyPool() {
        if (surveyPool) return surveyPool;
        const url = String(process.env.DATABASE_URL || '').trim();
        if (!url) return null;
        const needsSsl = /sslmode=require|prisma\.io/i.test(url);
        surveyPool = new Pool({
            connectionString: url,
            ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
            max: 3,
            idleTimeoutMillis: 10000,
            connectionTimeoutMillis: 10000,
            query_timeout: 20000
        });
        surveyPool.on('error', error => console.error('survey db pool error', error.message));
        return surveyPool;
    }
    function surveyDb() {
        const pool = getSurveyPool();
        if (!pool) return null;
        if (!surveyPoolReady) {
            surveyPoolReady = (async () => {
                for (const statement of SURVEY_DDL) await pool.query(statement);
                return pool;
            })().catch(error => { surveyPoolReady = null; throw error; });
        }
        return surveyPoolReady;
    }
    function hashRespondent(token) {
        return createHash('sha256').update(String(token)).digest('hex');
    }
    /* Rate-limit identity behind the Render proxy: the last
       X-Forwarded-For entry is the real client (earlier entries are
       client-supplied). Without this everyone shares the proxy IP's
       single bucket and feedback 429s for all users at once. */
    function feedbackClientIp(request) {
        const forwarded = String(request.headers['x-forwarded-for'] || '');
        const parts = forwarded.split(',').map(v => v.trim()).filter(Boolean);
        const candidate = parts.length ? parts[parts.length - 1] : '';
        if (candidate && candidate.length <= 64 && /^[0-9a-fA-F:.]+$/.test(candidate)) return candidate;
        return request.socket.remoteAddress || 'unknown';
    }
    let feedbackPoolReady = null;
    function feedbackDb() {
        const pool = getSurveyPool();
        if (!pool) return null;
        if (!feedbackPoolReady) {
            feedbackPoolReady = (async () => {
                for (const statement of FEEDBACK_DDL) await pool.query(statement);
                return pool;
            })().catch(error => { feedbackPoolReady = null; throw error; });
        }
        return feedbackPoolReady;
    }
    /* Local durable fallback for feedback when no Postgres DATABASE_URL is
       configured (e.g. running the app from a static dev server). This keeps
       a real on-disk record of every submission instead of silently failing
       or only queueing it in the browser. Set FEEDBACK_FILE_DB=0 to disable. */
    function feedbackFileDbPath() {
        const configured = process.env.FEEDBACK_FILE_DB || '';
        if (/^(0|off|false|no)$/i.test(configured)) return '';
        return path.resolve(configured || path.join(__dirname, 'data', 'feedback.json'));
    }
    let feedbackFileWrite = Promise.resolve();
    async function feedbackFileStore(row) {
        const file = feedbackFileDbPath();
        if (!file) return false;
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        feedbackFileWrite = feedbackFileWrite.catch(() => { }).then(async () => {
            let rows = [];
            try {
                rows = JSON.parse(await fs.promises.readFile(file, 'utf8'));
                if (!Array.isArray(rows)) rows = [];
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
            rows.push(row);
            const tmp = file + '.' + process.pid + '.tmp';
            await fs.promises.writeFile(tmp, JSON.stringify(rows.slice(-1000), null, 2));
            await fs.promises.rename(tmp, file);
        });
        await feedbackFileWrite;
        return true;
    }
    async function feedbackFileList() {
        const file = feedbackFileDbPath();
        if (!file) return [];
        try {
            const rows = JSON.parse(await fs.promises.readFile(file, 'utf8'));
            return Array.isArray(rows) ? rows : [];
        } catch (error) {
            if (error.code !== 'ENOENT') console.error('feedback local db read failed', error.message);
            return [];
        }
    }
    /* Organizations/members/boards share the surveys Postgres pool;
       without DATABASE_URL the org API answers 503 and Individual
       mode (localStorage) is completely unaffected. */
    const orgService = createOrgService({ getPool: () => getSurveyPool(), cache });
    /* Create the feedback table at startup (not lazily on first POST) so it
       exists in the database as soon as the backend deploys with a
       DATABASE_URL, and log loudly when feedback has nowhere durable to go. */
    const feedbackReadyAtBoot = feedbackDb();
    if (feedbackReadyAtBoot) {
        feedbackReadyAtBoot
            .then(() => console.log('[feedback] feedback_messages table ready in Postgres'))
            .catch(error => console.error('[feedback] feedback table init failed', error && error.message));
    } else {
        console.warn('[feedback] DATABASE_URL is not set — feedback will use the local file DB only (Backend/data/feedback.json), nothing will reach Postgres');
    }
    const server = http.createServer((request, response) => {
        /* The Vercel-hosted frontend calls this relay cross-origin (feedback
           wake ping + POST, file-sharing config). Send CORS on every response
           — static assets and the fallback JSON included — or the browser
           blocks the response and logs a CORS error even for 200s. */
        response.setHeader('Access-Control-Allow-Origin', '*');
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        let pathname = new URL(request.url, 'http://localhost').pathname;
        if (/^\/poll\/[^/]+$/.test(pathname)) pathname = '/src/tools/poll-share.html';
        else if (/^\/survey\/[^/]+$/.test(pathname)) pathname = '/src/tools/survey-share.html';
        if (pathname === '/feedback/list') {
            /* Admin-only readback of stored feedback (SURVEY_ADMIN_TOKEN). */
            response.setHeader('Access-Control-Allow-Origin', '*');
            response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
            response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Token');
            response.setHeader('Cache-Control', 'no-store');
            if (request.method === 'OPTIONS') {
                response.writeHead(204);
                response.end();
                return;
            }
            const replyList = (status, obj) => {
                response.writeHead(status, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify(obj));
            };
            const expected = process.env.SURVEY_ADMIN_TOKEN || '';
            if (!expected || request.headers['x-admin-token'] !== expected) {
                console.warn('[feedback-debug] list rejected 401 admin token mismatch (configured=' + !!expected + ')');
                replyList(401, { error: 'Admin token required' });
                return;
            }
            (async () => {
                try {
                    const fdb = feedbackDb();
                    if (!fdb && !feedbackFileDbPath()) return replyList(503, { error: 'Feedback database is not configured' });
                    let rows = [];
                    if (fdb) {
                        const db = await fdb;
                        const found = await db.query(
                            'SELECT id, title, body, name, email, rating, view, created_at FROM feedback_messages ORDER BY created_at DESC LIMIT 100');
                        rows = found.rows;
                    }
                    const localRows = await feedbackFileList();
                    const byId = new Map();
                    localRows.forEach(row => byId.set(String(row.id), row));
                    rows.forEach(row => byId.set(String(row.id), row));
                    const messages = [...byId.values()]
                        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
                        .slice(0, 100);
                    console.log('[feedback-debug] list returned ' + messages.length + ' messages');
                    return replyList(200, { messages });
                } catch (error) {
                    console.error('feedback list failed', error && error.message);
                    return replyList(500, { error: 'Could not load feedback' });
                }
            })();
            return;
        }
        if (pathname === '/feedback') {
            // Feedback form -> Telegram channel. Token/chat id live only in env
            // (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID) — never in frontend code.
            response.setHeader('Access-Control-Allow-Origin', '*');
            response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            response.setHeader('Cache-Control', 'no-store');
            if (request.method === 'OPTIONS') {
                response.writeHead(204);
                response.end();
                return;
            }
            /* Wake/health ping: the feedback form GETs this path to warm a
               cold-starting instance. Answer 200 (not 405) so the console
               stays clean; nothing is submitted or rate-limited here. */
            if (request.method === 'GET') {
                response.writeHead(200, { 'Content-Type': 'application/json' });
                const telegramConfigured = !!(String(process.env.TELEGRAM_BOT_TOKEN || '').trim()
                    && String(process.env.TELEGRAM_CHAT_ID || '').trim());
                response.end(JSON.stringify({
                    ok: true, service: 'daily-feedback',
                    dbConfigured: !!feedbackDb(),
                    localFileDb: !!feedbackFileDbPath(),
                    telegramConfigured,
                    redisConfigured: cache.isRedis(),
                    redisReady: cache.status().ready,
                    redisTarget: cache.status().target
                }));
                return;
            }
            if (request.method !== 'POST') {
                response.writeHead(405, { 'Content-Type': 'application/json', Allow: 'GET, POST, OPTIONS' });
                response.end(JSON.stringify({ error: 'Method not allowed' }));
                return;
            }
            const chunks = [];
            let size = 0;
            let tooBig = false;
            request.on('data', chunk => {
                size += chunk.length;
                if (size > 16384) { tooBig = true; chunks.length = 0; }
                else if (!tooBig) chunks.push(chunk);
            });
            request.on('end', async () => {
                const reply = (status, obj) => {
                    response.writeHead(status, { 'Content-Type': 'application/json' });
                    response.end(JSON.stringify(obj));
                };
                console.log('[feedback-debug] POST received bytes=' + size);
                if (tooBig) { console.warn('[feedback-debug] rejected 413 too large bytes=' + size); return reply(413, { error: 'Feedback too large' }); }
                let payload;
                try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
                catch (error) { console.warn('[feedback-debug] rejected 400 invalid JSON:', error && error.message); return reply(400, { error: 'Invalid JSON' }); }
                // Honeypot: bots fill the hidden field — pretend success, drop silently.
                if (typeof payload.website === 'string' && payload.website.trim()) {
                    console.warn('[feedback-debug] honeypot triggered — dropped silently (pretend ok)');
                    return reply(200, { ok: true });
                }
                const title = String(payload.title || '').trim().slice(0, 200);
                const body = String(payload.body || '').trim().slice(0, 4000);
                const name = String(payload.name || '').trim().slice(0, 120);
                const email = String(payload.email || '').trim().slice(0, 120);
                const view = String(payload.view || '').trim().slice(0, 40);
                const rating = Number.isInteger(payload.rating) ? Math.min(5, Math.max(0, payload.rating)) : 0;
                if (!title || !body) {
                    console.warn('[feedback-debug] rejected 400 missing title/body titleLen=' + title.length + ' bodyLen=' + body.length);
                    return reply(400, { error: 'Title and body are required' });
                }
                // Light rate limit: 10 submissions per IP per hour (fixed
                // window on the shared cache counter — area 4).
                const ip = feedbackClientIp(request);
                const hitsInWindow = await cache.incr('fb-rl:' + ip, 3600);
                console.log('[feedback-debug] submission ip=' + ip + ' hitsInWindow=' + hitsInWindow + ' title="' + title.slice(0, 40) + '" rating=' + rating + ' bodyLen=' + body.length + ' name=' + (name || '-') + ' view=' + (view || '-'));
                if (hitsInWindow > 10) {
                    console.warn('[feedback-debug] rate-limited 429 ip=' + ip + ' hits=' + hitsInWindow);
                    return reply(429, { error: 'Too many submissions — please try again later' });
                }
                /* Durable store first: feedback must survive even when
                   Telegram env vars are unset or delivery fails. */
                let stored = false;
                const ipHash = hashRespondent(ip);
                console.log('[feedback-debug] store attempt dbConfigured=' + !!feedbackDb() + ' localDb=' + !!feedbackFileDbPath());
                try {
                    const fdb = feedbackDb();
                    if (fdb) {
                        await (await fdb).query(
                            'INSERT INTO feedback_messages(title, body, name, email, rating, view, ip_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',
                            [title, body, name || null, email || null, rating, view || null, ipHash]);
                        stored = true;
                        console.log('[feedback-debug] stored in Postgres database');
                    }
                } catch (error) {
                    console.error('[feedback-debug] Postgres feedback store failed', error && error.message);
                }
                if (!stored) {
                    try {
                        stored = await feedbackFileStore({
                            id: randomUUID(), title, body, name: name || null, email: email || null,
                            rating, view: view || null, ip_hash: ipHash, created_at: new Date().toISOString()
                        });
                        if (stored) console.log('[feedback-debug] stored in local feedback database');
                        else console.warn('[feedback-debug] local feedback database disabled — nothing stored');
                    } catch (error) {
                        console.error('[feedback-debug] local feedback store failed', error && error.message);
                    }
                }
                let sent = false;
                const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
                const chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
                console.log('[feedback-debug] telegram configured token=' + !!token + ' chatId=' + !!chatId + ' stored=' + stored);
                if (token && chatId) {
                    const stars = rating ? '★'.repeat(rating) + '☆'.repeat(5 - rating) + ' (' + rating + '/5)' : '—';
                    let text = [
                        '📬 New Daily feedback',
                        '',
                        'Title: ' + title,
                        'Rating: ' + stars,
                        '',
                        body,
                        '',
                        '—',
                        ...(name || email ? ['From: ' + [name, email ? '<' + email + '>' : ''].filter(Boolean).join(' ')] : []),
                        'View: ' + (view || 'unknown'),
                        new Date().toLocaleString('en-GB', { timeZone: 'UTC' }) + ' UTC'
                    ].join('\n');
                    /* Telegram caps a message at 4096 characters; a max-length
                       feedback body otherwise makes sendMessage reject it. */
                    if (text.length > 4096) text = text.slice(0, 4092) + '…';
                    const tgCtrl = new AbortController();
                    const tgTimer = setTimeout(() => tgCtrl.abort(), 15000);
                    try {
                        const tg = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
                            signal: tgCtrl.signal
                        });
                        const data = await tg.json().catch(() => ({}));
                        if (!tg.ok || !data.ok) console.error('[feedback-debug] Telegram send failed', tg.status, data.description || '(no description)');
                        else { sent = true; console.log('[feedback-debug] telegram delivered'); }
                    } catch (error) {
                        console.error('[feedback-debug] Telegram send error', error && error.message);
                    } finally {
                        clearTimeout(tgTimer);
                    }
                } else {
                    console.warn('[feedback-debug] Telegram not configured — set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Backend/.env');
                }
                console.log('[feedback-debug] outcome stored=' + stored + ' sent=' + sent + ' -> ' + ((stored || sent) ? 200 : 503));
                if (stored || sent) return reply(200, { ok: true, stored, sent });
                return reply(503, { error: 'Feedback is not configured yet', stored, sent });
            });
            return;
        }
        const surveyMatch = pathname.match(/^\/surveys(?:\/([^/]+))?(?:\/(responses|results|close))?$/);
        if (surveyMatch) {
            const surveyId = surveyMatch[1] ? decodeURIComponent(surveyMatch[1]) : null;
            const action = surveyMatch[2] || null;
            response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            if (request.method === 'OPTIONS') {
                response.writeHead(204);
                response.end();
                return;
            }
            const replyJson = (status, obj) => {
                response.writeHead(status, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify(obj));
            };
            const readBody = limit => new Promise((resolve, reject) => {
                const chunks = [];
                let size = 0;
                let tooBig = false;
                request.on('data', chunk => {
                    size += chunk.length;
                    if (size > limit) { tooBig = true; chunks.length = 0; }
                    else if (!tooBig) chunks.push(chunk);
                });
                request.on('end', () => {
                    if (tooBig) return reject(Object.assign(new Error('Request too large'), { status: 413 }));
                    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
                    catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
                });
            });
            const publicSurvey = s => ({
                id: s.id, kind: s.kind, title: s.title, template: s.template, status: s.status, created_at: s.created_at
            });
            // Public-read cache (areas 5/6): view = survey + total count,
            // results = aggregates. Manager/export/POST paths always read
            // Postgres fresh (they need mgmt_hash / current status); the
            // cached payloads are the exact public reply objects, so no
            // mgmt_hash ever enters the cache. Mutations bust both keys.
            const surveyViewKey = 'survey:' + surveyId + ':view';
            const surveyResultsKey = 'survey:' + surveyId + ':results';
            const bustSurveyCache = () => cache.del(surveyViewKey, surveyResultsKey);
            (async () => {
                const ready = surveyDb();
                if (!ready) return replyJson(503, { error: 'Survey database is not configured' });
                let db;
                try { db = await ready; }
                catch (error) {
                    console.error('survey db unavailable', error && error.message);
                    return replyJson(503, { error: 'Survey database unavailable' });
                }
                try {
                    if (!surveyId) {
                        if (request.method !== 'POST') return replyJson(405, { error: 'Method not allowed' });
                        const body = await readBody(65536);
                        const kind = body.kind === 'poll' ? 'poll' : body.kind === 'survey' ? 'survey' : null;
                        const title = String(body.title || '').trim().slice(0, 300);
                        if (!kind || !title) return replyJson(400, { error: 'kind (survey|poll) and title are required' });
                        const template = (body.template && typeof body.template === 'object') ? body.template : {};
                        if (kind === 'survey' && (!Array.isArray(template.questions) || !template.questions.length || template.questions.length > 100)) {
                            return replyJson(400, { error: 'Survey template needs 1-100 questions' });
                        }
                        if (kind === 'poll') {
                            const options = (Array.isArray(template.options) ? template.options : [])
                                .filter(o => o && o.id && String(o.text || '').trim())
                                .map(o => ({ id: String(o.id).slice(0, 64), text: String(o.text).trim().slice(0, 200) }));
                            if (options.length < 2) return replyJson(400, { error: 'Poll needs at least 2 options' });
                            template.options = options;
                            template.multiple = !!template.multiple;
                        }
                        const id = /^[A-Za-z0-9_-]{1,64}$/.test(String(body.id || '')) ? String(body.id) : randomUUID();
                        const mgmtToken = randomUUID();
                        const inserted = await db.query(
                            "INSERT INTO surveys(id, kind, title, template, status, mgmt_hash) VALUES($1,$2,$3,$4::jsonb,'open',$5) ON CONFLICT (id) DO NOTHING RETURNING id",
                            [id, kind, title, JSON.stringify(template), hashRespondent(mgmtToken)]);
                        await cache.del('survey:' + id + ':view', 'survey:' + id + ':results');
                        const created = inserted.rows.length > 0;
                        return replyJson(created ? 201 : 200, created ? { ok: true, id, mgmtToken } : { ok: true, id, created: false });
                    }
                    if (request.method === 'GET' && (!action || action === 'results')) {
                        const cached = await cache.get(action === 'results' ? surveyResultsKey : surveyViewKey);
                        if (cached) return replyJson(200, cached);
                    }
                    const found = await db.query('SELECT id, kind, title, template, status, mgmt_hash, created_at FROM surveys WHERE id = $1', [surveyId]);
                    const survey = found.rows[0] || null;
                    if (!survey) return replyJson(404, { error: 'Survey not found' });
                    const isManager = () => {
                        const expected = process.env.SURVEY_ADMIN_TOKEN || '';
                        if (expected && request.headers['x-admin-token'] === expected) return true;
                        const token = request.headers['x-survey-token'] || '';
                        return !!token && !!survey.mgmt_hash && hashRespondent(token) === survey.mgmt_hash;
                    };
                    if (!action && request.method === 'GET') {
                        const counted = await db.query('SELECT count(*)::int AS total FROM responses WHERE survey_id = $1', [surveyId]);
                        const payload = { ok: true, survey: publicSurvey(survey), total: counted.rows[0].total };
                        await cache.set(surveyViewKey, payload, 60);
                        return replyJson(200, payload);
                    }
                    if (action === 'results' && request.method === 'GET') {
                        if (survey.kind === 'poll') {
                            const counted = await db.query('SELECT count(*)::int AS total FROM responses WHERE survey_id = $1', [surveyId]);
                            const grouped = await db.query(
                                "SELECT elem AS option_id, count(*)::int AS votes FROM responses, jsonb_array_elements_text(answers->'choiceIds') AS elem WHERE survey_id = $1 GROUP BY elem",
                                [surveyId]);
                            const byId = {};
                            grouped.rows.forEach(r => { byId[r.option_id] = r.votes; });
                            const total = counted.rows[0].total;
                            const payload = {
                                ok: true, survey: publicSurvey(survey), total,
                                counts: (survey.template.options || []).map(o => {
                                    const votes = byId[o.id] || 0;
                                    return { optionId: o.id, text: o.text, votes, pct: total ? Math.round(votes / total * 1000) / 10 : 0 };
                                })
                            };
                            await cache.set(surveyResultsKey, payload, 15);
                            return replyJson(200, payload);
                        }
                        const listed = await db.query('SELECT answers FROM responses WHERE survey_id = $1 ORDER BY created_at', [surveyId]);
                        const rows = listed.rows.map(r => r.answers || {});
                        const payload = { ok: true, survey: publicSurvey(survey), total: rows.length, questions: aggregateSurveyAnswers(survey.template, rows) };
                        await cache.set(surveyResultsKey, payload, 15);
                        return replyJson(200, payload);
                    }
                    if (action === 'responses' && request.method === 'GET') {
                        if (!isManager()) return replyJson(403, { error: 'A survey management token is required to export raw responses' });
                        const listed = await db.query('SELECT answers, created_at FROM responses WHERE survey_id = $1 ORDER BY created_at', [surveyId]);
                        return replyJson(200, { ok: true, total: listed.rows.length, responses: listed.rows });
                    }
                    if (action === 'responses' && request.method === 'POST') {
                        if (survey.status !== 'open') return replyJson(409, { error: 'This survey is closed' });
                        const body = await readBody(262144);
                        const token = String(body.respondentToken || '').trim();
                        if (token.length < 8 || token.length > 256) return replyJson(400, { error: 'respondentToken is required' });
                        if (!body.answers || typeof body.answers !== 'object' || Array.isArray(body.answers)) return replyJson(400, { error: 'answers object is required' });
                        let answers = body.answers;
                        if (survey.kind === 'poll') {
                            const valid = {};
                            (survey.template.options || []).forEach(o => { valid[o.id] = 1; });
                            const choiceIds = [];
                            (Array.isArray(answers.choiceIds) ? answers.choiceIds : []).forEach(id => {
                                const value = String(id);
                                if (valid[value] && choiceIds.indexOf(value) === -1) choiceIds.push(value);
                            });
                            if (!choiceIds.length) return replyJson(400, { error: 'Choose at least one valid option' });
                            if (!survey.template.multiple && choiceIds.length > 1) return replyJson(400, { error: 'This poll allows one choice' });
                            answers = { choiceIds };
                        }
                        const saved = await db.query(
                            "INSERT INTO responses(survey_id, respondent_hash, answers) VALUES($1,$2,$3::jsonb) ON CONFLICT (survey_id, respondent_hash) DO UPDATE SET answers = EXCLUDED.answers, updated_at = now() RETURNING (xmax = 0) AS inserted",
                            [surveyId, hashRespondent(token), JSON.stringify(answers)]);
                        await bustSurveyCache();
                        return replyJson(200, { ok: true, inserted: !!(saved.rows[0] && saved.rows[0].inserted) });
                    }
                    if (action === 'close' && request.method === 'POST') {
                        if (!isManager()) return replyJson(403, { error: 'A survey management token is required to close this survey' });
                        await readBody(16384).catch(() => ({}));
                        await db.query("UPDATE surveys SET status = 'closed' WHERE id = $1", [surveyId]);
                        await bustSurveyCache();
                        return replyJson(200, { ok: true, closed: true });
                    }
                    return replyJson(405, { error: 'Method not allowed' });
                } catch (error) {
                    if (error && error.status) return replyJson(error.status, { error: error.message });
                    console.error('survey endpoint failed', error && error.message);
                    return replyJson(500, { error: 'Survey request failed' });
                }
            })();
            return;
        }
        /* Calendar feed proxy: fetches a user-supplied Google/Microsoft
           secret ICS link server-side (browser fetch is CORS-blocked) and
           returns the raw .ics text for the frontend parser. The URL is
           never logged or stored; only allowlisted calendar hosts over
           HTTPS are fetched (SSRF guard), redirects re-validated hop by
           hop, body capped, and the response must look like a calendar. */
        if (pathname === '/calendar-feed') {
            response.setHeader('Access-Control-Allow-Origin', '*');
            response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
            response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            response.setHeader('Cache-Control', 'no-store');
            if (request.method === 'OPTIONS') {
                response.writeHead(204);
                response.end();
                return;
            }
            if (request.method !== 'POST') {
                response.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST, OPTIONS' });
                response.end(JSON.stringify({ error: 'Method not allowed' }));
                return;
            }
            const replyFeed = (status, obj) => {
                response.writeHead(status, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify(obj));
            };
            const chunks = [];
            let size = 0;
            let tooBig = false;
            request.on('data', chunk => {
                size += chunk.length;
                if (size > 8192) { tooBig = true; chunks.length = 0; }
                else if (!tooBig) chunks.push(chunk);
            });
            request.on('end', async () => {
                if (tooBig) return replyFeed(413, { error: 'Request too large' });
                let payload;
                try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
                catch { return replyFeed(400, { error: 'Invalid JSON' }); }
                const allowedHosts = new Set(['calendar.google.com', 'outlook.live.com', 'outlook.office365.com', 'outlook.com']);
                let current = null;
                try {
                    current = new URL(String(payload.url || '').trim().replace(/^webcal:\/\//i, 'https://'));
                } catch { return replyFeed(400, { error: 'Paste a valid https calendar (ICS) link first.' }); }
                const ip = feedbackClientIp(request);
                const hits = await cache.incr('calfeed-rl:' + ip, 3600);
                if (hits > 60) return replyFeed(429, { error: 'Too many calendar feed requests — please try again later.' });
                try {
                    for (let hop = 0; hop <= 3; hop++) {
                        if (current.protocol !== 'https:' || !allowedHosts.has(current.hostname.toLowerCase())) {
                            return replyFeed(400, { error: 'Only Google Calendar and Microsoft (Outlook/Teams) ICS links are supported.' });
                        }
                        const ctrl = new AbortController();
                        const timer = setTimeout(() => ctrl.abort(), 15000);
                        let res;
                        try {
                            res = await fetch(current.toString(), {
                                redirect: 'manual',
                                signal: ctrl.signal,
                                headers: { 'user-agent': 'Daily calendar feed proxy', accept: 'text/calendar, text/plain, text/x-vcalendar, */*' }
                            });
                        } finally {
                            clearTimeout(timer);
                        }
                        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
                            current = new URL(res.headers.get('location'), current);
                            continue;
                        }
                        if (!res.ok) return replyFeed(502, { error: 'Calendar link request failed (' + res.status + '). Check the link is current — secret links stop working when regenerated in Google/Outlook settings.' });
                        let text = '';
                        if (res.body && typeof res.body.getReader === 'function') {
                            const reader = res.body.getReader();
                            const parts = [];
                            let total = 0;
                            for (;;) {
                                const { done, value } = await reader.read();
                                if (done) break;
                                total += value.length;
                                if (total > 5 * 1024 * 1024) { await reader.cancel().catch(() => { }); return replyFeed(413, { error: 'Calendar file is too large.' }); }
                                parts.push(value);
                            }
                            text = Buffer.concat(parts).toString('utf8');
                        } else {
                            text = await res.text();
                            if (text.length > 5 * 1024 * 1024) return replyFeed(413, { error: 'Calendar file is too large.' });
                        }
                        if (!text.includes('BEGIN:VCALENDAR')) {
                            return replyFeed(400, { error: 'That link did not return a calendar file. For Google use the Secret address in iCal format; for Teams/Outlook use the published calendar ICS link.' });
                        }
                        return replyFeed(200, { ok: true, ics: text });
                    }
                    return replyFeed(502, { error: 'Calendar link redirected too many times.' });
                } catch (error) {
                    console.error('calendar feed proxy failed', error && error.message);
                    return replyFeed(502, { error: 'Could not fetch that calendar link. Check your connection and try again.' });
                }
            });
            return;
        }
        if (pathname === '/file-sharing-config') {
            response.setHeader('Access-Control-Allow-Origin', '*');
            response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
            response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            response.setHeader('Cache-Control', 'no-store');
            if (request.method === 'OPTIONS') {
                response.writeHead(204);
                response.end();
                return;
            }
            if (request.method !== 'GET') {
                response.writeHead(405, { 'Content-Type': 'application/json', Allow: 'GET, OPTIONS' });
                response.end(JSON.stringify({ error: 'Method not allowed' }));
                return;
            }
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify(iceConfiguration()));
            return;
        }
        if (pathname.startsWith('/api/org/') || pathname.startsWith('/api/personal/')) {
            handleOrgRequest(request, response, pathname, orgService).catch(error => {
                console.error('organization endpoint failed', error && error.message);
                if (!response.writableEnded) {
                    response.writeHead(500, { 'Content-Type': 'application/json' });
                    response.end(JSON.stringify({ error: 'Organization request failed' }));
                }
            });
            return;
        }
        if (pathname.startsWith('/vendor/') && request.method === 'GET') {
            const vendorRoot = path.normalize(path.join(__dirname, '..', 'vendor'));
            const vendorPath = path.normalize(path.join(__dirname, '..', pathname));
            if (!vendorPath.startsWith(vendorRoot + path.sep)) {
                response.writeHead(404, { 'Content-Type': 'text/plain' });
                response.end('Not found');
                return;
            }
            const vendorTypes = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
            const vendorType = vendorTypes[path.extname(vendorPath)] || 'application/octet-stream';
            fs.readFile(vendorPath, (error, data) => {
                response.writeHead(error ? 404 : 200, { 'Content-Type': error ? 'text/plain' : vendorType });
                response.end(error ? 'Not found' : data);
            });
            return;
        }
        const assets = { '/': 'index.html', '/index.html': 'index.html', '/sw.js': 'sw.js',
            '/src/core/sync-engine.js': 'src/core/sync-engine.js', '/src/core/code-highlight.js': 'src/core/code-highlight.js',
            '/src/core/pill-select.js': 'src/core/pill-select.js',
            '/src/core/voice-commands.js': 'src/core/voice-commands.js',
            '/src/core/ics.js': 'src/core/ics.js',
            '/src/editors/pdf-editor.js': 'src/editors/pdf-editor.js', '/src/editors/pdf-editor.css': 'src/editors/pdf-editor.css',
            '/src/editors/pdf-unlock-worker.js': 'src/editors/pdf-unlock-worker.js',
            '/src/editors/image-editor.js': 'src/editors/image-editor.js', '/src/editors/image-editor.css': 'src/editors/image-editor.css',
            '/src/tools/developer-tools.js': 'src/tools/developer-tools.js', '/src/tools/case-string-utilities.js': 'src/tools/case-string-utilities.js',
            '/src/tools/hr-tools.js': 'src/tools/hr-tools.js', '/src/tools/personal-tools.js': 'src/tools/personal-tools.js',
            '/src/tools/color-tools.js': 'src/tools/color-tools.js', '/src/tools/color-tools.css': 'src/tools/color-tools.css',
            '/src/tools/typography-tools.js': 'src/tools/typography-tools.js', '/src/tools/typography-tools.css': 'src/tools/typography-tools.css',
            '/src/tools/layout-tools.js': 'src/tools/layout-tools.js', '/src/tools/layout-tools.css': 'src/tools/layout-tools.css',
            '/src/tools/effects-tools.js': 'src/tools/effects-tools.js', '/src/tools/effects-tools.css': 'src/tools/effects-tools.css',
            '/src/tools/assets-tools.js': 'src/tools/assets-tools.js', '/src/tools/assets-tools.css': 'src/tools/assets-tools.css',
            '/src/tools/design-system.js': 'src/tools/design-system.js', '/src/tools/design-system.css': 'src/tools/design-system.css',
            '/src/tools/file-sharing.html': 'src/tools/file-sharing.html', '/src/tools/file-sharing.js': 'src/tools/file-sharing.js',
            '/src/tools/file-sharing-worker.js': 'src/tools/file-sharing-worker.js', '/src/tools/file-sharing.css': 'src/tools/file-sharing.css',
            '/src/tools/invite-qr.js': 'src/tools/invite-qr.js', '/src/tools/invite-qr.css': 'src/tools/invite-qr.css',
            '/src/tools/poll-share.html': 'src/tools/poll-share.html', '/src/tools/survey-share.html': 'src/tools/survey-share.html',
            '/src/tools/group-share.html': 'src/tools/group-share.html',
            '/vendor/qrcode.js': 'vendor/qrcode.js', '/daily-icon.png': 'daily-icon.png' };
        if (assets[pathname] && request.method === 'GET') {
            const type = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' : pathname.endsWith('.png') ? 'image/png' : 'text/html';
            fs.readFile(path.join(__dirname, '..', assets[pathname]), (error, data) => {
                response.writeHead(error ? 500 : 200, { 'Content-Type': error ? 'text/plain' : type });
                response.end(error ? 'Unable to load Daily app' : type === 'text/html'
                    ? data.toString().replace('<head>', '<head><script>window.DAILY_RELAY = location.origin.replace(/^http/, "ws");</script>') : data);
                if (error) console.error('Unable to serve Daily asset', error);
            });
            return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ service: 'daily-sync', protocol: 2 }));
    });
    const wss = new WebSocket.Server({ server, maxPayload: 16 * 1024 * 1024 });
    const rooms = new Map();

    /* Scrum Poker (Developer section): ephemeral live-estimation rooms.
       Separate from the sync rooms — no records, no database. A room
       exists only while at least one participant is connected, votes are
       stored on the relay but only ever sent to the voter themselves
       until the host reveals them, and the earliest remaining member is
       promoted to host if the host disconnects. */
    const POKER_DECKS = {
        fibonacci: ['0', '1', '2', '3', '5', '8', '13', '20', '40', '100'],
        tshirt: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
        sequential: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']
    };
    const POKER_SPECIALS = ['?', 'coffee'];
    const pokerRooms = new Map();
    const pokerValues = deckId => POKER_SPECIALS.concat(POKER_DECKS[deckId] || POKER_DECKS.fibonacci);
    function pokerPublicState(room, viewerId) {
        const participants = [...room.participants.values()]
            .sort((a, b) => (a.id === room.hostId ? -1 : b.id === room.hostId ? 1 : a.joinedAt - b.joinedAt))
            .map(p => ({
                id: p.id, name: p.name, host: p.id === room.hostId, online: true,
                voted: !!p.vote, vote: (room.revealed || p.id === viewerId) ? p.vote : null
            }));
        return { type: 'poker_state', code: room.code, hostId: room.hostId, revealed: room.revealed,
            deckId: room.deckId, topic: room.topic, participants };
    }
    /* Redis mode (area 9): room snapshots are mirrored to Redis and
       published; other instances keep a merged replica (participants
       with ws=null are remote placeholders) so a room opened on one
       instance is joinable/votable from another. pokerApplyingRemote
       suppresses re-publishing when a remote snapshot is applied. */
    let pokerApplyingRemote = false;
    function pokerSnapshot(room) {
        return {
            code: room.code, hostId: room.hostId, deckId: room.deckId, topic: room.topic, revealed: room.revealed,
            participants: [...room.participants.values()].map(p => ({ id: p.id, name: p.name, vote: p.vote, joinedAt: p.joinedAt }))
        };
    }
    function applyPokerSnapshot(room, snap) {
        if (!snap) return;
        room.hostId = snap.hostId; room.deckId = snap.deckId; room.topic = snap.topic; room.revealed = snap.revealed;
        const seen = new Set();
        (snap.participants || []).forEach(p => {
            seen.add(p.id);
            const local = room.participants.get(p.id);
            if (local) { local.name = p.name; local.vote = p.vote; local.joinedAt = p.joinedAt; }
            else room.participants.set(p.id, { id: p.id, name: p.name, vote: p.vote, joinedAt: p.joinedAt, ws: null });
        });
        [...room.participants.keys()].forEach(pid => {
            const p = room.participants.get(pid);
            if (!seen.has(pid) && p && !p.ws) room.participants.delete(pid);
        });
    }
    async function pokerPublish(room) {
        if (!cache.isRedis() || pokerApplyingRemote) return;
        try {
            const snap = pokerSnapshot(room);
            await cache.set('poker:room:' + room.code, snap, 14400);
            await cache.publish('poker:' + room.code, { kind: 'poker-snapshot', room: snap });
        } catch { /* cache failures are already fail-open */ }
    }
    function pokerBroadcast(room) {
        room.participants.forEach(p => {
            if (p.ws && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(pokerPublicState(room, p.id)));
        });
        void pokerPublish(room);
    }
    function handlePokerConnection(ws, params) {
        ws.isAlive = true;
        ws.on('pong', () => ws.isAlive = true);
        const code = String(params.get('room') || '').toUpperCase();
        const wantsHost = params.get('host') === '1';
        const pokerError = (message, fatal) => send(ws, { type: 'poker_error', message, fatal: !!fatal });
        if (!/^[A-Z0-9]{4,12}$/.test(code)) {
            pokerError('A valid room code is required to join Scrum Poker.', true);
            ws.close(1008, 'Room code required');
            return;
        }
        let room = pokerRooms.get(code);
        if (wantsHost && !room) {
            room = { code, hostId: null, deckId: 'fibonacci', topic: '', revealed: false,
                participants: new Map(), createdAt: Date.now() };
            pokerRooms.set(code, room);
        }
        if (!room) {
            pokerError('This Scrum Poker room is not open. Ask the host to create it, then scan their QR code again.', true);
            ws.close(1008, 'Poker room unavailable');
            return;
        }
        ws.on('message', async raw => {
            let message;
            try { message = JSON.parse(raw.toString()); } catch {
                pokerError('Invalid message');
                return;
            }
            if (!message || typeof message !== 'object') return;
            if (message.type === 'join') {
                if (cache.isRedis()) {
                    const snap = await cache.get('poker:room:' + code);
                    if (snap) applyPokerSnapshot(room, snap);
                }
                const id = typeof message.id === 'string' ? message.id.slice(0, 64) : '';
                if (!id) { pokerError('Join the room again to continue.', true); return; }
                const name = String(message.name || 'Guest').trim().slice(0, 40) || 'Guest';
                if (wantsHost) {
                    if (room.hostId && room.hostId !== id) {
                        pokerError('That room code is already in use. Create a new room and try again.', true);
                        return;
                    }
                    room.hostId = room.hostId || id;
                    if (POKER_DECKS[message.deckId] && !room.participants.size) room.deckId = message.deckId;
                }
                const existing = room.participants.get(id);
                if (existing && existing.ws && existing.ws !== ws) {
                    try { existing.ws.close(1008, 'Reconnected elsewhere'); } catch { /* already gone */ }
                }
                if (!existing && room.participants.size >= 64) {
                    pokerError('This room already has 64 people in it.', true);
                    return;
                }
                if (existing) { existing.name = name; existing.ws = ws; }
                else room.participants.set(id, { id, name, vote: null, joinedAt: Date.now(), ws });
                ws._pokerId = id;
                pokerBroadcast(room);
                return;
            }
            const me = ws._pokerId ? room.participants.get(ws._pokerId) : null;
            if (!me || me.ws !== ws) { pokerError('Join the room before voting.'); return; }
            const isHost = me.id === room.hostId;
            if (message.type === 'vote') {
                if (room.revealed) return;
                const value = message.value == null ? null : String(message.value);
                if (value !== null && !pokerValues(room.deckId).includes(value)) return;
                me.vote = value;
                pokerBroadcast(room);
            } else if (message.type === 'name') {
                const name = String(message.name || '').trim().slice(0, 40);
                if (name) { me.name = name; pokerBroadcast(room); }
            } else if (message.type === 'reveal' && isHost) {
                room.revealed = true;
                pokerBroadcast(room);
            } else if (message.type === 'hide' && isHost) {
                room.revealed = false;
                pokerBroadcast(room);
            } else if (message.type === 'clear' && isHost) {
                room.participants.forEach(p => { p.vote = null; });
                room.revealed = false;
                pokerBroadcast(room);
            } else if (message.type === 'topic' && isHost) {
                room.topic = String(message.topic || '').slice(0, 200);
                pokerBroadcast(room);
            } else if (message.type === 'deck' && isHost && POKER_DECKS[message.deckId] && message.deckId !== room.deckId) {
                room.deckId = message.deckId;
                room.participants.forEach(p => { p.vote = null; });
                room.revealed = false;
                pokerBroadcast(room);
            }
        });
        ws.on('error', () => ws.terminate());
        ws.on('close', () => {
            const id = ws._pokerId;
            if (!id) return;
            const participant = room.participants.get(id);
            if (!participant || participant.ws !== ws) return;
            room.participants.delete(id);
            if (room.hostId === id) {
                const next = [...room.participants.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
                room.hostId = next ? next.id : null;
            }
            if (!room.participants.size) {
                pokerRooms.delete(code);
                if (cache.isRedis()) {
                    cache.del('poker:room:' + code).catch(() => { });
                    cache.publish('poker:' + code, { kind: 'poker-deleted' }).catch(() => { });
                }
            }
            else pokerBroadcast(room);
        });
    }

    if (cache.isRedis()) {
        cache.psubscribe('poker:*', (payload, channel) => {
            const code = channel.slice('poker:'.length);
            if (!code) return;
            if (payload.kind === 'poker-deleted') {
                const room = pokerRooms.get(code);
                if (room && ![...room.participants.values()].some(p => p.ws)) pokerRooms.delete(code);
                return;
            }
            if (payload.kind !== 'poker-snapshot' || !payload.room) return;
            let room = pokerRooms.get(code);
            if (!room) {
                room = { code, hostId: null, deckId: 'fibonacci', topic: '', revealed: false,
                    participants: new Map(), createdAt: Date.now() };
                pokerRooms.set(code, room);
            }
            pokerApplyingRemote = true;
            try { applyPokerSnapshot(room, payload.room); pokerBroadcast(room); }
            finally { pokerApplyingRemote = false; }
        }).catch(() => { });
    }

    function send(client, message) {
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(message));
    }

    /* Redis mode (area 9): sync-room broadcasts fan out over pub/sub.
       sync_state/cursor/forward payloads are self-contained; peers are
       merged from a shared sid registry hash; device commits count by
       sid (preparedSids/appliedSids) because member sockets only exist
       on their home instance — the origin instance drives transitions
       and publishes them, replicas merge sid sets from snapshots. */
    const syncPublish = (roomId, payload) => {
        if (roomId && cache.isRedis()) void cache.publish('sync:' + roomId, payload).catch(() => { });
    };
    function commitSnapshot(commit) {
        return {
            id: commit.id, phase: commit.phase, records: commit.records,
            memberSids: [...(commit.memberSids || [])],
            preparedSids: [...(commit.preparedSids || [])],
            appliedSids: [...(commit.appliedSids || [])]
        };
    }
    function broadcastPeersLocal(room) {
        const peers = [...room.clients.values()].filter(Boolean);
        const participants = [...room.clients.entries()].filter(([, sid]) => sid).map(([client, sid]) => ({
            id: sid, name: client.displayName || 'Guest', host: sid === room.host,
            cardId: client.cardId || null
        }));
        room.clients.forEach((sid, client) => send(client, { _type: 'peers', _protocol: 2, peers, participants,
            host: room.host || null, collaborative: !!room.collaborative }));
    }
    function broadcastPeers(room, roomId) {
        if (!cache.isRedis() || !roomId) { broadcastPeersLocal(room); return; }
        (async () => {
            const key = 'sync:peers:' + roomId;
            const current = new Set([...room.clients.values()].filter(Boolean));
            for (const [client, sid] of room.clients.entries()) {
                if (sid) await cache.hset(key, sid, JSON.stringify({
                    id: sid, name: client.displayName || 'Guest', host: sid === room.host, cardId: client.cardId || null
                }), 3600);
            }
            if (room._peerSids) {
                const stale = [...room._peerSids].filter(sid => !current.has(sid));
                if (stale.length) await cache.hdel(key, ...stale);
            }
            room._peerSids = current;
            const hash = await cache.hgetall(key);
            const participants = Object.values(hash).map(v => { try { return JSON.parse(v); } catch { return null; } })
                .filter(Boolean)
                .sort((a, b) => (b.host ? 1 : 0) - (a.host ? 1 : 0));
            room.clients.forEach((sid, client) => send(client, {
                _type: 'peers', _protocol: 2, peers: participants.map(p => p.id), participants,
                host: room.host || null, collaborative: !!room.collaborative
            }));
            syncPublish(roomId, { kind: 'peers', roomId, participants, host: room.host || null, collaborative: !!room.collaborative, deviceSync: !!room.deviceSync });
        })().catch(() => broadcastPeersLocal(room));
    }

    function commitStatus(room, error) {
        const commit = room.commit;
        if (!commit) return;
        if (error) commit.error = error;
        const message = {
            _type: 'device_commit_status', id: commit.id, phase: commit.phase,
            expected: commit.memberSids ? commit.memberSids.size : commit.members.size,
            applied: commit.appliedSids ? commit.appliedSids.size : commit.applied.size,
            error: commit.error || null
        };
        commit.members.forEach(client => send(client, message));
        if (cache.isRedis() && commit.isOrigin) {
            syncPublish(room.roomId, { kind: 'commit-payload', roomId: room.roomId, message, commit: commitSnapshot(commit) });
        }
    }

    function failCommit(room, reason) {
        if (!room.commit || !['preparing', 'applying'].includes(room.commit.phase)) return;
        clearTimeout(room.commit.timer);
        room.commit.phase = room.commit.phase === 'applying' ? 'incomplete' : 'aborted';
        commitStatus(room, reason);
        if (cache.isRedis() && room.commit && !room.commit.isOrigin) {
            syncPublish(room.roomId, { kind: 'commit-reply', roomId: room.roomId, commitId: room.commit.id, reply: 'reject', sid: null });
        }
    }

    function applyRemoteCommit(room, snap) {
        if (!snap) return;
        if (!room.commit || room.commit.id !== snap.id) {
            room.commit = {
                id: snap.id, phase: snap.phase || 'preparing', records: snap.records || room.records,
                members: new Set(room.clients.keys()), prepared: new Set(), applied: new Set(),
                memberSids: new Set(snap.memberSids || []), preparedSids: new Set(snap.preparedSids || []),
                appliedSids: new Set(snap.appliedSids || []), isOrigin: false, timer: null
            };
            return;
        }
        room.commit.phase = snap.phase || room.commit.phase;
        (snap.memberSids || []).forEach(s => room.commit.memberSids.add(s));
        (snap.preparedSids || []).forEach(s => room.commit.preparedSids.add(s));
        (snap.appliedSids || []).forEach(s => room.commit.appliedSids.add(s));
        if (snap.records) room.commit.records = snap.records;
    }

    if (cache.isRedis()) {
        cache.psubscribe('sync:*', (payload, channel) => {
            const roomId = channel.slice('sync:'.length);
            if (!roomId) return;
            if (payload.kind === 'room-deleted') {
                const room = rooms.get(roomId);
                if (room && !room.clients.size) rooms.delete(roomId);
                return;
            }
            let room = rooms.get(roomId);
            if (!room) {
                room = { roomId, clients: new Map(), records: {}, collaborative: !!payload.collaborative,
                    deviceSync: !!payload.deviceSync, revision: 0, host: null };
                rooms.set(roomId, room);
            }
            // A replica may have been created by an early payload that did
            // not carry the mode flags; later payloads correct them so the
            // mode-mismatch check on join sees the real room mode.
            if ('collaborative' in payload) room.collaborative = !!payload.collaborative;
            if ('deviceSync' in payload) room.deviceSync = !!payload.deviceSync;
            if (payload.kind === 'commit-payload' || payload.kind === 'commit-reply') room.deviceSync = true;
            if (payload.kind === 'sync-state') {
                room.records = mergeRecords(room.records || {}, payload.records || {});
                room.revision = Math.max(room.revision || 0, payload.revision || 0);
                if (payload.host) room.host = payload.host;
                room.clients.forEach((sid, client) => send(client, {
                    _type: 'sync_state', _protocol: 2, _revision: room.revision, _sync: { records: room.records }
                }));
            } else if (payload.kind === 'cursor') {
                room.clients.forEach((sid, client) => {
                    if (sid !== payload.id) send(client, { _type: 'cursor', id: payload.id, cursor: payload.cursor });
                });
            } else if (payload.kind === 'forward') {
                room.clients.forEach((sid, client) => send(client, payload.message));
            } else if (payload.kind === 'peers') {
                const participants = payload.participants || [];
                room.clients.forEach((sid, client) => send(client, {
                    _type: 'peers', _protocol: 2, peers: participants.map(p => p.id), participants,
                    host: payload.host || null, collaborative: !!payload.collaborative
                }));
            } else if (payload.kind === 'commit-payload') {
                if (payload.message) room.clients.forEach((sid, client) => send(client, payload.message));
                applyRemoteCommit(room, payload.commit);
            } else if (payload.kind === 'commit-reply') {
                const commit = room.commit;
                if (!commit || commit.id !== payload.commitId || !commit.isOrigin) return;
                if (payload.reply === 'ready' && commit.phase === 'preparing') {
                    if (payload.sid) commit.preparedSids.add(payload.sid);
                    if (commit.memberSids.size && commit.preparedSids.size === commit.memberSids.size) {
                        commit.phase = 'applying';
                        commitStatus(room);
                        room.clients.forEach((sid, client) => send(client, { _type: 'device_commit_apply', id: commit.id, records: commit.records }));
                        syncPublish(roomId, {
                            kind: 'commit-payload', roomId,
                            message: { _type: 'device_commit_apply', id: commit.id, records: commit.records },
                            commit: commitSnapshot(commit)
                        });
                    }
                } else if (payload.reply === 'applied' && ['applying', 'incomplete'].includes(commit.phase)) {
                    if (payload.sid) commit.appliedSids.add(payload.sid);
                    if (commit.memberSids.size && commit.appliedSids.size === commit.memberSids.size) {
                        const unchanged = recordsEqual(commit.records, room.records);
                        commit.phase = unchanged ? 'complete' : 'incomplete';
                        commit.error = unchanged ? null : 'Devices saved the previous commit, but the preview changed. Review and commit the new preview again.';
                        clearTimeout(commit.timer);
                    }
                    commitStatus(room);
                } else if (payload.reply === 'reject') {
                    failCommit(room, 'A device could not accept or save this board. Its original data is preserved; review and retry.');
                }
            }
        }).catch(() => { });
    }

    wss.on('connection', (ws, request) => {
        const params = new URL(request.url, 'http://localhost').searchParams;
        if (params.get('mode') === 'poker') {
            handlePokerConnection(ws, params);
            return;
        }
        if (params.get('mode') === 'files') {
            fileSharing.connect(ws, request);
            return;
        }
        const roomId = params.get('room');
        const collaborative = params.get('mode') === 'collaborate';
        const deviceSync = params.get('mode') === 'device';
        if (!roomId || roomId.length > 128) {
            ws.close(1008, 'Room ID required');
            return;
        }
        if (collaborative && !rooms.has(roomId) && params.get('host') !== '1') {
            send(ws, { _type: 'sync_error', fatal: true, message: 'This shared board is unavailable. Ask the host to start it again.' });
            ws.close(1008, 'Shared board unavailable');
            return;
        }
        if (!rooms.has(roomId)) rooms.set(roomId, { roomId, clients: new Map(), records: {}, collaborative, deviceSync,
            revision: 0, host: null });
        const room = rooms.get(roomId);
        if (!!room.collaborative !== collaborative || !!room.deviceSync !== deviceSync) {
            send(ws, { _type: 'sync_error', fatal: true, message: 'This room uses a different sharing mode.' });
            ws.close(1008, 'Room mode mismatch');
            return;
        }
        if (deviceSync && room.commit?.phase === 'applying') {
            send(ws, { _type: 'sync_error', fatal: true, message: 'A final commit is being saved. Join again after it completes.' });
            ws.close(1008, 'Final commit in progress');
            return;
        }
        if (deviceSync && room.commit?.phase === 'preparing') {
            failCommit(room, 'A device joined. Review the updated participants and commit again.');
        }
        room.clients.set(ws, null);
        ws.isAlive = true;
        ws.on('pong', () => ws.isAlive = true);

        ws.on('message', async raw => {
            let message;
            try { message = JSON.parse(raw.toString()); } catch {
                send(ws, { _type: 'sync_error', message: 'Invalid JSON message' });
                return;
            }
            if (!message || typeof message !== 'object') {
                send(ws, { _type: 'sync_error', message: 'Invalid message' });
                return;
            }
            if (message._type === 'request_state' && collaborative && !room.host) {
                if (params.get('host') !== '1' || !validRecords(message._sync?.records) || typeof message._sid !== 'string') {
                    send(ws, { _type: 'sync_error', fatal: true, message: 'The host must provide a valid board.' });
                    ws.close(1008, 'Invalid host board');
                    return;
                }
                room.host = message._sid;
                room.records = message._sync.records;
                syncPublish(roomId, { kind: 'sync-state', roomId, records: room.records, revision: room.revision,
                    collaborative: !!room.collaborative, deviceSync: !!room.deviceSync, host: room.host });
            }
            if (message._type === 'request_state' && collaborative && params.get('host') === '1'
                && ![...room.clients.values()].includes(room.host) && typeof message._sid === 'string') {
                room.host = message._sid;
                syncPublish(roomId, { kind: 'sync-state', roomId, records: room.records, revision: room.revision,
                    collaborative: !!room.collaborative, deviceSync: !!room.deviceSync, host: room.host });
            }
            if (typeof message.name === 'string') ws.displayName = message.name.trim().slice(0, 40) || 'Guest';
            if (message._type !== 'cursor' && typeof message._sid === 'string' && room.clients.get(ws) !== message._sid) {
                room.clients.set(ws, message._sid);
                broadcastPeers(room, roomId);
            }
            if (message._type === 'request_state') {
                if (deviceSync && message.deviceCommit !== 1) {
                    send(ws, { _type: 'sync_error', fatal: true, message: 'Update this device to use explicit final commits.' });
                    ws.close(1008, 'Device commit support required');
                    return;
                }
                send(ws, { _type: 'sync_capabilities', protocol: 2, collaborative: !!room.collaborative, deviceCommit: deviceSync ? 1 : undefined });
                send(ws, { _type: 'sync_state', _protocol: 2, initial: true, _revision: room.revision, _sync: { records: room.records } });
                room.clients.forEach((sid, client) => {
                    if (client !== ws && !collaborative) send(client, message);
                });
                if (!collaborative) syncPublish(roomId, { kind: 'forward', roomId, message, collaborative: !!room.collaborative, deviceSync: !!room.deviceSync });
                return;
            }
            if (deviceSync && message._type === 'device_commit_request') {
                if (['preparing', 'applying'].includes(room.commit?.phase)) {
                    send(ws, { _type: 'sync_error', message: 'A final commit is already in progress.' });
                    return;
                }
                let memberSids = [...room.clients.values()].filter(Boolean);
                if (cache.isRedis()) {
                    const hash = await cache.hgetall('sync:peers:' + roomId);
                    const fromHash = Object.keys(hash);
                    if (fromHash.length) memberSids = [...new Set([...memberSids, ...fromHash])];
                }
                if (memberSids.length < 2 || [...room.clients.values()].some(sid => !sid)) {
                    send(ws, { _type: 'sync_error', message: 'Connect at least two ready devices before committing.' });
                    return;
                }
                if (message.revision !== room.revision || !validRecords(message.records) || !recordsEqual(message.records, room.records)) {
                    send(ws, { _type: 'sync_error', message: 'The preview changed. Wait for sync, review it and commit again.' });
                    return;
                }
                const engine = createEngine({ actor: 'relay-review', records: room.records, diffChars });
                if (engine.materialize().conflicts.length) {
                    send(ws, { _type: 'sync_error', message: 'Resolve all conflicts before committing the final board.' });
                    return;
                }
                room.commit = { id: randomUUID(), phase: 'preparing', records: room.records,
                    members: new Set(room.clients.keys()), prepared: new Set(), applied: new Set(),
                    memberSids: new Set(memberSids), preparedSids: new Set(), appliedSids: new Set(), isOrigin: true };
                const commit = room.commit;
                commit.timer = setTimeout(() => failCommit(room, 'Some devices did not confirm the final commit. Reconnect them and retry.'), 15000);
                commit.timer.unref();
                commitStatus(room);
                commit.members.forEach(client => send(client, { _type: 'device_commit_prepare', id: commit.id,
                    records: commit.records, revision: room.revision }));
                syncPublish(roomId, {
                    kind: 'commit-payload', roomId,
                    message: { _type: 'device_commit_prepare', id: commit.id, records: commit.records, revision: room.revision },
                    commit: commitSnapshot(commit)
                });
                return;
            }
            if (deviceSync && ['device_commit_ready', 'device_commit_applied', 'device_commit_reject'].includes(message._type)) {
                const commit = room.commit;
                if (!commit || message.id !== commit.id || !commit.members.has(ws)) return;
                const sid = room.clients.get(ws);
                const sidComplete = set => cache.isRedis() && commit.memberSids
                    ? set.size === commit.memberSids.size
                    : null;
                if (message._type === 'device_commit_reject') {
                    failCommit(room, 'A device could not accept or save this board. Its original data is preserved; review and retry.');
                } else if (message._type === 'device_commit_ready' && commit.phase === 'preparing') {
                    commit.prepared.add(ws);
                    if (commit.preparedSids) commit.preparedSids.add(sid);
                    const readyDone = sidComplete(commit.preparedSids) ?? (commit.prepared.size === commit.members.size);
                    if (readyDone) {
                        commit.phase = 'applying';
                        commitStatus(room);
                        commit.members.forEach(client => send(client, { _type: 'device_commit_apply', id: commit.id,
                            records: commit.records }));
                        syncPublish(roomId, {
                            kind: 'commit-payload', roomId,
                            message: { _type: 'device_commit_apply', id: commit.id, records: commit.records },
                            commit: commitSnapshot(commit)
                        });
                    }
                } else if (message._type === 'device_commit_applied' && ['applying', 'incomplete'].includes(commit.phase)) {
                    commit.applied.add(ws);
                    if (commit.appliedSids) commit.appliedSids.add(sid);
                    const appliedDone = sidComplete(commit.appliedSids) ?? (commit.applied.size === commit.members.size);
                    if (appliedDone) {
                        const unchanged = recordsEqual(commit.records, room.records);
                        commit.phase = unchanged ? 'complete' : 'incomplete';
                        commit.error = unchanged ? null : 'Devices saved the previous commit, but the preview changed. Review and commit the new preview again.';
                        clearTimeout(commit.timer);
                    }
                    commitStatus(room);
                }
                if (cache.isRedis()) {
                    syncPublish(roomId, {
                        kind: 'commit-reply', roomId, commitId: commit.id,
                        reply: message._type === 'device_commit_ready' ? 'ready'
                            : message._type === 'device_commit_applied' ? 'applied' : 'reject',
                        sid
                    });
                }
                return;
            }
            if (message._type === 'presence' && collaborative) {
                ws.cardId = typeof message.cardId === 'string' ? message.cardId.slice(0, 128) : null;
                broadcastPeers(room, roomId);
                return;
            }
            if (message._type === 'cursor' && collaborative) {
                const id = room.clients.get(ws);
                const cursor = message.cursor;
                if (!id || (cursor !== null && (!cursor || typeof cursor.anchor !== 'string'
                    || cursor.anchor.length > 160 || !Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)
                    || cursor.x < 0 || cursor.x > 1 || cursor.y < 0 || cursor.y > 1))) {
                    send(ws, { _type: 'sync_error', message: 'Invalid cursor position' });
                    return;
                }
                room.clients.forEach((sid, client) => {
                    if (client !== ws) send(client, { _type: 'cursor', id, cursor });
                });
                syncPublish(roomId, { kind: 'cursor', roomId, id, cursor, collaborative: !!room.collaborative, deviceSync: !!room.deviceSync });
                return;
            }
            if (message._protocol === 2 && message._sync) {
                if (!validRecords(message._sync.records)) {
                    send(ws, { _type: 'sync_error', message: 'Invalid sync records' });
                    return;
                }
                const merged = mergeRecords(room.records, message._sync.records);
                if (deviceSync && !recordsEqual(merged, room.records)) {
                    if (room.commit?.phase === 'applying') {
                        send(ws, { _type: 'sync_error', message: 'Wait for the final commit to finish before changing the preview.' });
                        return;
                    }
                    failCommit(room, 'The preview changed during confirmation. Review and commit again.');
                    room.revision++;
                }
                room.records = merged;
                room.clients.forEach((sid, client) => send(client, {
                    _type: 'sync_state', _protocol: 2, _revision: room.revision, _sync: { records: room.records },
                    _ack: client === ws ? message._messageId : undefined
                }));
                syncPublish(roomId, { kind: 'sync-state', roomId, records: merged, revision: room.revision,
                    collaborative: !!room.collaborative, deviceSync: !!room.deviceSync, host: room.host || null });
                return;
            }
            if (message._cols || message._cards || message._scratch !== undefined) {
                room.clients.forEach((sid, client) => {
                    if (client !== ws) send(client, message);
                });
                syncPublish(roomId, { kind: 'forward', roomId, message, collaborative: !!room.collaborative, deviceSync: !!room.deviceSync });
            }
        });

        ws.on('error', () => ws.terminate());
        ws.on('close', () => {
            if (room.commit?.members.has(ws)) failCommit(room, 'A device disconnected. The final board is not confirmed on every device. Reconnect and retry.');
            room.clients.delete(ws);
            broadcastPeers(room, roomId);
            if (!room.clients.size && !room.collaborative && !room.deviceSync) {
                rooms.delete(roomId);
                if (cache.isRedis()) {
                    cache.del('sync:peers:' + roomId).catch(() => { });
                    syncPublish(roomId, { kind: 'room-deleted', roomId });
                }
            }
        });
    });

    const heartbeat = setInterval(() => {
        wss.clients.forEach(client => {
            if (!client.isAlive) return client.terminate();
            client.isAlive = false;
            client.ping();
        });
    }, 30000);
    heartbeat.unref();
    wss.on('close', () => {
        clearInterval(heartbeat);
        fileSharing.close();
        rooms.forEach(room => clearTimeout(room.commit?.timer));
        cache.close().catch(() => { });
    });
    return { server, wss, rooms, pokerRooms, cache };
}

if (require.main === module) {
    loadEnvFile();
    const { server } = createSyncServer();
    const port = process.env.PORT || 8080;
    server.listen(port, () => {
        console.log(`Sync server running on port ${port}`);
    });
}

module.exports = { createSyncServer, loadEnvFile };
