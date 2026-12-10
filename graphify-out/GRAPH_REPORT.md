# Graph Report - Daily  (2026-12-10)

## Corpus Check
- 44 files · ~318,533 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 3)

## Summary
- 1596 nodes · 4030 edges · 64 communities (61 shown, 3 thin omitted)
- Extraction: 80% EXTRACTED · 20% INFERRED · 0% AMBIGUOUS · INFERRED: 824 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `46d7bfed`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- case-string-utilities.js
- color-tools.js
- assets-tools.js
- image-editor.js
- h
- effects-tools.js
- developer-tools.js
- mount
- layout-tools.js
- dtkIsPlainObject
- typography-tools.js
- fakeInt
- commit
- frontend.test.js
- canvasOf
- hr-tools.js
- pdf-editor.js
- FakeTestDataGenerator
- DeveloperToolkit
- addCanvas
- cropBounds
- resizeArtboard
- capture
- server.js
- exportImage
- GeneratorTool
- package.json
- sync-engine.test.js
- parseColor
- exportPdf
- design-system.js
- runFileSharingWorker
- case-string-utilities.test.js
- image-editor.test.js
- pdf-editor.test.js
- design-system.test.js
- assets-tools.test.js
- sync-engine.js
- verifySignature
- task
- createEngine
- color-tools.test.js
- parseXmlTree
- developer-tools.test.js
- XmlTree
- effects-tools.test.js
- layout-tools.test.js
- applyMarkdown
- layoutEdits
- typography-tools.test.js
- rankRasterFonts
- ObjectStub
- shortcuts
- markRegion
- Text
- invite-qr.js
- createSyncServer
- Textbox
- drawAnnotationText
- voice-commands.test.js
- ApiTester
- voice-commands.js
- fakeStringFromPattern
- ref_node_assert

## God Nodes (most connected - your core abstractions)
1. `DeveloperToolkit()` - 58 edges
2. `h()` - 58 edges
3. `canvasOf()` - 50 edges
4. `mount()` - 50 edges
5. `CaseStringUtilities()` - 48 edges
6. `commit()` - 46 edges
7. `ApiTester()` - 32 edges
8. `YamlJsonConverter()` - 31 edges
9. `FakeTestDataGenerator()` - 30 edges
10. `AssetsTools()` - 29 edges

## Surprising Connections (you probably didn't know these)
- `createSyncServer()` --calls--> `createEngine()`  [EXTRACTED]
  Backend/server.js → sync-engine.js
- `createSyncServer()` --calls--> `mergeRecords()`  [EXTRACTED]
  Backend/server.js → sync-engine.js
- `createSyncServer()` --calls--> `recordsEqual()`  [EXTRACTED]
  Backend/server.js → sync-engine.js
- `createSyncServer()` --calls--> `validRecords()`  [EXTRACTED]
  Backend/server.js → sync-engine.js
- `peer()` --calls--> `createEngine()`  [EXTRACTED]
  Backend/sync-engine.test.js → sync-engine.js

## Import Cycles
- None detected.

## Communities (64 total, 3 thin omitted)

### Community 0 - "case-string-utilities.js"
Cohesion: 0.06
Nodes (75): analyzeText(), applyOperation(), applyPipeline(), Btn(), CaseStringUtilities(), addPipelineStep(), applySubfeature(), chooseTool() (+67 more)

### Community 1 - "color-tools.js"
Cohesion: 0.08
Nodes (76): clamp(), clamp255(), cmykToRgb(), ColorField(), onText(), colorScale(), ColorTools(), applyPreset() (+68 more)

### Community 2 - "assets-tools.js"
Cohesion: 0.07
Nodes (74): applyIconColor(), AssetsTools(), applySubfeature(), copyIcon(), copyText(), done(), fallback(), downloadBlob() (+66 more)

### Community 3 - "image-editor.js"
Cohesion: 0.04
Nodes (56): addArcText(), addBrandLogo(), addMeme(), addObject(), addSticker(), anchorTextBaseline(), applyPresetLink(), applySubfeature() (+48 more)

### Community 4 - "h"
Cohesion: 0.06
Nodes (46): byteLength(), collectMatches(), copyText(), decodeHtmlText(), decodeUrlText(), downloadText(), ecValueRow(), EncodeDecodeTool() (+38 more)

