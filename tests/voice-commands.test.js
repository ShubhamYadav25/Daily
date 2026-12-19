const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'voice-commands.js'), 'utf8');

function api() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyVoiceCommands;
}

const COLS = [
    { id: 'TODO', label: 'Todo' },
    { id: 'INPROG', label: 'In Progress' },
    { id: 'DISCUSS', label: 'Discussion' },
    { id: 'DONE', label: 'Done' },
    { id: 'REVIEW', label: 'Review' }
];

const CARDS = {
    TODO: [
        { id: 'a', task: 'Fix login bug' },
        { id: 'b', task: 'Fix login page' },
        { id: 'c', task: 'Buy milk' }
    ],
    INPROG: [{ id: 'd', task: 'Write report' }],
    DISCUSS: [],
    DONE: [],
    REVIEW: []
};

/* Mirrors APP_FEATURES in index.html — every feature must be openable by voice. */
const FEATURES = [
    { id: 'card', label: 'New card' },
    { id: 'column', label: 'New column' },
    { id: 'search', label: 'Search' },
    { id: 'scratch', label: 'Scratch Pad' },
    { id: 'drawing', label: 'Drawing Board' },
    { id: 'ai', label: 'AI Assistants' },
    { id: 'ocr', label: 'Scanner' },
    { id: 'diff', label: 'Diff Checker' },
    { id: 'base64', label: 'Converter' },
    { id: 'pdf', label: 'PDF Editor' },
    { id: 'image', label: 'Image Editor' },
    { id: 'color', label: 'Color Tools' },
    { id: 'typo', label: 'Typography Tools' },
    { id: 'layout', label: 'Layout & Spacing' },
    { id: 'effects', label: 'Visual Effects' },
    { id: 'assets', label: 'Assets & Images' },
    { id: 'designsystem', label: 'Design System' },
    { id: 'files', label: 'File Sharing' },
    { id: 'diagrams', label: 'Diagrams' },
    { id: 'json', label: 'JSON Prettifier' },
    { id: 'xml', label: 'XML Formatter' },
    { id: 'yaml', label: 'YAML ↔ JSON' },
    { id: 'regex', label: 'Regex Tester' },
    { id: 'sql', label: 'SQL Formatter' },
    { id: 'api', label: 'API Request Tester' },
    { id: 'encoding', label: 'Encoding & Security' },
    { id: 'fakedata', label: 'Fake Test Data Generator' },
    { id: 'devtoolkit', label: 'Developer Toolkit' },
    { id: 'team', label: 'Team Activity & Retrospective' },
    { id: 'case', label: 'Case & String Utilities' },
    { id: 'calendar', label: 'Calendar & Time Machine' },
    { id: 'history', label: 'Time Machine' },
    { id: 'sync', label: 'Device Sync' },
    { id: 'collaborate', label: 'Collaborate' },
    { id: 'conflicts', label: 'Review sync conflicts' },
    { id: 'ages', label: 'Refresh Ages' },
    { id: 'theme', label: 'Toggle light / dark mode' },
    { id: 'notifications', label: 'Enable Notifications' },
    { id: 'import', label: 'Import JSON' },
    { id: 'export', label: 'Export JSON' },
    { id: 'install', label: 'Install App' },
    { id: 'tools', label: 'Tools menu' },
    { id: 'tour', label: 'Replay Tour' },
    { id: 'shortcuts', label: 'Shortcuts' },
    { id: 'hr-survey', label: 'HR Survey Builder' },
    { id: 'hr-poll', label: 'Anonymous Polls' }
];

function parse(text, extra) {
    return api().parseVoiceCommand(text, Object.assign({ cols: COLS, cards: CARDS, features: FEATURES }, extra || {}));
}

/* ── move card ───────────────────────────────────────────── */

test('move <card name> to done', () => {
    const r = parse('move Fix login bug to done');
    assert.equal(r.type, 'move-card');
    assert.equal(r.cardId, 'a');
    assert.equal(r.fromCol, 'TODO');
    assert.equal(r.toCol, 'DONE');
});

test('move this card to done uses the open card', () => {
    const r = parse('move this card to done', { openCard: { id: 'd', task: 'Write report' }, openCardCol: 'INPROG' });
    assert.equal(r.type, 'move-card');
    assert.equal(r.cardId, 'd');
    assert.equal(r.toCol, 'DONE');
});

