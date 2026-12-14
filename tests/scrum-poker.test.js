const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const WebSocket = require('../Backend/node_modules/ws');
const { createSyncServer } = require('../Backend/server');

async function pokerRelay(context) {
    const relay = createSyncServer();
    const clients = [];
    context.after(async () => {
        clients.forEach(connection => { try { connection.client.terminate(); } catch { } });
        await new Promise(resolve => relay.wss.close(resolve));
        await new Promise(resolve => relay.server.close(resolve));
    });
    relay.server.listen(0, '127.0.0.1');
    await once(relay.server, 'listening');
    const port = relay.server.address().port;

    async function connect(code, host) {
        const suffix = host ? '&host=1' : '';
        const client = new WebSocket(`ws://127.0.0.1:${port}/?mode=poker&room=${code}${suffix}`);
        const messages = [], waiters = [];
        client.on('message', raw => {
            const message = JSON.parse(raw.toString());
            const index = waiters.findIndex(waiter => waiter.predicate(message));
            if (index >= 0) waiters.splice(index, 1)[0].resolve(message);
            else messages.push(message);
        });
        const receive = (predicate, timeoutMs = 4000) => {
            const index = messages.findIndex(predicate);
            if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0]);
            return Promise.race([
                new Promise(resolve => waiters.push({ predicate, resolve })),
                new Promise((resolve, reject) => setTimeout(() => reject(new Error('timed out waiting for poker message')), timeoutMs))
            ]);
        };
        const send = message => client.send(JSON.stringify(message));
        const connection = { client, send, receive };
        clients.push(connection);
        return connection;
    }
    const stateFor = (connection, predicate = () => true) =>
        connection.receive(message => message.type === 'poker_state' && predicate(message));
    return { ...relay, connect, stateFor };
}

const participant = (state, id) => state.participants.find(p => p.id === id);

test('Scrum Poker rooms hide votes until the host reveals, and only the host controls the round', async context => {
    const relay = await pokerRelay(context);

    const host = await relay.connect('K7P2QX', true);
    await once(host.client, 'open');
    host.send({ type: 'join', id: 'host-1', name: 'Host', deckId: 'fibonacci' });
    const hostJoined = await relay.stateFor(host);
    assert.equal(hostJoined.code, 'K7P2QX');
    assert.equal(hostJoined.hostId, 'host-1');
    assert.equal(hostJoined.deckId, 'fibonacci');
    assert.equal(hostJoined.revealed, false);
    assert.deepEqual(hostJoined.participants.map(p => p.id), ['host-1']);

    const guest = await relay.connect('K7P2QX', false);
    await once(guest.client, 'open');
    guest.send({ type: 'join', id: 'guest-1', name: 'Guest' });
    const guestJoined = await relay.stateFor(guest);
    assert.equal(guestJoined.participants.length, 2);
    assert.equal(participant(guestJoined, 'guest-1').host, false);

    /* Host votes 5: the guest sees only that a vote exists, never the value. */
    host.send({ type: 'vote', value: '5' });
    const guestSeesVote = await relay.stateFor(guest, s => participant(s, 'host-1').voted);
    assert.equal(participant(guestSeesVote, 'host-1').vote, null);
    const hostSeesOwn = await relay.stateFor(host, s => participant(s, 'host-1').vote === '5');
    assert.equal(participant(hostSeesOwn, 'host-1').vote, '5');

    /* Values outside the deck are ignored. */
    guest.send({ type: 'vote', value: '999' });
    guest.send({ type: 'vote', value: '8' });
    const bothVoted = await relay.stateFor(guest, s => participant(s, 'guest-1').voted);
    assert.equal(participant(bothVoted, 'host-1').vote, null);
    /* The voter always sees their own vote, even before the reveal. */
    assert.equal(participant(bothVoted, 'guest-1').vote, '8');

    /* A guest cannot reveal, change the deck, or set the topic. */
    guest.send({ type: 'reveal' });
    guest.send({ type: 'deck', deckId: 'tshirt' });
    guest.send({ type: 'topic', topic: 'Guest hijack' });
    host.send({ type: 'vote', value: 'coffee' });
    const afterGuestControl = await relay.stateFor(host, s => participant(s, 'host-1').vote === 'coffee');
    assert.equal(afterGuestControl.revealed, false);
    assert.equal(afterGuestControl.deckId, 'fibonacci');
    assert.equal(afterGuestControl.topic, '');
    host.send({ type: 'vote', value: '5' });
    await relay.stateFor(host, s => participant(s, 'host-1').vote === '5');

    /* Host sets the story, then reveals: now everyone sees every vote. */
    host.send({ type: 'topic', topic: 'Login page redesign' });
    const topicSet = await relay.stateFor(guest, s => s.topic === 'Login page redesign');
    assert.equal(topicSet.topic, 'Login page redesign');

    host.send({ type: 'reveal' });
    const revealedForGuest = await relay.stateFor(guest, s => s.revealed);
    assert.equal(participant(revealedForGuest, 'host-1').vote, '5');
    assert.equal(participant(revealedForGuest, 'guest-1').vote, '8');

    /* Votes are locked while revealed; the host clears for the next story. */
    guest.send({ type: 'vote', value: '3' });
    host.send({ type: 'clear' });
    const cleared = await relay.stateFor(guest, s => !s.revealed && s.participants.every(p => !p.voted));
    assert.equal(cleared.participants.every(p => p.vote === null), true);

    /* Host deck change resets the round; guests can vote the new deck. */
    host.send({ type: 'deck', deckId: 'tshirt' });
    const newDeck = await relay.stateFor(guest, s => s.deckId === 'tshirt');
    assert.equal(newDeck.deckId, 'tshirt');
    guest.send({ type: 'vote', value: 'M' });
    const tshirtVote = await relay.stateFor(guest, s => participant(s, 'guest-1').vote === 'M');
    assert.equal(participant(tshirtVote, 'guest-1').vote, 'M');
});

test('Scrum Poker rejects unknown rooms and second hosts, and promotes a new host on disconnect', async context => {
    const relay = await pokerRelay(context);

    const stranger = await relay.connect('ZZZZ99', false);
    const rejected = await stranger.receive(message => message.type === 'poker_error');
    assert.equal(rejected.fatal, true);
    assert.match(rejected.message, /not open/i);
    await once(stranger.client, 'close');

    const host = await relay.connect('ROOM42', true);
    await once(host.client, 'open');
    host.send({ type: 'join', id: 'host-1', name: 'First host' });
    await relay.stateFor(host);

    const secondHost = await relay.connect('ROOM42', true);
    await once(secondHost.client, 'open');
    secondHost.send({ type: 'join', id: 'host-2', name: 'Second host' });
    const collision = await secondHost.receive(message => message.type === 'poker_error');
    assert.match(collision.message, /already in use/i);

    const guest = await relay.connect('ROOM42', false);
    await once(guest.client, 'open');
    guest.send({ type: 'join', id: 'guest-1', name: 'Guest' });
    await relay.stateFor(guest, s => s.participants.length === 2);

    host.client.close();
    const promoted = await relay.stateFor(guest, s => s.hostId === 'guest-1');
    assert.equal(promoted.hostId, 'guest-1');
    assert.equal(promoted.participants.length, 1);
    assert.equal(relay.pokerRooms.has('ROOM42'), true);

    guest.client.close();
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(relay.pokerRooms.has('ROOM42'), false, 'empty room is deleted');
});