### Community 5 - "effects-tools.js"
Cohesion: 0.10
Nodes (62): blobPath(), blobPoints(), blobSvg(), borderRadiusCss(), buildBoxShadow(), buildGlassCss(), buildNeumorphismCss(), clamp() (+54 more)

### Community 6 - "developer-tools.js"
Cohesion: 0.06
Nodes (59): buildJwt(), buildSampleJwt(), bumpSemVer(), bytesToUtf8(), coerceCell(), collectXmlPaths(), compareSemVer(), countXmlElements() (+51 more)

### Community 7 - "mount"
Cohesion: 0.12
Nodes (51): close(), escape(), mount(), accept(), applySignal(), attachChannel(), button(), checkSpace() (+43 more)

### Community 8 - "layout-tools.js"
Cohesion: 0.11
Nodes (44): aspectRatioLabel(), buildFlexCss(), buildGridCss(), clamp(), cssVariablesForSpacing(), finiteOr(), formatNumber(), frameDimensions() (+36 more)

### Community 9 - "dtkIsPlainObject"
Cohesion: 0.07
Nodes (37): dtkCamel(), dtkIsPlainObject(), dtkPascal(), dtkSchemaTypeMatches(), dtkSnake(), dtkTypeOf(), generateCodeFromJson(), jsonToCSharp() (+29 more)

### Community 10 - "typography-tools.js"
Cohesion: 0.12
Nodes (41): bestWeight(), clamp(), cssForScale(), cssRuleForScaleEntry(), ensureGoogleFonts(), filterPairings(), finiteOr(), fluidCssText() (+33 more)

### Community 11 - "fakeInt"
Cohesion: 0.25
Nodes (23): fakeAge(), fakeDateOfBirth(), fakeDigitString(), fakeEmailParts(), fakeFormatDateUTC(), fakeInt(), fakePasswordFromRng(), fakePhone() (+15 more)

### Community 12 - "commit"
Cohesion: 0.09
Nodes (41): addQuickOverlay(), alignRects(), applyAlign(), applyDistribute(), applyDpi(), applyEffectStroke(), applyGlow(), applyGradient() (+33 more)

### Community 13 - "frontend.test.js"
Cohesion: 0.05
Nodes (19): actionSource, assert, features, featureSource, fs, holdSource, holdTools, context (+11 more)

### Community 14 - "canvasOf"
Cohesion: 0.11
Nodes (36): addDateStamp(), applyBrushBlur(), applyCrop(), applyEffect(), applyMaskedBlur(), applyResize(), background(), bake() (+28 more)

### Community 15 - "hr-tools.js"
Cohesion: 0.10
Nodes (52): analyzeSurveyResponses(), BarRow(), blankQuestion(), castVote(), copyText(), createPoll(), createSurveyTemplate(), decodePollCode() (+44 more)

### Community 16 - "pdf-editor.js"
Cohesion: 0.09
Nodes (16): addObject(), applySubfeature(), close(), decoratePages(), down(), duplicateSelection(), eraseAt(), escape() (+8 more)

### Community 17 - "FakeTestDataGenerator"
Cohesion: 0.08
Nodes (33): createSeededRandom(), defaultFakeFields(), fakeClone(), fakeCsvCell(), fakeFieldLabel(), fakeHintForName(), fakeIsPlainObject(), fakeNameTokens() (+25 more)

### Community 18 - "DeveloperToolkit"
Cohesion: 0.17
Nodes (40): Btn(), DeveloperToolkit(), applySubfeature(), copyOut(), onSubfeature(), renderActive(), renderCodegen(), renderConvert() (+32 more)

### Community 19 - "addCanvas"
Cohesion: 0.19
Nodes (20): addCanvas(), applyStoryTemplate(), aspectCrop(), batchWatermark(), choose(), collage(), decode(), duplicateSlide() (+12 more)

### Community 20 - "cropBounds"
Cohesion: 0.13
Nodes (19): applyBlurRegion(), applyRegion(), backgroundPatch(), beginBrush(), beginRegion(), cropBounds(), detectText(), endRegion() (+11 more)

### Community 21 - "resizeArtboard"
Cohesion: 0.13
Nodes (19): adjustedCanvas(), applyArtboard(), applyColorAdjustments(), applyColorMatrix(), artboardFor(), clamp01(), clamp255(), displayZoom() (+11 more)

### Community 22 - "capture"
Cohesion: 0.17
Nodes (19): addSticky(), alignToPage(), capture(), convertToTextbox(), deleteSelection(), editLinkedText(), editText(), expandOnPointer() (+11 more)