test('move card to done without an open card asks which card', () => {
    const r = parse('move card to done');
    assert.equal(r.type, 'clarify');
    assert.equal(r.toCol, 'DONE');
});

test('column aliases: doing -> In Progress, completed -> Done', () => {
    assert.equal(parse('move Buy milk to doing').toCol, 'INPROG');
    assert.equal(parse('mark Buy milk as completed').toCol, 'DONE');
});

test('custom column matches by label', () => {
    assert.equal(parse('move Buy milk to review').toCol, 'REVIEW');
});

test('ambiguous card names are not guessed', () => {
    const r = parse('move Fix login to done');
    assert.equal(r.type, 'ambiguous');
    assert.equal(r.matches.length, 2);
    assert.equal(r.toCol, 'DONE');
    assert.match(r.message, /\(Todo\)/); // column shown so identical titles can be told apart
});

test('unknown card / unknown column are reported, not executed', () => {
    assert.equal(parse('move No such thing to done').type, 'not-found');
    const col = parse('move Buy milk to nowhere');
    assert.equal(col.type, 'not-found');
    assert.match(col.message, /No column/);
});

/* ── fuzzy: first words / partial / typos / mis-heard ────── */

test('speaking only the first words still finds the card', () => {
    /* unique first-words */
    const r = parse('move write rep to done');
    assert.equal(r.type, 'move-card');
    assert.equal(r.cardId, 'd');

    const o = parse('open write rep');
    assert.equal(o.type, 'open-card');
    assert.equal(o.cardId, 'd');

    /* first words shared by two cards -> ambiguous, not a guess */
    const amb = parse('open fix log');
    assert.equal(amb.type, 'ambiguous');
    assert.equal(amb.action, 'open-card');
    assert.equal(JSON.stringify(amb.matches.map(m => m.cardId).sort()), JSON.stringify(['a', 'b'])); // vm-realm arrays: compare JSON

    /* one distinguishing word is enough */
    const one = parse('open bug');
    assert.equal(one.type, 'open-card');
    assert.equal(one.cardId, 'a');
});

test('typos and speech mis-hearings still match the intended card/column', () => {
    assert.equal(parse('move fix lojgin bug to done').cardId, 'a');   // extra letter
    assert.equal(parse('move fix logn bug to done').cardId, 'a');    // missing letter
    assert.equal(parse('move buy milk to dun').toCol, 'DONE');       // sounds-like column
    assert.equal(parse('move buy milk to inprog').toCol, 'INPROG');  // column id spoken
});

test('initials spoken as one word open the card', () => {
    const r = parse('open flb');
    assert.equal(r.type, 'open-card');
    assert.equal(r.cardId, 'a');
});

test('exact full name beats a similar card (no false ambiguity)', () => {
    const r = parse('open Fix login bug');
    assert.equal(r.type, 'open-card');
    assert.equal(r.cardId, 'a');
    assert.ok(r.score >= 95);
});

test('token matcher primitives', () => {
    const v = api();
    assert.equal(v.tokenMatchScore('login', 'login'), 1);
    assert.ok(v.tokenMatchScore('log', 'login') >= 0.8);       // spoken prefix
    assert.ok(v.tokenMatchScore('jason', 'json') >= 0.7);      // mis-heard
    assert.ok(v.tokenMatchScore('formater', 'formatter') >= 0.7);
    assert.ok(v.tokenMatchScore('dun', 'done') >= 0.5);        // sounds alike
    assert.equal(v.tokenMatchScore('bug', 'page'), 0);
    assert.equal(v.tokenMatchScore('in', 'is'), 0);            // short words stay strict
});

/* ── create card ─────────────────────────────────────────── */

test('create card <title> and add <title> to <column>', () => {
    const a = parse('create card Buy milk');
    assert.equal(a.type, 'create-card');
    assert.equal(a.title, 'Buy milk');
    assert.equal(a.colId, null);

    const b = parse('add this hubham line');
    assert.equal(b.type, 'create-card');
    assert.equal(b.title, 'this hubham line');

    const c = parse('create card Buy milk to Done');
    assert.equal(c.title, 'Buy milk');
    assert.equal(c.colId, 'DONE');
});

test('bare "create card" opens the new-card dialog (empty title)', () => {
    const r = parse('create card');
    assert.equal(r.type, 'create-card');
    assert.equal(r.title, '');
    assert.equal(parse('open new card').type, 'create-card');
});

