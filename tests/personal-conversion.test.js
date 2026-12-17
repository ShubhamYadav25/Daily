const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'personal-tools.js'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function api() {
    const context = {
        window: { crypto: webcrypto },
        console, btoa, atob, crypto: webcrypto,
        TextEncoder, TextDecoder, URL, navigator: {}
    };
    context.window.crypto = webcrypto;
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyPersonalTools;
}
const plain = (v) => JSON.parse(JSON.stringify(v));

test('Conversion is registered in the Personal section like Vault and Splitwise', () => {
    assert.ok(index.includes("id: 'personal-conversion',"), 'feature catalog entry');
    assert.ok(index.includes("'personal-vault', 'personal-split', 'personal-conversion', 'personal-units'"), 'Personal category ids');
    assert.ok(index.includes('window.DailyPersonalTools && window.DailyPersonalTools.Conversion'), 'guarded mount');
    assert.ok(index.includes("label: 'Conversion'"), 'tools menu entry');
    assert.ok(index.includes("{ icon: 'Repeat', label: 'Conversion'"), 'menu uses Repeat icon');
    const backend = fs.readFileSync(path.join(__dirname, '..', 'Backend', 'server.js'), 'utf8');
    assert.ok(backend.includes("'/src/tools/personal-tools.js': 'src/tools/personal-tools.js'"),
        'existing allowlisted script carries the component — no backend change needed');
    assert.equal(typeof api().Conversion, 'function');
});

test('Units is its own Personal tool next to Conversion', () => {
    assert.ok(index.includes("id: 'personal-units',"), 'feature catalog entry');
    assert.ok(index.includes("label: 'Units'"), 'tools menu entry');
    assert.ok(index.includes('window.DailyPersonalTools.Units'), 'guarded mount');
    assert.ok(index.includes("'personal-units': () => setShowPersonalUnits(true)"), 'runFeature action');
    const tools = api();
    assert.equal(typeof tools.Units, 'function');
    const unitsSource = source.slice(source.indexOf('function Units(props)'), source.indexOf('window.DailyPersonalTools ='));
    assert.ok(unitsSource.includes("sectionTitle('Units, currency & time zones')"), 'units card lives in the Units tool');
    assert.ok(unitsSource.includes('Refresh live rates'), 'currency refresh button');
    assert.ok(unitsSource.includes("title: 'Units'") && unitsSource.includes("storageKey: 'personalunits'"), 'own panel + storage key');
    const conversionSource = source.slice(source.indexOf('function Conversion(props)'), source.indexOf('function Units(props)'));
    assert.ok(!conversionSource.includes('Units, currency & time zones'), 'Conversion no longer embeds the units card');
});

test('Conversion follows the Daily component style and mobile rules', () => {
    assert.ok(source.includes("window.matchMedia('(max-width: 640px)')"), 'mobile detection like Splitwise');
    assert.ok(source.includes("className: 'conversion-body'"), 'mobile CSS hook');
    assert.ok(index.includes('.conversion-body .finput'), '16px mobile inputs stop iOS zoom');
    for (const token of ['var(--bg3)', 'var(--border)', 'var(--text3)', 'var(--blue)']) {
        assert.ok(source.includes(token), 'uses Daily token ' + token);
    }
    assert.ok(source.includes("title: 'Conversion', icon: 'Repeat'"), 'Panel header matches other personal tools');
    assert.ok(source.includes('pdfjsLib') && source.includes('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'), 'same pdf.js CDN as PDF Editor');
    assert.ok(source.includes('pdf-lib@1.17.1'), 'same pdf-lib CDN as PDF Editor');
    assert.ok(source.includes('jszip@3.10.1'), 'same JSZip CDN as the editors');
    assert.ok(source.includes('await PDFLib.PDFDocument.create()'), 'pdf-lib create() is async — must be awaited before embedJpg');
    assert.ok(!source.includes('= PDFLib.PDFDocument.create();'), 'unawaited create() would break embedJpg at runtime');
});

