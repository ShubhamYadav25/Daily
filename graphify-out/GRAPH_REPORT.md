# Graph Report - Daily  (2026-12-17)

## Corpus Check
- 55 files · ~449,913 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 3)

## Summary
- 2195 nodes · 5587 edges · 85 communities (81 shown, 4 thin omitted)
- Extraction: 81% EXTRACTED · 19% INFERRED · 0% AMBIGUOUS · INFERRED: 1045 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `68a4d075`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- h
- case-string-utilities.js
- assets-tools.js
- image-editor.js
- color-tools.js
- ApiTester
- effects-tools.js
- hr-tools.js
- mount
- design-system.js
- layout-tools.js
- typography-tools.js
- dtkIsPlainObject
- frontend.test.js
- commit
- FakeTestDataGenerator
- createOrgService
- code-highlight.js
- canvasOf
- scene
- pdf-editor.js
- developer-tools.js
- voice-commands.js
- server.js
- addCanvas
- cropBounds
- package.json
- sync-engine.test.js
- JsonTree
- resizeArtboard
- capture
- GeneratorTool
- exportPdf
- runFileSharingWorker
- parseColor
- case-string-utilities.test.js
- image-editor.test.js
- pdf-editor.test.js
- voice-commands.test.js
- createEngine
- task
- ref_node_fs
- assets-tools.test.js
- ref_node_path
- ref_node_assert
- applyMarkdown
- layoutEdits
- verifySignature
- code-highlight.test.js
- layout-tools.test.js
- typography-tools.test.js
- shortcuts
- canvasToBlobPromise
- ObjectStub
- invite-qr.js
- Text
- createSyncServer
- drawAnnotationText
- Textbox
- Splitwise
- personal-tools.js
- XmlTree
- rankRasterFonts
- ref_node_test
- ref_node_vm
- createSyncServer
- scanShapeFor
- personal-tools.test.js
- context
- ScrumPoker
- ref_node_assert
- ref_node_assert
- h
- markRegion
- Vault
- h
- personal-conversion.test.js
- conversionCanvas
- ref_node_assert
- officeFileToPagesLines
- createSealedVault
- dtkPascal
- fakeInt
- XmlFormatter
- decodeTiffImageData

## God Nodes (most connected - your core abstractions)
1. `createOrgService()` - 65 edges
2. `h()` - 65 edges
3. `DeveloperToolkit()` - 58 edges
4. `runConversion()` - 56 edges
5. `mount()` - 53 edges
6. `canvasOf()` - 50 edges
7. `CaseStringUtilities()` - 48 edges
8. `fail()` - 47 edges
9. `Splitwise()` - 47 edges
10. `commit()` - 46 edges

## Surprising Connections (you probably didn't know these)
- `service()` --calls--> `createOrgService()`  [EXTRACTED]
  tests/personal-data.test.js → Backend/org.js
- `createSyncServer()` --calls--> `createEngine()`  [EXTRACTED]
  Backend/server.js → src/core/sync-engine.js
- `createSyncServer()` --calls--> `mergeRecords()`  [EXTRACTED]
  Backend/server.js → src/core/sync-engine.js
- `createSyncServer()` --calls--> `recordsEqual()`  [EXTRACTED]
  Backend/server.js → src/core/sync-engine.js
- `createSyncServer()` --calls--> `validRecords()`  [EXTRACTED]
  Backend/server.js → src/core/sync-engine.js

## Import Cycles
- None detected.

## Communities (85 total, 4 thin omitted)

### Community 0 - "h"
Cohesion: 0.07
Nodes (35): Check(), copyText(), decodeHtmlText(), decodeUrlText(), ecValueRow(), EncodeDecodeTool(), encodeHtmlText(), encodeUrlText() (+27 more)

### Community 1 - "case-string-utilities.js"
Cohesion: 0.06
Nodes (75): analyzeText(), applyOperation(), applyPipeline(), Btn(), CaseStringUtilities(), addPipelineStep(), applySubfeature(), chooseTool() (+67 more)

### Community 2 - "assets-tools.js"
Cohesion: 0.07
Nodes (74): applyIconColor(), AssetsTools(), applySubfeature(), copyIcon(), copyText(), done(), fallback(), downloadBlob() (+66 more)

### Community 3 - "image-editor.js"
Cohesion: 0.04
Nodes (56): addArcText(), addBrandLogo(), addMeme(), addObject(), addSticker(), anchorTextBaseline(), applyPresetLink(), applySubfeature() (+48 more)

