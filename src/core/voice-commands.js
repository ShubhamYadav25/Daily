/*
 * Daily. — Voice commands (totally free, no API key, no server)
 * ------------------------------------------------------------------
 * Speech-to-text itself is the browser's built-in Web Speech API
 * (`webkitSpeechRecognition` in Chrome / Edge / Android Chrome) —
 * see index.html, which owns the microphone. This module is only the
 * pure, testable part: turning one recognised sentence into an intent
 * the board can execute:
 *
 *   "move Fix login bug to done"      -> move-card
 *   "move fix log to done"            -> move-card (first words only)
 *   "move this card to done"          -> move-card (the open card)
 *   "create card Buy milk"            -> create-card
 *   "open card fix log"               -> open-card (partial name)
 *   "open json formatter"             -> open-feature (json)
 *   "open json formater"              -> open-feature (typo/mis-heard)
 *   "go to board" / "search for milk" -> navigate / search
 *
 * Matching is deliberately forgiving because people speak a few first
 * words of a title, mispronounce things (the recogniser returns a
 * wrong-but-close word), and name tools loosely. Cards and features
 * share one fuzzy token matcher (exact / prefix / stem / edit-distance
 * / soundex), and when the top candidates tie within a small margin
 * the result is `ambiguous` with the candidates instead of guessing:
 * say a distinguishing word to pick one.
 *
 * Exposes `window.DailyVoiceCommands`. See voice-commands.test.js.
 */
