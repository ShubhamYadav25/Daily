(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.DailyICS = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /* Minimal iCalendar (RFC 5545) reader for Google/Outlook/Teams secret
       feed links and exported .ics files. Handles: line unfolding,
       text unescaping, DATE and DATE-TIME values (UTC, floating, and
       TZID zones via Intl — no VTIMEZONE parsing needed), RRULE
       expansion (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT,
       UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS), EXDATE exclusions,
       and RECURRENCE-ID exception overrides. */

    const WEEKDAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

    function unescapeText(value) {
        return String(value || '')
            .replace(/\\(.)/g, (m, ch) => (ch === 'n' || ch === 'N' ? '\n' : ch))
            .replace(/\s+$/g, '');
    }

    function stripHtml(value) {
        return String(value || '')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|tr)>/gi, '\n')
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
            .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    function parseDateValue(value, params) {
        const v = String(value || '').trim();
        const tzid = params && params.TZID ? params.TZID : null;
        const dateOnly = v.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (dateOnly || (params && params.VALUE === 'DATE')) {
            if (!dateOnly) return null;
            return {
                isDate: true, utc: false, tzid: null,
                parts: { y: +dateOnly[1], mo: +dateOnly[2], d: +dateOnly[3], h: 0, mi: 0, s: 0 },
                raw: v
            };
        }
        const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
        if (!m) return null;
        return {
            isDate: false, utc: !!m[7], tzid: m[7] ? null : tzid,
            parts: { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +(m[6] || 0) },
            raw: v
        };
    }

    function parseDurationMs(value) {
        const m = String(value || '').trim().match(/^([+-])?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/i);
        if (!m) return null;
        const sign = m[1] === '-' ? -1 : 1;
        const weeks = +(m[2] || 0), days = +(m[3] || 0), hours = +(m[4] || 0), mins = +(m[5] || 0), secs = +(m[6] || 0);
        return sign * (((((weeks * 7 + days) * 24 + hours) * 60 + mins) * 60 + secs) * 1000);
    }

    function parsePropertyLine(line) {
        const colon = line.indexOf(':');
        if (colon < 0) return null;
        const head = line.slice(0, colon).split(';');
        const params = {};
        head.slice(1).forEach(part => {
            const eq = part.indexOf('=');
            if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
        });
        return { name: head[0].toUpperCase(), params: params, value: line.slice(colon + 1) };
    }

    function convertComponent(props) {
        const first = name => {
            const p = props.find(p => p.name === name);
            return p || null;
        };
        const all = name => props.filter(p => p.name === name);
        const dtstartProp = first('DTSTART');
        if (!dtstartProp) return null;
        const dtstart = parseDateValue(dtstartProp.value, dtstartProp.params);
        if (!dtstart) return null;
        const dtendProp = first('DTEND');
        const dtend = dtendProp ? parseDateValue(dtendProp.value, dtendProp.params) : null;
        const durProp = first('DURATION');
        const recurrenceProp = first('RECURRENCE-ID');
        return {
            uid: String(first('UID') ? first('UID').value : '').trim() || ('no-uid-' + dtstart.raw),
            summary: first('SUMMARY') ? unescapeText(first('SUMMARY').value) : '',
            description: first('DESCRIPTION') ? unescapeText(first('DESCRIPTION').value) : '',
            location: first('LOCATION') ? unescapeText(first('LOCATION').value) : '',
            url: first('URL') ? String(first('URL').value).trim() : '',
            status: first('STATUS') ? String(first('STATUS').value).trim().toUpperCase() : '',
            attendees: all('ATTENDEE').map(p => ({
                name: p.params.CN || '',
                email: String(p.value || '').replace(/^mailto:/i, '')
            })),
            dtstart: dtstart,
            dtend: dtend,
            durationMs: durProp ? parseDurationMs(durProp.value) : null,
            rrule: first('RRULE') ? String(first('RRULE').value).trim() : '',
            exdates: all('EXDATE').reduce((acc, p) => {
                String(p.value).split(',').forEach(v => {
                    const parsed = parseDateValue(v, p.params);
                    if (parsed) acc.push(parsed);
                });
                return acc;
            }, []),
            recurrenceId: recurrenceProp ? parseDateValue(recurrenceProp.value, recurrenceProp.params) : null
        };
    }

    function parseIcs(text) {
        const rawLines = String(text || '').split(/\r\n|\r|\n/);
        const lines = [];
        rawLines.forEach(line => {
            if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length) lines[lines.length - 1] += line.slice(1);
            else if (line) lines.push(line);
        });
        let calendarName = '';
        const events = [];
        const stack = [];
        lines.forEach(line => {
            const upper = line.toUpperCase();
            if (upper.startsWith('BEGIN:')) {
                stack.push({ name: line.slice(6).trim().toUpperCase(), props: [] });
                return;
            }
            if (upper.startsWith('END:')) {
                const name = line.slice(4).trim().toUpperCase();
                const frame = stack.pop();
                if (frame && frame.name === 'VEVENT' && name === 'VEVENT') {
                    const ev = convertComponent(frame.props);
                    if (ev) events.push(ev);
                }
                return;
            }
            const prop = parsePropertyLine(line);
            if (!prop) return;
            const top = stack[stack.length - 1];
            if (top && top.name === 'VCALENDAR' && prop.name === 'X-WR-CALNAME') calendarName = unescapeText(prop.value);
            if (top) top.props.push(prop);
        });
        return { calendarName: calendarName, events: events };
    }

    /* ── Series clock ───────────────────────────────────────────
       Recurrence arithmetic happens on wall-clock components. UTC
       series use UTC components; TZID/floating use local wall time
       (TZID converted via Intl, so DST is handled by the tz database);
       DATE series are plain calendar days. */

    const mirror = c => new Date(Date.UTC(c.y, c.mo - 1, c.d, c.h || 0, c.mi || 0, c.s || 0));
    const fromMirror = d => ({
        y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(),
        h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds()
    });
    const sameComponents = (a, b) => a.y === b.y && a.mo === b.mo && a.d === b.d && (a.h || 0) === (b.h || 0) && (a.mi || 0) === (b.mi || 0) && (a.s || 0) === (b.s || 0);
    const pad2 = n => String(n).padStart(2, '0');
    const dateKeyOf = c => c.y + '-' + pad2(c.mo) + '-' + pad2(c.d);

    const tzFormatters = new Map();
    function tzFormatter(tzid) {
        if (!tzFormatters.has(tzid)) {
            tzFormatters.set(tzid, new Intl.DateTimeFormat('en-US', {
                timeZone: tzid, hour12: false,
                year: 'numeric', month: '2-digit', day: '2-digit',
                hour: '2-digit', minute: '2-digit', second: '2-digit'
            }));
        }
        return tzFormatters.get(tzid);
    }
    function tzOffsetMs(tzid, date) {
        const parts = {};
        tzFormatter(tzid).formatToParts(date).forEach(p => { parts[p.type] = p.value; });
        const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, (+parts.hour % 24), +parts.minute, +parts.second);
        return asUTC - Math.floor(date.getTime() / 1000) * 1000;
    }
    function zonedTimeToDate(tzid, c) {
        let utc = Date.UTC(c.y, c.mo - 1, c.d, c.h || 0, c.mi || 0, c.s || 0);
        for (let i = 0; i < 2; i++) utc = Date.UTC(c.y, c.mo - 1, c.d, c.h || 0, c.mi || 0, c.s || 0) - tzOffsetMs(tzid, new Date(utc));
        return new Date(utc);
    }

    function clockOf(dt) {
        if (dt.isDate) return { mode: 'date', tzid: null };
        if (dt.utc) return { mode: 'utc', tzid: null };
        return { mode: 'wall', tzid: dt.tzid || null };
    }
    function componentsToInstant(c, clock) {
        if (clock.mode === 'date') return new Date(c.y, c.mo - 1, c.d);
        if (clock.mode === 'utc') return new Date(Date.UTC(c.y, c.mo - 1, c.d, c.h || 0, c.mi || 0, c.s || 0));
        if (clock.tzid) {
            try { return zonedTimeToDate(clock.tzid, c); } catch { return new Date(c.y, c.mo - 1, c.d, c.h || 0, c.mi || 0, c.s || 0); }
        }
        return new Date(c.y, c.mo - 1, c.d, c.h || 0, c.mi || 0, c.s || 0);
    }
    function occurrenceKey(c, clock) {
        if (clock.mode === 'date') return 'D' + c.y + pad2(c.mo) + pad2(c.d);
        if (clock.mode === 'utc') return 'U' + Date.UTC(c.y, c.mo - 1, c.d, c.h || 0, c.mi || 0, c.s || 0);
        return 'W' + c.y + pad2(c.mo) + pad2(c.d) + 'T' + pad2(c.h || 0) + pad2(c.mi || 0) + pad2(c.s || 0);
    }
    function dtValueKey(dt) { return occurrenceKey(dt.parts, clockOf(dt)); }
    function dtValueInstant(dt) { return componentsToInstant(dt.parts, clockOf(dt)).getTime(); }

    function parseRrule(value) {
        const rule = { freq: '', interval: 1, count: null, until: null, byday: null, bymonthday: null, bymonth: null, bysetpos: null };
        String(value || '').split(';').forEach(part => {
            const eq = part.indexOf('=');
            if (eq < 0) return;
            const key = part.slice(0, eq).toUpperCase(), val = part.slice(eq + 1).trim();
            if (key === 'FREQ') rule.freq = val.toUpperCase();
            else if (key === 'INTERVAL') rule.interval = Math.max(1, parseInt(val, 10) || 1);
            else if (key === 'COUNT') rule.count = parseInt(val, 10) || null;
            else if (key === 'UNTIL') rule.until = parseDateValue(val, {});
            else if (key === 'BYDAY') {
                rule.byday = val.split(',').map(tok => {
                    const m = tok.trim().match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/i);
                    return m ? { ord: m[1] ? parseInt(m[1], 10) : null, day: WEEKDAYS[m[2].toUpperCase()] } : null;
                }).filter(Boolean);
            } else if (key === 'BYMONTHDAY') rule.bymonthday = val.split(',').map(n => parseInt(n, 10)).filter(n => !isNaN(n));
            else if (key === 'BYMONTH') rule.bymonth = val.split(',').map(n => parseInt(n, 10)).filter(n => !isNaN(n));
            else if (key === 'BYSETPOS') rule.bysetpos = val.split(',').map(n => parseInt(n, 10)).filter(n => !isNaN(n));
        });
        return rule.freq ? rule : null;
    }

    function daysInMonth(y, mo) { return new Date(Date.UTC(y, mo, 0)).getUTCDate(); }

    function monthDayCandidates(y, mo, startParts, rule) {
        const dim = daysInMonth(y, mo);
        let days = [];
        if (rule.bymonthday && rule.bymonthday.length) {
            rule.bymonthday.forEach(nd => {
                const d = nd > 0 ? nd : dim + 1 + nd;
                if (d >= 1 && d <= dim) days.push(d);
            });
        } else if (rule.byday && rule.byday.length) {
            rule.byday.forEach(tok => {
                const matches = [];
                for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() === tok.day) matches.push(d);
                if (tok.ord === null) days.push(...matches);
                else {
                    const idx = tok.ord > 0 ? tok.ord - 1 : matches.length + tok.ord;
                    if (matches[idx] !== undefined) days.push(matches[idx]);
                }
            });
        } else if (startParts.d <= dim) {
            days = [startParts.d];
        }
        return [...new Set(days)].sort((a, b) => a - b);
    }

    function applySetPos(candidates, rule) {
        if (!rule.bysetpos || !rule.bysetpos.length || !candidates.length) return candidates;
        const picked = [];
        rule.bysetpos.forEach(pos => {
            const idx = pos > 0 ? pos - 1 : candidates.length + pos;
            if (candidates[idx]) picked.push(candidates[idx]);
        });
        return picked;
    }

    /* Generate occurrence component-starts in order, from DTSTART.
       Hooks let the caller stop/count/emit without materialising an
       unbounded series. */
    function generateSeries(startParts, rule, emit) {
        const startMirror = mirror(startParts);
        const maxGenerated = 10000;
        let generated = 0;
        const seen = new Set();
        let stop = false;

        function offer(c) {
            if (stop) return;
            const key = occurrenceKey(c, { mode: 'date' }) + 'T' + (c.h || 0) + ':' + (c.mi || 0) + ':' + (c.s || 0);
            if (seen.has(key)) return;
            seen.add(key);
            generated += 1;
            if (generated > maxGenerated) { stop = true; return; }
            if (emit(c) === false) stop = true;
        }
        offer({ ...startParts }); // DTSTART always belongs to the set (RFC 5545)
        if (stop) return;

        const freq = rule.freq;
        if (freq === 'DAILY') {
            for (let offset = rule.interval; !stop; offset += rule.interval) {
                const d = new Date(startMirror.getTime());
                d.setUTCDate(d.getUTCDate() + offset);
                const c = fromMirror(d);
                if (rule.bymonth && !rule.bymonth.includes(c.mo)) continue;
                if (rule.bymonthday && !rule.bymonthday.some(nd => nd > 0 ? nd === c.d : dimOf(c) + 1 + nd === c.d)) continue;
                if (rule.byday && !rule.byday.some(tok => tok.day === d.getUTCDay())) continue;
                offer(c);
            }
        } else if (freq === 'WEEKLY') {
            const wanted = (rule.byday && rule.byday.length ? rule.byday.map(t => t.day) : [startMirror.getUTCDay()]);
            const mondayOffset = (startMirror.getUTCDay() + 6) % 7;
            const firstMonday = new Date(startMirror.getTime());
            firstMonday.setUTCDate(firstMonday.getUTCDate() - mondayOffset);
            for (let w = 0; !stop; w += rule.interval) {
                const weekStart = new Date(firstMonday.getTime());
                weekStart.setUTCDate(weekStart.getUTCDate() + w * 7);
                const offsets = wanted.map(day => (day + 6) % 7).sort((a, b) => a - b);
                for (const off of offsets) {
                    if (stop) break;
                    const d = new Date(weekStart.getTime());
                    d.setUTCDate(d.getUTCDate() + off);
                    if (d.getTime() < startMirror.getTime()) continue;
                    if (rule.bymonth && !rule.bymonth.includes(d.getUTCMonth() + 1)) continue;
                    offer(fromMirror(d));
                }
            }
        } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
            let y = startParts.y;
            let mo = startParts.mo;
            for (let guard = 0; !stop && guard < 1200; guard++) {
                const months = freq === 'YEARLY'
                    ? (rule.bymonth && rule.bymonth.length ? rule.bymonth : [startParts.mo])
                    : [mo];
                let yearCandidates = [];
                months.forEach(mo2 => {
                    if (mo2 < 1 || mo2 > 12) return;
                    monthDayCandidates(y, mo2, startParts, rule).forEach(d => {
                        yearCandidates.push({ y: y, mo: mo2, d: d, h: startParts.h || 0, mi: startParts.mi || 0, s: startParts.s || 0 });
                    });
                });
                const ordered = applySetPos(yearCandidates.filter(c => c.mo === mo || freq === 'YEARLY'), rule)
                    .filter(c => !(freq === 'YEARLY' && rule.bysetpos));
                const finalList = freq === 'YEARLY' && rule.bysetpos
                    ? applySetPos(yearCandidates, rule)
                    : ordered;
                finalList.sort((a, b) => mirror(a) - mirror(b));
                for (const c of finalList) {
                    if (stop) break;
                    if (mirror(c).getTime() < startMirror.getTime()) continue;
                    offer(c);
                }
                if (freq === 'YEARLY') y += rule.interval;
                else { mo += rule.interval; while (mo > 12) { mo -= 12; y += 1; } }
            }
        }
        function dimOf(c) { return daysInMonth(c.y, c.mo); }
    }

    function durationMsOf(raw, clock) {
        if (raw.durationMs !== null && raw.durationMs !== undefined) return raw.durationMs;
        if (raw.dtend) {
            const diff = dtValueInstant(raw.dtend) - dtValueInstant(raw.dtstart);
            if (!isNaN(diff)) return diff;
        }
        return raw.dtstart.isDate ? 86400000 : 0;
    }

    function occurrenceFromRaw(raw, comps, clock, exceptionRaw) {
        const src = exceptionRaw || raw;
        const startClock = exceptionRaw ? clockOf(exceptionRaw.dtstart) : clock;
        const startComps = exceptionRaw ? exceptionRaw.dtstart.parts : comps;
        const start = componentsToInstant(startComps, startClock);
        const dur = exceptionRaw ? durationMsOf(exceptionRaw, startClock) : durationMsOf(raw, clock);
        return {
            uid: raw.uid,
            title: src.summary || '',
            description: src.description || '',
            location: src.location || '',
            url: src.url || '',
            status: (src.status || '').toUpperCase(),
            attendees: src.attendees || [],
            allDay: raw.dtstart.isDate && !exceptionRaw ? true : startClock.mode === 'date',
            start: start,
            end: new Date(start.getTime() + dur),
            occurrenceKey: occurrenceKey(comps, exceptionRaw ? clockOf(raw.dtstart) : clock),
            isException: !!exceptionRaw
        };
    }

    function expandIcsEvents(rawEvents, options) {
        const opts = options || {};
        const from = opts.from ? new Date(opts.from).getTime() : (Date.now() - 31 * 864e5);
        const to = opts.to ? new Date(opts.to).getTime() : (Date.now() + 366 * 864e5);
        const maxPerSeries = opts.maxPerSeries || 1000;

        const masters = new Map();
        const exceptionsByUid = new Map();
        (rawEvents || []).forEach(raw => {
            if (!raw || !raw.dtstart) return;
            if (raw.recurrenceId) {
                if (!exceptionsByUid.has(raw.uid)) exceptionsByUid.set(raw.uid, []);
                exceptionsByUid.get(raw.uid).push(raw);
            } else if (!masters.has(raw.uid)) {
                masters.set(raw.uid, raw);
            }
        });

        const out = [];
        const emitOccurrence = occ => {
            if (!occ || occ.status === 'CANCELLED') return;
            const t = occ.start.getTime();
            if (t >= from && t < to) out.push(occ);
        };

        masters.forEach(raw => {
            const clock = clockOf(raw.dtstart);
            const exceptions = exceptionsByUid.get(raw.uid) || [];
            const exceptionByKey = new Map();
            const exceptionByInstant = new Map();
            exceptions.forEach(ex => {
                exceptionByKey.set(dtValueKey(ex.recurrenceId), ex);
                exceptionByInstant.set(dtValueInstant(ex.recurrenceId), ex);
            });
            const exdateKeys = new Set((raw.exdates || []).map(dtValueKey));
            const exdateInstants = new Set((raw.exdates || []).map(dtValueInstant));
            const rule = raw.rrule ? parseRrule(raw.rrule) : null;

            if (!rule) {
                const key = dtValueKey(raw.dtstart);
                if (!exdateKeys.has(key)) emitOccurrence(occurrenceFromRaw(raw, raw.dtstart.parts, clock, null));
                return;
            }

            const untilInstant = rule.until
                ? (rule.until.isDate ? dtValueInstant(rule.until) + 86400000 - 1 : dtValueInstant(rule.until))
                : null;
            let count = 0;
            let emittedForSeries = 0;
            generateSeries(raw.dtstart.parts, rule, comps => {
                const start = componentsToInstant(comps, clock);
                const t = start.getTime();
                if (untilInstant !== null && t > untilInstant) return false;
                count += 1;
                if (rule.count !== null && count > rule.count) return false;
                if (t >= to && count > 1) {
                    // Past the window and still generating in order: done.
                    if (t >= to) return false;
                }
                const key = occurrenceKey(comps, clock);
                if (!exdateKeys.has(key) && !exdateInstants.has(t)) {
                    const ex = exceptionByKey.get(key) || exceptionByInstant.get(t) || null;
                    if (!(ex && (ex.status || '').toUpperCase() === 'CANCELLED')) {
                        if (emittedForSeries < maxPerSeries) {
                            emitOccurrence(occurrenceFromRaw(raw, comps, clock, ex));
                            emittedForSeries += 1;
                        }
                    }
                }
                return true;
            });
            // Exceptions whose master occurrence fell outside generation
            // (should be rare) still surface if inside the window.
            exceptions.forEach(ex => {
                const t = dtValueInstant(ex.dtstart);
                if (t < from || t >= to) return;
                const already = out.some(o => o.uid === raw.uid && o.isException && o.start.getTime() === t);
                if (!already && (ex.status || '').toUpperCase() !== 'CANCELLED') {
                    emitOccurrence(occurrenceFromRaw(raw, ex.dtstart.parts, clock, ex));
                }
            });
        });

        // Orphan exceptions (no master in this file)
        exceptionsByUid.forEach((list, uid) => {
            if (masters.has(uid)) return;
            list.forEach(ex => {
                if ((ex.status || '').toUpperCase() === 'CANCELLED') return;
                emitOccurrence(occurrenceFromRaw(ex, ex.dtstart.parts, clockOf(ex.dtstart), null));
            });
        });

        out.sort((a, b) => a.start - b.start);
        return out;
    }

    function mapOccurrence(occ, source, makeId) {
        if (!occ || !occ.start || isNaN(occ.start.getTime())) return null;
        const startDate = calLike(occ.start);
        const endDate = occ.end && !isNaN(occ.end.getTime()) ? calLike(occ.end) : startDate;
        const desc = stripHtml(occ.description || '');
        const joinMatch = (occ.url || '') || (desc.match(/https?:\/\/[^\s"')]+(?:teams\.microsoft\.com|meet\.google\.com|zoom\.us)[^\s"')]]*/i) || [''])[0];
        const notes = [
            occ.location ? 'Location: ' + occ.location : '',
            desc,
            joinMatch ? 'Join: ' + joinMatch : ''
        ].filter(Boolean).join('\n\n').slice(0, 2000);
        const isMeeting = (occ.attendees && occ.attendees.length > 1) || !!joinMatch;
        return {
            id: makeId(),
            title: String(occ.title || '(No title)').trim().slice(0, 200),
            date: startDate.date,
            time: occ.allDay ? '' : startDate.time,
            endTime: occ.allDay ? '' : (endDate.date === startDate.date ? endDate.time : ''),
            allDay: !!occ.allDay,
            notes: notes,
            repeat: 'none',
            notifyBefore: 0,
            category: isMeeting ? 'Meeting' : 'Work',
            color: (source && source.color) || undefined,
            source: (source && source.label) || 'Calendar link',
            externalId: 'ics:' + ((source && source.id) || 'source') + ':' + occ.uid + ':' + occ.occurrenceKey
        };
    }

    function calLike(dt) {
        const pad = n => String(n).padStart(2, '0');
        return {
            date: dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()),
            time: pad(dt.getHours()) + ':' + pad(dt.getMinutes())
        };
    }

    /* Convenience: ICS text → Daily-shaped events for one source. */
    function toDailyEvents(text, source, makeId, windowOpts) {
        const parsed = parseIcs(text);
        const occurrences = expandIcsEvents(parsed.events, windowOpts || {});
        return {
            calendarName: parsed.calendarName,
            rawCount: parsed.events.length,
            events: occurrences.map(o => mapOccurrence(o, source, makeId)).filter(Boolean)
        };
    }

    return {
        parseIcs: parseIcs,
        expandIcsEvents: expandIcsEvents,
        mapOccurrence: mapOccurrence,
        toDailyEvents: toDailyEvents,
        // exported for tests
        _parseDateValue: parseDateValue,
        _parseRrule: parseRrule,
        _clockOf: clockOf,
        _componentsToInstant: componentsToInstant
    };
});