### Community 4 - "color-tools.js"
Cohesion: 0.08
Nodes (76): clamp(), clamp255(), cmykToRgb(), ColorField(), onText(), colorScale(), ColorTools(), applyPreset() (+68 more)

### Community 5 - "ApiTester"
Cohesion: 0.08
Nodes (35): ApiTester(), applySubfeature(), generateCurl(), importCurl(), onSubfeature(), openCurl(), recordHistory(), send() (+27 more)

### Community 6 - "effects-tools.js"
Cohesion: 0.10
Nodes (62): blobPath(), blobPoints(), blobSvg(), borderRadiusCss(), buildBoxShadow(), buildGlassCss(), buildNeumorphismCss(), clamp() (+54 more)

### Community 7 - "hr-tools.js"
Cohesion: 0.09
Nodes (62): analyzeSurveyResponses(), BarRow(), blankQuestion(), buildPollShareUrl(), buildSurveyShareUrl(), castVote(), copyText(), createPoll() (+54 more)

### Community 8 - "mount"
Cohesion: 0.11
Nodes (55): close(), escape(), mount(), accept(), applySignal(), attachChannel(), button(), checkSpace() (+47 more)

### Community 9 - "design-system.js"
Cohesion: 0.10
Nodes (45): buildTokens(), clamp(), colorScale(), contrastChecksFor(), contrastRatio(), DesignSystemStudio(), applySubfeature(), copyText() (+37 more)

### Community 10 - "layout-tools.js"
Cohesion: 0.09
Nodes (48): PillSelect(), chooseAt(), moveHighlight(), onTriggerKeyDown(), aspectRatioLabel(), buildFlexCss(), buildGridCss(), clamp() (+40 more)

### Community 11 - "typography-tools.js"
Cohesion: 0.12
Nodes (41): bestWeight(), clamp(), cssForScale(), cssRuleForScaleEntry(), ensureGoogleFonts(), filterPairings(), finiteOr(), fluidCssText() (+33 more)

### Community 12 - "dtkIsPlainObject"
Cohesion: 0.11
Nodes (20): dtkIsPlainObject(), dtkSchemaTypeMatches(), dtkTypeOf(), parseJsonPath(), queryJsonPath(), applyBracket(), collectDescendants(), evalJsonPathFilter() (+12 more)

### Community 13 - "frontend.test.js"
Cohesion: 0.05
Nodes (18): actionSource, assert, features, featureSource, fs, holdSource, holdTools, keySource (+10 more)

### Community 14 - "commit"
Cohesion: 0.09
Nodes (41): addQuickOverlay(), alignRects(), applyAlign(), applyDistribute(), applyDpi(), applyEffectStroke(), applyGlow(), applyGradient() (+33 more)

### Community 15 - "FakeTestDataGenerator"
Cohesion: 0.10
Nodes (29): createSeededRandom(), defaultFakeFields(), fakeClone(), fakeCsvCell(), fakeFieldLabel(), fakeIsPlainObject(), FakeTestDataGenerator(), applySubfeature() (+21 more)

### Community 16 - "createOrgService"
Cohesion: 0.06
Nodes (93): AUTH_RATE, cleanAccountKey(), cleanEmail(), cleanName(), cleanPassword(), cleanRole(), cleanRoomId(), clientIp() (+85 more)

### Community 17 - "code-highlight.js"
Cohesion: 0.20
Nodes (31): clikeConfig(), configFor(), escapeHtml(), findMatching(), highlight(), isUrlText(), mergeSets(), normalizeLang() (+23 more)

### Community 18 - "canvasOf"
Cohesion: 0.11
Nodes (36): addDateStamp(), applyBrushBlur(), applyCrop(), applyEffect(), applyMaskedBlur(), applyResize(), background(), bake() (+28 more)

### Community 19 - "scene"
Cohesion: 0.20
Nodes (18): autoCompress(), trial(), compress(), download(), encode(), encodingError(), exportImage(), exportPdf() (+10 more)

### Community 20 - "pdf-editor.js"
Cohesion: 0.09
Nodes (16): addObject(), applySubfeature(), close(), decoratePages(), down(), duplicateSelection(), eraseAt(), escape() (+8 more)

### Community 21 - "developer-tools.js"
Cohesion: 0.06
Nodes (61): base64Encode(), buildHeaders(), buildJwt(), buildRequestHeaders(), buildSampleJwt(), bumpSemVer(), bytesToUtf8(), coerceCell() (+53 more)

