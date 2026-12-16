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
    assert.ok(index.includes("'personal-vault', 'personal-split', 'personal-conversion'"), 'Personal category ids');
    assert.ok(index.includes('window.DailyPersonalTools && window.DailyPersonalTools.Conversion'), 'guarded mount');
    assert.ok(index.includes("label: 'Conversion'"), 'tools menu entry');
    assert.ok(index.includes("{ icon: 'Repeat', label: 'Conversion'"), 'menu uses Repeat icon');
    const backend = fs.readFileSync(path.join(__dirname, '..', 'Backend', 'server.js'), 'utf8');
    assert.ok(backend.includes("'/src/tools/personal-tools.js': 'src/tools/personal-tools.js'"),
        'existing allowlisted script carries the component — no backend change needed');
    assert.equal(typeof api().Conversion, 'function');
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
    assert.equal(h.conversionKindOf('a.zip', ''), 'other');
    assert.deepEqual(plain(h.conversionTargetsFor('pdf')), ['pdf', 'jpg', 'png', 'webp', 'docx', 'xlsx', 'txt', 'csv', 'md', 'html', 'extract']);
    assert.deepEqual(plain(h.conversionTargetsFor('image')), ['pdf', 'jpg', 'png', 'webp', 'txt', 'docx', 'xlsx', 'csv', 'md', 'html']);
    assert.deepEqual(plain(h.conversionTargetsFor('office')), ['pdf']);
    assert.deepEqual(plain(h.conversionTargetsFor('other')), []);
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