test('conversion targets depend on the input kind', () => {
    const h = api().helpers;
    assert.equal(h.conversionKindOf('a.PDF', ''), 'pdf');
    assert.equal(h.conversionKindOf('a.jpg', 'image/jpeg'), 'image');
    assert.equal(h.conversionKindOf('a.webp', ''), 'image');
    assert.equal(h.conversionKindOf('a.zip', ''), 'archive');
    assert.equal(h.conversionKindOf('a.yaml', ''), 'data');
    assert.equal(h.conversionKindOf('a.yml', ''), 'data');
    assert.equal(h.conversionKindOf('a.toml', ''), 'data');
    assert.equal(h.conversionKindOf('a.xml', ''), 'data');
    assert.equal(h.conversionKindOf('a.mp3', ''), 'audio');
    assert.equal(h.conversionKindOf('a.wav', ''), 'audio');
    assert.equal(h.conversionKindOf('a.flac', ''), 'audio');
    assert.equal(h.conversionKindOf('a.mp4', ''), 'video');
    assert.equal(h.conversionKindOf('a.webm', ''), 'video');
    assert.equal(h.conversionKindOf('a.epub', ''), 'epub');
    assert.equal(h.conversionKindOf('a.ttf', ''), 'font');
    assert.equal(h.conversionKindOf('a.woff2', ''), 'font');
    assert.equal(h.conversionKindOf('a.heic', ''), 'image');
    assert.equal(h.conversionKindOf('a.avif', ''), 'image');
    assert.equal(h.conversionKindOf('a.xyz', ''), 'other');
    assert.deepEqual(plain(h.conversionTargetsFor('pdf')), ['pdf', 'jpg', 'png', 'webp', 'avif', 'docx', 'xlsx', 'txt', 'csv', 'md', 'html', 'pptx', 'json', 'xml', 'epub', 'svg', 'trace', 'extract']);
    assert.deepEqual(plain(h.conversionTargetsFor('image')), ['pdf', 'jpg', 'png', 'webp', 'avif', 'bmp', 'ico', 'gif', 'svg', 'trace', 'txt', 'docx', 'xlsx', 'csv', 'md', 'html', 'pptx', 'json', 'xml', 'epub']);
    assert.deepEqual(plain(h.conversionTargetsFor('audio')), ['wav', 'mp3', 'ogg', 'm4a']);
    assert.deepEqual(plain(h.conversionTargetsFor('video')), ['mp4', 'webm', 'gif', 'mp3', 'wav', 'jpg', 'png']);
    assert.deepEqual(plain(h.conversionTargetsFor('epub')), ['pdf', 'docx', 'txt', 'md', 'html', 'pptx', 'json', 'xml', 'epub']);
    assert.deepEqual(plain(h.conversionTargetsFor('font')), ['ttf', 'woff']);
    assert.deepEqual(plain(h.conversionTargetsFor('office')), ['pdf', 'docx', 'xlsx', 'txt', 'csv', 'md', 'html', 'pptx', 'json', 'xml', 'epub']);
    assert.deepEqual(plain(h.conversionTargetsFor('archive')), ['extract']);
    assert.deepEqual(plain(h.conversionTargetsFor('data')), ['json', 'yaml', 'toml', 'xml', 'csv', 'xlsx', 'txt']);
    assert.deepEqual(plain(h.conversionTargetsFor('other')), ['zip']);
    assert.equal(h.conversionKindOf('a.docx', ''), 'office');
    assert.equal(h.conversionKindOf('a.xlsx', ''), 'office');
    assert.equal(h.conversionKindOf('a.odp', ''), 'office');
    assert.equal(h.conversionKindOf('a.txt', 'text/plain'), 'office');
});

test('dimension math: same, sample presets and specific sizes', () => {
    const h = api().helpers;
    /* same */
    assert.deepEqual(plain(h.resolveConversionPagePt({ dimMode: 'same' }, 595, 842)), [595, 842]);
    /* A4 preset in points */
    const a4 = h.resolveConversionPagePt({ dimMode: 'preset', preset: 'A4' }, 100, 100);
    assert.ok(Math.abs(a4[0] - 595.28) < 1 && Math.abs(a4[1] - 841.89) < 1, 'A4 pts ' + a4);
    /* width preset keeps the source ratio */
    const w800 = h.resolveConversionImagePx({ dimMode: 'preset', preset: 'W800' }, 2000, 1000);
    assert.deepEqual(plain(w800), [800, 400]);
    /* specific with locked ratio: width only drives height */
    const sp = h.resolveConversionImagePx({ dimMode: 'specific', w: 400, unit: 'px', lockRatio: true }, 2000, 1000);
    assert.deepEqual(plain(sp), [400, 200]);
    /* specific mm */
    const mm = h.resolveConversionPagePt({ dimMode: 'specific', w: 210, h: 297, unit: 'mm', lockRatio: false }, 10, 10);
    assert.ok(Math.abs(mm[0] - 595.28) < 1 && Math.abs(mm[1] - 841.89) < 1);
    /* bytes + quality labels */
    assert.equal(h.formatConversionBytes(500), '500 B');
    assert.equal(h.formatConversionBytes(2048), '2.0 KB');
    assert.equal(h.formatConversionBytes(2 * 1024 * 1024), '2.00 MB');
    assert.ok(h.conversionQualityLabel(1).includes('Best'));
    assert.ok(h.conversionQualityLabel(9).includes('Smallest'));
});