### Community 22 - "voice-commands.js"
Cohesion: 0.18
Nodes (29): cardResult(), cleanTitle(), columnTokenPool(), commonPrefixLen(), contentTokens(), editDistance(), featureLabel(), featurePhrases() (+21 more)

### Community 23 - "server.js"
Cohesion: 0.11
Nodes (13): createFileSharing(), { createHmac, timingSafeEqual }, iceConfiguration(), WebSocket, { diffChars }, FEEDBACK_DDL, fs, http (+5 more)

### Community 24 - "addCanvas"
Cohesion: 0.19
Nodes (20): addCanvas(), applyStoryTemplate(), aspectCrop(), batchWatermark(), choose(), collage(), decode(), duplicateSlide() (+12 more)

### Community 25 - "cropBounds"
Cohesion: 0.13
Nodes (19): applyBlurRegion(), applyRegion(), backgroundPatch(), beginBrush(), beginRegion(), cropBounds(), detectText(), endRegion() (+11 more)

### Community 26 - "package.json"
Cohesion: 0.12
Nodes (19): author, dependencies, diff@^9.0.0, pg@^8.23.1, ws@^8.21.0, description, engines, node (+11 more)

### Community 27 - "sync-engine.test.js"
Cohesion: 0.18
Nodes (8): assert, deviceRoom(), empty(), { once }, paired(), peer(), snapshot(), test

### Community 28 - "JsonTree"
Cohesion: 0.36
Nodes (10): escapeRegExp(), JsonTree(), highlight(), keyPrefix(), pushRow(), renderValue(), spacer(), toggleButton() (+2 more)

### Community 29 - "resizeArtboard"
Cohesion: 0.13
Nodes (19): adjustedCanvas(), applyArtboard(), applyColorAdjustments(), applyColorMatrix(), artboardFor(), clamp01(), clamp255(), displayZoom() (+11 more)

### Community 30 - "capture"
Cohesion: 0.17
Nodes (19): addSticky(), alignToPage(), capture(), convertToTextbox(), deleteSelection(), editLinkedText(), editText(), expandOnPointer() (+11 more)

### Community 31 - "GeneratorTool"
Cohesion: 0.17
Nodes (15): generatePassword(), generateUlid(), GeneratorTool(), cycleSecretBytes(), cycleSecretFormat(), regeneratePassword(), regenerateSecret(), passwordEntropy() (+7 more)

### Community 32 - "exportPdf"
Cohesion: 0.16
Nodes (13): completeUnlock(), compressPdf(), download(), exportPageImages(), exportPdf(), exportSelection(), exportSize(), filledDocument() (+5 more)

### Community 33 - "runFileSharingWorker"
Cohesion: 0.30
Nodes (13): runFileSharingWorker(), chain(), chunkLength(), get(), hash(), hex(), initialize(), load() (+5 more)

### Community 34 - "parseColor"
Cohesion: 0.19
Nodes (15): addSwatch(), applyBrandColor(), applyColorInput(), clampByte(), contrastRatio(), hexToRgb(), hslToRgb(), paletteFromImage() (+7 more)

### Community 35 - "case-string-utilities.test.js"
Cohesion: 0.15
Nodes (6): assert, fs, path, source, test, vm

### Community 36 - "image-editor.test.js"
Cohesion: 0.15
Nodes (8): assert, context, fs, path, pixelCanvas(), canvas, test, vm

### Community 37 - "pdf-editor.test.js"
Cohesion: 0.15
Nodes (8): assert, context, fs, path, source, test, vm, Worker

### Community 38 - "voice-commands.test.js"
Cohesion: 0.18
Nodes (11): api(), assert, CARDS, COLS, FEATURES, fs, parse(), path (+3 more)

### Community 39 - "createEngine"
Cohesion: 0.44
Nodes (11): createEngine(), additions(), capture(), inspect(), joinedText(), materialize(), relatedKeys(), resolve() (+3 more)

### Community 40 - "task"
Cohesion: 0.25
Nodes (11): embeddedFontBytes(), find(), extract(), importFiles(), loadCore(), loadFont(), loadScript(), newPage() (+3 more)

### Community 41 - "ref_node_fs"
Cohesion: 0.22
Nodes (6): assert, fs, path, source, test, vm

### Community 42 - "assets-tools.test.js"
Cohesion: 0.20
Nodes (8): assert, fs, helpers(), loadApi(), path, source, test, vm

### Community 43 - "ref_node_path"
Cohesion: 0.22
Nodes (7): RFC-6238, assert, fs, path, source, test, vm

### Community 44 - "ref_node_assert"
Cohesion: 0.22
Nodes (6): assert, fs, path, source, test, vm

