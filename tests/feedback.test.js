const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { createSyncServer, loadEnvFile } = require('../Backend/server');

function call(port, method, urlPath, body, headers = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers }, res => {
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
        });
        req.on('error', reject);
        if (body != null) req.write(body);
        req.end();
    });
}

test('feedback wake ping GET returns 200 (no 405) and POST validation still applies', async () => {
    const saved = { token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID, fileDb: process.env.FEEDBACK_FILE_DB };
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    process.env.FEEDBACK_FILE_DB = '0';
    const { server } = createSyncServer();
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const ping = await call(port, 'GET', '/feedback');
        assert.equal(ping.status, 200);
        const pingBody = JSON.parse(ping.body);
        assert.equal(pingBody.ok, true);
        assert.equal(pingBody.service, 'daily-feedback');
        assert.equal(pingBody.dbConfigured, false);
        assert.equal(pingBody.localFileDb, false);
        assert.equal(pingBody.telegramConfigured, false);
        assert.equal(ping.headers['access-control-allow-origin'], '*');
        assert.match(ping.headers['access-control-allow-methods'], /GET/);

        const options = await call(port, 'OPTIONS', '/feedback');
        assert.equal(options.status, 204);

        const invalid = await call(port, 'POST', '/feedback', '{not json');
        assert.equal(invalid.status, 400);

        const missing = await call(port, 'POST', '/feedback', JSON.stringify({ title: 'Only title' }));
        assert.equal(missing.status, 400);

        const unconfigured = await call(port, 'POST', '/feedback', JSON.stringify({ title: 'Hello', body: 'World' }));
        assert.equal(unconfigured.status, 503);

        const put = await call(port, 'PUT', '/feedback', '{}');
        assert.equal(put.status, 405);
    } finally {
        server.close();
        if (saved.token !== undefined) process.env.TELEGRAM_BOT_TOKEN = saved.token;
        if (saved.chat !== undefined) process.env.TELEGRAM_CHAT_ID = saved.chat;
        if (saved.fileDb !== undefined) process.env.FEEDBACK_FILE_DB = saved.fileDb; else delete process.env.FEEDBACK_FILE_DB;
    }
});

test('feedback is stored in the database when Telegram is not configured', async () => {
    const saved = {
        token: process.env.TELEGRAM_BOT_TOKEN,
        chat: process.env.TELEGRAM_CHAT_ID,
        admin: process.env.SURVEY_ADMIN_TOKEN,
        fileDb: process.env.FEEDBACK_FILE_DB
    };
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    process.env.SURVEY_ADMIN_TOKEN = 'test-admin-token';
    process.env.FEEDBACK_FILE_DB = '0';
    const rows = [];
    let seq = 0;
    const fakePool = {
        async query(sql, params = []) {
            const s = sql.replace(/\s+/g, ' ').trim();
            if (s.startsWith('CREATE')) return { rows: [] };
            if (s.startsWith('INSERT INTO feedback_messages')) {
                rows.push({
                    id: 'fb-' + (++seq), title: params[0], body: params[1], name: params[2],
                    email: params[3], rating: params[4], view: params[5],
                    created_at: '2026-12-14T00:00:00Z'
                });
                return { rows: [] };
            }
            if (s.includes('FROM feedback_messages')) return { rows: [...rows].reverse() };
            return { rows: [] };
        }
    };
    const { server } = createSyncServer({ surveyPool: fakePool });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const posted = await call(port, 'POST', '/feedback', JSON.stringify({
            title: 'Board is slow', body: 'Dragging cards lags', rating: 4, name: 'Tester', view: 'board'
        }));
        assert.equal(posted.status, 200);
        assert.equal(JSON.parse(posted.body).ok, true);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].title, 'Board is slow');
        assert.equal(rows[0].rating, 4);

        const pingDb = await call(port, 'GET', '/feedback');
        assert.equal(JSON.parse(pingDb.body).dbConfigured, true);

        const denied = await call(port, 'GET', '/feedback/list');
        assert.equal(denied.status, 401);
        const listed = await call(port, 'GET', '/feedback/list', null, { 'x-admin-token': 'test-admin-token' });
        assert.equal(listed.status, 200);
        const messages = JSON.parse(listed.body).messages;
        assert.equal(messages.length, 1);
        assert.equal(messages[0].title, 'Board is slow');
    } finally {
        server.close();
        if (saved.token !== undefined) process.env.TELEGRAM_BOT_TOKEN = saved.token; else delete process.env.TELEGRAM_BOT_TOKEN;
        if (saved.chat !== undefined) process.env.TELEGRAM_CHAT_ID = saved.chat; else delete process.env.TELEGRAM_CHAT_ID;
        if (saved.admin !== undefined) process.env.SURVEY_ADMIN_TOKEN = saved.admin; else delete process.env.SURVEY_ADMIN_TOKEN;
        if (saved.fileDb !== undefined) process.env.FEEDBACK_FILE_DB = saved.fileDb; else delete process.env.FEEDBACK_FILE_DB;
    }
});