test('pdf text items group into lines and table-like cells by position gaps', () => {
    const h = api().helpers;
    const lines = h.pdfTextLines([
        { str: 'Invoice', x: 72, y: 700, width: 60, hasEOL: false },
        { str: 'Number', x: 200, y: 700, width: 55, hasEOL: true },
        { str: 'Total', x: 72, y: 670, width: 35, hasEOL: false },
        { str: '500', x: 200, y: 670, width: 30, hasEOL: true },
        { str: '  ', x: 300, y: 670, width: 5, hasEOL: false }
    ]);
    assert.equal(lines.length, 2, JSON.stringify(lines));
    assert.equal(lines[0].text, 'Invoice Number');
    assert.deepEqual(plain(lines[1].cells), ['Total', '500']);
});

test('minimal DOCX/XLSX builders escape text and reference cells correctly', () => {
    const h = api().helpers;
    const docx = h.docxDocumentXml([[{ text: 'Total <due> & "tax"' }]]);
    assert.ok(docx.includes('Total &lt;due&gt; &amp; &quot;tax&quot;'), 'docx text is XML-escaped');
    assert.ok(docx.includes('<w:document'), 'docx root');
    assert.ok(h.CONVERSION_DOCX_PACKAGE.contentTypes.includes('/word/document.xml'));
    const sheet = h.xlsxSheetXml([['Item', 'Qty'], ['A&B', 3]]);
    assert.ok(sheet.includes('r="A1"') && sheet.includes('r="B2"'), 'cell refs');
    assert.ok(sheet.includes('A&amp;B'), 'xlsx text escaped');
    assert.ok(h.xlsxWorkbookXml(['Page 1', 'Page 2']).includes('sheetId="2"'));
    assert.ok(h.xlsxWorkbookRelsXml(2).includes('worksheets/sheet2.xml'));
});

function fakeJpegWithQuality(q) {
    const base = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
    const scale = q < 50 ? 5000 / q : 200 - q * 2;
    const zig = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
    const stored = base.map(v => Math.max(1, Math.floor((v * scale + 50) / 100)));
    const bytes = [0xFF, 0xD8, 0xFF, 0xDB, 0, 67, 0];
    for (let i = 0; i < 64; i++) bytes.push(stored[zig[i]]);
    bytes.push(0xFF, 0xDA, 0xFF, 0xD9);
    return new Uint8Array(bytes);
}

test('Same quality: original JPEG quality is estimated from quantization tables', () => {
    const h = api().helpers;
    assert.equal(h.estimateJpegQuality(fakeJpegWithQuality(85)), 85);
    assert.equal(h.estimateJpegQuality(fakeJpegWithQuality(50)), 50);
    assert.equal(h.estimateJpegQuality(fakeJpegWithQuality(95)), 95);
    assert.equal(h.estimateJpegQuality(new Uint8Array([0x89, 0x50, 0x4E, 0x47])), null);
    assert.equal(h.estimateJpegQuality(null), null);
    assert.ok(h.isJpegBytes(fakeJpegWithQuality(80)));
    assert.ok(!h.isJpegBytes(new Uint8Array([1, 2, 3])));
    assert.ok(source.includes("'Same quality'"), 'Same quality option exists in the UI');
    assert.ok(source.includes('original file copied unchanged'), 'untouched files pass through byte-for-byte');
    assert.ok(source.includes('applyLosslessPageTransform'), 'PDF same-quality path is lossless');
});

