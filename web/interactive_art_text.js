import { app } from "../../scripts/app.js";

const COLOR_WIDGETS = new Set(["primary_color", "secondary_color", "stroke_color"]);
const WATCHED_WIDGETS = new Set([
    "text",
    "font_source",
    "font_name",
    "custom_font_path",
    "font_size",
    "art_style",
    "primary_color",
    "secondary_color",
    "stroke_width",
    "stroke_color",
    "shadow_offset",
    "opacity",
    "pos_x",
    "pos_y",
    "scale",
    "rotation",
]);

const loadedPreviewFonts = new Map();
const pendingPreviewFonts = new Set();
const failedPreviewFonts = new Set();
let fontSeq = 0;

function ensurePreviewFontLoaded(fontSource, fontName, customFontPath, onLoaded) {
    const key = `${fontSource}|${fontName}|${customFontPath}`;
    if (loadedPreviewFonts.has(key)) {
        return { family: loadedPreviewFonts.get(key), error: false };
    }
    if (failedPreviewFonts.has(key)) {
        return { family: null, error: fontSource === "Custom Font Path" && Boolean(customFontPath?.trim()) };
    }
    if (!pendingPreviewFonts.has(key)) {
        pendingPreviewFonts.add(key);
        const familyId = `IATFont_${++fontSeq}`;
        const params = new URLSearchParams({
            font_source: fontSource || "System & Custom Fonts",
            font_name: fontName || "",
            custom_font_path: customFontPath || "",
        });
        const face = new FontFace(familyId, `url("/interactive_art_text/font?${params.toString()}")`);
        face.load()
            .then((loadedFace) => {
                document.fonts.add(loadedFace);
                loadedPreviewFonts.set(key, familyId);
                failedPreviewFonts.delete(key);
                onLoaded();
            })
            .catch(() => {
                failedPreviewFonts.add(key);
                onLoaded();
            })
            .finally(() => {
                pendingPreviewFonts.delete(key);
            });
    }
    return { family: null, error: false };
}

function scaleHexRgb(hex, factor) {
    const clean = parseHex(hex, "#FFFFFF").slice(1);
    const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
    const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
    const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
    return `rgb(${r},${g},${b})`;
}

function blendHexRgb(hex1, hex2, t) {
    const c1 = parseHex(hex1, "#FFFFFF").slice(1);
    const c2 = parseHex(hex2, "#00F0FF").slice(1);
    const r = Math.round(parseInt(c1.slice(0, 2), 16) * (1 - t) + parseInt(c2.slice(0, 2), 16) * t);
    const g = Math.round(parseInt(c1.slice(2, 4), 16) * (1 - t) + parseInt(c2.slice(2, 4), 16) * t);
    const b = Math.round(parseInt(c1.slice(4, 6), 16) * (1 - t) + parseInt(c2.slice(4, 6), 16) * t);
    return `rgb(${r},${g},${b})`;
}

const METALLIC_PREVIEW_SET = new Set([
    "Gold Metallic", "Chrome Silver", "Rose Gold Metallic",
    "Platinum Metallic", "Bronze Copper", "Titanium Dark", "Royal Amethyst", "Ruby Crimson",
]);

function resolveCustomPreviewGradient(artStyle, vPreset, primaryColor, secondaryColor) {
    const hasP = primaryColor !== "#FFFFFF";
    const hasS = secondaryColor !== "#00F0FF";
    if (!hasP && !hasS) {
        return { stops: vPreset.stops, glow: vPreset.glow };
    }
    const c1 = hasP ? primaryColor : vPreset.stops[0][1];
    const c2 = hasS ? secondaryColor : (hasP ? scaleHexRgb(c1, 0.65) : vPreset.stops[vPreset.stops.length - 1][1]);
    const stops = METALLIC_PREVIEW_SET.has(artStyle)
        ? [
            [0.0, scaleHexRgb(c1, 0.52)],
            [0.3, blendHexRgb(c1, "#FFFFFF", 0.3)],
            [0.49, "#FFFFFF"],
            [0.62, c2],
            [1.0, scaleHexRgb(c2, 0.45)],
        ]
        : [
            [0.0, c1],
            [0.5, blendHexRgb(c1, c2, 0.5)],
            [1.0, c2],
        ];
    const glow = vPreset.glow ? (hasS ? secondaryColor : primaryColor) : null;
    return { stops, glow };
}

function getWidget(node, name) {
    return node.widgets?.find((w) => w.name === name) || null;
}

function setWidgetValue(node, name, value) {
    const w = getWidget(node, name);
    if (!w) return;
    w.value = value;
    if (typeof w.callback === "function") {
        w.callback(value, app.canvas, node, [0, 0], null);
    }
    app.graph?.setDirtyCanvas(true, true);
}

function getFontFamilyFromName(fontName) {
    if (!fontName) return "sans-serif";
    const lower = fontName.toLowerCase();
    if (lower.includes("malgun")) return "'Malgun Gothic', sans-serif";
    if (lower.includes("nanumgothic")) return "'Nanum Gothic', 'Malgun Gothic', sans-serif";
    if (lower.includes("nanumsquare")) return "'NanumSquare', 'Malgun Gothic', sans-serif";
    if (lower.includes("gulim")) return "Gulim, 'Malgun Gothic', sans-serif";
    if (lower.includes("batang")) return "Batang, serif";
    if (lower.includes("arial")) return "Arial, sans-serif";
    if (lower.includes("impact")) return "Impact, sans-serif";
    if (lower.includes("times")) return "'Times New Roman', serif";
    return "'Malgun Gothic', Arial, sans-serif";
}

function parseHex(hex, fallback = "#FFFFFF") {
    if (typeof hex !== "string") return fallback;
    const s = hex.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
        return (
            "#" +
            s[1] + s[1] +
            s[2] + s[2] +
            s[3] + s[3]
        ).toUpperCase();
    }
    return fallback;
}

