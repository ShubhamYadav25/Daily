const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const ICS = require('../src/core/ics');
const { createSyncServer } = require('../Backend/server');

const WINDOW = { from: new Date('2026-01-01T00:00:00Z'), to: new Date('2026-06-01T00:00:00Z') };

const SAMPLE = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'X-WR-CALNAME:Test Cal',
    'BEGIN:VEVENT',
    'UID:weekly-1@test',
    'SUMMARY:Team standup',
    'DTSTART;TZID=Asia/Kolkata:20260105T093000',
    'DTEND;TZID=Asia/Kolkata:20260105T100000',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6',
    'EXDATE;TZID=Asia/Kolkata:20260112T093000',
    'LOCATION:Room 1',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:weekly-1@test',
    'RECURRENCE-ID;TZID=Asia/Kolkata:20260119T093000',
    'SUMMARY:Team standup (moved)',
    'DTSTART;TZID=Asia/Kolkata:20260120T110000',
    'DTEND;TZID=Asia/Kolkata:20260120T120000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:utc-1@test',
    'SUMMARY:UTC call',
    'DTSTART:20260106T143000Z',
    'DTEND:20260106T150000Z',
    'RRULE:FREQ=DAILY;COUNT=3',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:allday@test',
    'SUMMARY:Holiday',
    'DTSTART;VALUE=DATE:20260126',
    'DTEND;VALUE=DATE:20260127',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:monthly@test',
    'SUMMARY:Payday review',
    'DTSTART:20260115T180000Z',
    'DTEND:20260115T190000Z',
    'RRULE:FREQ=MONTHLY;BYDAY=3TH;COUNT=3',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:cancelled@test',
    'SUMMARY:Cancelled thing',
    'DTSTART:20260110T100000Z',
    'STATUS:CANCELLED',
    'END:VEVENT',
    'END:VCALENDAR'
].join('\r\n');

test('ics parser unfolds lines, unescapes text and reads the calendar name', () => {
    const text = [
        'BEGIN:VCALENDAR',
        'X-WR-CALNAME:My Work Cal',
        'BEGIN:VEVENT',
        'UID:fold@test',
        'SUMMARY:Long title that was folded acr',
        ' oss two lines\\, with comma\\nand newline',
        'DTSTART:20260105T090000Z',
        'END:VEVENT',
        'END:VCALENDAR'
    ].join('\r\n');
    const parsed = ICS.parseIcs(text);
    assert.equal(parsed.calendarName, 'My Work Cal');
    assert.equal(parsed.events.length, 1);
    assert.equal(parsed.events[0].summary, 'Long title that was folded across two lines, with comma\nand newline');
});

test('ics expansion handles weekly BYDAY + EXDATE + exception override in a TZID zone', () => {
    const occ = ICS.expandIcsEvents(ICS.parseIcs(SAMPLE).events, WINDOW).filter(o => o.uid === 'weekly-1@test');
    assert.deepEqual(occ.map(o => o.title), [
        'Team standup', 'Team standup', 'Team standup', 'Team standup (moved)', 'Team standup'
    ]);
    // 09:30 Asia/Kolkata == 04:00 UTC, including after the exception moves it
    assert.equal(occ[0].start.toISOString(), '2026-01-05T04:00:00.000Z');
    assert.equal(occ[1].start.toISOString(), '2026-01-07T04:00:00.000Z');
    assert.equal(occ[2].start.toISOString(), '2026-01-14T04:00:00.000Z', 'Jan 12 excluded by EXDATE');
    assert.equal(occ[3].start.toISOString(), '2026-01-20T05:30:00.000Z', 'Jan 19 occurrence replaced by exception');
    assert.equal(occ[3].isException, true);
    assert.equal(occ[4].start.toISOString(), '2026-01-21T04:00:00.000Z');
});