### Community 45 - "applyMarkdown"
Cohesion: 0.22
Nodes (10): applyMarkdown(), changePages(), clearSelection(), editPageMarkdown(), escapeMarkdown(), layoutSource(), pageMarkdown(), pdfFields() (+2 more)

### Community 46 - "layoutEdits"
Cohesion: 0.24
Nodes (10): createReplacement(), layoutEdits(), markdownBlocks(), inline(), walk(), parseLayoutSource(), replacementObjects(), replaceText() (+2 more)

### Community 47 - "verifySignature"
Cohesion: 0.24
Nodes (10): derBytes(), distinguishedName(), importTrustFiles(), loadPki(), pdfDate(), readTrustFile(), signatureOutcome(), verifyCertificateTrust() (+2 more)

### Community 48 - "code-highlight.test.js"
Cohesion: 0.22
Nodes (9): api(), assert, classes(), fs, path, roundTrip(), source, test (+1 more)

### Community 49 - "layout-tools.test.js"
Cohesion: 0.22
Nodes (6): assert, fs, path, source, test, vm

### Community 50 - "typography-tools.test.js"
Cohesion: 0.22
Nodes (6): assert, fs, path, source, test, vm

### Community 51 - "shortcuts"
Cohesion: 0.33
Nodes (7): continueList(), growSticky(), indentLines(), romanMarker(), setTextValue(), shortcuts(), transformLines()

### Community 52 - "canvasToBlobPromise"
Cohesion: 0.27
Nodes (13): bmpFromImageData(), canvasToBlobPromise(), encodeConvertedCanvas(), encBmp(), icoAttempt(), step(), encodeUnderTarget(), attempt() (+5 more)

### Community 54 - "invite-qr.js"
Cohesion: 0.47
Nodes (3): imageFor(), InviteQr(), widget()

### Community 56 - "createSyncServer"
Cohesion: 0.24
Nodes (9): merge(), replace(), flatten(), mergeRecords(), mergeRegister(), recordsEqual(), settleRecords(), validRecords() (+1 more)

### Community 57 - "drawAnnotationText"
Cohesion: 0.50
Nodes (5): annotationFont(), drawAnnotationText(), paragraphGap(), patchFabricText(), textBaseline()

### Community 59 - "Splitwise"
Cohesion: 0.12
Nodes (49): accountPayload(), backgroundTheme(), copyText(), downloadText(), ensureMemberNamed(), guestAccountKey(), idFactoryOf(), nextId() (+41 more)

### Community 60 - "personal-tools.js"
Cohesion: 0.04
Nodes (95): applyLosslessPageTransform(), asciiSafe(), assembleSfnt(), audioBufferToWavBytes(), audioContextCtor(), buildTextOutput(), doConvert(), conversionColumnLetter() (+87 more)

### Community 61 - "XmlTree"
Cohesion: 0.40
Nodes (10): xmlTagColor(), XmlTree(), childElements(), closeTagNode(), openTagNodes(), pushRow(), renderElement(), renderNode() (+2 more)

### Community 62 - "rankRasterFonts"
Cohesion: 0.28
Nodes (9): compareInk(), fontAvailable(), inkBounds(), inkMask(), matchRasterFont(), rankRasterFonts(), renderFontSample(), scoreFontCandidate() (+1 more)

### Community 63 - "ref_node_test"
Cohesion: 0.20
Nodes (6): assert, fs, path, source, test, vm

### Community 64 - "ref_node_vm"
Cohesion: 0.20
Nodes (6): assert, fs, path, source, test, vm

### Community 65 - "createSyncServer"
Cohesion: 0.16
Nodes (16): aggregateSurveyAnswers(), createSyncServer(), broadcastPeers(), commitStatus(), failCommit(), feedbackDb(), feedbackFileDbPath(), feedbackFileList() (+8 more)

### Community 66 - "scanShapeFor"
Cohesion: 0.67
Nodes (3): scanHelperHarness(), scanShapeFor(), syntheticScanFrame()

### Community 67 - "personal-tools.test.js"
Cohesion: 0.17
Nodes (9): assert, counter(), fs, path, source, test, tripGroup(), vm (+1 more)

### Community 69 - "ScrumPoker"
Cohesion: 0.11
Nodes (26): generatePokerCode(), normalizePokerCode(), pokerDeckValues(), pokerDefaultRelay(), pokerQrDraw(), pokerShareUrl(), pokerVoteStats(), ScrumPoker() (+18 more)