test('CSV, Markdown and HTML builders from grouped text lines', () => {
    const h = api().helpers;
    const pages = [[
        { text: 'Item Qty', cells: ['Item', 'Qty'] },
        { text: 'Pen, blue 2', cells: ['Pen, blue', '2'] },
        { text: 'Notes here', cells: ['Notes here'] }
    ]];
    assert.ok(h.csvFromPages(pages).includes('"Pen, blue",2'), 'csv quoting');
    const md = h.markdownFromPages(pages);
    assert.ok(md.includes('| Item | Qty |') && md.includes('| --- | --- |') && md.includes('Pen, blue'), 'markdown table');
    const html = h.htmlFromPages(pages);
    assert.ok(html.includes('<table>') && html.includes('<td>Pen, blue</td>'), 'html table');
    assert.deepEqual(plain(h.paginateLines([1, 2, 3, 4, 5], 2)), [[1, 2], [3, 4], [5]]);
});

test('Office XML extractors read docx/xlsx/pptx/odt text without a server', () => {
    const h = api().helpers;
    assert.deepEqual(plain(h.officeDocxLines('<w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p><w:r><w:t>Second</w:t></w:r></w:p>')), ['Hello & welcome', 'Second']);
    const shared = h.officeSharedStrings('<si><t>Name</t></si><si><t>Priya</t></si>');
    assert.deepEqual(plain(shared), ['Name', 'Priya']);
    const rows = h.officeXlsxRows('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>42</v></c><c r="C2" t="inlineStr"><is><t>x</t></is></c></row>', shared);
    assert.deepEqual(plain(rows), ['Name  Priya', '42    x']);
    assert.deepEqual(plain(h.officePptxLines('<a:p><a:r><a:t>Title slide</a:t></a:r></a:p>')), ['Title slide']);
    assert.deepEqual(plain(h.officeOdtLines('<text:p>Dear sir</text:p><text:h>Head</text:h>')), ['Dear sir', 'Head']);
    const ods = h.officeOdsRows('<table:table-row><table:table-cell><text:p>A</text:p></table:table-cell><table:table-cell><text:p>1</text:p></table:table-cell></table:table-row>');
    assert.deepEqual(plain(ods), ['A  1']);
});

test('page range parsing: ranges, lists, blank and errors', () => {
    const h = api().helpers;
    assert.deepEqual(plain(h.parseConversionPageRange('', 4)), [1, 2, 3, 4]);
    assert.deepEqual(plain(h.parseConversionPageRange('1-3,5', 6)), [1, 2, 3, 5]);
    assert.deepEqual(plain(h.parseConversionPageRange(' 2 , 2-3 ', 5)), [2, 3]);
    assert.throws(() => h.parseConversionPageRange('9', 6), /outside/);
    assert.throws(() => h.parseConversionPageRange('3-2', 6), /outside/);
    assert.throws(() => h.parseConversionPageRange('abc', 6), /not valid/);
    assert.ok(source.includes("sectionTitle('Pages')"), 'Pages card in UI');
    assert.ok(source.includes('Split PDF output'), 'split option in UI');
    assert.ok(source.includes('pageRange: groupKind === \'pdf\' ? pageRange.trim() : \'\''), 'range passed to engine for PDFs only');
});

test('proper CSV parser handles quotes, commas and embedded newlines', () => {
    const h = api().helpers;
    assert.deepEqual(plain(h.parseCsvText('a,"b,c""d"\r\n1,"x\ny"')), [['a', 'b,c"d'], ['1', 'x\ny']]);
    assert.equal(h.csvFromRows([['a', 'b,c"d']]), 'a,"b,c""d"');
    assert.throws(() => h.parseCsvText('"unclosed'), /unclosed/);
});

test('structured builders: JSON/XML from pages, PPTX slides, EPUB package, SVG wrapper', () => {
    const h = api().helpers;
    const pages = [[{ text: 'A&B', cells: ['A&B', '2'] }]];
    const parsed = JSON.parse(h.jsonFromPages(pages, 'doc'));
    assert.equal(parsed.title, 'doc');
    assert.deepEqual(plain(parsed.pages[0].lines[0].cells), ['A&B', '2']);
    assert.ok(h.xmlFromPages(pages, 'doc').includes('<cell>A&amp;B</cell>'));
    assert.ok(h.pptxSlideXml([{ text: 'X<Y & Z' }], 2).includes('X&lt;Y &amp; Z'));
    assert.ok(h.pptxSlideXml([], 3).includes('Page 3'));
    assert.ok(h.pptxPresentationXml(2).presentation.includes('r:id="rId3"'), 'presentation refs slide2 by rel id');
    assert.ok(h.pptxPresentationXml(2).rels.includes('Target="slides/slide2.xml"'));
    assert.ok(h.pptxContentTypesXml(1).includes('/ppt/slides/slide1.xml'));
    const ef = h.epubFiles(pages, 'doc');
    assert.equal(ef[0][0], 'mimetype');
    assert.equal(ef[0][1], 'application/epub+zip');
    assert.ok(ef.some(([n]) => n === 'OEBPS/content.opf'));
    assert.ok(ef.some(function (pair) { return pair[0] === 'OEBPS/chapter1.xhtml'; }));
    assert.ok(h.svgWrapperXml('data:image/jpeg;base64,AA==', 10, 5).includes('viewBox="0 0 10 5"'));
});