test('ics expansion handles UTC daily COUNT, monthly ordinal BYDAY, all-day and cancelled', () => {
    const occ = ICS.expandIcsEvents(ICS.parseIcs(SAMPLE).events, WINDOW);
    const byUid = uid => occ.filter(o => o.uid === uid);
    assert.deepEqual(byUid('utc-1@test').map(o => o.start.toISOString()), [
        '2026-01-06T14:30:00.000Z', '2026-01-07T14:30:00.000Z', '2026-01-08T14:30:00.000Z'
    ]);
    assert.deepEqual(byUid('monthly@test').map(o => o.start.toISOString()), [
        '2026-01-15T18:00:00.000Z', '2026-02-19T18:00:00.000Z', '2026-03-19T18:00:00.000Z'
    ], '3rd Thursday of each month');
    const holidays = byUid('allday@test');
    assert.equal(holidays.length, 1);
    assert.equal(holidays[0].allDay, true);
    assert.equal(byUid('cancelled@test').length, 0);
});

test('ics mapping produces Daily-shaped events with stable external ids and Teams join links', () => {
    const text = [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT',
        'UID:teams-1@test',
        'SUMMARY:Sprint planning',
        'DTSTART:20260106T143000Z',
        'DTEND:20260106T150000Z',
        'URL:https://teams.microsoft.com/l/meetup-join/abc',
        'ATTENDEE;CN=One:https://example.com/one',
        'ATTENDEE;CN=Two:https://example.com/two',
        'END:VEVENT',
        'END:VCALENDAR'
    ].join('\r\n');
    let seq = 0;
    const source = { id: 'src9', label: 'Microsoft / Teams calendar (link)', color: '#6264a7' };
    const { events } = ICS.toDailyEvents(text, source, () => 'id-' + (++seq), WINDOW);
    assert.equal(events.length, 1);
    const ev = events[0];
    assert.equal(ev.externalId, 'ics:src9:teams-1@test:U' + Date.UTC(2026, 0, 6, 14, 30, 0));
    assert.equal(ev.category, 'Meeting');
    assert.equal(ev.color, '#6264a7');
    assert.equal(ev.source, 'Microsoft / Teams calendar (link)');
    assert.match(ev.notes, /Join: https:\/\/teams\.microsoft\.com\/l\/meetup-join\/abc/);
    assert.match(ev.date, /^\d{4}-\d{2}-\d{2}$/);
});

function call(port, method, urlPath, body) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: { 'Content-Type': 'application/json' } }, res => {
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => resolve({ status: res.statusCode, body: data }));
        });
        req.on('error', reject);
        if (body != null) req.write(body);
        req.end();
    });
}

test('calendar feed proxy only fetches allowlisted calendar hosts and re-validates redirects', async context => {
    const savedFetch = global.fetch;
    const calls = [];
    let redirectToEvil = false;
    global.fetch = async url => {
        calls.push(String(url));
        if (redirectToEvil) {
            return {
                status: 302, ok: false,
                headers: { get: name => (String(name).toLowerCase() === 'location' ? 'https://evil.example.com/steal.ics' : null) },
                body: null, text: async () => ''
            };
        }
        return {
            status: 200, ok: true,
            headers: { get: () => null },
            body: null, text: async () => SAMPLE
        };
    };
    const relay = createSyncServer();
    context.after(async () => {
        global.fetch = savedFetch;
        await new Promise(r => relay.wss.close(r));
        await new Promise(r => relay.server.close(r));
    });
    relay.server.listen(0, '127.0.0.1');
    await once(relay.server, 'listening');
    const port = relay.server.address().port;

    const ok = await call(port, 'POST', '/calendar-feed', JSON.stringify({ url: 'https://calendar.google.com/calendar/ical/abc/basic.ics' }));
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).ok, true);
    assert.match(JSON.parse(ok.body).ics, /BEGIN:VCALENDAR/);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /^https:\/\/calendar\.google\.com\//);

    const evil = await call(port, 'POST', '/calendar-feed', JSON.stringify({ url: 'https://evil.example.com/feed.ics' }));
    assert.equal(evil.status, 400);
    assert.equal(calls.length, 1, 'disallowed host must never be fetched');

    redirectToEvil = true;
    const redirected = await call(port, 'POST', '/calendar-feed', JSON.stringify({ url: 'https://outlook.live.com/owa/calendar/x/calendar.ics' }));
    assert.equal(redirected.status, 400);
    assert.ok(!calls.some(u => u.includes('evil.example.com')), 'redirect target must be re-validated before fetching');
});
