/*
 * Daily. — HR tools
 * ------------------------------------------------------------------
 * Survey Template Builder · Anonymous Polls
 *
 * Part of Daily's HR section (with the Developer / Team / Design /
 * Tool sections in index.html). Everything here is local-first by
 * design, which is the point:
 *
 *   - Surveys: ready-made HR templates (engagement, pulse, exit,
 *     onboarding) plus a fully custom template builder (rating, NPS,
 *     choice, checkboxes, yes/no, short & long text). Responses are
 *     anonymous by construction — no name, email or account fields
 *     exist anywhere in the data model, only a random response code.
 *     Analysis (averages, distributions, NPS score, text answers)
 *     runs entirely on-device; results export to CSV/JSON.
 *   - Polls: create a question with options, collect anonymous votes
 *     (one ballot per device, changeable until closed), see live
 *     results. Polls travel between devices as exportable JSON /
 *     copyable codes — no server, no tracking, no accounts.
 *
 * Loaded as a plain script before React boots; exposes
 * `window.DailyHrTools`. Panels receive the host Panel/Icon from
 * index.html. Pure logic lives in `helpers` (unit tested in
 * hr-tools.test.js); storage keys: daily_hr_surveys_v1,
 * daily_hr_polls_v1, daily_hr_poll_votes_v1.
 */