test('data conversions: JSON<->YAML/TOML/XML/CSV round trips (simple subset)', () => {
    const h = api().helpers;
    const doc = { name: 'Priya', age: 30, tags: ['a', 'b'], addr: { city: 'Pune' } };
    const yaml = h.convertDataText(JSON.stringify(doc), 'json', 'yaml');
    assert.deepEqual(plain(JSON.parse(h.convertDataText(yaml, 'yaml', 'json'))), doc);
    assert.deepEqual(plain(JSON.parse(h.convertDataText('- name: A\n  age: 1\n- name: B\n  age: 2\n', 'yaml', 'json'))), [{ name: 'A', age: 1 }, { name: 'B', age: 2 }]);
    const toml = h.convertDataText(JSON.stringify({ title: 'T', n: 2, owner: { name: 'P' } }), 'json', 'toml');
    assert.deepEqual(plain(JSON.parse(h.convertDataText(toml, 'toml', 'json'))), { title: 'T', n: 2, owner: { name: 'P' } });
    const xml = h.convertDataText(JSON.stringify({ a: 1, b: { c: 'x' } }), 'json', 'xml');
    assert.deepEqual(plain(JSON.parse(h.convertDataText(xml, 'xml', 'json'))), { a: 1, b: { c: 'x' } });
    assert.deepEqual(plain(JSON.parse(h.convertDataText('<root a="1"><item>x</item><item>y</item></root>', 'xml', 'json'))), { root: { '@a': 1, item: ['x', 'y'] } });
    assert.equal(h.convertDataText(JSON.stringify([{ a: 1, b: 2 }, { a: 3, c: 4 }]), 'json', 'csv').trim(), 'a,b,c\n1,2,\n3,,4');
    assert.deepEqual(plain(h.dataToRows([{ a: 1 }, { b: 2 }])), [['a', 'b'], [1, ''], ['', 2]]);
});

test('Phase 1 engines are wired: office cross, archive, data, pptx/epub/svg, split', () => {
    assert.ok(source.includes("if (kind === 'archive')"), 'ZIP extract branch');
    assert.ok(source.includes("if (kind === 'data')"), 'data branch');
    assert.ok(source.includes("o.splitPages"), 'split branch');
    assert.ok(source.includes("o.target === 'epub'"), 'epub builder wired');
    assert.ok(source.includes("o.target === 'pptx'"), 'pptx builder wired');
    assert.ok(source.includes("o.target === 'svg'"), 'svg branches wired');
    assert.ok(source.includes('CONVERSION_TEXT_TARGETS'), 'shared text targets');
    assert.ok(source.includes('.zip,.json,.yaml,.yml,.xml,.toml'), 'file picker accepts new kinds');
    assert.ok(source.includes("'Extract files'"), 'archive extract button label');
});

function makeTestTiff(packBits) {
    const pixels = [255, 0, 0, 0, 255, 0];
    const stripData = packBits ? [5, ...pixels] : pixels;
    const ifdOffset = 8, numEntries = 9;
    const ifdSize = 2 + numEntries * 12 + 4;
    const bitsOffset = ifdOffset + ifdSize;
    const stripOffset = bitsOffset + 8;
    const buf = new Uint8Array(stripOffset + stripData.length);
    const dv = new DataView(buf.buffer);
    buf[0] = 0x49; buf[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, ifdOffset, true);
    dv.setUint16(ifdOffset, numEntries, true);
    const entries = [
        [256, 4, 1, 2], [257, 4, 1, 1], [258, 3, 3, bitsOffset], [259, 3, 1, packBits ? 32773 : 1],
        [262, 3, 1, 2], [273, 4, 1, stripOffset], [277, 3, 1, 3], [278, 4, 1, 1], [279, 4, 1, stripData.length]
    ];
    entries.forEach(([tag, type, count, val], i) => {
        const o = ifdOffset + 2 + i * 12;
        dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, count, true);
        if (type === 3) dv.setUint16(o + 8, val, true); else dv.setUint32(o + 8, val, true);
    });
    [8, 8, 8].forEach((v, i) => dv.setUint16(bitsOffset + i * 2, v, true));
    buf.set(stripData, stripOffset);
    return buf;
}