test('a title containing "to" is kept when the suffix is no column', () => {
    const r = parse('create card Fix login to work');
    assert.equal(r.title, 'Fix login to work');
    assert.equal(r.colId, null);
});

/* ── open card ───────────────────────────────────────────── */

test('open card <name> and open this card', () => {
    const r = parse('open card Buy milk');
    assert.equal(r.type, 'open-card');
    assert.equal(r.cardId, 'c');

    const t = parse('open card this', { openCard: { id: 'a', task: 'Fix login bug' }, openCardCol: 'TODO' });
    assert.equal(t.type, 'open-card');
    assert.equal(t.cardId, 'a');
});

/* ── open a tool: every feature, spoken loosely ──────────── */

test('every feature opens by its spoken label', () => {
    for (const f of FEATURES) {
        const r = parse('open ' + f.label);
        if (f.id === 'card') {
            assert.equal(r.type, 'create-card', f.label); // "New card" -> dialog, by design
            continue;
        }
        assert.equal(r.type, 'open-feature', `${f.label} -> ${JSON.stringify(r)}`);
        assert.equal(r.feature, f.id, `${f.label} -> ${JSON.stringify(r)}`);
    }
});

test('loose spoken names and typos still open the right tool', () => {
    assert.equal(parse('open json formatter').feature, 'json');
    assert.equal(parse('open JSON').feature, 'json');
    assert.equal(parse('open json formater').feature, 'json');     // typo
    assert.equal(parse('open jason formatter').feature, 'json');   // mis-heard by recogniser
    assert.equal(parse('open XML formatter').feature, 'xml');
    assert.equal(parse('open scratchpad').feature, 'scratch');
    assert.equal(parse('open dev toolkit').feature, 'devtoolkit');
    assert.equal(parse('open dev').feature, 'devtoolkit');         // first word only
    assert.equal(parse('open image editor').feature, 'image');
    assert.equal(parse('open imag editor').feature, 'image');      // typo
    assert.equal(parse('open pdf').feature, 'pdf');
    assert.equal(parse('open converter').feature, 'base64');
    assert.equal(parse('open time machine').feature, 'history');
    assert.equal(parse('open dark mode').feature, 'theme');
    assert.equal(parse('open export json').feature, 'export');
    assert.equal(parse('open import board').feature, 'import');
    assert.equal(parse('open calendar').feature, 'calendar');
    assert.equal(parse('show the developer toolkit').feature, 'devtoolkit');
    assert.equal(parse('launch image editor').feature, 'image');
    assert.equal(parse('json formatter').feature, 'json');         // bare, no verb
    assert.equal(parse('open survey builder').feature, 'hr-survey');
    assert.equal(parse('open anonymous poll').feature, 'hr-poll');
});

test('hinglish verbs, fillers and phonetic variants open features', () => {
    assert.equal(parse('open scanner').feature, 'ocr');
    assert.equal(parse('scanner kholo').feature, 'ocr');              // verb-last Hinglish
    assert.equal(parse('please open the barcode scanner').feature, 'ocr');
    assert.equal(parse('hey daily scanner kholo please').feature, 'ocr');
    assert.equal(parse('arre yaar pdf khol do').feature, 'pdf');      // filler + verb-last
    assert.equal(parse('open foto editor').feature, 'image');         // ph/f mis-hearing
    assert.equal(parse('scan or').feature, 'ocr');                    // recogniser word split
    assert.equal(parse('open qr').feature, 'ocr');
    assert.equal(parse('chalao splitwise').feature, 'personal-split');
});

test('keyword inside a longer sentence opens the best-matching feature', () => {
    assert.equal(parse('json wala kholo').feature, 'json');
    assert.equal(parse('mujhe json tool chahiye').feature, 'json');
    assert.equal(parse('open json formatter and make it pretty').feature, 'json');
    assert.equal(parse('scanner ke baare mein kuch dikhao').feature, 'ocr');
    assert.equal(parse('kuch aur batao units ke baare mein').feature, 'personal-units');
    assert.equal(parse('arre yaar ye pdf wala khol ke dikhao').feature, 'pdf');
});

test('first matching word wins, then the next word (differ json -> diff checker)', () => {
    assert.equal(parse('differ').feature, 'diff');
    assert.equal(parse('open differ').feature, 'diff');
    assert.equal(parse('differ json').feature, 'diff');   // first word matches Diff, so it wins
    assert.equal(parse('json differ').feature, 'json');   // first word matches JSON, so it wins
    assert.equal(parse('differ checker').feature, 'diff');
    assert.equal(parse('open write rep').type, 'open-card'); // card names are not hijacked
});