### Community 23 - "server.js"
Cohesion: 0.13
Nodes (10): createFileSharing(), { createHmac, timingSafeEqual }, iceConfiguration(), WebSocket, { diffChars }, fs, http, path (+2 more)

### Community 24 - "exportImage"
Cohesion: 0.20
Nodes (18): autoCompress(), trial(), compress(), download(), encode(), encodingError(), exportImage(), exportPdf() (+10 more)

### Community 25 - "GeneratorTool"
Cohesion: 0.16
Nodes (17): Check(), generatePassword(), generateUlid(), GeneratorTool(), cycleSecretBytes(), cycleSecretFormat(), regeneratePassword(), regenerateSecret() (+9 more)

### Community 26 - "package.json"
Cohesion: 0.14
Nodes (15): author, dependencies, diff@^9.0.0, ws@^8.21.0, description, keywords, license, main (+7 more)

### Community 27 - "sync-engine.test.js"
Cohesion: 0.18
Nodes (12): assert, connect(), deviceRoom(), connect(), { diffChars }, empty(), { once }, paired() (+4 more)

### Community 28 - "parseColor"
Cohesion: 0.19
Nodes (15): addSwatch(), applyBrandColor(), applyColorInput(), clampByte(), contrastRatio(), hexToRgb(), hslToRgb(), paletteFromImage() (+7 more)

### Community 29 - "exportPdf"
Cohesion: 0.16
Nodes (13): completeUnlock(), compressPdf(), download(), exportPageImages(), exportPdf(), exportSelection(), exportSize(), filledDocument() (+5 more)

### Community 30 - "design-system.js"
Cohesion: 0.10
Nodes (45): buildTokens(), clamp(), colorScale(), contrastChecksFor(), contrastRatio(), DesignSystemStudio(), applySubfeature(), copyText() (+37 more)

### Community 31 - "runFileSharingWorker"
Cohesion: 0.30
Nodes (13): runFileSharingWorker(), chain(), chunkLength(), get(), hash(), hex(), initialize(), load() (+5 more)

### Community 32 - "case-string-utilities.test.js"
Cohesion: 0.15
Nodes (6): assert, fs, path, source, test, vm

### Community 33 - "image-editor.test.js"
Cohesion: 0.15
Nodes (8): assert, context, fs, path, pixelCanvas(), canvas, test, vm

### Community 34 - "pdf-editor.test.js"
Cohesion: 0.15
Nodes (8): assert, context, fs, path, source, test, vm, Worker

### Community 35 - "design-system.test.js"
Cohesion: 0.20
Nodes (6): assert, fs, path, source, test, vm

### Community 36 - "assets-tools.test.js"
Cohesion: 0.20
Nodes (8): assert, fs, helpers(), loadApi(), path, source, test, vm

### Community 37 - "sync-engine.js"
Cohesion: 0.24
Nodes (9): finalBoardHarness(), merge(), replace(), flatten(), mergeRecords(), mergeRegister(), recordsEqual(), settleRecords() (+1 more)

### Community 38 - "verifySignature"
Cohesion: 0.22
Nodes (10): derBytes(), distinguishedName(), importTrustFiles(), loadPki(), pdfDate(), readTrustFile(), signatureOutcome(), verifyCertificateTrust() (+2 more)

### Community 39 - "task"
Cohesion: 0.25
Nodes (11): embeddedFontBytes(), find(), extract(), importFiles(), loadCore(), loadFont(), loadScript(), newPage() (+3 more)

### Community 40 - "createEngine"
Cohesion: 0.44
Nodes (11): createEngine(), additions(), capture(), inspect(), joinedText(), materialize(), relatedKeys(), resolve() (+3 more)

### Community 41 - "color-tools.test.js"
Cohesion: 0.20
Nodes (6): assert, fs, path, source, test, vm

### Community 42 - "parseXmlTree"
Cohesion: 0.67
Nodes (4): parseXmlAttributes(), parseXmlTree(), addText(), parent()

### Community 43 - "developer-tools.test.js"
Cohesion: 0.20
Nodes (7): assert, fs, path, source, test, vm, RFC-6238

### Community 44 - "XmlTree"
Cohesion: 0.40
Nodes (10): xmlTagColor(), XmlTree(), childElements(), closeTagNode(), openTagNodes(), pushRow(), renderElement(), renderNode() (+2 more)