test('feedback rate limit buckets by forwarded client IP, not the shared proxy', async () => {
    const saved = { token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID, fileDb: process.env.FEEDBACK_FILE_DB };
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    process.env.FEEDBACK_FILE_DB = '0';
    const fakePool = {
        async query(sql) {
            const s = sql.replace(/\s+/g, ' ').trim();
            if (s.startsWith('CREATE') || s.startsWith('INSERT')) return { rows: [] };
            return { rows: [] };
        }
    };
    const { server } = createSyncServer({ surveyPool: fakePool });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const payload = JSON.stringify({ title: 'Rate limit probe', body: 'checking buckets' });
        for (let i = 0; i < 10; i++) {
            const res = await call(port, 'POST', '/feedback', payload, { 'x-forwarded-for': '203.0.113.7' });
            assert.equal(res.status, 200, 'submission ' + (i + 1) + ' for first client');
        }
        const eleventh = await call(port, 'POST', '/feedback', payload, { 'x-forwarded-for': '203.0.113.7' });
        assert.equal(eleventh.status, 429);
        const otherClient = await call(port, 'POST', '/feedback', payload, { 'x-forwarded-for': '203.0.113.7, 198.51.100.9' });
        assert.equal(otherClient.status, 200, 'bucket keys on the last forwarded hop, not a spoofed first entry');
    } finally {
        server.close();
        if (saved.token !== undefined) process.env.TELEGRAM_BOT_TOKEN = saved.token; else delete process.env.TELEGRAM_BOT_TOKEN;
        if (saved.chat !== undefined) process.env.TELEGRAM_CHAT_ID = saved.chat; else delete process.env.TELEGRAM_CHAT_ID;
        if (saved.fileDb !== undefined) process.env.FEEDBACK_FILE_DB = saved.fileDb; else delete process.env.FEEDBACK_FILE_DB;
    }
});

