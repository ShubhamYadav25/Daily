const { createHmac, timingSafeEqual } = require('crypto');
const WebSocket = require('ws');
const { createCache } = require('./cache');

function list(value) {
    return (value || '').split(',').map(item => item.trim()).filter(Boolean);
}

function iceConfiguration() {
    const iceServers = list(process.env.FILE_SHARE_STUN_URL || 'stun:stun.l.google.com:19302').map(urls => ({ urls }));
    const urls = list(process.env.FILE_SHARE_TURN_URLS);
    const secret = process.env.FILE_SHARE_TURN_SECRET;
    const username = process.env.FILE_SHARE_TURN_USERNAME;
    const credential = process.env.FILE_SHARE_TURN_CREDENTIAL;
    if (urls.length && secret) {
        // coturn `use-auth-secret`: derive a short-lived credential per request.
        const derived = `${Math.floor(Date.now() / 1000) + 3600}:daily`;
        iceServers.push({
            urls, username: derived,
            credential: createHmac('sha1', secret).update(derived).digest('base64')
        });
    } else if (urls.length && username && credential) {
        // Managed providers (Metered, ExpressTURN, Xirsys, ...) issue static
        // credentials in their dashboard; no relay host of your own required.
        iceServers.push({ urls, username, credential });
    } else if (urls.length) {
        console.warn('FILE_SHARE_TURN_URLS is set but no TURN credentials were provided '
            + '(set FILE_SHARE_TURN_SECRET, or FILE_SHARE_TURN_USERNAME + FILE_SHARE_TURN_CREDENTIAL); TURN is disabled.');
    }
    // Hosted free tiers (e.g. Render) spin down after 15 minutes without inbound
    // traffic, so clients send a lightweight keepalive at this interval.
    return { iceServers, relayAvailable: urls.length > 0 && Boolean(secret || (username && credential)), keepalive: 60000 };
}

