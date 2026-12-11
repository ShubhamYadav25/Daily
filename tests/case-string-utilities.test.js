const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'case-string-utilities.js'), 'utf8');

function helpers() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyCaseStringUtilities.helpers;
}

function api() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyCaseStringUtilities;
}

/* ── Word splitting ─────────────────────────────────────────── */

test('splitWords handles camel, acronym, separator and number boundaries', () => {
    const h = helpers();
    // Arrays originate in the vm realm, so compare their JSON form.
    assert.equal(JSON.stringify(h.splitWords('userID')), JSON.stringify(['user', 'ID']));
    assert.equal(JSON.stringify(h.splitWords('XMLHttpRequest')), JSON.stringify(['XML', 'Http', 'Request']));
    assert.equal(JSON.stringify(h.splitWords('hello-world_foo bar')), JSON.stringify(['hello', 'world', 'foo', 'bar']));
    assert.equal(JSON.stringify(h.splitWords('version2Update')), JSON.stringify(['version', '2', 'Update']));
    assert.equal(JSON.stringify(h.splitWords('HTML5Canvas')), JSON.stringify(['HTML', '5', 'Canvas']));
    assert.equal(JSON.stringify(h.splitWords("don't stop")), JSON.stringify(["don't", 'stop']));
    assert.equal(JSON.stringify(h.splitWords('IDs')), JSON.stringify(['IDs']));
    assert.equal(JSON.stringify(h.splitWords('')), JSON.stringify([]));
});

/* ── Case conversion ────────────────────────────────────────── */

test('convertCase covers every advertised style', () => {
    const h = helpers();
    assert.equal(h.convertCase('userID', 'camel'), 'userId');
    assert.equal(h.convertCase('XMLHttpRequest', 'pascal'), 'XmlHttpRequest');
    assert.equal(h.convertCase('version2Update', 'snake'), 'version_2_update');
    assert.equal(h.convertCase('version2Update', 'screaming'), 'VERSION_2_UPDATE');
    assert.equal(h.convertCase('version2Update', 'kebab'), 'version-2-update');
    assert.equal(h.convertCase('version2Update', 'dot'), 'version.2.update');
    assert.equal(h.convertCase('version2Update', 'path'), 'version/2/update');
    assert.equal(h.convertCase('hello-world_foo bar', 'title'), 'Hello World Foo Bar');
    assert.equal(h.convertCase('hello WORLD. next line!', 'sentence'), 'Hello world. Next line!');
    assert.equal(h.convertCase('Mixed Case', 'upper'), 'MIXED CASE');
    assert.equal(h.convertCase('Mixed Case', 'lower'), 'mixed case');
});

test('per-line mode preserves line structure while whole-text mode joins', () => {
    const h = helpers();
    assert.equal(h.convertCase('hello-world\r\nfoo_bar', 'camel', { perLine: true }), 'helloWorld\nfooBar');
    assert.equal(h.convertCase('hello-world\nfoo_bar', 'kebab'), 'hello-world-foo-bar');
    assert.equal(h.convertCase('one\n\ntwo', 'snake', { perLine: true }), 'one\n\ntwo');
});

test('punctuation-only and emoji lines survive case conversion', () => {
    const h = helpers();
    assert.equal(h.convertCase('😀', 'camel'), '😀');
    assert.equal(h.convertCase('!!!', 'snake'), '!!!');
    assert.equal(h.convertCase('Hello 😀 World', 'kebab'), 'hello-world');
    assert.equal(h.convertCase('ПриветМир', 'snake'), 'привет_мир');
});

/* ── Slugify ────────────────────────────────────────────────── */

test('slugify removes diacritics, symbols and repeated separators', () => {
    const h = helpers();
    assert.equal(h.slugify('Crème brûlée'), 'creme-brulee');
    assert.equal(h.slugify('Hello, World!'), 'hello-world');
    assert.equal(h.slugify('  --Hello___World--  '), 'hello-world');
    assert.equal(h.slugify('Hello World', { separator: '_' }), 'hello_world');
    assert.equal(h.slugify('Straße & Æther'), 'strasse-and-aether');
    assert.equal(h.slugify('你好 世界'), '你好-世界');
});

test('slugify honours max length, number stripping and per-line mode', () => {
    const h = helpers();
    assert.equal(h.slugify('one two three', { maxLength: 7 }), 'one-two');
    assert.equal(h.slugify('version 2 update', { keepNumbers: false }), 'version-update');
    assert.equal(h.slugify('Hello World\nFoo Bar', { perLine: true }), 'hello-world\nfoo-bar');
    assert.equal(h.slugify('Hello World' + ' very long'.repeat(20), { maxLength: 12 }), 'hello-world');
});