test('feedback is stored in the local JSON database when Postgres is unavailable', async () => {
    const saved = {
        token: process.env.TELEGRAM_BOT_TOKEN,
        chat: process.env.TELEGRAM_CHAT_ID,
        admin: process.env.SURVEY_ADMIN_TOKEN,
        fileDb: process.env.FEEDBACK_FILE_DB
    };
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    process.env.SURVEY_ADMIN_TOKEN = 'test-admin-token';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-feedback-'));
    const dbFile = path.join(dir, 'feedback.json');
    process.env.FEEDBACK_FILE_DB = dbFile;
    const { server } = createSyncServer();
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const posted = await call(port, 'POST', '/feedback', JSON.stringify({
            title: 'Local storage works', body: 'Saved without Postgres', rating: 5, view: 'home'
        }));
        assert.equal(posted.status, 200);
        assert.equal(JSON.parse(posted.body).ok, true);

        const stored = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
        assert.equal(stored.length, 1);
        assert.equal(stored[0].title, 'Local storage works');
        assert.equal(stored[0].rating, 5);
        assert.ok(stored[0].id);
        assert.ok(stored[0].ip_hash);

        const listed = await call(port, 'GET', '/feedback/list', null, { 'x-admin-token': 'test-admin-token' });
        assert.equal(listed.status, 200);
        assert.equal(JSON.parse(listed.body).messages[0].title, 'Local storage works');
    } finally {
        server.close();
        if (saved.token !== undefined) process.env.TELEGRAM_BOT_TOKEN = saved.token; else delete process.env.TELEGRAM_BOT_TOKEN;
        if (saved.chat !== undefined) process.env.TELEGRAM_CHAT_ID = saved.chat; else delete process.env.TELEGRAM_CHAT_ID;
        if (saved.admin !== undefined) process.env.SURVEY_ADMIN_TOKEN = saved.admin; else delete process.env.SURVEY_ADMIN_TOKEN;
        if (saved.fileDb !== undefined) process.env.FEEDBACK_FILE_DB = saved.fileDb; else delete process.env.FEEDBACK_FILE_DB;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('server launcher loads Backend/.env without overriding real environment values', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-env-'));
    const file = path.join(dir, '.env');
    fs.writeFileSync(file, [
        '# comment',
        'DAILY_TEST_ENV_FROM_FILE=hello',
        'DAILY_TEST_ENV_QUOTED="quoted value"',
        'export DAILY_TEST_ENV_EXPORTED=exported',
        'DAILY_TEST_ENV_PRESET=from-file'
    ].join('\n'));
    const keys = ['DAILY_TEST_ENV_FROM_FILE', 'DAILY_TEST_ENV_QUOTED', 'DAILY_TEST_ENV_EXPORTED', 'DAILY_TEST_ENV_PRESET'];
    const saved = {};
    keys.forEach(key => { saved[key] = process.env[key]; delete process.env[key]; });
    process.env.DAILY_TEST_ENV_PRESET = 'from-env';
    try {
        loadEnvFile(file);
        assert.equal(process.env.DAILY_TEST_ENV_FROM_FILE, 'hello');
        assert.equal(process.env.DAILY_TEST_ENV_QUOTED, 'quoted value');
        assert.equal(process.env.DAILY_TEST_ENV_EXPORTED, 'exported');
        assert.equal(process.env.DAILY_TEST_ENV_PRESET, 'from-env');
    } finally {
        keys.forEach(key => { if (saved[key] !== undefined) process.env[key] = saved[key]; else delete process.env[key]; });
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('feedback is delivered to Telegram when configured (and long bodies stay under the Telegram limit)', async () => {
    const saved = {
        token: process.env.TELEGRAM_BOT_TOKEN,
        chat: process.env.TELEGRAM_CHAT_ID,
        fileDb: process.env.FEEDBACK_FILE_DB,
        fetch: global.fetch
    };
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.TELEGRAM_CHAT_ID = '-100123456';
    process.env.FEEDBACK_FILE_DB = '0';
    const calls = [];
    global.fetch = async (url, options) => {
        calls.push({ url, options });
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };
    const rows = [];
    const fakePool = {
        async query(sql, params = []) {
            const s = sql.replace(/\s+/g, ' ').trim();
            if (s.startsWith('INSERT INTO feedback_messages')) {
                rows.push({ title: params[0], body: params[1], rating: params[4] });
                return { rows: [] };
            }
            return { rows: [] };
        }
    };
    const { server } = createSyncServer({ surveyPool: fakePool });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const posted = await call(port, 'POST', '/feedback', JSON.stringify({
            title: 'T'.repeat(200), body: 'B'.repeat(4000), rating: 5, view: 'board'
        }));
        assert.equal(posted.status, 200);
        const postedBody = JSON.parse(posted.body);
        assert.equal(postedBody.ok, true);
        assert.equal(postedBody.stored, true);
        assert.equal(postedBody.sent, true);
        assert.equal(rows.length, 1);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].url, 'https://api.telegram.org/bottest-bot-token/sendMessage');
        assert.equal(calls[0].options.method, 'POST');
        assert.ok(calls[0].options.signal, 'Telegram request has an abort timeout');
        const tgBody = JSON.parse(calls[0].options.body);
        assert.equal(tgBody.chat_id, '-100123456');
        assert.ok(tgBody.text.includes('Title: ' + 'T'.repeat(200)));
        assert.ok(tgBody.text.length <= 4096, 'Telegram message must be <= 4096 chars, got ' + tgBody.text.length);
        const ping = await call(port, 'GET', '/feedback');
        assert.equal(JSON.parse(ping.body).telegramConfigured, true);
    } finally {
        server.close();
        global.fetch = saved.fetch;
        if (saved.token !== undefined) process.env.TELEGRAM_BOT_TOKEN = saved.token; else delete process.env.TELEGRAM_BOT_TOKEN;
        if (saved.chat !== undefined) process.env.TELEGRAM_CHAT_ID = saved.chat; else delete process.env.TELEGRAM_CHAT_ID;
        if (saved.fileDb !== undefined) process.env.FEEDBACK_FILE_DB = saved.fileDb; else delete process.env.FEEDBACK_FILE_DB;
    }
});

test('frontend wake ping targets the relay root, not the POST-only feedback path', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(source.includes("fetch(origin + '/', { cache: 'no-store', mode: 'no-cors' })"));
    assert.equal(source.includes("fetch(origin + '/feedback'"), false);
});