function hsvToHex(h, s, v) {
    const f = (n, k = (n + h / 60) % 6) => v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
    const toHex = (x) => Math.round(x * 255).toString(16).padStart(2, "0");
    return `#${toHex(f(5))}${toHex(f(3))}${toHex(f(1))}`.toUpperCase();
}

function hexToHsv(hex) {
    const clean = parseHex(hex, "#FFFFFF").slice(1);
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = Math.round(h * 60);
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
}

let activeColorPopup = null;
let activeOutsideHandler = null;

function closeColorPalettePopup() {
    if (activeOutsideHandler) {
        window.removeEventListener("pointerdown", activeOutsideHandler, true);
        activeOutsideHandler = null;
    }
    if (activeColorPopup) {
        activeColorPopup.remove();
        activeColorPopup = null;
    }
}

function openColorPalettePopup(currentHex, clientX, clientY, onUpdate) {
    closeColorPalettePopup();

    const initialHex = parseHex(currentHex, "#FFFFFF");
    let { h, s, v } = hexToHsv(initialHex);

    const popup = document.createElement("div");
    popup.style.cssText = [
        "position: fixed",
        `left: ${Math.min(window.innerWidth - 270, Math.max(8, (clientX || 200) + 10))}px`,
        `top: ${Math.min(window.innerHeight - 290, Math.max(8, (clientY || 200) - 20))}px`,
        "width: 254px",
        "background: #20232a",
        "border: 1px solid #4c5363",
        "border-radius: 8px",
        "padding: 12px",
        "box-shadow: 0 12px 32px rgba(0,0,0,0.7)",
        "z-index: 999999",
        "display: flex",
        "flex-direction: column",
        "gap: 10px",
        "user-select: none",
        "font-family: 'Malgun Gothic', Arial, sans-serif",
    ].join(";");

    const title = document.createElement("div");
    title.textContent = "색상 선택";
    title.style.cssText = "font-size: 13px; font-weight: bold; color: #e6ebf5;";

    const topRow = document.createElement("div");
    topRow.style.cssText = "display: flex; gap: 8px; align-items: stretch;";

    // 2D Rainbow Hue (X) x Saturation (Y) canvas
    const hsCanvas = document.createElement("canvas");
    hsCanvas.width = 196;
    hsCanvas.height = 156;
    hsCanvas.style.cssText = "width: 196px; height: 156px; border-radius: 4px; cursor: crosshair; border: 1px solid #444;";
    const hsCtx = hsCanvas.getContext("2d");

    // Right vertical color comparison bar (top: new, bottom: initial)
    const compareBar = document.createElement("div");
    compareBar.style.cssText = "width: 26px; height: 156px; border-radius: 4px; overflow: hidden; border: 1px solid #555; display: flex; flex-direction: column;";
    const newColorHalf = document.createElement("div");
    newColorHalf.style.cssText = "flex: 1; width: 100%;";
    const oldColorHalf = document.createElement("div");
    oldColorHalf.style.cssText = `flex: 1; width: 100%; background: ${initialHex};`;
    compareBar.appendChild(newColorHalf);
    compareBar.appendChild(oldColorHalf);

    topRow.appendChild(hsCanvas);
    topRow.appendChild(compareBar);

    // Bottom Brightness (Value) slider: Black -> Full HS color
    const valSlider = document.createElement("input");
    valSlider.type = "range";
    valSlider.min = "0";
    valSlider.max = "100";
    valSlider.value = String(Math.round(v * 100));
    valSlider.style.cssText = [
        "width: 100%",
        "height: 10px",
        "cursor: pointer",
        "border-radius: 5px",
        "outline: none",
        "accent-color: #ffffff",
        "-webkit-appearance: none",
    ].join(";");

    const footer = document.createElement("div");
    footer.style.cssText = "display: flex; align-items: center; justify-content: space-between; gap: 6px;";

    const hexInput = document.createElement("input");
    hexInput.type = "text";
    hexInput.maxLength = 7;
    hexInput.style.cssText = [
        "flex: 1",
        "background: #111318",
        "color: #fff",
        "border: 1px solid #444",
        "border-radius: 4px",
        "padding: 4px 8px",
        "font-family: monospace",
        "font-size: 12px",
    ].join(";");

    const closeBtn = document.createElement("button");
    closeBtn.textContent = "확인";
    closeBtn.style.cssText = [
        "background: #2f6fed",
        "color: #fff",
        "border: none",
        "border-radius: 4px",
        "padding: 4px 12px",
        "font-size: 12px",
        "cursor: pointer",
    ].join(";");

    function renderHS() {
        const w = hsCanvas.width;
        const hPx = hsCanvas.height;

        // Horizontal rainbow hue
        const hueGrad = hsCtx.createLinearGradient(0, 0, w, 0);
        hueGrad.addColorStop(0.00, "#FF0000");
        hueGrad.addColorStop(0.17, "#FFFF00");
        hueGrad.addColorStop(0.33, "#00FF00");
        hueGrad.addColorStop(0.50, "#00FFFF");
        hueGrad.addColorStop(0.67, "#0000FF");
        hueGrad.addColorStop(0.83, "#FF00FF");
        hueGrad.addColorStop(1.00, "#FF0000");
        hsCtx.fillStyle = hueGrad;
        hsCtx.fillRect(0, 0, w, hPx);

        // Vertical white fade (top: vivid, bottom: white)
        const satGrad = hsCtx.createLinearGradient(0, 0, 0, hPx);
        satGrad.addColorStop(0, "rgba(255,255,255,0)");
        satGrad.addColorStop(1, "rgba(255,255,255,1)");
        hsCtx.fillStyle = satGrad;
        hsCtx.fillRect(0, 0, w, hPx);

        // Selection ring
        const cx = (h / 360) * w;
        const cy = (1 - s) * hPx;
        hsCtx.strokeStyle = "#FFFFFF";
        hsCtx.lineWidth = 2.5;
        hsCtx.beginPath();
        hsCtx.arc(cx, cy, 5.5, 0, Math.PI * 2);
        hsCtx.stroke();
        hsCtx.strokeStyle = "#000000";
        hsCtx.lineWidth = 1;
        hsCtx.beginPath();
        hsCtx.arc(cx, cy, 6.5, 0, Math.PI * 2);
        hsCtx.stroke();

        const fullBrightHex = hsvToHex(h, s, 1);
        valSlider.style.background = `linear-gradient(to right, #000000, ${fullBrightHex})`;

        const finalHex = hsvToHex(h, s, v);
        newColorHalf.style.background = finalHex;
        hexInput.value = finalHex;
    }

    function commitColor(hex) {
        newColorHalf.style.background = hex;
        hexInput.value = hex;
        onUpdate(hex);
    }

    let pickingHS = false;
    const updateHSFromEvent = (e) => {
        const rect = hsCanvas.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        h = Math.round(nx * 360) % 360;
        s = 1 - ny;
        renderHS();
        commitColor(hsvToHex(h, s, v));
    };

    hsCanvas.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        pickingHS = true;
        hsCanvas.setPointerCapture(e.pointerId);
        updateHSFromEvent(e);
    });
    hsCanvas.addEventListener("pointermove", (e) => {
        if (!pickingHS) return;
        e.stopPropagation();
        updateHSFromEvent(e);
    });
    hsCanvas.addEventListener("pointerup", () => { pickingHS = false; });

    valSlider.addEventListener("input", () => {
        v = Number(valSlider.value) / 100;
        const finalHex = hsvToHex(h, s, v);
        commitColor(finalHex);
    });

    hexInput.addEventListener("change", () => {
        const valid = parseHex(hexInput.value, null);
        if (valid) {
            const parsed = hexToHsv(valid);
            h = parsed.h; s = parsed.s; v = parsed.v;
            valSlider.value = String(Math.round(v * 100));
            renderHS();
            commitColor(valid);
        }
    });

    closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeColorPalettePopup();
    });

    popup.addEventListener("pointerdown", (e) => e.stopPropagation());

    footer.appendChild(hexInput);
    footer.appendChild(closeBtn);

    popup.appendChild(title);
    popup.appendChild(topRow);
    popup.appendChild(valSlider);
    popup.appendChild(footer);
    document.body.appendChild(popup);
    activeColorPopup = popup;

    renderHS();

    const outsideHandler = (e) => {
        if (!popup.contains(e.target)) {
            closeColorPalettePopup();
        }
    };
    activeOutsideHandler = outsideHandler;
    setTimeout(() => {
        if (activeColorPopup === popup) {
            window.addEventListener("pointerdown", outsideHandler, true);
        }
    }, 50);
}