(function () {
    'use strict';

    /* ── Normalisation ─────────────────────────────────────── */

    function normalize(text) {
        return String(text == null ? '' : text)
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim().replace(/\s+/g, ' ');
    }

    function tokens(text) {
        var n = normalize(text);
        return n ? n.split(' ') : [];
    }

    var STOPWORDS = {};
    ['the', 'a', 'an', 'tool', 'tools', 'panel', 'please', 'open', 'show', 'launch', 'go', 'to', 'window', 'app', 'page', 'feature', 'utility', 'utilities',
        /* Hinglish connectors/fillers + ASR split artefacts ("scan or") */
        'or', 'ji', 'ka', 'ki', 'ke', 'hai', 'do', 'arre', 'yaar', 'bhai'].forEach(function (w) { STOPWORDS[w] = true; });

    function contentTokens(text) {
        return tokens(text).filter(function (t) { return !STOPWORDS[t]; });
    }

    /* ── Fuzzy single-word matching ──────────────────────────
       One similarity scorer used for card titles, column names and
       tool names alike. People say "log" for "login", the recogniser
       returns "jason" for "json" or "formater" for "formatter". */

    function commonPrefixLen(a, b) {
        var n = Math.min(a.length, b.length), i = 0;
        while (i < n && a.charAt(i) === b.charAt(i)) i++;
        return i;
    }

    function editDistance(a, b) {
        var m = a.length, n = b.length;
        if (!m) return n;
        if (!n) return m;
        var prev = [], cur = [], i, j;
        for (j = 0; j <= n; j++) prev[j] = j;
        for (i = 1; i <= m; i++) {
            cur[0] = i;
            for (j = 1; j <= n; j++) {
                var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            }
            var tmp = prev; prev = cur; cur = tmp;
        }
        return prev[n];
    }

    function soundex(word) {
        var codes = { b: '1', f: '1', p: '1', v: '1', c: '2', g: '2', j: '2', k: '2', q: '2', s: '2', x: '2', z: '2', d: '3', t: '3', l: '4', m: '5', n: '5', r: '6' };
        var w = String(word || '').toLowerCase(), out = [], last = '';
        for (var i = 0; i < w.length; i++) {
            var ch = w.charAt(i), code = codes[ch] || '';
            if (i === 0) { out.push(ch.toUpperCase()); last = code; continue; }
            if (code && code !== last) out.push(code);
            if (ch !== 'h' && ch !== 'w') last = code;
        }
        return (out.join('') + '000').slice(0, 4);
    }

    function isSubsequence(needle, haystack) {
        var i = 0;
        for (var j = 0; j < haystack.length && i < needle.length; j++) {
            if (haystack.charAt(j) === needle.charAt(i)) i++;
        }
        return i >= needle.length;
    }

    /* 0..1 similarity of two single words. */
    function tokenMatchScore(q, t) {
        if (!q || !t) return 0;
        q = String(q).toLowerCase(); t = String(t).toLowerCase();
        /* phonetic folds for common mis-hearings ("foto"==photo,
           "wideo"==video) — scorer-local only, never in normalize()
           (which would corrupt keywords like "move" -> "mowe") */
        q = q.replace(/ph/g, 'f').replace(/v/g, 'w');
        t = t.replace(/ph/g, 'f').replace(/v/g, 'w');
        if (q === t) return 1;
        var minLen = Math.min(q.length, t.length);
        var cp = commonPrefixLen(q, t);
        /* one word is a spoken prefix of the other: "log" -> "login" */
        if (cp === minLen && cp >= 3) return 0.9;
        /* shared stem: "formatter"/"format", "logging"/"login" */
        if (cp >= 4 && cp >= minLen * 0.6) return 0.75;
        var d = editDistance(q, t);
        /* one-letter typo / mis-hearing: "jason"->"json", "formater".
           3-letter words are exempt: "bug" must not fuzzy-match "buy" */
        if (d === 1 && minLen >= 4) return 0.8;
        if (d === 2 && minLen >= 6) return 0.65;
        if (q.length >= 3 && q.length * 2 >= t.length && isSubsequence(q, t)) return 0.6;
        /* sounds alike: "dun" -> "done" */
        if (q.charAt(0) === t.charAt(0) && soundex(q) === soundex(t)) return 0.55;
        return 0;
    }

    /* Best token-match average of `queryTokens` against `pool`. */
    function tokenCoverage(queryTokens, pool) {
        if (!queryTokens.length || !pool.length) return 0;
        var total = 0;
        queryTokens.forEach(function (qt) {
            var best = 0;
            pool.forEach(function (pt) { var s = tokenMatchScore(qt, pt); if (s > best) best = s; });
            total += best;
        });
        return total / queryTokens.length;
    }

    /* ── Columns ───────────────────────────────────────────── */

    /* Spoken shorthands for the default columns (any custom column
       still matches by its own label/id, fuzzily). */
    var COLUMN_ALIASES = [
        { words: ['done', 'completed', 'complete', 'finished'], label: 'done' },
        { words: ['todo', 'to do'], label: 'todo' },
        { words: ['in progress', 'inprogress', 'inprog', 'doing', 'progress', 'working on'], label: 'in progress' },
        { words: ['discussion', 'discuss', 'discussing'], label: 'discussion' }
    ];

    function columnTokenPool(col) {
        var pool = contentTokens(col.label).concat(tokens(col.id));
        var labelNorm = normalize(col.label);
        COLUMN_ALIASES.forEach(function (aliasGroup) {
            if (aliasGroup.label === labelNorm) {
                /* single-word aliases only fuzzily ("doing"); a word from a
                   phrase like "working on" must not swallow "to work" titles */
                aliasGroup.words.forEach(function (w) { if (w.indexOf(' ') === -1) pool = pool.concat(tokens(w)); });
            }
        });
        return pool.filter(function (v, i, arr) { return arr.indexOf(v) === i; });
    }

    function findColumn(cols, query, strongOnly) {
        if (!cols || !cols.length || !query) return null;
        var q = normalize(query);
        var list = cols.filter(function (c) { return c && !c.hidden; });
        if (!list.length) list = cols;
        var i, normLabel;
        /* 1. exact label or id */
        for (i = 0; i < list.length; i++) {
            if (normalize(list[i].label) === q || normalize(list[i].id) === q) return list[i];
        }
        /* 2. spoken alias ("doing" -> In Progress, "completed" -> Done) */
        for (i = 0; i < COLUMN_ALIASES.length; i++) {
            if (COLUMN_ALIASES[i].words.indexOf(q) !== -1) {
                for (var j = 0; j < list.length; j++) {
                    normLabel = normalize(list[j].label);
                    if (normLabel === COLUMN_ALIASES[i].label || COLUMN_ALIASES[i].words.indexOf(normLabel) !== -1) return list[j];
                }
            }
        }
        /* 3. one contains the other ("rev" -> Review) */
        for (i = 0; i < list.length; i++) {
            normLabel = normalize(list[i].label);
            if (normLabel && (q.indexOf(normLabel) !== -1 || normLabel.indexOf(q) !== -1)) return list[i];
        }
        if (strongOnly) return null;
        /* 4. fuzzy token coverage ("dun" -> Done, "inprog" variants) */
        var qt = contentTokens(q), best = null, bestScore = 0;
        list.forEach(function (col) {
            var score = tokenCoverage(qt, columnTokenPool(col));
            if (score > bestScore) { bestScore = score; best = col; }
        });
        return bestScore >= 0.5 ? best : null;
    }

    /* ── Cards ─────────────────────────────────────────────── */

    function flattenCards(cols, cards) {
        var out = [];
        (cols || []).forEach(function (col) {
            ((cards || {})[col.id] || []).forEach(function (card) {
                if (card && !card.hidden) out.push({ card: card, colId: col.id, colLabel: col.label });
            });
        });
        return out;
    }

    /* Score one card title against the spoken words. People usually
       say the first word or two, so matches at the start of the title
       and consecutive matches score higher than scattered ones. */
    function scoreCardTitle(qNorm, qTokens, title) {
        var titleNorm = normalize(title);
        var titleTokens = tokens(title);
        if (!qNorm || !titleNorm) return 0;
        if (titleNorm === qNorm) return 100;
        if (titleNorm.indexOf(qNorm) === 0) return 94;          /* spoken words are the title's first words */
        var joinedTitle = titleNorm.replace(/ /g, '');
        var joinedQuery = qNorm.replace(/ /g, '');
        if (joinedQuery.length >= 4 && joinedTitle.indexOf(joinedQuery) === 0) return 88; /* "fixlogin" */
        /* initials spoken as one word: "flb" -> Fix Login Bug */
        if (qTokens.length === 1 && qTokens[0].length >= 2) {
            var initials = titleTokens.map(function (t) { return t.charAt(0); }).join('');
            if (initials.indexOf(qTokens[0]) === 0) return 85;
        }
        var used = {}, matchedWeight = 0, exactHits = 0, positions = [];
        qTokens.forEach(function (qt) {
            var best = 0, bestIdx = -1;
            titleTokens.forEach(function (tt, idx) {
                if (used[idx]) return;
                var s = tokenMatchScore(qt, tt);
                if (s > best) { best = s; bestIdx = idx; }
            });
            if (best >= 0.55 && bestIdx !== -1) {
                used[bestIdx] = true;
                matchedWeight += best;
                if (best === 1) exactHits++;
                positions.push(bestIdx);
            }
        });
        if (!positions.length) return 0;
        var coverage = matchedWeight / qTokens.length;
        if (coverage < 0.5) return 0;
        var score = coverage * 68 + exactHits * 4;
        positions.sort(function (a, b) { return a - b; });
        if (positions[0] === 0) score += 12;                   /* match starts at first word */
        else if (positions[0] === 1) score += 6;
        var consecutive = true;
        for (var i = 1; i < positions.length; i++) if (positions[i] !== positions[i - 1] + 1) consecutive = false;
        if (consecutive && positions[0] === 0) score += 10;    /* spoken words run consecutively from the start */
        else if (consecutive) score += 4;
        return Math.min(98, Math.round(score));
    }

    /* Sorted best-first: [{cardId,colId,title,fromLabel,score}] */
    function findCards(flat, query) {
        var qNorm = normalize(query), qTokens = contentTokens(query);
        if (!qNorm) return [];
        if (!qTokens.length) qTokens = tokens(query);
        return (flat || []).map(function (hit) {
            return {
                cardId: hit.card.id, colId: hit.colId, title: hit.card.task,
                fromLabel: hit.colLabel,
                score: scoreCardTitle(qNorm, qTokens, hit.card.task)
            };
        }).filter(function (h) { return h.score >= 40; })
          .sort(function (a, b) { return b.score - a.score; });
    }

    /* ── Features / tools ──────────────────────────────────── */

    /* Spoken names -> APP_FEATURES id (labels in index.html). Every
       feature is listed, plus loose spoken variants; the generic
       fuzzy matcher below also works from the live label/id, so a
       mis-heard or partial name still lands on the right tool. */
    var FEATURE_ALIASES = {
        'personal-vault': ['vault', 'password vault', 'password manager', 'passwords', 'secrets', 'store password'],
        'personal-split': ['splitwise', 'expense tracker', 'group expenses', 'split bills', 'split expenses', 'expenses'],
        'personal-conversion': ['conversion', 'convert files', 'file conversion', 'file converter', 'document converter', 'convert documents'],
        'personal-units': ['units', 'unit converter', 'unit conversion', 'currency converter', 'time zone converter', 'measurements', 'convert units'],
        json: ['json formatter', 'json prettifier', 'json beautifier', 'format json', 'json validator', 'json'],
        xml: ['xml formatter', 'format xml', 'xml'],
        yaml: ['yaml converter', 'yaml to json', 'json to yaml', 'yaml json converter', 'yaml', 'yaml json'],
        sql: ['sql formatter', 'format sql', 'sql'],
        regex: ['regex tester', 'regular expression tester', 'regular expressions', 'regex tool', 'regex'],
        api: ['api tester', 'api request tester', 'api client', 'api tool', 'api'],
        encoding: ['encoding security', 'encoding tool', 'jwt decoder', 'jwt', 'hash tools', 'encode decode tool', 'encoding'],
        fakedata: ['fake test data generator', 'fake data generator', 'test data generator', 'dummy data generator', 'fake data', 'test data'],
        devtoolkit: ['developer toolkit', 'dev toolkit', 'developer tools', 'dev tools', 'toolkit', 'devtoolkit'],
        case: ['case string utilities', 'case utilities', 'string utilities', 'string tools', 'case converter', 'text case'],
        calendar: ['calendar time machine', 'calendar and time machine', 'calendar', 'events calendar', 'events'],
        history: ['time machine', 'board history', 'history'],
        scratch: ['scratch pad', 'scratchpad', 'scratch', 'notes', 'notepad'],
        drawing: ['drawing board', 'drawing', 'draw board', 'draw', 'sketch board'],
        ai: ['ai assistants', 'ai assistant', 'ai tools', 'ai'],
        ocr: ['scanner', 'image to text', 'ocr', 'scan text', 'text from image', 'image text extractor', 'qr scanner', 'barcode scanner', 'qr code scanner', 'scan qr', 'scan barcode', 'scan karo', 'qr', 'barcode'],
        diff: ['diff checker', 'diff tool', 'difference checker', 'compare'],
        base64: ['base64 converter', 'converter tool', 'label converter', 'converter', 'base64'],
        pdf: ['pdf editor', 'pdf annotator', 'pdf tool', 'pdf'],
        image: ['image editor', 'photo editor', 'picture editor', 'image'],
        color: ['color tools', 'colour tools', 'color palette', 'colour palette', 'color tool', 'palette generator', 'color', 'colour'],
        typo: ['typography tools', 'typography tool', 'font tools', 'font finder', 'typography', 'fonts'],
        layout: ['layout spacing', 'layout tools', 'css layout', 'css grid', 'spacing', 'layout'],
        effects: ['visual effects', 'css effects', 'shadow generator', 'effects tool', 'effects'],
        assets: ['assets images', 'assets and images', 'icon search', 'icon library', 'svg optimizer', 'assets'],
        designsystem: ['design system studio', 'design system', 'brand board', 'design'],
        files: ['file sharing', 'share files', 'file share', 'files'],
        diagrams: ['diagrams', 'diagram tool', 'diagram', 'flowchart', 'kroki diagrams', 'kroki'],
        team: ['team activity', 'team panel', 'retrospective board', 'retrospective', 'team'],
        sync: ['device sync', 'sync devices', 'device synchronization', 'sync'],
        collaborate: ['collaborate', 'shared board', 'share board', 'collaboration'],
        conflicts: ['review sync conflicts', 'sync conflicts', 'conflicts'],
        ages: ['refresh ages', 'card ages', 'ages'],
        theme: ['toggle light dark mode', 'dark mode', 'light mode', 'theme'],
        notifications: ['enable notifications', 'notifications'],
        import: ['import json', 'import board', 'import data', 'import'],
        export: ['export json', 'export board', 'export data', 'download board', 'export'],
        install: ['install app', 'install daily', 'install'],
        tools: ['tools menu', 'tools'],
        tour: ['replay tour', 'guided tour', 'walkthrough', 'tour'],
        'hr-survey': ['hr survey builder', 'survey builder', 'survey templates', 'analysis survey', 'hr surveys', 'surveys', 'survey'],
        'hr-poll': ['anonymous polls', 'anonymous poll', 'poll creator', 'create poll', 'polls', 'poll'],
        shortcuts: ['keyboard shortcuts', 'shortcuts'],
        search: ['search'],
        column: ['add column', 'new column', 'column']
    };

    var GENERIC_TOKENS = { tool: 1, tools: 1, formatter: 1, editor: 1, tester: 1, converter: 1, utilities: 1, utility: 1, panel: 1, checker: 1, generator: 1, prettifier: 1, studio: 1 };

    function spacedId(id) {
        var special = { devtoolkit: 'dev toolkit', designsystem: 'design system', fakedata: 'fake data' };
        if (special[id]) return special[id];
        return String(id).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    }

    function featurePhrases(id, featureObj) {
        var phrases = (FEATURE_ALIASES[id] || []).slice();
        if (featureObj && featureObj.label) phrases.push(featureObj.label);
        phrases.push(spacedId(id));
        var seen = {}, out = [];
        phrases.forEach(function (p) {
            var key = normalize(p);
            if (key && !seen[key]) { seen[key] = true; out.push(p); }
        });
        return out;
    }

    function featureLabel(id, byId) {
        if (byId[id] && byId[id].label) return byId[id].label;
        var alias = (FEATURE_ALIASES[id] || [])[0] || spacedId(id);
        return alias.charAt(0).toUpperCase() + alias.slice(1);
    }

    /* Score every known feature against a spoken phrase (shared by
       findFeature and the "did you mean" suggestions). */
    function rankFeatureCandidates(features, phrase) {
        var q = normalize(phrase);
        if (!q) return null;
        var byId = {};
        (features || []).forEach(function (f) { if (f && f.id) byId[f.id] = f; });
        var ids = {};
        Object.keys(byId).forEach(function (id) { ids[id] = true; });
        Object.keys(FEATURE_ALIASES).forEach(function (id) { ids[id] = true; });

        var qContent = contentTokens(q);
        var qDistinctive = qContent.filter(function (t) { return !GENERIC_TOKENS[t] && t.length > 1; });
        var candidates = [];

        Object.keys(ids).forEach(function (id) {
            var phrases = featurePhrases(id, byId[id]);
            var exact = false, contains = false, phraseTokens = [], singleTokens = [];
            var bestPhraseLen = 0;
            phrases.forEach(function (p) {
                var np = normalize(p);
                if (np === q) { exact = true; bestPhraseLen = Math.max(bestPhraseLen, np.length); }
                /* whole-word containment only, so "dev" does not match "device" */
                else if (np.length >= 3 && ((' ' + q + ' ').indexOf(' ' + np + ' ') !== -1 || (' ' + np + ' ').indexOf(' ' + q + ' ') !== -1)) { contains = true; bestPhraseLen = Math.max(bestPhraseLen, np.length); }
                var ctoks = contentTokens(p);
                phraseTokens = phraseTokens.concat(ctoks);
                if (ctoks.length === 1) singleTokens.push(ctoks[0]);
            });
            singleTokens = singleTokens.filter(function (v, i, arr) { return arr.indexOf(v) === i; });
            var universe = phraseTokens.filter(function (v, i, arr) { return arr.indexOf(v) === i; });
            var distinctiveUniverse = universe.filter(function (t) { return !GENERIC_TOKENS[t]; });
            var cov = qDistinctive.length ? tokenCoverage(qDistinctive, distinctiveUniverse) : 0;
            var distinctiveHit = qDistinctive.some(function (qt) {
                return distinctiveUniverse.some(function (ut) { return tokenMatchScore(qt, ut) >= 0.75; });
            });
            /* strongest single-word hit: one clear keyword inside a longer
               sentence ("mujhe json tool chahiye") still names the tool */
            var bestToken = 0;
            qDistinctive.forEach(function (qt) {
                distinctiveUniverse.forEach(function (ut) {
                    var s = tokenMatchScore(qt, ut);
                    /* a 3-letter prefix hit ("rep"->"replay") must not rescue:
                       keyword match needs a substantial token, or an exact one */
                    if (s >= 0.8 && (qt.length >= 4 || s === 1) && s > bestToken) bestToken = s;
                });
            });
            /* best whole-phrase fit incl. generic words: "jason formatter"
               fits the phrase "json formatter" (0.9) far better than any
               YAML phrase that merely contains the token "json" (0.4) */
            var phraseCov = 0;
            phrases.forEach(function (p) {
                var c = tokenCoverage(qContent, contentTokens(p));
                if (c > phraseCov) phraseCov = c;
            });
            var score = exact ? 120 + bestPhraseLen
                : contains ? 95 + Math.min(20, bestPhraseLen)
                : Math.round(cov * 60 + phraseCov * 25 + (distinctiveHit ? 15 : 0));
            candidates.push({
                featureId: id, label: featureLabel(id, byId), score: score,
                exact: exact, contains: contains, cov: cov, distinctiveHit: distinctiveHit, bestToken: bestToken,
                universe: universe, distinctiveUniverse: distinctiveUniverse, singleTokens: singleTokens
            });
        });

        candidates.sort(function (a, b) { return b.score - a.score; });
        return { q: q, qContent: qContent, qDistinctive: qDistinctive, candidates: candidates };
    }

    /* Returns {featureId, score} for a confident match,
       {featureId:null, ambiguous:true, matches:[...]} when several
       tools fit equally (e.g. bare "formatter" -> JSON/XML/SQL), or
       null when nothing recognisable was said. */
    function findFeature(features, phrase) {
        var ranked = rankFeatureCandidates(features, phrase);
        if (!ranked) return null;
        var qDistinctive = ranked.qDistinctive, qContent = ranked.qContent, candidates = ranked.candidates;
        var top = candidates[0];
        if (!top) return null;

        /* exact spoken name (label or known alias) always wins */
        if (top.exact) {
            var exacts = candidates.filter(function (c) { return c.exact; });
            if (exacts.length > 1 && exacts[1].score >= top.score - 4) {
                return { featureId: null, score: top.score, ambiguous: true, exact: true, matches: exacts.slice(0, 5) };
            }
            return { featureId: top.featureId, score: top.score, exact: true };
        }

        /* only generic words spoken ("formatter", "editor", "tool"):
           offer the tools that use that word instead of guessing */
        if (!qDistinctive.length) {
            var genericHits = candidates.filter(function (c) {
                return qContent.some(function (qt) {
                    return c.universe.some(function (ut) { return tokenMatchScore(qt, ut) >= 0.8; });
                });
            });
            if (!genericHits.length) return null;
            if (genericHits.length === 1) return { featureId: genericHits[0].featureId, score: 85 };
            return { featureId: null, score: genericHits[0].score, ambiguous: true, matches: genericHits.slice(0, 5) };
        }

        /* First-word priority: scan spoken words left-to-right; the first
           word with a confident feature match wins ("differ json" ->
           Diff Checker via "differ"~"diff"; only if that word matches
           nothing do we move on to the next word). A word that IS a
           feature's standalone name ("json", "diff", "qr") outranks the
           same token buried inside a longer alias (YAML's "json"). */
        function firstKeywordMatch() {
            for (var ti = 0; ti < qDistinctive.length; ti++) {
                var qt = qDistinctive[ti];
                var hits = [];
                candidates.forEach(function (c) {
                    var tokenHit = 0, singleHit = 0;
                    (c.distinctiveUniverse || []).forEach(function (ut) { var s = tokenMatchScore(qt, ut); if (s > tokenHit) tokenHit = s; });
                    (c.singleTokens || []).forEach(function (st) { var s = tokenMatchScore(qt, st); if (s > singleHit) singleHit = s; });
                    var quality = Math.max(singleHit, tokenHit * 0.85);
                    var qualified = singleHit >= 0.8 || (tokenHit >= 0.8 && (qt.length >= 4 || tokenHit === 1));
                    if (qualified && quality >= 0.8) hits.push({ c: c, quality: quality });
                });
                if (!hits.length) continue;
                hits.sort(function (a, b) { return (b.quality - a.quality) || (b.c.score - a.c.score); });
                if (hits.length > 1 && hits[1].quality >= hits[0].quality - 0.1 && hits[1].c.score >= hits[0].c.score - 6) {
                    return { featureId: null, score: hits[0].c.score, ambiguous: true, matches: hits.slice(0, 5).map(function (h) { return h.c; }) };
                }
                return { featureId: hits[0].c.featureId, score: Math.max(hits[0].c.score, 85) };
            }
            return null;
        }

        /* Keyword rescue: extra words around one strong feature keyword
           dilute whole-sentence coverage below threshold — open the
           feature owning the best-matching distinctive word instead of
           failing the whole sentence. Ambiguous only on a real tie. */
        function keywordRescue() {
            var hits = candidates.filter(function (c) { return c.bestToken >= 0.8; })
                .sort(function (a, b) { return (b.bestToken - a.bestToken) || (b.score - a.score); });
            if (!hits.length) return null;
            if (hits.length > 1 && hits[1].bestToken >= hits[0].bestToken - 0.1 && hits[1].score >= hits[0].score - 6) {
                return { featureId: null, score: hits[0].score, ambiguous: true, matches: hits.slice(0, 5) };
            }
            return { featureId: hits[0].featureId, score: Math.max(hits[0].score, 85) };
        }

        var firstHit = firstKeywordMatch();
        if (firstHit) return firstHit;
        if (!top.distinctiveHit || top.cov < 0.5) return keywordRescue();
        var tied = candidates.filter(function (c) {
            return c !== top && c.distinctiveHit && c.cov >= 0.5 && c.score >= top.score - 6;
        });
        if (tied.length) {
            return { featureId: null, score: top.score, ambiguous: true, matches: [top].concat(tied).slice(0, 5) };
        }
        if (top.bestToken >= 0.8) {
            var kwTies = candidates.filter(function (c) {
                return c !== top && c.bestToken >= top.bestToken - 0.1 && c.score >= top.score - 6;
            });
            if (kwTies.length) {
                return { featureId: null, score: top.score, ambiguous: true, matches: [top].concat(kwTies).slice(0, 5) };
            }
            return { featureId: top.featureId, score: Math.max(top.score, 85) };
        }
        return { featureId: top.featureId, score: top.score };
    }

    /* Best-effort "did you mean" list for an unrecognised phrase:
       plausible tools even when below the confident-match threshold. */
    function suggestFeatures(features, phrase, limit) {
        var ranked = rankFeatureCandidates(features, phrase);
        if (!ranked || !ranked.candidates.length) return [];
        return ranked.candidates.filter(function (c) {
            return c.score >= 40 && (c.distinctiveHit || c.contains || c.exact || c.cov >= 0.5);
        }).slice(0, limit || 3);
    }

    /* ── Nested tabs/sub-features ("tools inside tools") ──────
       Same scoring/first-word rules as findFeature, over entries
       {parent, tab, label, keywords}: saying one word like "zpl",
       "barcode" or "cron" opens the matching tab inside its parent. */
    function rankSubfeatureCandidates(subfeatures, features, phrase) {
        var q = normalize(phrase);
        if (!q || !subfeatures || !subfeatures.length) return null;
        var byId = {};
        (features || []).forEach(function (f) { if (f && f.id) byId[f.id] = f; });
        var qContent = contentTokens(q);
        var qDistinctive = qContent.filter(function (t) { return !GENERIC_TOKENS[t] && t.length > 1; });
        var candidates = [];
        subfeatures.forEach(function (sub) {
            if (!sub || !sub.parent || !sub.tab) return;
            var parent = byId[sub.parent];
            var phrases = [sub.label || '', spacedId(sub.tab), sub.keywords || ''];
            if (parent && parent.label) phrases.push(parent.label);
            var exact = false, contains = false, phraseTokens = [], singleTokens = [];
            var bestPhraseLen = 0;
            phrases.forEach(function (p) {
                var np = normalize(p);
                if (!np) return;
                if (np === q) { exact = true; bestPhraseLen = Math.max(bestPhraseLen, np.length); }
                else if (np.length >= 3 && ((' ' + q + ' ').indexOf(' ' + np + ' ') !== -1 || (' ' + np + ' ').indexOf(' ' + q + ' ') !== -1)) { contains = true; bestPhraseLen = Math.max(bestPhraseLen, np.length); }
                var ctoks = contentTokens(p);
                phraseTokens = phraseTokens.concat(ctoks);
                if (ctoks.length === 1) singleTokens.push(ctoks[0]);
            });
            singleTokens = singleTokens.filter(function (v, i, arr) { return arr.indexOf(v) === i; });
            var universe = phraseTokens.filter(function (v, i, arr) { return arr.indexOf(v) === i; });
            var distinctiveUniverse = universe.filter(function (t) { return !GENERIC_TOKENS[t]; });
            var cov = qDistinctive.length ? tokenCoverage(qDistinctive, distinctiveUniverse) : 0;
            var distinctiveHit = qDistinctive.some(function (qt) {
                return distinctiveUniverse.some(function (ut) { return tokenMatchScore(qt, ut) >= 0.75; });
            });
            var bestToken = 0;
            qDistinctive.forEach(function (qt) {
                distinctiveUniverse.forEach(function (ut) {
                    var s = tokenMatchScore(qt, ut);
                    if (s >= 0.8 && (qt.length >= 4 || s === 1) && s > bestToken) bestToken = s;
                });
            });
            var phraseCov = 0;
            phrases.forEach(function (p) {
                var c = tokenCoverage(qContent, contentTokens(p));
                if (c > phraseCov) phraseCov = c;
            });
            var score = exact ? 120 + bestPhraseLen
                : contains ? 95 + Math.min(20, bestPhraseLen)
                : Math.round(cov * 60 + phraseCov * 25 + (distinctiveHit ? 15 : 0));
            candidates.push({
                featureId: sub.parent, subfeature: sub, label: sub.label || sub.tab, score: score,
                exact: exact, contains: contains, cov: cov, distinctiveHit: distinctiveHit, bestToken: bestToken,
                universe: universe, distinctiveUniverse: distinctiveUniverse, singleTokens: singleTokens
            });
        });
        candidates.sort(function (a, b) { return b.score - a.score; });
        return { q: q, qContent: qContent, qDistinctive: qDistinctive, candidates: candidates };
    }

    function findSubfeature(subfeatures, features, phrase) {
        var ranked = rankSubfeatureCandidates(subfeatures, features, phrase);
        if (!ranked || !ranked.candidates.length) return null;
        var qDistinctive = ranked.qDistinctive, candidates = ranked.candidates;
        var top = candidates[0];
        if (!top) return null;

        if (top.exact) {
            var exacts = candidates.filter(function (c) { return c.exact; });
            if (exacts.length > 1 && exacts[1].score >= top.score - 4) {
                return { featureId: null, score: top.score, ambiguous: true, exact: true, tokenIndex: -1, matches: exacts.slice(0, 5) };
            }
            return { featureId: top.featureId, subfeature: top.subfeature, score: top.score, exact: true, tokenIndex: -1, singleQuality: 1 };
        }
        if (!qDistinctive.length) return null;

        function firstKeywordMatch() {
            for (var ti = 0; ti < qDistinctive.length; ti++) {
                var qt = qDistinctive[ti];
                var hits = [];
                candidates.forEach(function (c) {
                    var tokenHit = 0, singleHit = 0;
                    (c.distinctiveUniverse || []).forEach(function (ut) { var s = tokenMatchScore(qt, ut); if (s > tokenHit) tokenHit = s; });
                    (c.singleTokens || []).forEach(function (st) { var s = tokenMatchScore(qt, st); if (s > singleHit) singleHit = s; });
                    var quality = Math.max(singleHit, tokenHit * 0.85);
                    var qualified = singleHit >= 0.8 || (tokenHit >= 0.8 && (qt.length >= 4 || tokenHit === 1));
                    if (qualified && quality >= 0.8) hits.push({ c: c, quality: quality, singleHit: singleHit });
                });
                if (!hits.length) continue;
                hits.sort(function (a, b) { return (b.quality - a.quality) || (b.c.score - a.c.score); });
                if (hits.length > 1 && hits[1].quality >= hits[0].quality - 0.1 && hits[1].c.score >= hits[0].c.score - 6) {
                    return { featureId: null, score: hits[0].c.score, ambiguous: true, tokenIndex: ti, matches: hits.slice(0, 5).map(function (h) { return h.c; }) };
                }
                return { featureId: hits[0].c.featureId, subfeature: hits[0].c.subfeature, score: Math.max(hits[0].c.score, 85), tokenIndex: ti, singleQuality: hits[0].singleHit };
            }
            return null;
        }

        var firstHit = firstKeywordMatch();
        if (firstHit) return firstHit;

        function keywordRescue() {
            var hits = candidates.filter(function (c) { return c.bestToken >= 0.8; })
                .sort(function (a, b) { return (b.bestToken - a.bestToken) || (b.score - a.score); });
            if (!hits.length) return null;
            if (hits.length > 1 && hits[1].bestToken >= hits[0].bestToken - 0.1 && hits[1].score >= hits[0].score - 6) {
                return { featureId: null, score: hits[0].score, ambiguous: true, tokenIndex: -1, matches: hits.slice(0, 5) };
            }
            return { featureId: hits[0].featureId, subfeature: hits[0].subfeature, score: Math.max(hits[0].score, 85), tokenIndex: -1 };
        }

        if (!top.distinctiveHit || top.cov < 0.5) return keywordRescue();
        var tied = candidates.filter(function (c) {
            return c !== top && c.distinctiveHit && c.cov >= 0.5 && c.score >= top.score - 6;
        });
        if (tied.length) {
            return { featureId: null, score: top.score, ambiguous: true, tokenIndex: -1, matches: [top].concat(tied).slice(0, 5) };
        }
        if (top.bestToken >= 0.8) {
            var kwTies = candidates.filter(function (c) {
                return c !== top && c.bestToken >= top.bestToken - 0.1 && c.score >= top.score - 6;
            });
            if (kwTies.length) {
                return { featureId: null, score: top.score, ambiguous: true, tokenIndex: -1, matches: [top].concat(kwTies).slice(0, 5) };
            }
            return { featureId: top.featureId, subfeature: top.subfeature, score: Math.max(top.score, 85), tokenIndex: -1 };
        }
        return { featureId: top.featureId, subfeature: top.subfeature, score: top.score, tokenIndex: -1 };
    }

    /* ── Sentence parsing ──────────────────────────────────── */

    function cleanTitle(raw) {
        return String(raw || '').trim()
            .replace(/^[:\-\s]+/, '')
            .replace(/[.\s]+$/, '')
            .trim();
    }

    /* Split "Buy milk to Done" -> {title:'Buy milk', col:doneCol} when
       (and only when) the suffix really names a column. */
    function splitColumnSuffix(title, cols) {
        var m = String(title || '').match(/^(.+?)\s+(?:to|in|into)\s+(.+)$/i);
        if (!m) return { title: cleanTitle(title), col: null };
        var col = findColumn(cols, m[2], true); /* strong match only: "to work" is a title, not a column */
        if (col) return { title: cleanTitle(m[1]), col: col };
        return { title: cleanTitle(title), col: null };
    }

    var AMBIGUOUS_MARGIN = 8;

    function cardResult(action, matches, query, extra) {
        if (!matches.length) {
            return Object.assign({
                type: 'not-found', action: action, query: query,
                message: 'No card matching “' + query + '”.'
            }, extra || {});
        }
        var topScore = matches[0].score;
        if (matches.length > 1 && topScore >= 55 && matches[1].score >= topScore - AMBIGUOUS_MARGIN) {
            var tied = matches.filter(function (m) { return m.score >= topScore - AMBIGUOUS_MARGIN; }).slice(0, 5);
            return Object.assign({
                type: 'ambiguous', action: action, query: query,
                matches: tied,
                message: 'Which card? Say a distinguishing word — ' + tied.slice(0, 3).map(function (m) { return '“' + m.title + '”' + (m.fromLabel ? ' (' + m.fromLabel + ')' : ''); }).join(', ') + '.'
            }, extra || {});
        }
        var top = matches[0];
        return Object.assign({
            type: action, cardId: top.cardId, colId: top.colId, fromCol: top.colId,
            title: top.title, fromLabel: top.fromLabel, score: top.score
        }, extra || {});
    }

    var THIS_CARD = ['this', 'that', 'it', 'this card', 'that card', 'the card', 'card', 'this one', 'that one'];

    function stripCardWords(text) {
        var t = String(text || '').trim();
        t = t.replace(/^(?:the\s+|this\s+|that\s+)?card\s+(?:named\s+|called\s+|titled\s+)?/i, '');
        t = t.replace(/^(?:named|called|titled)\s+/i, '');
        return t.trim();
    }

    var OPEN_VERB = /^(?:open|show|view|launch|start|bring up|go to|switch to|kholo|khol|chalao|chalana|chalu karo|dikhao|le jao)\s+(.+)$/;

    /* Siri/Google-style wake phrase + politeness, stripped before parsing:
       "Hey Daily, can you open units please" -> "open units". */
    var WAKE_PREFIX = /^(?:(?:hey|hi|hello|ok|okay)\s+daily|daily(?=\s+(?:open|show|move|create|add|make|new|search|find|go|close|stop|delete|remove|rename|mark|set|launch|start|switch|put|send|help|kholo|khol|chalao|dikhao)\b))\s*[,!.]?\s*/i;

    function stripWakeAndPoliteness(text) {
        var t = String(text == null ? '' : text).trim(), prev;
        do {
            prev = t;
            t = t.replace(WAKE_PREFIX, '')
                .replace(/^(?:please|kindly)[\s,]+/i, '')
                .replace(/^(?:can|could|would)\s+you\s+/i, '')
                .replace(/^i\s+(?:want|need|would\s+like)\s+to\s+/i, '')
                .replace(/^(?:arre|yaar|bhai)(?:\s+|,\s*)+/i, '')
                .replace(/^(?:let'?s|lets)\s+/i, '');
        } while (t !== prev);
        return t.replace(/[\s,]+(?:please|for me|yaar)\.?$/i, '').trim();
    }

    function priorityFromPhrase(phrase) {
        var p = normalize(phrase);
        if (/^(p0|high|urgent|critical|highest|top)$/.test(p)) return 'P0';
        if (/^(p1|medium|normal|mid|middle)$/.test(p)) return 'P1';
        if (/^(p2|low|minor|lowest)$/.test(p)) return 'P2';
        if (/^(none|no priority|clear|default)$/.test(p)) return 'None';
        return null;
    }

    function parseVoiceCommand(transcript, ctx) {
        ctx = ctx || {};
        var cols = ctx.cols || [];
        var flat = flattenCards(cols, ctx.cards || {});
        var openCard = ctx.openCard || null;

        var original = stripWakeAndPoliteness(transcript)
            .replace(/^(\s*(um|uh|erm|uhm|hmm|okay|ok)[\s,]+)+/i, '') /* spoken filler: "okay move …", "um create card …" */
            .replace(/\s+/g, ' ');
        var n = normalize(original);
        if (!n) return { type: 'empty' };

        /* stop / close ------------------------------------------------ */
        if (/^(stop|stop listening|voice off|turn off voice|mute)$/.test(n)) return { type: 'stop' };
        if (/^(close|close (this|that|it|the panel|panel|tool|window|this panel|this tool))$/.test(n)) return { type: 'close' };

        /* follow-up replies after a "which one?" question --------------- */
        var pickM = n.match(/^(?:the\s+|number\s+|option\s+|choice\s+)?(first|second|third|fourth|fifth|one|two|three|four|five)(?:\s+one)?$/);
        if (pickM) {
            var ord = { first: 0, one: 0, second: 1, two: 1, third: 2, three: 2, fourth: 3, four: 3, fifth: 4, five: 4 };
            return { type: 'pick', index: ord[pickM[1]] };
        }
        if (/^(yes|yeah|yep|sure|ok|okay|do it|open it|go ahead|that one|the first one)$/.test(n)) return { type: 'confirm' };
        if (/^(no|nope|cancel|never mind|nevermind|forget it|not that one)$/.test(n)) return { type: 'cancel' };
        if (/^(help|voice help|what can i say|what can you do|commands|list commands)$/.test(n)) return { type: 'help' };

        /* navigation --------------------------------------------------- */
        if (/^(go|open|show|switch)( to)? (the )?(board|kanban)$/.test(n) || n === 'board') {
            return { type: 'navigate', view: 'board', message: 'Board' };
        }
        if (/^(go|open|show|switch)( to)? (the )?(home|home screen)$/.test(n) || n === 'home') {
            return { type: 'navigate', view: 'home', message: 'Home' };
        }

        /* search -------------------------------------------------------- */
        var searchM = n.match(/^(?:search|find)(?: for)? (.+)$/);
        if (searchM) return { type: 'search', query: searchM[1].trim(), message: 'Searching for “' + searchM[1].trim() + '”' };

        /* move a card ---------------------------------------------------- */
        var moveM = n.match(/^(?:move|send|put)\s+(.+?)\s+(?:to|in|into)\s+(.+)$/);
        var markM = !moveM && n.match(/^(?:mark|complete|finish)\s+(.+?)(?:\s+as)?\s+(done|completed|complete|finished)$/);
        if (moveM || markM) {
            var destPhrase = (moveM ? moveM[2] : markM[2]).replace(/^(?:the\s+)/, '');
            var cardQuery = stripCardWords(moveM ? moveM[1] : markM[1]).replace(/\s+card$/, '').trim();
            var isThis = THIS_CARD.indexOf(normalize(cardQuery)) !== -1 || !cardQuery;
            /* "move X to the next column" -> neighbour of the card's current column */
            var neighborM = destPhrase.match(/^(next|previous|prev|back|last)\s+column$/);
            if (neighborM) {
                var visCols = cols.filter(function (c) { return !c.hidden; });
                var nCard = null, nCol = null;
                if (isThis) {
                    if (!openCard) return { type: 'clarify', action: 'move-card', message: 'Which card? Open a card first, or say “move <card name> to the next column”.' };
                    var nLoc = flat.filter(function (h) { return h.card.id === openCard.id; })[0];
                    nCard = { cardId: openCard.id, title: openCard.task };
                    nCol = nLoc ? nLoc.colId : (ctx.openCardCol || '');
                } else {
                    var nHits = findCards(flat, cardQuery);
                    if (nHits.length && nHits[0].score >= 55) { nCard = { cardId: nHits[0].cardId, title: nHits[0].title }; nCol = nHits[0].colId; }
                }
                if (!nCard) return cardResult('move-card', findCards(flat, cardQuery), cardQuery);
                var idxN = visCols.findIndex(function (c) { return c.id === nCol; });
                var dir = neighborM[1] === 'next' ? 1 : -1;
                var toNeighbor = idxN === -1 ? null : visCols[idxN + dir];
                if (!toNeighbor) {
                    return { type: 'not-found', action: 'move-card', query: cardQuery, message: 'There is no ' + (dir > 0 ? 'next' : 'previous') + ' column after “' + (visCols[idxN] ? visCols[idxN].label : nCard.title) + '”.' };
                }
                return { type: 'move-card', cardId: nCard.cardId, fromCol: nCol, toCol: toNeighbor.id, toLabel: toNeighbor.label, title: nCard.title };
            }
            var destCol = findColumn(cols, destPhrase);
            if (!destCol) {
                return {
                    type: 'not-found', action: 'move-card', query: destPhrase,
                    message: 'No column matching “' + destPhrase + '”. Your columns: ' + cols.filter(function (c) { return !c.hidden; }).map(function (c) { return c.label; }).join(', ') + '.'
                };
            }
            var extra = { toCol: destCol.id, toLabel: destCol.label };
            if (isThis) {
                if (!openCard) {
                    return Object.assign({
                        type: 'clarify', action: 'move-card', toCol: destCol.id, toLabel: destCol.label,
                        message: 'Which card? Say “move <card name> to ' + destCol.label + '”, or open the card first and say “move this card to ' + destCol.label + '”.'
                    }, extra);
                }
                var loc = flat.filter(function (h) { return h.card.id === openCard.id; })[0];
                return {
                    type: 'move-card',
                    cardId: openCard.id,
                    fromCol: loc ? loc.colId : (ctx.openCardCol || ''),
                    toCol: destCol.id, toLabel: destCol.label,
                    title: openCard.task
                };
            }
            var res = cardResult('move-card', findCards(flat, cardQuery), cardQuery, extra);
            if (res.type === 'move-card') { res.fromCol = res.colId; }
            return res;
        }

        /* delete / rename / priority a card ------------------------------- */
        var delM = n.match(/^(?:delete|remove|trash)\s+(?:the\s+)?(?:(?:card|task)\s+)?(.+)$/);
        if (delM && normalize(delM[1]) !== 'column') {
            var dq = stripCardWords(delM[1]).replace(/\s+(?:card|task)$/, '').trim();
            if (THIS_CARD.indexOf(normalize(dq)) !== -1 || !dq) {
                if (!openCard) return { type: 'clarify', action: 'delete-card', message: 'Which card? Say “delete card <card name>”, or open a card first and say “delete this card”.' };
                var dLoc = flat.filter(function (h) { return h.card.id === openCard.id; })[0];
                return { type: 'delete-card', cardId: openCard.id, colId: dLoc ? dLoc.colId : (ctx.openCardCol || ''), title: openCard.task };
            }
            return cardResult('delete-card', findCards(flat, dq), dq);
        }
        var renM = original.match(/^rename\s+(?:the\s+)?(?:(?:card|task)\s+)?(.+?)\s+to\s+(.+)$/i);
        if (renM) {
            var rq = stripCardWords(renM[1]).trim(), newTitle = cleanTitle(renM[2]);
            if (!newTitle) return { type: 'unknown', transcript: original, message: 'Say “rename card <name> to <new title>”.' };
            if (THIS_CARD.indexOf(normalize(rq)) !== -1 || !rq) {
                if (!openCard) return { type: 'clarify', action: 'rename-card', newTitle: newTitle, message: 'Which card? Say “rename card <name> to ' + newTitle + '”, or open it first.' };
                var rLoc = flat.filter(function (h) { return h.card.id === openCard.id; })[0];
                return { type: 'rename-card', cardId: openCard.id, colId: rLoc ? rLoc.colId : (ctx.openCardCol || ''), title: openCard.task, newTitle: newTitle };
            }
            return cardResult('rename-card', findCards(flat, rq), rq, { newTitle: newTitle });
        }
        var priM = n.match(/^(?:set|change)\s+(?:the\s+)?priority\s+(?:of\s+)?(.+?)\s+to\s+(.+)$/) ||
            n.match(/^(?:mark|set)\s+(.+?)\s+(?:as\s+)?(?:priority\s+)?(p0|p1|p2|high|medium|low|urgent|critical)(?:\s+priority)?$/);
        if (priM) {
            var prVal = priorityFromPhrase(priM[2]);
            if (prVal) {
                var pq = stripCardWords(priM[1]).replace(/\s+(?:card|task)$/, '').trim();
                if (THIS_CARD.indexOf(normalize(pq)) !== -1 || !pq) {
                    if (!openCard) return { type: 'clarify', action: 'set-priority', priority: prVal, message: 'Which card? Say “set priority of <card> to ' + prVal + '”, or open a card first.' };
                    var pLoc = flat.filter(function (h) { return h.card.id === openCard.id; })[0];
                    return { type: 'set-priority', cardId: openCard.id, colId: pLoc ? pLoc.colId : (ctx.openCardCol || ''), title: openCard.task, priority: prVal };
                }
                return cardResult('set-priority', findCards(flat, pq), pq, { priority: prVal });
            }
        }

        /* create a column ------------------------------------------------- */
        if (/^(create|add|new|make)( a| an| the)? column/.test(n)) {
            return { type: 'open-feature', feature: 'column', label: 'New column' };
        }

        /* create a card ---------------------------------------------------- */
        var createM = original.match(/^(?:create|add|make|new)\s+(?:a\s+|an\s+|the\s+)?(?:card|task)\b\s*(?:called|named|titled)?\s*:?\s*(.*)$/i);
        var bareAddM = !createM && original.match(/^(?:create|add)\s+(.+)$/i);
        if (createM || bareAddM) {
            var rawTitle = cleanTitle(createM ? createM[1] : bareAddM[1]);
            if (!createM && (THIS_CARD.indexOf(normalize(rawTitle)) !== -1 || normalize(rawTitle) === 'column')) {
                return { type: 'unknown', transcript: original, message: 'Say “create card <title>”, e.g. “create card Buy milk”.' };
            }
            if (!rawTitle) return { type: 'create-card', title: '', colId: null, message: 'New card' };
            var split = splitColumnSuffix(rawTitle, cols);
            return {
                type: 'create-card',
                title: split.title,
                colId: split.col ? split.col.id : null,
                colLabel: split.col ? split.col.label : null,
                message: 'Card created: “' + split.title + '”' + (split.col ? ' in ' + split.col.label : '')
            };
        }

        /* open a card ------------------------------------------------------- */
        var openM = n.match(OPEN_VERB);
        var mentionsCard = /\bcard\b/.test(n);
        if (openM && mentionsCard) {
            var cardQuery2 = stripCardWords(openM[1]).replace(/\s+(?:card|this|that)$/, '').trim();
            if (normalize(cardQuery2) === 'new' || normalize(cardQuery2) === 'a new') {
                return { type: 'create-card', title: '', colId: null, message: 'New card' };
            }
            if (THIS_CARD.indexOf(normalize(cardQuery2)) !== -1 || !cardQuery2) {
                if (!openCard) {
                    return { type: 'clarify', action: 'open-card', message: 'Which card? Say “open card <card name>”, or open a card first.' };
                }
                var loc2 = flat.filter(function (h) { return h.card.id === openCard.id; })[0];
                return { type: 'open-card', cardId: openCard.id, colId: loc2 ? loc2.colId : (ctx.openCardCol || ''), title: openCard.task };
            }
            return cardResult('open-card', findCards(flat, cardQuery2), cardQuery2);
        }

        /* open a tool / feature ---------------------------------------------- */
        /* Hinglish verb-last phrasing: "scanner kholo", "pdf khol do" */
        var featurePhrase = (openM ? openM[1] : n).replace(/\s+(?:kholo|khol do|khol|chalao|chalana|chalu karo|dikhao|le jao|karo)$/, '').trim();
        var featureHit = findFeature(ctx.features, featurePhrase);
        var subHit = ctx.subfeatures ? findSubfeature(ctx.subfeatures, ctx.features, featurePhrase) : null;
        function subResult(hit) {
            return {
                type: 'open-feature', feature: hit.featureId, subfeature: hit.subfeature,
                label: hit.subfeature.label || hit.featureId,
                message: 'Opening ' + (hit.subfeature.label || hit.featureId)
            };
        }
        if (featureHit && featureHit.ambiguous && !featureHit.exact) {
            var names = featureHit.matches.map(function (m) { return '“' + m.label + '”'; });
            return {
                type: 'ambiguous', action: 'open-feature', query: featurePhrase,
                matches: featureHit.matches,
                message: 'Which tool did you mean? Say e.g. ' + names.slice(0, 3).join(', ') + '.'
            };
        }
        if (subHit && subHit.ambiguous && !(featureHit && featureHit.exact)) {
            var subNames = subHit.matches.map(function (m) { return '“' + m.label + '”'; });
            return {
                type: 'ambiguous', action: 'open-feature', query: featurePhrase,
                matches: subHit.matches,
                message: 'Which tool did you mean? Say e.g. ' + subNames.slice(0, 3).join(', ') + '.'
            };
        }
        /* exact top-level name ("base64") beats a nested-tab contains hit;
           a first-word nested-tab hit ("zpl …") beats the whole-sentence
           feature score; otherwise the higher score wins, ties go to the
           more specific nested tab */
        /* …unless the exact feature owns a tab the user named outright
           ("barcode" -> Scanner's Barcode tab, not generic Scanner) */
        var subBeatsExact = subHit && subHit.featureId && featureHit && featureHit.featureId === subHit.featureId
            && (subHit.tokenIndex === 0 || subHit.exact) && (subHit.singleQuality || 0) >= 0.8;
        if (featureHit && featureHit.featureId && featureHit.exact && !subBeatsExact && (openM || featureHit.score >= 80)) {
            var feat0 = (ctx.features || []).filter(function (f) { return f.id === featureHit.featureId; })[0];
            return {
                type: 'open-feature', feature: featureHit.featureId,
                label: feat0 ? feat0.label : featureLabel(featureHit.featureId, {}),
                message: 'Opening ' + (feat0 ? feat0.label : featureHit.featureId)
            };
        }
        if (subHit && subHit.featureId && subHit.tokenIndex === 0) return subResult(subHit);
        if (subHit && subHit.featureId && featureHit && featureHit.featureId && (openM || featureHit.score >= 80) && subHit.score >= featureHit.score) return subResult(subHit);
        if (featureHit && featureHit.featureId && (openM || featureHit.score >= 80)) {
            var feat = (ctx.features || []).filter(function (f) { return f.id === featureHit.featureId; })[0];
            return {
                type: 'open-feature', feature: featureHit.featureId,
                label: feat ? feat.label : featureLabel(featureHit.featureId, {}),
                message: 'Opening ' + (feat ? feat.label : featureHit.featureId)
            };
        }
        if (subHit && subHit.featureId) return subResult(subHit);

        /* "open <card name>" with no word "card", or bare card name ------ */
        var cardPhrase = openM ? openM[1].replace(/^(?:the\s+)/, '').trim() : n;
        var cardMatches = findCards(flat, cardPhrase);
        if (cardMatches.length && cardMatches[0].score >= (openM ? 40 : 75)) {
            var found = cardResult('open-card', cardMatches, cardPhrase);
            if (found.type !== 'not-found') return found;
        }

        /* nothing matched: offer the closest tool names as a "did you mean" */
        var finalSuggestions = suggestFeatures(ctx.features, featurePhrase).filter(function (s) { return s.score >= 45; });
        var suggestionMsg = finalSuggestions.length
            ? ' Did you mean “' + finalSuggestions[0].label + '”? Say “open ' + finalSuggestions[0].label + '” or “yes”.'
            : ' Try “move <card> to Done”, “create card <title>”, “open card <name>” or “open JSON formatter”.';
        return {
            type: 'unknown', transcript: original,
            suggestions: finalSuggestions.map(function (s) { return { featureId: s.featureId, label: s.label, score: s.score }; }),
            message: 'Did not understand “' + original + '”.' + suggestionMsg
        };
    }

    /* ── Browser speech support ─────────────────────────────── */

    function speechConstructor() {
        if (typeof window === 'undefined') return null;
        return window.SpeechRecognition || window.webkitSpeechRecognition || null;
    }

    function isSupported() { return !!speechConstructor(); }

    window.DailyVoiceCommands = {
        normalize: normalize,
        tokens: tokens,
        contentTokens: contentTokens,
        tokenMatchScore: tokenMatchScore,
        editDistance: editDistance,
        findColumn: findColumn,
        flattenCards: flattenCards,
        findCards: findCards,
        scoreCardTitle: scoreCardTitle,
        findFeature: findFeature,
        rankFeatureCandidates: rankFeatureCandidates,
        findSubfeature: findSubfeature,
        rankSubfeatureCandidates: rankSubfeatureCandidates,
        suggestFeatures: suggestFeatures,
        stripWakeAndPoliteness: stripWakeAndPoliteness,
        priorityFromPhrase: priorityFromPhrase,
        parseVoiceCommand: parseVoiceCommand,
        isSupported: isSupported,
        speechConstructor: speechConstructor,
        FEATURE_ALIASES: FEATURE_ALIASES,
        COLUMN_ALIASES: COLUMN_ALIASES
    };
})();