### Community 70 - "ref_node_assert"
Cohesion: 0.17
Nodes (7): loadEnvFile(), assert, fs, http, os, path, test

### Community 71 - "ref_node_assert"
Cohesion: 0.29
Nodes (3): assert, { once }, test

### Community 72 - "h"
Cohesion: 0.09
Nodes (34): Avatar(), buildGroupInviteText(), centsToInput(), Chip(), computeBalances(), computeSettlements(), Conversion(), clearPreview() (+26 more)

### Community 73 - "markRegion"
Cohesion: 0.29
Nodes (7): editPageText(), groupTextTargets(), intersectsBox(), markRegion(), textMark(), textTargetAt(), up()

### Community 74 - "Vault"
Cohesion: 0.10
Nodes (36): accountScope(), blankEntry(), duplicatePasswordIds(), generatePassword(), isSealedVault(), loadJson(), normalizeVaultEntry(), passwordAgeDays() (+28 more)

### Community 75 - "h"
Cohesion: 0.21
Nodes (36): Btn(), byteLength(), DeveloperToolkit(), applySubfeature(), copyOut(), onSubfeature(), renderActive(), renderCodegen() (+28 more)

### Community 76 - "personal-conversion.test.js"
Cohesion: 0.15
Nodes (8): assert, fs, index, path, source, test, vm, { webcrypto }

### Community 77 - "conversionCanvas"
Cohesion: 0.18
Nodes (14): applyImageOpsCanvas(), conversionCanvas(), isHeicBytes(), isTiffBytes(), loadImageCanvas(), fromBitmap(), fromImageEl(), nativeLoad() (+6 more)

### Community 78 - "ref_node_assert"
Cohesion: 0.18
Nodes (6): assert, GUEST_A, GUEST_B, PersonalFakePool, service(), test

### Community 79 - "officeFileToPagesLines"
Cohesion: 0.12
Nodes (25): columnRefIndex(), convertDataValue(), dataScalar(), dataSplitTopLevel(), linesFromPlainText(), officeDocxLines(), officeFileToPagesLines(), officeOdsRows() (+17 more)

### Community 80 - "createSealedVault"
Cohesion: 0.19
Nodes (16): b64Decode(), b64Encode(), buildGroupShareUrl(), bytesToText(), createSealedVault(), cryptoObj(), defaultRandomInt(), deriveVaultKey() (+8 more)

### Community 81 - "dtkPascal"
Cohesion: 0.16
Nodes (17): dtkCamel(), dtkPascal(), dtkSnake(), generateCodeFromJson(), jsonToCSharp(), typeFor(), jsonToGo(), typeFor() (+9 more)

### Community 82 - "fakeInt"
Cohesion: 0.16
Nodes (36): fakeAge(), fakeDateOfBirth(), fakeDigitString(), fakeEmailParts(), fakeFormatDateUTC(), fakeInt(), fakePasswordFromRng(), fakePhone() (+28 more)

### Community 83 - "XmlFormatter"
Cohesion: 0.15
Nodes (10): collectXmlPaths(), countXmlElements(), parseXmlAttributes(), parseXmlTree(), addText(), parent(), useBodyLight(), useDebouncedEffect() (+2 more)

### Community 84 - "decodeTiffImageData"
Cohesion: 0.21
Nodes (6): decodeTiffImageData(), lzwDecode(), tagNum(), tagValues(), u16(), u32()

## Knowledge Gaps
- **1 isolated node(s):** `RFC-6238`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 386 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `createSyncServer()` connect `createSyncServer` to `ref_node_assert`, `createEngine`, `ref_node_assert`, `createOrgService`, `server.js`, `createSyncServer`, `sync-engine.test.js`?**
  _High betweenness centrality (0.006) - this node is a cross-community bridge._
- **Are the 38 inferred relationships involving `createOrgService()` (e.g. with `org.js` and `addBoardMember()`) actually correct?**
  _`createOrgService()` has 38 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-6238` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `h` be split into smaller, more focused modules?**
  _Cohesion score 0.06859903381642513 - nodes in this community are weakly interconnected._
- **Why does `createEngine()` connect `createEngine` to `createSyncServer`, `createSyncServer`, `sync-engine.test.js`, `server.js`?**
  _High betweenness centrality (0.005) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `DeveloperToolkit()` (e.g. with `developer-tools.js` and `onSubfeature()`) actually correct?**
  _`DeveloperToolkit()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `case-string-utilities.js` be split into smaller, more focused modules?**
  _Cohesion score 0.056910569105691054 - nodes in this community are weakly interconnected._