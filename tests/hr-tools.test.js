const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'hr-tools.js'), 'utf8');

function api() {
    const context = { window: {}, console, btoa, atob };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyHrTools;
}

function counter(prefix) {
    let n = 0;
    return () => prefix + (++n);
}

/* ── survey templates ────────────────────────────────────── */

test('built-in HR templates cover engagement, pulse, exit and onboarding', () => {
    const apiObj = api();
    const names = apiObj.BUILTIN_TEMPLATES.map(t => t.name);
    assert.equal(JSON.stringify(names), JSON.stringify([
        'Employee Engagement Survey',
        'Weekly Pulse Check',
        'Exit Interview',
        'Onboarding Feedback'
    ]));
    for (const tpl of apiObj.BUILTIN_TEMPLATES) {
        assert.equal(tpl.builtIn, true);
        assert.equal(apiObj.helpers.validateSurveyTemplate(tpl).length, 0, tpl.name);
        assert.ok(tpl.questions.length >= 4, tpl.name);
        assert.ok(tpl.questions.every(q => q.id && q.label && apiObj.helpers.QUESTION_TYPES[q.type]), tpl.name);
    }
});

test('createSurveyTemplate validates name, questions and options', () => {
    const h = api().helpers;
    const bad = h.createSurveyTemplate({ name: ' ', questions: [{ type: 'choice', label: 'Pick', options: [{ text: 'Only one' }] }] }, counter('id'));
    assert.ok(bad.errors.length >= 2);

    const good = h.createSurveyTemplate({
        name: 'Benefits check',
        questions: [
            { type: 'rating', label: 'Rate benefits', scaleMax: 5, minLabel: 'Poor', maxLabel: 'Great' },
            { type: 'choice', label: 'Pick a perk', options: [{ text: 'Gym' }, { text: '' }, { text: 'Learning budget' }] },
            { type: 'bogus', label: 'Free text' }
        ]
    }, counter('id'));
    assert.equal(good.errors.length, 0);
    assert.equal(good.template.questions[0].scaleMax, 5);
    assert.equal(good.template.questions[1].options.length, 2); // empty option dropped
    assert.equal(good.template.questions[2].type, 'text');       // unknown type coerced
    assert.ok(good.template.questions.every(q => q.id));
});

test('analysis computes rating average/distribution, NPS, choice, yes/no and texts', () => {
    const h = api().helpers;
    const tpl = h.createSurveyTemplate({
        name: 'T',
        questions: [
            { id: 'r', type: 'rating', label: 'Rate', scaleMax: 5 },
            { id: 'n', type: 'nps', label: 'Recommend?' },
            { id: 'c', type: 'choice', label: 'Pick', options: [{ id: 'a', text: 'Alpha' }, { id: 'b', text: 'Beta' }] },
            { id: 'm', type: 'multi', label: 'Many', options: [{ id: 'x', text: 'X' }, { id: 'y', text: 'Y' }] },
            { id: 'y', type: 'yesno', label: 'OK?' },
            { id: 't', type: 'longtext', label: 'Comments' }
        ]
    }, counter('id')).template;
    const responses = [
        { id: 'r1', answers: { r: 5, n: 10, c: 'a', m: ['x', 'y'], y: 'yes', t: ' great ' } },
        { id: 'r2', answers: { r: 3, n: 7, c: 'a', m: ['x'], y: 'no', t: '' } },
        { id: 'r3', answers: { r: 4, n: 2, c: 'b', y: 'yes', t: 'more snacks' } }
    ];
    const stats = h.analyzeSurveyResponses(tpl, responses);
    const byType = {};
    stats.forEach(s => { byType[s.questionId] = s; });
    assert.equal(byType.r.average, 4);
    assert.equal(byType.r.count, 3);
    assert.equal(byType.r.distribution.filter(d => d.value === 5)[0].count, 1);
    assert.equal(byType.n.npsScore, 0); // 1 promoter, 1 detractor of 3 -> 33.3-33.3 = 0
    assert.equal(byType.n.promoters, 1);
    assert.equal(byType.n.detractors, 1);
    assert.equal(byType.c.count, 3);
    assert.equal(byType.c.distribution[0].pct, 66.7);
    assert.equal(byType.m.count, 2);
    assert.equal(byType.m.distribution[0].count, 2);
    assert.equal(byType.y.yesPct, 66.7);
    assert.equal(JSON.stringify(byType.t.texts), JSON.stringify(['great', 'more snacks']));
});

test('survey CSV export quotes labels and resolves option text', () => {
    const h = api().helpers;
    const tpl = h.createSurveyTemplate({
        name: 'T',
        questions: [
            { id: 'c', type: 'choice', label: 'Pick, one', options: [{ id: 'a', text: 'Alpha, beta' }] },
            { id: 't', type: 'text', label: 'Why?' }
        ]
    }, counter('id')).template;
    const csv = h.surveyResponsesToCsv(tpl, { responses: [{ id: 'resp1', at: '2026-12-10T00:00:00.000Z', answers: { c: 'a', t: 'said "hi"' } }] });
    const lines = csv.split('\n');
    assert.equal(lines[0], 'response_code,submitted_at,"Pick, one",Why?');
    assert.equal(lines[1], 'resp1,2026-12-10T00:00:00.000Z,"Alpha, beta","said ""hi"""');
});