function enhanceColorWidget(node, widget, onColorChange) {
    const origCallback = widget.callback;
    // Prevent LiteGraph's built-in text prompt ("Value #FFFFFF OK") on click
    widget.type = "custom";

    widget.draw = function (ctx, _node, widgetWidth, y, H) {
        const margin = 15;
        const innerW = widgetWidth - margin * 2;
        const hexVal = parseHex(widget.value, "#FFFFFF");

        ctx.save();
        ctx.fillStyle = "#22242a";
        ctx.strokeStyle = "#484c56";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(margin, y, innerW, H, H * 0.45);
        ctx.fill();
        ctx.stroke();

        // Label on left
        ctx.fillStyle = "#cfd5e1";
        ctx.font = "12px Arial, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(widget.label || widget.name, margin + 12, y + H / 2);

        // Color swatch + HEX on right
        const swatchW = 22;
        const swatchH = Math.max(10, H - 8);
        const swatchX = margin + innerW - swatchW - 10;
        const swatchY = y + (H - swatchH) / 2;

        ctx.fillStyle = hexVal;
        ctx.strokeStyle = "#ffffff88";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(swatchX, swatchY, swatchW, swatchH, 3);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#e6ebf5";
        ctx.font = "12px monospace";
        ctx.textAlign = "right";
        ctx.fillText(hexVal, swatchX - 8, y + H / 2);
        ctx.restore();
    };

    const triggerPopup = (clientX, clientY, event) => {
        openColorPalettePopup(widget.value, clientX, clientY, (newHex) => {
            widget.value = newHex;
            if (typeof origCallback === "function") {
                origCallback.call(widget, newHex, app.canvas, node, [0, 0], event);
            }
            onColorChange();
            app.graph?.setDirtyCanvas(true, true);
        });
    };

    // Modern ComfyUI (BaseWidget / TextWidget) invokes onClick on pointerup
    widget.onClick = function (options) {
        const ev = options?.e || options;
        const clientX = ev?.clientX ?? 200;
        const clientY = ev?.clientY ?? 200;
        triggerPopup(clientX, clientY, ev);
        return true;
    };

    // Legacy LiteGraph fallback
    widget.mouse = function (event) {
        if (event.type === "pointerdown" || event.type === "mousedown") {
            const clientX = event.clientX ?? event.canvasX ?? 200;
            const clientY = event.clientY ?? event.canvasY ?? 200;
            triggerPopup(clientX, clientY, event);
            return true;
        }
        return true;
    };

    if (widget.inputEl) {
        widget.inputEl.readOnly = true;
        widget.inputEl.style.cursor = "pointer";
        widget.inputEl.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            openColorPalettePopup(widget.value, e.clientX, e.clientY, (newHex) => {
                widget.value = newHex;
                widget.inputEl.value = newHex;
                if (typeof origCallback === "function") {
                    origCallback.call(widget, newHex, app.canvas, node, [0, 0], e);
                }
                onColorChange();
                app.graph?.setDirtyCanvas(true, true);
            });
        });
    }
}