/* ── Trim and clean ─────────────────────────────────────────── */

test('trim and clean helpers normalise whitespace independently', () => {
    const h = helpers();
    assert.equal(h.trimText('  a  \n b  ', true), 'a\nb');
    assert.equal(h.trimText('  a  \n b  ', false), 'a  \n b');
    assert.equal(h.removeEmptyLines('a\n\n  \nb'), 'a\nb');
    assert.equal(h.collapseSpaces('a   b\t\tc'), 'a b c');
    assert.equal(h.removeLineBreaks('a\n\nb'), 'a b');
    assert.equal(h.removeLineBreaks('a\r\nb', ''), 'ab');
    assert.equal(h.tabsToSpaces('a\tb', 4), 'a    b');
    assert.equal(h.spacesToTabs('a    b      c', 4), 'a\tb\t  c');
});

test('cleanText composes options in a predictable order', () => {
    const h = helpers();
    assert.equal(h.cleanText('  one   two  \r\n\r\n  three  ', {
        trimMode: 'perLine', collapseSpaces: true, removeEmptyLines: true
    }), 'one two\nthree');
    assert.equal(h.cleanText('a\tb', { tabMode: 'toSpaces', tabWidth: 2 }), 'a  b');
    assert.equal(h.cleanText('a\n\nb', { removeLineBreaks: true }), 'a b');
    assert.equal(h.cleanText('', { trimMode: 'whole' }), '');
});

/* ── Dedupe ─────────────────────────────────────────────────── */

test('dedupeLines keeps the first occurrence and reports a summary', () => {
    const h = helpers();
    const result = h.dedupeLines('a\nb\na\nc\na');
    assert.equal(result.text, 'a\nb\nc');
    assert.equal(result.removed, 2);
    assert.equal(result.remaining, 3);
    assert.equal(result.total, 5);
    assert.equal(result.duplicateGroups, 1);
});

test('dedupeLines supports case, whitespace and only-duplicates options', () => {
    const h = helpers();
    const caseInsensitive = h.dedupeLines('A\na', { caseSensitive: false });
    assert.equal(caseInsensitive.text, 'A');
    assert.equal(caseInsensitive.removed, 1);

    const trimmed = h.dedupeLines('a\n a ', { ignoreWhitespace: true });
    assert.equal(trimmed.text, 'a');
    assert.equal(trimmed.removed, 1);

    const only = h.dedupeLines('a\nb\na\nc\nb', { onlyDuplicates: true });
    assert.equal(only.text, 'a\nb');
    assert.equal(only.remaining, 2);
    assert.equal(only.removed, 3);
    assert.equal(only.onlyDuplicates, true);
});

test('dedupeLines handles CRLF, empty input and whitespace-only input', () => {
    const h = helpers();
    assert.equal(h.dedupeLines('a\r\na\r\nb').text, 'a\nb');
    assert.equal(h.dedupeLines('').text, '');
    assert.equal(h.dedupeLines('   ').text, '   ');
});

/* ── Sort ───────────────────────────────────────────────────── */

test('natural sorting puts item2 before item10 without losing precision', () => {
    const h = helpers();
    assert.equal(h.sortLines('item10\nitem2\nitem1', 'numeric'), 'item1\nitem2\nitem10');
    assert.ok(h.naturalCompare('item2', 'item10') < 0);
    assert.ok(h.naturalCompare('a2b', 'a10b') < 0);
    assert.equal(h.compareNumericStrings('0002', '2'), 0);
    assert.ok(h.compareNumericStrings('99999999999999999999', '100000000000000000000') < 0);
});

test('sortLines supports alphabetical, length, reverse and seeded shuffle', () => {
    const h = helpers();
    assert.equal(h.sortLines('b\nA\na', 'az', { caseInsensitive: true }), 'A\na\nb');
    assert.equal(h.sortLines('b\nA\na', 'za', { caseInsensitive: true }), 'b\nA\na');
    assert.equal(h.sortLines('ccc\na\nbb', 'length'), 'a\nbb\nccc');
    assert.equal(h.sortLines('ccc\na\nbb', 'lengthDesc'), 'ccc\nbb\na');
    assert.equal(h.sortLines('a\nb\nc', 'reverse'), 'c\nb\na');

    const lines = 'a\nb\nc\nd\ne';
    const first = h.sortLines(lines, 'shuffle', { random: h.createSeededRandom(42) });
    const second = h.sortLines(lines, 'shuffle', { random: h.createSeededRandom(42) });
    assert.equal(first, second);
    assert.deepEqual(first.split('\n').sort(), ['a', 'b', 'c', 'd', 'e']);
    assert.equal(h.sortLines('a\r\nb', 'az'), 'a\nb');
});