/* ── polls ───────────────────────────────────────────────── */

test('createPoll validates question and distinct options', () => {
    const h = api().helpers;
    assert.ok(h.createPoll('', ['a', 'b'], {}, counter('o')).errors.length);
    assert.ok(h.createPoll('Q?', ['only'], {}, counter('o')).errors.length);
    assert.ok(h.createPoll('Q?', ['same', 'Same', ' '], {}, counter('o')).errors.length);
    const made = h.createPoll('Best day?', ['Monday', 'Friday', 'monday'], { multiple: false }, counter('o'));
    assert.equal(made.errors.length, 0);
    assert.equal(made.poll.options.length, 2);
    assert.equal(made.poll.ballots, 0);
    assert.equal(made.poll.closed, false);
});

test('castVote is anonymous-ballot correct: first vote, change vote, closed and invalid', () => {
    const h = api().helpers;
    const made = h.createPoll('Lunch?', ['Pizza', 'Sushi'], {}, counter('o'));
    const poll = made.poll;
    const [pizza, sushi] = poll.options;

    const v1 = h.castVote(poll, [pizza.id], []);
    assert.equal(v1.error, null);
    assert.equal(v1.poll.options[0].votes, 1);
    assert.equal(v1.poll.ballots, 1);

    const changed = h.castVote(v1.poll, [sushi.id], [pizza.id]);
    assert.equal(changed.poll.options[0].votes, 0);
    assert.equal(changed.poll.options[1].votes, 1);
    assert.equal(changed.poll.ballots, 1); // changed, not a second ballot

    assert.ok(h.castVote(changed.poll, [], [sushi.id]).error);
    assert.ok(h.castVote(changed.poll, [pizza.id, sushi.id], []).error); // single-choice poll
    assert.ok(h.castVote(changed.poll, ['nope'], []).error);
    const closed = Object.assign({}, changed.poll, { closed: true });
    assert.ok(h.castVote(closed, [pizza.id], []).error);

    const res = h.pollResults(changed.poll);
    assert.equal(res.ballots, 1);
    assert.equal(res.results[1].pct, 100);
});

test('multi-choice polls allow several options per ballot', () => {
    const h = api().helpers;
    const poll = h.createPoll('Perks?', ['Gym', 'Remote', 'Learning'], { multiple: true }, counter('o')).poll;
    const voted = h.castVote(poll, [poll.options[0].id, poll.options[2].id], []);
    assert.equal(voted.error, null);
    assert.equal(voted.poll.ballots, 1);
    const res = h.pollResults(voted.poll);
    assert.equal(res.results[0].votes, 1);
    assert.equal(res.results[1].votes, 0);
    assert.equal(res.results[2].votes, 1);
});

test('poll share urls carry the poll id and api base; accents are stable per poll', () => {
    const h = api().helpers;
    assert.equal(
        h.buildPollShareUrl('http://localhost:8080', 'http://localhost:8080', 'poll-1'),
        'http://localhost:8080/src/tools/poll-share.html?poll=poll-1&server=http%3A%2F%2Flocalhost%3A8080');
    assert.equal(
        h.buildPollShareUrl('https://daily-six-sand.vercel.app/', '', 'a b'),
        'https://daily-six-sand.vercel.app/src/tools/poll-share.html?poll=a%20b');
    assert.equal(h.pollAccent('poll-1'), h.pollAccent('poll-1'));
    assert.ok(['#4f8ef7', '#a78bfa', '#3ecf8e', '#f7c35a', '#f76f6f', '#56c8d8'].includes(h.pollAccent('anything')));
});

test('survey share urls carry the run id and api base', () => {
    const h = api().helpers;
    assert.equal(
        h.buildSurveyShareUrl('http://localhost:8080', 'http://localhost:8080', 'run-1'),
        'http://localhost:8080/src/tools/survey-share.html?survey=run-1&server=http%3A%2F%2Flocalhost%3A8080');
    assert.equal(
        h.buildSurveyShareUrl('https://daily-six-sand.vercel.app/', '', 'run 2'),
        'https://daily-six-sand.vercel.app/src/tools/survey-share.html?survey=run%202');
});

test('poll codes round-trip through encode/decode', () => {
    const h = api().helpers;
    const poll = h.createPoll('Café meetup day?', ['Friday', 'Saturday'], {}, counter('o')).poll;
    const code = h.encodePollCode(poll);
    const back = h.decodePollCode(code);
    assert.equal(back.question, 'Café meetup day?');
    assert.equal(back.options.length, 2);
    assert.equal(h.decodePollCode('not-a-code!!'), null);
    assert.equal(h.decodePollCode(''), null);
});