const PREVIEW_BOX_STYLES = {
    "Cinema Subtitle Box": { fill: "rgba(10, 12, 18, 0.78)", stroke: null, radius: 6, text: null },
    "Glassmorphism Box": { fill: "rgba(255, 255, 255, 0.2)", stroke: "rgba(255, 255, 255, 0.6)", radius: 8, text: null },
    "Netflix Red Box": { fill: "rgba(215, 15, 28, 0.92)", stroke: null, radius: 5, text: "#FFFFFF" },
    "YouTube Highlight": { fill: "rgba(255, 214, 10, 0.95)", stroke: null, radius: 5, text: "#0F0F12" },
    "News Ticker Bar": { fill: "rgba(14, 32, 78, 0.92)", stroke: "rgba(255, 195, 35, 0.85)", radius: 5, text: "#FFFFFF" },
    "Minimal White Pill": { fill: "rgba(255, 255, 255, 0.92)", stroke: "rgba(210, 215, 225, 0.95)", radius: 10, text: "#141820" },
    "Neon Frame Box": { fill: "rgba(10, 14, 24, 0.72)", stroke: "SECONDARY", radius: 10, text: null },
};

const PREVIEW_NEON_STYLES = {
    "Neon Pink": { core: "#FFEBF8", glow: "#FF23A5" },
    "Neon Lime": { core: "#F0FFD2", glow: "#78FF23" },
    "Electric Blue": { core: "#E1F8FF", glow: "#1E91FF" },
    "Ultraviolet Pulse": { core: "#F5E1FF", glow: "#A52DFF" },
    "Laser Red": { core: "#FFE1E1", glow: "#FF192D" },
    "Toxic Acid": { core: "#F5FFBE", glow: "#B9FF14" },
    "Matrix Digital": { core: "#CDFFD7", glow: "#00E64B" },
    "Soft Cloud": { core: "#FFFFFF", glow: "#87CDFF" },
};

const PREVIEW_VERTICAL_STYLES = {
    "Gold Metallic": { glow: null, stops: [[0, "#8C5C12"], [0.35, "#FFE078"], [0.5, "#FFF8CD"], [0.65, "#C68A1C"], [1, "#73460C"]] },
    "Chrome Silver": { glow: null, stops: [[0, "#6E7D91"], [0.35, "#EBF4FF"], [0.5, "#FFFFFF"], [0.55, "#3E4858"], [1, "#8C96A5"]] },
    "Rose Gold Metallic": { glow: null, stops: [[0, "#914E56"], [0.35, "#FFC6C0"], [0.5, "#FFF0EE"], [0.65, "#D68086"], [1, "#7D3C44"]] },
    "Sunset Vaporwave": { glow: "#FF5E8E", stops: [[0, "#FFD646"], [0.45, "#FF5E8E"], [1, "#8434EB"]] },
    "Fire & Magma": { glow: "#FF5A14", stops: [[0, "#FFFABE"], [0.35, "#FFB41E"], [0.72, "#F54814"], [1, "#91100C"]] },
    "Ice & Frost": { glow: "#6ED7FF", stops: [[0, "#FFFFFF"], [0.38, "#B9F0FF"], [0.75, "#48B9F5"], [1, "#185CA5"]] },
    "Emerald Hologram": { glow: "#30F0AF", stops: [[0, "#D2FFEB"], [0.4, "#30F0AF"], [0.78, "#0CA582"], [1, "#08555F"]] },
    "Retro 80s Synth": { glow: "#FF41B9", stops: [[0, "#46D2FF"], [0.45, "#F5FAFF"], [0.5, "#2D195F"], [0.72, "#FF41B9"], [1, "#961487"]] },
    "Platinum Metallic": { glow: null, stops: [[0, "#B9C0CC"], [0.35, "#FAFCFF"], [0.52, "#828C9B"], [0.85, "#EBF0F8"], [1, "#96A0AF"]] },
    "Bronze Copper": { glow: null, stops: [[0, "#783A18"], [0.35, "#EB9B5F"], [0.5, "#FFDAB9"], [0.7, "#AF5826"], [1, "#5C2A10"]] },
    "Titanium Dark": { glow: null, stops: [[0, "#303642"], [0.35, "#919CAF"], [0.52, "#485060"], [0.82, "#768091"], [1, "#20242C"]] },
    "Royal Amethyst": { glow: "#AF5FFF", stops: [[0, "#521882"], [0.35, "#CD87FF"], [0.52, "#F5D7FF"], [0.75, "#872DC8"], [1, "#3C1062"]] },
    "Ruby Crimson": { glow: "#FF3255", stops: [[0, "#730C1C"], [0.35, "#FF5F78"], [0.52, "#FFC8D2"], [0.75, "#C31430"], [1, "#580814"]] },
    "Ocean Wave": { glow: "#1EC8EB", stops: [[0, "#BEFAFF"], [0.4, "#18C3E6"], [0.8, "#0C5FAF"], [1, "#062A69"]] },
    "Aurora Borealis": { glow: "#50F0CD", stops: [[0, "#78FFC3"], [0.45, "#23DCEB"], [0.8, "#9155FF"], [1, "#5523AF"]] },
    "Cherry Blossom": { glow: "#FFA5C8", stops: [[0, "#FFF5FA"], [0.45, "#FFAFD0"], [0.85, "#F06EA5"], [1, "#C3417D"]] },
    "Galaxy Nebula": { glow: "#9B55FF", stops: [[0, "#FF87EB"], [0.42, "#7D41F5"], [0.78, "#2355D2"], [1, "#12164B"]] },
    "Forest Moss": { glow: null, stops: [[0, "#CDFA9B"], [0.45, "#48C35C"], [0.85, "#187337"], [1, "#0C3A1C"]] },
    "Desert Sand": { glow: null, stops: [[0, "#FFF0C8"], [0.45, "#EBB96E"], [0.85, "#C36E3A"], [1, "#7D3A1C"]] },
    "Rainbow Prism": { glow: "#B4C8FF", stops: [[0, "#FF4B4B"], [0.2, "#FFC32D"], [0.4, "#55EB5F"], [0.6, "#2DD7FF"], [0.8, "#7D5FFF"], [1, "#FF4BCD"]] },
    "Midnight Indigo": { glow: "#5F7DE1", stops: [[0, "#C3D2F5"], [0.4, "#4B69C3"], [0.8, "#1C2669"], [1, "#0C1030"]] },
    "Vintage Sepia": { glow: null, stops: [[0, "#FAECCD"], [0.5, "#CDA573"], [1, "#734E2D"]] },
    "Dark Grunge": { glow: null, stops: [[0, "#A5AAB2"], [0.5, "#52565E"], [1, "#1C1E22"]] },
    "Holographic Foil": { glow: "#C8EBFF", stops: [[0, "#FFC3F0"], [0.28, "#AFF5FF"], [0.55, "#E1FFC3"], [0.8, "#D7B9FF"], [1, "#FFD7E6"]] },
};