/* ── Statistics ─────────────────────────────────────────────── */

test('analyzeText reports characters, words, lines, sentences and paragraphs', () => {
    const h = helpers();
    const text = 'Hello world. This is a test!\n\nSecond paragraph.';
    const stats = h.analyzeText(text);
    assert.equal(stats.characters, text.length);
    assert.equal(stats.charactersNoSpaces, text.replace(/\s/g, '').length);
    assert.equal(stats.words, 8);
    assert.equal(stats.lines, 3);
    assert.equal(stats.sentences, 3);
    assert.equal(stats.paragraphs, 2);
    assert.equal(stats.uniqueWords, 8);
    assert.equal(stats.topWords.length, 5);
    assert.equal(stats.topWords[0].count, 1);
    assert.equal(stats.readingTime, '2 sec');
});

test('analyzeText handles empty input, emoji and repeated top words', () => {
    const h = helpers();
    const empty = h.analyzeText('');
    assert.equal(empty.characters, 0);
    assert.equal(empty.words, 0);
    assert.equal(empty.lines, 0);
    assert.equal(empty.sentences, 0);
    assert.equal(empty.paragraphs, 0);
    assert.equal(empty.readingTime, '0 sec');

    const emoji = h.analyzeText('😀😀');
    assert.equal(emoji.characters, 2);
    assert.equal(emoji.charactersNoSpaces, 2);
    assert.equal(emoji.words, 0);

    const repeated = h.analyzeText('red blue red green red blue');
    assert.equal(repeated.topWords[0].word, 'red');
    assert.equal(repeated.topWords[0].count, 3);
    assert.equal(repeated.uniqueWords, 3);
});

test('formatReadingTime scales from seconds to hours', () => {
    const h = helpers();
    assert.equal(h.formatReadingTime(0), '0 sec');
    assert.equal(h.formatReadingTime(30), '30 sec');
    assert.equal(h.formatReadingTime(90), '~2 min');
    assert.equal(h.formatReadingTime(60 * 90), '~1 hr 30 min');
    assert.equal(h.formatReadingTime(60 * 120), '~2 hr');
});

/* ── Pipeline ───────────────────────────────────────────────── */

test('applyPipeline chains clean, dedupe, sort and case operations in order', () => {
    const h = helpers();
    assert.equal(h.applyPipeline('  b \n a \n b  ', [
        { id: 'trim', perLine: true },
        { id: 'dedupe' },
        { id: 'sortNumeric' }
    ]), 'a\nb');

    assert.equal(h.applyPipeline('hello world', [{ id: 'trim' }, { id: 'kebab' }]), 'hello-world');
    assert.equal(h.applyPipeline('Crème brûlée', [{ id: 'slugify' }]), 'creme-brulee');
    assert.equal(h.applyPipeline('keep me', [{ id: 'not-a-real-step' }]), 'keep me');
});

test('pipeline shuffle is deterministic when a seed is supplied', () => {
    const h = helpers();
    const steps = [{ id: 'shuffle', seed: 1234 }];
    const first = h.applyPipeline('a\nb\nc\nd', steps);
    const second = h.applyPipeline('a\nb\nc\nd', steps);
    assert.equal(first, second);
});

/* ── Edge cases / self tests ────────────────────────────────── */

test('self-tests cover empty, whitespace, emoji, unicode, long lines and CRLF', () => {
    const module = api();
    const report = module.runSelfTests({
        log() {},
        error() {},
        groupCollapsed() {},
        groupEnd() {}
    });
    assert.equal(report.failed, 0, JSON.stringify(report.results.filter(result => !result.pass)));
    assert.ok(report.results.length >= 7);
});

test('very long input remains linear and does not throw', () => {
    const h = helpers();
    const longLine = 'word '.repeat(100000).trim();
    assert.equal(h.analyzeText(longLine).words, 100000);
    assert.ok(h.convertCase(longLine, 'upper').length >= longLine.length);
    assert.equal(h.sortLines('a\n'.repeat(10000) + 'b', 'az').split('\n').length, 10001);
});