(function () {
    'use strict';

    function h(type, props) {
        return window.React.createElement.apply(window.React, arguments);
    }

    var PillSelect = window.PillSelect || function (props) {
        return h('select', {
            className: 'finput', value: props.value, disabled: props.disabled,
            'aria-label': props.ariaLabel, style: props.style,
            onChange: function (e) { props.onChange(e.target.value); }
        }, (props.options || []).map(function (o) {
            return h('option', { key: String(o.value), value: o.value, disabled: o.disabled }, o.label);
        }));
    };

    function nextId(prefix) {
        try { if (typeof window !== 'undefined' && window.uid) return window.uid(); } catch (e) { }
        return (prefix || 'id') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
    function idFactoryOf(given, prefix) {
        return typeof given === 'function' ? given : function () { return nextId(prefix || 'id'); };
    }

    /* ══════════════════════════════════════════════════════════
       SURVEYS — pure helpers
       ══════════════════════════════════════════════════════════ */

    var QUESTION_TYPES = {
        rating: { label: 'Rating scale', desc: '1 to N (stars/numbers)' },
        nps: { label: 'NPS (0–10)', desc: 'Would you recommend?' },
        choice: { label: 'Multiple choice', desc: 'Pick one option', needsOptions: true },
        multi: { label: 'Checkboxes', desc: 'Pick any number', needsOptions: true },
        yesno: { label: 'Yes / No', desc: 'Simple two-choice' },
        text: { label: 'Short text', desc: 'One-line answer' },
        longtext: { label: 'Paragraph', desc: 'Long written answer' }
    };

    function blankQuestion(type, makeId) {
        var q = { id: makeId(), type: type || 'text', label: '', help: '', required: false };
        if (type === 'choice' || type === 'multi') {
            q.options = [{ id: makeId(), text: 'Option 1' }, { id: makeId(), text: 'Option 2' }];
        }
        if (type === 'rating') { q.scaleMax = 5; q.minLabel = ''; q.maxLabel = ''; }
        return q;
    }

    function normalizeQuestion(q, makeId) {
        var type = QUESTION_TYPES[q.type] ? q.type : 'text';
        var out = {
            id: q.id || makeId(),
            type: type,
            label: String(q.label || '').trim(),
            help: String(q.help || '').trim(),
            required: !!q.required
        };
        if (type === 'choice' || type === 'multi') {
            var seen = {};
            out.options = (q.options || []).map(function (o) {
                return { id: (o && o.id) || makeId(), text: String((o && o.text) || '').trim() };
            }).filter(function (o) {
                if (!o.text || seen[o.id]) return false;
                seen[o.id] = 1; return true;
            });
        }
        if (type === 'rating') {
            var max = parseInt(q.scaleMax, 10);
            out.scaleMax = (max >= 3 && max <= 10) ? max : 5;
            out.minLabel = String(q.minLabel || '').trim();
            out.maxLabel = String(q.maxLabel || '').trim();
        }
        return out;
    }

    function validateSurveyTemplate(t) {
        var errors = [];
        if (!t || !String(t.name || '').trim()) errors.push('Template needs a name.');
        if (!t || !t.questions || !t.questions.length) errors.push('Add at least one question.');
        ((t && t.questions) || []).forEach(function (q, i) {
            if (!String(q.label || '').trim()) errors.push('Question ' + (i + 1) + ' needs a label.');
            if (q.type === 'choice' || q.type === 'multi') {
                var opts = (q.options || []).filter(function (o) { return String((o && o.text) || '').trim(); });
                if (opts.length < 2) errors.push('Question ' + (i + 1) + ' (“' + String(q.label || '').trim() + '”) needs at least 2 options.');
            }
        });
        return errors;
    }

    function createSurveyTemplate(input, makeIdGiven) {
        var makeId = idFactoryOf(makeIdGiven, 'tpl');
        var template = {
            id: (input && input.id) || makeId(),
            name: String((input && input.name) || '').trim(),
            description: String((input && input.description) || '').trim(),
            category: String((input && input.category) || 'Custom').trim() || 'Custom',
            builtIn: false,
            questions: ((input && input.questions) || []).map(function (q) { return normalizeQuestion(q, makeId); })
        };
        return { template: template, errors: validateSurveyTemplate(template) };
    }

    function analyzeSurveyResponses(template, responses) {
        var qs = (template && template.questions) || [];
        var rs = responses || [];
        return qs.map(function (q) {
            var answers = rs.map(function (r) { return r && r.answers ? r.answers[q.id] : undefined; });
            var base = { questionId: q.id, type: q.type, label: q.label, required: !!q.required };
            if (q.type === 'rating' || q.type === 'nps') {
                var max = q.type === 'nps' ? 10 : (q.scaleMax || 5);
                var min = q.type === 'nps' ? 0 : 1;
                var vals = answers.filter(function (v) { return typeof v === 'number' && isFinite(v); });
                var dist = [];
                for (var n = min; n <= max; n++) {
                    dist.push({ value: n, count: vals.filter(function (v) { return v === n; }).length });
                }
                var out = Object.assign({}, base, {
                    count: vals.length,
                    average: vals.length ? Math.round((vals.reduce(function (a, b) { return a + b; }, 0) / vals.length) * 10) / 10 : null,
                    distribution: dist
                });
                if (q.type === 'nps') {
                    var prom = vals.filter(function (v) { return v >= 9; }).length;
                    var det = vals.filter(function (v) { return v <= 6; }).length;
                    out.npsScore = vals.length ? Math.round((prom - det) / vals.length * 100) : null;
                    out.promoters = prom;
                    out.passives = vals.length - prom - det;
                    out.detractors = det;
                }
                return out;
            }
            if (q.type === 'choice' || q.type === 'multi') {
                var counts = {};
                answers.forEach(function (a) {
                    var arr = q.type === 'multi' ? (Array.isArray(a) ? a : []) : (a ? [a] : []);
                    arr.forEach(function (id) { counts[id] = (counts[id] || 0) + 1; });
                });
                var answered = answers.filter(function (a) {
                    return q.type === 'multi' ? (Array.isArray(a) && a.length) : !!a;
                }).length;
                return Object.assign({}, base, {
                    count: answered,
                    distribution: (q.options || []).map(function (o) {
                        var c = counts[o.id] || 0;
                        return { optionId: o.id, text: o.text, count: c, pct: answered ? Math.round(c / answered * 1000) / 10 : 0 };
                    })
                });
            }
            if (q.type === 'yesno') {
                var yes = answers.filter(function (a) { return a === 'yes'; }).length;
                var no = answers.filter(function (a) { return a === 'no'; }).length;
                return Object.assign({}, base, {
                    count: yes + no, yes: yes, no: no,
                    yesPct: (yes + no) ? Math.round(yes / (yes + no) * 1000) / 10 : 0
                });
            }
            var texts = answers.map(function (a) { return String(a == null ? '' : a).trim(); }).filter(Boolean);
            return Object.assign({}, base, { count: texts.length, texts: texts });
        });
    }

    function surveyResponsesToCsv(template, run) {
        function esc(v) {
            var s = String(v == null ? '' : v);
            return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }
        var qs = (template && template.questions) || [];
        var lines = [['response_code', 'submitted_at'].concat(qs.map(function (q) { return q.label; })).map(esc).join(',')];
        ((run && run.responses) || []).forEach(function (r) {
            var cells = [r.id, r.at];
            qs.forEach(function (q) {
                var a = r.answers ? r.answers[q.id] : undefined;
                var v;
                if (Array.isArray(a)) {
                    v = a.map(function (id) {
                        var o = (q.options || []).filter(function (x) { return x.id === id; })[0];
                        return o ? o.text : id;
                    }).join('; ');
                } else if (q.type === 'choice' && a) {
                    var o = (q.options || []).filter(function (x) { return x.id === a; })[0];
                    v = o ? o.text : a;
                } else {
                    v = a == null ? '' : a;
                }
                cells.push(v);
            });
            lines.push(cells.map(esc).join(','));
        });
        return lines.join('\n');
    }

    function bq(id, type, label, extra) {
        return Object.assign({ id: id, type: type, label: label, help: '', required: false }, extra || {});
    }
    function bopts() {
        return Array.prototype.slice.call(arguments).map(function (text, i) {
            return { id: 'opt-' + i + '-' + text.toLowerCase().replace(/[^a-z0-9]+/g, '-'), text: text };
        });
    }

    var BUILTIN_TEMPLATES = [
        {
            id: 'builtin-engagement', name: 'Employee Engagement Survey', category: 'Engagement', builtIn: true,
            description: 'How people feel about their role, growth and the company — run quarterly.',
            questions: [
                bq('eng-q1', 'rating', 'Overall, how satisfied are you with your current role?', { required: true, minLabel: 'Very dissatisfied', maxLabel: 'Very satisfied', scaleMax: 5 }),
                bq('eng-q2', 'rating', 'I feel recognised for the work I do.', { required: true, minLabel: 'Strongly disagree', maxLabel: 'Strongly agree', scaleMax: 5 }),
                bq('eng-q3', 'nps', 'How likely are you to recommend this company as a place to work?', { required: true }),
                bq('eng-q4', 'choice', 'What motivates you most right now?', { options: bopts('Growth opportunities', 'Recognition', 'Compensation', 'Flexibility', 'Team & culture') }),
                bq('eng-q5', 'multi', 'What could improve your experience? (pick any)', { options: bopts('Better tools', 'Clearer goals', 'More feedback', 'Workload balance', 'Learning opportunities') }),
                bq('eng-q6', 'longtext', 'Anything else you would like HR to know?')
            ]
        },
        {
            id: 'builtin-pulse', name: 'Weekly Pulse Check', category: 'Pulse check', builtIn: true,
            description: 'Four questions, two minutes — catch workload and blocker issues early.',
            questions: [
                bq('pul-q1', 'rating', 'How is your energy level this week?', { required: true, minLabel: 'Drained', maxLabel: 'Energised', scaleMax: 5 }),
                bq('pul-q2', 'yesno', 'Is your workload manageable this week?', { required: true }),
                bq('pul-q3', 'text', 'One blocker we should remove for you:'),
                bq('pul-q4', 'rating', 'How clear are your priorities this week?', { minLabel: 'Unclear', maxLabel: 'Crystal clear', scaleMax: 5 })
            ]
        },
        {
            id: 'builtin-exit', name: 'Exit Interview', category: 'Exit interview', builtIn: true,
            description: 'Why people really leave — anonymous, honest, actionable.',
            questions: [
                bq('exit-q1', 'choice', 'Primary reason for leaving?', { required: true, options: bopts('Compensation', 'Growth', 'Manager', 'Workload', 'Relocation', 'Other') }),
                bq('exit-q2', 'rating', 'I received regular feedback from my manager.', { minLabel: 'Strongly disagree', maxLabel: 'Strongly agree', scaleMax: 5 }),
                bq('exit-q3', 'yesno', 'Would you consider returning to this company someday?'),
                bq('exit-q4', 'longtext', 'What advice would you give your replacement?'),
                bq('exit-q5', 'text', 'Anything else about your experience here?')
            ]
        },
        {
            id: 'builtin-onboarding', name: 'Onboarding Feedback', category: 'Onboarding', builtIn: true,
            description: 'First-week experience — what was ready, what was missing.',
            questions: [
                bq('onb-q1', 'rating', 'Day-one readiness: equipment, access and information were ready.', { required: true, minLabel: 'Not at all', maxLabel: 'Completely', scaleMax: 5 }),
                bq('onb-q2', 'yesno', 'Did you have a buddy or mentor for your first week?'),
                bq('onb-q3', 'rating', 'I understand what success looks like in my first 30 days.', { minLabel: 'Not clear', maxLabel: 'Completely clear', scaleMax: 5 }),
                bq('onb-q4', 'choice', 'Best part of onboarding so far?', { options: bopts('Team welcome', 'Clear 30-60-90 plan', 'Training sessions', 'Buddy support') }),
                bq('onb-q5', 'longtext', 'What was missing or confusing?')
            ]
        }
    ];

    /* ══════════════════════════════════════════════════════════
       POLLS — pure helpers
       ══════════════════════════════════════════════════════════ */

    function normalizePoll(p) {
        return {
            id: (p && p.id) || nextId('poll'),
            question: String((p && p.question) || ''),
            options: ((p && p.options) || []).map(function (o) {
                return { id: (o && o.id) || nextId('opt'), text: String((o && o.text) || 'Option'), votes: Math.max(0, parseInt(o && o.votes, 10) || 0) };
            }),
            mgmtToken: (p && p.mgmtToken) || '',
            multiple: !!(p && p.multiple),
            closed: !!(p && p.closed),
            ballots: Math.max(0, parseInt(p && p.ballots, 10) || 0),
            createdAt: (p && p.createdAt) || new Date().toISOString()
        };
    }

    function createPoll(question, optionTexts, opts, makeIdGiven) {
        var makeId = idFactoryOf(makeIdGiven, 'opt');
        var errors = [];
        var qText = String(question || '').trim();
        if (!qText) errors.push('Poll needs a question.');
        var seen = {}, options = [];
        (optionTexts || []).forEach(function (t) {
            var text = String(t || '').trim();
            if (!text) return;
            var key = text.toLowerCase();
            if (seen[key]) return;
            seen[key] = 1;
            options.push({ id: makeId(), text: text, votes: 0 });
        });
        if (options.length < 2) errors.push('Add at least two different options.');
        if (errors.length) return { poll: null, errors: errors };
        return {
            poll: {
                id: makeId(), question: qText, options: options,
                multiple: !!(opts && opts.multiple), closed: false, ballots: 0,
                createdAt: new Date().toISOString()
            },
            errors: []
        };
    }

    function castVote(poll, chosenIds, previousIds) {
        if (!poll) return { poll: poll, error: 'Poll not found.' };
        if (poll.closed) return { poll: poll, error: 'This poll is closed.' };
        var valid = {};
        (poll.options || []).forEach(function (o) { valid[o.id] = 1; });
        var chosen = [];
        (chosenIds || []).forEach(function (id) { if (valid[id] && chosen.indexOf(id) === -1) chosen.push(id); });
        if (!chosen.length) return { poll: poll, error: 'Choose at least one option.' };
        if (!poll.multiple && chosen.length > 1) return { poll: poll, error: 'This poll allows one choice.' };
        var prev = {};
        (previousIds || []).forEach(function (id) { if (valid[id]) prev[id] = 1; });
        var next = JSON.parse(JSON.stringify(poll));
        (next.options || []).forEach(function (o) {
            var was = !!prev[o.id], is = chosen.indexOf(o.id) !== -1;
            if (was && !is) o.votes = Math.max(0, (o.votes || 0) - 1);
            else if (is && !was) o.votes = (o.votes || 0) + 1;
        });
        if (!Object.keys(prev).length) next.ballots = (next.ballots || 0) + 1;
        return { poll: next, error: null };
    }

    function pollResults(poll) {
        var ballots = (poll && poll.ballots) || 0;
        return {
            ballots: ballots,
            results: ((poll && poll.options) || []).map(function (o) {
                var votes = o.votes || 0;
                return { optionId: o.id, text: o.text, votes: votes, pct: ballots ? Math.round(votes / ballots * 1000) / 10 : 0 };
            })
        };
    }

    function buildPollShareUrl(pageOrigin, apiBase, pollId) {
        var origin = String(pageOrigin || '').replace(/\/+$/, '');
        var server = String(apiBase || '').replace(/\/+$/, '');
        return origin + '/src/tools/poll-share.html?poll=' + encodeURIComponent(String(pollId || ''))
            + (server ? '&server=' + encodeURIComponent(server) : '');
    }

    function buildSurveyShareUrl(pageOrigin, apiBase, surveyId) {
        var origin = String(pageOrigin || '').replace(/\/+$/, '');
        var server = String(apiBase || '').replace(/\/+$/, '');
        return origin + '/src/tools/survey-share.html?survey=' + encodeURIComponent(String(surveyId || ''))
            + (server ? '&server=' + encodeURIComponent(server) : '');
    }

    function pollAccent(pollId) {
        /* Brand discipline: logo is black / white / Daily blue only — every
           poll accent is Daily blue, no per-poll rainbow colours. */
        return '#4f8ef7';
    }

    function encodePollCode(poll) {
        var json = JSON.stringify(Object.assign({}, poll, { mgmtToken: undefined }));
        try { return btoa(unescape(encodeURIComponent(json))); } catch (e) { return btoa(json); }
    }

    function decodePollCode(code) {
        var cleaned = String(code || '').trim();
        if (!cleaned) return null;
        try {
            var parsed = JSON.parse(decodeURIComponent(escape(atob(cleaned))));
            if (parsed && parsed.question && Array.isArray(parsed.options)) return normalizePoll(parsed);
        } catch (e) { /* fall through to plain base64 / raw JSON */ }
        try {
            var plain = JSON.parse(atob(cleaned));
            if (plain && plain.question && Array.isArray(plain.options)) return normalizePoll(plain);
        } catch (e) { /* fall through to raw JSON */ }
        try {
            var raw = JSON.parse(cleaned);
            if (raw && raw.question && Array.isArray(raw.options)) return normalizePoll(raw);
        } catch (e) { return null; }
        return null;
    }

    /* ══════════════════════════════════════════════════════════
       SHARED PANEL UTILITIES
       ══════════════════════════════════════════════════════════ */

    var SURVEY_KEY = 'daily_hr_surveys_v1';
    var POLL_KEY = 'daily_hr_polls_v1';
    var POLL_VOTES_KEY = 'daily_hr_poll_votes_v1';
    var INPUT = {
        background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8,
        padding: '7px 10px', fontSize: 12, color: 'var(--text)', outline: 'none',
        fontFamily: 'inherit', minWidth: 0, width: '100%'
    };
    var LABEL = { fontSize: 11, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 };
    var HINT = { fontSize: 11, color: 'var(--text3)', lineHeight: 1.55 };
    var CARD = { border: '1px solid var(--border)', borderRadius: 12, background: 'var(--bg3)', padding: '12px 14px' };

    function loadJson(key, fallback) {
        try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
    }
    function saveJson(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { }
    }
    function downloadText(filename, text, mime) {
        try {
            var a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain' }));
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { } }, 500);
        } catch (e) { }
    }
    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
        return Promise.reject(new Error('clipboard unavailable'));
    }

    /* ── Survey database (Postgres via the relay backend) ──────────
       Fire-and-forget: local storage stays the source of truth on this
       device; when the database is configured the same create/respond/
       close also lands server-side (one deduped row per device token). */
    function surveyApiBase() {
        try {
            var u = new URLSearchParams(location.search).get('syncServer') || (typeof window !== 'undefined' ? window.DAILY_RELAY : '');
            if (u) return String(u).replace(/^ws/, 'http');
            if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && ['localhost', '127.0.0.1'].indexOf(location.hostname) !== -1) return location.origin;
            if (typeof location !== 'undefined' && location.protocol === 'file:') return 'http://localhost:8080';
        } catch (e) { }
        return 'https://daily-2.onrender.com';
    }
    function surveyDeviceToken() {
        try {
            var t = localStorage.getItem('daily_survey_device_token');
            if (!t) {
                t = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID()
                    : 'dev-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
                localStorage.setItem('daily_survey_device_token', t);
            }
            return t;
        } catch (e) { return 'anonymous-device'; }
    }
    function surveyPost(path, body, headers) {
        return fetch(surveyApiBase() + path, {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
            body: JSON.stringify(body)
        }).then(function (r) { return r.json().catch(function () { return null; }); }).catch(function () { return null; });
    }
    function surveyGet(path) {
        return fetch(surveyApiBase() + path)
            .then(function (r) { return r.json().catch(function () { return null; }); })
            .catch(function () { return null; });
    }
    function BarRow(props) {
        return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 } },
            h('span', { style: { width: 150, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text2)' }, title: props.label }, props.label),
            h('div', { style: { flex: 1, height: 10, borderRadius: 5, background: 'var(--bg4)', overflow: 'hidden' } },
                h('div', { style: { height: '100%', width: Math.max(0, Math.min(100, props.pct || 0)) + '%', background: 'var(--blue)', borderRadius: 5, transition: 'width .35s ease' } })),
            h('span', { style: { width: 74, textAlign: 'right', color: 'var(--text3)', flexShrink: 0 } }, props.valueText)
        );
    }

    /* ══════════════════════════════════════════════════════════
       SURVEYS PANEL
       ══════════════════════════════════════════════════════════ */

    function HrSurveys(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose, addToast = props.addToast;
        var React = window.React, useState = React.useState, useMemo = React.useMemo;
        var initial = loadJson(SURVEY_KEY, { templates: [], runs: [] });
        var [customTemplates, setCustomTemplates] = useState(initial.templates || []);
        var [runs, setRuns] = useState(initial.runs || []);
        var [view, setView] = useState('templates');
        var [draft, setDraft] = useState(null);
        var [selectedRunId, setSelectedRunId] = useState(null);
        var [pendingTemplateId, setPendingTemplateId] = useState('');
        var [newRunTitle, setNewRunTitle] = useState('');
        var [answers, setAnswers] = useState({});
        var [submittedCode, setSubmittedCode] = useState(null);
        var [serverStats, setServerStats] = useState(null);
        var [showStartForm, setShowStartForm] = useState(false);

        var allTemplates = BUILTIN_TEMPLATES.concat(customTemplates);
        var selectedRun = runs.filter(function (r) { return r.id === selectedRunId; })[0] || runs[0] || null;

        function persist(nextTemplates, nextRuns) {
            setCustomTemplates(nextTemplates);
            setRuns(nextRuns);
            saveJson(SURVEY_KEY, { templates: nextTemplates, runs: nextRuns });
        }
        function templateById(id) {
            return allTemplates.filter(function (t) { return t.id === id; })[0] || null;
        }
        function toast(msg, type) { if (addToast) addToast(msg, type); }
        function shareSurvey(run) {
            var pageOrigin = (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) ? location.origin : surveyApiBase();
            var link = buildSurveyShareUrl(pageOrigin, surveyApiBase(), run.id);
            copyText(link).then(function () { toast('Survey share link copied — anyone with it can answer anonymously, no sign-in.', 'success'); })
                .catch(function () { toast('Copy failed — link: ' + link, 'error'); });
        }

        function startRunFromTemplate(tpl) {
            if (!tpl) return;
            setPendingTemplateId(tpl.id);
            setNewRunTitle(tpl.name + ' — ' + new Date().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }));
            setSubmittedCode(null);
            setView('respond');
        }
        function createRun() {
            var tpl = templateById(pendingTemplateId);
            if (!tpl) { toast('Choose a template first.', 'error'); return; }
            var run = {
                id: nextId('run'), templateId: tpl.id,
                title: String(newRunTitle || '').trim() || tpl.name,
                template: JSON.parse(JSON.stringify(tpl)),
                closed: false, createdAt: new Date().toISOString(), responses: []
            };
            var nextRuns = [run].concat(runs);
            persist(customTemplates, nextRuns);
            setSelectedRunId(run.id);
            setShowStartForm(false);
            setAnswers({}); setSubmittedCode(null);
            surveyPost('/surveys', { id: run.id, kind: 'survey', title: run.title, template: { questions: run.template.questions } })
                .then(function (res) {
                    if (res && res.mgmtToken) {
                        persist(customTemplates, nextRuns.map(function (r) { return r.id === run.id ? Object.assign({}, r, { mgmtToken: res.mgmtToken }) : r; }));
                    }
                });
            toast('Survey started: “' + run.title + '”. Share the panel on this device to collect anonymous responses.', 'success');
        }
        function setAnswer(qid, value) {
            setAnswers(function (prev) {
                var next = Object.assign({}, prev);
                if (value === undefined) delete next[qid]; else next[qid] = value;
                return next;
            });
        }
        function submitResponse() {
            if (!selectedRun || selectedRun.closed) return;
            var tpl = selectedRun.template || templateById(selectedRun.templateId);
            if (!tpl) return;
            for (var i = 0; i < tpl.questions.length; i++) {
                var q = tpl.questions[i];
                if (!q.required) continue;
                var a = answers[q.id];
                var empty = a === undefined || a === null || (typeof a === 'string' && !a.trim()) || (Array.isArray(a) && !a.length);
                if (empty) { toast('Please answer the required question: “' + q.label + '”.', 'error'); return; }
            }
            var response = { id: nextId('resp'), at: new Date().toISOString(), answers: answers };
            var nextRuns = runs.map(function (r) {
                return r.id === selectedRun.id ? Object.assign({}, r, { responses: (r.responses || []).concat([response]) }) : r;
            });
            persist(customTemplates, nextRuns);
            /* Register first (idempotent) so runs created before the database
               was configured still sync on their next response. */
            surveyPost('/surveys', { id: selectedRun.id, kind: 'survey', title: selectedRun.title, template: { questions: tpl.questions } })
                .then(function () {
                    return surveyPost('/surveys/' + encodeURIComponent(selectedRun.id) + '/responses', { respondentToken: surveyDeviceToken(), answers: response.answers });
                })
                .then(function (res) {
                    if (!res || !res.ok) toast('Saved on this device — the survey database did not accept it. Open the app from your local backend (http://localhost:8080) with DATABASE_URL set.', 'info');
                });
            setSubmittedCode(response.id);
            setAnswers({});
            toast('Response recorded anonymously ✓', 'success');
        }

        /* ---- builder ---- */
        function newDraft() {
            var created = createSurveyTemplate({ name: '', description: '', category: 'Custom', questions: [blankQuestion('rating', function () { return nextId('q'); })] }, function () { return nextId('t'); });
            setDraft(created.template);
            setView('builder');
        }
        function editDraft(tpl) {
            setDraft(JSON.parse(JSON.stringify(tpl)));
            setView('builder');
        }
        function patchQuestion(qid, patch) {
            setDraft(function (prev) {
                if (!prev) return prev;
                return Object.assign({}, prev, {
                    questions: prev.questions.map(function (q) { return q.id === qid ? Object.assign({}, q, patch) : q; })
                });
            });
        }
        function saveDraft() {
            if (!draft) return;
            var created = createSurveyTemplate(draft, function () { return nextId('x'); });
            if (created.errors.length) { toast(created.errors[0], 'error'); return; }
            var exists = customTemplates.some(function (t) { return t.id === created.template.id; });
            var next = exists
                ? customTemplates.map(function (t) { return t.id === created.template.id ? created.template : t; })
                : [created.template].concat(customTemplates);
            persist(next, runs);
            setDraft(null);
            setView('templates');
            toast('Template saved: “' + created.template.name + '”.', 'success');
        }
        function deleteTemplate(tpl) {
            persist(customTemplates.filter(function (t) { return t.id !== tpl.id; }), runs);
            toast('Template deleted: “' + tpl.name + '”.', 'info');
        }
        function exportTemplate(tpl) {
            downloadText(tpl.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-template.json', JSON.stringify(tpl, null, 2), 'application/json');
            toast('Template exported as JSON.', 'success');
        }
        function importTemplateFile(e) {
            var file = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!file) return;
            file.text().then(function (text) {
                var parsed = null;
                try { parsed = JSON.parse(text); } catch (err) { parsed = null; }
                if (!parsed || !parsed.name || !Array.isArray(parsed.questions)) { toast('That file is not a survey template JSON.', 'error'); return; }
                var created = createSurveyTemplate(parsed, function () { return nextId('i'); });
                if (created.errors.length) { toast(created.errors[0], 'error'); return; }
                created.template.id = nextId('tpl');
                created.template.builtIn = false;
                persist([created.template].concat(customTemplates), runs);
                toast('Imported template: “' + created.template.name + '”.', 'success');
            }).catch(function () { toast('Could not read that file.', 'error'); });
        }

        function renderQuestionInput(q, value, onChange, disabled) {
            var common = { disabled: disabled };
            if (q.type === 'rating' || q.type === 'nps') {
                var max = q.type === 'nps' ? 10 : (q.scaleMax || 5);
                var min = q.type === 'nps' ? 0 : 1;
                var btns = [];
                for (var n = min; n <= max; n++) {
                    btns.push(h('button', Object.assign({
                        key: n, type: 'button', 'aria-label': 'Rate ' + n + ' for ' + q.label,
                        className: 'btn' + (value === n ? ' primary' : ''),
                        style: { minWidth: 34, padding: '5px 0', fontSize: 12 },
                        onClick: function (num) { return function () { onChange(num); }; }(n)
                    }, common), String(n)));
                }
                return h('div', null,
                    h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } }, btns),
                    (q.minLabel || q.maxLabel) ? h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text3)', marginTop: 3 } },
                        h('span', null, q.minLabel || ''), h('span', null, q.maxLabel || '')) : null);
            }
            if (q.type === 'choice') {
                return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
                    (q.options || []).map(function (o) {
                        var sel = value === o.id;
                        return h('button', Object.assign({
                            key: o.id, type: 'button', 'aria-label': o.text, className: 'btn' + (sel ? ' primary' : ''),
                            style: { textAlign: 'left', fontSize: 12, padding: '7px 12px' },
                            onClick: function () { onChange(o.id); }
                        }, common), (sel ? '● ' : '○ ') + o.text);
                    }));
            }
            if (q.type === 'multi') {
                var arr = Array.isArray(value) ? value : [];
                return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
                    (q.options || []).map(function (o) {
                        var sel = arr.indexOf(o.id) !== -1;
                        return h('button', Object.assign({
                            key: o.id, type: 'button', 'aria-label': o.text, className: 'btn' + (sel ? ' primary' : ''),
                            style: { textAlign: 'left', fontSize: 12, padding: '7px 12px' },
                            onClick: function () {
                                onChange(sel ? arr.filter(function (x) { return x !== o.id; }) : arr.concat([o.id]));
                            }
                        }, common), (sel ? '☑ ' : '☐ ') + o.text);
                    }));
            }
            if (q.type === 'yesno') {
                return h('div', { style: { display: 'flex', gap: 6 } },
                    ['yes', 'no'].map(function (v) {
                        return h('button', Object.assign({
                            key: v, type: 'button', 'aria-label': v === 'yes' ? 'Yes for ' + q.label : 'No for ' + q.label,
                            className: 'btn' + (value === v ? ' primary' : ''), style: { fontSize: 12, padding: '6px 18px' },
                            onClick: function () { onChange(v); }
                        }, common), v === 'yes' ? 'Yes' : 'No');
                    }));
            }
            if (q.type === 'longtext') {
                return h('textarea', Object.assign({
                    className: 'finput', rows: 3, value: value || '', 'aria-label': q.label, placeholder: 'Type your answer…',
                    style: { width: '100%', resize: 'vertical', fontSize: 12 },
                    onChange: function (e) { onChange(e.target.value); }
                }, common));
            }
            return h('input', Object.assign({
                className: 'finput', value: value || '', 'aria-label': q.label, placeholder: 'Type your answer…',
                style: Object.assign({}, INPUT, { width: '100%' }),
                onChange: function (e) { onChange(e.target.value); }
            }, common));
        }

        function renderTemplatesView() {
            return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', padding: '12px 14px' } },
                h('div', { style: HINT }, 'Local-first HR surveys: no accounts, no tracking, no server. Responses carry only a random code — never a name. Start from a ready template or build your own, then share the run link and analyse answers here.'),
                h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))', gap: 12, alignItems: 'start' } },
                    allTemplates.map(function (tpl) {
                        var runCount = runs.filter(function (r) { return r.templateId === tpl.id; }).length;
                        return h('div', { key: tpl.id, style: Object.assign({}, CARD, { borderLeft: '4px solid var(--blue)', padding: '14px 16px', minWidth: 0 }) },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                            h('span', { style: { fontSize: 14, fontWeight: 700 } }, tpl.name),
                            h('span', { style: { fontSize: 10, color: 'var(--text3)', border: '1px solid var(--border)', borderRadius: 20, padding: '2px 8px' } }, tpl.category || 'Custom'),
                            tpl.builtIn ? h('span', { style: { fontSize: 10, color: 'var(--blue)' } }, 'Built-in') : null,
                            h('span', { style: { fontSize: 11, color: 'var(--text3)', marginLeft: 'auto' } }, tpl.questions.length + ' questions' + (runCount ? ' · ' + runCount + ' run(s)' : ''))),
                        tpl.description ? h('div', { style: Object.assign({}, HINT, { marginTop: 4 }) }, tpl.description) : null,
                        h('div', { style: { display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' } },
                            h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '5px 13px' }, 'aria-label': 'Start survey from ' + tpl.name, onClick: function () { startRunFromTemplate(tpl); } },
                                h(Icon, { name: 'Play', size: 12 }), ' Start survey'),
                            !tpl.builtIn ? h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '5px 12px' }, onClick: function () { editDraft(tpl); } },
                                h(Icon, { name: 'Pencil', size: 12 }), ' Edit') : null,
                            h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '5px 12px' }, onClick: function () { exportTemplate(tpl); } },
                                h(Icon, { name: 'Download', size: 12 }), ' Export JSON'),
                            !tpl.builtIn ? h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '5px 12px', color: 'var(--red)' }, onClick: function () { deleteTemplate(tpl); } },
                                h(Icon, { name: 'Trash2', size: 12 }), ' Delete') : null));
                    })),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '6px 14px' }, onClick: newDraft },
                        h(Icon, { name: 'Plus', size: 12 }), ' New custom template'),
                    h('label', { className: 'btn', style: { fontSize: 12, padding: '6px 14px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 } },
                        h(Icon, { name: 'Upload', size: 12 }), ' Import template JSON',
                        h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Import template JSON file', style: { display: 'none' }, onChange: importTemplateFile }))));
        }

        function renderBuilderView() {
            if (!draft) return h('div', { style: { padding: 16, color: 'var(--text3)' } }, 'Nothing to edit.');
            function upd(patch) { setDraft(function (prev) { return prev ? Object.assign({}, prev, patch) : prev; }); }
            return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', padding: '12px 14px' } },
                h('div', null,
                    h('label', { style: LABEL }, 'Template name'),
                    h('input', { className: 'finput', value: draft.name || '', 'aria-label': 'Template name', placeholder: 'e.g. Benefits satisfaction', style: INPUT, onChange: function (e) { upd({ name: e.target.value }); } })),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { flex: '1 1 200px' } },
                        h('label', { style: LABEL }, 'Category'),
                        h('input', { className: 'finput', value: draft.category || '', 'aria-label': 'Template category', style: INPUT, onChange: function (e) { upd({ category: e.target.value }); } })),
                    h('div', { style: { flex: '2 1 260px' } },
                        h('label', { style: LABEL }, 'Description (for respondents)'),
                        h('input', { className: 'finput', value: draft.description || '', 'aria-label': 'Template description', style: INPUT, onChange: function (e) { upd({ description: e.target.value }); } }))),
                h('div', { style: { fontSize: 12, fontWeight: 700 } }, 'Questions (' + draft.questions.length + ')'),
                draft.questions.map(function (q, qi) {
                    var typeMeta = QUESTION_TYPES[q.type] || QUESTION_TYPES.text;
                    return h('div', { key: q.id, style: CARD },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 } },
                            h('span', { style: { fontSize: 10, color: 'var(--blue)', border: '1px solid var(--border)', borderRadius: 20, padding: '2px 8px' } }, typeMeta.label),
                            h('button', { type: 'button', className: 'btn', style: { fontSize: 11, padding: '3px 9px', marginLeft: 'auto' }, 'aria-label': 'Move question up', disabled: qi === 0,
                                onClick: function () { setDraft(function (prev) { var qs = prev.questions.slice(); var tmp = qs[qi - 1]; qs[qi - 1] = qs[qi]; qs[qi] = tmp; return Object.assign({}, prev, { questions: qs }); }); } }, '↑ Up'),
                            h('button', { type: 'button', className: 'btn', style: { fontSize: 11, padding: '3px 9px' }, 'aria-label': 'Move question down', disabled: qi === draft.questions.length - 1,
                                onClick: function () { setDraft(function (prev) { var qs = prev.questions.slice(); var tmp = qs[qi + 1]; qs[qi + 1] = qs[qi]; qs[qi] = tmp; return Object.assign({}, prev, { questions: qs }); }); } }, '↓ Down'),
                            h('button', { type: 'button', className: 'btn', style: { fontSize: 11, padding: '3px 9px', color: 'var(--red)' }, 'aria-label': 'Delete question',
                                onClick: function () { setDraft(function (prev) { return Object.assign({}, prev, { questions: prev.questions.filter(function (x) { return x.id !== q.id; }) }); }); } },
                                h(Icon, { name: 'Trash2', size: 11 }), ' Delete')),
                        h('input', { className: 'finput', value: q.label || '', 'aria-label': 'Question label', placeholder: 'Type the question…', style: Object.assign({}, INPUT, { width: '100%', marginBottom: 6 }),
                            onChange: function (e) { patchQuestion(q.id, { label: e.target.value }); } }),
                        h('input', { className: 'finput', value: q.help || '', 'aria-label': 'Question help text (optional)', placeholder: 'Help text (optional)', style: Object.assign({}, INPUT, { width: '100%', marginBottom: 6, fontSize: 11 }),
                            onChange: function (e) { patchQuestion(q.id, { help: e.target.value }); } }),
                        (q.type === 'choice' || q.type === 'multi') ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 6 } },
                            (q.options || []).map(function (o) {
                                return h('div', { key: o.id, style: { display: 'flex', gap: 5, alignItems: 'center' } },
                                    h('input', { className: 'finput', value: o.text || '', 'aria-label': 'Option text', style: Object.assign({}, INPUT, { flex: 1 }), onChange: function (e) {
                                        var text = e.target.value;
                                        setDraft(function (prev) {
                                            return Object.assign({}, prev, { questions: prev.questions.map(function (x) {
                                                if (x.id !== q.id) return x;
                                                return Object.assign({}, x, { options: (x.options || []).map(function (oo) { return oo.id === o.id ? Object.assign({}, oo, { text: text }) : oo; }) });
                                            }) });
                                        });
                                    } }),
                                    h('button', { type: 'button', className: 'btn', style: { fontSize: 11, padding: '4px 9px', color: 'var(--red)' }, 'aria-label': 'Delete option',
                                        onClick: function () {
                                            setDraft(function (prev) {
                                                return Object.assign({}, prev, { questions: prev.questions.map(function (x) {
                                                    return x.id === q.id ? Object.assign({}, x, { options: (x.options || []).filter(function (oo) { return oo.id !== o.id; }) }) : x;
                                                }) });
                                            });
                                        } }, '✕'));
                            }),
                            h('button', { type: 'button', className: 'btn', style: { fontSize: 11, padding: '4px 10px', alignSelf: 'flex-start' },
                                onClick: function () {
                                    var nid = nextId('opt');
                                    setDraft(function (prev) {
                                        return Object.assign({}, prev, { questions: prev.questions.map(function (x) {
                                            return x.id === q.id ? Object.assign({}, x, { options: (x.options || []).concat([{ id: nid, text: 'New option' }]) }) : x;
                                        }) });
                                    });
                                } }, '+ Add option')) : null,
                        q.type === 'rating' ? h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 } },
                            h('label', { style: Object.assign({}, LABEL, { marginBottom: 0 }) }, 'Scale max ',
                                h(PillSelect, { value: String(q.scaleMax || 5), ariaLabel: 'Rating scale maximum', style: { width: 70 },
                                    options: [3, 4, 5, 6, 7, 10].map(function (n) { return { value: String(n), label: String(n) }; }),
                                    onChange: function (v) { patchQuestion(q.id, { scaleMax: parseInt(v, 10) }); } })),
                            h('input', { className: 'finput', value: q.minLabel || '', 'aria-label': 'Lowest label', placeholder: 'Lowest (e.g. Very poor)', style: Object.assign({}, INPUT, { width: 170 }),
                                onChange: function (e) { patchQuestion(q.id, { minLabel: e.target.value }); } }),
                            h('input', { className: 'finput', value: q.maxLabel || '', 'aria-label': 'Highest label', placeholder: 'Highest (e.g. Excellent)', style: Object.assign({}, INPUT, { width: 170 }),
                                onChange: function (e) { patchQuestion(q.id, { maxLabel: e.target.value }); } })) : null,
                        h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text2)', cursor: 'pointer' } },
                            h('input', { type: 'checkbox', checked: !!q.required, 'aria-label': 'Required question', onChange: function (e) { patchQuestion(q.id, { required: e.target.checked }); } }),
                            'Required — must be answered'));
                }),
                h('div', null,
                    h('div', { style: Object.assign({}, LABEL, { marginBottom: 6 }) }, 'Add question'),
                    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                        Object.keys(QUESTION_TYPES).map(function (type) {
                            return h('button', { key: type, type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px' },
                                onClick: function () {
                                    var nq = blankQuestion(type, function () { return nextId('q'); });
                                    setDraft(function (prev) { return Object.assign({}, prev, { questions: prev.questions.concat([nq]) }); });
                                } }, '+ ' + QUESTION_TYPES[type].label);
                        }))),
                h('div', { style: { display: 'flex', gap: 6 } },
                    h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '6px 16px' }, onClick: saveDraft },
                        h(Icon, { name: 'Check', size: 12 }), ' Save template'),
                    h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '6px 14px' }, onClick: function () { setDraft(null); setView('templates'); } }, 'Cancel')));
        }

        function renderRespondView() {
            var pendingTpl = templateById(pendingTemplateId);
            var tpl = selectedRun ? (selectedRun.template || templateById(selectedRun.templateId)) : null;
            return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', padding: '12px 14px' } },
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                    h('button', {
                        type: 'button', 'aria-label': 'New survey run',
                        style: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', fontSize: 13, fontWeight: 700, borderRadius: 10, cursor: 'pointer', color: '#fff', border: 'none', background: 'var(--blue)', boxShadow: showStartForm ? '0 0 0 2px var(--bg2), 0 0 0 4px var(--blue)' : 'none' },
                        onClick: function () { setShowStartForm(function (v) { return !v; }); }
                    }, h(Icon, { name: 'Plus', size: 13 }), ' New survey run'),
                    h('span', { style: { marginLeft: 'auto', fontSize: 11.5, color: 'var(--text3)' } }, runs.length ? runs.length + (runs.length === 1 ? ' run' : ' runs') : 'No runs yet')),
                showStartForm && h('div', { style: CARD },
                    h('div', { style: { fontSize: 13, fontWeight: 700, marginBottom: 6 } }, 'Start a new survey run'),
                    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'end' } },
                        h('div', { style: { flex: '1 1 200px' } },
                            h('label', { style: LABEL }, 'Template'),
                            h(PillSelect, { value: pendingTemplateId, ariaLabel: 'Template for new survey', style: { width: '100%' },
                                options: [{ value: '', label: 'Choose a template…' },
                                    ...allTemplates.map(function (t) { return { value: t.id, label: t.name }; })],
                                onChange: function (v) { setPendingTemplateId(v); var t = templateById(v); if (t && !newRunTitle) setNewRunTitle(t.name); } })),
                        h('div', { style: { flex: '1 1 200px' } },
                            h('label', { style: LABEL }, 'Survey title'),
                            h('input', { className: 'finput', value: newRunTitle, 'aria-label': 'Survey run title', placeholder: pendingTpl ? pendingTpl.name : 'Survey title', style: INPUT, onChange: function (e) { setNewRunTitle(e.target.value); } })),
                        h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '7px 14px' }, onClick: createRun },
                            h(Icon, { name: 'Play', size: 12 }), ' Start survey')),
                    h('div', { style: Object.assign({}, HINT, { marginTop: 8 }) }, 'Answers are anonymous: no name or email is collected, only a random response code at the end.')),
                runs.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))', gap: 12, alignItems: 'start' } },
                    runs.map(function (r) {
                        var rTpl = r.template || templateById(r.templateId);
                        return h('div', { key: r.id, style: Object.assign({}, CARD, { borderLeft: '4px solid ' + (r.closed ? 'var(--red)' : 'var(--blue)'), padding: '14px 16px', minWidth: 0 }) },
                            h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' } },
                                h('span', { style: { flex: '1 1 180px', minWidth: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.3 } }, r.title),
                                r.closed
                                    ? h('span', { style: { fontSize: 10, fontWeight: 700, color: 'var(--red)', border: '1px solid var(--red-dim)', background: 'var(--red-dim)', borderRadius: 20, padding: '3px 9px' } }, 'Closed')
                                    : h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, color: 'var(--green)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 9px' } },
                                        h('span', { style: { width: 7, height: 7, borderRadius: 3.5, background: 'var(--green)', boxShadow: '0 0 8px var(--green)' } }), 'OPEN')),
                            h('div', { style: Object.assign({}, HINT, { marginTop: 4 }) },
                                (rTpl ? rTpl.name : 'Survey') + ' · ' + (rTpl ? rTpl.questions.length : 0) + ' questions · ' + (r.responses || []).length + ' responses'),
                            h('div', { style: { display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' } },
                                h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '6px 13px', fontWeight: 700 }, disabled: r.closed,
                                    onClick: function () { setSelectedRunId(r.id); setAnswers({}); setSubmittedCode(null); } },
                                    h(Icon, { name: 'Send', size: 12 }), r.closed ? 'Closed' : ' Answer'),
                                h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '6px 12px' },
                                    onClick: function () { shareSurvey(r); } },
                                    h(Icon, { name: 'Share2', size: 12 }), ' Share survey'),
                                h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '6px 12px' },
                                    onClick: function () { setSelectedRunId(r.id); setView('analysis'); } },
                                    h(Icon, { name: 'BarChart3', size: 12 }), ' Analysis')));
                    })) : h('div', { style: { textAlign: 'center', padding: '22px 12px', color: 'var(--text3)' } },
                    h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: 8 } }, h(Icon, { name: 'ClipboardList', size: 30 })),
                    h('div', { style: { fontSize: 13, fontWeight: 600, color: 'var(--text2)' } }, 'No survey runs yet'),
                    h('div', { style: { fontSize: 12, marginTop: 3 } }, 'Tap + New survey run above to start collecting anonymous responses.')),
                selectedRun && tpl ? h('div', { style: Object.assign({}, CARD, { borderTop: '3px solid var(--blue)' }) },
                    h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' } },
                        h('span', { style: { flex: '1 1 220px', minWidth: 0, fontSize: 16, fontWeight: 700 } }, selectedRun.title),
                        h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '6px 13px', fontWeight: 700 },
                            onClick: function () { shareSurvey(selectedRun); } },
                            h(Icon, { name: 'Share2', size: 12 }), ' Share survey')),
                    h('div', { style: Object.assign({}, HINT, { marginTop: 2, marginBottom: 4 }) },
                        tpl.name + ' · ' + tpl.questions.length + ' questions · ' + (selectedRun.responses || []).length + ' responses so far' + (selectedRun.closed ? ' · CLOSED' : '')),
                    submittedCode ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 } },
                        h('div', { style: { fontSize: 13, color: 'var(--green)' } }, '✓ Response recorded anonymously. Your code: ', h('b', null, submittedCode)),
                        h('div', null,
                            h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '5px 13px' }, onClick: function () { setView('analysis'); } }, 'View analysis'),
                            ' ',
                            h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '5px 13px' }, onClick: function () { setSubmittedCode(null); } }, 'Submit another response')))
                        : selectedRun.closed
                            ? h('div', { style: Object.assign({}, HINT, { marginTop: 8 }) }, 'This survey is closed — reopen it from the Analysis tab to collect more responses.')
                            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, marginTop: 8 } },
                                tpl.questions.map(function (q) {
                                    return h('div', { key: q.id },
                                        h('div', { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 5 } }, q.label, q.required ? h('span', { style: { color: 'var(--red)' } }, ' *') : null),
                                        q.help ? h('div', { style: Object.assign({}, HINT, { marginBottom: 5 }) }, q.help) : null,
                                        renderQuestionInput(q, answers[q.id], function (v) { setAnswer(q.id, v); }, false));
                                }),
                                h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '7px 16px', alignSelf: 'flex-start' }, onClick: submitResponse },
                                    h(Icon, { name: 'Send', size: 12 }), ' Submit response anonymously'))) : null);
        }

        function renderAnalysisView() {
            var run = selectedRun;
            var tpl = run ? (run.template || templateById(run.templateId)) : null;
            if (!run || !tpl) return h('div', { style: { padding: 16, color: 'var(--text3)', fontSize: 12.5 } }, 'Start a survey run first (Templates → Start survey), then analyse its responses here.');
            var stats = analyzeSurveyResponses(tpl, run.responses || []);
            function toggleClosed() {
                var nextRuns = runs.map(function (r) { return r.id === run.id ? Object.assign({}, r, { closed: !r.closed }) : r; });
                persist(customTemplates, nextRuns);
                if (!run.closed) surveyPost('/surveys/' + encodeURIComponent(run.id) + '/close', {}, { 'x-survey-token': run.mgmtToken || '' });
                toast(run.closed ? 'Survey reopened — responses are open again.' : 'Survey closed — no new responses.', 'info');
            }
            return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', padding: '12px 14px' } },
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'end' } },
                    h('div', { style: { flex: '1 1 240px' } },
                        h('label', { style: LABEL }, 'Survey run'),
                        h(PillSelect, { value: run.id, ariaLabel: 'Select survey run for analysis', style: { width: '100%' },
                            options: runs.map(function (r) { return { value: r.id, label: r.title + ' (' + (r.responses || []).length + ' responses)' }; }),
                            onChange: setSelectedRunId })),
                    h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '6px 13px' }, onClick: toggleClosed },
                        run.closed ? 'Reopen survey' : 'Close survey'),
                    h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '6px 13px' },
                        onClick: function () { downloadText(run.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-responses.csv', surveyResponsesToCsv(tpl, run), 'text/csv'); toast('Responses exported as CSV.', 'success'); } },
                        h(Icon, { name: 'Download', size: 12 }), ' Export CSV'),
                    h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '6px 13px' },
                        onClick: function () {
                            surveyGet('/surveys/' + encodeURIComponent(run.id) + '/results').then(function (res) {
                                if (res && res.ok) { setServerStats({ runId: run.id, total: res.total }); toast('Server has ' + res.total + ' stored responses for this survey (Postgres).', 'success'); }
                                else toast('Server results unavailable — the survey database may not be configured yet.', 'error');
                            });
                        } },
                        h(Icon, { name: 'Database', size: 12 }), ' Server results'),
                    h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '6px 13px', fontWeight: 700 },
                        onClick: function () { shareSurvey(run); } },
                        h(Icon, { name: 'Share2', size: 12 }), ' Share survey')),
                h('div', { style: { fontSize: 15, fontWeight: 700 } }, run.title,
                    h('span', { style: { fontSize: 12, color: 'var(--text3)', fontWeight: 400 } }, ' · ' + (run.responses || []).length + ' anonymous responses' + (run.closed ? ' · closed' : '')
                        + (serverStats && serverStats.runId === run.id ? ' · ' + serverStats.total + ' stored in database' : ''))),
                !(run.responses || []).length
                    ? h('div', { style: HINT }, 'No responses yet. Open the Respond tab and submit the survey — analysis appears here instantly.')
                    : stats.map(function (st, i) {
                        var head = h('div', { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 6 } },
                            (i + 1) + '. ' + st.label,
                            h('span', { style: { fontSize: 10, color: 'var(--text3)', fontWeight: 400, marginLeft: 6 } },
                                QUESTION_TYPES[st.type] ? QUESTION_TYPES[st.type].label : st.type));
                        var body = null;
                        if (st.type === 'rating' || st.type === 'nps') {
                            var maxCount = Math.max.apply(null, st.distribution.map(function (d) { return d.count; }).concat([1]));
                            body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                                st.type === 'nps'
                                    ? h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 } },
                                        h('span', null, 'NPS score: ', h('b', { style: { color: 'var(--blue)', fontSize: 15 } }, st.npsScore == null ? '—' : st.npsScore)),
                                        h('span', null, 'Promoters (9–10): ', h('b', null, String(st.promoters))),
                                        h('span', null, 'Passives (7–8): ', h('b', null, String(st.passives))),
                                        h('span', null, 'Detractors (0–6): ', h('b', null, String(st.detractors))))
                                    : h('div', { style: { fontSize: 12 } }, 'Average: ', h('b', { style: { color: 'var(--blue)', fontSize: 15 } }, st.average == null ? '—' : st.average), h('span', { style: { color: 'var(--text3)' } }, ' / ' + (st.distribution.length ? st.distribution[st.distribution.length - 1].value : ''))),
                                st.distribution.map(function (d) {
                                    return h(BarRow, { key: d.value, label: String(d.value), pct: d.count / maxCount * 100, valueText: d.count + ' (' + (st.count ? Math.round(d.count / st.count * 1000) / 10 : 0) + '%)' });
                                }));
                        } else if (st.type === 'choice' || st.type === 'multi') {
                            body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
                                st.distribution.map(function (d) {
                                    return h(BarRow, { key: d.optionId, label: d.text, pct: d.pct, valueText: d.count + ' (' + d.pct + '%)' });
                                }));
                        } else if (st.type === 'yesno') {
                            body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
                                h(BarRow, { label: 'Yes', pct: st.yesPct, valueText: st.yes + ' (' + st.yesPct + '%)' }),
                                h(BarRow, { label: 'No', pct: st.count ? Math.round((1000 - st.yesPct * 10)) / 10 : 0, valueText: st.no + ' (' + (st.count ? Math.round(st.no / st.count * 1000) / 10 : 0) + '%)' }));
                        } else {
                            body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 220, overflowY: 'auto' } },
                                st.texts.map(function (t, ti) {
                                    return h('div', { key: ti, style: { fontSize: 12, background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', overflowWrap: 'anywhere' } }, t);
                                }));
                        }
                        return h('div', { key: st.questionId, style: CARD }, head, body,
                            h('div', { style: Object.assign({}, HINT, { marginTop: 6 }) }, st.count + ' answered'));
                    }));
        }

        var tabBtn = function (id, label, icon) {
            return h('button', {
                type: 'button', 'aria-label': label, onClick: function () { setView(id); },
                style: {
                    padding: '6px 14px', fontSize: 12, fontWeight: 600, borderRadius: 8, cursor: 'pointer',
                    border: '1px solid ' + (view === id ? 'var(--blue)' : 'var(--border)'),
                    background: view === id ? 'var(--blue-dim)' : 'transparent',
                    color: view === id ? 'var(--blue)' : 'var(--text2)'
                }
            }, h(Icon, { name: icon, size: 12 }), ' ' + label);
        };

        return h(Panel, { title: 'HR Survey Builder', icon: 'ClipboardList', onClose: onClose, initW: 980, initH: 720, storageKey: 'hrsurveys' },
            h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } },
                h('div', { style: { display: 'flex', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap', flexShrink: 0 } },
                    tabBtn('templates', 'Templates', 'LayoutGrid'),
                    tabBtn('respond', 'Respond', 'Send'),
                    tabBtn('analysis', 'Analysis', 'BarChart3'),
                    view === 'builder' ? tabBtn('builder', 'Builder', 'PenLine') : null),
                view === 'templates' ? renderTemplatesView()
                    : view === 'builder' ? renderBuilderView()
                    : view === 'respond' ? renderRespondView()
                    : renderAnalysisView()));
    }

    /* ══════════════════════════════════════════════════════════
       POLLS PANEL
       ══════════════════════════════════════════════════════════ */

    function HrPolls(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose, addToast = props.addToast;
        var React = window.React, useState = React.useState;
        var [polls, setPolls] = useState(function () { return loadJson(POLL_KEY, []); });
        var [votesMap, setVotesMap] = useState(function () { return loadJson(POLL_VOTES_KEY, {}); });
        var [question, setQuestion] = useState('');
        var [optionTexts, setOptionTexts] = useState(['', '']);
        var [multiple, setMultiple] = useState(false);
        var [selection, setSelection] = useState({});
        var [importCode, setImportCode] = useState('');
        var [liveCounts, setLiveCounts] = useState({});
        var [view, setView] = useState('list');

        function toast(msg, type) { if (addToast) addToast(msg, type); }
        function refreshLiveCounts(pollId) {
            return surveyGet('/surveys/' + encodeURIComponent(pollId) + '/results').then(function (res) {
                if (!res || !res.ok || !Array.isArray(res.counts)) return;
                var counts = {};
                res.counts.forEach(function (c) { counts[c.optionId] = c.votes; });
                setLiveCounts(function (prev) {
                    var next = Object.assign({}, prev);
                    next[pollId] = { total: res.total, counts: counts };
                    return next;
                });
            });
        }
        function registerPoll(poll, baseList) {
            return surveyPost('/surveys', {
                id: poll.id, kind: 'poll', title: poll.question,
                template: { multiple: !!poll.multiple, options: (poll.options || []).map(function (o) { return { id: o.id, text: o.text }; }) }
            }).then(function (res) {
                if (res && res.mgmtToken) {
                    persistPolls(baseList.map(function (p) { return p.id === poll.id ? Object.assign({}, p, { mgmtToken: res.mgmtToken }) : p; }));
                }
            });
        }
        function persistPolls(next) { setPolls(next); saveJson(POLL_KEY, next); }
        function persistVotes(next) { setVotesMap(next); saveJson(POLL_VOTES_KEY, next); }

        function createPollFromForm() {
            var created = createPoll(question, optionTexts, { multiple: multiple }, function () { return nextId('opt'); });
            if (!created.poll) { toast(created.errors[0] || 'Could not create poll.', 'error'); return; }
            persistPolls([created.poll].concat(polls));
            registerPoll(created.poll, [created.poll].concat(polls));
            setQuestion(''); setOptionTexts(['', '']); setMultiple(false);
            setView('list');
            toast('Poll created — tap an option to vote anonymously.', 'success');
        }
        function currentSelection(poll) {
            if (selection[poll.id] !== undefined) return selection[poll.id];
            return votesMap[poll.id] || [];
        }
        function toggleSelect(poll, oid) {
            var cur = currentSelection(poll).slice();
            var next = poll.multiple
                ? (cur.indexOf(oid) !== -1 ? cur.filter(function (x) { return x !== oid; }) : cur.concat([oid]))
                : [oid];
            setSelection(function (prev) { var n = Object.assign({}, prev); n[poll.id] = next; return n; });
        }
        function submitVote(poll) {
            var chosen = currentSelection(poll);
            var res = castVote(poll, chosen, votesMap[poll.id] || []);
            if (res.error) { toast(res.error, 'error'); return; }
            persistPolls(polls.map(function (p) { return p.id === poll.id ? res.poll : p; }));
            var nextVotes = Object.assign({}, votesMap); nextVotes[poll.id] = chosen;
            persistVotes(nextVotes);
            /* Register first (idempotent) so polls created before the database
               was configured still sync on their next vote. */
            registerPoll(poll, polls)
                .then(function () {
                    return surveyPost('/surveys/' + encodeURIComponent(poll.id) + '/responses', { respondentToken: surveyDeviceToken(), answers: { choiceIds: chosen } });
                })
                .then(function (res) {
                    if (!res || !res.ok) toast('Saved on this device — the survey database did not accept this vote. Open the app from your local backend (http://localhost:8080) with DATABASE_URL set.', 'info');
                    else refreshLiveCounts(poll.id);
                });
            toast('Vote recorded — anonymous, no name stored.', 'success');
        }
        function resetPollVotes(poll) {
            var reset = Object.assign({}, poll, {
                ballots: 0,
                options: (poll.options || []).map(function (o) { return Object.assign({}, o, { votes: 0 }); })
            });
            persistPolls(polls.map(function (p) { return p.id === poll.id ? reset : p; }));
            var nextVotes = Object.assign({}, votesMap); delete nextVotes[poll.id];
            persistVotes(nextVotes);
            toast('Votes reset for this poll on this device.', 'info');
        }
        function importPoll() {
            var decoded = decodePollCode(importCode);
            if (!decoded) { toast('That code does not look like a poll code.', 'error'); return; }
            if (polls.some(function (p) { return p.id === decoded.id; })) decoded.id = nextId('poll');
            persistPolls([decoded].concat(polls));
            registerPoll(decoded, [decoded].concat(polls));
            setImportCode('');
            setView('list');
            toast('Poll imported: “' + decoded.question + '”.', 'success');
        }

        function renderPollCard(poll) {
            var accent = pollAccent(poll.id);
            var live = liveCounts[poll.id];
            var res = live ? {
                ballots: live.total,
                results: (poll.options || []).map(function (o) {
                    var votes = live.counts[o.id] || 0;
                    return { optionId: o.id, text: o.text, votes: votes, pct: live.total ? Math.round(votes / live.total * 1000) / 10 : 0 };
                })
            } : pollResults(poll);
            var voted = votesMap[poll.id] || null;
            var mine = currentSelection(poll);
            var changed = JSON.stringify(mine.slice().sort()) !== JSON.stringify((voted || []).slice().sort());
            var showResults = !!voted || poll.closed || res.ballots > 0;
            var children = [
                h('div', { key: 'q', style: { display: 'flex', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' } },
                    h('span', { style: { flex: '1 1 220px', minWidth: 0, fontSize: 17, fontWeight: 700, lineHeight: 1.3, letterSpacing: '-.01em' } }, poll.question),
                    poll.closed
                        ? h('span', { style: { fontSize: 10, fontWeight: 700, color: 'var(--red)', border: '1px solid var(--red-dim)', background: 'var(--red-dim)', borderRadius: 20, padding: '3px 9px' } }, 'Closed')
                        : h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, color: 'var(--green)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 9px' } },
                            h('span', { style: { width: 7, height: 7, borderRadius: 3.5, background: 'var(--green)', boxShadow: '0 0 8px var(--green)' } }), live ? 'LIVE' : 'OPEN'),
                    poll.multiple ? h('span', { style: { fontSize: 10, fontWeight: 600, color: accent, border: '1px solid ' + accent, borderRadius: 20, padding: '3px 9px' } }, 'Multiple choice') : null,
                    h('span', { style: { marginLeft: 'auto', textAlign: 'right', lineHeight: 1.1 } },
                        h('span', { style: { fontSize: 17, fontWeight: 800, color: accent } }, String(res.ballots)),
                        h('span', { style: { display: 'block', fontSize: 10, color: 'var(--text3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em' } }, res.ballots === 1 ? 'vote' : 'votes')))
            ];
            if (!poll.closed) {
                children.push(h('div', {
                    key: 'opts', style: { display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }
                }, (poll.options || []).map(function (o) {
                    var sel = mine.indexOf(o.id) !== -1;
                    var resultRow = res.results.filter(function (r) { return r.optionId === o.id; })[0];
                    return h('button', {
                        key: o.id, type: 'button', 'aria-label': o.text, 'aria-pressed': sel ? 'true' : 'false',
                        style: {
                            textAlign: 'left', fontSize: 14, fontWeight: sel ? 700 : 600, padding: '12px 14px',
                            display: 'flex', alignItems: 'center', gap: 11, borderRadius: 12, width: '100%',
                            border: '1.5px solid ' + (sel ? accent : 'var(--border)'),
                            background: sel ? 'color-mix(in srgb, ' + accent + ' 14%, transparent)' : 'var(--bg2)',
                            color: 'var(--text)', cursor: 'pointer'
                        },
                        onClick: function () { toggleSelect(poll, o.id); }
                    },
                        h('span', { style: {
                            flexShrink: 0, width: 20, height: 20, borderRadius: poll.multiple ? 6 : 10,
                            border: '2px solid ' + (sel ? accent : 'var(--text3)'),
                            background: sel ? accent : 'transparent', display: 'inline-flex'
                        } }),
                        h('span', { style: { flex: 1, minWidth: 0 } }, o.text),
                        voted && voted.indexOf(o.id) !== -1
                            ? h('span', { style: { fontSize: 10, fontWeight: 700, color: accent, flexShrink: 0 } }, 'your vote')
                            : (showResults && resultRow ? h('span', { style: { fontSize: 12, fontWeight: 700, color: accent, flexShrink: 0 } }, resultRow.pct + '%') : null));
                })));
                children.push(h('div', { key: 'voteRow', style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 } },
                    h('button', {
                        type: 'button',
                        style: {
                            width: '100%', padding: '12px 16px', borderRadius: 12, border: 'none',
                            fontSize: 14, fontWeight: 700, color: '#fff',
                            background: 'var(--blue)',
                            opacity: (!mine.length || (voted && !changed)) ? .45 : 1,
                            cursor: (!mine.length || (voted && !changed)) ? 'default' : 'pointer'
                        },
                        disabled: !mine.length || (!voted && !mine.length) || (voted && !changed),
                        onClick: function () { submitVote(poll); }
                    }, voted ? 'Update vote' : 'Vote anonymously'),
                    voted ? h('span', { style: { fontSize: 11, color: 'var(--text3)', textAlign: 'center' } }, 'One ballot per device — you can change it until the poll closes.') : null));
            }
            if (showResults) {
                children.push(h('div', {
                    key: 'results', style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14 }
                },
                    h('div', { style: { fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 2 } }, 'Results'),
                    res.results.map(function (r) {
                        return h(BarRow, { key: r.optionId, label: r.text, pct: r.pct, valueText: r.votes + ' (' + r.pct + '%)' });
                    })));
            }
            children.push(h('div', {
                key: 'actions', style: { display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }
            },
                h('button', {
                    type: 'button', className: 'btn primary', style: { fontSize: 11, padding: '6px 13px', fontWeight: 700 },
                    onClick: function () {
                        var pageOrigin = (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) ? location.origin : surveyApiBase();
                        var link = buildPollShareUrl(pageOrigin, surveyApiBase(), poll.id);
                        copyText(link).then(function () { toast('Share link copied — anyone with it can vote anonymously, no sign-in.', 'success'); })
                            .catch(function () { toast('Copy failed — link: ' + link, 'error'); });
                    }
                }, h(Icon, { name: 'Share2', size: 11 }), ' Share poll'),
                h('button', {
                    type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px' },
                    onClick: function () {
                        persistPolls(polls.map(function (p) { return p.id === poll.id ? Object.assign({}, p, { closed: !p.closed }) : p; }));
                        if (!poll.closed) surveyPost('/surveys/' + encodeURIComponent(poll.id) + '/close', {}, { 'x-survey-token': poll.mgmtToken || '' });
                        toast(poll.closed ? 'Poll reopened.' : 'Poll closed — results are final.', 'info');
                    }
                }, poll.closed ? 'Reopen poll' : 'Close poll'),
                h('button', {
                    type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px' },
                    onClick: function () {
                        refreshLiveCounts(poll.id).then(function () { toast('Live counts refreshed from the database.', 'success'); });
                    }
                }, h(Icon, { name: 'Database', size: 11 }), ' Live results'),
                h('button', {
                    type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px' },
                    onClick: function () {
                        copyText(encodePollCode(poll)).then(function () { toast('Poll code copied — share it anywhere; anyone can import it here.', 'success'); })
                            .catch(function () { toast('Copy failed — use Export JSON instead.', 'error'); });
                    }
                }, h(Icon, { name: 'Copy', size: 11 }), ' Copy poll code'),
                h('button', {
                    type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px' },
                    onClick: function () { downloadText('poll-' + poll.id.slice(0, 8) + '.json', JSON.stringify(Object.assign({}, poll, { mgmtToken: undefined }), null, 2), 'application/json'); toast('Poll exported as JSON.', 'success'); }
                }, h(Icon, { name: 'Download', size: 11 }), ' Export JSON'),
                h('button', {
                    type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px' },
                    onClick: function () { resetPollVotes(poll); }
                }, 'Reset votes'),
                h('button', {
                    type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px', color: 'var(--red)' },
                    onClick: function () {
                        persistPolls(polls.filter(function (p) { return p.id !== poll.id; }));
                        var nextVotes = Object.assign({}, votesMap); delete nextVotes[poll.id]; persistVotes(nextVotes);
                        toast('Poll deleted.', 'info');
                    }
                }, h(Icon, { name: 'Trash2', size: 11 }), ' Delete')));
            return h('div', { key: poll.id, style: Object.assign({}, CARD, { borderLeft: '4px solid ' + accent, padding: '16px 18px', minWidth: 0 }) }, children);
        }

        return h(Panel, { title: 'Anonymous Polls', icon: 'PieChart', onClose: onClose, initW: 980, initH: 720, storageKey: 'hrpolls' },
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', padding: '12px 14px', flex: 1, minHeight: 0 } },
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                    h('button', {
                        type: 'button', 'aria-label': 'Create poll',
                        style: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', fontSize: 13, fontWeight: 700, borderRadius: 10, cursor: 'pointer', color: '#fff', border: 'none', background: 'var(--blue)', boxShadow: view === 'create' ? '0 0 0 2px var(--bg2), 0 0 0 4px var(--blue)' : 'none' },
                        onClick: function () { setView(view === 'create' ? 'list' : 'create'); }
                    }, h(Icon, { name: 'Plus', size: 13 }), ' Create poll'),
                    h('button', {
                        type: 'button', className: 'btn', 'aria-label': 'Import poll',
                        style: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', fontSize: 13, fontWeight: 600, border: view === 'import' ? '1px solid var(--blue)' : undefined, color: view === 'import' ? 'var(--blue)' : undefined },
                        onClick: function () { setView(view === 'import' ? 'list' : 'import'); }
                    }, h(Icon, { name: 'Upload', size: 13 }), ' Import poll'),
                    h('span', { style: { marginLeft: 'auto', fontSize: 11.5, color: 'var(--text3)' } }, polls.length ? polls.length + (polls.length === 1 ? ' poll' : ' polls') : 'No polls yet')),
                view === 'list' && h('div', { style: HINT }, 'Anonymous polls with live results — no login, no name, no tracking. One ballot per device, changeable until you close the poll. Hit Share poll to send anyone a branded voting page.'),
                view === 'create' && h('div', { style: Object.assign({}, CARD, { borderTop: '3px solid var(--blue)', padding: '16px 18px' }) },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 } },
                        h(Icon, { name: 'PieChart', size: 17 }),
                        h('span', { style: { fontSize: 15, fontWeight: 700 } }, 'Create a poll'),
                        h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' } }, 'Anonymous · one ballot per device')),
                    h('label', { style: LABEL }, 'Question'),
                    h('input', { className: 'finput', value: question, 'aria-label': 'Poll question', placeholder: 'e.g. Best day for the team offsite?', style: Object.assign({}, INPUT, { marginBottom: 10, fontSize: 15, padding: '10px 12px', fontWeight: 600 }), onChange: function (e) { setQuestion(e.target.value); } }),
                    h('label', { style: LABEL }, 'Options'),
                    optionTexts.map(function (text, i) {
                        return h('div', { key: i, style: { display: 'flex', gap: 8, marginBottom: 7, alignItems: 'center' } },
                            h('span', { style: { flexShrink: 0, width: 26, height: 26, borderRadius: 13, background: 'var(--bg4)', border: '1px solid var(--border)', color: 'var(--blue)', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } }, String.fromCharCode(65 + i)),
                            h('input', {
                                className: 'finput', value: text, 'aria-label': 'Poll option ' + (i + 1), placeholder: 'Option ' + (i + 1),
                                style: Object.assign({}, INPUT, { flex: 1 }),
                                onChange: function (e) {
                                    var v = e.target.value;
                                    setOptionTexts(function (prev) { var n = prev.slice(); n[i] = v; return n; });
                                }
                            }),
                            optionTexts.length > 2 ? h('button', {
                                type: 'button', className: 'btn', style: { fontSize: 11, padding: '4px 9px', color: 'var(--red)' }, 'aria-label': 'Remove option',
                                onClick: function () { setOptionTexts(function (prev) { return prev.filter(function (_t, idx) { return idx !== i; }); }); }
                            }, '✕') : null);
                    }),
                    h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 } },
                        h('button', {
                            type: 'button', className: 'btn', style: { fontSize: 11, padding: '5px 11px' },
                            onClick: function () { setOptionTexts(function (prev) { return prev.concat(['']); }); }
                        }, '+ Add option'),
                        h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text2)', cursor: 'pointer' } },
                            h('input', { type: 'checkbox', checked: multiple, 'aria-label': 'Allow multiple choices', onChange: function (e) { setMultiple(e.target.checked); } }),
                            'Allow multiple choices'),
                        h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '8px 14px' },
                            onClick: function () { setView('list'); } }, 'Cancel'),
                        h('button', {
                            type: 'button', className: 'btn primary',
                            style: { fontSize: 13, padding: '9px 20px', marginLeft: 'auto', fontWeight: 700, color: '#fff', border: 'none', background: 'var(--blue)' },
                            'aria-label': 'Create poll', onClick: createPollFromForm
                        }, h(Icon, { name: 'Plus', size: 12 }), ' Create poll'))),
                view === 'list' && (polls.length ? h('div', { key: 'pollGrid', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(360px, 100%), 1fr))', gap: 12, alignItems: 'start' } }, polls.map(renderPollCard))
                    : h('div', { style: { textAlign: 'center', padding: '26px 12px', color: 'var(--text3)' } },
                        h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: 8 } }, h(Icon, { name: 'PieChart', size: 30 })),
                        h('div', { style: { fontSize: 13, fontWeight: 600, color: 'var(--text2)' } }, 'No polls yet'),
                        h('div', { style: { fontSize: 12, marginTop: 3 } }, 'Tap + Create poll to make your first one — then share it with a link and watch votes land live.'))),
                view === 'import' && h('div', { style: CARD },
                    h('div', { style: { fontSize: 13, fontWeight: 700, marginBottom: 6 } }, 'Import a poll'),
                    h('div', { style: Object.assign({}, HINT, { marginBottom: 8 }) }, 'Paste a poll code someone shared with you (or load its JSON via Share → device sync notes). It lands in your list below, votes included.'),
                    h('textarea', {
                        className: 'finput', value: importCode, rows: 3, 'aria-label': 'Poll import code',
                        placeholder: 'Paste poll code here…', spellCheck: false,
                        style: { width: '100%', resize: 'vertical', fontSize: 11, marginBottom: 8 },
                        onChange: function (e) { setImportCode(e.target.value); }
                    }),
                    h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
                        h('button', { type: 'button', className: 'btn', style: { fontSize: 12, padding: '6px 14px' }, onClick: function () { setView('list'); } }, 'Cancel'),
                        h('button', { type: 'button', className: 'btn primary', style: { fontSize: 12, padding: '6px 14px' }, onClick: importPoll },
                            h(Icon, { name: 'Upload', size: 12 }), ' Import poll')))));
    }

    window.DailyHrTools = {
        HrSurveys: HrSurveys,
        HrPolls: HrPolls,
        BUILTIN_TEMPLATES: BUILTIN_TEMPLATES,
        helpers: {
            QUESTION_TYPES: QUESTION_TYPES,
            blankQuestion: blankQuestion,
            normalizeQuestion: normalizeQuestion,
            validateSurveyTemplate: validateSurveyTemplate,
            createSurveyTemplate: createSurveyTemplate,
            analyzeSurveyResponses: analyzeSurveyResponses,
            surveyResponsesToCsv: surveyResponsesToCsv,
            createPoll: createPoll,
            castVote: castVote,
            pollResults: pollResults,
            encodePollCode: encodePollCode,
            decodePollCode: decodePollCode,
            normalizePoll: normalizePoll,
            buildPollShareUrl: buildPollShareUrl,
            buildSurveyShareUrl: buildSurveyShareUrl,
            pollAccent: pollAccent
        }
    };
})();
