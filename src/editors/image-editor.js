(function () {
    'use strict';

    const MAX_TOTAL_PIXELS = 60000000;
    const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
    const OPEN_FONTS = [{ family: 'Roboto Condensed', label: 'Roboto Condensed (open source)', package: 'roboto-condensed', version: '5.2.8' }];
    // Broad online catalogue. Fonts are only downloaded when the automatic matcher needs them,
    // so the editor can identify far more styles than the handful of fonts installed locally.
    const GOOGLE_FONTS = [
        'Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Raleway', 'Nunito', 'Ubuntu',
        'Work Sans', 'DM Sans', 'Rubik', 'Karla', 'Manrope', 'Mulish', 'Barlow', 'Barlow Condensed',
        'Oswald', 'Fira Sans', 'Source Sans 3', 'Noto Sans', 'PT Sans', 'Cabin', 'Quicksand', 'Josefin Sans',
        'Exo 2', 'Archivo', 'Archivo Narrow', 'Asap', 'Heebo', 'Hind', 'Titillium Web', 'Assistant', 'Jost',
        'Outfit', 'Sora', 'Space Grotesk', 'Plus Jakarta Sans', 'Figtree', 'Public Sans', 'Red Hat Display',
        'Libre Franklin', 'IBM Plex Sans', 'Roboto Mono', 'JetBrains Mono', 'Fira Code', 'Source Code Pro',
        'Space Mono', 'Inconsolata', 'IBM Plex Mono', 'Fjalla One', 'Teko', 'Saira Condensed',
        'Encode Sans Condensed', 'Playfair Display', 'Merriweather', 'Lora', 'PT Serif', 'Noto Serif',
        'Crimson Text', 'EB Garamond', 'Libre Baskerville', 'Source Serif 4', 'Cormorant Garamond', 'Bitter',
        'Domine', 'Arvo', 'Zilla Slab', 'Roboto Slab', 'Abril Fatface', 'DM Serif Display', 'Fraunces',
        'Newsreader', 'Spectral', 'Cardo', 'Lobster', 'Pacifico', 'Dancing Script', 'Great Vibes',
        'Sacramento', 'Caveat', 'Satisfy', 'Courgette', 'Kaushan Script', 'Yellowtail', 'Allura', 'Parisienne',
        'Alex Brush', 'Tangerine', 'Pinyon Script', 'Marck Script', 'Amatic SC', 'Bebas Neue', 'Anton',
        'Righteous', 'Bungee', 'Fredoka', 'Baloo 2', 'Comfortaa', 'Press Start 2P', 'Monoton', 'Audiowide',
        'Orbitron', 'Cinzel', 'Alfa Slab One', 'Ultra', 'Rye', 'Special Elite', 'Creepster', 'Bangers',
        'Luckiest Guy'
    ].map(family => ({ family, label: family + ' (Google)', google: true }));
    const fontLoads = new Map(), googleFontLoads = new Map();
    async function loadOpenFonts() {
        await Promise.all(OPEN_FONTS.map(async font => {
            if (!fontLoads.has(font.family)) fontLoads.set(font.family, (async () => {
                const faces = await Promise.all([400, 700].flatMap(weight => ['normal', 'italic'].map(async style => {
                    const url = `https://cdn.jsdelivr.net/npm/@fontsource/${font.package}@${font.version}/files/${font.package}-latin-${weight}-${style}.woff2`;
                    const face = new FontFace(font.family, `url("${url}")`, { weight: String(weight), style });
                    await face.load(); return face;
                })));
                faces.forEach(face => document.fonts.add(face));
            })().catch(error => { fontLoads.delete(font.family); throw new Error('Could not load ' + font.family + '. Retry or import a local font. ' + error.message); }));
            await fontLoads.get(font.family);
        }));
    }
    async function loadGoogleFont(family) {
        if (!googleFontLoads.has(family)) googleFontLoads.set(family, (async () => {
            const name = family.trim().replace(/\s+/g, '+');
            const specs = [`${name}:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,700`, name];
            let lastError;
            for (const spec of specs) {
                try {
                    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
                    let css;
                    try {
                        const response = await fetch(`https://fonts.googleapis.com/css2?family=${spec}&display=swap`, { signal: controller.signal });
                        if (!response.ok) throw new Error('HTTP ' + response.status);
                        css = await response.text();
                    } finally { clearTimeout(timer); }
                    if (!/@font-face/.test(css)) throw new Error('No font data returned');
                    const style = document.createElement('style');
                    style.textContent = css; document.head.appendChild(style);
                    await Promise.all(['300', '400', '500', '600', '700', '800', '900'].map(weight =>
                        document.fonts.load(weight + ' 64px "' + family + '"').catch(() => null)));
                    return;
                } catch (error) { lastError = error; }
            }
            throw new Error('Could not load ' + family + (lastError ? ': ' + lastError.message : ''));
        })().catch(error => { googleFontLoads.delete(family); throw error; }));
        return googleFontLoads.get(family);
    }
    // Local Font Access API: lets us match against every font installed on this machine,
    // which is what makes arbitrary, non-Google font styles editable.
    let installedFontsPromise, installedFontsDenied = false;
    function installedFonts(force = false) {
        if (force) { installedFontsPromise = null; installedFontsDenied = false; }
        if (installedFontsDenied) return Promise.reject(new Error('Installed font access was denied. Use Scan installed fonts to allow it.'));
        if (installedFontsPromise) return installedFontsPromise;
        installedFontsPromise = (async () => {
            if (typeof navigator === 'undefined' || typeof navigator.queryLocalFonts !== 'function') {
                throw new Error('This browser cannot list installed fonts. Import the original font file instead.');
            }
            const available = await navigator.queryLocalFonts();
            const families = new Map();
            for (const font of available || []) {
                if (!font?.family) continue;
                if (!families.has(font.family)) families.set(font.family, { family: font.family, label: font.family + ' (installed)', installed: true, faces: [] });
                families.get(font.family).faces.push(font);
            }
            return [...families.values()].map(entry => {
                let loaded = false;
                return {
                    ...entry, load: async () => {
                        if (loaded) return; loaded = true;
                        for (const face of entry.faces) {
                            const style = /italic|oblique/i.test(face.style || '') ? 'italic' : 'normal';
                            const weight = /bold|black|heavy|semibold|demibold/i.test(face.style || '') ? '700'
                                : /light|thin|extralight/i.test(face.style || '') ? '300' : '400';
                            try {
                                const local = new FontFace(entry.family, 'local(' + JSON.stringify(face.postscriptName) + ')', { style, weight });
                                await local.load(); document.fonts.add(local);
                            } catch {
                                try {
                                    const local = new FontFace(entry.family, await (await face.blob()).arrayBuffer(), { style, weight });
                                    await local.load(); document.fonts.add(local);
                                } catch { /* Unreadable face, keep the family's other faces. */ }
                            }
                        }
                    }
                };
            });
        })().catch(error => {
            installedFontsPromise = null;
            installedFontsDenied = !/cannot list installed fonts/i.test(error.message);
            throw error;
        });
        return installedFontsPromise;
    }
    async function ensureFont(font) {
        if (!font) return;
        if (font.load) return font.load();
        if (font.google) return loadGoogleFont(font.family);
        if (OPEN_FONTS.some(item => item.family === font.family)) return loadOpenFonts();
    }
    const dependencies = {};
    function loadScript(name, url) {
        if (window[name]) return Promise.resolve(window[name]);
        if (!dependencies[name]) dependencies[name] = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = url;
            script.onload = () => window[name] ? resolve(window[name]) : reject(new Error(name + ' did not initialize.'));
            script.onerror = () => reject(new Error('Could not load ' + name + '. Check your connection and retry.'));
            document.head.appendChild(script);
        }).catch(error => { delete dependencies[name]; throw error; });
        return dependencies[name];
    }
    function dimensions(width, height) {
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
            width > 16384 || height > 16384) {
            throw new Error('Use whole-number dimensions from 1 to 16,384.');
        }
        return { width, height };
    }
    function canvasOf(width, height) {
        dimensions(width, height);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        return canvas;
    }
    function encode(canvas, type, quality) {
        return new Promise((resolve, reject) => canvas.toBlob(blob => {
            if (!blob) reject(new Error('The browser could not encode this image.'));
            else if (blob.type !== type) reject(new Error('This browser does not support ' + type + ' export. Choose another format.'));
            else resolve(blob);
        }, type, quality));
    }
    async function decode(blob) {
        // Accept a Blob/File or a data URL string so autosave and brand-logo
        // snapshots can be decoded through the same path.
        const source = typeof blob === 'string' ? await (await fetch(blob)).blob() : blob;
        const url = URL.createObjectURL(source);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            const canvas = canvasOf(image.naturalWidth, image.naturalHeight);
            canvas.getContext('2d').drawImage(image, 0, 0);
            return canvas;
        } finally { URL.revokeObjectURL(url); }
    }
    let resizer;
    async function resize(source, width, height) {
        const target = canvasOf(width, height);
        await loadScript('pica', 'https://cdn.jsdelivr.net/npm/pica@9.0.1/dist/pica.min.js');
        resizer ||= window.pica();
        await resizer.resize(source, target, { filter: 'mks2013', unsharpAmount: 80, unsharpRadius: 0.6, unsharpThreshold: 2 });
        return target;
    }
    function placement(sw, sh, tw, th, mode) {
        if (mode === 'stretch') return { x: 0, y: 0, width: tw, height: th };
        const scale = mode === 'cover' ? Math.max(tw / sw, th / sh) : Math.min(tw / sw, th / sh);
        return { x: (tw - sw * scale) / 2, y: (th - sh * scale) / 2, width: sw * scale, height: sh * scale };
    }
    function cropBounds(rect, width, height) {
        const x = Math.max(0, Math.min(width - 1, Math.round(rect.x)));
        const y = Math.max(0, Math.min(height - 1, Math.round(rect.y)));
        return {
            x, y, width: Math.max(1, Math.min(width - x, Math.round(rect.width))),
            height: Math.max(1, Math.min(height - y, Math.round(rect.height)))
        };
    }
    function aspectCrop(width, height, ratio) {
        const w = ratio ? Math.min(width, height * ratio) : width * .8;
        const h = ratio ? w / ratio : height * .8;
        return cropBounds({ x: (width - w) / 2, y: (height - h) / 2, width: w, height: h }, width, height);
    }
    function rotationSize(width, height, degrees) {
        if (!Number.isFinite(degrees)) throw new Error('Enter a finite rotation angle.');
        const radians = (degrees % 360) * Math.PI / 180;
        return {
            width: Math.max(1, Math.ceil(Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians)) - 1e-8)),
            height: Math.max(1, Math.ceil(Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians)) - 1e-8)), radians
        };
    }
    function crc32(bytes) {
        let crc = 0xffffffff;
        for (const byte of bytes) {
            crc ^= byte;
            for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
        }
        return (crc ^ 0xffffffff) >>> 0;
    }
    function concat(...parts) {
        const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
        let offset = 0;
        for (const part of parts) { result.set(part, offset); offset += part.length; }
        return result;
    }
    function densityBytes(bytes, type, dpi) {
        if (!Number.isInteger(dpi) || dpi < 1 || dpi > 2400) throw new Error('DPI must be a whole number between 1 and 2,400.');
        if (type === 'image/png') {
            const chunk = new Uint8Array(21), view = new DataView(chunk.buffer);
            view.setUint32(0, 9);
            chunk.set([112, 72, 89, 115], 4);
            view.setUint32(8, Math.round(dpi / .0254)); view.setUint32(12, Math.round(dpi / .0254));
            chunk[16] = 1; view.setUint32(17, crc32(chunk.subarray(4, 17)));
            const parts = [bytes.subarray(0, 8), chunk];
            for (let offset = 8; offset < bytes.length;) {
                const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0) + 12;
                if (String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)) !== 'pHYs') parts.push(bytes.subarray(offset, offset + length));
                offset += length;
            }
            // pHYs follows IHDR, as required by PNG decoders.
            const header = parts.splice(2, 1)[0];
            parts.splice(1, 0, header);
            return concat(...parts);
        }
        if (type === 'image/jpeg') {
            const jfif = new Uint8Array([255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 2, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]);
            const parts = [bytes.subarray(0, 2), jfif];
            let offset = 2;
            while (offset + 4 < bytes.length && bytes[offset] === 255 && bytes[offset + 1] !== 218) {
                const marker = bytes[offset + 1], length = (bytes[offset + 2] << 8 | bytes[offset + 3]) + 2;
                if (marker !== 224 && marker !== 225 && marker !== 254) parts.push(bytes.subarray(offset, offset + length));
                offset += length;
            }
            parts.push(bytes.subarray(offset));
            return concat(...parts);
        }
        if (type === 'image/webp') {
            // Minimal TIFF: only resolution fields, no source EXIF or personal metadata.
            const tiff = new Uint8Array(66), t = new DataView(tiff.buffer);
            tiff.set([73, 73, 42, 0, 8, 0, 0, 0]); t.setUint16(8, 3, true);
            [[282, 5, 50], [283, 5, 58], [296, 3, 2]].forEach(([tag, kind, value], index) => {
                const at = 10 + index * 12;
                t.setUint16(at, tag, true); t.setUint16(at + 2, kind, true);
                t.setUint32(at + 4, 1, true); t.setUint32(at + 8, value, true);
            });
            t.setUint32(50, dpi, true); t.setUint32(54, 1, true); t.setUint32(58, dpi, true); t.setUint32(62, 1, true);
            const parts = [], reader = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            let width, height, alpha = false, hasExtended = false;
            for (let at = 12; at < bytes.length;) {
                const tag = String.fromCharCode(...bytes.subarray(at, at + 4)), size = reader.getUint32(at + 4, true);
                const part = bytes.slice(at, at + 8 + size + (size & 1));
                if (tag === 'VP8X') { part[8] |= 8; parts.unshift(part); hasExtended = true; }
                else if (tag !== 'EXIF' && tag !== 'XMP ') {
                    if (tag === 'VP8 ') { width = reader.getUint16(at + 14, true) & 16383; height = reader.getUint16(at + 16, true) & 16383; }
                    if (tag === 'VP8L') {
                        const bits = reader.getUint32(at + 9, true);
                        width = (bits & 16383) + 1; height = ((bits >>> 14) & 16383) + 1; alpha = !!(bits & 0x10000000);
                    }
                    if (tag === 'ALPH') alpha = true;
                    parts.push(part);
                }
                at += 8 + size + (size & 1);
            }
            if (!hasExtended) {
                if (!width || !height) throw new Error('Unsupported WebP bitstream.');
                const vp8x = new Uint8Array(18);
                vp8x.set([86, 80, 56, 88, 10, 0, 0, 0, 8 | (alpha ? 16 : 0)]);
                for (let index = 0; index < 3; index++) { vp8x[12 + index] = ((width - 1) >>> (index * 8)) & 255; vp8x[15 + index] = ((height - 1) >>> (index * 8)) & 255; }
                parts.unshift(vp8x);
            }
            const exif = concat(new Uint8Array([69, 88, 73, 70, 66, 0, 0, 0]), tiff);
            const result = concat(bytes.subarray(0, 12), ...parts, exif);
            new DataView(result.buffer).setUint32(4, result.length - 8, true);
            return result;
        }
        throw new Error('Unsupported export format.');
    }
    async function imageBlob(canvas, type, quality, dpi) {
        let blob = await encode(canvas, type, quality);
        if (type === 'image/png') {
            await loadScript('pako', 'https://cdn.jsdelivr.net/npm/pako@1.0.11/dist/pako.min.js');
            await loadScript('UPNG', 'https://cdn.jsdelivr.net/npm/upng-js@2.1.0/UPNG.js');
            const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            const bytes = window.UPNG.encode([pixels.buffer], canvas.width, canvas.height, 0);
            const decoded = new Uint8Array(window.UPNG.toRGBA8(window.UPNG.decode(bytes))[0]);
            if (decoded.length !== pixels.length || !decoded.every((channel, index) => channel === pixels[index])) throw new Error('Lossless PNG pixel verification failed.');
            const optimized = new Blob([bytes], { type });
            if (optimized.size < blob.size) blob = optimized;
        }
        return new Blob([densityBytes(new Uint8Array(await blob.arrayBuffer()), type, dpi)], { type });
    }
    async function fittingEncoding(canvas, type, target, dpi, minQuality, encodeImage) {
        const highest = await encodeImage(canvas, type, 1, dpi);
        if (highest.size <= target) return { blob: highest, quality: 1 };
        const lowest = type === MIME.png || minQuality === 1 ? highest : await encodeImage(canvas, type, minQuality, dpi);
        if (lowest.size > target) return { minimumSize: lowest.size };
        let best = lowest, bestQuality = minQuality, low = minQuality, high = 1;
        for (let step = 0; step < 13; step++) {
            const quality = (low + high) / 2, blob = await encodeImage(canvas, type, quality, dpi);
            if (blob.size <= target) { best = blob; bestQuality = quality; low = quality; } else high = quality;
        }
        return { blob: best, quality: bestQuality };
    }
    function sizeLimit(target) {
        if (!Number.isSafeInteger(target) || target < 128 || target > 100000000) throw new Error('Choose a size limit between 128 bytes and 100 MB.');
    }
    async function compress(canvas, type, target, dpi, minQuality, allowResize, progress, encodeImage = imageBlob, resizeImage = resize) {
        sizeLimit(target);
        if (!Number.isFinite(minQuality) || minQuality < .1 || minQuality > 1) throw new Error('Minimum quality must be between 10% and 100%.');
        let current = canvas;
        for (let attempt = 0; attempt < 20; attempt++) {
            if (progress) progress('Finding highest quality at ' + current.width + ' x ' + current.height + '...');
            const result = await fittingEncoding(current, type, target, dpi, minQuality, encodeImage);
            if (result.blob) return { ...result, width: current.width, height: current.height };
            if (!allowResize || current.width === 1 && current.height === 1) break;
            const scale = Math.min(.9, Math.max(.25, Math.sqrt(target / result.minimumSize) * .92));
            const width = Math.max(1, Math.floor(current.width * scale)), height = Math.max(1, Math.floor(current.height * scale));
            current = await resizeImage(canvas, width, height);
        }
        throw new Error('Cannot meet this limit at the chosen quality/dimensions. Increase the limit, lower minimum quality, allow smaller dimensions, or choose JPEG/WebP. PNG is lossless.');
    }
    async function encodingError(source, blob) {
        const original = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
        const decoded = await decode(blob), pixels = decoded.getContext('2d').getImageData(0, 0, decoded.width, decoded.height).data;
        if (decoded.width !== source.width || decoded.height !== source.height) throw new Error('Encoded image dimensions changed unexpectedly.');
        let error = 0;
        for (let index = 0; index < pixels.length; index += 4) {
            for (let channel = 0; channel < 3; channel++) {
                const delta = original[index + channel] * original[index + 3] / 255 - pixels[index + channel] * pixels[index + 3] / 255;
                error += delta * delta;
            }
            error += (original[index + 3] - pixels[index + 3]) ** 2;
        }
        return error / pixels.length;
    }
    async function autoCompress(source, target, dpi, progress, encodeImage = imageBlob, resizeImage = resize,
        compare = encodingError, opaque = source.getContext('2d').getImageData(0, 0, source.width, source.height).data.every((value, index) => index % 4 !== 3 || value === 255),
        selectedType = null) {
        sizeLimit(target);
        if (selectedType && !Object.values(MIME).includes(selectedType)) throw new Error('Unsupported export format.');
        async function trial(current) {
            progress?.('Optimizing clarity at ' + current.width + ' x ' + current.height + '...');
            let minimumSize = Infinity, best;
            if (!selectedType || selectedType === MIME.png) {
                const png = await fittingEncoding(current, MIME.png, target, dpi, 1, encodeImage);
                if (png.blob) return { ...png, type: MIME.png, width: current.width, height: current.height };
                minimumSize = png.minimumSize;
            }
            for (const type of selectedType ? selectedType === MIME.png ? [] : [selectedType] : opaque ? [MIME.webp, MIME.jpg] : [MIME.webp]) {
                const candidate = await fittingEncoding(current, type, target, dpi, .75, encodeImage);
                if (!candidate.blob) { minimumSize = Math.min(minimumSize, candidate.minimumSize); continue; }
                const error = await compare(current, candidate.blob);
                if (!best || error < best.error) best = { ...candidate, type, error };
            }
            if (best) return { ...best, width: current.width, height: current.height };
            return { minimumSize };
        }
        let current = source, failedScale = 1;
        for (let attempt = 0; attempt < 40; attempt++) {
            let result = await trial(current);
            if (result.blob) {
                if (current === source) return result;
                let low = source.width >= source.height ? current.width / source.width : current.height / source.height, high = failedScale;
                // Refine the resize bracket instead of accepting the first, overly small image.
                for (let step = 0; step < 5; step++) {
                    const scale = (low + high) / 2, width = Math.max(1, Math.floor(source.width * scale)), height = Math.max(1, Math.floor(source.height * scale));
                    if (width === result.width && height === result.height) break;
                    const candidate = await trial(await resizeImage(source, width, height));
                    if (candidate.blob) { result = candidate; low = scale; } else high = scale;
                }
                return result;
            }
            if (current.width === 1 && current.height === 1) break;
            failedScale = source.width >= source.height ? current.width / source.width : current.height / source.height;
            const scale = Math.min(.9, Math.max(.5, Math.sqrt(target / result.minimumSize) * .97));
            current = await resizeImage(source, Math.max(1, Math.floor(current.width * scale)), Math.max(1, Math.floor(current.height * scale)));
        }
        throw new Error('This limit is too small for a valid image with DPI metadata. Choose a larger size.');
    }
    function enhancePixels(data, amount) {
        const original = new Uint8ClampedArray(data.data), { width, height } = data;
        const strength = amount / 100;
        for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
            const at = (y * width + x) * 4;
            for (let channel = 0; channel < 3; channel++) {
                const blur = (original[at - 4 + channel] + original[at + 4 + channel] +
                    original[at - width * 4 + channel] + original[at + width * 4 + channel]) / 4;
                data.data[at + channel] = original[at + channel] + (original[at + channel] - blur) * strength;
            }
        }
        return data;
    }
    const ADJUSTMENTS = {
        brightness: 100, contrast: 100, saturation: 100,
        warmth: 0, tint: 0, highlights: 0, shadows: 0, vignette: 0,
        blur: 0, sharpen: 0, pixel: 1,
        filter: 'none', intensity: 100
    };
    // Color-matrix presets. Each row is [r, g, b, offset] where offset is in 0-255.
    // `intensity` blends the preset with the untouched pixel, like a filter-strength slider.
    const FILTER_PRESETS = {
        none: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]],
        grayscale: [[0.299, 0.587, 0.114, 0], [0.299, 0.587, 0.114, 0], [0.299, 0.587, 0.114, 0]],
        sepia: [[0.393, 0.769, 0.189, 0], [0.349, 0.686, 0.168, 0], [0.272, 0.534, 0.131, 0]],
        vivid: [[1.25, -0.125, -0.125, 0], [-0.125, 1.25, -0.125, 0], [-0.125, -0.125, 1.25, 0]],
        cool: [[0.9, 0, 0.1, 0], [0, 0.95, 0.05, 0], [0.05, 0, 1.05, 0]],
        warm: [[1.1, 0.05, 0, 0], [0, 1.0, 0.02, 0], [0, 0.05, 0.9, 0]],
        noir: [[0.388, 0.763, 0.148, -20], [0.388, 0.763, 0.148, -20], [0.388, 0.763, 0.148, -20]],
        fade: [[0.8, 0.1, 0.1, 20], [0.1, 0.8, 0.1, 20], [0.1, 0.1, 0.8, 20]],
        invert: [[-1, 0, 0, 255], [0, -1, 0, 255], [0, 0, -1, 255]]
    };
    const FILTER_CHOICES = [
        ['none', 'None'], ['grayscale', 'Grayscale'], ['sepia', 'Sepia'], ['vivid', 'Vivid'],
        ['cool', 'Cool'], ['warm', 'Warm'], ['noir', 'Noir'], ['fade', 'Fade'], ['invert', 'Invert']
    ];
    const ADJUSTMENT_RANGES = {
        brightness: [0, 200], contrast: [0, 200], saturation: [0, 200],
        warmth: [-100, 100], tint: [-100, 100], highlights: [-100, 100], shadows: [-100, 100], vignette: [0, 100],
        blur: [0, 40], sharpen: [0, 100], pixel: [1, 200], intensity: [0, 100]
    };
    function clampNumber(value, min, max, fallback = 0) {
        const number = Number(value);
        if (!Number.isFinite(number)) return fallback;
        return Math.max(min, Math.min(max, number));
    }
    function clamp255(value) { return Math.max(0, Math.min(255, value)); }
    function clamp01(value) { return Math.max(0, Math.min(1, value)); }
    function smoothstep(edge0, edge1, value) {
        const t = clamp01((value - edge0) / (edge1 - edge0 || 1));
        return t * t * (3 - 2 * t);
    }
    function applyColorMatrix(original, index, matrix) {
        const r = original[index], g = original[index + 1], b = original[index + 2];
        return [
            clamp255(matrix[0][0] * r + matrix[0][1] * g + matrix[0][2] * b + matrix[0][3]),
            clamp255(matrix[1][0] * r + matrix[1][1] * g + matrix[1][2] * b + matrix[1][3]),
            clamp255(matrix[2][0] * r + matrix[2][1] * g + matrix[2][2] * b + matrix[2][3])
        ];
    }
    // Canvas pixel pass for adjustments CSS filters cannot express: warmth, tint, highlights,
    // shadows, vignette, plus named color-matrix filters blended with the original by intensity.
    function applyColorAdjustments(ctx, width, height, values) {
        if (width <= 0 || height <= 0) return;
        const image = ctx.getImageData(0, 0, width, height), data = image.data, original = new Uint8ClampedArray(data);
        const warmth = clampNumber(values.warmth, -100, 100, 0) / 100;
        const tint = clampNumber(values.tint, -100, 100, 0) / 100;
        const highlights = clampNumber(values.highlights, -100, 100, 0) / 100;
        const shadows = clampNumber(values.shadows, -100, 100, 0) / 100;
        const vignette = clampNumber(values.vignette, 0, 100, 0) / 100;
        const filterName = Object.hasOwn(FILTER_PRESETS, String(values.filter || 'none')) ? String(values.filter || 'none') : 'none';
        const matrix = FILTER_PRESETS[filterName], intensity = clampNumber(values.intensity === undefined ? 100 : values.intensity, 0, 100, 100) / 100;
        const warmthAmount = warmth * 30, tintAmount = tint * 30;
        for (let i = 0; i < data.length; i += 4) {
            if (original[i + 3] === 0) continue; // never color transparent pixels or change alpha
            let r = original[i], g = original[i + 1], b = original[i + 2];
            if (filterName !== 'none' && intensity > 0) {
                const filtered = applyColorMatrix(original, i, matrix);
                r = r + (filtered[0] - r) * intensity;
                g = g + (filtered[1] - g) * intensity;
                b = b + (filtered[2] - b) * intensity;
            }
            if (warmthAmount) { r += warmthAmount; b -= warmthAmount; g += warmthAmount * 0.05; }
            if (tintAmount) { r += tintAmount * 0.5; b += tintAmount * 0.5; g -= tintAmount; }
            const lum = clamp01((0.299 * r + 0.587 * g + 0.114 * b) / 255);
            if (highlights) { const amount = highlights * 0.5 * smoothstep(0.5, 1, lum) * 255; r += amount; g += amount; b += amount; }
            if (shadows) { const amount = shadows * 0.5 * smoothstep(0.5, 0, lum) * 255; r += amount; g += amount; b += amount; }
            if (vignette > 0) {
                const pixel = i / 4, x = (pixel % width + 0.5) / width - 0.5, y = (Math.floor(pixel / width) + 0.5) / height - 0.5;
                const dist = Math.sqrt(x * x + y * y) / Math.sqrt(0.5); // 0 center, ~1 corners
                const factor = 1 - vignette * smoothstep(0.5, 1, dist);
                r *= factor; g *= factor; b *= factor;
            }
            data[i] = clamp255(r); data[i + 1] = clamp255(g); data[i + 2] = clamp255(b);
        }
        ctx.putImageData(image, 0, 0);
    }
    function stepValue(value, delta, min = -Infinity, max = Infinity) {
        return Math.max(min, Math.min(max, Number(((Number(value) || 0) + delta).toFixed(8))));
    }
    function layerSnapshot(object) {
        const serialized = object.toObject(['replacementMask', 'replacementTarget', 'replacementSlot', 'objectCaching', 'name', 'selectable', 'evented', 'lineData', 'locked', 'lockMovementX', 'lockMovementY', 'hasControls']);

        // Fabric temporarily disables selection during text entry; history must retain normal layer behavior.
        if (object.isEditing) serialized.selectable = object._savedProps?.selectable ?? true;
        return serialized;
    }
    function blurPixels(image, radius, region) {
        const { width, height, data } = image;
        const bounds = region ? cropBounds(region, width, height) : { x: 0, y: 0, width, height };
        const ideal = Math.sqrt(4 * radius * radius + 1), lower = Math.floor(ideal) | 1;
        const low = lower > ideal ? lower - 2 : lower, high = low + 2;
        const count = Math.round((12 * radius * radius - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
        const radii = Array.from({ length: 3 }, (_, i) => ((i < count ? low : high) - 1) / 2);
        const padding = radii.reduce((sum, value) => sum + value, 0);
        const x0 = Math.max(0, bounds.x - padding), y0 = Math.max(0, bounds.y - padding);
        const w = Math.min(width, bounds.x + bounds.width + padding) - x0;
        const h = Math.min(height, bounds.y + bounds.height + padding) - y0;
        let input = new Uint8ClampedArray(w * h * 4), output = new Uint8ClampedArray(input.length);
        for (let y = 0; y < h; y++) input.set(data.subarray(((y + y0) * width + x0) * 4, ((y + y0) * width + x0 + w) * 4), y * w * 4);
        function pass(r, horizontal) {
            const length = horizontal ? w : h, lines = horizontal ? h : w, kernel = r * 2 + 1;
            for (let line = 0; line < lines; line++) {
                const at = position => (horizontal ? line * w + Math.max(0, Math.min(length - 1, position)) :
                    Math.max(0, Math.min(length - 1, position)) * w + line) * 4;
                const sums = [0, 0, 0, 0];
                function add(position, sign) {
                    const index = at(position), alpha = input[index + 3];
                    for (let c = 0; c < 3; c++) sums[c] += sign * input[index + c] * alpha;
                    sums[3] += sign * alpha;
                }
                for (let position = -r; position <= r; position++) add(position, 1);
                for (let position = 0; position < length; position++) {
                    const index = at(position);
                    for (let c = 0; c < 3; c++) output[index + c] = sums[3] ? sums[c] / sums[3] : input[index + c];
                    output[index + 3] = sums[3] / kernel;
                    add(position - r, -1); add(position + r + 1, 1);
                }
            }
            [input, output] = [output, input];
        }
        for (const r of radii) { pass(r, true); pass(r, false); }
        for (let y = bounds.y; y < bounds.y + bounds.height; y++) for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
            const dest = (y * width + x) * 4, src = ((y - y0) * w + x - x0) * 4;
            // Blur color only: never introduce transparency or change the chosen background.
            for (let c = 0; c < 3; c++) data[dest + c] = input[src + c];
        }
        return image;
    }
    function adjustedCanvas(source, values, region = null) {
        const target = canvasOf(source.width, source.height), ctx = target.getContext('2d');
        if (!('filter' in ctx)) throw new Error('Live adjustments require a browser with canvas filter support.');
        ctx.filter = `brightness(${values.brightness}%) contrast(${values.contrast}%) saturate(${values.saturation}%)`;
        ctx.drawImage(source, 0, 0); ctx.filter = 'none';
        applyColorAdjustments(ctx, source.width, source.height, values);
        if (values.blur > 0) {
            ctx.putImageData(blurPixels(ctx.getImageData(0, 0, source.width, source.height), values.blur, region), 0, 0);
        }
        if (values.pixel > 1) {
            const small = canvasOf(Math.max(1, Math.ceil(source.width / values.pixel)), Math.max(1, Math.ceil(source.height / values.pixel)));
            small.getContext('2d').drawImage(target, 0, 0, small.width, small.height);
            ctx.clearRect(0, 0, target.width, target.height);
            ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, target.width, target.height);
        }
        if (values.sharpen > 0) ctx.putImageData(enhancePixels(ctx.getImageData(0, 0, source.width, source.height), values.sharpen), 0, 0);
        return target;
    }
    function ocrTargets(lines, width, height) {
        return (lines || []).filter(line => line.text?.trim() && line.bbox).map((line, index) => {
            const { x0, y0, x1, y1 } = line.bbox;
            return {
                id: 'text-' + index, text: line.text.trim(),
                ...cropBounds({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, width, height)
            };
        });
    }
    function inkBounds(canvas) {
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let left = canvas.width, top = canvas.height, right = -1, bottom = -1;
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
            const index = (y * canvas.width + x) * 4;
            if (pixels[index + 3] > 24 && pixels[index] < 230) {
                left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
            }
        }
        if (right < left) throw new Error('No visible text pixels in the selected area.');
        return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
    }
    function inkMask(canvas) {
        const bounds = inkBounds(canvas), width = 160, height = 64, target = canvasOf(width, height), ctx = target.getContext('2d');
        ctx.fillStyle = 'white'; ctx.fillRect(0, 0, width, height);
        ctx.drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, width, height);
        return { data: ctx.getImageData(0, 0, width, height).data, aspect: bounds.width / Math.max(1, bounds.height) };
    }
    function fontMatchConfidence(original, rendered) {
        let intersection = 0, union = 0;
        for (let i = 0; i < original.length; i += 4) {
            const a = 1 - original[i] / 255, b = 1 - rendered[i] / 255;
            intersection += Math.min(a, b); union += Math.max(a, b);
        }
        return union ? intersection / union : 0;
    }
    function compareInk(original, rendered) {
        let intersection = 0, union = 0, error = 0;
        for (let i = 0; i < original.length; i += 4) {
            const a = 1 - original[i] / 255, b = 1 - rendered[i] / 255;
            intersection += Math.min(a, b); union += Math.max(a, b); error += (a - b) ** 2;
        }
        return { confidence: union ? intersection / union : 0, error: error / Math.max(1, original.length / 4) };
    }
    function reliableFontMatch(match, text) {
        // Confidence alone is not enough with a large font catalogue: a wrong font can
        // fit a short word. Require a clear margin over the runner-up when we have one,
        // but accept a very strong match even when two installed fonts render identically
        // (for example Arial and Helvetica on Windows).
        return !!match && text.replace(/\s/g, '').length >= 4 && match.confidence >= .72
            && (match.confidence >= .82 || match.margin === undefined || match.margin >= .05);
    }
    function fontAvailable(family) {
        const probe = canvasOf(1, 1).getContext('2d'), sample = 'mmmmmmmmwwwwiiii0123456789';
        return ['monospace', 'serif', 'sans-serif'].some(fallback => {
            probe.font = '64px ' + fallback;
            const baseline = probe.measureText(sample).width;
            probe.font = '64px "' + family + '", ' + fallback;
            return Math.abs(probe.measureText(sample).width - baseline) > .01;
        });
    }
    const MATCH_FONT_SIZE = 64;
    function renderFontSample(text, family, fontWeight, fontStyle) {
        const probe = canvasOf(1, 1).getContext('2d');
        probe.font = `${fontStyle} ${fontWeight} ${MATCH_FONT_SIZE}px "${family}"`;
        const width = Math.min(16384, Math.max(120, Math.ceil(probe.measureText(text).width) + MATCH_FONT_SIZE * 2));
        const height = MATCH_FONT_SIZE * 2.2, sample = canvasOf(width, Math.ceil(height)), ctx = sample.getContext('2d');
        ctx.fillStyle = 'white'; ctx.fillRect(0, 0, width, sample.height);
        ctx.font = `${fontStyle} ${fontWeight} ${MATCH_FONT_SIZE}px "${family}"`;
        ctx.fillStyle = 'black'; ctx.textBaseline = 'alphabetic'; ctx.fillText(text, MATCH_FONT_SIZE * .5, MATCH_FONT_SIZE * 1.5);
        return sample;
    }
    function scoreFontCandidate(original, bounds, text, font, fontWeight, fontStyle) {
        let sample;
        try { sample = renderFontSample(text, font.family, fontWeight, fontStyle); } catch { return null; }
        let rendered;
        try { rendered = inkMask(sample); } catch { return null; }
        const { confidence, error } = compareInk(original.data, rendered.data);
        // Stretching the mask to a common size hides width differences; penalise fonts
        // whose natural proportions are far from the original word.
        const aspectPenalty = Math.min(.18, Math.abs(Math.log((original.aspect || 1) / (rendered.aspect || 1))) * .05);
        const glyph = inkBounds(sample);
        return {
            fontFamily: font.family, fontWeight, fontStyle, fontSize: bounds.height * MATCH_FONT_SIZE / glyph.height,
            confidence: Math.max(0, confidence - aspectPenalty), error, aspect: rendered.aspect,
            label: font.label || font.family, source: font.google ? 'google' : font.installed ? 'installed' : 'system'
        };
    }
    async function rankRasterFonts(source, target, colors, fonts, options = {}) {
        const bounds = cropBounds(target, source.width, source.height);
        const patch = canvasOf(bounds.width, bounds.height), ctx = patch.getContext('2d');
        ctx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
        const image = ctx.getImageData(0, 0, bounds.width, bounds.height);
        const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
        const paper = rgb(colors.paper), ink = rgb(colors.fill), vector = ink.map((value, i) => value - paper[i]);
        const magnitude = vector.reduce((sum, value) => sum + value * value, 0);
        if (!magnitude) throw new Error('Text and background colors must differ.');
        for (let index = 0; index < image.data.length; index += 4) {
            const amount = Math.max(0, Math.min(1, vector.reduce((sum, value, c) => sum + (image.data[index + c] - paper[c]) * value, 0) / magnitude));
            image.data[index] = image.data[index + 1] = image.data[index + 2] = 255 * (1 - amount); image.data[index + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
        const original = inkMask(patch), text = String(target.text || '');
        if (!text.trim()) return [];
        const probeWeights = options.probeWeights || ['normal', 'bold'], probeStyles = options.probeStyles || ['normal'];
        const weights = options.weights || ['normal', 'bold', '300', '500', '600', '800', '900'];
        const styles = options.styles || ['normal', 'italic'];
        const refineCount = options.refine || 8, stopAt = options.stopAt || .76, minimum = options.minimum || 8;
        let candidates = fonts;
        // Installed machines can have hundreds of families. Rank them cheaply by advance
        // width first and render only the most plausible ones.
        if (options.prefilter) {
            const measured = [];
            for (const font of fonts) {
                try { await ensureFont(font); } catch { continue; }
                if (!fontAvailable(font.family)) continue;
                const probe = canvasOf(1, 1).getContext('2d');
                probe.font = `normal ${MATCH_FONT_SIZE}px "${font.family}"`;
                const width = probe.measureText(text).width / MATCH_FONT_SIZE;
                measured.push({ font, score: Math.abs(Math.log(Math.max(.05, width) / Math.max(.05, original.aspect * .7))) });
            }
            measured.sort((a, b) => a.score - b.score);
            candidates = measured.slice(0, options.prefilter).map(item => item.font);
        }
        const scored = [];
        let bestOverall, secondOverall;
        for (const font of candidates) {
            if (options.deadline && Date.now() > options.deadline) break;
            try { await ensureFont(font); } catch { continue; }
            if (!fontAvailable(font.family)) continue;
            let best;
            for (const fontWeight of probeWeights) for (const fontStyle of probeStyles) {
                const candidate = scoreFontCandidate(original, bounds, text, font, fontWeight, fontStyle);
                if (candidate && (!best || candidate.confidence > best.confidence)) best = candidate;
            }
            if (!best) continue;
            scored.push({ font, best });
            if (!bestOverall || best.confidence > bestOverall.confidence) { secondOverall = bestOverall; bestOverall = best; }
            else if (!secondOverall || best.confidence > secondOverall.confidence) secondOverall = best;
            // Stop early once a convincing, clearly separated match is found instead of
            // downloading or rendering every font in the catalogue.
            if (scored.length >= minimum && bestOverall.confidence >= stopAt &&
                bestOverall.confidence - (secondOverall?.confidence || 0) >= .06) break;
        }
        scored.sort((a, b) => b.best.confidence - a.best.confidence);
        const refined = [];
        for (const { font, best } of scored.slice(0, refineCount)) {
            let winner = best, seen = new Set();
            for (const fontWeight of weights) for (const fontStyle of styles) {
                const key = fontWeight + '|' + fontStyle;
                if (seen.has(key)) continue;
                seen.add(key);
                const candidate = scoreFontCandidate(original, bounds, text, font, fontWeight, fontStyle);
                if (candidate && candidate.confidence > winner.confidence) winner = candidate;
            }
            refined.push(winner);
        }
        refined.sort((a, b) => b.confidence - a.confidence);
        refined.forEach((match, index) => { match.margin = match.confidence - (refined[index + 1]?.confidence || 0); });
        return refined;
    }
    async function matchRasterFont(source, target, colors, fonts, options = {}) {
        const ranked = await rankRasterFonts(source, target, colors, fonts, options);
        return ranked[0] || null;
    }
    async function identifyFont(source, target, colors, extra = [], onProgress) {
        // Pools are resolved lazily: cheap local fonts first, then installed fonts (which may
        // prompt for permission), and only then the online catalogue.
        const pools = [
            { label: 'system fonts', fonts: () => [...((window.DailyPdfTools && window.DailyPdfTools.FONT_CHOICES) || []), ...extra], options: { minimum: 8 } },
            { label: 'installed fonts', fonts: () => installedFonts().catch(() => []), options: { minimum: 8, prefilter: 60 } },
            { label: 'online fonts', fonts: async () => { await loadOpenFonts().catch(() => { }); return [...OPEN_FONTS, ...GOOGLE_FONTS]; }, options: { minimum: 6 } }
        ];
        const checkText = target.matchText || target.text;
        const short = checkText.replace(/\s/g, '').length < 4;
        let ranked = [];
        for (const pool of pools) {
            const fonts = await pool.fonts();
            if (!fonts.length) continue;
            if (onProgress) onProgress(pool.label);
            const options = { ...(pool.options || {}) };
            if (pool.label === 'online fonts') options.deadline = Date.now() + 30000;
            const results = await rankRasterFonts(source, target, colors, fonts, options);
            ranked = [...ranked, ...results].sort((a, b) => b.confidence - a.confidence).slice(0, 16);
            ranked.forEach((match, index) => { match.margin = match.confidence - (ranked[index + 1]?.confidence || 0); });
            // Only skip the remaining pools on a strong match. A mediocre local match must not
            // hide the real installed or online font, otherwise arbitrary styles silently fall
            // back to the nearest common font.
            const top = ranked[0], strong = top && top.confidence >= .85;
            const separated = top && top.confidence >= .72 && (top.margin === undefined || top.margin >= .08);
            // Short words are inherently ambiguous; stop after the local pools and let the
            // user pick visually instead of downloading the whole online catalogue.
            if (strong || separated || (short && ranked.length)) break;
        }
        return { best: ranked[0] || null, ranked };
    }
    function lineMatches(targets, lines, width, height) {
        const list = (lines || []).filter(line => line?.bbox && line.text?.trim());
        for (const target of targets) {
            const cx = target.x + target.width / 2, cy = target.y + target.height / 2;
            const line = list.find(item => cx >= item.bbox.x0 - 2 && cx <= item.bbox.x1 + 2 && cy >= item.bbox.y0 - 2 && cy <= item.bbox.y1 + 2);
            if (!line) continue;
            target.matchText = line.text.trim().replace(/\s+/g, ' ');
            target.matchBox = cropBounds({
                x: line.bbox.x0, y: line.bbox.y0,
                width: line.bbox.x1 - line.bbox.x0, height: line.bbox.y1 - line.bbox.y0
            }, width, height);
        }
        return targets;
    }
    function textGlyphBounds(object) {
        const canvas = object.toCanvasElement();
        const ctx = canvas.getContext('2d'), image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < image.data.length; i += 4) image.data[i] = 0;
        ctx.putImageData(image, 0, 0);
        return { canvas, bounds: inkBounds(canvas) };
    }
    // Measure the original glyphs instead of trusting the OCR box, which often includes
    // padding or clips ascenders/descenders. The replacement text and mask are then placed
    // on the real ink, so the edit sits exactly where the original word was.
    function textInkBounds(source, target, colors) {
        const bounds = cropBounds({
            x: target.x - 2, y: target.y - 2, width: target.width + 4,
            height: target.height + 4
        }, source.width, source.height);
        const patch = canvasOf(bounds.width, bounds.height), ctx = patch.getContext('2d');
        ctx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
        const image = ctx.getImageData(0, 0, bounds.width, bounds.height);
        const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
        const paper = rgb(colors.paper), ink = rgb(colors.fill), vector = ink.map((value, i) => value - paper[i]);
        const magnitude = vector.reduce((sum, value) => sum + value * value, 0);
        if (!magnitude) return { x: target.x, y: target.y, width: target.width, height: target.height };
        for (let index = 0; index < image.data.length; index += 4) {
            const amount = Math.max(0, Math.min(1, vector.reduce((sum, value, c) =>
                sum + (image.data[index + c] - paper[c]) * value, 0) / magnitude));
            image.data[index] = image.data[index + 1] = image.data[index + 2] = 255 * (1 - amount);
            image.data[index + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
        try {
            const found = inkBounds(patch);
            return { x: bounds.x + found.x, y: bounds.y + found.y, width: found.width, height: found.height };
        } catch { return { x: target.x, y: target.y, width: target.width, height: target.height }; }
    }
    // Estimate the original baseline from the line's ink. The baseline is the row where most
    // letters end; the 70th percentile ignores the few descender columns (g, p, q, y). Aligning
    // to this row keeps a replacement on the same line even when the new word has no descenders,
    // which an ink-bottom anchor cannot do.
    function textBaseline(source, target, colors) {
        const box = target.matchBox || target;
        const bounds = cropBounds({
            x: box.x - 2, y: box.y - 2, width: box.width + 4,
            height: box.height + 4
        }, source.width, source.height);
        const patch = canvasOf(bounds.width, bounds.height), ctx = patch.getContext('2d');
        ctx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
        const image = ctx.getImageData(0, 0, bounds.width, bounds.height);
        const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
        const paper = rgb(colors.paper), ink = rgb(colors.fill), vector = ink.map((value, i) => value - paper[i]);
        const magnitude = vector.reduce((sum, value) => sum + value * value, 0);
        if (!magnitude) return box.y + box.height;
        const bottoms = [];
        for (let x = 0; x < bounds.width; x++) {
            let bottom = -1;
            for (let y = bounds.height - 1; y >= 0; y--) {
                const index = (y * bounds.width + x) * 4;
                const amount = Math.max(0, Math.min(1, vector.reduce((sum, value, c) =>
                    sum + (image.data[index + c] - paper[c]) * value, 0) / magnitude));
                if (amount > .5) { bottom = y; break; }
            }
            if (bottom >= 0) bottoms.push(bottom);
        }
        if (!bottoms.length) return box.y + box.height;
        bottoms.sort((a, b) => a - b);
        const row = bottoms[Math.min(bottoms.length - 1, Math.floor(bottoms.length * .7))];
        return bounds.y + row + .5;
    }
    // Fit the editable layer to the original word. Height is baked into the font size and
    // width into letter spacing, so glyphs stay crisp. If letter spacing cannot bridge the
    // gap, condense horizontally only to a readable limit and shrink the font for the rest.
    const MIN_TEXT_SCALE = .6;
    function textBaselinePoint(object) {
        return fabric.util.transformPoint(new fabric.Point(
            object._getLeftOffset(),
            object._getTopOffset() + object.getHeightOfLine(0) / object.lineHeight * (1 - object._fontSizeFraction)
        ), object.calcTransformMatrix());
    }
    function anchorTextBaseline(object, baselineY) {
        const point = textBaselinePoint(object);
        object.set('top', object.top + baselineY - point.y);
        object.setCoords();
    }
    // Horizontal fit used both at creation and while typing. Scaling is capped so letters never
    // collapse into each other; anything wider than the cap is reduced in font size instead.
    function fitTextWidth(object, maxWidth, measured = textGlyphBounds(object)) {
        object.set({ scaleX: 1, scaleY: 1 });
        if (measured.bounds.width <= maxWidth) return measured;

        // 1. try letter spacing first — keeps font size exact
        const originalCharSpacing = object.charSpacing || 0;
        let lo = -80, hi = 300, best = originalCharSpacing;
        for (let i = 0; i < 8; i++) {
            const mid = (lo + hi) / 2;
            object.set('charSpacing', mid);
            const w = textGlyphBounds(object).bounds.width;
            if (w <= maxWidth) { best = mid; lo = mid; } else hi = mid;
        }
        object.set('charSpacing', best);
        measured = textGlyphBounds(object);
        if (measured.bounds.width <= maxWidth) return measured;

        // 2. only then reduce font size (uniformly, never scaleX)
        object.set({
            charSpacing: originalCharSpacing,
            fontSize: Math.max(1, object.fontSize * maxWidth / measured.bounds.width)
        });
        return textGlyphBounds(object);
    }

    function fitTextToTarget(object, target, baselineY) {
        object.set({ scaleX: 1, scaleY: 1 });
        const first = textGlyphBounds(object);
        if (first.bounds.height > 0) object.set('fontSize', Math.max(1, object.fontSize * target.height / first.bounds.height));
        let measured = textGlyphBounds(object);
        const characters = [...String(object.text)];
        if (characters.length > 1 && measured.bounds.width > 0) {
            const delta = target.width - measured.bounds.width;
            if (Math.abs(delta) > measured.bounds.width * .02) {
                const spacing = (object.charSpacing || 0) + delta / (characters.length - 1) / object.fontSize * 1000;
                object.set('charSpacing', Math.max(-80, Math.min(200, spacing)));
                measured = textGlyphBounds(object);
            }
        }
        // The original word is the same text, so letter spacing normally matches its width.
        // Only condense when the matched font is still materially wider than the source word.
        if (measured.bounds.width > target.width + 1) measured = fitTextWidth(object, target.width, measured);
        object.set({ left: target.x - measured.bounds.x });
        anchorTextBaseline(object, baselineY ?? (target.y + target.height));
        return measured.bounds;
    }
    // Work out how much room a replacement word really has before the next OCR word.
    // Keeping the edited text inside this slot stops it from covering the next word.
    function replacementSlot(target, targets, width) {
        const overlap = (a, b) => Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        const next = (targets || []).filter(item => item && item.id !== target.id &&
            item.x > target.x + target.width * .5 &&
            overlap(target, item) > Math.min(target.height, item.height) * .5)
            .sort((a, b) => a.x - b.x)[0];
        const lineRight = target.matchBox ? target.matchBox.x + target.matchBox.width : width;
        // Leave a real word space before the next word instead of a hairline gap. Without
        // this a longer replacement reads as if it were joined to the following word.
        const gap = Math.max(8, Math.min(24, target.height * .25));
        const maxRight = next ? next.x - gap : lineRight;
        return {
            x: target.x, y: target.y, width: target.width, height: target.height,
            maxWidth: Math.max(target.width, maxRight - target.x)
        };
    }
    function fontProperties(match) {
        if (!match) return {};
        return Object.fromEntries(['fontFamily', 'fontWeight', 'fontStyle', 'fontSize']
            .map(key => [key, match[key]]).filter(([, value]) => value !== undefined && value !== null && value !== ''));
    }
    function imageShortcut(event, inside, pointerInside, editing) {
        if (event.defaultPrevented || event.isComposing || event.altKey) return null;
        const fabricInput = event.target.hasAttribute?.('data-fabric-hiddentextarea') && editing;
        if (!fabricInput && !inside && !pointerInside) return null;
        const input = event.target.closest?.('input,textarea,select,[contenteditable="true"]');
        if (input && !fabricInput) return null;
        const key = event.key.toLowerCase(), command = event.ctrlKey || event.metaKey;
        if (command && (key === 'z' || key === 'y')) return key === 'y' || event.shiftKey ? 'redo' : 'undo';
        if (command && ['a', 'b', 'i', 'u'].includes(key)) return ({ a: 'selectText', b: 'bold', i: 'italic', u: 'underline' })[key];
        if (!command && !input && !editing && ['delete', 'backspace'].includes(key)) return 'delete';
        return null;
    }

    /* ===== LINE-LEVEL REFLOW HELPERS ===== */

    // Cluster OCR words into visual lines.
    function clusterLines(targets) {
        const sorted = [...targets]
            .filter(t => t && t.width > 0 && t.height > 0 && String(t.text || '').trim())
            .sort((a, b) => (a.y + a.height / 2) - (b.y + b.height / 2));
        const lines = [];
        for (const t of sorted) {
            const cy = t.y + t.height / 2;
            let line = lines.find(l => Math.abs(l.cy - cy) < Math.max(4, Math.min(l.height, t.height) * 0.55));
            if (!line) { line = { targets: [], cy, height: t.height }; lines.push(line); }
            line.targets.push(t);
            const n = line.targets.length;
            line.cy = (line.cy * (n - 1) + cy) / n;
            line.height = Math.max(line.height, t.height);
        }
        for (const l of lines) {
            l.targets.sort((a, b) => a.x - b.x);
            l.left = l.targets[0].x;
            l.right = l.targets[l.targets.length - 1].x + l.targets[l.targets.length - 1].width;
            const gaps = [];
            for (let i = 1; i < l.targets.length; i++) gaps.push(l.targets[i].x - (l.targets[i - 1].x + l.targets[i - 1].width));
            gaps.sort((a, b) => a - b);
            l.space = gaps.length ? gaps[gaps.length >> 1] : l.height * 0.28;
        }
        return lines.sort((a, b) => a.cy - b.cy);
    }

    // Median distance between line centres = the line height to use when wrapping.
    function lineHeightOf(lines) {
        const d = [];
        for (let i = 1; i < lines.length; i++) { const g = lines[i].cy - lines[i - 1].cy; if (g > 0) d.push(g); }
        d.sort((a, b) => a - b);
        return d.length ? d[d.length >> 1] : Math.max(16, (lines[0]?.height || 16) * 1.35);
    }

    // Cap-height / x-height ratio of a font — solved once per (family, weight, style).
    const ratioCache = new Map();
    function glyphRatio(family, weight, style, sample) {
        const key = [family, weight, style, sample].join('|');
        if (ratioCache.has(key)) return ratioCache.get(key);
        const S = 200, c = canvasOf(S * 2, S * 2), ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.font = `${style} ${weight} ${S}px "${family}"`;
        ctx.fillStyle = '#000'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(sample, S * 0.5, S * 1.5);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let top = Infinity, bottom = -1;
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
            if (d[(y * c.width + x) * 4] < 128) { if (y < top) top = y; if (y > bottom) bottom = y; }
        }
        const r = bottom >= top ? (bottom - top + 1) / S : 0.72;
        ratioCache.set(key, r);
        return r;
    }

    // Baseline / ascender / descender of the real ink inside a word patch.
    function inkMetrics(source, box, inkColor, paperColor) {
        const b = cropBounds(box, source.width, source.height);
        const patch = canvasOf(b.width, b.height), ctx = patch.getContext('2d');
        ctx.drawImage(source, b.x, b.y, b.width, b.height, 0, 0, b.width, b.height);
        const d = ctx.getImageData(0, 0, b.width, b.height).data;
        const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
        const paper = rgb(paperColor), ink = rgb(inkColor);
        const vec = ink.map((v, i) => v - paper[i]);
        const mag = vec.reduce((s, v) => s + v * v, 0) || 1;
        const W = b.width, H = b.height, tops = [], bottoms = [];
        for (let x = 0; x < W; x++) {
            let top = -1, bot = -1;
            for (let y = 0; y < H; y++) {
                const o = (y * W + x) * 4;
                let a = 0; for (let c = 0; c < 3; c++) a += (d[o + c] - paper[c]) * vec[c];
                if (a / mag > 0.5) { if (top < 0) top = y; bot = y; }
            }
            if (top >= 0) { tops.push(top); bottoms.push(bot); }
        }
        if (!tops.length) return null;
        tops.sort((a, b) => a - b); bottoms.sort((a, b) => a - b);
        const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];
        return {
            baseline: b.y + pct(bottoms, 0.72) + 0.5,
            ascender: b.y + pct(tops, 0.18),
            descender: b.y + pct(bottoms, 0.95)
        };
    }

    // Font size that reproduces the measured cap height exactly.
    function fontSizeFromMetrics(metrics, text, family, weight, style) {
        if (!metrics) return null;
        const hasAscender = /[A-Z0-9bdfhklt]/.test(text);
        const ref = glyphRatio(family, weight, style, hasAscender ? 'H' : 'x');
        const measured = metrics.baseline - metrics.ascender;
        return Math.max(1, measured / (ref || 0.72));
    }

    // Flow layout: walk the line left→right. Wrap when word width would exceed `right`.
    function planLineFlow(line, newTexts, styleOf, opts) {
        const left = opts.left ?? line.left;
        const right = opts.right ?? line.right;
        const space = opts.space ?? line.space ?? 8;
        const lineH = opts.lineHeight ?? line.height * 1.35;
        const baseline0 = opts.baseline;
        const ctx = canvasOf(1, 1).getContext('2d');
        const rows = [];
        let row = { baseline: baseline0, items: [], x: left };
        for (const t of line.targets) {
            const text = newTexts[t.id] ?? t.text;
            const st = styleOf(t);
            let width;
            if (text === t.text && t.width) width = t.width;
            else {
                ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize}px "${st.fontFamily}"`;
                width = ctx.measureText(text).width + (st.charSpacing || 0) / 1000 * st.fontSize * Math.max(0, text.length - 1);
            }
            if (row.items.length && row.x + width > right) {
                rows.push(row);
                row = { baseline: row.baseline + lineH, items: [], x: left };
            }
            row.items.push({ target: t, text, x: row.x, width });
            row.x += width + space;
        }
        rows.push(row);
        return rows;
    }

    // Smoothly-inpainted cover for a whole line. Bilinear edge fill keeps gradients/texture.
    function backgroundPatch(source, box) {
        const b = cropBounds(box, source.width, source.height);
        const src = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
        const W = source.width, H = source.height;
        const at = (x, y) => {
            const i = (Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))) * 4;
            return [src[i], src[i + 1], src[i + 2], src[i + 3]];
        };
        const out = canvasOf(b.width, b.height), octx = out.getContext('2d');
        const img = octx.createImageData(b.width, b.height);
        const BAND = 5;
        const band = (x, y) => {
            const acc = [0, 0, 0, 0]; let n = 0;
            for (let k = 1; k <= BAND; k++) { const p = at(x, y); for (let c = 0; c < 4; c++) acc[c] += p[c]; n++; }
            return acc.map(v => v / n);
        };
        for (let y = 0; y < b.height; y++) {
            const L = band(b.x - 1, b.y + y), R = band(b.x + b.width, b.y + y);
            const T = band(b.x, b.y - 1), Bo = band(b.x, b.y + b.height);
            for (let x = 0; x < b.width; x++) {
                const tx = b.width > 1 ? x / (b.width - 1) : 0.5;
                const ty = b.height > 1 ? y / (b.height - 1) : 0.5;
                const o = (y * b.width + x) * 4;
                for (let c = 0; c < 4; c++) img.data[o + c] = (L[c] * (1 - tx) + R[c] * tx + T[c] * (1 - ty) + Bo[c] * ty) / 2;
            }
        }
        octx.putImageData(img, 0, 0);
        return out;
    }

    // Grow the canvas at `fromY` by `amount`, filled with `fill`.
    function insertVerticalSpace(source, fromY, amount, fill) {
        if (amount <= 0) return source;
        const out = canvasOf(source.width, source.height + amount), ctx = out.getContext('2d');
        ctx.fillStyle = fill || '#ffffff'; ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(source, 0, 0, source.width, fromY, 0, 0, source.width, fromY);
        ctx.drawImage(source, 0, fromY, source.width, source.height - fromY,
            0, fromY + amount, source.width, source.height - fromY);
        return out;
    }

    // Creative presets are plain data so templates can be edited without touching the drawing code.
    const GRID_TEMPLATES = {
        '2x2': { name: '2 x 2 grid', columns: 2, rows: 2, cells: [
            { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] },
        '3x2': { name: '3 x 2 grid', columns: 3, rows: 2, cells: [
            { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] },
        'strip-3': { name: '3 across strip', columns: 3, rows: 1, cells: [
            { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] },
        'hero-left': { name: 'Hero left + 2', columns: 3, rows: 2, cells: [
            { x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 0 }, { x: 2, y: 1 }] },
        'hero-top': { name: 'Hero top + 3', columns: 3, rows: 2, cells: [
            { x: 0, y: 0, w: 3, h: 1 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] },
        'mosaic-5': { name: 'Mosaic 5', columns: 3, rows: 2, cells: [
            { x: 0, y: 0, w: 2, h: 1 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] }
    };
    const WALLPAPER_PRESETS = [
        { label: 'Phone 1080 x 1920', width: 1080, height: 1920 },
        { label: 'Phone 1440 x 2560', width: 1440, height: 2560 },
        { label: 'HD 1920 x 1080', width: 1920, height: 1080 },
        { label: 'QHD 2560 x 1440', width: 2560, height: 1440 },
        { label: '4K 3840 x 2160', width: 3840, height: 2160 },
        { label: 'Tablet 2048 x 2732', width: 2048, height: 2732 }
    ];
    const STICKERS = [
        { id: 'sparkle', label: 'Sparkle' }, { id: 'heart', label: 'Heart' }, { id: 'star', label: 'Star' },
        { id: 'bolt', label: 'Bolt' }, { id: 'flower', label: 'Flower' }, { id: 'ring', label: 'Ring' },
        { id: 'arrow', label: 'Arrow' }, { id: 'speech', label: 'Speech' }
    ];
    // Artboards are plain data so presets can be added without touching the editor.
    const ARTBOARDS = {
        'ig-post': { label: 'Instagram post 1:1', width: 1080, height: 1080 },
        'ig-portrait': { label: 'Instagram portrait 4:5', width: 1080, height: 1350 },
        'ig-story': { label: 'Instagram Story 9:16', width: 1080, height: 1920 },
        'ig-reel': { label: 'Reel cover 9:16', width: 1080, height: 1920 },
        'yt-thumb': { label: 'YouTube thumbnail 16:9', width: 1280, height: 720 },
        'yt-short': { label: 'YouTube Short 9:16', width: 1080, height: 1920 },
        'li-post': { label: 'LinkedIn post', width: 1200, height: 627 },
        'fb-post': { label: 'Facebook post', width: 1200, height: 630 },
        'x-post': { label: 'X / Twitter post', width: 1600, height: 900 },
        'a4': { label: 'A4 print 300 DPI', width: 2480, height: 3508 },
        'letter': { label: 'US Letter 300 DPI', width: 2550, height: 3300 },
        'square-2000': { label: 'Square 2000', width: 2000, height: 2000 }
    };
    // Safe zones are fractions of the canvas. The editor draws them as a translucent
    // overlay so captions stay clear of platform UI.
    const SAFE_ZONES = {
        'ig-story': { label: 'Instagram Story / Reel', areas: [
            { name: 'Top UI', x: 0, y: 0, width: 1, height: .13 },
            { name: 'Bottom UI', x: 0, y: .78, width: 1, height: .22 },
            { name: 'Right actions', x: .85, y: .5, width: .15, height: .35 }
        ] },
        'ig-reel': { label: 'Instagram Reel cover', areas: [
            { name: 'Top UI', x: 0, y: 0, width: 1, height: .13 },
            { name: 'Bottom UI', x: 0, y: .78, width: 1, height: .22 },
            { name: 'Right actions', x: .85, y: .5, width: .15, height: .35 }
        ] },
        'yt-thumb': { label: 'YouTube thumbnail', areas: [
            { name: 'Timestamp', x: .78, y: .86, width: .22, height: .14 },
            { name: 'Top chrome', x: 0, y: 0, width: 1, height: .06 }
        ] },
        'yt-short': { label: 'YouTube Short', areas: [
            { name: 'Top UI', x: 0, y: 0, width: 1, height: .1 },
            { name: 'Bottom UI', x: 0, y: .8, width: 1, height: .2 },
            { name: 'Right actions', x: .86, y: .48, width: .14, height: .34 }
        ] },
        'tiktok': { label: 'TikTok video', areas: [
            { name: 'Top UI', x: 0, y: 0, width: 1, height: .1 },
            { name: 'Bottom UI', x: 0, y: .78, width: 1, height: .22 },
            { name: 'Right actions', x: .84, y: .45, width: .16, height: .37 }
        ] }
    };
    // Story / Reel layouts. Coordinates are fractions of the canvas; text x/y is the
    // centre point, rectangle x/y is the top-left corner.
    const STORY_TEMPLATES = {
        'quote-card': { label: 'Quote card', background: '#101418', useImage: false, items: [
            { type: 'rect', x: .07, y: .1, width: .86, height: .8, fill: '#171f26', radius: 36 },
            { type: 'text', text: '\u201C', x: .5, y: .24, size: .17, fill: '#ff7a1a', align: 'center', font: 'Georgia' },
            { type: 'text', text: 'Your words here', x: .5, y: .47, size: .085, fill: '#ffffff', align: 'center', font: 'Playfair Display', weight: '700', width: .72 },
            { type: 'text', text: '\u2014 YOUR NAME', x: .5, y: .72, size: .032, fill: '#9fb0bb', align: 'center', spacing: 200 }
        ] },
        'image-headline': { label: 'Image + headline', background: '#000000', useImage: true, items: [
            { type: 'rect', x: 0, y: .62, width: 1, height: .38, fill: 'rgba(0,0,0,.55)' },
            { type: 'text', text: 'A STORY WORTH SHARING', x: .5, y: .78, size: .075, fill: '#ffffff', align: 'center', font: 'Anton', weight: 'normal', width: .86 },
            { type: 'text', text: 'SWIPE UP', x: .5, y: .93, size: .032, fill: '#ffe066', align: 'center', spacing: 220 }
        ] },
        'swipe-up': { label: 'Swipe up', background: '#000000', useImage: true, items: [
            { type: 'rect', x: .18, y: .87, width: .64, height: .07, fill: '#ffffff', radius: 999 },
            { type: 'text', text: 'SWIPE UP', x: .5, y: .905, size: .036, fill: '#111111', align: 'center', weight: '700', spacing: 260 }
        ] },
        'countdown': { label: 'Countdown', background: '#1a1030', useImage: false, items: [
            { type: 'text', text: '3', x: .5, y: .46, size: .34, fill: '#ffe066', align: 'center', font: 'Anton', weight: 'normal' },
            { type: 'text', text: 'DAYS TO GO', x: .5, y: .66, size: .04, fill: '#ffffff', align: 'center', spacing: 300 },
            { type: 'text', text: 'DROP ALERT', x: .5, y: .14, size: .05, fill: '#ff7a1a', align: 'center', spacing: 220 }
        ] },
        'poll': { label: 'Poll card', background: '#0d1b1e', useImage: false, items: [
            { type: 'text', text: 'WHICH ONE?', x: .5, y: .2, size: .075, fill: '#ffffff', align: 'center', font: 'Anton', weight: 'normal' },
            { type: 'rect', x: .1, y: .38, width: .8, height: .16, fill: '#4f8ef7', radius: 24 },
            { type: 'text', text: 'OPTION A', x: .5, y: .46, size: .045, fill: '#ffffff', align: 'center', weight: '700', spacing: 120 },
            { type: 'rect', x: .1, y: .6, width: .8, height: .16, fill: '#ff7a1a', radius: 24 },
            { type: 'text', text: 'OPTION B', x: .5, y: .68, size: .045, fill: '#ffffff', align: 'center', weight: '700', spacing: 120 }
        ] }
    };
    const TEXT_PRESETS = {
        neon: { label: 'Neon', fill: '#ffffff', stroke: '#00e5ff', strokeWidth: 2, shadowColor: '#00e5ff', shadowBlur: 30, shadowOffsetX: 0, shadowOffsetY: 0, charSpacing: 40 },
        outline: { label: 'Outlined caption', fill: '#ffffff', stroke: '#111111', strokeWidth: 7, shadowColor: '#000000', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 },
        karaoke: { label: 'Karaoke highlight', fill: '#111111', backgroundColor: '#ffe066', stroke: null, strokeWidth: 0, charSpacing: 20 },
        sticker: { label: 'Sticker text', fill: '#ffe066', stroke: '#111111', strokeWidth: 10, shadowColor: '#000000', shadowBlur: 0, shadowOffsetX: 6, shadowOffsetY: 6, angle: -4 },
        gradient: { label: 'Gradient text', fill: '#ffffff', stroke: null, strokeWidth: 0, shadowColor: '#ff7a1a', shadowBlur: 18, shadowOffsetX: 0, shadowOffsetY: 0 }
    };
    function polygonPoints(sides, radius, rotation = -90) {
        const count = Math.max(3, Math.min(24, Math.round(Number(sides) || 3))), points = [];
        for (let index = 0; index < count; index++) {
            const angle = (rotation + index * 360 / count) * Math.PI / 180;
            points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
        }
        return points;
    }
    function starPoints(spikes, outer, inner) {
        const count = Math.max(3, Math.min(24, Math.round(Number(spikes) || 5))), points = [];
        for (let index = 0; index < count * 2; index++) {
            const radius = index % 2 ? inner : outer, angle = (-90 + index * 180 / count) * Math.PI / 180;
            points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
        }
        return points;
    }
    function clampByte(value) { return Math.max(0, Math.min(255, Math.round(Number(value) || 0))); }
    function hexToRgb(value) {
        let hex = String(value || '').trim().replace(/^#/, '');
        if (hex.length === 3 || hex.length === 4) hex = hex.split('').map(character => character + character).join('');
        if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return null;
        return {
            r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16),
            a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
        };
    }
    function rgbToHex(r, g, b) {
        return '#' + [r, g, b].map(value => clampByte(value).toString(16).padStart(2, '0')).join('');
    }
    function rgbToHsl(r, g, b) {
        r = clampByte(r) / 255; g = clampByte(g) / 255; b = clampByte(b) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
        let h = 0;
        if (delta) {
            if (max === r) h = ((g - b) / delta) % 6;
            else if (max === g) h = (b - r) / delta + 2;
            else h = (r - g) / delta + 4;
            h *= 60; if (h < 0) h += 360;
        }
        const l = (max + min) / 2;
        return { h: Math.round(h), s: Math.round((delta ? delta / (1 - Math.abs(2 * l - 1)) : 0) * 100), l: Math.round(l * 100) };
    }
    function hslToRgb(h, s, l) {
        h = ((Number(h) || 0) % 360 + 360) % 360; s = Math.max(0, Math.min(100, Number(s) || 0)) / 100; l = Math.max(0, Math.min(100, Number(l) || 0)) / 100;
        const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
        const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        return { r: clampByte((r + m) * 255), g: clampByte((g + m) * 255), b: clampByte((b + m) * 255) };
    }
    function parseColor(value) {
        if (Array.isArray(value)) return { r: clampByte(value[0]), g: clampByte(value[1]), b: clampByte(value[2]), a: value.length > 3 ? Math.max(0, Math.min(1, Number(value[3]))) : 1 };
        const text = String(value || '').trim();
        const hex = hexToRgb(text);
        if (hex) return hex;
        let match = text.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
        if (match) return { r: clampByte(match[1]), g: clampByte(match[2]), b: clampByte(match[3]), a: match[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(match[4]))) };
        match = text.match(/^hsla?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
        if (match) return { ...hslToRgb(match[1], match[2], match[3]), a: match[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(match[4]))) };
        return null;
    }
    function relativeLuminance(value) {
        const color = parseColor(value);
        if (!color) return 0;
        const channel = number => { const v = number / 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
        return .2126 * channel(color.r) + .7152 * channel(color.g) + .0722 * channel(color.b);
    }
    function contrastRatio(a, b) {
        const first = relativeLuminance(a), second = relativeLuminance(b);
        return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
    }
    function paletteFromPixels(data, count = 6) {
        const buckets = new Map();
        for (let index = 0; index < data.length; index += 4) {
            if (data[index + 3] < 32) continue;
            const r = data[index], g = data[index + 1], b = data[index + 2];
            const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
            let bucket = buckets.get(key);
            if (!bucket) buckets.set(key, bucket = { count: 0, r: 0, g: 0, b: 0 });
            bucket.count++; bucket.r += r; bucket.g += g; bucket.b += b;
        }
        const sorted = [...buckets.values()].sort((a, b) => b.count - a.count);
        const picked = [];
        for (const bucket of sorted) {
            const r = bucket.r / bucket.count, g = bucket.g / bucket.count, b = bucket.b / bucket.count;
            if (picked.some(item => Math.abs(item.r - r) + Math.abs(item.g - g) + Math.abs(item.b - b) < 70)) continue;
            picked.push({ r, g, b });
            if (picked.length >= Math.max(1, Math.min(24, count))) break;
        }
        return picked.map(item => rgbToHex(item.r, item.g, item.b));
    }
    function alignRects(rects, mode, bounds) {
        const width = Number(bounds?.width) || 0, height = Number(bounds?.height) || 0, out = {};
        for (const rect of rects) {
            let left = Number(rect.left) || 0, top = Number(rect.top) || 0;
            if (mode === 'left') left = 0;
            else if (mode === 'hcenter') left = (width - rect.width) / 2;
            else if (mode === 'right') left = width - rect.width;
            else if (mode === 'top') top = 0;
            else if (mode === 'vcenter') top = (height - rect.height) / 2;
            else if (mode === 'bottom') top = height - rect.height;
            out[rect.id] = { left, top };
        }
        return out;
    }
    function distributeRects(rects, axis, bounds) {
        const horizontal = axis !== 'vertical', sorted = [...rects].sort((a, b) => horizontal ? a.left - b.left : a.top - b.top);
        if (sorted.length < 3) return {};
        const first = sorted[0], last = sorted[sorted.length - 1];
        const total = horizontal ? last.left + last.width - first.left : last.top + last.height - first.top;
        const used = sorted.reduce((sum, rect) => sum + (horizontal ? rect.width : rect.height), 0);
        const gap = (total - used) / (sorted.length - 1), out = {};
        let cursor = horizontal ? first.left : first.top;
        for (const rect of sorted) {
            out[rect.id] = horizontal ? { left: cursor, top: rect.top } : { left: rect.left, top: cursor };
            cursor += (horizontal ? rect.width : rect.height) + gap;
        }
        return out;
    }
    function arcTextLayout(text, radius, spread = 180, startAngle = -90) {
        const characters = [...String(text || '')];
        if (!characters.length) return [];
        const step = characters.length > 1 ? spread / (characters.length - 1) : 0;
        return characters.map((character, index) => {
            const angle = startAngle - spread / 2 + step * index, radians = angle * Math.PI / 180;
            return { character, angle, x: Math.cos(radians) * radius, y: Math.sin(radians) * radius, rotation: angle + 90 };
        });
    }
    function encodePreset(value) { return encodeURIComponent(JSON.stringify(value)); }
    function decodePreset(code) {
        try {
            const text = String(code || '').trim();
            // Accept a raw code, a "#image-preset=..." hash, or a full share link.
            const hash = text.includes('#') ? text.slice(text.indexOf('#') + 1) : text;
            const value = hash.startsWith('image-preset=') ? hash.slice('image-preset='.length) : hash;
            return JSON.parse(decodeURIComponent(value));
        } catch { return null; }
    }
    function artboardFor(id) {
        const artboard = ARTBOARDS[id];
        if (!artboard) throw new Error('Choose a known artboard preset.');
        return artboard;
    }
    function safeZoneFor(id) { return SAFE_ZONES[id] || null; }
    function seededRandom(seed) {
        let value = (Number(seed) || 1) >>> 0;
        return function random() {
            value += 0x6D2B79F5;
            let t = value;
            t = Math.imul(t ^ t >>> 15, t | 1);
            t ^= t + Math.imul(t ^ t >>> 7, t | 61);
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }
    function copyCanvas(source) {
        const target = canvasOf(source.width, source.height);
        target.getContext('2d').drawImage(source, 0, 0);
        return target;
    }
    // Procedural monochrome grain. It is deterministic for a given seed so the same
    // setting produces the same frame instead of shimmering between redraws.
    function filmGrain(source, amount = 18, seed = 7) {
        const target = copyCanvas(source), ctx = target.getContext('2d');
        const strength = clampNumber(amount, 0, 100, 0) / 100;
        if (!strength) return target;
        const image = ctx.getImageData(0, 0, source.width, source.height), data = image.data;
        const random = seededRandom(seed);
        for (let i = 0; i < data.length; i += 4) {
            if (!data[i + 3]) continue;
            const noise = (random() - .5) * 255 * strength;
            data[i] = clamp255(data[i] + noise);
            data[i + 1] = clamp255(data[i + 1] + noise);
            data[i + 2] = clamp255(data[i + 2] + noise);
        }
        ctx.putImageData(image, 0, 0);
        return target;
    }
    function lightLeaks(source, amount = 35, seed = 11) {
        const strength = clampNumber(amount, 0, 100, 0) / 100;
        const target = copyCanvas(source);
        if (!strength) return target;
        const overlay = canvasOf(source.width, source.height), ctx = overlay.getContext('2d');
        const random = seededRandom(seed), palette = [[255, 92, 28], [255, 176, 48], [255, 40, 110], [90, 170, 255]];
        for (let index = 0; index < 3; index++) {
            const x = random() * source.width, y = random() * source.height;
            const radius = Math.max(source.width, source.height) * (.35 + random() * .55);
            const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
            const [r, g, b] = palette[index % palette.length];
            gradient.addColorStop(0, `rgba(${r},${g},${b},.55)`);
            gradient.addColorStop(.55, `rgba(${r},${g},${b},.16)`);
            gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
            ctx.fillStyle = gradient; ctx.fillRect(0, 0, source.width, source.height);
        }
        // Keep the leak inside the photo's own alpha, not in transparent corners.
        ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(source, 0, 0);
        const out = target.getContext('2d');
        out.globalCompositeOperation = 'screen'; out.globalAlpha = strength;
        out.drawImage(overlay, 0, 0);
        out.globalAlpha = 1; out.globalCompositeOperation = 'source-over';
        return target;
    }
    function channelCanvas(source, color) {
        const canvas = copyCanvas(source), ctx = canvas.getContext('2d');
        ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = color;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        return canvas;
    }
    function glitchShift(source, amount = 40, seed = 5) {
        const strength = clampNumber(amount, 0, 100, 0) / 100;
        const target = copyCanvas(source), ctx = target.getContext('2d');
        if (!strength) return target;
        const random = seededRandom(seed), slices = Math.max(6, Math.round(source.height / 30));
        for (let index = 0; index < slices; index++) {
            const y = Math.floor(random() * source.height), height = Math.max(2, Math.floor(random() * source.height * .07));
            const shift = Math.round((random() - .5) * source.width * .12 * strength);
            if (!shift) continue;
            const piece = canvasOf(source.width, height);
            piece.getContext('2d').drawImage(target, 0, y, source.width, height, 0, 0, source.width, height);
            ctx.clearRect(0, y, source.width, height); ctx.drawImage(piece, shift, y);
        }
        return target;
    }
    function chromaticAberration(source, offset = 6, scanlines = 0, glitch = 0, seed = 5) {
        const shift = Math.round(clampNumber(offset, 0, 80, 0));
        const base = clampNumber(glitch, 0, 100, 0) > 0 ? glitchShift(source, glitch, seed) : source;
        const target = canvasOf(source.width, source.height), ctx = target.getContext('2d');
        const red = channelCanvas(base, '#ff0000'), green = channelCanvas(base, '#00ff00'), blue = channelCanvas(base, '#0000ff');
        ctx.drawImage(green, 0, 0);
        ctx.globalCompositeOperation = 'screen';
        ctx.drawImage(red, shift, 0); ctx.drawImage(blue, -shift, 0);
        ctx.globalCompositeOperation = 'source-over';
        const scan = clampNumber(scanlines, 0, 100, 0) / 100;
        if (scan > 0) {
            ctx.fillStyle = `rgba(0,0,0,${scan * .55})`;
            for (let y = 0; y < source.height; y += 3) ctx.fillRect(0, y, source.width, 1);
        }
        // Restore the original alpha so transparent images stay transparent.
        ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(source, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        return target;
    }
    function halftone(source, size = 6) {
        const cell = Math.max(2, Math.round(clampNumber(size, 2, 80, 6)));
        const target = canvasOf(source.width, source.height), ctx = target.getContext('2d');
        const data = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
        for (let y = 0; y < source.height; y += cell) for (let x = 0; x < source.width; x += cell) {
            let r = 0, g = 0, b = 0, a = 0, count = 0;
            for (let py = y; py < Math.min(source.height, y + cell); py++) for (let px = x; px < Math.min(source.width, x + cell); px++) {
                const index = (py * source.width + px) * 4;
                r += data[index]; g += data[index + 1]; b += data[index + 2]; a += data[index + 3]; count++;
            }
            if (!count || a / count < 8) continue;
            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / (count * 255);
            const radius = cell * .5 * Math.sqrt(1 - lum) * .95;
            if (radius < .35) continue;
            ctx.beginPath(); ctx.arc(x + cell / 2, y + cell / 2, radius, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${Math.round(r / count)},${Math.round(g / count)},${Math.round(b / count)},${(a / count / 255).toFixed(3)})`;
            ctx.fill();
        }
        return target;
    }
    function mosaic(source, block = 12) {
        const size = Math.max(2, Math.round(clampNumber(block, 2, 200, 12)));
        const target = canvasOf(source.width, source.height), ctx = target.getContext('2d');
        const data = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
        for (let y = 0; y < source.height; y += size) for (let x = 0; x < source.width; x += size) {
            let r = 0, g = 0, b = 0, a = 0, count = 0;
            for (let py = y; py < Math.min(source.height, y + size); py++) for (let px = x; px < Math.min(source.width, x + size); px++) {
                const index = (py * source.width + px) * 4;
                r += data[index]; g += data[index + 1]; b += data[index + 2]; a += data[index + 3]; count++;
            }
            if (!count) continue;
            ctx.fillStyle = `rgba(${Math.round(r / count)},${Math.round(g / count)},${Math.round(b / count)},${(a / count / 255).toFixed(3)})`;
            ctx.fillRect(x, y, Math.min(size, source.width - x), Math.min(size, source.height - y));
        }
        return target;
    }
    function pixelate(source, block = 8) {
        const size = Math.max(2, Math.round(clampNumber(block, 2, 200, 8)));
        const small = canvasOf(Math.max(1, Math.ceil(source.width / size)), Math.max(1, Math.ceil(source.height / size)));
        const smallCtx = small.getContext('2d'); smallCtx.imageSmoothingEnabled = true; smallCtx.drawImage(source, 0, 0, small.width, small.height);
        const target = canvasOf(source.width, source.height), ctx = target.getContext('2d');
        ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, target.width, target.height);
        return target;
    }
    function dustAndScratches(source, amount = 20, seed = 5) {
        const strength = clampNumber(amount, 0, 100, 0) / 100;
        const target = copyCanvas(source);
        if (!strength) return target;
        const overlay = canvasOf(source.width, source.height), ctx = overlay.getContext('2d');
        const random = seededRandom(seed), area = source.width * source.height;
        const specks = Math.round(area / 9000 * strength);
        for (let index = 0; index < specks; index++) {
            const x = random() * source.width, y = random() * source.height, radius = .4 + random() * 2.2;
            ctx.fillStyle = random() > .35 ? `rgba(255,255,255,${(.12 + random() * .35).toFixed(3)})`
                : `rgba(0,0,0,${(.08 + random() * .22).toFixed(3)})`;
            ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
        }
        const scratches = Math.max(3, Math.round(8 * strength));
        for (let index = 0; index < scratches; index++) {
            const x = random() * source.width, y = random() * source.height * .7;
            ctx.strokeStyle = `rgba(255,255,255,${(.06 + random() * .16).toFixed(3)})`;
            ctx.lineWidth = .5 + random() * 1.2;
            ctx.beginPath(); ctx.moveTo(x, y);
            ctx.lineTo(x + (random() - .5) * 18, y + source.height * (.08 + random() * .38));
            ctx.stroke();
        }
        ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(source, 0, 0);
        target.getContext('2d').drawImage(overlay, 0, 0);
        return target;
    }
    // Soft brush mask: white alpha is the area that receives the Gaussian blur.
    function applyMaskedBlur(source, mask, radius = 12) {
        const width = source.width, height = source.height;
        const target = copyCanvas(source), ctx = target.getContext('2d');
        const image = ctx.getImageData(0, 0, width, height), data = image.data;
        const blurred = blurPixels({ width, height, data: new Uint8ClampedArray(data) }, clampNumber(radius, 1, 80, 12), null).data;
        const maskData = mask.getContext('2d').getImageData(0, 0, width, height).data;
        for (let i = 0; i < data.length; i += 4) {
            const weight = maskData[i + 3] / 255;
            if (!weight) continue;
            for (let channel = 0; channel < 3; channel++) data[i + channel] = data[i + channel] + (blurred[i + channel] - data[i + channel]) * weight;
        }
        ctx.putImageData(image, 0, 0);
        return target;
    }
    function roundRectPath(ctx, x, y, width, height, radius) {
        const r = Math.max(0, Math.min(radius || 0, width / 2, height / 2));
        ctx.beginPath();
        if (ctx.roundRect) { ctx.roundRect(x, y, width, height, r); return; }
        ctx.moveTo(x + r, y); ctx.lineTo(x + width - r, y); ctx.quadraticCurveTo(x + width, y, x + width, y + r);
        ctx.lineTo(x + width, y + height - r); ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
        ctx.lineTo(x + r, y + height); ctx.quadraticCurveTo(x, y + height, x, y + height - r);
        ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    }
    function polaroidFrame(source, caption = '', color = '#ffffff') {
        const border = Math.max(6, Math.round(Math.min(source.width, source.height) * .035));
        const bottom = Math.max(border * 3, Math.round(source.height * .14));
        const target = canvasOf(source.width + border * 2, source.height + border + bottom), ctx = target.getContext('2d');
        ctx.fillStyle = color; ctx.fillRect(0, 0, target.width, target.height); ctx.drawImage(source, border, border);
        if (String(caption).trim()) {
            const fontSize = Math.max(10, Math.round(source.width * .045));
            ctx.fillStyle = '#3a3a3a'; ctx.font = `${fontSize}px "Roboto Condensed", Arial, sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(String(caption).trim(), target.width / 2, source.height + border + bottom / 2, target.width - border * 2);
        }
        return target;
    }
    function filmStripFrame(source) {
        const bar = Math.max(12, Math.round(Math.min(source.width, source.height) * .09));
        const target = canvasOf(source.width, source.height + bar * 2), ctx = target.getContext('2d');
        ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, target.width, target.height); ctx.drawImage(source, 0, bar);
        const holes = Math.max(6, Math.floor(source.width / (bar * 1.8))), holeWidth = bar * .42, holeHeight = bar * .46;
        ctx.fillStyle = 'rgba(255,255,255,.88)';
        for (let index = 0; index < holes; index++) {
            const x = (index + .5) * target.width / holes - holeWidth / 2;
            roundRectPath(ctx, x, bar * .27, holeWidth, holeHeight, holeHeight * .3); ctx.fill();
            roundRectPath(ctx, x, bar + source.height + bar * .27, holeWidth, holeHeight, holeHeight * .3); ctx.fill();
        }
        return target;
    }
    function phoneFrame(source) {
        const pad = Math.max(16, Math.round(Math.min(source.width, source.height) * .055));
        const target = canvasOf(source.width + pad * 2, source.height + pad * 2), ctx = target.getContext('2d');
        ctx.fillStyle = '#111417'; roundRectPath(ctx, 0, 0, target.width, target.height, pad * 2.2); ctx.fill();
        ctx.save(); roundRectPath(ctx, pad, pad, source.width, source.height, Math.max(3, pad * 1.15)); ctx.clip();
        ctx.drawImage(source, pad, pad); ctx.restore();
        const notchWidth = Math.min(source.width * .34, pad * 4.2), notchHeight = pad * .55;
        ctx.fillStyle = '#111417';
        roundRectPath(ctx, target.width / 2 - notchWidth / 2, pad + pad * .16, notchWidth, notchHeight, notchHeight / 2); ctx.fill();
        ctx.fillStyle = '#30383e';
        roundRectPath(ctx, target.width / 2 - pad * .55, pad + pad * .38, pad * 1.1, pad * .12, pad * .06); ctx.fill();
        ctx.fillStyle = '#242b30';
        roundRectPath(ctx, target.width - pad * .18, target.height * .3, pad * .18, target.height * .16, pad * .09); ctx.fill();
        return target;
    }
    function photoboothStrip(source) {
        const pad = Math.max(10, Math.round(source.width * .045)), gap = pad, cells = 4, cellWidth = source.width, cellHeight = source.height;
        const target = canvasOf(cellWidth + pad * 2, pad * 2 + cells * cellHeight + (cells - 1) * gap), ctx = target.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, target.width, target.height);
        for (let index = 0; index < cells; index++) {
            const bounds = aspectCrop(source.width, source.height, cellWidth / cellHeight);
            const area = canvasOf(bounds.width, bounds.height);
            area.getContext('2d').drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
            ctx.drawImage(area, pad, pad + index * (cellHeight + gap), cellWidth, cellHeight);
        }
        return target;
    }
    // Grid templates use unit cells; gap is both the outer margin and the space between cells.
    function gridLayout(templateId, cellWidth, cellHeight, gap = 16) {
        const template = typeof templateId === 'string' ? GRID_TEMPLATES[templateId] : templateId;
        if (!template || !Array.isArray(template.cells)) throw new Error('Choose a known grid template.');
        dimensions(cellWidth, cellHeight);
        const space = Math.round(clampNumber(gap, 0, 500, 16));
        const cells = template.cells.map(cell => ({
            x: space + cell.x * (cellWidth + space),
            y: space + cell.y * (cellHeight + space),
            width: (cell.w || 1) * cellWidth + ((cell.w || 1) - 1) * space,
            height: (cell.h || 1) * cellHeight + ((cell.h || 1) - 1) * space
        }));
        return {
            width: template.columns * cellWidth + (template.columns + 1) * space,
            height: template.rows * cellHeight + (template.rows + 1) * space,
            cells
        };
    }
    function sliceBounds(width, height, count, direction = 'vertical') {
        if (!Number.isInteger(count) || count < 2 || count > 50) throw new Error('Use 2-50 slices.');
        const bounds = [];
        for (let index = 0; index < count; index++) {
            if (direction === 'horizontal') {
                const y = Math.round(index * height / count), bottom = Math.round((index + 1) * height / count);
                bounds.push({ x: 0, y, width, height: Math.max(1, bottom - y) });
            } else {
                const x = Math.round(index * width / count), right = Math.round((index + 1) * width / count);
                bounds.push({ x, y: 0, width: Math.max(1, right - x), height });
            }
        }
        return bounds;
    }
    function stickerSvg(kind, color = '#202930') {
        const fill = /^#[0-9a-f]{3,8}$/i.test(String(color)) ? color : '#202930';
        const shapes = {
            sparkle: `<path d="M50 0 L61 38 L100 50 L61 62 L50 100 L39 62 L0 50 L39 38 Z"/>`,
            heart: `<path d="M50 92 C12 62 0 42 0 26 C0 9 14 0 28 0 C39 0 46 6 50 15 C54 6 61 0 72 0 C86 0 100 9 100 26 C100 42 88 62 50 92 Z"/>`,
            star: `<polygon points="50,2 61,38 99,38 68,60 79,97 50,75 21,97 32,60 1,38 39,38"/>`,
            bolt: `<polygon points="56,0 15,56 45,56 36,100 86,40 52,40"/>`,
            flower: `<g><circle cx="50" cy="20" r="18"/><circle cx="78" cy="40" r="18"/><circle cx="68" cy="74" r="18"/><circle cx="32" cy="74" r="18"/><circle cx="22" cy="40" r="18"/><circle cx="50" cy="50" r="13" fill="#ffffff"/></g>`,
            ring: `<circle cx="50" cy="50" r="37" fill="none" stroke="${fill}" stroke-width="12"/>`,
            arrow: `<path d="M4 40 H58 V12 L98 50 L58 88 V60 H4 Z"/>`,
            speech: `<path d="M8 8 H92 Q100 8 100 18 V66 Q100 76 90 76 H42 L20 96 V76 H10 Q0 76 0 66 V18 Q0 8 8 8 Z"/>`
        };
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="${fill}">${shapes[kind] || shapes.sparkle}</g></svg>`;
    }

    window.DailyImageTools = {
        imageBlob, dimensions, placement, cropBounds, aspectCrop, rotationSize, crc32, densityBytes, compress, autoCompress, blurPixels,
        filmGrain, lightLeaks, chromaticAberration, glitchShift, halftone, mosaic, pixelate, dustAndScratches, applyMaskedBlur,
        polaroidFrame, filmStripFrame, phoneFrame, photoboothStrip, gridLayout, sliceBounds, stickerSvg, GRID_TEMPLATES, WALLPAPER_PRESETS, STICKERS,
        ARTBOARDS, SAFE_ZONES, STORY_TEMPLATES, TEXT_PRESETS, artboardFor, safeZoneFor,
        hexToRgb, rgbToHex, rgbToHsl, hslToRgb, parseColor, relativeLuminance, contrastRatio, paletteFromPixels,
        alignRects, distributeRects, arcTextLayout, encodePreset, decodePreset, polygonPoints, starPoints,
        matchRasterFont, rankRasterFonts, identifyFont, fontMatchConfidence, reliableFontMatch, lineMatches, fontProperties, fitTextToTarget, replacementSlot, textInkBounds, textBaseline, fontAvailable,
        loadGoogleFont, installedFonts, GOOGLE_FONTS, enhancePixels, applyColorAdjustments, FILTER_PRESETS, FILTER_CHOICES, stepValue, layerSnapshot, ocrTargets, imageShortcut,
        clusterLines, lineHeightOf, inkMetrics, fontSizeFromMetrics, planLineFlow, backgroundPatch, insertVerticalSpace
    };

    window.DailyImageEditor = function ImageEditor({ Panel, Icon, onClose }) {
        const { createElement: h, useState, useRef, useEffect } = React;
        const PillSelect = window.PillSelect || function (props) {
            return h('select', {
                className: 'fselect', value: props.value, disabled: props.disabled,
                'aria-label': props.ariaLabel, style: props.style,
                onChange: event => props.onChange(event.target.value)
            }, (props.options || []).map(option => h('option', { key: String(option.value), value: option.value, disabled: option.disabled }, option.label)));
        };
        const [ready, setReady] = useState(false), [busy, setBusy] = useState('Loading editor...');
        const [error, setError] = useState(''), [note, setNote] = useState('');
        const [items, setItems] = useState([]), [active, setActive] = useState(null), [tab, setTab] = useState('geometry'), [inspectorOpen, setInspectorOpen] = useState(false);
        useEffect(() => {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'image') return;
                if (['geometry', 'adjust', 'background', 'annotate', 'effects', 'layout', 'design', 'layers', 'creator', 'collage', 'export'].includes(detail.tab)) setTab(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return () => window.removeEventListener('daily:open-subfeature', onSubfeature);
        }, []);
        const [size, setSize] = useState({ width: 1, height: 1 }), [zoom, setZoom] = useState(1), [revision, setRevision] = useState(0);
        const [crop, setCrop] = useState(null), [ratio, setRatio] = useState('free');
        const [textTargets, setTextTargets] = useState([]), [editSource, setEditSource] = useState(false), [manualText, setManualText] = useState(null);
        const [theme, setTheme] = useState(() => typeof document !== 'undefined' && document.body.classList.contains('light') ? 'white' : 'black');
        useEffect(() => {
            const syncTheme = () => setTheme(document.body.classList.contains('light') ? 'white' : 'black');
            syncTheme();
            const observer = new MutationObserver(syncTheme);
            observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            return () => observer.disconnect();
        }, []);
        const [regionMode, setRegionMode] = useState(null), [customFonts, setCustomFonts] = useState([]);
        const [pendingFont, setPendingFont] = useState(null);
        const [compareOriginal, setCompareOriginal] = useState(false);
        const [brushMode, setBrushMode] = useState(false);
        const [swatches, setSwatches] = useState(() => {
            try {
                const saved = JSON.parse(localStorage.getItem('image-editor-swatches') || '[]');
                return Array.isArray(saved) && saved.length ? saved : ['#202930', '#ffffff', '#4f8ef7', '#ff7a1a', '#ffe066', '#19c37d', '#ef476f', '#8b5cf6'];
            } catch { return ['#202930', '#ffffff', '#4f8ef7', '#ff7a1a', '#ffe066', '#19c37d', '#ef476f', '#8b5cf6']; }
        });
        const [brand, setBrand] = useState(() => {
            const fallback = { name: 'My brand', colors: ['#202930', '#4f8ef7', '#ff7a1a'], fonts: ['Inter', 'Anton'], logo: '' };
            try { return { ...fallback, ...(JSON.parse(localStorage.getItem('image-editor-brand') || 'null') || {}) }; }
            catch { return fallback; }
        });
        const [guides, setGuides] = useState({ x: [], y: [] });
        const [snapGuide, setSnapGuide] = useState({ x: null, y: null });
        const [showGrid, setShowGrid] = useState(false);
        const [showRulers, setShowRulers] = useState(false);
        const [snap, setSnap] = useState(true);
        const [videoName, setVideoName] = useState('');
        const [videoDuration, setVideoDuration] = useState(0);
        const [videoTime, setVideoTime] = useState(0);
        const [presetLink, setPresetLink] = useState('');
        const [presetQr, setPresetQr] = useState('');
        const [autoSavedAt, setAutoSavedAt] = useState('');
        const [settings, setSettings] = useState({
            width: 1200, height: 800, fit: 'contain', dpi: 300, angle: 90,
            ...ADJUSTMENTS,
            background: '#ffffff', transparent: true, text: '', fontSize: 48, fontFamily: 'Arial', color: '#202930',
            fontWeight: 'normal', fontStyle: 'normal', underline: false, linethrough: false, textAlign: 'left', lineHeight: 1.16, charSpacing: 0,
            opacity: 100, stroke: 4, border: 20, radius: 40, format: 'png', quality: 92,
            limit: '', unit: 'KB', minQuality: 75, allowResize: false, lossless: true, autoSize: true, columns: 2, gap: 16, cellWidth: 600, cellHeight: 600,
            grain: 18, grainSeed: 7, leak: 35, leakSeed: 11, dust: 20, dustSeed: 5,
            glitch: 8, glitchAmount: 35, scanlines: 18, halftone: 6, mosaic: 10, pixelBlock: 8,
            stampText: new Date().toISOString().slice(0, 10).replace(/-/g, ' '), stampSize: 44, stampColor: '#ff7a1a',
            frameCaption: '', memeTop: '', memeBottom: '', memeSize: 72,
            slices: 3, sliceDirection: 'vertical', gridTemplate: '2x2', gridRadius: 12,
            brushSize: 48, sticker: 'sparkle',
            gradientType: 'linear', gradientAngle: 0, gradStart: '#4f8ef7', gradEnd: '#ff7a1a', gradMid: '#ffe066', gradMidOffset: 50, gradStops: 2,
            shadowColor: '#000000', shadowBlur: 18, shadowX: 0, shadowY: 8, shadowOpacity: 40,
            glowColor: '#4f8ef7', glowBlur: 28, effectStroke: 4, blend: 'source-over', layerOpacity: 100, layerName: '',
            clipShape: 'rect', fontSearch: '', arcRadius: 220, arcSpread: 180, highlightWord: 0, highlightColor: '#ffe066',
            colorInput: '#202930', contrastA: '#202930', contrastB: '#ffffff', safeZone: 'ig-story', artboardFit: 'cover',
            watermarkText: '', watermarkOpacity: 60, exportScale: 1, storyTemplate: 'quote-card', overlayKind: 'progress',
            artboard: 'ig-post', showSafeZones: false
        });
        const input = useRef(null), overlayInput = useRef(null), canvasNode = useRef(null), stage = useRef(null);
        const editor = useRef(null), docs = useRef(new Map()), current = useRef(null), lock = useRef(false);
        const restoring = useRef(false), mounted = useRef(true), dirty = useRef(false), panelRef = useRef(null);
        const cropDrag = useRef(null), regionDrag = useRef(null);
        const zoomRef = useRef(1), previewFrame = useRef(null), previewPending = useRef(false);
        const pointerInside = useRef(false), fontInput = useRef(null);
        const compareSnapshot = useRef(null);
        const brushMask = useRef(null), brushPreview = useRef(null), brushDrawing = useRef(false);
        const videoInput = useRef(null), video = useRef(null), logoInput = useRef(null), styleClipboard = useRef(null);
        const autosaveTimer = useRef(null), snapRef = useRef(true), guidesRef = useRef({ x: [], y: [] });
        const penMode = useRef(false), penPoints = useRef([]), eyedropperMode = useRef(false);
        const settingsRef = useRef(settings), commitGroup = useRef(null), lastCommit = useRef(-1);
        settingsRef.current = settings;
        const config = (key, value) => {
            settingsRef.current = { ...settingsRef.current, [key]: value };
            setSettings(previous => ({ ...previous, [key]: value }));
            if (Object.hasOwn(ADJUSTMENTS, key) && doc() && !restoring.current) {
                if (key === 'filter') {
                    const filterName = String(value || 'none');
                    if (!Object.hasOwn(FILTER_PRESETS, filterName)) { setError('Choose a known filter.'); return; }
                    setError('');
                    doc().adjustments = { ...doc().adjustments, filter: filterName };
                    previewPending.current = true; commit(); return;
                }
                const number = Number(value), range = ADJUSTMENT_RANGES[key] || [0, 200], min = range[0], max = range[1];
                if (!Number.isFinite(number) || String(value).trim() === '' || number < min || number > max) {
                    setError('Enter a ' + key + ' value from ' + min + ' to ' + max + '.'); return;
                }
                setError('');
                doc().adjustments = { ...doc().adjustments, [key]: number };
                previewPending.current = true; commit();
            }
        };
        const doc = () => docs.current.get(current.current);
        const run = async (label, action, quiet = false) => {
            if (lock.current) { if (quiet) return action(); return; }
            lock.current = true; setBusy(label); setError('');
            try { flushPreview(); await action(); }
            catch (failure) { if (mounted.current) setError(failure.message || String(failure)); }
            finally { lock.current = false; if (mounted.current) setBusy(''); }
        };
        // Option controls apply themselves. When a change happens while another edit is
        // still running (for example a font finishes loading), retry just after it ends so
        // the two operations never fight over the canvas.
        const autoApply = action => {
            const attempt = () => {
                if (!mounted.current) return;
                if (lock.current) { window.setTimeout(attempt, 24); return; }
                try {
                    const result = action();
                    if (result && typeof result.catch === 'function') result.catch(failure => { if (mounted.current) setError(failure.message || String(failure)); });
                } catch (failure) { if (mounted.current) setError(failure.message || String(failure)); }
            };
            attempt();
        };
        function snapshot() {
            const value = doc();
            if (!value || !editor.current) return;
            return {
                base: value.base, overlay: { objects: editor.current.getObjects().map(layerSnapshot) },
                dpi: value.dpi, adjustments: { ...value.adjustments }, targets: value.targets, blurRegion: value.blurRegion
            };
        }
        function trimHistory() {
            const values = [...docs.current.values()];
            function retainedPixels() {
                const bases = new Set(values.flatMap(value => [value.base, ...value.history.map(state => state.base)]));
                return [...bases].reduce((sum, base) => sum + base.width * base.height, 0);
            }
            while (retainedPixels() > MAX_TOTAL_PIXELS) {
                const candidate = values.find(value => value.index > 0) || values.find(value => value.history.length > 1);
                if (!candidate) break;
                if (candidate.index > 0) { candidate.history.shift(); candidate.index--; }
                else candidate.history.pop();
            }
        }
        function capture() {
            if (restoring.current || lock.current) return;
            commit();
        }
        function commit(group) {
            const value = doc(), state = snapshot();
            if (!state) return;
            const previous = value.history[value.index];
            if (previous && previous.base === state.base && previous.dpi === state.dpi &&
                JSON.stringify(previous.overlay) === JSON.stringify(state.overlay) &&
                JSON.stringify(previous.adjustments) === JSON.stringify(state.adjustments) &&
                JSON.stringify(previous.blurRegion) === JSON.stringify(state.blurRegion) &&
                JSON.stringify(previous.targets) === JSON.stringify(state.targets)) return;
            // Slider drags and quick colour/size tweaks in one option control collapse into a
            // single undo step, so Ctrl+Z always reverts the change the user just made.
            const merge = group && commitGroup.current === group && lastCommit.current === value.index &&
                value.index === value.history.length - 1;
            if (merge) value.history[value.index] = state;
            else {
                value.history = value.history.slice(0, value.index + 1);
                value.history.push(state);
                if (value.history.length > 8) value.history.shift();
                value.index = value.history.length - 1;
                trimHistory();
            }
            commitGroup.current = group || null; lastCommit.current = value.index;
            dirty.current = true; setRevision(previous => previous + 1);
            scheduleAutosave();
        }
        function fitZoom(width, height) {
            const viewport = stage.current;
            return Math.min(1, Math.max(.05, Math.min((viewport.clientWidth - 56) / width, (viewport.clientHeight - 56) / height)));
        }
        function displayZoom(value) {
            zoomRef.current = value; setZoom(value);
            const c = editor.current, valueDoc = doc();
            if (!c || !valueDoc) return;
            c.setDimensions({ width: Math.max(1, Math.round(valueDoc.base.width * value)), height: Math.max(1, Math.round(valueDoc.base.height * value)) });
            c.setViewportTransform([value, 0, 0, value, 0, 0]); c.renderAll();
        }
        function flushPreview() {
            if (previewFrame.current) { cancelAnimationFrame(previewFrame.current); previewFrame.current = null; }
            const value = doc();
            if (!previewPending.current || !value || !editor.current) return;
            const changed = Object.keys(ADJUSTMENTS).some(key => value.adjustments[key] !== ADJUSTMENTS[key]);
            const base = changed ? adjustedCanvas(value.base, value.adjustments, value.blurRegion) : value.base;
            previewPending.current = false;
            editor.current.setBackgroundImage(new fabric.Image(base, { selectable: false, evented: false }), editor.current.renderAll.bind(editor.current));
        }
        // Before/after compare: hold a button to render the untouched base image with no adjustments or layers.
        function setOriginalCompare(show) {
            const c = editor.current, value = doc();
            if (show) {
                if (compareSnapshot.current || !c || !value) return;
                compareSnapshot.current = { visible: c.getObjects().map(object => object.visible !== false) };
                c.getObjects().forEach(object => { object.visible = false; });
                c.setBackgroundImage(new fabric.Image(value.base, { selectable: false, evented: false }), c.renderAll.bind(c));
                setCompareOriginal(true);
            } else {
                if (!compareSnapshot.current) { setCompareOriginal(false); return; }
                const snapshot = compareSnapshot.current; compareSnapshot.current = null;
                if (c) {
                    c.getObjects().forEach((object, index) => { object.visible = snapshot.visible[index]; });
                    previewPending.current = true; flushPreview(); c.renderAll();
                }
                setCompareOriginal(false);
            }
        }
        useEffect(() => {
            if (!previewPending.current) return;
            previewFrame.current = requestAnimationFrame(() => {
                previewFrame.current = null;
                try { flushPreview(); }
                catch (failure) { setError(failure.message); }
            });
            return () => { if (previewFrame.current) cancelAnimationFrame(previewFrame.current); };
        }, [settings.brightness, settings.contrast, settings.saturation, settings.warmth, settings.tint, settings.highlights, settings.shadows, settings.vignette, settings.blur, settings.sharpen, settings.pixel, settings.filter, settings.intensity]);
        useEffect(() => {
            if (!brushMode) return;
            if (!brushMask.current || brushMask.current.width !== size.width || brushMask.current.height !== size.height) {
                brushMask.current = canvasOf(size.width, size.height);
            }
            const preview = brushPreview.current;
            if (preview) { preview.width = size.width; preview.height = size.height; }
        }, [brushMode, size.width, size.height]);
        useEffect(() => { snapRef.current = snap; }, [snap]);
        useEffect(() => { guidesRef.current = guides; }, [guides]);
        async function renderState(state, fit = false) {
            const c = editor.current, value = doc();
            if (!c || !value) return;
            restoring.current = true;
            try {
                value.base = state.base; value.dpi = state.dpi;
                value.adjustments = { ...ADJUSTMENTS, ...state.adjustments }; value.targets = state.targets || [];
                value.blurRegion = state.blurRegion || null;
                await new Promise(resolve => c.loadFromJSON(state.overlay, resolve));
                const changed = Object.keys(ADJUSTMENTS).some(key => value.adjustments[key] !== ADJUSTMENTS[key]);
                const background = new fabric.Image(changed ? adjustedCanvas(state.base, value.adjustments, value.blurRegion) : state.base, { selectable: false, evented: false });
                c.setBackgroundImage(background, c.renderAll.bind(c));
                previewPending.current = false;
                setSettings(previous => ({ ...previous, ...value.adjustments }));
                setTextTargets(value.targets || []); setManualText(null);
                setPendingFont(null);
                setSize({ width: state.base.width, height: state.base.height });
                config('width', state.base.width); config('height', state.base.height); config('dpi', state.dpi);
                displayZoom(fit ? fitZoom(state.base.width, state.base.height) : zoomRef.current);
                setCrop(null); setRegionMode(null); setRevision(previous => previous + 1);
            } finally { restoring.current = false; }
        }
        function scene(value = doc()) {
            const source = value.base, target = canvasOf(source.width, source.height);
            if (value === doc()) {
                const c = editor.current;
                const viewport = c.viewportTransform.slice(), previousWidth = c.width, previousHeight = c.height;
                try {
                    c.setDimensions({ width: source.width, height: source.height });
                    c.setViewportTransform([1, 0, 0, 1, 0, 0]);
                    target.getContext('2d').drawImage(c.toCanvasElement(), 0, 0);
                } finally {
                    c.setDimensions({ width: previousWidth, height: previousHeight }); c.setViewportTransform(viewport); c.renderAll();
                }
            }
            return target;
        }
        async function renderedDoc(value) {
            if (value === doc()) return scene();
            const c = new fabric.StaticCanvas(document.createElement('canvas'), { width: value.base.width, height: value.base.height, enableRetinaScaling: false });
            try {
                await new Promise(resolve => c.loadFromJSON(value.history[value.index].overlay, resolve));
                const changed = Object.keys(ADJUSTMENTS).some(key => value.adjustments[key] !== ADJUSTMENTS[key]);
                c.setBackgroundImage(new fabric.Image(changed ? adjustedCanvas(value.base, value.adjustments, value.blurRegion) : value.base), c.renderAll.bind(c)); c.renderAll();
                return c.toCanvasElement();
            } finally { c.dispose(); }
        }
        async function bake(base, message) {
            doc().targets = [];
            await renderState({ base, overlay: { objects: [] }, dpi: doc().dpi, adjustments: ADJUSTMENTS }, true);
            commit(); setNote(message || 'Applied');
        }
        function addCanvas(base, name) {
            const id = crypto.randomUUID(), thumbnail = canvasOf(90, Math.max(1, Math.round(90 * base.height / base.width)));
            thumbnail.getContext('2d').drawImage(base, 0, 0, thumbnail.width, thumbnail.height);
            const value = {
                id, name, base, dpi: 300, adjustments: { ...ADJUSTMENTS }, targets: [], thumbnail: thumbnail.toDataURL(),
                history: [{ base, overlay: { objects: [] }, dpi: 300, adjustments: { ...ADJUSTMENTS } }], index: 0
            };
            docs.current.set(id, value); trimHistory(); return value;
        }
        async function choose(id) {
            if (doc()) doc().history[doc().index] = snapshot();
            commitGroup.current = null;
            current.current = id; setActive(id);
            await renderState(doc().history[doc().index], true);
        }
        function refreshItems() { setItems([...docs.current.values()].map(value => ({ id: value.id, name: value.name, thumbnail: value.thumbnail }))); }
        async function importFiles(files, asOverlay = false) {
            if (!files.length) return;
            await run('Importing local files...', async () => {
                const imported = [];
                let failure;
                try {
                    for (const file of files) {
                        if (/\.psd$/i.test(file.name)) {
                            if (asOverlay) throw new Error('Use a PNG, JPEG, WebP or HEIC image for an overlay.');
                            await loadScript('agPsd', 'https://cdn.jsdelivr.net/npm/ag-psd@34.2.3/dist/bundle.js');
                            const psd = window.agPsd.readPsd(await file.arrayBuffer(), { useImageData: true });
                            const composite = window.agPsd.getCompositeCanvas ? window.agPsd.getCompositeCanvas(psd) : psd.canvas;
                            const imageData = psd.imageData || composite?.getContext?.('2d')?.getImageData?.(0, 0, psd.width, psd.height);
                            if (!composite && !imageData) throw new Error(file.name + ': could not read the PSD composite.');
                            const base = canvasOf(psd.width, psd.height), ctx = base.getContext('2d');
                            if (composite) ctx.drawImage(composite, 0, 0);
                            else ctx.putImageData(imageData, 0, 0);
                            imported.push(addCanvas(base, file.name.replace(/\.psd$/i, '') + '-psd'));
                        } else if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
                            if (asOverlay) throw new Error('Use a PNG, JPEG, WebP or HEIC image for an overlay.');
                            await loadScript('pdfjsLib', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
                            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                            const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
                            try {
                                for (let number = 1; number <= pdf.numPages; number++) {
                                    const page = await pdf.getPage(number), viewport = page.getViewport({ scale: 2 });
                                    const base = canvasOf(Math.ceil(viewport.width), Math.ceil(viewport.height));
                                    await page.render({ canvasContext: base.getContext('2d'), viewport }).promise;
                                    const value = addCanvas(base, file.name.replace(/\.pdf$/i, '') + '-page-' + number);
                                    value.dpi = 144; value.history[0].dpi = 144; imported.push(value); page.cleanup();
                                }
                            } finally { await pdf.destroy(); }
                        } else {
                            let blob = file;
                            if (/\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/.test(file.type)) {
                                await loadScript('heic2any', 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js');
                                blob = await window.heic2any({ blob: file, toType: 'image/png' });
                                if (Array.isArray(blob)) throw new Error('Multi-frame HEIC is not supported. Export a single photo first.');
                            } else if (!/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name) && !/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type)) {
                                throw new Error(file.name + ': unsupported file. Import PNG, JPEG, WebP, HEIC, GIF, BMP, AVIF or PDF.');
                            }
                            const base = await decode(blob);
                            if (asOverlay) {
                                const object = new fabric.Image(base, { left: 20, top: 20 });
                                object.scaleToWidth(Math.min(base.width, doc().base.width * .5));
                                editor.current.add(object); editor.current.setActiveObject(object); commit();
                            } else imported.push(addCanvas(base, file.name.replace(/\.[^.]+$/, '')));
                        }
                    }
                } catch (error) { failure = error; }
                if (imported.length) { refreshItems(); await choose(imported[0].id); dirty.current = true; }
                if (failure) throw new Error(failure.message + (imported.length ? ' Earlier successful imports are available in the image strip.' : ''));
                setNote(imported.length + ' image' + (imported.length === 1 ? '' : 's') + ' opened');
            });
        }
        useEffect(() => {
            mounted.current = true;
            run('Loading editor...', async () => {
                await loadScript('fabric', 'https://cdnjs.cloudflare.com/ajax/libs/fabric.js/5.3.1/fabric.min.js');
                if (!mounted.current) return;
                // Keep the editor preview at device resolution like the PDF editor. Export still
                // renders at exact image pixels because Fabric disables retina scaling while
                // building the output canvas.
                editor.current = new fabric.Canvas(canvasNode.current, { width: 1, height: 1, enableRetinaScaling: true, preserveObjectStacking: true });
                let growTimer = null;
                for (const event of ['text:changed', 'text:editing:exited']) editor.current.on(event, event => {
                    const object = event.target;
                    if (!object?.lineData) return;
                    clearTimeout(growTimer);
                    growTimer = setTimeout(() => { if (mounted.current) handleStatementGrowth(object); }, 220);
                });
                for (const event of ['object:modified', 'path:created', 'text:changed', 'text:editing:exited']) editor.current.on(event, capture);
                editor.current.on('object:moving', event => smartSnap(event.target));
                editor.current.on('mouse:up', () => setSnapGuide({ x: null, y: null }));
                editor.current.on('mouse:down', event => { penClick(event); sampleColor(event); });
                editor.current.on('mouse:dblclick', () => finishPen());
                for (const event of ['selection:created', 'selection:updated', 'selection:cleared']) editor.current.on(event, () => {
                    const object = editor.current.getActiveObject();
                    if (object?.type === 'i-text') setSettings(previous => ({
                        ...previous, text: object.text, fontFamily: object.fontFamily,
                        fontSize: object.fontSize, color: object.fill, opacity: Math.round(object.opacity * 100),
                        fontWeight: object.fontWeight, fontStyle: object.fontStyle, underline: object.underline, linethrough: object.linethrough,
                        textAlign: object.textAlign, lineHeight: object.lineHeight, charSpacing: object.charSpacing
                    }));
                    if (object && object.type !== 'activeSelection') setSettings(previous => ({
                        ...previous, layerName: layerLabel(object),
                        layerOpacity: Math.round((object.opacity ?? 1) * 100),
                        blend: object.globalCompositeOperation || 'source-over'
                    }));
                    setRevision(previous => previous + 1);
                });
                setReady(true);
            });
            return () => {
                mounted.current = false; if (previewFrame.current) cancelAnimationFrame(previewFrame.current);
                editor.current?.dispose(); editor.current = null; docs.current.clear();
            };
        }, []);
        function close() {
            if (lock.current) { setError('Wait for the current operation to finish before closing.'); return; }
            if (dirty.current && !window.confirm('Discard this image workspace? Download your images first to keep edits.')) return;
            onClose();
        }
        useEffect(() => {
            function pointer(event) { pointerInside.current = !!panelRef.current?.contains(event.target); }
            function unload(event) { if (dirty.current || lock.current) { event.preventDefault(); event.returnValue = ''; } }
            function key(event) {
                if (event.key === 'Escape') {
                    event.preventDefault(); event.stopImmediatePropagation();
                    const object = editor.current?.getActiveObject();
                    if (object?.isEditing) { object.exitEditing(); editor.current.renderAll(); }
                    else if (crop) setCrop(null);
                    else if (editSource) { setEditSource(false); setManualText(null); }
                    else close();
                    return;
                }
                const object = editor.current?.getActiveObject();
                const inside = panelRef.current?.contains(event.target);
                if (inside && !object?.isEditing && !lock.current) {
                    const key = String(event.key || '').toLowerCase();
                    if ((event.ctrlKey || event.metaKey) && key === 'd') {
                        event.preventDefault(); event.stopImmediatePropagation(); duplicateSelection(); return;
                    }
                    if ((event.ctrlKey || event.metaKey) && key === 'g') {
                        event.preventDefault(); event.stopImmediatePropagation();
                        if (event.shiftKey) ungroupSelection(); else groupSelection();
                        return;
                    }
                    if ((event.ctrlKey || event.metaKey) && event.altKey && key === 'c') {
                        event.preventDefault(); event.stopImmediatePropagation(); copyStyle(); return;
                    }
                    if ((event.ctrlKey || event.metaKey) && event.altKey && key === 'v') {
                        event.preventDefault(); event.stopImmediatePropagation(); pasteStyle(); return;
                    }
                    if (object && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
                        event.preventDefault(); event.stopImmediatePropagation();
                        const step = event.shiftKey ? 10 : 1;
                        nudgeSelection(key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0, key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0);
                        return;
                    }
                }
                const action = imageShortcut(event, inside, pointerInside.current, object?.isEditing);
                if (!action || lock.current) return;
                if (['bold', 'italic', 'underline', 'selectText'].includes(action) && object?.type !== 'i-text') return;
                event.preventDefault(); event.stopImmediatePropagation();
                if (action === 'undo' || action === 'redo') undo(action === 'redo' ? 1 : -1);
                else if (action === 'delete') removeSelection();
                else if (action === 'selectText') editSelectedText();
                else toggleTextStyle(action);
            }
            document.addEventListener('pointerdown', pointer, true);
            window.addEventListener('beforeunload', unload); window.addEventListener('keydown', key, true);
            return () => {
                document.removeEventListener('pointerdown', pointer, true);
                window.removeEventListener('beforeunload', unload); window.removeEventListener('keydown', key, true);
            };
        });
        async function undo(direction) {
            await run('Restoring edit...', async () => {
                const value = doc(); if (!value) return;
                const next = value.index + direction;
                if (next < 0 || next >= value.history.length) return;
                const object = editor.current.getActiveObject(), objectIndex = editor.current.getObjects().indexOf(object), editing = object?.isEditing;
                restoring.current = true;
                if (editing) object.exitEditing();
                value.index = next; commitGroup.current = null; await renderState(value.history[next], true); dirty.current = true;
                const restored = editor.current.getObjects()[objectIndex];
                if (restored?.selectable !== false && restored) {
                    editor.current.setActiveObject(restored);
                    if (editing && restored.type === 'i-text') { restored.enterEditing(); restored.selectAll(); restored.hiddenTextarea?.focus(); }
                    editor.current.renderAll();
                }
            });
        }
        function removeSelection() {
            const c = editor.current;
            if (!c || lock.current) return;
            const removed = c.getActiveObjects();
            const removedMaskNames = removed.map(o => o.lineData?.maskName).filter(Boolean);
            removed.forEach(o => c.remove(o));
            for (const name of removedMaskNames) {
                const stillUsed = c.getObjects().some(o => o.lineData?.maskName === name);
                if (!stillUsed) c.getObjects().filter(m => m.name === name).forEach(m => c.remove(m));
            }
            c.discardActiveObject(); c.renderAll(); commit();
        }
        function addObject(object) {
            editor.current.isDrawingMode = false;
            editor.current.add(object); editor.current.setActiveObject(object); editor.current.renderAll(); commit();
        }
        function numericSetting(key, label, min, max) {
            const value = settingsRef.current[key];
            const number = Number(value);
            if (String(value).trim() === '' || !Number.isFinite(number) || number < min || number > max) {
                throw new Error(label + ' must be between ' + min + ' and ' + max + '.');
            }
            return number;
        }
        function insertText(watermark) {
            return run('Adding editable text...', async () => {
                if (!settings.text.trim()) throw new Error('Enter text before adding a text layer or watermark.');
                const fontSize = numericSetting('fontSize', 'Font size', 1, 2000), opacity = numericSetting('opacity', 'Opacity', 1, 100) / 100;
                addObject(new fabric.IText(settings.text, {
                    left: size.width * (watermark ? .5 : .1), top: size.height * (watermark ? .5 : .1),
                    originX: watermark ? 'center' : 'left', originY: watermark ? 'center' : 'top', angle: watermark ? -25 : 0,
                    ...textStyle(), fontSize, fill: settings.color, opacity
                }));
            });
        }
        function insertShape(ellipse) {
            return run('Adding editable shape...', async () => {
                const properties = {
                    left: 30, top: 30, fill: 'transparent', stroke: settings.color,
                    strokeWidth: numericSetting('stroke', 'Stroke width', 1, 200)
                };
                addObject(ellipse ? new fabric.Ellipse({ ...properties, rx: size.width * .15, ry: size.height * .1 })
                    : new fabric.Rect({ ...properties, width: size.width * .3, height: size.height * .2 }));
            });
        }
        function applyEffect(label, effect) {
            return run(label, async () => {
                const source = scene();
                await bake(await effect(source), label.replace(/\.\.\.$/, ''));
            });
        }
        const addFilmGrain = () => applyEffect('Adding film grain...', source => filmGrain(source, settings.grain, settings.grainSeed));
        const addLightLeak = () => applyEffect('Adding light leak...', source => lightLeaks(source, settings.leak, settings.leakSeed));
        const addDust = () => applyEffect('Adding dust & scratches...', source => dustAndScratches(source, settings.dust, settings.dustSeed));
        const addChromatic = () => applyEffect('Adding chromatic aberration...', source => chromaticAberration(source, settings.glitch, 0, 0, settings.grainSeed));
        const addVhs = () => applyEffect('Adding VHS look...', source => chromaticAberration(source, Math.max(2, settings.glitch), settings.scanlines, settings.glitchAmount, settings.grainSeed));
        const addGlitch = () => applyEffect('Adding glitch...', source => chromaticAberration(source, Math.max(2, settings.glitch), settings.scanlines, Math.max(10, settings.glitchAmount), settings.grainSeed));
        const addHalftone = () => applyEffect('Adding halftone...', source => halftone(source, settings.halftone));
        const addMosaic = () => applyEffect('Adding mosaic...', source => mosaic(source, settings.mosaic));
        const addPixelate = () => applyEffect('Pixelating...', source => pixelate(source, settings.pixelBlock));
        const addPolaroid = () => applyEffect('Adding Polaroid frame...', source => polaroidFrame(source, settings.frameCaption, settings.background));
        const addFilmStrip = () => applyEffect('Adding film strip...', source => filmStripFrame(source));
        const addPhoneFrame = () => applyEffect('Adding phone frame...', source => phoneFrame(source));
        const addPhotobooth = () => applyEffect('Building photobooth strip...', source => photoboothStrip(source));

        async function addDateStamp() {
            await run('Adding date stamp...', async () => {
                const text = String(settings.stampText || '').trim() || new Date().toISOString().slice(0, 10).replace(/-/g, ' ');
                const fontSize = numericSetting('stampSize', 'Date stamp size', 8, 400);
                await loadGoogleFont('VT323');
                const source = scene(), target = copyCanvas(source), ctx = target.getContext('2d');
                const margin = Math.max(8, Math.round(source.width * .025));
                ctx.font = `${fontSize}px "VT323", monospace`;
                ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
                ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = Math.max(2, fontSize * .08); ctx.shadowOffsetY = 2;
                ctx.fillStyle = settings.stampColor || '#ff7a1a';
                ctx.fillText(text, source.width - margin, source.height - margin);
                await bake(target, 'Date stamp added');
            });
        }
        async function addMeme() {
            await run('Adding meme text...', async () => {
                if (!String(settings.memeTop).trim() && !String(settings.memeBottom).trim()) throw new Error('Enter top or bottom meme text first.');
                const fontSize = numericSetting('memeSize', 'Meme text size', 8, 500);
                await loadGoogleFont('Anton');
                const strokeWidth = Math.max(2, Math.round(fontSize * .07));
                const style = {
                    fontFamily: 'Anton', fontWeight: 'normal', fontSize, fill: '#ffffff', stroke: '#000000',
                    strokeWidth, strokeUniform: true, paintFirst: 'stroke', textAlign: 'center', originX: 'center',
                    width: size.width * .92, splitByGrapheme: false, lineHeight: .95
                };
                const c = editor.current;
                if (String(settings.memeTop).trim()) c.add(new fabric.IText(String(settings.memeTop).toUpperCase(), { ...style, left: size.width / 2, top: size.height * .035, originY: 'top' }));
                if (String(settings.memeBottom).trim()) c.add(new fabric.IText(String(settings.memeBottom).toUpperCase(), { ...style, left: size.width / 2, top: size.height * .965, originY: 'bottom' }));
                c.isDrawingMode = false; c.renderAll(); commit();
            });
        }
        async function addSticker(kind) {
            await run('Adding sticker...', async () => {
                const svg = stickerSvg(kind, settings.color);
                await new Promise((resolve, reject) => fabric.loadSVGFromString(svg, (objects, options) => {
                    try {
                        const group = fabric.util.groupSVGElements(objects, options);
                        const scale = Math.min(size.width, size.height) * .18 / Math.max(1, group.width, group.height);
                        group.set({ left: size.width / 2, top: size.height / 2, originX: 'center', originY: 'center' });
                        group.scale(scale);
                        addObject(group); resolve();
                    } catch (failure) { reject(failure); }
                }));
            });
        }
        // ---- Pro design tools ------------------------------------------------
        function selectedObjects() { return editor.current?.getActiveObjects?.() || []; }
        function refreshLayers() { setRevision(previous => previous + 1); }
        function layerLabel(object) {
            return object.name || (object.text ? String(object.text).replace(/\s+/g, ' ').slice(0, 30) : object.type);
        }
        function persistSwatches(list) {
            setSwatches(list);
            try { localStorage.setItem('image-editor-swatches', JSON.stringify(list)); } catch { /* storage full */ }
        }
        function addSwatch(color) {
            if (!parseColor(color)) return;
            const list = [color, ...swatches.filter(item => item.toLowerCase() !== String(color).toLowerCase())].slice(0, 24);
            persistSwatches(list);
        }
        function persistBrand(next) {
            setBrand(next);
            try { localStorage.setItem('image-editor-brand', JSON.stringify(next)); } catch { /* storage full */ }
        }
        function rgbaColor(color, alpha) {
            const parsed = parseColor(color);
            return parsed ? `rgba(${parsed.r},${parsed.g},${parsed.b},${Math.max(0, Math.min(1, alpha))})` : color;
        }
        function renameLayer(object, name) {
            object.name = String(name || '').trim() || layerLabel(object);
            commit(); refreshLayers();
        }
        function toggleLayerLock(object) {
            const locked = !object.locked;
            object.locked = locked;
            object.set({ selectable: !locked, evented: !locked, lockMovementX: locked, lockMovementY: locked, hasControls: !locked });
            if (locked) editor.current.discardActiveObject();
            editor.current.renderAll(); commit(); refreshLayers();
        }
        function toggleLayerVisible(object) {
            object.visible = object.visible === false;
            editor.current.renderAll(); commit(); refreshLayers();
        }
        function setLayerOpacity(object, value) {
            object.set('opacity', Math.max(0, Math.min(100, Number(value))) / 100);
            editor.current.renderAll(); commit(); refreshLayers();
        }
        function setLayerBlend(object, value) {
            object.set('globalCompositeOperation', value);
            editor.current.renderAll(); commit(); refreshLayers();
        }
        function reorderLayer(object, mode) {
            const c = editor.current;
            if (mode === 'top') c.bringToFront(object);
            else if (mode === 'bottom') c.sendToBack(object);
            else if (mode === 'up') c.bringForward(object);
            else c.sendBackwards(object);
            c.renderAll(); commit(); refreshLayers();
        }
        function duplicateSelection(offset = 20) {
            return run('Duplicating layer...', async () => {
                const objects = selectedObjects();
                if (!objects.length) return;
                const clones = [];
                for (const object of objects) {
                    await new Promise(resolve => object.clone(clone => {
                        clone.set({
                            left: object.left + offset, top: object.top + offset,
                            replacementMask: undefined, replacementTarget: undefined, replacementSlot: undefined
                        });
                        clone.name = layerLabel(object) + ' copy';
                        editor.current.add(clone); clones.push(clone); resolve();
                    }));
                }
                editor.current.setActiveObject(clones.length === 1 ? clones[0] : new fabric.ActiveSelection(clones, { canvas: editor.current }));
                editor.current.renderAll(); commit();
            });
        }
        function copyStyle() {
            const object = editor.current?.getActiveObject();
            if (!object) { setError('Select a layer to copy its style.'); return; }
            styleClipboard.current = {
                fill: object.fill, stroke: object.stroke, strokeWidth: object.strokeWidth,
                opacity: object.opacity, shadow: object.shadow, fontFamily: object.fontFamily,
                fontWeight: object.fontWeight, fontStyle: object.fontStyle, charSpacing: object.charSpacing,
                lineHeight: object.lineHeight, textAlign: object.textAlign, globalCompositeOperation: object.globalCompositeOperation
            };
            setNote('Layer style copied');
        }
        function pasteStyle() {
            return run('Pasting style...', async () => {
                const style = styleClipboard.current;
                if (!style) throw new Error('Copy a layer style first.');
                const objects = selectedObjects();
                if (!objects.length) throw new Error('Select a layer to paste the style onto.');
                objects.forEach(object => {
                    const next = {};
                    for (const key of ['fill', 'stroke', 'strokeWidth', 'opacity', 'shadow', 'globalCompositeOperation']) {
                        if (style[key] !== undefined) next[key] = style[key];
                    }
                    if (object.type === 'i-text') {
                        for (const key of ['fontFamily', 'fontWeight', 'fontStyle', 'charSpacing', 'lineHeight', 'textAlign']) {
                            if (style[key] !== undefined) next[key] = style[key];
                        }
                    }
                    object.set(next); object.setCoords();
                });
                editor.current.renderAll(); commit();
            });
        }
        function nudgeSelection(dx, dy) {
            const objects = selectedObjects();
            if (!objects.length) return;
            objects.forEach(object => { object.set({ left: object.left + dx, top: object.top + dy }); object.setCoords(); });
            editor.current.renderAll(); commit();
        }
        function groupSelection() {
            return run('Grouping layers...', async () => {
                const c = editor.current, objects = selectedObjects();
                if (objects.length < 2) throw new Error('Select at least two layers to group.');
                const group = new fabric.Group(objects, { canvas: c });
                c.setActiveObject(group); c.renderAll(); commit(); refreshLayers();
            });
        }
        function ungroupSelection() {
            return run('Ungrouping layers...', async () => {
                const c = editor.current, group = c.getActiveObject();
                if (!group || group.type !== 'group') throw new Error('Select a group to ungroup.');
                const objects = group.getObjects();
                group._restoreObjectsState();
                c.remove(group);
                objects.forEach(object => c.add(object));
                c.setActiveObject(new fabric.ActiveSelection(objects, { canvas: c }));
                c.renderAll(); commit(); refreshLayers();
            });
        }
        function selectionRects() {
            return selectedObjects().map((object, index) => {
                const rect = object.getBoundingRect(true);
                return { id: index, left: rect.left, top: rect.top, width: rect.width, height: rect.height };
            });
        }
        function unionBounds(rects) {
            const left = Math.min(...rects.map(rect => rect.left)), top = Math.min(...rects.map(rect => rect.top));
            return {
                left, top,
                width: Math.max(...rects.map(rect => rect.left + rect.width)) - left,
                height: Math.max(...rects.map(rect => rect.top + rect.height)) - top
            };
        }
        function applyAlign(mode) {
            return run('Aligning layers...', async () => {
                const objects = selectedObjects();
                if (!objects.length) throw new Error('Select one or more layers to align.');
                const rects = selectionRects();
                const bounds = objects.length > 1 ? unionBounds(rects) : { left: 0, top: 0, width: size.width, height: size.height };
                const positions = alignRects(rects, mode, bounds);
                objects.forEach((object, index) => {
                    const target = positions[index], source = rects[index];
                    object.set({ left: object.left + bounds.left + target.left - source.left, top: object.top + bounds.top + target.top - source.top });
                    object.setCoords();
                });
                editor.current.renderAll(); commit(); refreshLayers();
            });
        }
        function applyDistribute(axis) {
            return run('Distributing layers...', async () => {
                const objects = selectedObjects();
                if (objects.length < 3) throw new Error('Select at least three layers to distribute.');
                const rects = selectionRects(), positions = distributeRects(rects, axis, unionBounds(rects));
                objects.forEach((object, index) => {
                    const target = positions[index], source = rects[index];
                    object.set({ left: object.left + target.left - source.left, top: object.top + target.top - source.top });
                    object.setCoords();
                });
                editor.current.renderAll(); commit(); refreshLayers();
            });
        }
        function matchSelectionSize() {
            return run('Matching layer size...', async () => {
                const objects = selectedObjects();
                if (objects.length < 2) throw new Error('Select two or more layers to match size.');
                const first = objects[0].getBoundingRect(true);
                objects.slice(1).forEach(object => {
                    const rect = object.getBoundingRect(true);
                    if (!rect.width || !rect.height) return;
                    object.set({ scaleX: object.scaleX * first.width / rect.width, scaleY: object.scaleY * first.height / rect.height });
                    object.setCoords();
                });
                editor.current.renderAll(); commit(); refreshLayers();
            });
        }
        function applyShadow(group) {
            return run('Adding shadow...', async () => {
                const current = settingsRef.current;
                const objects = selectedObjects();
                if (!objects.length) return;
                objects.forEach(object => object.set('shadow', new fabric.Shadow({
                    color: rgbaColor(current.shadowColor, Number(current.shadowOpacity) / 100),
                    blur: Number(current.shadowBlur), offsetX: Number(current.shadowX), offsetY: Number(current.shadowY)
                })));
                editor.current.renderAll(); commit(group || 'shadow');
            });
        }
        function applyGlow(group) {
            return run('Adding glow...', async () => {
                const current = settingsRef.current;
                const objects = selectedObjects();
                if (!objects.length) return;
                objects.forEach(object => object.set('shadow', new fabric.Shadow({
                    color: rgbaColor(current.glowColor, .85), blur: Number(current.glowBlur), offsetX: 0, offsetY: 0
                })));
                editor.current.renderAll(); commit(group || 'glow');
            });
        }
        function applyEffectStroke(group) {
            return run('Adding stroke...', async () => {
                const current = settingsRef.current;
                const objects = selectedObjects();
                if (!objects.length) return;
                objects.forEach(object => object.set({ stroke: current.color, strokeWidth: Number(current.effectStroke), paintFirst: 'stroke' }));
                editor.current.renderAll(); commit(group || 'effect-stroke');
            });
        }
        function clearLayerEffects() {
            return run('Clearing effects...', async () => {
                selectedObjects().forEach(object => object.set({ shadow: null, stroke: null, strokeWidth: 0 }));
                editor.current.renderAll(); commit();
            });
        }
        function applyGradient(group) {
            return run('Applying gradient...', async () => {
                const current = settingsRef.current;
                const objects = selectedObjects();
                if (!objects.length) return;
                const stops = [{ offset: 0, color: current.gradStart }];
                if (Number(current.gradStops) >= 3) stops.push({ offset: Math.max(1, Math.min(99, Number(current.gradMidOffset))) / 100, color: current.gradMid });
                stops.push({ offset: 1, color: current.gradEnd });
                objects.forEach(object => {
                    const width = object.width || size.width, height = object.height || size.height;
                    let coords;
                    if (current.gradientType === 'radial') {
                        coords = { x1: width / 2, y1: height / 2, r1: 0, x2: width / 2, y2: height / 2, r2: Math.max(width, height) / 2 };
                    } else {
                        const angle = Number(current.gradientAngle) * Math.PI / 180;
                        coords = {
                            x1: width / 2 - Math.cos(angle) * width / 2, y1: height / 2 - Math.sin(angle) * height / 2,
                            x2: width / 2 + Math.cos(angle) * width / 2, y2: height / 2 + Math.sin(angle) * height / 2
                        };
                    }
                    object.set('fill', new fabric.Gradient({
                        type: current.gradientType === 'radial' ? 'radial' : 'linear',
                        gradientUnits: 'pixels', coords, colorStops: stops
                    }));
                    object.setCoords();
                });
                editor.current.renderAll(); commit(group || 'gradient');
            });
        }
        function clipSelection(kind, group) {
            return run('Clipping layer...', async () => {
                const current = settingsRef.current;
                const objects = selectedObjects();
                if (!objects.length) return;
                objects.forEach(object => {
                    const width = object.width || size.width, height = object.height || size.height;
                    let clipPath;
                    if (kind === 'circle') clipPath = new fabric.Ellipse({ rx: width / 2, ry: height / 2, originX: 'center', originY: 'center' });
                    else if (kind === 'star') clipPath = new fabric.Polygon(starPoints(5, Math.min(width, height) / 2, Math.min(width, height) / 4), { originX: 'center', originY: 'center' });
                    else if (kind === 'text') {
                        clipPath = new fabric.IText(String(current.text || 'CLIP'), {
                            fontFamily: current.fontFamily, fontWeight: 'bold', fontSize: Math.max(20, Math.min(width, height) * .4),
                            originX: 'center', originY: 'center', textAlign: 'center'
                        });
                        if (clipPath.width > width * .92) clipPath.scaleToWidth(width * .92);
                    } else {
                        const radius = Math.min(Number(current.radius) || 0, width / 2, height / 2);
                        clipPath = new fabric.Rect({ width, height, rx: radius, ry: radius, originX: 'center', originY: 'center' });
                    }
                    object.clipPath = clipPath;
                    object.setCoords();
                });
                editor.current.renderAll(); commit(group || 'clip');
            });
        }
        function clipToTopLayer() {
            return run('Clipping to top layer...', async () => {
                const objects = selectedObjects();
                if (objects.length < 2) throw new Error('Select the image and the clipping shape together.');
                const target = objects[0], clip = objects[objects.length - 1];
                clip.absolutePositioned = true;
                target.clipPath = clip;
                editor.current.remove(clip);
                editor.current.discardActiveObject();
                editor.current.renderAll(); commit(); refreshLayers();
            });
        }

        function insertProShape(kind) {
            return run('Adding ' + kind + '...', async () => {
                const color = settings.color, strokeWidth = Math.max(1, Number(settings.effectStroke) || 2);
                const radius = Math.max(0, Number(settings.radius) || 0);
                const common = { left: size.width * .35, top: size.height * .32, fill: color };
                let shape;
                if (kind === 'rect') shape = new fabric.Rect({ ...common, width: size.width * .3, height: size.height * .2 });
                else if (kind === 'rounded') shape = new fabric.Rect({ ...common, width: size.width * .3, height: size.height * .2, rx: Math.max(4, radius), ry: Math.max(4, radius) });
                else if (kind === 'circle') shape = new fabric.Ellipse({ ...common, rx: size.width * .15, ry: size.height * .15 });
                else if (kind === 'triangle') shape = new fabric.Triangle({ ...common, width: size.width * .3, height: size.height * .26 });
                else if (kind === 'pentagon') shape = new fabric.Polygon(polygonPoints(5, Math.min(size.width, size.height) * .16), common);
                else if (kind === 'hexagon') shape = new fabric.Polygon(polygonPoints(6, Math.min(size.width, size.height) * .16), common);
                else if (kind === 'star') shape = new fabric.Polygon(starPoints(5, Math.min(size.width, size.height) * .16, Math.min(size.width, size.height) * .07), common);
                else if (kind === 'line') shape = new fabric.Line([0, 0, size.width * .3, 0], { left: size.width * .35, top: size.height * .5, stroke: color, strokeWidth, strokeLineCap: 'round' });
                else if (kind === 'arrow') {
                    const length = size.width * .3, head = Math.max(10, strokeWidth * 5);
                    const shaft = new fabric.Rect({ left: 0, top: -strokeWidth / 2, width: Math.max(1, length - head), height: strokeWidth, fill: color });
                    const tip = new fabric.Triangle({ left: length - head, top: -head / 2, width: head, height: head, fill: color, angle: 90 });
                    shape = new fabric.Group([shaft, tip], { left: size.width * .35, top: size.height * .5 });
                } else throw new Error('Choose a known shape.');
                addObject(shape);
            });
        }
        function togglePen() {
            penMode.current = !penMode.current;
            penPoints.current = [];
            const c = editor.current;
            if (!c) return;
            c.isDrawingMode = false;
            c.defaultCursor = penMode.current ? 'crosshair' : 'default';
            setNote(penMode.current ? 'Pen: click points on the canvas, double-click or press Finish path.' : '');
            setRevision(previous => previous + 1);
        }
        function penClick(event) {
            if (!penMode.current || !editor.current) return;
            const point = editor.current.getPointer(event.e);
            penPoints.current.push(point);
            const marker = new fabric.Circle({
                left: point.x, top: point.y, radius: 4, fill: settings.color,
                originX: 'center', originY: 'center', selectable: false, evented: false, excludeFromExport: true, penMarker: true
            });
            editor.current.add(marker); editor.current.renderAll();
        }
        function finishPen() {
            const c = editor.current;
            if (!c) return;
            const points = penPoints.current;
            c.getObjects().filter(object => object.penMarker).forEach(object => c.remove(object));
            penMode.current = false; penPoints.current = []; c.defaultCursor = 'default';
            if (points.length < 2) { c.renderAll(); setRevision(previous => previous + 1); return; }
            let path = 'M ' + points[0].x + ' ' + points[0].y;
            for (let index = 1; index < points.length; index++) {
                const previous = points[index - 1], current = points[index];
                path += ' Q ' + previous.x + ' ' + previous.y + ' ' + ((previous.x + current.x) / 2) + ' ' + ((previous.y + current.y) / 2);
            }
            const last = points[points.length - 1];
            path += ' T ' + last.x + ' ' + last.y;
            addObject(new fabric.Path(path, {
                fill: 'transparent', stroke: settings.color,
                strokeWidth: Math.max(1, Number(settings.effectStroke) || 2), strokeLineCap: 'round', strokeLineJoin: 'round'
            }));
        }
        function applyTextPreset(kind) {
            return run('Applying text style...', async () => {
                const objects = selectedObjects().filter(object => object.type === 'i-text');
                if (!objects.length) throw new Error('Select a text layer first.');
                const preset = TEXT_PRESETS[kind];
                if (!preset) throw new Error('Choose a known text style.');
                objects.forEach(object => {
                    object.set({
                        fill: preset.fill, stroke: preset.stroke, strokeWidth: preset.strokeWidth || 0,
                        charSpacing: preset.charSpacing === undefined ? object.charSpacing : preset.charSpacing,
                        backgroundColor: preset.backgroundColor || ''
                    });
                    object.set('shadow', preset.shadowBlur ? new fabric.Shadow({
                        color: preset.shadowColor, blur: preset.shadowBlur,
                        offsetX: preset.shadowOffsetX || 0, offsetY: preset.shadowOffsetY || 0
                    }) : null);
                    if (preset.angle !== undefined) object.set('angle', preset.angle);
                    if (kind === 'gradient') {
                        const width = object.width || size.width, height = object.height || size.height;
                        object.set('fill', new fabric.Gradient({
                            type: 'linear', gradientUnits: 'pixels',
                            coords: { x1: 0, y1: 0, x2: width, y2: height },
                            colorStops: [{ offset: 0, color: settings.gradStart }, { offset: 1, color: settings.gradEnd }]
                        }));
                    }
                    object.setCoords();
                });
                editor.current.renderAll(); commit();
            });
        }
        function highlightWord() {
            const object = editor.current?.getActiveObject();
            if (!object || object.type !== 'i-text') { setError('Select a text layer first.'); return; }
            const wordIndex = Math.max(0, Math.floor(Number(settings.highlightWord) || 0));
            const styles = object.styles ? JSON.parse(JSON.stringify(object.styles)) : {};
            String(object.text || '').split('\n').forEach((line, lineIndex) => {
                const words = [...line.matchAll(/\S+/g)], word = words[wordIndex];
                if (!word) return;
                styles[lineIndex] = styles[lineIndex] || {};
                for (let index = word.index; index < word.index + word[0].length; index++) {
                    styles[lineIndex][index] = { ...(styles[lineIndex][index] || {}), backgroundColor: settings.highlightColor, fill: '#111111' };
                }
            });
            object.set('styles', styles); object.setCoords();
            editor.current.renderAll(); commit();
            setNote('Highlighted word ' + (wordIndex + 1));
        }
        function addArcText() {
            return run('Adding curved text...', async () => {
                const text = String(settings.text || '').trim();
                if (!text) throw new Error('Enter text first.');
                const radius = Math.max(40, Number(settings.arcRadius) || 220);
                const spread = Math.max(30, Math.min(350, Number(settings.arcSpread) || 180));
                const fontSize = Math.max(8, Number(settings.fontSize) || 48);
                const layout = arcTextLayout(text, radius, spread);
                const canvasWidth = size.width, canvasHeight = size.height;
                const characters = layout.map(item => new fabric.IText(item.character, {
                    left: canvasWidth / 2 + item.x, top: canvasHeight / 2 + item.y, angle: item.rotation,
                    originX: 'center', originY: 'center', fontFamily: settings.fontFamily, fontSize,
                    fill: settings.color, fontWeight: settings.fontWeight, fontStyle: settings.fontStyle
                }));
                const group = new fabric.Group(characters, {
                    left: canvasWidth / 2, top: canvasHeight / 2, originX: 'center', originY: 'center'
                });
                addObject(group);
            });
        }
        function loadSearchedFont() {
            const query = String(settings.fontSearch || '').trim();
            if (!query) { setError('Type a Google Font name to search.'); return; }
            const font = GOOGLE_FONTS.find(item => item.family.toLowerCase() === query.toLowerCase())
                || GOOGLE_FONTS.find(item => item.family.toLowerCase().includes(query.toLowerCase()));
            if (!font) { setError('No Google Font matches "' + query + '".'); return; }
            return run('Loading ' + font.family + '...', async () => {
                await loadGoogleFont(font.family);
                setSettings(previous => ({ ...previous, fontFamily: font.family, fontSearch: font.family }));
                setNote(font.family + ' loaded');
            });
        }
        function applyColorInput(value) {
            try {
                const input = value ?? settingsRef.current.colorInput;
                const parsed = parseColor(input);
                if (!parsed) throw new Error('Enter a HEX, RGB or HSL color.');
                const hex = rgbToHex(parsed.r, parsed.g, parsed.b), hsl = rgbToHsl(parsed.r, parsed.g, parsed.b);
                setSettings(previous => ({ ...previous, color: hex, colorInput: hex }));
                settingsRef.current = { ...settingsRef.current, color: hex, colorInput: hex };
                addSwatch(hex);
                const objects = selectedObjects();
                if (objects.length && editor.current) {
                    objects.forEach(object => { object.set('fill', hex); object.setCoords(); });
                    editor.current.renderAll(); commit('color');
                }
                setNote(hex + ' | rgb(' + parsed.r + ', ' + parsed.g + ', ' + parsed.b + ') | hsl(' + hsl.h + ', ' + hsl.s + '%, ' + hsl.l + '%)');
            } catch (failure) { setError(failure.message); }
        }
        function pickColor() {
            eyedropperMode.current = true;
            setTab('design'); setCrop(null); setRegionMode(null);
            if (editor.current) editor.current.isDrawingMode = false;
            setNote('Click the image to pick a color.');
        }
        function sampleColor(event) {
            if (!eyedropperMode.current || !editor.current) return;
            const point = editor.current.getPointer(event.e);
            const source = scene();
            const x = Math.max(0, Math.min(source.width - 1, Math.floor(point.x)));
            const y = Math.max(0, Math.min(source.height - 1, Math.floor(point.y)));
            const data = source.getContext('2d').getImageData(x, y, 1, 1).data;
            const hex = rgbToHex(data[0], data[1], data[2]);
            eyedropperMode.current = false;
            setSettings(previous => ({ ...previous, color: hex, colorInput: hex }));
            addSwatch(hex);
            setNote('Picked ' + hex);
        }
        function paletteFromImage() {
            return run('Reading image palette...', async () => {
                const source = scene();
                const data = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
                const palette = paletteFromPixels(data, 8);
                persistSwatches([...new Set([...palette, ...swatches])].slice(0, 24));
                setNote('Palette: ' + palette.join('  '));
            });
        }
        function resizeArtboard(width, height, fit = settingsRef.current.artboardFit, group) {
            return run('Resizing artboard...', async () => {
                const current = settingsRef.current;
                dimensions(width, height);
                const value = doc();
                if (!value) throw new Error('Open an image first.');
                const oldWidth = value.base.width, oldHeight = value.base.height;
                const scale = fit === 'contain' ? Math.min(width / oldWidth, height / oldHeight) : Math.max(width / oldWidth, height / oldHeight);
                const offsetX = (width - oldWidth * scale) / 2, offsetY = (height - oldHeight * scale) / 2;
                const adjusted = adjustedCanvas(value.base, value.adjustments, value.blurRegion);
                const target = canvasOf(width, height), ctx = target.getContext('2d');
                if (!current.transparent) { ctx.fillStyle = current.background; ctx.fillRect(0, 0, width, height); }
                ctx.drawImage(adjusted, offsetX, offsetY, oldWidth * scale, oldHeight * scale);
                const c = editor.current;
                c.getObjects().forEach(object => {
                    object.set({
                        left: offsetX + object.left * scale, top: offsetY + object.top * scale,
                        scaleX: object.scaleX * scale, scaleY: object.scaleY * scale
                    });
                    object.setCoords();
                });
                value.base = target; value.adjustments = { ...ADJUSTMENTS }; value.blurRegion = null; value.targets = [];
                setSize({ width, height });
                config('width', width); config('height', height);
                c.setDimensions({ width, height });
                c.setBackgroundImage(new fabric.Image(target, { selectable: false, evented: false }), c.renderAll.bind(c));
                displayZoom(fitZoom(width, height));
                refreshThumbnail(value); refreshItems();
                commit(group || 'artboard'); setNote('Artboard resized to ' + width + ' x ' + height);
            });
        }
        function applyArtboard(id) {
            try {
                const artboard = artboardFor(id);
                return resizeArtboard(artboard.width, artboard.height, settingsRef.current.artboardFit, 'artboard');
            } catch (failure) { setError(failure.message); }
        }
        function applyDpi(value) {
            return run('Setting density...', async () => {
                if (String(value ?? settingsRef.current.dpi).trim() === '') return;
                const dpi = Number(value ?? settingsRef.current.dpi);
                if (!Number.isInteger(dpi) || dpi < 1 || dpi > 2400) throw new Error('DPI must be between 1 and 2,400.');
                if (!doc()) throw new Error('Open an image first.');
                doc().dpi = dpi; commit('dpi');
                setNote((size.width / dpi).toFixed(2) + ' x ' + (size.height / dpi).toFixed(2) + ' in');
            });
        }
        function switchAspect(ratio) {
            const value = doc();
            if (!value) { setError('Open an image first.'); return; }
            const width = Math.max(1080, Math.round(value.base.width));
            return resizeArtboard(width, Math.round(width / ratio), 'cover');
        }

        function refreshThumbnail(value) {
            if (!value?.base) return;
            const thumbnail = canvasOf(90, Math.max(1, Math.round(90 * value.base.height / value.base.width)));
            thumbnail.getContext('2d').drawImage(value.base, 0, 0, thumbnail.width, thumbnail.height);
            value.thumbnail = thumbnail.toDataURL();
        }
        function exportScaled(scale) {
            return run('Exporting ' + scale + 'x...', async () => {
                const source = scene();
                const target = Number(scale) === 1 ? source : await resize(source, Math.round(source.width * scale), Math.round(source.height * scale));
                const blob = await encode(target, MIME.png, 1);
                download(blob, (doc()?.name || 'image') + '-' + scale + 'x.png');
                setNote('Exported at ' + scale + 'x');
            });
        }
        function exportSvg() {
            return run('Exporting SVG...', async () => {
                const c = editor.current;
                if (!c) throw new Error('Open an image first.');
                const svg = c.toSVG({ suppressPreamble: false, viewBox: { x: 0, y: 0, width: size.width, height: size.height } });
                download(new Blob([svg], { type: 'image/svg+xml' }), (doc()?.name || 'image') + '.svg');
                setNote('SVG downloaded');
            });
        }
        function exportPsd() {
            return run('Writing PSD...', async () => {
                await loadScript('agPsd', 'https://cdn.jsdelivr.net/npm/ag-psd@34.2.3/dist/bundle.js');
                const source = scene();
                const psd = { width: source.width, height: source.height, children: [{ name: doc()?.name || 'Layer', canvas: source }] };
                const bytes = window.agPsd.writePsdUint8Array(psd);
                download(new Blob([bytes], { type: 'image/vnd.adobe.photoshop' }), (doc()?.name || 'image') + '.psd');
                setNote('PSD downloaded');
            });
        }
        function exportZip(scales = [1]) {
            return run('Building ZIP...', async () => {
                await loadScript('JSZip', 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
                const zip = new window.JSZip(), values = [...docs.current.values()];
                if (!values.length) throw new Error('Open at least one image first.');
                for (const value of values) {
                    for (const scale of scales) {
                        const source = await renderedDoc(value);
                        const target = Number(scale) === 1 ? source : await resize(source, Math.round(source.width * scale), Math.round(source.height * scale));
                        const blob = await encode(target, MIME.png, 1);
                        zip.file((value.name || 'image') + '-' + scale + 'x.png', blob);
                    }
                }
                const blob = await zip.generateAsync({ type: 'blob' });
                download(blob, 'image-export.zip');
                setNote(values.length + ' image(s), ' + scales.length + ' size(s) zipped');
            });
        }
        function applyBrandColor(color) {
            setSettings(previous => ({ ...previous, color, colorInput: color }));
            addSwatch(color);
        }
        function saveBrandColor() {
            persistBrand({ ...brand, colors: [settings.color, ...brand.colors.filter(color => color !== settings.color)].slice(0, 8) });
            setNote('Brand color saved');
        }
        function saveBrandFont() {
            persistBrand({ ...brand, fonts: [settings.fontFamily, ...brand.fonts.filter(font => font !== settings.fontFamily)].slice(0, 6) });
            setNote('Brand font saved');
        }
        async function importBrandLogo(file) {
            await run('Saving brand logo...', async () => {
                const logo = await decode(file);
                persistBrand({ ...brand, logo: logo.toDataURL('image/png') });
                setNote('Brand logo saved');
            });
        }
        function addBrandLogo() {
            return run('Adding brand logo...', async () => {
                if (!brand.logo) throw new Error('Save a brand logo first.');
                const image = await new Promise((resolve, reject) => fabric.Image.fromURL(brand.logo, resolve, { crossOrigin: 'anonymous' }));
                image.set({ left: size.width * .8, top: size.height * .8, originX: 'center', originY: 'center' });
                image.scaleToWidth(size.width * .18);
                addObject(image);
            });
        }
        function loadVideo(file) {
            const url = URL.createObjectURL(file);
            setVideoName(file.name);
            const element = video.current;
            if (element) { element.src = url; element.load(); }
        }
        function grabFrame() {
            return run('Grabbing video frame...', async () => {
                const element = video.current;
                if (!element || !element.videoWidth) throw new Error('Load a video first.');
                const target = canvasOf(element.videoWidth, element.videoHeight);
                target.getContext('2d').drawImage(element, 0, 0);
                const value = addCanvas(target, 'frame-' + Number(videoTime).toFixed(1) + 's');
                refreshItems(); await choose(value.id); dirty.current = true;
                setNote('Video frame added');
            });
        }
        function applyStoryTemplate(id) {
            return run('Building template...', async () => {
                const template = STORY_TEMPLATES[id];
                if (!template) throw new Error('Choose a known template.');
                const width = 1080, height = 1920;
                const target = canvasOf(width, height), ctx = target.getContext('2d');
                ctx.fillStyle = template.background; ctx.fillRect(0, 0, width, height);
                if (template.useImage && doc()) {
                    const source = scene(), bounds = aspectCrop(source.width, source.height, width / height);
                    ctx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, width, height);
                }
                const value = addCanvas(target, template.label);
                refreshItems(); await choose(value.id);
                const c = editor.current;
                for (const item of template.items) {
                    if (item.type === 'rect') {
                        const radius = Number(item.radius) || 0;
                        c.add(new fabric.Rect({
                            left: item.x * width, top: item.y * height, width: item.width * width, height: item.height * height,
                            fill: item.fill, rx: Math.min(radius, item.width * width / 2), ry: Math.min(radius, item.height * height / 2)
                        }));
                    } else if (item.type === 'text') {
                        c.add(new fabric.IText(item.text, {
                            left: item.x * width, top: item.y * height, originX: 'center', originY: 'center',
                            fontSize: Math.round(item.size * width), fill: item.fill,
                            fontFamily: item.font || 'Inter', fontWeight: item.weight || 'normal',
                            textAlign: item.align || 'center', charSpacing: item.spacing || 0,
                            width: item.width ? item.width * width : undefined, lineHeight: 1.1
                        }));
                    }
                }
                c.renderAll(); commit();
                setNote(template.label + ' template created');
            });
        }
        function addQuickOverlay(kind) {
            return run('Adding overlay...', async () => {
                const c = editor.current, width = size.width, height = size.height, objects = [];
                if (kind === 'progress') {
                    objects.push(new fabric.Rect({ left: width * .15, top: height * .9, width: width * .7, height: Math.max(6, height * .012), rx: 999, ry: 999, fill: 'rgba(255,255,255,.35)' }));
                    objects.push(new fabric.Rect({ left: width * .15, top: height * .9, width: width * .42, height: Math.max(6, height * .012), rx: 999, ry: 999, fill: settings.color }));
                } else if (kind === 'follow' || kind === 'subscribe') {
                    const label = kind === 'follow' ? 'FOLLOW' : 'SUBSCRIBE';
                    objects.push(new fabric.Rect({
                        left: width / 2, top: height * .86, originX: 'center', width: width * .42, height: height * .06,
                        rx: 999, ry: 999, fill: kind === 'follow' ? '#ff2d55' : '#ff0033'
                    }));
                    objects.push(new fabric.IText(label, {
                        left: width / 2, top: height * .86, originX: 'center', originY: 'center',
                        fontSize: Math.round(height * .024), fill: '#ffffff', fontWeight: 'bold', charSpacing: 120, fontFamily: 'Inter'
                    }));
                } else if (kind === 'linkbio') {
                    objects.push(new fabric.Rect({
                        left: width / 2, top: height * .9, originX: 'center', width: width * .6, height: height * .05,
                        rx: 999, ry: 999, fill: '#ffffff'
                    }));
                    objects.push(new fabric.IText('LINK IN BIO', {
                        left: width / 2, top: height * .9, originX: 'center', originY: 'center',
                        fontSize: Math.round(height * .02), fill: '#111111', fontWeight: 'bold', charSpacing: 100
                    }));
                } else if (kind === 'arrow') {
                    const thickness = Math.max(4, height * .012), length = width * .18;
                    objects.push(new fabric.Rect({ left: width * .5, top: height * .74, width: length, height: thickness, fill: settings.color, rx: 999, ry: 999 }));
                    objects.push(new fabric.Triangle({ left: width * .5 + length, top: height * .74 + thickness / 2, width: thickness * 4, height: thickness * 4, fill: settings.color, angle: 90, originY: 'center' }));
                } else throw new Error('Choose a known overlay.');
                objects.forEach(object => c.add(object));
                c.renderAll(); commit();
            });
        }
        function duplicateSlide() {
            return run('Duplicating slide...', async () => {
                const value = doc();
                if (!value) throw new Error('Open an image first.');
                const base = copyCanvas(value.base), copy = addCanvas(base, value.name + ' copy');
                copy.adjustments = { ...value.adjustments }; copy.blurRegion = value.blurRegion; copy.dpi = value.dpi;
                copy.history = [{
                    base, overlay: snapshot().overlay, dpi: value.dpi,
                    adjustments: { ...value.adjustments }, targets: [], blurRegion: value.blurRegion
                }];
                copy.index = 0;
                refreshItems(); await choose(copy.id); dirty.current = true;
                setNote('Slide duplicated');
            });
        }
        function applyLookToAll() {
            return run('Applying look to all slides...', async () => {
                const source = doc();
                if (!source) throw new Error('Open an image first.');
                for (const value of docs.current.values()) {
                    if (value === source) continue;
                    value.adjustments = { ...source.adjustments };
                    value.dpi = source.dpi;
                    if (value.history[value.index]) value.history[value.index].adjustments = { ...source.adjustments };
                }
                setNote('Look applied to ' + docs.current.size + ' slides');
            });
        }
        function batchWatermark() {
            return run('Watermarking all images...', async () => {
                const text = String(settings.watermarkText || settings.text || '').trim();
                const opacity = Math.max(0, Math.min(100, Number(settings.watermarkOpacity) || 60)) / 100;
                if (!text && !brand.logo) throw new Error('Enter watermark text or save a brand logo first.');
                for (const value of [...docs.current.values()]) {
                    const source = await renderedDoc(value), target = copyCanvas(source), ctx = target.getContext('2d');
                    ctx.globalAlpha = opacity;
                    if (brand.logo) {
                        const logo = await decode(brand.logo), logoWidth = source.width * .18;
                        ctx.drawImage(logo, source.width - logoWidth - source.width * .03,
                            source.height - logoWidth * logo.height / logo.width - source.height * .03,
                            logoWidth, logoWidth * logo.height / logo.width);
                    } else {
                        ctx.font = '600 ' + Math.max(16, Math.round(source.width * .035)) + 'px Inter, sans-serif';
                        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
                        ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6;
                        ctx.fillText(text, source.width - source.width * .03, source.height - source.height * .03);
                    }
                    value.base = target; value.adjustments = { ...ADJUSTMENTS }; value.blurRegion = null; value.targets = [];
                    value.history = [{ base: target, overlay: { objects: [] }, dpi: value.dpi, adjustments: { ...ADJUSTMENTS }, targets: [], blurRegion: null }];
                    value.index = 0; refreshThumbnail(value);
                }
                await renderState(doc().history[0], false);
                refreshItems(); setNote('Watermarked ' + docs.current.size + ' images');
            });
        }
        function buildPreset() {
            return {
                colors: { primary: settings.color, background: settings.background, stamp: settings.stampColor },
                fonts: { family: settings.fontFamily, weight: settings.fontWeight },
                effects: { grain: settings.grain, leak: settings.leak, glitch: settings.glitch, halftone: settings.halftone, mosaic: settings.mosaic },
                text: { lineHeight: settings.lineHeight, charSpacing: settings.charSpacing }
            };
        }
        function makePresetLink() {
            const url = location.origin + location.pathname + '#image-preset=' + encodePreset(buildPreset());
            setPresetLink(url);
            setNote('Preset link ready');
            return url;
        }
        function applyPresetLink(value) {
            const input = value ?? presetLink;
            const preset = decodePreset(input || location.hash);
            if (!preset) { setError('Paste a valid preset link or code.'); return false; }
            setError('');
            setSettings(previous => {
                const next = {
                    ...previous,
                    ...(preset.colors ? { color: preset.colors.primary, background: preset.colors.background, stampColor: preset.colors.stamp } : {}),
                    ...(preset.fonts ? { fontFamily: preset.fonts.family, fontWeight: preset.fonts.weight } : {}),
                    ...(preset.effects || {}), ...(preset.text || {})
                };
                settingsRef.current = next;
                return next;
            });
            if (input) setPresetLink(input);
            setNote('Preset applied');
            return true;
        }
        function showPresetQr() {
            try {
                const url = presetLink || makePresetLink();
                if (typeof window.qrcode !== 'function') throw new Error('QR generator is not loaded.');
                const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
                const count = qr.getModuleCount(), scale = 6, quiet = 4;
                const target = canvasOf((count + quiet * 2) * scale, (count + quiet * 2) * scale), ctx = target.getContext('2d');
                ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, target.width, target.height); ctx.fillStyle = '#000000';
                for (let row = 0; row < count; row++) for (let column = 0; column < count; column++) {
                    if (qr.isDark(row, column)) ctx.fillRect((column + quiet) * scale, (row + quiet) * scale, scale, scale);
                }
                setPresetQr(target.toDataURL('image/png'));
            } catch (failure) { setError(failure.message); }
        }
        function saveAutosave() {
            const value = doc();
            if (!value) return;
            try {
                const base = value.base.toDataURL('image/png');
                if (base.length > 2500000) return;
                const state = snapshot();
                if (!state) return;
                const savedAt = new Date().toISOString();
                localStorage.setItem('image-editor-autosave', JSON.stringify({
                    name: value.name, base, dpi: value.dpi, overlay: state.overlay,
                    adjustments: value.adjustments, blurRegion: value.blurRegion, settings, savedAt
                }));
                setAutoSavedAt(savedAt);
            } catch { /* storage full or unavailable */ }
        }
        function scheduleAutosave() {
            clearTimeout(autosaveTimer.current);
            autosaveTimer.current = setTimeout(saveAutosave, 900);
        }
        function restoreAutosave() {
            return run('Restoring autosave...', async () => {
                const raw = localStorage.getItem('image-editor-autosave');
                if (!raw) throw new Error('No autosave found.');
                const payload = JSON.parse(raw), base = await decode(payload.base);
                const value = addCanvas(base, payload.name || 'autosave');
                value.adjustments = { ...ADJUSTMENTS, ...(payload.adjustments || {}) };
                value.blurRegion = payload.blurRegion || null;
                value.dpi = payload.dpi || 300;
                value.history = [{
                    base, overlay: payload.overlay || { objects: [] }, dpi: value.dpi,
                    adjustments: value.adjustments, targets: [], blurRegion: value.blurRegion
                }];
                value.index = 0;
                if (payload.settings) setSettings(previous => ({ ...previous, ...payload.settings }));
                refreshItems(); await choose(value.id); dirty.current = true;
                setNote('Autosave restored');
            });
        }
        function addGuide(axis) {
            setGuides(previous => axis === 'x'
                ? { ...previous, x: [...previous.x, .5] }
                : { ...previous, y: [...previous.y, .5] });
        }
        function clearGuides() { setGuides({ x: [], y: [] }); }
        function smartSnap(object) {
            const c = editor.current;
            if (!c || !snapRef.current || !object || object.type === 'activeSelection') return;
            const logicalWidth = c.getWidth() / Math.max(.05, zoomRef.current || 1);
            const logicalHeight = c.getHeight() / Math.max(.05, zoomRef.current || 1);
            const bounds = object.getBoundingRect(true), threshold = 6 / Math.max(.05, zoomRef.current || 1);
            const targetsX = [0, logicalWidth / 2, logicalWidth, ...guidesRef.current.x.map(value => value * logicalWidth)];
            const targetsY = [0, logicalHeight / 2, logicalHeight, ...guidesRef.current.y.map(value => value * logicalHeight)];
            c.getObjects().forEach(other => {
                if (other === object || other.visible === false) return;
                const rect = other.getBoundingRect(true);
                targetsX.push(rect.left, rect.left + rect.width / 2, rect.left + rect.width);
                targetsY.push(rect.top, rect.top + rect.height / 2, rect.top + rect.height);
            });
            let dx = 0, dy = 0, guideX = null, guideY = null;
            for (const target of targetsX) {
                for (const edge of [bounds.left, bounds.left + bounds.width / 2, bounds.left + bounds.width]) {
                    if (Math.abs(target - edge) <= threshold) { dx = target - edge; guideX = target; break; }
                }
                if (guideX !== null) break;
            }
            for (const target of targetsY) {
                for (const edge of [bounds.top, bounds.top + bounds.height / 2, bounds.top + bounds.height]) {
                    if (Math.abs(target - edge) <= threshold) { dy = target - edge; guideY = target; break; }
                }
                if (guideY !== null) break;
            }
            if (dx) object.left += dx;
            if (dy) object.top += dy;
            if (dx || dy) object.setCoords();
            setSnapGuide(previous => previous.x === guideX && previous.y === guideY ? previous : { x: guideX, y: guideY });
        }

        async function gridCollage() {
            await run('Building template collage...', async () => {
                const values = [...docs.current.values()];
                if (values.length < 2) throw new Error('Open at least two images for a grid collage.');
                const cellWidth = Number(settings.cellWidth), cellHeight = Number(settings.cellHeight), gap = Number(settings.gap);
                const layout = gridLayout(settings.gridTemplate, cellWidth, cellHeight, gap);
                const radius = Number(settings.gridRadius);
                if (!Number.isFinite(radius) || radius < 0 || radius > 500) throw new Error('Corner radius must be between 0 and 500 pixels.');
                const target = canvasOf(layout.width, layout.height), ctx = target.getContext('2d');
                if (!settings.transparent) { ctx.fillStyle = settings.background; ctx.fillRect(0, 0, target.width, target.height); }
                for (let index = 0; index < layout.cells.length && index < values.length; index++) {
                    const cell = layout.cells[index], source = await renderedDoc(values[index]);
                    const bounds = aspectCrop(source.width, source.height, cell.width / cell.height), area = canvasOf(bounds.width, bounds.height);
                    area.getContext('2d').drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
                    const resized = await resize(area, cell.width, cell.height);
                    ctx.save(); roundRectPath(ctx, cell.x, cell.y, cell.width, cell.height, Math.min(radius, cell.width / 2, cell.height / 2));
                    ctx.clip(); ctx.drawImage(resized, cell.x, cell.y); ctx.restore();
                }
                const value = addCanvas(target, 'grid-collage'); refreshItems(); await choose(value.id); dirty.current = true;
                setNote('Template collage created');
            });
        }
        async function splitImage() {
            await run('Splitting image...', async () => {
                const source = scene(), count = Number(settings.slices);
                const bounds = sliceBounds(source.width, source.height, count, settings.sliceDirection);
                const created = [];
                for (let index = 0; index < bounds.length; index++) {
                    const bound = bounds[index], target = canvasOf(bound.width, bound.height);
                    target.getContext('2d').drawImage(source, bound.x, bound.y, bound.width, bound.height, 0, 0, bound.width, bound.height);
                    created.push(addCanvas(target, (settings.sliceDirection === 'horizontal' ? 'row-' : 'slice-') + (index + 1)));
                }
                refreshItems(); await choose(created[0].id); dirty.current = true;
                setNote(created.length + ' equal slices created');
            });
        }
        async function makeWallpaper(width, height) {
            await run('Making wallpaper...', async () => {
                dimensions(width, height);
                const source = scene(), target = canvasOf(width, height), ctx = target.getContext('2d');
                ctx.fillStyle = settings.background; ctx.fillRect(0, 0, width, height);
                const bounds = aspectCrop(source.width, source.height, width / height), area = canvasOf(bounds.width, bounds.height);
                area.getContext('2d').drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
                ctx.drawImage(await resize(area, width, height), 0, 0);
                await bake(target, 'Wallpaper created');
            });
        }
        function paintBrush(event) {
            const mask = brushMask.current; if (!mask) return;
            const point = sheetPoint(event), radius = clampNumber(Number(settings.brushSize), 2, 400, 48) / 2;
            function dab(ctx, color, alpha) {
                const gradient = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
                gradient.addColorStop(0, `rgba(${color},${alpha})`);
                gradient.addColorStop(.65, `rgba(${color},${alpha * .72})`);
                gradient.addColorStop(1, `rgba(${color},0)`);
                ctx.fillStyle = gradient; ctx.beginPath(); ctx.arc(point.x, point.y, radius, 0, Math.PI * 2); ctx.fill();
            }
            dab(mask.getContext('2d'), '255,255,255', 1);
            if (brushPreview.current) dab(brushPreview.current.getContext('2d'), '79,142,247', .55);
        }
        function beginBrush(event) {
            if (event.button !== undefined && event.button !== 0) return;
            event.preventDefault(); event.stopPropagation();
            if (!brushMask.current) brushMask.current = canvasOf(size.width, size.height);
            brushDrawing.current = true;
            try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* not all inputs capture */ }
            paintBrush(event);
        }
        function moveBrush(event) {
            if (!brushDrawing.current) return;
            event.preventDefault(); paintBrush(event);
        }
        function endBrush() { brushDrawing.current = false; }
        function toggleBrush() {
            const next = !brushMode;
            setBrushMode(next); setCrop(null); setRegionMode(null);
            const c = editor.current; if (c) { c.isDrawingMode = false; c.discardActiveObject(); c.renderAll(); }
            if (next) {
                if (!brushMask.current) brushMask.current = canvasOf(size.width, size.height);
                setNote('Paint over the area to blur, then choose Blur painted area.');
            } else setNote('');
            setRevision(previous => previous + 1);
        }
        function clearBrush() {
            brushMask.current = brushMode ? canvasOf(size.width, size.height) : null;
            const preview = brushPreview.current;
            if (preview) preview.getContext('2d').clearRect(0, 0, preview.width, preview.height);
            setNote('Brush mask cleared');
        }
        function applyBrushBlur() {
            if (!brushMask.current) { setError('Paint a brush mask before applying blur.'); return; }
            const radius = Number(settings.blur) || 8;
            return run('Blurring brushed area...', async () => {
                const source = scene();
                await bake(applyMaskedBlur(source, brushMask.current, radius), 'Brush blur applied');
                brushMask.current = null; setBrushMode(false); setNote('Brush blur applied');
            });
        }

        async function detectText() {
            await run('Finding text...', async () => {
                await loadScript('Tesseract', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
                const worker = await window.Tesseract.createWorker('eng');
                try {
                    const { data } = await worker.recognize(doc().base);
                    const targets = ocrTargets(data.lines?.length ? data.lines : data.words, size.width, size.height);
                    if (!targets.length) throw new Error('No text found. Try a clearer image or use Add text.');
                    doc().targets = targets; setTextTargets(targets); setEditSource(true); setManualText(null); setCrop(null);
                    editor.current.isDrawingMode = false; commit(); setNote('Select a statement on the image to edit it');
                } finally { await worker.terminate(); }
            });
        }
        async function replaceSourceText(target, manual = false, confirmed = null) {
            if (lock.current) return;
            const existing = editor.current.getObjects().find(object => object.lineData?.targetId === target.id);
            if (existing) {
                editor.current.setActiveObject(existing); setEditSource(false); editSelectedText(); return;
            }
            let colors;
            try {
                if (confirmed) colors = confirmed.colors;
                else if (manual) colors = { paper: settings.background, fill: settings.color };
                else colors = window.DailyPdfTools.textPatchColors(
                    { x: target.x - 2, y: target.y - 2, width: target.width + 4, height: target.height + 4, angle: 0 },
                    doc().base, size.width, size.height);
            } catch (failure) {
                setManualText(target);
                setError(failure.message.includes('complex background')
                    ? 'This area has a complex background. Choose cover and text colors to replace it.'
                    : 'Text colors could not be matched. Choose cover and text colors to replace it.');
                return;
            }
            editor.current.discardActiveObject(); editor.current.renderAll();
            return run('Matching text style...', async () => {
                const value = doc();
                const statement = target.text;
                let matched;
                if (confirmed || manual) {
                    matched = confirmed?.suggestion
                        ? { ...textStyle(), ...fontProperties(confirmed.suggestion), confidence: confirmed.suggestion.confidence }
                        : { ...textStyle(), fontSize: target.height };
                } else {
                    const result = await identifyFont(value.base, target, colors, customFonts,
                        label => { if (mounted.current) setBusy('Matching ' + label + '...'); });
                    matched = result.best;
                    if (!reliableFontMatch(matched, statement)) {
                        setPendingFont({ target, colors, suggestion: matched, candidates: result.ranked.slice(0, 8) });
                        setSettings(previous => ({ ...previous, text: statement, ...(matched || {}) }));
                        setEditSource(false);
                        setNote(matched
                            ? 'Font match uncertain. Pick the closest candidate below, choose a font, or import the original font.'
                            : 'No font could be matched. Choose or import the original font, then confirm.');
                        return;
                    }
                }

                // Measure the statement's real ink (cap-height + baseline).
                const metrics = DailyImageTools.inkMetrics(value.base, target, colors.fill, colors.paper);
                let fontSize = DailyImageTools.fontSizeFromMetrics(
                    metrics, statement, matched.fontFamily, matched.fontWeight, matched.fontStyle);
                if (!Number.isFinite(fontSize) || fontSize < 1) fontSize = matched.fontSize || target.height;

                // One inpainted cover for the whole statement.
                const pad = 4;
                const maskBounds = cropBounds(
                    { x: target.x - pad, y: target.y - pad, width: target.width + pad * 2, height: target.height + pad * 2 },
                    value.base.width, value.base.height);
                const maskName = 'line-mask-' + crypto.randomUUID();
                const mask = new fabric.Image(DailyImageTools.backgroundPatch(value.base, maskBounds), {
                    left: maskBounds.x, top: maskBounds.y,
                    selectable: false, evented: false, name: maskName, objectCaching: false
                });
                editor.current.add(mask);

                // ONE editable IText for the whole statement. Fabric wraps words inside `width`.
                const lineId = 'line-' + crypto.randomUUID();
                const text = new fabric.IText(statement, {
                    ...fontProperties(matched),
                    fontSize, fill: colors.fill,
                    width: target.width,
                    splitByGrapheme: false,
                    left: target.x, top: 0, objectCaching: false
                });
                const baselineY = metrics?.baseline ?? (target.y + target.height);
                text.lineData = {
                    lineId, targetId: target.id,
                    baseline: baselineY,
                    originalHeight: target.height,
                    originalWidth: target.width,
                    fill: colors.paper,
                    maskName
                };
                anchorTextBaseline(text, baselineY);
                editor.current.add(text);
                editor.current.setActiveObject(text);
                editor.current.renderAll();

                if (matched.source === 'google') setCustomFonts(previous => previous.some(font => font.family === matched.fontFamily)
                    ? previous : [...previous, { family: matched.fontFamily, label: matched.label || matched.fontFamily, google: true }]);
                setManualText(null); setPendingFont(null); setError(''); setEditSource(false);
                setSettings(previous => ({
                    ...previous, text: statement,
                    fontFamily: text.fontFamily, fontWeight: text.fontWeight, fontStyle: text.fontStyle,
                    fontSize: text.fontSize, charSpacing: text.charSpacing
                }));
                text.enterEditing(); text.selectAll(); text.hiddenTextarea?.focus();
                editor.current.renderAll(); commit();
                setNote(manual ? '' : 'Matched font: ' + matched.fontFamily
                    + (matched.fontWeight && matched.fontWeight !== 'normal' ? ' ' + matched.fontWeight : '')
                    + (matched.fontStyle === 'italic' ? ' Italic' : '')
                    + ' (' + Math.round((matched.confidence || 0) * 100) + '%)');
            });
        }
        function editSelectedText() {
            const object = editor.current.getActiveObject();
            if (object?.type !== 'i-text') { setError('Select a text layer, or use Edit image text to find existing text.'); return; }
            object.enterEditing(); object.selectAll(); editor.current.renderAll();
        }
        function textStyle() {
            const current = settingsRef.current;
            return Object.fromEntries(['fontFamily', 'fontWeight', 'fontStyle', 'underline', 'linethrough', 'textAlign', 'lineHeight', 'charSpacing']
                .map(key => [key, current[key]]));
        }
        // Applies the text controls to whatever is selected. It is invoked automatically by
        // every text-style option, so there is no separate Apply button.
        function applyTextStyle(group = 'text-style', withColor = false) {
            return run('Updating layer style...', async () => {
                const current = settingsRef.current, c = editor.current;
                if (!c) return;
                const objects = c.getActiveObjects();
                if (!objects.length) return;
                if ([current.opacity, current.fontSize, current.stroke].some(value => String(value).trim() === '')) return;
                const opacity = numericSetting('opacity', 'Opacity', 1, 100) / 100;
                const fontSize = numericSetting('fontSize', 'Font size', 1, 2000);
                const strokeWidth = numericSetting('stroke', 'Stroke width', 1, 200);
                objects.forEach(object => {
                    object.set({ opacity });
                    if (object.type === 'i-text') {
                        object.set({ ...textStyle(), ...(withColor ? { fill: current.color } : {}), fontSize });
                        if (object.replacementSlot) {
                            object.replacementSlot.baseFontSize = fontSize;
                            object.replacementSlot.baseCharSpacing = object.charSpacing;
                            fitReplacementText(object);
                        }
                    } else object.set({ stroke: current.color, strokeWidth });
                    object.setCoords();
                });
                c.renderAll(); commit(group);
            });
        }
        // Re-fit a replacement word after the user types. It starts from the original fitted
        // size and keeps the original letter spacing. Longer text is condensed horizontally
        // only to a readable limit, then shrunk uniformly, so letters never overlap each other
        // or the next word. The baseline is anchored rather than the ink bottom, so a word
        // without descenders stays on the original line.
        function fitReplacementText(object) {
            const slot = object?.replacementSlot;
            if (!slot || object.type !== 'i-text' || object._fittingText) return;
            object._fittingText = true;
            try {
                const start = object.selectionStart, end = object.selectionEnd;
                object.set({ scaleX: 1, scaleY: 1 });
                const text = String(object.text || '').replace(/\r?\n/g, ' ');
                if (text !== object.text) object.set('text', text);
                object.set({
                    fontSize: slot.baseFontSize || object.fontSize,
                    charSpacing: slot.baseCharSpacing === undefined ? object.charSpacing : slot.baseCharSpacing
                });
                const maxWidth = Math.max(1, slot.maxWidth || slot.width || object.width);
                const measured = text.trim() ? fitTextWidth(object, maxWidth) : null;
                object.set({ left: slot.x - (measured?.bounds.x || 0) });
                anchorTextBaseline(object, slot.baseline ?? (slot.y + slot.height));
                const mask = object.replacementMask && editor.current?.getObjects()
                    .find(item => item.name === object.replacementMask);
                if (mask) {
                    // The mask only has to erase the original word. Keeping it fixed stops a
                    // longer replacement from painting a wider patch that could touch the
                    // next word; the new glyphs simply extend over the clean gap.
                    const pad = slot.pad ?? 2;
                    mask.set({
                        left: slot.x - pad, top: slot.y - pad,
                        width: slot.width + pad * 2, height: slot.height + pad * 2
                    });
                    mask.setCoords();
                }
                if (object.isEditing) {
                    object.selectionStart = Math.min(start ?? text.length, text.length);
                    object.selectionEnd = Math.min(end ?? text.length, text.length);
                    if (object.hiddenTextarea) {
                        object.hiddenTextarea.selectionStart = object.selectionStart;
                        object.hiddenTextarea.selectionEnd = object.selectionEnd;
                    }
                }
                editor.current?.renderAll();
            } finally { object._fittingText = false; }
        }

        function handleStatementGrowth(object) {
            const data = object?.lineData;
            if (!data || !editor.current) return;
            const currentHeight = object.getScaledHeight();
            const extra = currentHeight - data.originalHeight;
            // Wait until the text has genuinely grown by a meaningful amount.
            if (extra < data.originalHeight * 0.25) return;
            const value = doc();
            const insertAt = Math.round(data.baseline);
            const amount = Math.round(extra);

            // Insert a blank band below the statement's original baseline.
            value.base = DailyImageTools.insertVerticalSpace(value.base, insertAt, amount, data.fill);
            // Push every other object and OCR target that lives below this line.
            for (const obj of editor.current.getObjects()) {
                if (obj === object || obj.name === data.maskName) continue;
                if ((obj.top ?? 0) >= insertAt) { obj.set('top', (obj.top ?? 0) + amount); obj.setCoords(); }
            }
            for (const t of value.targets) {
                if (t.y >= insertAt && t.id !== data.targetId) t.y += amount;
            }
            // Refresh the base background.
            const changed = Object.keys(ADJUSTMENTS).some(k => value.adjustments[k] !== ADJUSTMENTS[k]);
            editor.current.setBackgroundImage(
                new fabric.Image(changed ? adjustedCanvas(value.base, value.adjustments, value.blurRegion) : value.base,
                    { selectable: false, evented: false }),
                editor.current.renderAll.bind(editor.current));
            setSize({ width: value.base.width, height: value.base.height });
            displayZoom(zoomRef.current);
            data.originalHeight = currentHeight;
            commit();
        }

        function toggleTextStyle(kind) {
            const key = kind === 'bold' ? 'fontWeight' : kind === 'italic' ? 'fontStyle' : kind;
            const object = editor.current?.getActiveObject(), old = object?.type === 'i-text' ? object[key] : settings[key];
            const isBold = old === 'bold' || Number(old) >= 600;
            const next = kind === 'bold' ? isBold ? 'normal' : 'bold' : kind === 'italic' ? old === 'italic' ? 'normal' : 'italic' : !old;
            config(key, next);
            if (object?.type === 'i-text') {
                object.set(key, next);
                if (object.replacementSlot) fitReplacementText(object);
                object.setCoords(); editor.current.renderAll(); commit();
            }
        }
        async function importFont(file) {
            await run('Loading font...', async () => {
                const family = 'DailyImage-' + crypto.randomUUID(), face = new FontFace(family, await file.arrayBuffer());
                await face.load(); document.fonts.add(face);
                setCustomFonts(previous => [...previous, { family, label: file.name.replace(/\.[^.]+$/, '') }]);
                config('fontFamily', family);
                const object = editor.current.getActiveObject();
                if (object?.type === 'i-text') {
                    object.set('fontFamily', family);
                    if (object.replacementSlot) fitReplacementText(object);
                    object.setCoords(); editor.current.renderAll(); commit();
                }
            });
        }
        async function scanInstalledFonts() {
            await run('Scanning installed fonts...', async () => {
                const fonts = await installedFonts(true);
                if (!fonts.length) throw new Error('No installed fonts were found.');
                setCustomFonts(previous => {
                    const known = new Set(previous.map(font => font.family));
                    return [...previous, ...fonts.filter(font => !known.has(font.family))];
                });
                setNote(fonts.length + ' installed font families added to the font list.');
            });
        }
        async function recognizeTextRegion(rect) {
            await run('Reading selected text...', async () => {
                await loadScript('Tesseract', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
                const patch = canvasOf(rect.width, rect.height);
                patch.getContext('2d').drawImage(doc().base, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
                const worker = await window.Tesseract.createWorker('eng');
                try {
                    const { data } = await worker.recognize(patch);
                    const found = ocrTargets(data.lines?.length ? data.lines : data.words, rect.width, rect.height);
                    const targets = found.map(target => ({
                        ...target, id: 'text-' + crypto.randomUUID(),
                        x: target.x + rect.x, y: target.y + rect.y
                    }));
                    if (!targets.length) {
                        setManualText({ id: 'text-' + crypto.randomUUID(), text: 'Text', ...rect });
                        throw new Error('No text recognized in this area. Choose cover and text colors, then click Replace text to edit it manually.');
                    }
                    doc().targets = [...doc().targets, ...targets]; setTextTargets(doc().targets);
                    setCrop(null); setRegionMode(null); setEditSource(true); commit();
                    setNote(targets.length === 1 ? 'Statement found. Click it to edit.' : 'Select the recognized statement to edit.');
                } finally { await worker.terminate(); }
            });
        }
        function chooseRegion(mode) {
            setRegionMode(mode); setRatio('free'); setEditSource(false);
            setPendingFont(null); setManualText(null); setError('');
            editor.current.isDrawingMode = false; editor.current.discardActiveObject(); editor.current.renderAll();
            setCrop(mode === 'blur' && doc().blurRegion ? doc().blurRegion : null);
            setNote(mode === 'text' ? 'Drag on the image to select the text area.' : 'Drag on the image to select the blur area.');
        }
        function sheetPoint(event) {
            const box = event.currentTarget.getBoundingClientRect();
            return {
                x: Math.max(0, Math.min(size.width, (event.clientX - box.left) / zoom)),
                y: Math.max(0, Math.min(size.height, (event.clientY - box.top) / zoom))
            };
        }
        function regionRect(start, end) {
            return cropBounds({
                x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
                width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y)
            }, size.width, size.height);
        }
        function beginRegion(event) {
            if (event.button !== undefined && event.button !== 0) return;
            event.preventDefault(); event.stopPropagation();
            const point = sheetPoint(event);
            regionDrag.current = point;
            try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* not all inputs capture */ }
            setCrop(regionRect(point, point));
        }
        function moveRegion(event) {
            if (!regionDrag.current) return;
            setCrop(regionRect(regionDrag.current, sheetPoint(event)));
        }
        function endRegion(event) {
            if (!regionDrag.current) return;
            const rect = regionRect(regionDrag.current, sheetPoint(event));
            regionDrag.current = null;
            if (rect.width < 4 && rect.height < 4) { setCrop(null); return; }
            setCrop(rect);
            // A fresh drag is the user's selection, so continue straight into reading it.
            if (regionMode === 'text') recognizeTextRegion(rect);
            else applyBlurRegion(rect);
        }
        function applyBlurRegion(rect) {
            doc().blurRegion = rect;
            if (!doc().adjustments.blur) { doc().adjustments.blur = 8; config('blur', 8); }
            previewPending.current = true; flushPreview(); commit(); setCrop(null); setRegionMode(null);
        }
        function applyRegion() {
            if (!crop) return;
            const rect = cropBounds(crop, size.width, size.height);
            if (regionMode === 'text') recognizeTextRegion(rect);
            else applyBlurRegion(rect);
        }
        function startCrop(value = ratio, customRatio = settings.width / settings.height) {
            editor.current.isDrawingMode = false; editor.current.discardActiveObject(); editor.current.renderAll();
            const aspect = value === 'free' ? 0 : value === 'custom' ? customRatio : Number(value);
            if (!Number.isFinite(aspect) || aspect < 0 || value !== 'free' && aspect === 0) { setError('Enter positive width and height for a custom crop ratio.'); return; }
            setCrop(aspectCrop(size.width, size.height, aspect));
        }
        function pointerDown(event, handle) {
            event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
            cropDrag.current = { x: event.clientX, y: event.clientY, rect: { ...crop }, handle };
        }
        function pointerMove(event) {
            const drag = cropDrag.current;
            if (!drag || !crop) return;
            const dx = (event.clientX - drag.x) / zoom, dy = (event.clientY - drag.y) / zoom, r = drag.rect;
            if (!drag.handle) { setCrop({ ...r, x: Math.max(0, Math.min(size.width - r.width, r.x + dx)), y: Math.max(0, Math.min(size.height - r.height, r.y + dy)) }); return; }
            const left = drag.handle.includes('w'), top = drag.handle.includes('n');
            const anchorX = left ? r.x + r.width : r.x, anchorY = top ? r.y + r.height : r.y;
            let width = Math.max(1, r.width + (left ? -dx : dx)), height = Math.max(1, r.height + (top ? -dy : dy));
            const aspect = regionMode || ratio === 'free' ? 0 : ratio === 'custom' ? settings.width / settings.height : Number(ratio);
            if (aspect > 0 && Number.isFinite(aspect)) { height = width / aspect; }
            const scale = Math.min(1, (left ? anchorX : size.width - anchorX) / width, (top ? anchorY : size.height - anchorY) / height);
            width *= scale; height *= scale;
            setCrop(cropBounds({ x: left ? anchorX - width : anchorX, y: top ? anchorY - height : anchorY, width, height }, size.width, size.height));
        }
        async function applyCrop() {
            await run('Cropping...', async () => {
                const resizeWidth = settings.width, resizeHeight = settings.height;
                const r = cropBounds(crop, size.width, size.height), target = canvasOf(r.width, r.height);
                target.getContext('2d').drawImage(scene(), r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
                await bake(target);
                if (ratio === 'custom') { config('width', resizeWidth); config('height', resizeHeight); }
            });
        }
        async function applyResize() {
            await run('High-quality resizing...', async () => {
                const { width, height } = dimensions(Number(settings.width), Number(settings.height)), source = scene();
                if (settings.fit === 'stretch') { await bake(await resize(source, width, height)); return; }
                const place = placement(source.width, source.height, width, height, settings.fit);
                const target = canvasOf(width, height), ctx = target.getContext('2d');
                if (!settings.transparent) { ctx.fillStyle = settings.background; ctx.fillRect(0, 0, width, height); }
                let area = source;
                if (settings.fit === 'cover') {
                    const bounds = aspectCrop(source.width, source.height, width / height);
                    area = canvasOf(bounds.width, bounds.height);
                    area.getContext('2d').drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
                    ctx.drawImage(await resize(area, width, height), 0, 0);
                } else ctx.drawImage(await resize(area, Math.max(1, Math.round(place.width)), Math.max(1, Math.round(place.height))), Math.round(place.x), Math.round(place.y));
                await bake(target);
            });
        }
        async function transform(kind) {
            await run('Transforming image...', async () => {
                const source = scene();
                const { width, height, radians } = rotationSize(source.width, source.height, kind === 'rotate' ? Number(settings.angle) : 0);
                const target = canvasOf(width, height), ctx = target.getContext('2d');
                ctx.translate(width / 2, height / 2); ctx.rotate(radians);
                ctx.scale(kind === 'flipX' ? -1 : 1, kind === 'flipY' ? -1 : 1);
                ctx.drawImage(source, -source.width / 2, -source.height / 2);
                await bake(target);
            });
        }
        async function background(remove) {
            await run(remove ? 'Loading local background-removal model...' : 'Changing background...', async () => {
                let source = scene();
                if (remove) {
                    if (!window.isSecureContext) throw new Error('Background removal requires HTTPS or localhost.');
                    const library = await import('https://esm.sh/@imgly/background-removal@1.7.0?bundle');
                    const blob = await library.removeBackground(await encode(source, 'image/png'), {
                        device: 'cpu', model: 'isnet_quint8',
                        progress: (key, done, total) => { if (mounted.current) setBusy('Downloading model: ' + (total ? Math.round(done / total * 100) + '%' : key)); }
                    });
                    source = await decode(blob);
                }
                const target = canvasOf(source.width, source.height), ctx = target.getContext('2d');
                if (!settings.transparent) { ctx.fillStyle = settings.background; ctx.fillRect(0, 0, target.width, target.height); }
                ctx.drawImage(source, 0, 0); await bake(target);
            });
        }
        async function frame(kind) {
            await run('Applying frame...', async () => {
                const source = scene();
                if (kind === 'border') {
                    const border = Number(settings.border);
                    if (!Number.isInteger(border) || border < 0 || border > 2000) throw new Error('Border must be between 0 and 2,000 pixels.');
                    const target = canvasOf(source.width + border * 2, source.height + border * 2), ctx = target.getContext('2d');
                    ctx.fillStyle = settings.color; ctx.fillRect(0, 0, target.width, target.height); ctx.drawImage(source, border, border);
                    await bake(target);
                } else {
                    const radius = Number(settings.radius);
                    if (!Number.isFinite(radius) || radius < 0) throw new Error('Corner radius cannot be negative.');
                    const target = canvasOf(source.width, source.height), ctx = target.getContext('2d');
                    ctx.beginPath(); ctx.roundRect(0, 0, source.width, source.height, Math.min(radius, source.width / 2, source.height / 2)); ctx.clip(); ctx.drawImage(source, 0, 0);
                    await bake(target);
                }
            });
        }
        async function collage() {
            await run('Building collage...', async () => {
                const columns = Number(settings.columns), gap = Number(settings.gap), cw = Number(settings.cellWidth), ch = Number(settings.cellHeight);
                if (!Number.isInteger(columns) || columns < 1 || columns > 8 || !Number.isInteger(gap) || gap < 0 || gap > 500) throw new Error('Use 1-8 columns and a gap from 0 to 500 pixels.');
                dimensions(cw, ch);
                const values = [...docs.current.values()], rows = Math.ceil(values.length / columns);
                const target = canvasOf(columns * cw + (columns + 1) * gap, rows * ch + (rows + 1) * gap), ctx = target.getContext('2d');
                if (!settings.transparent) { ctx.fillStyle = settings.background; ctx.fillRect(0, 0, target.width, target.height); }
                for (let index = 0; index < values.length; index++) {
                    const source = await renderedDoc(values[index]), bounds = aspectCrop(source.width, source.height, cw / ch), area = canvasOf(bounds.width, bounds.height);
                    area.getContext('2d').drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
                    ctx.drawImage(await resize(area, cw, ch), gap + index % columns * (cw + gap), gap + Math.floor(index / columns) * (ch + gap));
                }
                const value = addCanvas(target, 'collage'); refreshItems(); await choose(value.id); dirty.current = true;
                setNote('Collage created');
            });
        }
        function download(blob, name) {
            const url = URL.createObjectURL(blob), anchor = document.createElement('a');
            anchor.href = url; anchor.download = name; document.body.appendChild(anchor); anchor.click(); anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
        async function exportImage(all = false) {
            await run('Encoding export...', async () => {
                const values = all ? [...docs.current.values()] : [doc()];
                const automatic = settings.autoSize && String(settings.limit).trim() !== '';
                const type = MIME[settings.format];
                for (const value of values) {
                    let source = await renderedDoc(value);
                    if (type === 'image/jpeg') {
                        const opaque = canvasOf(source.width, source.height), ctx = opaque.getContext('2d');
                        ctx.fillStyle = settings.background; ctx.fillRect(0, 0, source.width, source.height); ctx.drawImage(source, 0, 0); source = opaque;
                    }
                    const dpi = Number(settings.dpi);
                    let result;
                    if (String(settings.limit).trim()) {
                        const multiplier = settings.unit === 'bytes' ? 1 : settings.unit === 'KB' ? 1000 : 1000000;
                        if (automatic) {
                            result = await autoCompress(source, Number(settings.limit) * multiplier, dpi,
                                message => { if (mounted.current) setBusy(message); }, imageBlob, resize, encodingError, type !== MIME.jpg, type);
                        } else if (settings.lossless && type === MIME.png) {
                            const target = Number(settings.limit) * multiplier;
                            sizeLimit(target);
                            const blob = await imageBlob(source, type, 1, dpi);
                            if (blob.size > target) throw new Error('Lossless output is ' + blob.size.toLocaleString() + ' bytes, above your limit. Increase the limit or switch off Lossless to allow quality changes.');
                            result = { blob, width: source.width, height: source.height, quality: 1 };
                        } else result = await compress(source, type, Number(settings.limit) * multiplier, dpi, Number(settings.minQuality) / 100,
                            (type !== MIME.png || !settings.lossless) && settings.allowResize, message => { if (mounted.current) setBusy(message); });
                    } else result = { blob: await imageBlob(source, type, Number(settings.quality) / 100, dpi), width: source.width, height: source.height, quality: Number(settings.quality) / 100 };
                    const extension = settings.format;
                    download(result.blob, value.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') + '.' + extension);
                    const resized = result.width !== source.width || result.height !== source.height;
                    setNote(`${value.name}: ${result.blob.size.toLocaleString()} bytes | ${extension.toUpperCase()} | ${result.width} x ${result.height} | ${dpi} DPI` +
                        (automatic ? (result.type === MIME.png && !resized ? ' | Lossless' : ' | Optimized' + (resized ? ', dimensions reduced' : ', original dimensions')) : ''));
                }
            });
        }
        async function exportPdf() {
            await run('Creating PDF...', async () => {
                await loadScript('PDFLib', 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js');
                const pdf = await window.PDFLib.PDFDocument.create();
                for (const value of docs.current.values()) {
                    const source = await renderedDoc(value), blob = await encode(source, 'image/png'), image = await pdf.embedPng(await blob.arrayBuffer());
                    const width = source.width * 72 / value.dpi, height = source.height * 72 / value.dpi;
                    const page = pdf.addPage([width, height]); page.drawImage(image, { x: 0, y: 0, width, height });
                }
                download(new Blob([await pdf.save()], { type: 'application/pdf' }), 'images.pdf');
                setNote('PDF downloaded');
            });
        }
        const disabled = !ready || !!busy || !active;
        const automaticExport = settings.autoSize && String(settings.limit).trim() !== '';
        const value = doc(), c = editor.current, selection = c?.getActiveObject();
        const BUTTON_ICONS = {
            'Open images / PDF': 'FolderOpen', Undo: 'Undo2', Redo: 'Redo2', 'Zoom out': 'Minus', 'Zoom in': 'Plus',
            Fit: 'Maximize', 'Show crop box': 'Crop', 'Crop image': 'Check', Cancel: 'X', Rotate: 'RotateCw',
            'Flip H': 'FlipHorizontal', 'Flip V': 'FlipVertical', 'Add text': 'Type', Watermark: 'Stamp', Rectangle: 'Square',
            Ellipse: 'Circle', Draw: 'Pencil', Select: 'MousePointer2', Delete: 'Trash2', Duplicate: 'Copy', Up: 'ArrowUp', Down: 'ArrowDown',
            'Insert image overlay': 'ImagePlus', 'Edit selected text': 'TextCursorInput', 'Move image earlier': 'ArrowUp',
            'Move image later': 'ArrowDown', 'Remove current image': 'Trash2'
        };
        const button = (label, action, off = disabled, icon, key) => {
            const glyph = icon || BUTTON_ICONS[label];
            return h('button', {
                key, type: 'button', className: 'btn' + (glyph ? ' image-icon-button' : '') + (label === 'Download image' ? ' primary' : ''), disabled: off, onClick: action,
                title: label, 'aria-label': label
            }, glyph ? h(Icon, { name: glyph, size: 17 }) : label);
        };
        const numeric = (label, value, onChange, options = {}) => h('div', { className: 'image-number' },
            h('button', {
                type: 'button', title: 'Decrease ' + label, 'aria-label': 'Decrease ' + label, disabled: disabled || options.disabled || Number(value) <= options.min,
                onClick: () => onChange(stepValue(value, -(options.step || 1), options.min, options.max))
            }, h(Icon, { name: 'Minus', size: 12 })),
            h('input', { type: 'number', 'aria-label': label, value, step: 1, disabled, ...options, onChange: event => onChange(event.target.value) }),
            h('button', {
                type: 'button', title: 'Increase ' + label, 'aria-label': 'Increase ' + label, disabled: disabled || options.disabled || Number(value) >= options.max,
                onClick: () => onChange(stepValue(value, options.step || 1, options.min, options.max))
            }, h(Icon, { name: 'Plus', size: 12 })));
        const field = (label, key, type = 'number', options = {}) => {
            const { after, ...inputOptions } = options;
            const update = value => { config(key, value); if (after) autoApply(() => after(value)); };
            if (type === 'number' || type === 'range') return h('div', { className: 'image-field' },
                h('span', null, label), numeric(label, settings[key], next => update(next), inputOptions),
                type === 'range' && h('input', {
                    type: 'range', 'aria-label': label + ' slider', value: settings[key], step: 1, disabled, ...inputOptions,
                    style: { '--range-progress': ((Number(settings[key]) - inputOptions.min) / (inputOptions.max - inputOptions.min) * 100) + '%' },
                    onChange: event => update(event.target.value)
                }));
            return h('label', { className: 'image-field' + (type === 'checkbox' ? ' image-check' : type === 'color' ? ' image-color' : '') }, label,
                h('input', {
                    type, value: type === 'checkbox' ? undefined : settings[key], checked: type === 'checkbox' ? settings[key] : undefined,
                    disabled, onChange: event => update(type === 'checkbox' ? event.target.checked : event.target.value), ...inputOptions
                }));
        };
        const select = (label, key, choices, options = {}) => h('label', { className: 'image-field' }, label,
            h(PillSelect, {
                disabled, value: settings[key], ariaLabel: label,
                options: choices.map(([value, text]) => ({ value, label: text })),
                onChange: value => {
                    const applied = () => { if (options.after) autoApply(() => options.after(value)); };
                    const font = key === 'fontFamily'
                        ? [...window.DailyPdfTools.FONT_CHOICES, ...OPEN_FONTS, ...GOOGLE_FONTS, ...customFonts].find(item => item.family === value)
                        : null;
                    if (font && (font.load || font.google || OPEN_FONTS.some(item => item.family === value))) run('Loading font...', async () => {
                        await ensureFont(font); config(key, value); applied();
                    });
                    else { config(key, value); applied(); }
                }
            }));
        const row = (...children) => h('div', { className: 'image-row' }, ...children);
        const actions = (...children) => h('div', { className: 'image-actions' }, ...children);
        const preset = (width, height) => {
            config('width', width); config('height', height); config('fit', 'cover'); config('dpi', 300); setRatio('custom');
            if (active) { doc().dpi = 300; commit(); startCrop('custom', width / height); }
        };
        const cropField = (label, key) => h('div', { className: 'image-field' }, h('span', null, label),
            numeric(label, Math.round(crop[key]), next => {
                const number = Number(next);
                if (Number.isFinite(number)) { setRatio('free'); setCrop(cropBounds({ ...crop, [key]: number }, size.width, size.height)); }
            }, {
                min: key === 'x' || key === 'y' ? 0 : 1,
                max: key === 'x' ? size.width - 1 : key === 'y' ? size.height - 1 : key === 'width' ? size.width - crop.x : size.height - crop.y
            }));
        const tabs = [['geometry', 'Geometry', 'Crop'], ['adjust', 'Adjust', 'SlidersHorizontal'], ['background', 'Background', 'Eraser'],
        ['annotate', 'Annotate', 'Type'], ['effects', 'Effects', 'Sparkles'], ['layout', 'Layout', 'LayoutGrid'],
        ['design', 'Design', 'Shapes'], ['layers', 'Layers', 'Layers'], ['creator', 'Creator', 'Clapperboard'],
        ['collage', 'Collage', 'LayoutGrid'], ['export', 'Export', 'Download']];
        return h(Panel, { title: 'Image Editor', icon: 'Image', onClose: close, initW: 1200, initH: 780, storageKey: 'image-editor', className: 'image-window image-background-' + theme, panelRef },
            h('input', {
                ref: fontInput, type: 'file', hidden: true, accept: '.ttf,.otf,.woff,.woff2',
                onChange: event => { const file = event.target.files[0]; event.target.value = ''; if (file) importFont(file); }
            }),
            h('input', {
                ref: input, type: 'file', hidden: true, multiple: true, accept: '.png,.jpg,.jpeg,.webp,.heic,.heif,.gif,.bmp,.avif,.pdf,.psd',
                onChange: event => { const files = [...event.target.files]; event.target.value = ''; importFiles(files); }
            }),
            h('input', {
                ref: overlayInput, type: 'file', hidden: true, accept: '.png,.jpg,.jpeg,.webp,.heic,.heif',
                onChange: event => { const files = [...event.target.files]; event.target.value = ''; importFiles(files, true); }
            }),
            h('input', {
                ref: logoInput, type: 'file', hidden: true, accept: '.png,.jpg,.jpeg,.webp,.svg',
                onChange: event => { const file = event.target.files[0]; event.target.value = ''; if (file) importBrandLogo(file); }
            }),
            h('input', {
                ref: videoInput, type: 'file', hidden: true, accept: 'video/*',
                onChange: event => { const file = event.target.files[0]; event.target.value = ''; if (file) loadVideo(file); }
            }),
            h('div', { className: 'image-commandbar' },
                h('div', { className: 'image-toolbar', role: 'toolbar', 'aria-label': 'Image actions' },
                    button('Open images', () => input.current.click(), !ready || !!busy, 'FolderOpen'),
                    button('Undo', () => undo(-1), disabled || !value?.index, 'Undo2'),
                    button('Redo', () => undo(1), disabled || value?.index >= value?.history.length - 1, 'Redo2')),
                h('div', { className: 'image-tabs', role: 'tablist', 'aria-label': 'Image tools' },
                    tabs.map(([id, label, icon]) => h('button', {
                        key: id, role: 'tab', id: 'image-tab-' + id, 'aria-controls': 'image-inspector', 'aria-selected': tab === id,
                        disabled: !!busy,
                        onClick: () => { setTab(id); setInspectorOpen(true); setEditSource(false); setRegionMode(null); setBrushMode(false); if (id !== 'geometry') setCrop(null); if (editor.current) editor.current.isDrawingMode = false; }
                    },
                        h(Icon, { name: icon, size: 16 }), label))),
                h('div', { className: 'image-view-controls', role: 'toolbar', 'aria-label': 'Image view' },
                    button('Zoom out', () => displayZoom(Math.max(.05, zoom / 1.25))),
                    h('span', { className: 'image-zoom' }, Math.round(zoom * 100) + '%'),
                    button('Zoom in', () => displayZoom(Math.min(4, zoom * 1.25))),
                    button('Fit', () => displayZoom(fitZoom(size.width, size.height))),
                    h('button', {
                        type: 'button', className: 'btn', disabled: disabled || !value,
                        title: 'Hold to show original', 'aria-label': 'Compare original', 'aria-pressed': compareOriginal,
                        onPointerDown: event => { event.preventDefault(); setOriginalCompare(true); },
                        onPointerUp: () => setOriginalCompare(false),
                        onPointerLeave: () => setOriginalCompare(false),
                        onPointerCancel: () => setOriginalCompare(false),
                        onBlur: () => setOriginalCompare(false),
                        onKeyDown: event => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); setOriginalCompare(true); } },
                        onKeyUp: event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); setOriginalCompare(false); } }
                    }, compareOriginal ? 'Original' : 'Compare original'))),
            error && h('div', { className: 'image-error', role: 'alert' }, error),
            h('div', { className: 'image-layout', 'aria-busy': !!busy },
                h('aside', { className: 'image-assets', 'aria-label': 'Images in export order' }, items.map((item, index) =>
                    h('button', {
                        key: item.id, className: 'image-asset' + (active === item.id ? ' active' : ''), disabled: !!busy, 'aria-pressed': active === item.id,
                        onClick: () => run('Opening image...', () => choose(item.id))
                    },
                        h('img', { src: item.thumbnail, alt: '' }), h('span', null, (index + 1) + '. ' + item.name)))),
                h('div', {
                    className: 'image-stage', ref: stage, onDragOver: event => { event.preventDefault(); },
                    onDrop: event => { event.preventDefault(); if (ready && !busy) importFiles([...event.dataTransfer.files]); }
                },
                    !active && h('div', { className: 'image-empty' },
                        button('Open images', () => input.current.click(), !ready || !!busy, 'ImagePlus'),
                        h('span', null, 'Drop images')),
                    h('div', { className: 'image-sheet', style: { width: Math.max(1, Math.round(size.width * zoom)), height: Math.max(1, Math.round(size.height * zoom)), display: active ? 'block' : 'none', pointerEvents: busy ? 'none' : undefined } },
                        h('canvas', { ref: canvasNode }),
                        showGrid && h('div', {
                            className: 'image-grid-overlay', 'aria-hidden': 'true',
                            style: { backgroundSize: Math.max(8, 50 * zoom) + 'px ' + Math.max(8, 50 * zoom) + 'px' }
                        }),
                        settings.showSafeZones && settings.safeZone && safeZoneFor(settings.safeZone) && h('div', { className: 'image-safe-zones', 'aria-hidden': 'true' },
                            safeZoneFor(settings.safeZone).areas.map((area, index) => h('div', {
                                key: index, className: 'image-safe-zone',
                                style: { left: area.x * 100 + '%', top: area.y * 100 + '%', width: area.width * 100 + '%', height: area.height * 100 + '%' }
                            }, h('span', null, area.name)))),
                        guides.x.map((guide, index) => h('div', { key: 'gx' + index, className: 'image-guide vertical', style: { left: guide * 100 + '%' } })),
                        guides.y.map((guide, index) => h('div', { key: 'gy' + index, className: 'image-guide horizontal', style: { top: guide * 100 + '%' } })),
                        snapGuide.x !== null && h('div', { className: 'image-guide snap vertical', style: { left: (snapGuide.x / Math.max(1, size.width)) * 100 + '%' } }),
                        snapGuide.y !== null && h('div', { className: 'image-guide snap horizontal', style: { top: (snapGuide.y / Math.max(1, size.height)) * 100 + '%' } }),
                        showRulers && h('div', { className: 'image-ruler horizontal', 'aria-hidden': 'true' },
                            [0, .25, .5, .75, 1].map((part, index) => h('span', { key: index, style: { left: part * 100 + '%' } }, Math.round(part * size.width)))),
                        showRulers && h('div', { className: 'image-ruler vertical', 'aria-hidden': 'true' },
                            [0, .25, .5, .75, 1].map((part, index) => h('span', { key: index, style: { top: part * 100 + '%' } }, Math.round(part * size.height)))),
                        regionMode && h('div', {
                            className: 'image-region-draw', 'aria-hidden': 'true',
                            onPointerDown: beginRegion, onPointerMove: moveRegion, onPointerUp: endRegion,
                            onPointerCancel: () => { regionDrag.current = null; }
                        }),
                        crop && regionMode && h('div', { className: 'image-region-actions' },
                            button(regionMode === 'text' ? 'Recognize selected text' : 'Use blur region', applyRegion),
                            button('Cancel', () => { setCrop(null); setRegionMode(null); })),
                        brushMode && h('canvas', {
                            ref: brushPreview, className: 'image-brush-mask', 'aria-label': 'Paint a blur mask',
                            onPointerDown: beginBrush, onPointerMove: moveBrush, onPointerUp: endBrush,
                            onPointerCancel: endBrush, onPointerLeave: endBrush
                        }),
                        brushMode && h('div', { className: 'image-region-actions' },
                            button('Blur painted area', applyBrushBlur),
                            button('Clear mask', clearBrush),
                            button('Done', () => { setBrushMode(false); setNote(''); })),
                        editSource && h('div', { className: 'image-text-targets' }, textTargets.map(target =>
                            h('button', {
                                key: target.id, type: 'button', title: 'Edit: ' + target.text, 'aria-label': 'Edit: ' + target.text,
                                style: { left: target.x * zoom, top: target.y * zoom, width: target.width * zoom, height: target.height * zoom },
                                onClick: () => replaceSourceText(target)
                            }))),
                        crop && h('div', { className: 'image-crop-clip' }, h('div', {
                            className: 'image-crop',
                            style: { left: crop.x * zoom, top: crop.y * zoom, width: crop.width * zoom, height: crop.height * zoom },
                            onPointerDown: event => pointerDown(event, null), onPointerMove: pointerMove,
                            onPointerUp: () => { cropDrag.current = null; }, onPointerCancel: () => { cropDrag.current = null; }
                        },
                            ['nw', 'ne', 'sw', 'se'].map(handle => h('span', {
                                key: handle, className: 'image-crop-handle ' + handle,
                                onPointerDown: event => pointerDown(event, handle)
                            })))))),
                h('aside', { className: 'image-inspector' + (inspectorOpen ? ' image-inspector-open' : ''), id: 'image-inspector', role: 'tabpanel', 'aria-labelledby': 'image-tab-' + tab, key: tab },
                    h('button', { className: 'image-inspector-toggle', type: 'button', 'aria-expanded': inspectorOpen, onClick: () => setInspectorOpen(open => !open) }, (tabs.find(item => item[0] === tab) || [])[1] || 'Tools'),
                    tab === 'geometry' && h(React.Fragment, null,
                        h('h4', null, 'Crop & aspect ratio'),
                        h('label', { className: 'image-field' }, 'Crop ratio', h(PillSelect, { value: ratio, disabled, ariaLabel: 'Crop ratio', onChange: value => { setRatio(value); startCrop(value); },
                            options: [['free', 'Freeform'], ['1', 'Square 1:1'], [String(4 / 3), '4:3'], [String(3 / 4), '3:4'], [String(16 / 9), '16:9'], [String(9 / 16), '9:16'], ['custom', 'Custom width / height']].map(([value, label]) => ({ value, label })) })),
                        !crop && button('Show crop box', () => startCrop()),
                        crop && h(React.Fragment, null, row(cropField('X (px)', 'x'), cropField('Y (px)', 'y')), row(cropField('Width (px)', 'width'), cropField('Height (px)', 'height')),
                            actions(button('Crop image', applyCrop), button('Cancel', () => setCrop(null)))),
                        h('h4', null, 'Resize'),
                        row(field('Width (px)', 'width', 'number', { min: 1 }), field('Height (px)', 'height', 'number', { min: 1 })),
                        select('Fit', 'fit', [['contain', 'Contain'], ['cover', 'Cover'], ['stretch', 'Stretch']]),
                        button('Resize', applyResize),
                        h('h4', null, 'Passport / ID presets'),
                        actions(button('35 x 45 mm', () => preset(413, 531)), button('2 x 2 inches', () => preset(600, 600))),
                        h('h4', null, 'Rotate & flip'), field('Rotation (degrees)', 'angle'),
                        actions(button('Rotate', () => transform('rotate')), button('Flip H', () => transform('flipX')), button('Flip V', () => transform('flipY'))),
                        field('Print density (DPI)', 'dpi', 'number', { min: 1, max: 2400, after: applyDpi })),
                    tab === 'adjust' && h(React.Fragment, null,
                        field('Brightness (%)', 'brightness', 'range', { min: 0, max: 200 }), field('Contrast (%)', 'contrast', 'range', { min: 0, max: 200 }),
                        field('Saturation (%)', 'saturation', 'range', { min: 0, max: 200 }),
                        field('Warmth', 'warmth', 'range', { min: -100, max: 100 }), field('Tint', 'tint', 'range', { min: -100, max: 100 }),
                        field('Highlights', 'highlights', 'range', { min: -100, max: 100 }), field('Shadows', 'shadows', 'range', { min: -100, max: 100 }),
                        field('Vignette (%)', 'vignette', 'range', { min: 0, max: 100 }),
                        field('Blur (px)', 'blur', 'range', { min: 0, max: 40 }),
                        actions(button('Select blur region', () => chooseRegion('blur')), button('Blur whole image', () => {
                            doc().blurRegion = null; previewPending.current = true; flushPreview(); commit(); setCrop(null); setRegionMode(null);
                        })),
                        h('h4', null, 'Manual brush blur'),
                        field('Brush size (px)', 'brushSize', 'range', { min: 8, max: 300 }),
                        actions(button(brushMode ? 'Stop brush mask' : 'Brush blur mask', toggleBrush),
                            button('Blur painted area', applyBrushBlur, disabled || !brushMode),
                            button('Clear brush mask', clearBrush, disabled || !brushMode)),
                        h('span', { className: 'image-hint' }, 'Paint over the background with the brush, then choose Blur painted area to apply a Gaussian blur only where you painted.'),
                        field('Sharpen (%)', 'sharpen', 'range', { min: 0, max: 100 }),
                        field('Pixelate (px)', 'pixel', 'range', { min: 1, max: 200 }),
                        h('h4', null, 'Filters'),
                        select('Filter', 'filter', FILTER_CHOICES),
                        field('Intensity (%)', 'intensity', 'range', { min: 0, max: 100 }),
                        button('Reset adjustments', () => {
                            doc().adjustments = { ...ADJUSTMENTS }; doc().blurRegion = null; previewPending.current = true;
                            setCrop(null); setRegionMode(null);
                            setSettings(previous => ({ ...previous, ...ADJUSTMENTS })); flushPreview(); commit();
                        })),
                    tab === 'background' && h(React.Fragment, null,
                        field('Transparent background', 'transparent', 'checkbox'), field('Background color', 'background', 'color'),
                        button('Remove background', () => background(true)),
                        button('Fill transparent areas', () => background(false), disabled || settings.transparent),
                        h('h4', null, 'Border & corners'), field('Frame color', 'color', 'color'), field('Border width (px)', 'border', 'number', { min: 0, max: 2000 }),
                        button('Add border / frame', () => frame('border')), field('Corner radius (px)', 'radius', 'number', { min: 0 }),
                        button('Round corners', () => frame('round'))),
                    tab === 'annotate' && h(React.Fragment, null,
                        h('h4', null, 'Image text'),
                        actions(button('Edit image text', () => {
                            if (textTargets.length) { setEditSource(previous => !previous); setCrop(null); c.isDrawingMode = false; }
                            else detectText();
                        }), button('Rescan text', detectText, disabled, 'ScanText')),
                        button('Select text area', () => chooseRegion('text')),
                        h('span', { className: 'image-hint' }, 'Drag a box over the text on the image. Recognized words become editable layers with the original font where possible.'),
                        manualText && h('div', { className: 'image-manual-text' },
                            field('Cover color', 'background', 'color'), field('Text color', 'color', 'color'),
                            button('Replace text', () => replaceSourceText(manualText, true))),
                        h('h4', null, 'Text & watermark'),
                        field('Text / watermark', 'text', 'text'), select('Font', 'fontFamily',
                            [...window.DailyPdfTools.FONT_CHOICES, ...OPEN_FONTS, ...customFonts].map(font => [font.family, font.label]), { after: () => applyTextStyle() }),
                        actions(button('Import font', () => fontInput.current.click(), disabled, 'Upload'),
                            button('Scan installed fonts', scanInstalledFonts, disabled, 'ScanText')),
                        select('Weight', 'fontWeight', [['normal', 'Regular'], ['300', 'Light'], ['400', 'Normal'], ['500', 'Medium'],
                        ['600', 'Semibold'], ['bold', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']], { after: () => applyTextStyle() }),
                        actions(...[['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'], ['linethrough', 'Strikethrough']].map(([kind, icon]) =>
                            h('button', {
                                key: kind, type: 'button', className: 'btn image-icon-button', title: icon, 'aria-label': icon, disabled,
                                'aria-pressed': kind === 'bold' ? settings.fontWeight === 'bold' || Number(settings.fontWeight) >= 600 : kind === 'italic' ? settings.fontStyle === 'italic' : !!settings[kind],
                                onClick: () => toggleTextStyle(kind)
                            }, h(Icon, { name: icon, size: 16 })))),
                        pendingFont && h('div', { className: 'image-manual-text', role: 'status' },
                            h('span', { className: 'image-hint' }, 'Original font not confidently identified. Pick a visual match below, choose a font and weight above, or import the original font.'),
                            h('span', { style: { fontFamily: settings.fontFamily, fontWeight: settings.fontWeight, fontStyle: settings.fontStyle } }, pendingFont.target.text),
                            pendingFont.candidates?.length > 0 && h('div', { className: 'image-font-candidates' }, pendingFont.candidates.map((candidate, index) =>
                                h('button', {
                                    key: index, type: 'button', className: 'btn image-font-candidate',
                                    title: candidate.label + ' · ' + Math.round(candidate.confidence * 100) + '%',
                                    onClick: () => replaceSourceText(pendingFont.target, false, { ...pendingFont, suggestion: candidate })
                                },
                                    h('span', { style: { fontFamily: candidate.fontFamily, fontWeight: candidate.fontWeight, fontStyle: candidate.fontStyle } }, pendingFont.target.text),
                                    h('small', null, candidate.label + ' · ' + Math.round(candidate.confidence * 100) + '%')))),
                            actions(button('Confirm font & edit', () => replaceSourceText(pendingFont.target, false, {
                                ...pendingFont, suggestion: {
                                    ...(pendingFont.suggestion || {}), fontFamily: settings.fontFamily,
                                    fontWeight: settings.fontWeight, fontStyle: settings.fontStyle, fontSize: settings.fontSize
                                }
                            })), button('Cancel font selection', () => { setPendingFont(null); setNote(''); }))),
                        select('Alignment', 'textAlign', [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justify']], { after: () => applyTextStyle() }),
                        row(field('Line height', 'lineHeight', 'number', { min: .5, max: 5, step: .01, after: () => applyTextStyle() }),
                            field('Letter spacing', 'charSpacing', 'number', { min: -100, max: 1000, after: () => applyTextStyle() })),
                        row(field('Size (px)', 'fontSize', 'number', { min: 1, max: 2000, after: () => applyTextStyle() }), field('Color', 'color', 'color', { after: () => applyTextStyle('text-style', true) })),
                        field('Opacity (%)', 'opacity', 'range', { min: 1, max: 100, after: () => applyTextStyle() }),
                        actions(button('Add text', () => insertText(false)), button('Watermark', () => insertText(true))),
                        actions(button('Edit selected text', editSelectedText, disabled || selection?.type !== 'i-text'),
                            button('Update text', () => run('Updating text...', async () => {
                                selection.set('text', settings.text);
                                if (selection.replacementSlot) fitReplacementText(selection);
                                selection.setCoords(); c.renderAll(); commit();
                            }), disabled || selection?.type !== 'i-text')),
                        field('Stroke width (px)', 'stroke', 'number', { min: 1, max: 200, after: () => applyTextStyle() }),
                        h('div', { className: 'image-actions image-annotation-tools', role: 'toolbar', 'aria-label': 'Annotation tools' },
                            button('Rectangle', () => insertShape(false)), button('Ellipse', () => insertShape(true)),
                            button('Draw', () => run('Setting drawing tool...', async () => {
                                const width = numericSetting('stroke', 'Stroke width', 1, 200);
                                setCrop(null); c.isDrawingMode = !c.isDrawingMode; c.freeDrawingBrush.color = settings.color;
                                c.freeDrawingBrush.width = width; setRevision(previous => previous + 1);
                            })), button('Select', () => { c.isDrawingMode = false; setRevision(previous => previous + 1); }),
                            button('Insert image overlay', () => overlayInput.current.click()),
                            button('Delete', removeSelection, disabled || !selection), button('Duplicate', () => run('Duplicating layer...', async () => {
                                const object = c.getActiveObject(); if (!object) return;
                                await new Promise(resolve => object.clone(clone => {
                                    clone.set({
                                        left: object.left + 20, top: object.top + 20, replacementMask: undefined,
                                        replacementTarget: undefined, replacementSlot: undefined
                                    });
                                    addObject(clone); resolve();
                                }));
                            }), disabled || !selection)),
                        h('h4', null, 'Layers'), [...(c?.getObjects() || [])].filter(object => object.selectable !== false || object.isEditing).reverse().map((object, index) => h('div', { className: 'image-layer', key: index },
                            button(object.text || object.type, () => { c.isDrawingMode = false; c.setActiveObject(object); c.renderAll(); setRevision(previous => previous + 1); }),
                            button('Up', () => { c.bringForward(object); c.renderAll(); commit(); }), button('Down', () => { c.sendBackwards(object); c.renderAll(); commit(); })))),
                    tab === 'effects' && h(React.Fragment, null,
                        h('h4', null, 'Film & retro'),
                        field('Film grain (%)', 'grain', 'range', { min: 0, max: 100 }),
                        button('Add film grain', addFilmGrain),
                        field('Light leaks (%)', 'leak', 'range', { min: 0, max: 100 }),
                        button('Add light leak', addLightLeak),
                        field('Dust & scratches (%)', 'dust', 'range', { min: 0, max: 100 }),
                        button('Add dust & scratches', addDust),
                        h('h4', null, 'Date stamp · VT323 (OFL)'),
                        field('Stamp text', 'stampText', 'text'),
                        row(field('Size (px)', 'stampSize', 'number', { min: 8, max: 400 }), field('Color', 'stampColor', 'color')),
                        button('Add date stamp', addDateStamp),
                        h('h4', null, 'VHS, glitch & chromatic'),
                        field('RGB channel offset (px)', 'glitch', 'range', { min: 0, max: 40 }),
                        field('Glitch strength (%)', 'glitchAmount', 'range', { min: 0, max: 100 }),
                        field('Scanlines (%)', 'scanlines', 'range', { min: 0, max: 100 }),
                        actions(button('Chromatic aberration', addChromatic), button('VHS', addVhs), button('Glitch', addGlitch)),
                        h('h4', null, 'Halftone, mosaic & pixels'),
                        field('Halftone cell (px)', 'halftone', 'range', { min: 2, max: 40 }),
                        field('Mosaic block (px)', 'mosaic', 'range', { min: 2, max: 80 }),
                        field('Pixelate block (px)', 'pixelBlock', 'range', { min: 2, max: 80 }),
                        actions(button('Halftone', addHalftone), button('Mosaic', addMosaic), button('Pixelate', addPixelate)),
                        h('h4', null, 'Stickers · local SVG'),
                        actions(...STICKERS.map(sticker => button(sticker.label, () => addSticker(sticker.id), disabled, undefined, sticker.id))),
                        h('span', { className: 'image-hint' }, 'Stickers use the current text color. Sparkles, hearts and stars are drawn locally as SVG, with no external assets.')),
                    tab === 'layout' && h(React.Fragment, null,
                        h('h4', null, 'Frames'),
                        field('Polaroid caption', 'frameCaption', 'text'),
                        button('Polaroid frame', addPolaroid),
                        actions(button('Film strip', addFilmStrip), button('Phone frame', addPhoneFrame), button('Photobooth strip', addPhotobooth)),
                        h('h4', null, 'Grid templates'),
                        select('Template', 'gridTemplate', Object.entries(GRID_TEMPLATES).map(([id, template]) => [id, template.name])),
                        row(field('Cell width (px)', 'cellWidth', 'number', { min: 1 }), field('Cell height (px)', 'cellHeight', 'number', { min: 1 })),
                        row(field('Gap (px)', 'gap', 'number', { min: 0, max: 500 }), field('Corner radius (px)', 'gridRadius', 'number', { min: 0, max: 500 })),
                        field('Transparent gaps', 'transparent', 'checkbox'), field('Gap background', 'background', 'color'),
                        button('Create template collage', gridCollage, disabled || items.length < 2),
                        h('h4', null, 'Carousel & panorama splitter'),
                        row(field('Slices', 'slices', 'number', { min: 2, max: 50 }),
                            select('Direction', 'sliceDirection', [['vertical', 'Vertical slices'], ['horizontal', 'Horizontal strips']])),
                        button('Split into equal slices', splitImage),
                        h('h4', null, 'Wallpaper maker'),
                        ...WALLPAPER_PRESETS.map(preset => button(preset.label, () => makeWallpaper(preset.width, preset.height), disabled, undefined, preset.label)),
                        h('h4', null, 'Meme maker · Anton (OFL)'),
                        field('Top text', 'memeTop', 'text'), field('Bottom text', 'memeBottom', 'text'),
                        field('Text size (px)', 'memeSize', 'number', { min: 8, max: 500 }),
                        button('Add meme text', addMeme),
                        h('span', { className: 'image-hint' }, 'Impact-style uppercase text with a thick outline. Anton is loaded from Google Fonts when needed.')),
                    tab === 'design' && h(React.Fragment, null,
                        h('h4', null, 'Artboards & aspect ratio'),
                        select('Artboard', 'artboard', Object.entries(ARTBOARDS).map(([id, artboard]) => [id, artboard.label]), { after: id => applyArtboard(id) }),
                        select('Resize fit', 'artboardFit', [['cover', 'Cover (fill)'], ['contain', 'Contain (fit)']], { after: () => applyArtboard(settingsRef.current.artboard) }),
                        actions(button('1:1', () => switchAspect(1)), button('4:5', () => switchAspect(4 / 5)),
                            button('9:16', () => switchAspect(9 / 16)), button('16:9', () => switchAspect(16 / 9))),
                        h('h4', null, 'Shapes & pen'),
                        actions(button('Rectangle', () => insertProShape('rect')), button('Rounded', () => insertProShape('rounded')),
                            button('Circle', () => insertProShape('circle')), button('Triangle', () => insertProShape('triangle'))),
                        actions(button('Pentagon', () => insertProShape('pentagon')), button('Hexagon', () => insertProShape('hexagon')),
                            button('Star', () => insertProShape('star')), button('Line', () => insertProShape('line')), button('Arrow', () => insertProShape('arrow'))),
                        field('Corner radius (px)', 'radius', 'number', { min: 0, max: 1000 }),
                        actions(button(penMode.current ? 'Pen active' : 'Pen path', togglePen), button('Finish path', finishPen),
                            h('span', { className: 'image-hint' }, 'Pen: click points, then double-click or Finish path.')),
                        h('h4', null, 'Fill & gradient'),
                        select('Gradient', 'gradientType', [['linear', 'Linear'], ['radial', 'Radial']], { after: () => applyGradient() }),
                        row(field('Angle', 'gradientAngle', 'range', { min: 0, max: 360, after: () => applyGradient() }), field('Stops', 'gradStops', 'number', { min: 2, max: 3, after: () => applyGradient() })),
                        row(field('Start', 'gradStart', 'color', { after: () => applyGradient() }), field('End', 'gradEnd', 'color', { after: () => applyGradient() })),
                        field('Middle color', 'gradMid', 'color', { after: () => applyGradient() }), field('Middle offset (%)', 'gradMidOffset', 'range', { min: 1, max: 99, after: () => applyGradient() }),
                        h('h4', null, 'Shadow, glow & stroke'),
                        row(field('Shadow color', 'shadowColor', 'color', { after: () => applyShadow() }), field('Opacity (%)', 'shadowOpacity', 'range', { min: 0, max: 100, after: () => applyShadow() })),
                        row(field('Blur', 'shadowBlur', 'range', { min: 0, max: 100, after: () => applyShadow() }), field('Offset X', 'shadowX', 'range', { min: -100, max: 100, after: () => applyShadow() })),
                        field('Offset Y', 'shadowY', 'range', { min: -100, max: 100, after: () => applyShadow() }),
                        row(field('Glow color', 'glowColor', 'color', { after: () => applyGlow() }), field('Glow blur', 'glowBlur', 'range', { min: 0, max: 100, after: () => applyGlow() })),
                        button('Clear effects', clearLayerEffects),
                        field('Stroke width (px)', 'effectStroke', 'number', { min: 0, max: 200, after: () => applyEffectStroke() }),
                        h('h4', null, 'Masks & clipping'),
                        select('Clip shape', 'clipShape', [['rect', 'Rectangle / rounded'], ['circle', 'Circle'], ['star', 'Star'], ['text', 'Text']], { after: kind => clipSelection(kind) }),
                        actions(button('Clip to top layer', clipToTopLayer)),
                        h('span', { className: 'image-hint' }, 'Clipping keeps the original layer editable. Select the image and a shape together for Clip to top layer.'),
                        h('h4', null, 'Text studio'),
                        field('Google Fonts search', 'fontSearch', 'text'),
                        actions(button('Load font', loadSearchedFont), button('Curved text', addArcText)),
                        row(field('Arc radius', 'arcRadius', 'range', { min: 40, max: 900 }), field('Arc spread', 'arcSpread', 'range', { min: 30, max: 350 })),
                        row(field('Highlight word #', 'highlightWord', 'number', { min: 0, max: 50 }), field('Highlight color', 'highlightColor', 'color')),
                        button('Highlight word in selection', highlightWord),
                        actions(...Object.entries(TEXT_PRESETS).map(([id, preset]) => button(preset.label, () => applyTextPreset(id)))),
                        h('h4', null, 'Color tools'),
                        field('HEX / RGB / HSL', 'colorInput', 'text', { after: value => { if (parseColor(value)) applyColorInput(value); } }),
                        actions(button('Eyedropper', pickColor), button('Palette from image', paletteFromImage)),
                        h('div', { className: 'image-swatches' }, swatches.map(color => h('button', {
                            key: color, type: 'button', className: 'image-swatch' + (String(settings.color).toLowerCase() === color.toLowerCase() ? ' active' : ''),
                            style: { background: color }, title: color, 'aria-label': 'Use ' + color,
                            onClick: () => applyBrandColor(color)
                        }))),
                        actions(button('Save current swatch', () => addSwatch(settings.color)), button('Clear swatches', () => persistSwatches([]))),
                        row(field('Contrast text', 'contrastA', 'color'), field('Contrast background', 'contrastB', 'color')),
                        h('span', { className: 'image-contrast' }, (() => {
                            const ratio = contrastRatio(settings.contrastA, settings.contrastB);
                            if (!Number.isFinite(ratio)) return 'Enter two valid colors.';
                            return ratio.toFixed(2) + ':1 | ' + (ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA large text only' : 'Fails WCAG');
                        })()),
                        h('h4', null, 'Rulers, grid & guides'),
                        h('label', { className: 'image-check' }, 'Show grid', h('input', { type: 'checkbox', checked: showGrid, onChange: event => setShowGrid(event.target.checked) })),
                        h('label', { className: 'image-check' }, 'Show rulers', h('input', { type: 'checkbox', checked: showRulers, onChange: event => setShowRulers(event.target.checked) })),
                        h('label', { className: 'image-check' }, 'Smart snapping', h('input', { type: 'checkbox', checked: snap, onChange: event => setSnap(event.target.checked) })),
                        actions(button('Add vertical guide', () => addGuide('x')), button('Add horizontal guide', () => addGuide('y')), button('Clear guides', clearGuides)),
                        h('h4', null, 'Brand kit'),
                        h('label', { className: 'image-field' }, 'Brand name', h('input', {
                            value: brand.name, onChange: event => persistBrand({ ...brand, name: event.target.value })
                        })),
                        actions(button('Save current color', saveBrandColor), button('Save current font', saveBrandFont), button('Upload logo', () => logoInput.current.click())),
                        brand.colors.length > 0 && h('div', { className: 'image-swatches' }, brand.colors.map(color => h('button', {
                            key: color, type: 'button', className: 'image-swatch', style: { background: color }, title: color,
                            onClick: () => applyBrandColor(color)
                        }))),
                        brand.fonts.length > 0 && h('div', { className: 'image-actions' }, brand.fonts.map(font => h('button', {
                            key: font, type: 'button', className: 'btn', onClick: () => setSettings(previous => ({ ...previous, fontFamily: font }))
                        }, font))),
                        button('Add brand logo', addBrandLogo),
                        h('h4', null, 'Version history & autosave'),
                        h('div', { className: 'image-history-list' }, (value?.history || []).map((state, index) => h('div', {
                            key: index, className: 'image-history-row' + (value.index === index ? ' active' : '')
                        }, h('span', null, 'v' + (index + 1)), h('small', null, state.base.width + ' x ' + state.base.height),
                            button('Restore', () => run('Restoring version...', async () => {
                                value.index = index; commitGroup.current = null; await renderState(state, true); dirty.current = true;
                            }))))),
                        h('span', { className: 'image-hint' }, autoSavedAt ? 'Autosaved ' + new Date(autoSavedAt).toLocaleTimeString() : 'Autosave runs after each edit.'),
                        actions(button('Restore autosave', restoreAutosave, !ready || !!busy), button('Save now', saveAutosave))),
                    tab === 'layers' && h(React.Fragment, null,
                        h('h4', null, 'Layer stack'),
                        h('span', { className: 'image-hint' }, 'Top layers are listed first. Locked layers stay visible but cannot be moved.'),
                        selection && h('div', { className: 'image-layer-editor' },
                            h('label', { className: 'image-field' }, 'Layer name', h('input', {
                                value: settings.layerName, onChange: event => config('layerName', event.target.value),
                                onBlur: () => renameLayer(selection, settings.layerName)
                            })),
                            h('div', { className: 'image-field' }, h('span', null, 'Opacity (%)'), h('input', {
                                type: 'range', min: 1, max: 100, value: settings.layerOpacity,
                                onChange: event => { config('layerOpacity', event.target.value); setLayerOpacity(selection, event.target.value); }
                            })),
                            h('label', { className: 'image-field' }, 'Blend mode', h(PillSelect, {
                                value: settings.blend, ariaLabel: 'Blend mode',
                                options: [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'],
                                ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Color dodge'], ['color-burn', 'Color burn'],
                                ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'],
                                ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']]
                                    .map(([value, label]) => ({ value, label })),
                                onChange: value => { config('blend', value); setLayerBlend(selection, value); }
                            })),
                            actions(button('Group', groupSelection), button('Ungroup', ungroupSelection),
                                button('Duplicate', () => duplicateSelection(20)), button('Delete', removeSelection))),
                        h('h4', null, 'Align & distribute'),
                        actions(button('Left', () => applyAlign('left')), button('Center', () => applyAlign('hcenter')), button('Right', () => applyAlign('right')),
                            button('Top', () => applyAlign('top')), button('Middle', () => applyAlign('vcenter')), button('Bottom', () => applyAlign('bottom'))),
                        actions(button('Distribute H', () => applyDistribute('horizontal')), button('Distribute V', () => applyDistribute('vertical')),
                            button('Match size', matchSelectionSize)),
                        h('div', { className: 'image-layer-list' }, (c?.getObjects() || [])
                            .filter(object => !object.penMarker && !object.lineData?.maskName).reverse()
                            .map((object, index) => h('div', { key: index, className: 'image-layer-pro' + (object === selection ? ' active' : '') },
                                h('button', {
                                    type: 'button', className: 'image-layer-name', title: layerLabel(object),
                                    onClick: () => {
                                        c.isDrawingMode = false;
                                        if (object.selectable !== false) { c.setActiveObject(object); c.renderAll(); }
                                        setSettings(previous => ({
                                            ...previous, layerName: layerLabel(object),
                                            layerOpacity: Math.round((object.opacity ?? 1) * 100),
                                            blend: object.globalCompositeOperation || 'source-over'
                                        }));
                                        refreshLayers();
                                    }
                                }, h(Icon, { name: object.visible === false ? 'EyeOff' : 'Eye', size: 14 }), h('span', null, layerLabel(object))),
                                h('button', { type: 'button', className: 'image-mini', title: 'Hide or show', onClick: () => toggleLayerVisible(object) },
                                    h(Icon, { name: object.visible === false ? 'EyeOff' : 'Eye', size: 14 })),
                                h('button', { type: 'button', className: 'image-mini', title: object.locked ? 'Unlock' : 'Lock', onClick: () => toggleLayerLock(object) },
                                    h(Icon, { name: 'Lock', size: 14 })),
                                h('button', { type: 'button', className: 'image-mini', title: 'Move up', onClick: () => reorderLayer(object, 'up') }, h(Icon, { name: 'ArrowUp', size: 14 })),
                                h('button', { type: 'button', className: 'image-mini', title: 'Move down', onClick: () => reorderLayer(object, 'down') }, h(Icon, { name: 'ArrowDown', size: 14 })),
                                h('button', { type: 'button', className: 'image-mini', title: 'Bring to front', onClick: () => reorderLayer(object, 'top') }, h(Icon, { name: 'ChevronsUp', size: 14 })),
                                h('button', { type: 'button', className: 'image-mini', title: 'Send to back', onClick: () => reorderLayer(object, 'bottom') }, h(Icon, { name: 'ChevronsDown', size: 14 })),
                                h('button', { type: 'button', className: 'image-mini', title: 'Delete layer', onClick: () => { c.remove(object); c.renderAll(); commit(); refreshLayers(); } },
                                    h(Icon, { name: 'Trash2', size: 14 })))))),
                    tab === 'creator' && h(React.Fragment, null,
                        h('h4', null, 'Safe zones'),
                        select('Platform', 'safeZone', Object.entries(SAFE_ZONES).map(([id, zone]) => [id, zone.label])),
                        h('label', { className: 'image-check' }, 'Show safe-zone overlay', h('input', {
                            type: 'checkbox', checked: settings.showSafeZones, onChange: event => config('showSafeZones', event.target.checked)
                        })),
                        h('span', { className: 'image-hint' }, 'Shaded areas are covered by platform UI. Keep captions out of them.'),
                        h('h4', null, 'Frame grab from video'),
                        actions(button('Choose video', () => videoInput.current.click(), false)),
                        videoName && h('span', { className: 'image-hint' }, videoName + ' | ' + (videoDuration ? videoDuration.toFixed(1) + 's' : 'loading...')),
                        h('video', {
                            ref: video, className: 'image-video-preview', controls: true, playsInline: true,
                            onLoadedMetadata: event => { setVideoDuration(event.target.duration || 0); setVideoTime(event.target.currentTime || 0); },
                            onTimeUpdate: event => setVideoTime(event.target.currentTime || 0)
                        }),
                        h('label', { className: 'image-field' }, 'Frame time (s)',
                            h('input', {
                                type: 'range', min: 0, max: Math.max(1, videoDuration), step: 0.05, value: videoTime,
                                onChange: event => { const time = Number(event.target.value); setVideoTime(time); if (video.current) video.current.currentTime = time; }
                            }),
                            h('span', null, Number(videoTime).toFixed(2) + 's')),
                        actions(button('Grab current frame', grabFrame, !videoName)),
                        h('h4', null, 'Story & Reel templates'),
                        select('Template', 'storyTemplate', Object.entries(STORY_TEMPLATES).map(([id, template]) => [id, template.label])),
                        button('Create template', () => applyStoryTemplate(settings.storyTemplate)),
                        h('h4', null, 'Trending text'),
                        actions(...Object.entries(TEXT_PRESETS).map(([id, item]) => button(item.label, () => applyTextPreset(id)))),
                        row(field('Highlight word #', 'highlightWord', 'number', { min: 0, max: 50 }), field('Highlight color', 'highlightColor', 'color')),
                        button('Highlight word in selection', highlightWord),
                        h('h4', null, 'Quick overlays'),
                        select('Overlay', 'overlayKind', [['progress', 'Progress bar'], ['follow', 'Follow button'], ['subscribe', 'Subscribe button'], ['arrow', 'Arrow'], ['linkbio', 'Link in bio badge']]),
                        button('Add overlay', () => addQuickOverlay(settings.overlayKind)),
                        h('h4', null, 'Carousel & batch'),
                        actions(button('Duplicate slide', duplicateSlide), button('Match all slides', applyLookToAll)),
                        field('Watermark text', 'watermarkText', 'text'),
                        field('Watermark opacity (%)', 'watermarkOpacity', 'range', { min: 0, max: 100 }),
                        actions(button('Watermark all images', batchWatermark), button('Export all as ZIP', () => exportZip([1]))),
                        h('h4', null, 'Preset sharing'),
                        actions(button('Create preset link', makePresetLink), button('Show QR code', showPresetQr)),
                        h('label', { className: 'image-field' }, 'Preset link / code', h('input', {
                            value: presetLink, onChange: event => {
                                const value = event.target.value;
                                setPresetLink(value);
                                if (decodePreset(value)) autoApply(() => applyPresetLink(value));
                            }, placeholder: 'Paste a preset link'
                        })),
                        actions(button('Copy link', () => {
                            const url = presetLink || makePresetLink();
                            if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => setNote('Preset link copied')).catch(() => {});
                        })),
                        presetQr && h('img', { className: 'image-video-preview', src: presetQr, alt: 'Preset QR code' })),
                    tab === 'collage' && h(React.Fragment, null,
                        row(field('Columns', 'columns', 'number', { min: 1, max: 8 }), field('Gap (px)', 'gap', 'number', { min: 0, max: 500 })),
                        row(field('Cell width (px)', 'cellWidth', 'number', { min: 1 }), field('Cell height (px)', 'cellHeight', 'number', { min: 1 })),
                        field('Transparent gaps', 'transparent', 'checkbox'), field('Gap background', 'background', 'color'),
                        button('Create collage', collage, disabled || items.length < 2),
                        actions(button('Move image earlier', () => run('Reordering...', async () => {
                            const values = [...docs.current.entries()], index = values.findIndex(([id]) => id === active);
                            if (index > 0) { [values[index - 1], values[index]] = [values[index], values[index - 1]]; docs.current = new Map(values); refreshItems(); }
                        }), disabled || items[0]?.id === active), button('Move image later', () => run('Reordering...', async () => {
                            const values = [...docs.current.entries()], index = values.findIndex(([id]) => id === active);
                            if (index < values.length - 1) { [values[index + 1], values[index]] = [values[index], values[index + 1]]; docs.current = new Map(values); refreshItems(); }
                        }), disabled || items[items.length - 1]?.id === active)),
                        button('Remove current image', () => run('Removing image...', async () => {
                            if (!window.confirm('Remove this image and its edits?')) return;
                            docs.current.delete(active); current.current = null; setActive(null); refreshItems();
                            if (docs.current.size) await choose(docs.current.keys().next().value);
                            else { c.clear(); setSize({ width: 1, height: 1 }); }
                            dirty.current = true;
                        }))),
                    tab === 'export' && h(React.Fragment, null,
                        select('Format', 'format', [['png', 'PNG'], ['jpg', 'JPG'], ['jpeg', 'JPEG'], ['webp', 'WebP']]),
                        field('Auto optimize to size', 'autoSize', 'checkbox'),
                        !automaticExport && settings.format === 'png' && field('Lossless - preserve every pixel', 'lossless', 'checkbox'),
                        settings.autoSize && h('span', { className: 'image-hint' }, 'Keeps your selected format. Smaller dimensions only when needed to meet your limit.'),
                        !automaticExport && settings.format !== 'png' && field('Encoder quality (%)', 'quality', 'range', { min: 10, max: 100 }),
                        field('Export density (DPI)', 'dpi', 'number', { min: 1, max: 2400 }),
                        ['jpg', 'jpeg'].includes(settings.format) && field('JPEG transparency fill', 'background', 'color'),
                        h('h4', null, 'Compress below a size limit'),
                        row(field('Limit (optional)', 'limit', 'number', { min: 0, placeholder: 'No limit' }), select('Unit', 'unit', [['bytes', 'Bytes'], ['KB', 'KB (1,000 bytes)'], ['MB', 'MB (1,000,000 bytes)']])),
                        !automaticExport && settings.format !== 'png' && field('Minimum encoder quality (%)', 'minQuality', 'range', { min: 10, max: 100 }),
                        !automaticExport && (settings.format !== 'png' || !settings.lossless) && field('Allow smaller pixel dimensions', 'allowResize', 'checkbox'),
                        actions(button('Download image', () => exportImage()), button('Download all', () => exportImage(true))),
                        h('label', { className: 'image-field image-check' }, 'Remove EXIF',
                            h('input', { type: 'checkbox', checked: true, disabled: true })),
                        h('h4', null, 'Pro export formats'),
                        actions(button('Transparent PNG', () => run('Exporting transparent PNG...', async () => {
                            const source = scene();
                            const blob = await encode(source, MIME.png, 1);
                            download(blob, (doc()?.name || 'image') + '-transparent.png');
                            setNote('Transparent PNG downloaded');
                        })), button('SVG', exportSvg), button('PSD', exportPsd)),
                        actions(button('Export 1x', () => exportScaled(1)), button('Export 2x', () => exportScaled(2)), button('Export 3x', () => exportScaled(3))),
                        select('Batch ZIP size', 'exportScale', [['1', '1x'], ['2', '2x'], ['3', '3x'], ['all', '1x + 2x + 3x']]),
                        button('Download all as ZIP', () => exportZip(String(settings.exportScale) === 'all' ? [1, 2, 3] : [Number(settings.exportScale) || 1])),
                        h('h4', null, 'Images to PDF'), button('Download PDF', exportPdf)))),
            h('div', { className: 'image-status' },
                h('span', { className: 'image-title', title: value?.name }, value ? value.name + ' | ' + size.width + ' x ' + size.height + ' px' : ''),
                h('span', { role: 'status', 'aria-live': 'polite' }, busy || note)));
    };
})();