test('one spoken word opens the matching tab inside a feature', () => {
    const SUBS = [
        { parent: 'ocr', tab: 'barcode', label: 'Barcode Scanner', keywords: 'barcode scan ean upc code128 camera' },
        { parent: 'ocr', tab: 'qr', label: 'QR Code Scanner', keywords: 'qr scan camera decode' },
        { parent: 'encoding', tab: 'encode', label: 'Encode / Decode', keywords: 'base64 url html entities encode decode' },
        { parent: 'base64', tab: 'files', label: 'Base64 to File Converter', keywords: 'base64 decode file image pdf download' },
        { parent: 'base64', tab: 'zpl', label: 'ZPL Label Preview', keywords: 'zpl label render preview printer' },
        { parent: 'devtoolkit', tab: 'cron', label: 'Cron Parser & Next Runs', keywords: 'cron schedule next runs expression' }
    ];
    const at = { subfeatures: SUBS };
    const bc = parse('barcode', at);
    assert.equal(bc.type, 'open-feature');
    assert.equal(bc.feature, 'ocr');
    assert.equal(bc.subfeature && bc.subfeature.tab, 'barcode');
    assert.equal(parse('open barcode', at).subfeature.tab, 'barcode');
    assert.equal(parse('barecode', at).subfeature.tab, 'barcode'); // mis-heard
    const zpl = parse('zpl', at);
    assert.equal(zpl.feature, 'base64');
    assert.equal(zpl.subfeature && zpl.subfeature.tab, 'zpl');
    assert.equal(parse('open zpl', at).subfeature.tab, 'zpl');
    assert.equal(parse('zpl json', at).subfeature.tab, 'zpl'); // first word wins
    assert.equal(parse('cron', at).subfeature.tab, 'cron');
    assert.equal(parse('cron', at).feature, 'devtoolkit');
    const b64 = parse('base64', at);
    assert.equal(b64.feature, 'base64');
    assert.ok(!b64.subfeature, 'bare "base64" opens the Base64 feature itself, not a nested tab');
    assert.equal(parse('json zpl', at).feature, 'json'); // first-word top-level feature wins
});

test('bare generic tool words ask which tool instead of guessing', () => {
    const fmt = parse('open formatter');
    assert.equal(fmt.type, 'ambiguous');
    assert.equal(fmt.action, 'open-feature');
    const ids = fmt.matches.map(m => m.featureId);
    assert.ok(ids.includes('json') && ids.includes('xml') && ids.includes('sql'), JSON.stringify(ids));

    const ed = parse('open editor');
    assert.equal(ed.type, 'ambiguous');
    const edIds = ed.matches.map(m => m.featureId);
    assert.ok(edIds.includes('pdf') && edIds.includes('image'), JSON.stringify(edIds));
});

/* ── navigation / search / misc ──────────────────────────── */

test('go to board, search, close and stop', () => {
    assert.deepEqual({ type: parse('go to board').type, view: parse('go to board').view }, { type: 'navigate', view: 'board' });
    assert.equal(parse('go home').view, 'home');
    assert.equal(parse('search for buy milk').query, 'buy milk');
    assert.equal(parse('close').type, 'close');
    assert.equal(parse('stop listening').type, 'stop');
});

test('gibberish is unknown with helpful examples, empty stays empty', () => {
    const r = parse('blah blah zzz');
    assert.equal(r.type, 'unknown');
    assert.match(r.message, /JSON formatter/);
    assert.equal(parse('   ').type, 'empty');
    assert.equal(parse('').type, 'empty');
});

test('spoken filler prefixes are ignored', () => {
    assert.equal(parse('okay move Buy milk to Done').type, 'move-card');
    assert.equal(parse('um create card Buy milk').title, 'Buy milk');
    assert.equal(parse('uh open JSON formatter').feature, 'json');
});

