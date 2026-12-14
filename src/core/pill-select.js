'use strict';
/* Shared floating pill dropdown used across Daily (card editor,
   organization screens, developer toolkit and tool panels).
   Pill trigger + floating panel; text-only options with a check on the
   selected one. Plain createElement (no JSX) so every classic script
   can use it via window.PillSelect. */
(function (root) {
    let pillUid = 0;
    function PillSelect(props) {
        const React = root.React;
        if (!React) return null;
        const h = React.createElement;
        const useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;
        const Icon = root.DailyIcon || function () { return null; };
        const [open, setOpen] = useState(false);
        const [highlight, setHighlight] = useState(-1);
        const ref = useRef(null);
        const optionRefs = useRef([]);
        const idBase = useRef('pill-opt-' + (++pillUid)).current;
        const options = props.options || [];
        const value = props.value;
        const plain = props.variant === 'plain';
        const selectedIndex = options.findIndex(o => String(o.value) === String(value));

        useEffect(() => {
            if (!open) return;
            setHighlight(selectedIndex >= 0 ? selectedIndex : (options.length ? 0 : -1));
            function onDoc(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
            document.addEventListener('pointerdown', onDoc);
            return () => document.removeEventListener('pointerdown', onDoc);
        }, [open]);

        useEffect(() => {
            if (!open || highlight < 0) return;
            const el = optionRefs.current[highlight];
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        }, [open, highlight]);

        function moveHighlight(delta) {
            if (!options.length) return;
            setHighlight(prev => {
                let next = prev;
                for (let guard = 0; guard < options.length; guard++) {
                    next += delta;
                    next = ((next % options.length) + options.length) % options.length;
                    if (!options[next].disabled) break;
                }
                return next;
            });
        }

        function chooseAt(index) {
            const opt = options[index];
            if (!opt || opt.disabled || props.disabled) return;
            if (props.onChange) props.onChange(opt.value);
            setOpen(false);
        }

        function onTriggerKeyDown(e) {
            if (props.disabled) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!open) {
                    setOpen(true);
                    setHighlight(selectedIndex >= 0 ? selectedIndex : 0);
                } else {
                    moveHighlight(e.key === 'ArrowDown' ? 1 : -1);
                }
            } else if (e.key === 'Home' && open) {
                e.preventDefault();
                setHighlight(0);
            } else if (e.key === 'End' && open) {
                e.preventDefault();
                setHighlight(options.length - 1);
            } else if ((e.key === 'Enter' || e.key === ' ') && open) {
                e.preventDefault();
                chooseAt(highlight >= 0 ? highlight : selectedIndex);
            } else if (e.key === 'Escape' && open) {
                e.preventDefault();
                setOpen(false);
            } else if (e.key === 'Tab' && open) {
                setOpen(false);
            }
        }

        const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
        const triggerStyle = plain ? {
            display: 'inline-flex', alignItems: 'center', gap: 6, background: 'transparent', border: 'none',
            padding: '2px 2px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: 'var(--text)', maxWidth: '100%'
        } : {
            display: 'inline-flex', alignItems: 'center', gap: 7, width: '100%', justifyContent: 'space-between',
            background: 'var(--bg4)', border: '1px solid var(--border)', borderRadius: 999,
            padding: '6px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', color: 'var(--text)'
        };
        const triggerChildren = [
            props.prefix || null,
            props.dotColor ? h('span', {
                key: 'dot',
                style: { width: 7, height: 7, borderRadius: '50%', background: props.dotColor, flexShrink: 0 }
            }) : null,
            h('span', {
                key: 'label',
                style: {
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    flex: plain ? undefined : 1, textAlign: 'left'
                }
            }, selected ? selected.label : ''),
            h(Icon, { key: 'chev', name: 'ChevronDown', size: plain ? 12 : 13, style: { color: 'var(--text3)', flexShrink: 0 } })
        ];
        const menu = open ? h('div', {
            role: 'listbox', 'aria-label': props.ariaLabel,
            style: {
                position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 400,
                minWidth: '100%', width: 'max-content', maxWidth: 300, padding: 5,
                maxHeight: 280, overflowY: 'auto', overscrollBehavior: 'contain',
                background: 'var(--bg2)', border: '1px solid var(--border2)', borderRadius: 14, boxShadow: 'var(--shadow)'
            }
        }, options.map((opt, index) => {
            const isSel = String(opt.value) === String(value);
            const isHi = index === highlight;
            return h('button', {
                key: String(opt.value), type: 'button', role: 'option', id: idBase + '-' + index,
                'aria-selected': isSel, disabled: props.disabled || opt.disabled,
                ref: el => { optionRefs.current[index] = el; },
                onMouseEnter: () => { if (!opt.disabled) setHighlight(index); },
                onClick: e => { e.stopPropagation(); chooseAt(index); },
                style: {
                    display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '8px 10px',
                    border: 'none', borderRadius: 9, background: (isSel || isHi) ? 'var(--bg4)' : 'transparent',
                    color: 'var(--text)', fontSize: 13, fontWeight: isSel ? 600 : 400, cursor: 'pointer', textAlign: 'left',
                    opacity: opt.disabled ? 0.45 : undefined
                }
            },
                h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, opt.label),
                isSel ? h(Icon, { name: 'Check', size: 14, style: { color: 'var(--blue)', flexShrink: 0 } }) : null);
        })) : null;

        return h('span', { ref: ref, style: Object.assign({ position: 'relative', display: 'inline-flex' }, props.style || {}) },
            h('button', {
                type: 'button', disabled: props.disabled, 'aria-haspopup': 'listbox', 'aria-expanded': open,
                'aria-activedescendant': open && highlight >= 0 ? idBase + '-' + highlight : undefined,
                'aria-label': props.ariaLabel, title: props.title,
                onClick: e => { e.stopPropagation(); setOpen(v => !v); },
                onKeyDown: onTriggerKeyDown,
                style: triggerStyle
            }, triggerChildren),
            menu);
    }
    root.PillSelect = PillSelect;
})(typeof window !== 'undefined' ? window : this);