function createFileSharing(options) {
    const cache = (options && options.cache) || createCache({
        url: options && (options.redisUrl || options.redisURL),
        client: options && (options.redisClient || options.redis)
    });
    const rooms = new Map();
    const uuid = /^[a-f0-9-]{36}$/i;
    const secretPattern = /^[a-f0-9]{64}$/;
    const send = (ws, message) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    };
    const announceLocal = room => {
        const peers = [...room.peers.entries()].map(([id, ws]) => ({ id, name: ws.fileShareName }));
        room.peers.forEach(ws => send(ws, { type: 'peers', peers }));
    };
    // With Redis, the peer list is the local sockets merged with the
    // shared peer registry; publishing a 'peers' ping makes other
    // instances re-announce their merged view (without re-publishing).
    const announce = (room, publishOthers) => {
        if (!cache.isRedis() || !room.id) { announceLocal(room); return; }
        (async () => {
            const hash = await cache.hgetall('files:peers:' + room.id);
            const merged = new Map([...room.peers.entries()].map(([pid, ws]) => [pid, ws.fileShareName]));
            for (const [pid, name] of Object.entries(hash)) if (!merged.has(pid)) merged.set(pid, name);
            const peers = [...merged.entries()].map(([pid, name]) => ({ id: pid, name }));
            room.peers.forEach(ws => send(ws, { type: 'peers', peers }));
            if (publishOthers) await cache.publish('files:' + room.id, { kind: 'peers', roomId: room.id });
        })().catch(() => announceLocal(room));
    };
    const expire = () => {
        const now = Date.now();
        rooms.forEach((room, id) => {
            if (!room.peers.size && now - room.lastUsed > 24 * 60 * 60 * 1000) {
                rooms.delete(id);
                if (cache.isRedis()) cache.del('files:room:' + id, 'files:peers:' + id).catch(() => { });
            }
        });
    };
    const timer = setInterval(expire, 60000);
    timer.unref();

    let unsubscribe = null;
    if (cache.isRedis()) {
        cache.psubscribe('files:*', (payload, channel) => {
            const roomId = payload.roomId || channel.slice('files:'.length);
            const room = rooms.get(roomId);
            if (!room) return;
            if (payload.kind === 'signal') {
                const target = room.peers.get(payload.to);
                if (target) send(target, { type: 'signal', from: payload.from, signal: payload.signal });
            } else if (payload.kind === 'peers') {
                announce(room, false);
            }
        }).then(u => { unsubscribe = u; }).catch(() => { });
    }

    function joinRoom(ws, id, key, peer, query) {
        if (!rooms.has(id)) {
            if (rooms.size >= 200) {
                ws.close(1013, 'File-sharing room capacity reached');
                return null;
            }
            rooms.set(id, { id, key, peers: new Map(), lastUsed: Date.now() });
        }
        const room = rooms.get(id);
        if (!timingSafeEqual(Buffer.from(room.key), Buffer.from(key))) {
            ws.close(1008, 'Invalid invitation credentials');
            return null;
        }
        if (room.peers.has(peer) || room.peers.size >= 8) {
            ws.close(1008, room.peers.has(peer) ? 'This device is already connected in another tab' : 'Room is full (8 devices)');
            return null;
        }
        ws.fileShareName = (query.get('name') || 'Guest').trim().slice(0, 40) || 'Guest';
        room.peers.set(peer, ws);
        room.lastUsed = Date.now();
        let count = 0, windowStart = Date.now();
        ws.on('message', (raw, binary) => {
            if (Date.now() - windowStart > 10000) { count = 0; windowStart = Date.now(); }
            if (binary || raw.length > 64 * 1024 || ++count > 150) {
                ws.close(1008, 'Signaling limit exceeded');
                return;
            }
            let message;
            try { message = JSON.parse(raw.toString()); }
            catch { ws.close(1008, 'Invalid signaling JSON'); return; }
            if (message && message.type === 'ping') {
                send(ws, { type: 'pong' });
                return;
            }
            if (!message || message.type !== 'signal' || !uuid.test(message.to || '')
                || !message.signal || typeof message.signal !== 'object'
                || !['description', 'candidate'].includes(message.signal.kind)) {
                ws.close(1008, 'Invalid signaling message');
                return;
            }
            const target = room.peers.get(message.to);
            if (target) send(target, { type: 'signal', from: peer, signal: message.signal });
            else if (cache.isRedis()) {
                cache.hgetall('files:peers:' + id).then(hash => {
                    if (hash[message.to]) {
                        return cache.publish('files:' + id, { kind: 'signal', roomId: id, from: peer, to: message.to, signal: message.signal });
                    }
                    send(ws, { type: 'peer-unavailable', peer: message.to });
                    return null;
                }).catch(() => send(ws, { type: 'peer-unavailable', peer: message.to }));
            }
            else send(ws, { type: 'peer-unavailable', peer: message.to });
        });
        ws.on('close', () => {
            room.peers.delete(peer);
            room.lastUsed = Date.now();
            announce(room, false);
            if (cache.isRedis()) {
                (async () => {
                    await cache.hdel('files:peers:' + id, peer);
                    announce(room, true);
                })().catch(() => { });
            }
        });
        announce(room, false);
        if (cache.isRedis()) {
            (async () => {
                await cache.hset('files:peers:' + id, peer, ws.fileShareName, 86400);
                announce(room, true);
            })().catch(() => { });
        }
        return room;
    }

    function connect(ws, request) {
        const query = new URL(request.url, 'http://localhost').searchParams;
        const id = query.get('room'), key = query.get('key'), peer = query.get('peer');
        ws.isAlive = true;
        ws.on('pong', () => { ws.isAlive = true; });
        ws.on('error', error => {
            console.error('File-sharing signaling connection failed:', error.message);
            ws.terminate();
        });
        if (!uuid.test(id || '') || !uuid.test(peer || '') || !secretPattern.test(key || '')) {
            ws.close(1008, 'Invalid file-sharing invitation');
            return;
        }
        expire();
        if (!cache.isRedis()) { joinRoom(ws, id, key, peer, query); return; }
        // Redis mode: room key and peer registry are shared, so a room
        // opened on one instance is joinable (and signalable) from another.
        (async () => {
            const claimed = await cache.setNx('files:room:' + id, key, 86400);
            const storedKey = claimed ? key : await cache.get('files:room:' + id);
            if (!storedKey || String(storedKey).length !== key.length
                || !timingSafeEqual(Buffer.from(String(storedKey)), Buffer.from(key))) {
                ws.close(1008, 'Invalid invitation credentials');
                return;
            }
            const hash = await cache.hgetall('files:peers:' + id);
            if (hash[peer]) { ws.close(1008, 'This device is already connected in another tab'); return; }
            if (Object.keys(hash).length >= 8 && !(rooms.get(id) && rooms.get(id).peers.has(peer))) {
                ws.close(1008, 'Room is full (8 devices)');
                return;
            }
            joinRoom(ws, id, key, peer, query);
        })().catch(() => ws.close(1011, 'File-sharing unavailable'));
    }

    return {
        connect,
        close: () => {
            clearInterval(timer);
            if (unsubscribe) unsubscribe().catch(() => { });
        }
    };
}

module.exports = { createFileSharing, iceConfiguration };