test('TIFF decoder: uncompressed and PackBits fixtures, HEIC sniffing', () => {
    const h = api().helpers;
    for (const pb of [false, true]) {
        const tiff = makeTestTiff(pb);
        assert.equal(h.isTiffBytes(tiff), true);
        const img = h.decodeTiffImageData(tiff);
        assert.equal(img.width, 2);
        assert.equal(img.height, 1);
        assert.deepEqual([...img.data], [255, 0, 0, 255, 0, 255, 0, 255]);
    }
    const heic = new Uint8Array(16);
    heic.set([0, 0, 0, 24], 0); heic.set([0x66, 0x74, 0x79, 0x70], 4); heic.set([0x68, 0x65, 0x69, 0x63], 8);
    assert.equal(h.isHeicBytes(heic), true);
    assert.equal(h.isHeicBytes(makeTestTiff(false)), false);
});

test('BMP / ICO / WAV encoders produce valid headers', () => {
    const h = api().helpers;
    const bmp = h.bmpFromImageData(2, 1, new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128]), false);
    const bdv = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
    assert.equal(String.fromCharCode(bmp[0], bmp[1]), 'BM');
    assert.equal(bdv.getUint32(2, true), bmp.length);
    assert.equal(bdv.getUint16(28, true), 24);
    assert.deepEqual([...bmp.slice(54, 57)], [0, 0, 255]);
    const ico = h.icoFromPngs([{ width: 16, height: 16, png: new Uint8Array([1, 2, 3]) }]);
    const idv = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
    assert.equal(idv.getUint16(4, true), 1);
    assert.equal(idv.getUint32(6 + 8, true), 3);
    assert.equal(idv.getUint32(6 + 12, true), 22);
    assert.equal(ico[22], 1);
    const wav = h.audioBufferToWavBytes({ numberOfChannels: 1, sampleRate: 8000, length: 2, getChannelData: () => new Float32Array([-1, 0.5]) });
    const wdv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
    assert.equal(wdv.getUint32(24, true), 8000);
    assert.deepEqual([...wav.slice(44, 48)], [0, 128, 0, 64]);
});

test('unicode detection, crop rect, OCR language mapping, mixed grouping', () => {
    const h = api().helpers;
    assert.equal(h.isWinAnsiSafeText('café'), true);
    assert.equal(h.isWinAnsiSafeText('हिंदी'), false);
    assert.equal(h.pagesLinesNeedUnicode([[{ text: 'plain' }]]), false);
    assert.equal(h.pagesLinesNeedUnicode([[{ text: 'हिंदी' }]]), true);
    assert.deepEqual(plain(h.resolveConversionCropRect(200, 100, 10, 0, 10, 0)), { x: 20, y: 0, width: 160, height: 100 });
    assert.deepEqual(plain(h.ocrLangsFor('hin')), ['hin']);
    assert.deepEqual(plain(h.ocrLangsFor('eng+hin')), ['eng', 'hin']);
    assert.deepEqual(plain(h.ocrLangsFor('xx')), ['eng']);
    const groups = h.groupConversionFiles([{ name: 'a.pdf', type: '' }, { name: 'b.jpg', type: '' }, { name: 'c.pdf', type: '' }]);
    assert.equal(groups.pdf.length, 2);
    assert.equal(groups.image.length, 1);
});