function makeVerticalStops(ctx, ly, pxSize, stops) {
    const grad = ctx.createLinearGradient(0, ly - pxSize / 2, 0, ly + pxSize / 2);
    for (const [pos, color] of stops) {
        grad.addColorStop(pos, color);
    }
    return grad;
}

app.registerExtension({
    name: "InteractiveArtText.Overlay",
    async nodeCreated(node) {
        if (node.comfyClass !== "InteractiveArtTextOverlay") return;

        const container = document.createElement("div");
        container.style.cssText = [
            "display: flex",
            "flex-direction: column",
            "gap: 6px",
            "width: 100%",
            "padding: 4px",
            "box-sizing: border-box",
            "user-select: none",
        ].join(";");

        const canvas = document.createElement("canvas");
        canvas.width = 360;
        canvas.height = 240;
        canvas.style.cssText = [
            "width: 100%",
            "height: 240px",
            "border-radius: 6px",
            "border: 1px solid #444",
            "background: #14161a",
            "cursor: default",
            "display: block",
        ].join(";");

        const infoBar = document.createElement("div");
        infoBar.style.cssText = [
            "font-size: 11px",
            "font-family: monospace",
            "color: #aab2c0",
            "display: flex",
            "justify-content: space-between",
            "padding: 0 2px",
        ].join(";");
        infoBar.textContent = "Drag text: Move | Corners: Scale | Top handle: Rotate";

        container.appendChild(canvas);
        container.appendChild(infoBar);

        const widget = node.addDOMWidget("art_text_preview", "preview", container, {
            serialize: false,
            hideOnZoom: false,
        });
        widget.computeSize = (width) => [Math.max(300, width), 272];

        const ctx = canvas.getContext("2d");
        let cachedLoadImageName = "";
        let loadedFallbackImg = null;
        let lastMetrics = {
            imgX: 0,
            imgY: 0,
            imgW: canvas.width,
            imgH: canvas.height,
            cx: canvas.width / 2,
            cy: canvas.height / 2,
            boxW: 80,
            boxH: 40,
            rotRad: 0,
            corners: [],
            rotHandle: { x: 0, y: 0 },
        };

        let dragState = null;

        function resolveConnectedImage() {
            const input = node.inputs?.[0];
            if (!input || input.link == null || !app.graph) return null;
            const link = app.graph.links?.[input.link];
            if (!link) return null;
            const originNode = app.graph.getNodeById(link.origin_id);
            if (!originNode) return null;

            if (originNode.imgs && originNode.imgs.length > 0 && originNode.imgs[0]?.complete) {
                return originNode.imgs[0];
            }

            const imgWidget = originNode.widgets?.find((w) => w.name === "image");
            if (imgWidget && typeof imgWidget.value === "string" && imgWidget.value) {
                if (cachedLoadImageName !== imgWidget.value) {
                    cachedLoadImageName = imgWidget.value;
                    const img = new Image();
                    img.src = `/view?filename=${encodeURIComponent(imgWidget.value)}&type=input`;
                    img.onload = () => drawPreview();
                    loadedFallbackImg = img;
                }
                if (loadedFallbackImg?.complete && loadedFallbackImg.naturalWidth > 0) {
                    return loadedFallbackImg;
                }
            }
            return null;
        }

        function drawCheckerboard(w, h) {
            const size = 16;
            for (let y = 0; y < h; y += size) {
                for (let x = 0; x < w; x += size) {
                    const even = ((x / size) + (y / size)) % 2 === 0;
                    ctx.fillStyle = even ? "#1b1e24" : "#22262e";
                    ctx.fillRect(x, y, size, size);
                }
            }
        }

        function drawPreview() {
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);

            const bgImg = resolveConnectedImage();
            let imgX = 0;
            let imgY = 0;
            let imgW = w;
            let imgH = h;
            let naturalW = 1024;

            if (bgImg && bgImg.naturalWidth > 0) {
                naturalW = bgImg.naturalWidth;
                const aspect = bgImg.naturalWidth / bgImg.naturalHeight;
                if (w / h > aspect) {
                    imgH = h;
                    imgW = h * aspect;
                    imgX = (w - imgW) / 2;
                } else {
                    imgW = w;
                    imgH = w / aspect;
                    imgY = (h - imgH) / 2;
                }
                ctx.fillStyle = "#0e1014";
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(bgImg, imgX, imgY, imgW, imgH);
            } else {
                drawCheckerboard(w, h);
            }

            const textVal = String(getWidget(node, "text")?.value ?? "ART");
            const fontSource = String(getWidget(node, "font_source")?.value ?? "System & Custom Fonts");
            const fontName = String(getWidget(node, "font_name")?.value ?? "");
            const customFontPath = String(getWidget(node, "custom_font_path")?.value ?? "");
            const fontSize = Number(getWidget(node, "font_size")?.value ?? 90);
            const artStyle = String(getWidget(node, "art_style")?.value ?? "Clean Solid");
            const primaryColor = parseHex(getWidget(node, "primary_color")?.value, "#FFFFFF");
            const secondaryColor = parseHex(getWidget(node, "secondary_color")?.value, "#00F0FF");
            const strokeWidth = Number(getWidget(node, "stroke_width")?.value ?? 3);
            const strokeColor = parseHex(getWidget(node, "stroke_color")?.value, "#000000");
            const shadowOffset = Number(getWidget(node, "shadow_offset")?.value ?? 6);
            const opacity = Math.max(0, Math.min(1, Number(getWidget(node, "opacity")?.value ?? 1.0)));
            const posX = Math.max(0, Math.min(1, Number(getWidget(node, "pos_x")?.value ?? 0.5)));
            const posY = Math.max(0, Math.min(1, Number(getWidget(node, "pos_y")?.value ?? 0.5)));
            const scale = Math.max(0.1, Math.min(10, Number(getWidget(node, "scale")?.value ?? 1.0)));
            const rotation = Number(getWidget(node, "rotation")?.value ?? 0.0);

            const ratio = imgW / naturalW;
            const pxSize = Math.max(8, fontSize * scale * ratio);
            const lineHeight = pxSize * 1.18;
            const lines = (textVal || " ").split(/\r?\n/);

            ctx.save();
            const fontRes = ensurePreviewFontLoaded(fontSource, fontName, customFontPath, drawPreview);
            const fallbackFamily = getFontFamilyFromName(fontName);
            ctx.font = fontRes.family
                ? `${pxSize}px "${fontRes.family}", ${fallbackFamily}`
                : `bold ${pxSize}px ${fallbackFamily}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";

            let maxLineW = 20;
            for (const line of lines) {
                const m = ctx.measureText(line || " ");
                if (m.width > maxLineW) maxLineW = m.width;
            }
            const totalH = Math.max(pxSize, lines.length * lineHeight);
            const boxCfg = PREVIEW_BOX_STYLES[artStyle] || null;
            const isBox = Boolean(boxCfg);
            const padX = isBox ? 14 : 8;
            const padY = isBox ? 8 : 6;
            const boxW = maxLineW + padX * 2;
            const boxH = totalH + padY * 2;

            const cx = imgX + posX * imgW;
            const cy = imgY + posY * imgH;
            const rotRad = (rotation * Math.PI) / 180;

            ctx.translate(cx, cy);
            ctx.rotate(rotRad);
            ctx.globalAlpha = opacity;

            if (boxCfg) {
                ctx.fillStyle = boxCfg.fill;
                ctx.beginPath();
                ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, boxCfg.radius);
                ctx.fill();
                if (boxCfg.stroke) {
                    const useCustomSec = secondaryColor !== "#00F0FF";
                    ctx.strokeStyle = (boxCfg.stroke === "SECONDARY" || useCustomSec) ? secondaryColor : boxCfg.stroke;
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                }
            }

            const scaledStroke = Math.max(0, strokeWidth * scale * ratio);
            const scaledShadow = Math.max(0, shadowOffset * scale * ratio);

            lines.forEach((line, idx) => {
                const ly = (idx - (lines.length - 1) / 2) * lineHeight;

                if (artStyle === "Neon Glow" || PREVIEW_NEON_STYLES[artStyle]) {
                    if (scaledShadow > 0) {
                        ctx.fillStyle = "rgba(0,0,0,0.65)";
                        ctx.fillText(line, scaledShadow, ly + scaledShadow);
                    }
                    const baseNeon = PREVIEW_NEON_STYLES[artStyle] || { core: primaryColor, glow: secondaryColor };
                    const coreCol = primaryColor !== "#FFFFFF" ? primaryColor : baseNeon.core;
                    const glowCol = secondaryColor !== "#00F0FF" ? secondaryColor : baseNeon.glow;
                    ctx.shadowColor = glowCol;
                    ctx.shadowBlur = 14;
                    ctx.fillStyle = coreCol;
                    ctx.fillText(line, 0, ly);
                    ctx.shadowBlur = 6;
                    ctx.fillText(line, 0, ly);
                    ctx.shadowBlur = 0;
                    return;
                }

                if (artStyle === "Glitch RGB Split") {
                    if (scaledShadow > 0) {
                        ctx.fillStyle = "rgba(0,0,0,0.6)";
                        ctx.fillText(line, scaledShadow, ly + scaledShadow);
                    }
                    const split = Math.max(2, scaledShadow);
                    ctx.fillStyle = "rgba(0, 240, 255, 0.85)";
                    ctx.fillText(line, -split, ly);
                    ctx.fillStyle = "rgba(255, 35, 95, 0.85)";
                    ctx.fillText(line, split, ly);
                }

                if (artStyle === "3D Extrude Shadow" || artStyle === "Long Drop Shadow") {
                    const steps = Math.max(2, Math.min(12, Math.round(scaledShadow * (artStyle === "Long Drop Shadow" ? 1.8 : 1))));
                    ctx.fillStyle = secondaryColor;
                    for (let s = steps; s >= 1; s--) {
                        ctx.fillText(line, s, ly + s);
                    }
                } else if (artStyle === "Pop Art Comic") {
                    const off = Math.max(3, scaledShadow);
                    ctx.fillStyle = secondaryColor;
                    ctx.fillText(line, off, ly + off);
                } else if (artStyle === "Manga Impact") {
                    const off = Math.max(3.5, scaledShadow);
                    ctx.fillStyle = "#000000";
                    ctx.fillText(line, off, ly + off);
                } else if (scaledShadow > 0 && artStyle !== "Glitch RGB Split") {
                    ctx.save();
                    ctx.shadowColor = "rgba(0,0,0,0.45)";
                    ctx.shadowBlur = 2;
                    ctx.fillStyle = "rgba(0,0,0,0.68)";
                    if (scaledStroke > 0 && artStyle !== "Minimal White Pill" && artStyle !== "YouTube Highlight") {
                        ctx.lineWidth = scaledStroke * 2;
                        ctx.strokeStyle = "rgba(0,0,0,0.68)";
                        ctx.lineJoin = "round";
                        ctx.strokeText(line, scaledShadow, ly + scaledShadow);
                    }
                    ctx.fillText(line, scaledShadow, ly + scaledShadow);
                    ctx.restore();
                }

                const vPreset = PREVIEW_VERTICAL_STYLES[artStyle];
                if (vPreset) {
                    const resolvedGrad = resolveCustomPreviewGradient(artStyle, vPreset, primaryColor, secondaryColor);
                    if (resolvedGrad.glow) {
                        ctx.shadowColor = resolvedGrad.glow;
                        ctx.shadowBlur = 10;
                    }
                    ctx.fillStyle = makeVerticalStops(ctx, ly, pxSize, resolvedGrad.stops);
                } else if (artStyle === "Cyberpunk Gradient") {
                    const grad = ctx.createLinearGradient(-maxLineW / 2, ly, maxLineW / 2, ly);
                    grad.addColorStop(0, secondaryColor);
                    grad.addColorStop(1, primaryColor === "#FFFFFF" ? "#FF00AF" : primaryColor);
                    ctx.shadowColor = secondaryColor;
                    ctx.shadowBlur = 10;
                    ctx.fillStyle = grad;
                } else if (artStyle === "Pastel Gradient") {
                    const grad = ctx.createLinearGradient(-maxLineW / 2, ly, maxLineW / 2, ly);
                    grad.addColorStop(0, primaryColor === "#FFFFFF" ? "#FFC4E0" : primaryColor);
                    grad.addColorStop(1, secondaryColor === "#00F0FF" ? "#A8E8FF" : secondaryColor);
                    ctx.fillStyle = grad;
                } else if (boxCfg && boxCfg.text) {
                    ctx.fillStyle = primaryColor !== "#FFFFFF" ? primaryColor : boxCfg.text;
                } else {
                    ctx.fillStyle = primaryColor;
                }

                if (artStyle === "Double Outline") {
                    const inner = Math.max(1.5, scaledStroke);
                    ctx.lineWidth = (inner + 3) * 2;
                    ctx.strokeStyle = secondaryColor;
                    ctx.lineJoin = "round";
                    ctx.strokeText(line, 0, ly);
                    ctx.lineWidth = inner * 2;
                    ctx.strokeStyle = strokeColor;
                    ctx.strokeText(line, 0, ly);
                } else if (artStyle === "Manga Impact") {
                    const inner = Math.max(2, scaledStroke);
                    ctx.lineWidth = (inner + 2.5) * 2;
                    ctx.strokeStyle = "#FFFFFF";
                    ctx.lineJoin = "round";
                    ctx.strokeText(line, 0, ly);
                    ctx.lineWidth = inner * 2;
                    ctx.strokeStyle = "#000000";
                    ctx.strokeText(line, 0, ly);
                } else if (artStyle === "Sticker Cutout") {
                    ctx.lineWidth = Math.max(5, scaledStroke + 4) * 2;
                    ctx.strokeStyle = "#FFFFFF";
                    ctx.lineJoin = "round";
                    ctx.strokeText(line, 0, ly);
                    if (scaledStroke > 0) {
                        ctx.lineWidth = scaledStroke * 2;
                        ctx.strokeStyle = strokeColor;
                        ctx.strokeText(line, 0, ly);
                    }
                } else {
                    const effStroke = artStyle === "Pop Art Comic" ? Math.max(2.5, scaledStroke) : scaledStroke;
                    if (effStroke > 0 && artStyle !== "Minimal White Pill" && artStyle !== "YouTube Highlight") {
                        ctx.lineWidth = effStroke * 2;
                        ctx.strokeStyle = strokeColor;
                        ctx.lineJoin = "round";
                        ctx.strokeText(line, 0, ly);
                    }
                }

                ctx.fillText(line, 0, ly);
                ctx.shadowBlur = 0;
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;
            });

            // Draw interactive bounding box + handles
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = "#00F0FF";
            ctx.lineWidth = 1.2;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
            ctx.setLineDash([]);

            const rotHandleLocalY = -boxH / 2 - 18;
            ctx.beginPath();
            ctx.moveTo(0, -boxH / 2);
            ctx.lineTo(0, rotHandleLocalY);
            ctx.stroke();

            ctx.fillStyle = "#FFCC00";
            ctx.beginPath();
            ctx.arc(0, rotHandleLocalY, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#111";
            ctx.lineWidth = 1;
            ctx.stroke();

            const localCorners = [
                { x: -boxW / 2, y: -boxH / 2 },
                { x: boxW / 2, y: -boxH / 2 },
                { x: boxW / 2, y: boxH / 2 },
                { x: -boxW / 2, y: boxH / 2 },
            ];
            ctx.fillStyle = "#00F0FF";
            for (const c of localCorners) {
                ctx.fillRect(c.x - 4, c.y - 4, 8, 8);
            }
            ctx.restore();

            const cosR = Math.cos(rotRad);
            const sinR = Math.sin(rotRad);
            const toWorld = (lx, ly) => ({
                x: cx + lx * cosR - ly * sinR,
                y: cy + lx * sinR + ly * cosR,
            });

            lastMetrics = {
                imgX,
                imgY,
                imgW,
                imgH,
                cx,
                cy,
                boxW,
                boxH,
                rotRad,
                corners: localCorners.map((c) => toWorld(c.x, c.y)),
                rotHandle: toWorld(0, rotHandleLocalY),
            };

            infoBar.style.color = fontRes.error ? "#ff6b6b" : "#aab2c0";
            infoBar.textContent = fontRes.error
                ? `⚠ Font not found | X:${posX.toFixed(2)} Y:${posY.toFixed(2)} | Scale:${scale.toFixed(2)} | Rot:${rotation.toFixed(1)}°`
                : `X:${posX.toFixed(2)} Y:${posY.toFixed(2)} | Scale:${scale.toFixed(2)} | Rot:${rotation.toFixed(1)}°`;
        }

        function getCanvasCoords(e) {
            const rect = canvas.getBoundingClientRect();
            return {
                x: ((e.clientX - rect.left) / rect.width) * canvas.width,
                y: ((e.clientY - rect.top) / rect.height) * canvas.height,
            };
        }

        function hitTest(pt) {
            const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
            if (dist(pt, lastMetrics.rotHandle) <= 10) return "rotate";
            for (const c of lastMetrics.corners) {
                if (dist(pt, c) <= 10) return "scale";
            }
            const dx = pt.x - lastMetrics.cx;
            const dy = pt.y - lastMetrics.cy;
            const cosR = Math.cos(-lastMetrics.rotRad);
            const sinR = Math.sin(-lastMetrics.rotRad);
            const lx = dx * cosR - dy * sinR;
            const ly = dx * sinR + dy * cosR;
            if (Math.abs(lx) <= lastMetrics.boxW / 2 + 12 && Math.abs(ly) <= lastMetrics.boxH / 2 + 12) {
                return "move";
            }
            return null;
        }

        canvas.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            const pt = getCanvasCoords(e);
            const mode = hitTest(pt);
            if (!mode) return;

            canvas.setPointerCapture(e.pointerId);
            const posX = Number(getWidget(node, "pos_x")?.value ?? 0.5);
            const posY = Number(getWidget(node, "pos_y")?.value ?? 0.5);
            const scale = Number(getWidget(node, "scale")?.value ?? 1.0);
            const distFromCenter = Math.max(10, Math.hypot(pt.x - lastMetrics.cx, pt.y - lastMetrics.cy));

            dragState = {
                mode,
                startPt: pt,
                startPosX: posX,
                startPosY: posY,
                startScale: scale,
                startDist: distFromCenter,
            };
        });

        canvas.addEventListener("pointermove", (e) => {
            const pt = getCanvasCoords(e);
            if (!dragState) {
                const hoverMode = hitTest(pt);
                canvas.style.cursor =
                    hoverMode === "rotate"
                        ? "grab"
                        : hoverMode === "scale"
                        ? "nwse-resize"
                        : hoverMode === "move"
                        ? "move"
                        : "default";
                return;
            }

            e.stopPropagation();
            if (dragState.mode === "move") {
                const dx = (pt.x - dragState.startPt.x) / Math.max(1, lastMetrics.imgW);
                const dy = (pt.y - dragState.startPt.y) / Math.max(1, lastMetrics.imgH);
                const nx = Math.round(Math.max(0, Math.min(1, dragState.startPosX + dx)) * 1000) / 1000;
                const ny = Math.round(Math.max(0, Math.min(1, dragState.startPosY + dy)) * 1000) / 1000;
                setWidgetValue(node, "pos_x", nx);
                setWidgetValue(node, "pos_y", ny);
            } else if (dragState.mode === "scale") {
                const curDist = Math.max(5, Math.hypot(pt.x - lastMetrics.cx, pt.y - lastMetrics.cy));
                const nextScale = Math.round(Math.max(0.1, Math.min(10, dragState.startScale * (curDist / dragState.startDist))) * 100) / 100;
                setWidgetValue(node, "scale", nextScale);
            } else if (dragState.mode === "rotate") {
                const angleRad = Math.atan2(pt.y - lastMetrics.cy, pt.x - lastMetrics.cx);
                let deg = (angleRad * 180) / Math.PI + 90;
                while (deg > 180) deg -= 360;
                while (deg < -180) deg += 360;
                deg = Math.round(deg * 2) / 2;
                setWidgetValue(node, "rotation", deg);
            }
            drawPreview();
        });

        const endDrag = (e) => {
            if (dragState) {
                e.stopPropagation();
                dragState = null;
            }
        };
        canvas.addEventListener("pointerup", endDrag);
        canvas.addEventListener("pointercancel", endDrag);

        // Enhance color widgets + hook all watched widgets for live preview updates
        if (node.widgets) {
            for (const w of node.widgets) {
                if (COLOR_WIDGETS.has(w.name)) {
                    enhanceColorWidget(node, w, drawPreview);
                }
                if (!WATCHED_WIDGETS.has(w.name)) continue;
                const origCb = w.callback;
                w.callback = function (...args) {
                    const res = origCb?.apply(this, args);
                    drawPreview();
                    return res;
                };
                if (w.inputEl && (w.name === "custom_font_path" || w.name === "text")) {
                    w.inputEl.addEventListener("input", () => drawPreview());
                }
            }
        }

        const origConnChange = node.onConnectionsChange;
        node.onConnectionsChange = function (...args) {
            const res = origConnChange?.apply(this, args);
            setTimeout(drawPreview, 50);
            return res;
        };

        const origExecuted = node.onExecuted;
        node.onExecuted = function (...args) {
            const res = origExecuted?.apply(this, args);
            drawPreview();
            return res;
        };

        setTimeout(drawPreview, 80);
    },
});