test('wake word and politeness are stripped before parsing', () => {
    const v = api();
    assert.equal(v.stripWakeAndPoliteness('Hey Daily, could you open units?'), 'open units?');
    assert.equal(parse('hey daily open json formatter').feature, 'json');
    assert.equal(parse('Hey Daily, can you open scratch pad please').feature, 'scratch');
    assert.equal(parse('ok daily move Buy milk to done').cardId, 'c');
    assert.equal(parse('daily create card Buy milk').title, 'Buy milk');
    /* a card whose first word is "daily" is not eaten by the wake strip */
    const C = { TODO: [{ id: 'z', task: 'Daily standup notes' }] };
    assert.equal(api().parseVoiceCommand('open card daily standup', { cols: COLS, cards: C, features: FEATURES }).cardId, 'z');
});

test('personal tools open by name and spoken variant', () => {
    assert.equal(parse('open vault').feature, 'personal-vault');
    assert.equal(parse('open password manager').feature, 'personal-vault');
    assert.equal(parse('open splitwise').feature, 'personal-split');
    assert.equal(parse('open expenses').feature, 'personal-split');
    assert.equal(parse('open unit converter').feature, 'personal-units');
    assert.equal(parse('open currency converter').feature, 'personal-units');
    assert.equal(parse('open file converter').feature, 'personal-conversion');
    /* the old base64 "converter" alias still wins for the bare word */
    assert.equal(parse('open converter').feature, 'base64');
});

test('follow-up replies after "which one?": pick, confirm, cancel, help', () => {
    const pk = parse('the second one');
    assert.equal(pk.type, 'pick');
    assert.equal(pk.index, 1);
    assert.equal(parse('first').type, 'pick');
    assert.equal(parse('yes').type, 'confirm');
    assert.equal(parse('do it').type, 'confirm');
    assert.equal(parse('never mind').type, 'cancel');
    assert.equal(parse('what can i say').type, 'help');
});

test('delete, rename and priority intents resolve the card', () => {
    const d = parse('delete card Buy milk');
    assert.equal(d.type, 'delete-card');
    assert.equal(d.cardId, 'c');
    const dt = parse('delete this card', { openCard: { id: 'd', task: 'Write report' }, openCardCol: 'INPROG' });
    assert.equal(dt.cardId, 'd');
    assert.equal(dt.colId, 'INPROG');
    const r = parse('rename card Buy milk to Groceries');
    assert.equal(r.type, 'rename-card');
    assert.equal(r.cardId, 'c');
    assert.equal(r.newTitle, 'Groceries');
    const p = parse('set priority of Buy milk to P1');
    assert.equal(p.type, 'set-priority');
    assert.equal(p.cardId, 'c');
    assert.equal(p.priority, 'P1');
    const p2 = parse('mark Write report as urgent');
    assert.equal(p2.type, 'set-priority');
    assert.equal(p2.cardId, 'd');
    assert.equal(p2.priority, 'P0');
});

test('move to next / previous column', () => {
    const r = parse('move Buy milk to next column');
    assert.equal(r.type, 'move-card');
    assert.equal(r.fromCol, 'TODO');
    assert.equal(r.toCol, 'INPROG');
    assert.equal(parse('move Buy milk to previous column').type, 'not-found');
    assert.equal(parse('move Write report to previous column').toCol, 'TODO');
    const open = parse('move this card to the next column', { openCard: { id: 'd', task: 'Write report' }, openCardCol: 'INPROG' });
    assert.equal(open.toCol, 'DISCUSS');
});

test('unknown commands keep "did you mean" suggestions', () => {
    const v = api();
    const sugg = v.suggestFeatures(FEATURES, 'json formatr');
    assert.ok(sugg.length >= 1, 'some candidate');
    assert.equal(sugg[0].featureId, 'json');
    const r = parse('blah blah zzz');
    assert.equal(r.type, 'unknown');
    assert.deepEqual(JSON.parse(JSON.stringify(r.suggestions)), []);
    assert.match(r.message, /JSON formatter/);
});

test('helpers: findColumn alias + fuzzy card matching', () => {
    const v = api();
    assert.equal(v.findColumn(COLS, 'doing').id, 'INPROG');
    assert.equal(v.findColumn(COLS, 'rev').label, 'Review');
    const hits = v.findCards(v.flattenCards(COLS, CARDS), 'login bug');
    assert.equal(hits[0].cardId, 'a');
    const partial = v.findCards(v.flattenCards(COLS, CARDS), 'fix log');
    assert.equal(JSON.stringify(partial.map(h => h.cardId).sort()), JSON.stringify(['a', 'b']));
    assert.equal(v.isSupported(), false); // Node vm has no SpeechRecognition
});