### Community 45 - "effects-tools.test.js"
Cohesion: 0.20
Nodes (6): assert, fs, path, source, test, vm

### Community 46 - "layout-tools.test.js"
Cohesion: 0.22
Nodes (6): assert, fs, path, source, test, vm

### Community 47 - "applyMarkdown"
Cohesion: 0.22
Nodes (10): applyMarkdown(), changePages(), clearSelection(), editPageMarkdown(), escapeMarkdown(), layoutSource(), pageMarkdown(), pdfFields() (+2 more)

### Community 48 - "layoutEdits"
Cohesion: 0.24
Nodes (10): createReplacement(), layoutEdits(), markdownBlocks(), inline(), walk(), parseLayoutSource(), replacementObjects(), replaceText() (+2 more)

### Community 49 - "typography-tools.test.js"
Cohesion: 0.22
Nodes (6): assert, fs, path, source, test, vm

### Community 50 - "rankRasterFonts"
Cohesion: 0.28
Nodes (9): compareInk(), fontAvailable(), inkBounds(), inkMask(), matchRasterFont(), rankRasterFonts(), renderFontSample(), scoreFontCandidate() (+1 more)

### Community 52 - "shortcuts"
Cohesion: 0.33
Nodes (7): continueList(), growSticky(), indentLines(), romanMarker(), setTextValue(), shortcuts(), transformLines()

### Community 53 - "markRegion"
Cohesion: 0.29
Nodes (7): editPageText(), groupTextTargets(), intersectsBox(), markRegion(), textMark(), textTargetAt(), up()

### Community 55 - "invite-qr.js"
Cohesion: 0.47
Nodes (3): imageFor(), InviteQr(), widget()

### Community 56 - "createSyncServer"
Cohesion: 0.70
Nodes (5): createSyncServer(), broadcastPeers(), commitStatus(), failCommit(), send()

### Community 58 - "drawAnnotationText"
Cohesion: 0.50
Nodes (5): annotationFont(), drawAnnotationText(), paragraphGap(), patchFabricText(), textBaseline()

### Community 59 - "voice-commands.test.js"
Cohesion: 0.18
Nodes (11): api(), assert, CARDS, COLS, FEATURES, fs, parse(), path (+3 more)

### Community 60 - "ApiTester"
Cohesion: 0.09
Nodes (31): ApiTester(), applySubfeature(), generateCurl(), importCurl(), onSubfeature(), openCurl(), recordHistory(), send() (+23 more)

### Community 61 - "voice-commands.js"
Cohesion: 0.21
Nodes (25): cardResult(), cleanTitle(), columnTokenPool(), commonPrefixLen(), contentTokens(), editDistance(), featureLabel(), featurePhrases() (+17 more)

### Community 62 - "fakeStringFromPattern"
Cohesion: 0.42
Nodes (12): fakeStringFromPattern(), fail(), parseAlternation(), parseAtom(), parseClass(), addChar(), addPool(), parseClassChar() (+4 more)

### Community 63 - "ref_node_assert"
Cohesion: 0.20
Nodes (6): assert, fs, path, source, test, vm

## Knowledge Gaps
- **1 isolated node(s):** `RFC-6238`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 286 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `DeveloperToolkit()` connect `DeveloperToolkit` to `h`, `developer-tools.js`, `dtkIsPlainObject`, `FakeTestDataGenerator`, `ApiTester`?**
  _High betweenness centrality (0.004) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `DeveloperToolkit()` (e.g. with `developer-tools.js` and `onSubfeature()`) actually correct?**
  _`DeveloperToolkit()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-6238` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `case-string-utilities.js` be split into smaller, more focused modules?**
  _Cohesion score 0.056910569105691054 - nodes in this community are weakly interconnected._
- **Why does `FakeTestDataGenerator()` connect `FakeTestDataGenerator` to `h`, `developer-tools.js`, `fakeInt`, `DeveloperToolkit`, `GeneratorTool`?**
  _High betweenness centrality (0.003) - this node is a cross-community bridge._
- **Are the 11 inferred relationships involving `CaseStringUtilities()` (e.g. with `case-string-utilities.js` and `Btn()`) actually correct?**
  _`CaseStringUtilities()` has 11 INFERRED edges - model-reasoned connections that need verification._
- **Should `color-tools.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08037974683544304 - nodes in this community are weakly interconnected._