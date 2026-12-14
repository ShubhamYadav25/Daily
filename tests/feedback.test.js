const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createSyncServer } = require('../Backend/server');

function call(port, method, urlPath, body) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: urlPath, method }, res => {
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
    const saved = { token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID };
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    const { server } = createSyncServer();
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const ping = await call(port, 'GET', '/feedback');
        assert.equal(ping.status, 200);
        assert.deepEqual(JSON.parse(ping.body), { ok: true, service: 'daily-feedback' });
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
    }
});

test('frontend wake ping targets the relay root, not the POST-only feedback path', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(source.includes("fetch(origin + '/', { cache: 'no-store', mode: 'no-cors' })"));
    assert.equal(source.includes("fetch(origin + '/feedback'"), false);
});