test('unit / currency / timezone conversion helpers', () => {
    const h = api().helpers;
    assert.equal(h.convertUnitValue('Length', 'km', 'm', 1), 1000);
    assert.equal(h.convertUnitValue('Temperature', 'C', 'F', 100), 212);
    assert.equal(h.convertUnitValue('Temperature', 'F', 'C', 32), 0);
    assert.ok(Math.abs(h.convertUnitValue('Data', 'GB', 'MiB', 1) - 953.67431640625) < 1e-6);
    assert.equal(h.convertUnitValue('Currency', 'USD', 'INR', 1), h.CONVERSION_FALLBACK_RATES.INR);
    assert.ok(Math.abs(h.convertUnitValue('Currency', 'INR', 'USD', h.CONVERSION_FALLBACK_RATES.INR) - 1) < 1e-9);
    assert.equal(h.formatConvertedValue(212), '212');
    const noonUtc = Date.UTC(2024, 0, 15, 12, 0, 0);
    assert.ok(h.formatZonedTime(noonUtc, 'UTC').includes('12:00:00'));
    assert.ok(h.formatZonedTime(noonUtc, 'Asia/Kolkata').includes('17:30:00'));
    assert.ok(h.conversionTimezones().includes('Asia/Kolkata'));
});

test('EPUB spine paths follow manifest + spine order', () => {
    const h = api().helpers;
    const container = '<container><rootfile full-path="OEBPS/content.opf"/></container>';
    const opf = '<package><manifest><item id="a" href="ch1.xhtml"/><item id="b" href="ch2.xhtml"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>';
    const info = h.epubSpinePaths(container, opf);
    assert.deepEqual(plain(info.paths), ['OEBPS/ch2.xhtml', 'OEBPS/ch1.xhtml']);
});

test('font SFNT assembly checksum + WOFF round trip', async () => {
    const h = api().helpers;
    const head = new Uint8Array(54);
    head.set([0x5F, 0x0F, 0x3C, 0xF5], 12);
    new DataView(head.buffer).setUint32(0, 0x00020000);
    const sfnt = h.assembleSfnt(0x00010000, [
        { tag: 'head', data: head },
        { tag: 'maxp', data: new Uint8Array([0, 6, 0, 1]) }
    ]);
    assert.equal(h.fontChecksum(sfnt), 0xB1B0AFBA);
    const parsed = h.parseSfntTableDir(sfnt);
    assert.equal(parsed.tables.length, 2);
    if (typeof CompressionStream !== 'undefined') {
        const woff = await h.encodeWoffFromSfnt(sfnt);
        const wh = h.parseWoffHeader(woff);
        assert.equal(wh.numTables, 2);
        assert.equal(wh.length, woff.length);
        const back = await h.rebuildSfntFromWoff(woff);
        const backParsed = h.parseSfntTableDir(back);
        const maxp = backParsed.tables.find(t => t.tag === 'maxp');
        assert.deepEqual([...back.slice(maxp.offset, maxp.offset + maxp.length)], [0, 6, 0, 1]);
    }
});

test('Phase 2/3 engines are wired: heic/tiff, ocr lang, alpha, avif/bmp/ico/gif, trace, audio, video, epub, font, units, drag-drop, cancel, mixed', () => {
    for (const needle of ['heic2any', 'isTiffBytes(bytes)', 'FFmpegWASM', 'lamejs', 'gif.js@0.2.0', 'imagetracerjs', 'Keep transparency', 'Flip horizontal', 'Crop — percent', 'OCR language', 'Cancel conversion', 'Drop files here', 'Units, currency & time zones', 'groupConversionFiles', "kind === 'audio'", "kind === 'video'", "kind === 'epub'", "kind === 'font'", 'applyImageOpsCanvas', 'encodeGifCanvas', 'traceSvgCanvas', 'convertUnitValue', 'decodeAudioFile', 'recordVideoFileToBlob']) {
        assert.ok(source.includes(needle), 'wired: ' + needle);
    }
});

test('missing-feature engines are wired: extract, merge, OCR, office, webp', () => {
    assert.ok(source.includes("o.target === 'extract'"), 'extract embedded images mode');
    assert.ok(source.includes('paintImageXObject'), 'embedded images come from pdf.js paint operators');
    assert.ok(source.includes('copyPages'), 'multiple PDFs merge via copyPages');
    assert.ok(source.includes('ocrCanvasText'), 'OCR fallback helper');
    assert.ok(source.includes('tesseract.js@5.1.1'), 'same Tesseract CDN as the OCR tools');
    assert.ok(source.includes('officeFileToPagesLines'), 'Office -> PDF path');
    assert.ok(source.includes("fmt === 'jpg' || fmt === 'webp'"), 'WebP output path');
    assert.ok(source.includes('linesFromPlainText'), 'image OCR text outputs');
});
