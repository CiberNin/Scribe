/**
 * Three.js STEP viewer — CAD-style viewport
 * Top toolbar, console log, fading dot grid, pink selection, XYZ gizmo.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/* ── DOM refs ───────────────────────────────────── */
const container = document.getElementById("viewer-container");
const fileInput = document.getElementById("file-input");
const uploadLabel = document.getElementById("upload-label");
const dropZone = document.getElementById("drop-zone");
const loading = document.getElementById("loading");
const exportSection = document.getElementById("export-section");
const exportBtn = document.getElementById("export-btn");
const gizmoContainer = document.getElementById("gizmo-container");
const modelUuidEl = document.getElementById("model-uuid");

/* Right panel */
const rightPanel = document.getElementById("right-panel");
const rpClose = document.getElementById("rp-close");
const rpFaceId = document.getElementById("rp-face-id");
const rpFaceType = document.getElementById("rp-face-type");
const rpFaceArea = document.getElementById("rp-face-area");
const colorPicker = document.getElementById("color-picker");
const resetColorBtn = document.getElementById("reset-color-btn");
const inpDatum = document.getElementById("inp-datum");

/* Toolbar buttons (moved to ViewCube dropdown) */

/* ══════════════════════════════════════════════════
   CONSOLE LOG
   ══════════════════════════════════════════════════ */
const consoleEl = document.getElementById("console-log");

function clog(msg, level = "info") {
    const line = document.createElement("div");
    line.className = `log-line log-${level}`;
    const ts = new Date().toLocaleTimeString("en-GB", { hour12: false });
    line.innerHTML = `<span class="log-time">${ts}</span>${msg}`;
    consoleEl.appendChild(line);
    consoleEl.scrollTop = consoleEl.scrollHeight;
}

clog("Initializing...");

/* ══════════════════════════════════════════════════
   COMBOBOX
   ══════════════════════════════════════════════════ */
class Combobox {
    constructor(el, options = [], onChange = null) {
        if (!el) { console.error("Combobox: element not found"); return; }
        this.el = el; this.input = el.querySelector("input");
        if (!this.input) { console.error("Combobox: input not found in", el); return; }
        this.listEl = el.querySelector(".combobox-list");
        this.options = options; this.onChange = onChange; this.activeIdx = -1;
        /* Clear button */
        this.clearBtn = document.createElement("span");
        this.clearBtn.className = "combobox-clear";
        this.clearBtn.textContent = "\u00d7";
        this.clearBtn.style.display = "none";
        this.el.appendChild(this.clearBtn);
        this.clearBtn.addEventListener("mousedown", e => { e.preventDefault(); this.input.value = ""; this._updateClear(); this._open(); if (this.onChange) this.onChange(""); });
        this.input.addEventListener("focus", () => this._open());
        this.input.addEventListener("input", () => { this._filter(); this._updateClear(); });
        this.input.addEventListener("keydown", (e) => this._onKey(e));
        this.input.addEventListener("blur", () => setTimeout(() => this._close(), 150));
        this._render(this.options);
    }
    setOptions(o) { this.options = o; this._render(o); }
    setValue(v) { this.input.value = v || ""; this._updateClear(); }
    getValue() { return this.input.value.trim(); }
    _open() { this._render(this.options); this.el.classList.add("open"); this.activeIdx = -1; }
    _close() { this.el.classList.remove("open"); }
    _filter() {
        const q = this.input.value.toLowerCase();
        const f = q ? this.options.filter(o => o.toLowerCase().includes(q)) : this.options;
        this._render(f); this.el.classList.add("open");
    }
    _updateClear() { this.clearBtn.style.display = this.input.value ? "" : "none"; }
    _render(items) {
        this.listEl.innerHTML = ""; this.activeIdx = -1;
        if (!items.length) { const d = document.createElement("div"); d.className = "combobox-item no-match"; d.textContent = "No matches"; this.listEl.appendChild(d); return; }
        items.forEach(t => {
            const d = document.createElement("div"); d.className = "combobox-item"; d.textContent = t;
            d.addEventListener("mousedown", e => { e.preventDefault(); this.input.value = t; this._updateClear(); this._close(); if (this.onChange) this.onChange(t); });
            this.listEl.appendChild(d);
        });
    }
    _onKey(e) {
        const items = this.listEl.querySelectorAll(".combobox-item:not(.no-match)");
        if (e.key === "ArrowDown") { e.preventDefault(); this.activeIdx = Math.min(this.activeIdx + 1, items.length - 1); this._hl(items); }
        else if (e.key === "ArrowUp") { e.preventDefault(); this.activeIdx = Math.max(this.activeIdx - 1, 0); this._hl(items); }
        else if (e.key === "Enter") { e.preventDefault(); if (this.activeIdx >= 0 && items[this.activeIdx]) this.input.value = items[this.activeIdx].textContent; this._close(); if (this.onChange) this.onChange(this.input.value); }
        else if (e.key === "Escape") this._close();
    }
    _hl(items) { items.forEach((el, i) => el.classList.toggle("active", i === this.activeIdx)); if (items[this.activeIdx]) items[this.activeIdx].scrollIntoView({ block: "nearest" }); }
}

/* Thread options */
let threadOptions = { types: [], sizes: {}, pitches: {}, classes: [] };
let cbThreadType, cbThreadSize, cbThreadPitch, cbThreadClass;

async function loadThreadOptions() {
    try { const r = await fetch("/thread_options"); threadOptions = await r.json(); }
    catch (e) { clog("Failed to load thread options", "err"); }
    const elType = document.getElementById("cb-thread-type");
    if (elType) cbThreadType = new Combobox(elType, threadOptions.types, onThreadTypeChange);

    const elSize = document.getElementById("cb-thread-size");
    if (elSize) cbThreadSize = new Combobox(elSize, [], onThreadFieldChange);

    const elClass = document.getElementById("cb-thread-class");
    if (elClass) cbThreadClass = new Combobox(elClass, threadOptions.classes, onThreadFieldChange);
}
function onThreadTypeChange(val) {
    cbThreadSize.setOptions(threadOptions.sizes[val] || []); cbThreadSize.setValue("");
    onThreadFieldChange();
}
function onThreadFieldChange() {
    if (selectedFaceIds.size === 0) return;

    const ty = cbThreadType.getValue(), sz = cbThreadSize.getValue();
    const cl = cbThreadClass.getValue();
    const threadData = (ty && ty !== "None") ? { type: ty, size: sz, class: cl } : null;

    const updates = [];
    for (const faceId of selectedFaceIds) {
        const record = faceRegistry.get(faceId);
        if (record) record.thread = threadData;
        updates.push({ face_id: faceId, thread: threadData });
    }

    fetch("/set_thread", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates: updates }),
    })
        .then(r => r.json())
        .then(d => { if (d.db_updated_count) clog(`DB updated threads for ${d.db_updated_count} faces`, "ok"); })
        .catch(e => clog("set_thread error: " + e, "err"));

    /* Rebuild scene so thread faces move between merged/thread meshes */
    if (lastFacesData) {
        const prevSelected = [...selectedFaceIds];
        /* Update thread metadata in cached face data */
        for (const fd of lastFacesData) {
            const rec = faceRegistry.get(fd.id);
            if (rec) fd.thread = rec.thread;
        }
        buildScene(lastFacesData, { fitCamera: false });
        /* Restore selection */
        for (const fid of prevSelected) selectFace(fid, true);
    }

    /* Refresh Hole Wizard UI if open */
    loadHoleManager();
}
loadThreadOptions();

/* Tolerance options */
let tolOptions = { types: [], values: [] };
let cbTolType, cbTolValue;

async function loadToleranceOptions() {
    try { const r = await fetch("/tolerance_options"); tolOptions = await r.json(); }
    catch (e) { clog("Failed to load tolerance options", "err"); }
    const elTolType = document.getElementById("cb-tol-type");
    if (elTolType) cbTolType = new Combobox(elTolType, tolOptions.types, onTolFieldChange);

    const elTolValue = document.getElementById("cb-tol-value");
    if (elTolValue) cbTolValue = new Combobox(elTolValue, tolOptions.values, onTolFieldChange);

    if (inpDatum) inpDatum.addEventListener("change", onTolFieldChange);
}
function onTolFieldChange() {
    if (selectedFaceIds.size === 0) return;
    /* Sync to all selected */
    const type = cbTolType.getValue(), val = cbTolValue.getValue(), datum = inpDatum.value;
    const tol = (type && type !== "None") ? { type, value: val, datum } : null;

    const updates = [];
    for (const faceId of selectedFaceIds) {
        const record = faceRegistry.get(faceId);
        if (record) record.tolerance = tol;
        updates.push({ face_id: faceId, tolerance: tol });
    }

    fetch("/set_tolerance", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates: updates }),
    })
        .then(r => r.json())
        .then(d => {
            if (d.db_updated_count) clog(`DB updated tolerances for ${d.db_updated_count} faces`, "ok");
            /* Refresh heat map UI to show new or updated groups */
            loadHeatMapManager();
        })
        .catch(e => clog("set_tolerance error: " + e, "err"));
}
loadToleranceOptions();

/* ══════════════════════════════════════════════════
   MAIN VIEWPORT
   ══════════════════════════════════════════════════ */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffffff);

/* Orthographic camera - no perspective distortion (CAD-style) */
const frustumSize = 100;
const aspect = container.clientWidth / container.clientHeight;
const camera = new THREE.OrthographicCamera(
    -frustumSize * aspect / 2, frustumSize * aspect / 2,
    frustumSize / 2, -frustumSize / 2,
    -100000, 100000
);
/* Boot into home view: top-right-front corner (Z-up) */
camera.position.set(1, 1, 1).normalize().multiplyScalar(200);
camera.up.set(0, 0, 1);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.shadowMap.enabled = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.enableZoom = true;
controls.enablePan = true;
controls.enableRotate = true;

/* ── ViewCube ─────────────────────────────────────── */
const VC_SIZE = 120;            /* viewport px (CSS) */
const VC_PAD  = 4;              /* padding from top-right corner */
const VC_ANIM_DURATION = 400;   /* ms for smooth camera snap */

const vcScene = new THREE.Scene();
/* Separate renderer + CSS-positioned canvas for the ViewCube */
const vcRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
vcRenderer.setPixelRatio(window.devicePixelRatio);
vcRenderer.setSize(VC_SIZE, VC_SIZE);
vcRenderer.outputColorSpace = THREE.SRGBColorSpace;

/* ViewCube wrapper: cube canvas + surrounding control buttons */
const VC_BTN = 22;  /* button hit-area size px */
const vcDiv = document.createElement('div');
vcDiv.style.cssText = `position:absolute;top:${VC_PAD}px;right:${VC_PAD}px;`
    + `width:${VC_SIZE}px;height:${VC_SIZE}px;pointer-events:none;overflow:visible;`;
container.appendChild(vcDiv);

/* Cube canvas area */
const vcCanvasWrap = document.createElement('div');
vcCanvasWrap.style.cssText = `position:absolute;top:0;left:0;width:${VC_SIZE}px;height:${VC_SIZE}px;pointer-events:auto;`;
vcCanvasWrap.appendChild(vcRenderer.domElement);
vcDiv.appendChild(vcCanvasWrap);

/* Shared button style — transparent container, shadow on icon for contrast */
const VC_BTN_CSS = `width:${VC_BTN}px;height:${VC_BTN}px;border:none;border-radius:0;`
    + `background:transparent;color:#52525b;cursor:pointer;pointer-events:auto;`
    + `display:flex;align-items:center;justify-content:center;padding:0;z-index:2;`
    + `transition:color 0.15s;`;
const VC_ICON_SHADOW = 'filter:drop-shadow(0 1px 2px rgba(0,0,0,0.35))';

/* Home button (top-left of cube) — chunky filled house */
const vcHomeBtn = document.createElement('button');
vcHomeBtn.title = 'Home View';
vcHomeBtn.style.cssText = `position:absolute;top:2px;left:2px;` + VC_BTN_CSS;
vcHomeBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 20 20" style="${VC_ICON_SHADOW}"><path d="M10 0.5L0.5 8.5H4V18.5H8V12.5H12V18.5H16V8.5H19.5Z" fill="currentColor"/></svg>`;
vcDiv.appendChild(vcHomeBtn);

/* Widdershins (CCW) roll button — chunky curved-up arrow, slight rightward bow */
const vcWiddershinsBtn = document.createElement('button');
vcWiddershinsBtn.title = 'Roll Widdershins';
vcWiddershinsBtn.style.cssText = `position:absolute;left:2px;top:${Math.round(VC_SIZE / 2 - VC_BTN - 1)}px;` + VC_BTN_CSS;
vcWiddershinsBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 20 20" style="${VC_ICON_SHADOW}"><path d="M10 0L4 7H7Q7.5 11 6 15H10Q11 11 10.5 7H14Z" fill="currentColor"/></svg>`;
vcDiv.appendChild(vcWiddershinsBtn);

/* Clockwise roll button — chunky curved-down arrow, slight rightward bow */
const vcClockwiseBtn = document.createElement('button');
vcClockwiseBtn.title = 'Roll Clockwise';
vcClockwiseBtn.style.cssText = `position:absolute;left:2px;top:${Math.round(VC_SIZE / 2 + 1)}px;` + VC_BTN_CSS;
vcClockwiseBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 20 20" style="${VC_ICON_SHADOW}"><path d="M10 20L4 13H7Q7.5 9 6 5H10Q11 9 10.5 13H14Z" fill="currentColor"/></svg>`;
vcDiv.appendChild(vcClockwiseBtn);

/* Dropdown menu button (bottom-right of cube) — chunky filled chevron */
const vcMenuBtn = document.createElement('button');
vcMenuBtn.title = 'Display Settings';
vcMenuBtn.style.cssText = `position:absolute;right:2px;top:${VC_SIZE - 2 * VC_BTN}px;` + VC_BTN_CSS;
vcMenuBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 20 20" style="${VC_ICON_SHADOW}"><path d="M2 5L10 15L18 5Z" fill="currentColor"/></svg>`;
vcDiv.appendChild(vcMenuBtn);

/* Dropdown panel */
const vcDropdown = document.createElement('div');
vcDropdown.style.cssText = `position:absolute;right:0;top:${VC_SIZE - 2 * VC_BTN + VC_BTN + 4}px;`
    + `background:rgba(255,255,255,0.95);border-radius:6px;padding:4px 0;`
    + `box-shadow:0 4px 12px rgba(0,0,0,0.18);pointer-events:auto;`
    + `min-width:120px;display:none;z-index:10;`;
vcDiv.appendChild(vcDropdown);

/* Dropdown toggle state */
let vcEdgesOn = true;
let vcGridOn = true;

function vcDropdownToggle(label, defaultOn, onChange) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 12px;cursor:pointer;'
        + 'font:500 12px "Segoe UI",system-ui,sans-serif;color:#374151;white-space:nowrap;';
    const check = document.createElement('span');
    check.textContent = defaultOn ? '\u2713' : '';
    check.style.cssText = 'width:14px;font-size:13px;color:#3b82f6;text-align:center;';
    const txt = document.createElement('span');
    txt.textContent = label;
    row.appendChild(check);
    row.appendChild(txt);
    let on = defaultOn;
    row.addEventListener('click', () => {
        on = !on;
        check.textContent = on ? '\u2713' : '';
        onChange(on);
    });
    row.addEventListener('mouseenter', () => row.style.background = '#f3f4f6');
    row.addEventListener('mouseleave', () => row.style.background = '');
    vcDropdown.appendChild(row);
    return { getState: () => on };
}

function vcDropdownAction(label, onClick) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 12px;cursor:pointer;'
        + 'font:500 12px "Segoe UI",system-ui,sans-serif;color:#374151;white-space:nowrap;';
    const icon = document.createElement('span');
    icon.textContent = '\u2699';
    icon.style.cssText = 'width:14px;font-size:13px;color:#6b7280;text-align:center;';
    const txt = document.createElement('span');
    txt.textContent = label;
    row.appendChild(icon);
    row.appendChild(txt);
    row.addEventListener('click', () => { onClick(); vcDropdown.style.display = 'none'; });
    row.addEventListener('mouseenter', () => row.style.background = '#f3f4f6');
    row.addEventListener('mouseleave', () => row.style.background = '');
    vcDropdown.appendChild(row);
}

vcDropdownToggle('Edges', true, (on) => {
    vcEdgesOn = on;
    if (edgeGroup) edgeGroup.visible = on;
    if (vcEdgeLines) vcEdgeLines.visible = on;
});

vcDropdownAction('Lighting\u2026', () => {
    const lm = document.getElementById('lighting-modal');
    if (lm) lm.classList.toggle('hidden');
});

vcDropdownToggle('Grid', true, (on) => {
    vcGridOn = on;
    if (gridMesh) gridMesh.visible = on;
    if (gridLineMesh) gridLineMesh.visible = on;
});

vcDropdownToggle('Threads', true, (on) => {
    vcThreadsOn = on;
    if (threadMesh) threadMesh.visible = on;
});

/* Toggle dropdown on menu button click */
vcMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    vcDropdown.style.display = vcDropdown.style.display === 'none' ? 'block' : 'none';
});
/* Close dropdown on click outside */
document.addEventListener('click', () => { vcDropdown.style.display = 'none'; });
vcDropdown.addEventListener('click', (e) => e.stopPropagation());

/* Hover styles — darken icon color only */
[vcHomeBtn, vcWiddershinsBtn, vcClockwiseBtn, vcMenuBtn].forEach(btn => {
    btn.addEventListener('mouseenter', () => btn.style.color = '#1f2937');
    btn.addEventListener('mouseleave', () => btn.style.color = '#6b7280');
});

const vcFrustum = 2.5;
const vcCamera = new THREE.OrthographicCamera(
    -vcFrustum, vcFrustum, vcFrustum, -vcFrustum, 0.1, 100);

/* Soft lighting for the cube */
vcScene.add(new THREE.AmbientLight(0xffffff, 0.7));
const _vcLight = new THREE.DirectionalLight(0xffffff, 0.8);
_vcLight.position.set(3, 5, 4);
vcScene.add(_vcLight);

/* Face-label decal texture (transparent background, text only) */
function createFaceDecal(text) {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = '#52525b';
    const px = text === 'BOTTOM' ? 52 : 56;
    ctx.font = `900 ${px}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, S / 2, S / 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    return tex;
}

/*
 * 26-piece ViewCube: 6 faces + 12 edges + 8 corners
 * Cube is 2×2×2 centered at origin. Each edge divided into 4 segments (0.5 each).
 * Slicing planes at ±0.5 on each axis.
 *   Face piece:   center 2×2 of each face → 1.0×1.0×0.5 slab
 *   Edge piece:   2 middle cells merged   → 1.0×0.5×0.5 strip
 *   Corner piece: single outer cell       → 0.5×0.5×0.5 cube
 */
const VC_BASE_COLOR = 0xe4e4e7;
const VC_HOVER_EMISSIVE = 0x5599dd;
const vcPieces = [];  /* { mesh, dir, type, mats[] } */

function vcMakeMat() {
    return new THREE.MeshLambertMaterial({ color: VC_BASE_COLOR });
}

/* — 6 Face pieces — */
const vcFaceConfigs = [
    { axis: 'x', sign: +1, label: 'RIGHT' },
    { axis: 'x', sign: -1, label: 'LEFT' },
    { axis: 'y', sign: +1, label: 'FRONT' },
    { axis: 'y', sign: -1, label: 'BACK' },
    { axis: 'z', sign: +1, label: 'TOP' },
    { axis: 'z', sign: -1, label: 'BOTTOM' },
];
/*
 * 5×5×5 grid: ratio 1:3:1 per edge (segment = 0.4)
 *   Face piece:  3×3 center → 1.2×1.2×0.4 slab
 *   Edge piece:  3×1 strip  → 1.2×0.4×0.4
 *   Corner:      1×1×1      → 0.4×0.4×0.4
 */
for (const fc of vcFaceConfigs) {
    const sx = fc.axis === 'x' ? 0.4 : 1.2;
    const sy = fc.axis === 'y' ? 0.4 : 1.2;
    const sz = fc.axis === 'z' ? 0.4 : 1.2;
    const cx = fc.axis === 'x' ? 0.8 * fc.sign : 0;
    const cy = fc.axis === 'y' ? 0.8 * fc.sign : 0;
    const cz = fc.axis === 'z' ? 0.8 * fc.sign : 0;
    const mat = vcMakeMat();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(cx, cy, cz);
    vcScene.add(mesh);
    const dir = new THREE.Vector3(
        fc.axis === 'x' ? fc.sign : 0,
        fc.axis === 'y' ? fc.sign : (fc.axis === 'z' ? (fc.sign > 0 ? -0.001 : 0.001) : 0),
        fc.axis === 'z' ? fc.sign : 0).normalize();
    vcPieces.push({ mesh, dir, type: 'face', mats: [mat] });
}

/* — Face label decals (text spanning full 2×2 face) — */
for (const fc of vcFaceConfigs) {
    const normal = new THREE.Vector3(
        fc.axis === 'x' ? fc.sign : 0,
        fc.axis === 'y' ? fc.sign : 0,
        fc.axis === 'z' ? fc.sign : 0);
    const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.MeshBasicMaterial({
            map: createFaceDecal(fc.label),
            transparent: true, depthTest: true, depthWrite: false,
        })
    );
    decal.position.copy(normal.clone().multiplyScalar(1.005));
    if (fc.axis === 'z') decal.up.set(0, -fc.sign, 0);
    else decal.up.set(0, 0, 1);
    decal.lookAt(normal.clone().multiplyScalar(2));
    vcScene.add(decal);
}

/* — 12 Edge pieces — */
const vcEdgeConfigs = [
    /* along X */ { al: 'x', a: +1, b: +1 }, { al: 'x', a: +1, b: -1 },
                  { al: 'x', a: -1, b: +1 }, { al: 'x', a: -1, b: -1 },
    /* along Y */ { al: 'y', a: +1, b: +1 }, { al: 'y', a: +1, b: -1 },
                  { al: 'y', a: -1, b: +1 }, { al: 'y', a: -1, b: -1 },
    /* along Z */ { al: 'z', a: +1, b: +1 }, { al: 'z', a: +1, b: -1 },
                  { al: 'z', a: -1, b: +1 }, { al: 'z', a: -1, b: -1 },
];
for (const ec of vcEdgeConfigs) {
    let sx, sy, sz, cx, cy, cz, dx, dy, dz;
    if (ec.al === 'x') { sx=1.2; sy=.4; sz=.4; cx=0; cy=.8*ec.a; cz=.8*ec.b; dx=0; dy=ec.a; dz=ec.b; }
    if (ec.al === 'y') { sx=.4; sy=1.2; sz=.4; cx=.8*ec.a; cy=0; cz=.8*ec.b; dx=ec.a; dy=0; dz=ec.b; }
    if (ec.al === 'z') { sx=.4; sy=.4; sz=1.2; cx=.8*ec.a; cy=.8*ec.b; cz=0; dx=ec.a; dy=ec.b; dz=0; }
    const mat = vcMakeMat();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(cx, cy, cz);
    vcScene.add(mesh);
    vcPieces.push({ mesh, dir: new THREE.Vector3(dx, dy, dz).normalize(), type: 'edge', mats: [mat] });
}

/* — 8 Corner pieces — */
for (let xi = -1; xi <= 1; xi += 2)
for (let yi = -1; yi <= 1; yi += 2)
for (let zi = -1; zi <= 1; zi += 2) {
    const mat = vcMakeMat();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(.4, .4, .4), mat);
    mesh.position.set(.8 * xi, .8 * yi, .8 * zi);
    vcScene.add(mesh);
    vcPieces.push({ mesh, dir: new THREE.Vector3(xi, yi, zi).normalize(), type: 'corner', mats: [mat] });
}

/* Collect all meshes for raycasting */
const vcMeshes = vcPieces.map(p => p.mesh);

/* — Axis arrows (cylinders + cones + labels) from (−1,−1,−1) corner — */
function vcAxisLabel(text, color) {
    const S = 64;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
    ctx.font = '900 48px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, S / 2, S / 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    return tex;
}
function vcAxisArrow(dir, length, color, label) {
    const g = new THREE.Group();
    const shaftLen = length - 0.15;
    const shaftR = 0.04;
    const coneR = 0.09;
    const coneH = 0.22;
    const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(shaftR, shaftR, shaftLen, 8),
        new THREE.MeshBasicMaterial({ color }));
    shaft.position.set(0, shaftLen / 2, 0);
    g.add(shaft);
    const cone = new THREE.Mesh(
        new THREE.ConeGeometry(coneR, coneH, 8),
        new THREE.MeshBasicMaterial({ color }));
    cone.position.set(0, shaftLen + coneH / 2, 0);
    g.add(cone);
    const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: vcAxisLabel(label, color),
            transparent: true, depthTest: false }));
    sprite.position.set(0, shaftLen + coneH + 0.24, 0);
    sprite.scale.set(0.45, 0.45, 1);
    g.add(sprite);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    return g;
}
const vcCorner = new THREE.Vector3(-1, -1, -1);
const vcAxisLen = 2.4;
const xArrow = vcAxisArrow(new THREE.Vector3(1, 0, 0), vcAxisLen, 0xef4444, 'X');
xArrow.position.copy(vcCorner);
vcScene.add(xArrow);
const yArrow = vcAxisArrow(new THREE.Vector3(0, 1, 0), vcAxisLen, 0x22c55e, 'Y');
yArrow.position.copy(vcCorner);
vcScene.add(yArrow);
const zArrow = vcAxisArrow(new THREE.Vector3(0, 0, 1), vcAxisLen, 0x3b82f6, 'Z');
zArrow.position.copy(vcCorner);
vcScene.add(zArrow);

/* — Ground plane shadow below cube (rectangular gradient) — */
{
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    const imgData = ctx.getImageData(0, 0, S, S);
    const d = imgData.data;
    const half = S / 2;
    const fadeStart = 0.8; // inner 4/5 solid, outer 1/5 fades
    for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
            const cheb = Math.max(Math.abs(x - half) / half, Math.abs(y - half) / half);
            const alpha = cheb <= fadeStart ? 0.30
                : 0.30 * (1 - (cheb - fadeStart) / (1 - fadeStart));
            const i = (y * S + x) * 4;
            d[i] = 40; d[i+1] = 40; d[i+2] = 40;
            d[i+3] = Math.round(alpha * 255);
        }
    }
    ctx.putImageData(imgData, 0, 0);
    const gpTex = new THREE.CanvasTexture(c);
    gpTex.generateMipmaps = false;
    gpTex.minFilter = THREE.LinearFilter;
    const gp = new THREE.Mesh(
        new THREE.PlaneGeometry(2.8, 2.8),
        new THREE.MeshBasicMaterial({ map: gpTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    gp.position.set(0, 0, -1.2);
    vcScene.add(gp);
}

/* — Ground cross-lines (visible from side views where shadow plane is edge-on) — */
{
    const r = 1.4; /* half of 2.8 shadow plane */
    const gz = -1.2;
    const verts = new Float32Array([
        -r, 0, gz,   r, 0, gz,
        0, -r, gz,   0, r, gz,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
        color: 0x282828, opacity: 0.30, transparent: true, depthWrite: false,
    }));
    vcScene.add(line);
}

/* — Outer edges of the overall cube — */
const vcEdgeLines = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 2, 2)),
    new THREE.LineBasicMaterial({ color: 0x37474f, opacity: 0.25, transparent: true }));
vcScene.add(vcEdgeLines);

/* ViewCube interaction state */
const vcRaycaster = new THREE.Raycaster();
const vcMouse = new THREE.Vector2();
let vcHoveredPiece = null;

/* ── 3-Point Lighting ────────────────────────────── */
const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
scene.add(ambientLight);

/* Key light - main light from front-right-above (warm) */
const keyLight = new THREE.DirectionalLight(0xfffaec, 1.8);
keyLight.position.set(100, 150, 100);
scene.add(keyLight);

/* Fill light - softer light from front-left (cool) */
const fillLight = new THREE.DirectionalLight(0xeef4ff, 1.0);
fillLight.position.set(-80, 50, 80);
scene.add(fillLight);

/* Back/rim light - from behind for definition */
const backLight = new THREE.DirectionalLight(0xffffff, 1.0);
backLight.position.set(0, 50, -150);
scene.add(backLight);

/* Hemisphere for ambient fill */
const hemiLight = new THREE.HemisphereLight(0xf0f4f8, 0xd1d5db, 0.4);
scene.add(hemiLight);

/* Lighting presets */
let lightingMode = 0; /* 0=3-point, 1=flat, 2=dramatic */
function setLightingMode(mode) {
    lightingMode = mode;
    if (mode === 0) { /* 3-Point (default) */
        ambientLight.intensity = 0.4;
        keyLight.intensity = 0.9; keyLight.position.set(100, 150, 100);
        fillLight.intensity = 0.4; fillLight.position.set(-80, 50, 80);
        backLight.intensity = 0.3;
        hemiLight.intensity = 0.25;
    } else if (mode === 1) { /* Flat */
        ambientLight.intensity = 0.8;
        keyLight.intensity = 0.3;
        fillLight.intensity = 0.3;
        backLight.intensity = 0.1;
        hemiLight.intensity = 0.4;
    } else { /* Dramatic */
        ambientLight.intensity = 0.2;
        keyLight.intensity = 1.2; keyLight.position.set(150, 200, 50);
        fillLight.intensity = 0.15; fillLight.position.set(-100, 0, 50);
        backLight.intensity = 0.5;
        hemiLight.intensity = 0.1;
    }
    clog(`Lighting: ${['3-Point', 'Flat', 'Dramatic'][mode]}`);
}

/* View Cube removed */

/* ── State ──────────────────────────────────────── */
const DEFAULT_COLOR = new THREE.Color(0x90a4ae); /* Neutral gray for default faces */
const SELECT_TINT = new THREE.Color(0xd8e0f0); /* Slightly bluish white for selection */
const SELECT_EDGE_COLOR = new THREE.Color(0x2196f3); /* Blue highlight for selected-face edges */
const faceRegistry = new Map(); /* faceId → { vertStart, vertCount, originalColor, thread, tolerance, ... } */
const selectedFaceIds = new Set(); /* selected face IDs (integers) */
let mergedMesh = null; /* single merged THREE.Mesh */
let threadMesh = null; /* separate mesh for threaded cylinder faces */
let mergedEdgeMesh = null; /* merged edge LineSegments (position source for highlight) */
let highlightEdgeMesh = null; /* overlay LineSegments for selected-face edges */
let faceGroup = null, edgeGroup = null;
let lastFacesData = null; /* stored for rebuild on thread change */
let vcThreadsOn = true;
let colorSyncTimer = null, pendingSyncFaceId = null, pendingSyncHex = null, activeSyncPromise = null;
let modelUuid = null;   /* UUID for current model */
let isDxfModel = false;
let currentThickness = null;
const dxfThicknessSection = document.getElementById("dxf-thickness-section");
const dxfThicknessInput   = document.getElementById("dxf-thickness");
const dxfCurrentLabel     = document.getElementById("dxf-current-thickness");
const dxfUpdateBtn        = document.getElementById("dxf-update-btn");
let selectionClock = null; /* for pulsing selection */
let isColorPickerActive = false; /* disable selection glow during color pick */

/* Heat map colors & State */
let hmColorTight = "#f44336"; /* Red for tight tolerances */
let hmColorLoose = "#b0b0b0"; /* Gray for loose tolerances */
let isHeatMapActive = false;
let heatMapVisibility = {}; /* { "Linear 0.005": true/false } */
let heatMapColorOverrides = {}; /* { "Linear 0.005": "#ff0000" } */
let modelCentroid = new THREE.Vector3();
let modelMaxDim = 100; /* updated by fitCameraToGroup, used for zoom clamp */

/* ══════════════════════════════════════════════════
   GRID PLANE
   ══════════════════════════════════════════════════ */
const GRID_CONFIG = {
    baseUnit: 1.0,              /* 1 mm — change to rescale all spacings */
    levels: [10000, 1000, 100, 10], /* spacings in baseUnit: 10 m, 1 m, 10 cm, 1 cm */
    lineColor: [0.0, 0.0, 0.0],
    lineBaseAlpha: 0.5,
    lineAlphaStep: -0.05,
    lineWidthPx: 1.0,          /* finest-level line width in device pixels */
    lineWidthStep: 0.3,        /* extra px per level toward coarsest */
    diskFillColor: [0.82, 0.84, 0.88], /* bluish-gray disk fill */
    diskFillAlpha: 0.40,        /* 40% opacity fill under grid */
    diskDiameterScale: 4.0,     /* disk diameter = scale × model maxDim */
    fadeEndScale: 1.50,         /* fade-out ends at scale × diskRadius */
    fadeInPixels: 190,          /* cell fully visible above this px count (slow ramp) */
    fadeOutPixels: 10,          /* cell fully invisible below this */
    zoomOutMinFraction: 0.2,    /* model is at least this fraction of viewport */
};
let gridMesh = null;
let gridLineMesh = null;

const GRID_VERT = /* glsl */`
varying vec2 vWorldPos;
void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xy;
    gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const GRID_FRAG = /* glsl */`
precision highp float;
varying vec2 vWorldPos;

uniform float uSpacings[8];
uniform int   uLevelCount;
uniform float uBaseAlpha;
uniform float uAlphaStep;
uniform vec2  uFwidthWorld;
uniform float uLineWidthPx;
uniform float uLineWidthStep;
uniform float uFadeInPx;
uniform float uFadeOutPx;
uniform vec2  uCenter;
uniform float uDiskRadius;
uniform float uFadeRadius;
uniform vec3  uLineColor;
uniform vec3  uDiskFillColor;
uniform float uDiskFillAlpha;

void main() {
    float dist = length(vWorldPos - uCenter);
    float diskA = 1.0 - smoothstep(uDiskRadius, uFadeRadius, dist);
    if (diskA < 0.001) discard;

    float gridA = 0.0;

    for (int i = 0; i < 8; i++) {
        if (i >= uLevelCount) break;
        float sp = uSpacings[i];
        float la = max(uBaseAlpha + uAlphaStep * float(i), 0.05);

        /* Coarser levels get slightly thicker lines */
        float lw = uLineWidthPx + uLineWidthStep * float(uLevelCount - 1 - i);
        float halfW = lw * 0.5;

        vec2 fw = uFwidthWorld / sp;
        vec2 coord = (vWorldPos - uCenter) / sp;
        vec2 d = abs(fract(coord - 0.5) - 0.5);
        vec2 cov = clamp(vec2(halfW + 0.5) - d / fw, 0.0, 1.0);

        /* Per-axis fade: suppress coverage from axes where pixels span
           many cells (foreshortened → solid wash).  Only axes where
           grid cells are individually resolved contribute lines. */
        vec2 axisCellPx = 1.0 / max(fw, vec2(0.0001));
        vec2 axisT = clamp((axisCellPx - uFadeOutPx)
                         / max(uFadeInPx - uFadeOutPx, 1.0), 0.0, 1.0);
        vec2 axisZf = sqrt(axisT);
        float g = max(cov.x * axisZf.x, cov.y * axisZf.y);

        gridA = max(gridA, g * la);
    }

    /* Composite: grid lines over disk fill */
    float fillA = uDiskFillAlpha;
    float outA = gridA + fillA * (1.0 - gridA);
    vec3 outRGB = (uLineColor * gridA + uDiskFillColor * fillA * (1.0 - gridA))
                  / max(outA, 0.001);
    outA *= diskA;
    if (outA < 0.001) discard;
    gl_FragColor = vec4(outRGB, outA);
}`;

function createGridPlane(box3, center) {
    if (gridMesh) { scene.remove(gridMesh); gridMesh.geometry.dispose(); gridMesh.material.dispose(); gridMesh = null; }
    if (gridLineMesh) { scene.remove(gridLineMesh); gridLineMesh.geometry.dispose(); gridLineMesh.material.dispose(); gridLineMesh = null; }

    const size = box3.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const diskRadius = maxDim * GRID_CONFIG.diskDiameterScale * 0.5;
    const fadeRadius = diskRadius * GRID_CONFIG.fadeEndScale;

    const spacings = new Float32Array(8);
    GRID_CONFIG.levels.forEach((s, i) => { spacings[i] = s * GRID_CONFIG.baseUnit; });

    const mat = new THREE.ShaderMaterial({
        vertexShader: GRID_VERT,
        fragmentShader: GRID_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
            uSpacings:       { value: spacings },
            uLevelCount:     { value: GRID_CONFIG.levels.length },
            uBaseAlpha:      { value: GRID_CONFIG.lineBaseAlpha },
            uAlphaStep:      { value: GRID_CONFIG.lineAlphaStep },
            uFwidthWorld:    { value: new THREE.Vector2(0.1, 0.1) },
            uLineWidthPx:    { value: GRID_CONFIG.lineWidthPx },
            uLineWidthStep:  { value: GRID_CONFIG.lineWidthStep },
            uFadeInPx:       { value: GRID_CONFIG.fadeInPixels },
            uFadeOutPx:      { value: GRID_CONFIG.fadeOutPixels },
            uCenter:         { value: new THREE.Vector2(center.x, center.y) },
            uDiskRadius:     { value: diskRadius },
            uFadeRadius:     { value: fadeRadius },
            uLineColor:      { value: new THREE.Vector3(...GRID_CONFIG.lineColor) },
            uDiskFillColor:  { value: new THREE.Vector3(...GRID_CONFIG.diskFillColor) },
            uDiskFillAlpha:  { value: GRID_CONFIG.diskFillAlpha },
        },
    });

    /* Geometry must extend far beyond the fade circle so that at extreme
       viewing angles the polygon edge never enters the viewport.  The shader
       discards everything past fadeRadius, so the extra area is free. */
    const geoSize = fadeRadius * 20;
    const geo = new THREE.PlaneGeometry(geoSize, geoSize, 1, 1);
    gridMesh = new THREE.Mesh(geo, mat);
    gridMesh.position.set(center.x, center.y, box3.min.z - 0.01);
    gridMesh.renderOrder = -1;
    gridMesh.frustumCulled = false;
    scene.add(gridMesh);

    /* Cross-lines at grid Z level — visible when grid is edge-on (side views) */
    const r = fadeRadius;
    const lineVerts = new Float32Array([
        -r, 0, 0,   r, 0, 0,
         0,-r, 0,   0, r, 0,
    ]);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(lineVerts, 3));
    const [lr, lg, lb] = GRID_CONFIG.lineColor;
    gridLineMesh = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({
        color: new THREE.Color(lr, lg, lb),
        opacity: GRID_CONFIG.lineBaseAlpha,
        transparent: true,
        depthWrite: false,
    }));
    gridLineMesh.position.copy(gridMesh.position);
    gridLineMesh.renderOrder = -1;
    gridLineMesh.frustumCulled = false;
    scene.add(gridLineMesh);
    clog("Grid plane created");
}

/* Default grid before any model loads (100mm cube at origin) */
createGridPlane(
    new THREE.Box3(new THREE.Vector3(-50, -50, -50), new THREE.Vector3(50, 50, 50)),
    new THREE.Vector3(0, 0, 0)
);

/* ══════════════════════════════════════════════════
   THREAD SHADER
   ══════════════════════════════════════════════════ */

/* Standard coarse pitches (mm) for metric thread sizes */
const METRIC_COARSE_PITCH = {
    "M1": 0.25, "M1.2": 0.25, "M1.4": 0.3, "M1.6": 0.35, "M2": 0.4,
    "M2.5": 0.45, "M3": 0.5, "M3.5": 0.6, "M4": 0.7, "M5": 0.8,
    "M6": 1.0, "M7": 1.0, "M8": 1.25, "M10": 1.5, "M12": 1.75,
    "M14": 2.0, "M16": 2.0, "M18": 2.5, "M20": 2.5, "M22": 2.5,
    "M24": 3.0, "M27": 3.0, "M30": 3.5, "M33": 3.5, "M36": 4.0,
    "M39": 4.0, "M42": 4.5, "M45": 4.5, "M48": 5.0, "M52": 5.0,
    "M56": 5.5, "M60": 5.5, "M64": 6.0,
};

/* Thread profile half-angles (radians) by type prefix */
const THREAD_PROFILES = {
    "UNC": 0.5236, "UNF": 0.5236, "UNEF": 0.5236, "STI": 0.5236, "Keensert": 0.5236,
    "M ": 0.5236, "MF": 0.5236,
    "NPT": 0.5236, "NPTF": 0.5236,
    "BSW": 0.4800, "BSF": 0.4800, "BSPT": 0.4800, "BSPP": 0.4800,
};
const DEFAULT_HALF_ANGLE = 0.5236; /* 60-degree V-thread */

function parseThreadPitchMM(thread) {
    if (!thread) return 1.0;
    /* 1. Explicit pitch field */
    if (thread.pitch) {
        const tpi = thread.pitch.match(/^([\d.]+)\s*TPI$/i);
        if (tpi) return 25.4 / parseFloat(tpi[1]);
        const mm = parseFloat(thread.pitch);
        if (!isNaN(mm) && mm > 0) return mm;
    }
    /* 2. TPI embedded in size (e.g. "1/4-20", "#10-24") */
    if (thread.size) {
        const m = thread.size.match(/-([\d.]+)$/);
        if (m) return 25.4 / parseFloat(m[1]);
        /* 3. Metric coarse lookup */
        const key = thread.size.match(/^M[\d.]+/)?.[0];
        if (key && METRIC_COARSE_PITCH[key]) return METRIC_COARSE_PITCH[key];
    }
    return 1.0;
}

function getThreadHalfAngle(threadType) {
    if (!threadType) return DEFAULT_HALF_ANGLE;
    for (const prefix in THREAD_PROFILES) {
        if (threadType.startsWith(prefix)) return THREAD_PROFILES[prefix];
    }
    return DEFAULT_HALF_ANGLE;
}

function computeThreadDepth(pitch, halfAngle) {
    /* ISO standard: actual depth = 5/8 of theoretical H */
    return pitch / (2 * Math.tan(halfAngle)) * 0.625;
}

const THREAD_VERT = /* glsl */`
/* vec3 color — injected by Three.js via vertexColors:true */
attribute vec3 aCylCenter;
attribute vec3 aCylAxis;
attribute float aCylRadius;
attribute float aThreadPitch;
attribute float aThreadProfile;
attribute float aThreadDepth;
attribute float aIsInternal;
attribute float aSelected;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vColor;
varying vec2 vCylUV;
varying vec3 vCylCenter;
varying vec3 vCylAxis;
varying float vRadius;
varying float vPitch;
varying float vProfile;
varying float vDepth;
varying float vInternal;
varying float vSelected;

void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vColor = color;
    vCylCenter = aCylCenter;
    vCylAxis = aCylAxis;
    vRadius = aCylRadius;
    vPitch = aThreadPitch;
    vProfile = aThreadProfile;
    vDepth = aThreadDepth;
    vInternal = aIsInternal;
    vSelected = aSelected;

    /* Cylinder-local UV: u = angle, v = height along axis */
    vec3 toPoint = wp.xyz - aCylCenter;
    float v = dot(toPoint, aCylAxis);
    vec3 radial = toPoint - v * aCylAxis;
    vec3 refDir = abs(aCylAxis.z) < 0.99
        ? normalize(cross(aCylAxis, vec3(0.0, 0.0, 1.0)))
        : normalize(cross(aCylAxis, vec3(1.0, 0.0, 0.0)));
    vec3 biDir = cross(aCylAxis, refDir);
    vCylUV = vec2(atan(dot(radial, biDir), dot(radial, refDir)), v);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const THREAD_FRAG = /* glsl */`
precision highp float;

#include <common>
#include <lights_pars_begin>

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vColor;
varying vec2 vCylUV;
varying vec3 vCylCenter;
varying vec3 vCylAxis;
varying float vRadius;
varying float vPitch;
varying float vProfile;
varying float vDepth;
varying float vInternal;
varying float vSelected;

uniform float uShowThreads;
uniform float uShininess;
uniform vec3  uSpecular;

void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 baseColor = vColor;

    /* Selection tint (match merged mesh render-loop behavior) */
    if (vSelected > 0.5) {
        baseColor = min(baseColor * 0.6 + vec3(0.847, 0.878, 0.941) * 0.4
                        + vec3(0.08, 0.10, 0.14), vec3(1.0));
    }

    if (uShowThreads > 0.5 && vPitch > 0.001) {
        /* PI2 already defined by #include <common> */
        /* Helix parameter: number of thread turns at this point */
        float hp = (vCylUV.y + vCylUV.x * vPitch / PI2) / vPitch;
        float t = fract(hp);
        float pattern = abs(t - 0.5) * 2.0; /* 0 = crest, 1 = root */

        /* Anti-aliasing: fade when helix period is sub-pixel */
        float dhp_dx = dFdx(hp);
        float dhp_dy = dFdy(hp);
        /* Suppress atan seam artifacts */
        if (abs(dFdx(vCylUV.x)) > 3.0) dhp_dx = 0.0;
        if (abs(dFdy(vCylUV.x)) > 3.0) dhp_dy = 0.0;
        float pixelSpan = length(vec2(dhp_dx, dhp_dy));
        float fade = smoothstep(0.5, 0.15, pixelSpan);

        /* Normal perturbation */
        vec3 toPoint = vWorldPos - vCylCenter;
        float vCoord = dot(toPoint, vCylAxis);
        vec3 radial = normalize(toPoint - vCoord * vCylAxis);
        vec3 tangential = cross(vCylAxis, radial);

        /* Helix direction on unwrapped cylinder surface */
        vec3 helixDir = normalize(tangential * vRadius
                                  + vCylAxis * vPitch / PI2);
        vec3 grooveDir = cross(radial, helixDir);

        /* Thread flank slope: ascending vs descending */
        float slopeSign = (t < 0.5) ? 1.0 : -1.0;
        if (vInternal > 0.5) slopeSign = -slopeSign;
        float slopeMag = tan(vProfile) * fade * 0.25;
        N = normalize(N + grooveDir * slopeSign * slopeMag);

        /* Subtle darkening in roots for depth cue */
        float rootDarken = 1.0 - pattern * fade * 0.12;
        baseColor *= max(rootDarken, 0.75);
    }

    /* Phong lighting using Three.js light uniforms */
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 ambient = ambientLightColor * baseColor;
    vec3 diffuse = vec3(0.0);
    vec3 spec = vec3(0.0);

    #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
        vec3 L = directionalLights[i].direction;
        vec3 lc = directionalLights[i].color;
        diffuse += lc * baseColor * max(dot(N, L), 0.0);
        vec3 H = normalize(L + V);
        spec += lc * uSpecular * pow(max(dot(N, H), 0.0), uShininess);
    }
    #endif

    #if NUM_HEMI_LIGHTS > 0
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) {
        float hDot = dot(N, hemisphereLights[i].direction) * 0.5 + 0.5;
        diffuse += mix(hemisphereLights[i].groundColor,
                       hemisphereLights[i].skyColor, hDot) * baseColor;
    }
    #endif

    gl_FragColor = vec4(ambient + diffuse + spec, 1.0);
}`;

function createThreadShaderMaterial() {
    return new THREE.ShaderMaterial({
        vertexShader: THREAD_VERT,
        fragmentShader: THREAD_FRAG,
        lights: true,
        side: THREE.DoubleSide,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: THREE.UniformsUtils.merge([
            THREE.UniformsLib.lights,
            {
                uShowThreads: { value: 1.0 },
                uShininess:   { value: 40.0 },
                uSpecular:    { value: new THREE.Color(0x222222) },
            }
        ]),
    });
}

/* ══════════════════════════════════════════════════
   VERTEX COLOR HELPER
   ══════════════════════════════════════════════════ */
function setFaceVertexColor(faceId, color) {
    const record = faceRegistry.get(faceId);
    if (!record) return;
    const target = record.meshType === 'thread' ? threadMesh : mergedMesh;
    if (!target) return;
    const colorAttr = target.geometry.getAttribute('color');
    for (let i = 0; i < record.vertCount; i++) {
        colorAttr.setXYZ(record.vertStart + i, color.r, color.g, color.b);
    }
    colorAttr.needsUpdate = true;
}

function updateEdgeHighlight() {
    if (!mergedEdgeMesh || !highlightEdgeMesh) return;
    if (selectedFaceIds.size === 0) {
        highlightEdgeMesh.geometry.setDrawRange(0, 0);
        return;
    }
    const srcPos = mergedEdgeMesh.geometry.getAttribute('position').array;
    const dstPos = highlightEdgeMesh.geometry.getAttribute('position');
    let offset = 0;
    for (const faceId of selectedFaceIds) {
        const record = faceRegistry.get(faceId);
        if (!record || !record.edgeVertCount) continue;
        const srcStart = record.edgeVertStart * 3;
        dstPos.array.set(srcPos.subarray(srcStart, srcStart + record.edgeVertCount * 3), offset * 3);
        offset += record.edgeVertCount;
    }
    dstPos.needsUpdate = true;
    highlightEdgeMesh.geometry.setDrawRange(0, offset);
}

/* ══════════════════════════════════════════════════
   HEAT MAP LOGIC
   ══════════════════════════════════════════════════ */
function applyHeatMap() {
    if (!isHeatMapActive || (!mergedMesh && !threadMesh)) return;

    for (const [faceId, record] of faceRegistry) {
        /* Save original color before heat map overwrites it */
        if (!record.savedColor) {
            record.savedColor = record.originalColor.clone();
        }

        const tol = record.tolerance;
        if (tol && tol.type && tol.type !== 'None') {
            const key = `${tol.type} ${tol.value || ''}`;

            if (heatMapVisibility[key] === false) {
                setFaceVertexColor(faceId, new THREE.Color(0xf0f0f0)); /* Ghosted */
            } else {
                /* Determine color based on value (Tight vs Loose) */
                let isTight = false;
                if (tol.value) {
                    const v = parseFloat(tol.value);
                    if (!isNaN(v) && v <= 0.005) isTight = true;
                }
                const defColor = isTight ? hmColorTight : hmColorLoose;
                setFaceVertexColor(faceId, new THREE.Color(heatMapColorOverrides[key] || defColor));
            }
        } else {
            /* No tolerance data -> Light Gray */
            setFaceVertexColor(faceId, new THREE.Color(0xe0e0e0));
        }
    }
    clog("Heat Map: Updated");
}

function removeHeatMap() {
    isHeatMapActive = false;
    if (!mergedMesh && !threadMesh) return;

    for (const [faceId, record] of faceRegistry) {
        const restoreColor = record.savedColor || record.originalColor || DEFAULT_COLOR;
        setFaceVertexColor(faceId, restoreColor);
    }
    clog("Heat Map: Deactivated");
}

function loadHeatMapManager() {
    const hmGroups = document.getElementById('heatmap-groups');
    if (!hmGroups) return;

    const tolMap = {};
    for (const [faceId, record] of faceRegistry) {
        const tol = record.tolerance;
        if (tol && tol.type && tol.type !== 'None') {
            const key = `${tol.type} ${tol.value || ''}`;
            if (!tolMap[key]) tolMap[key] = [];
            tolMap[key].push(faceId);
        }
    }

    const keys = Object.keys(tolMap).sort();
    if (keys.length === 0) {
        hmGroups.innerHTML = '<div style="color:#6b7280; font-size:11px; font-style:italic;">No tolerance data found.</div>';
    } else {
        hmGroups.innerHTML = '';
        keys.forEach(key => {
            const faceIds = tolMap[key];
            const isVisible = heatMapVisibility[key] !== false;

            /* Calculate default color for this group */
            let defColor = hmColorLoose;
            const firstRecord = faceRegistry.get(faceIds[0]);
            /* Check if first face has a custom color (not default grey) */
            let hasCustomColor = false;
            if (firstRecord && firstRecord.originalColor) {
                const hex = "#" + firstRecord.originalColor.getHexString();
                if (hex !== "#90a4ae") {
                    defColor = hex;
                    hasCustomColor = true;
                }
            }

            if (!hasCustomColor) {
                /* Heuristic: check first face's value */
                let isTight = false;
                const firstTol = firstRecord?.tolerance;
                if (firstTol && firstTol.value) {
                    const v = parseFloat(firstTol.value);
                    if (!isNaN(v) && v <= 0.005) isTight = true;
                }
                defColor = isTight ? hmColorTight : hmColorLoose;
            }

            const activeColor = heatMapColorOverrides[key] || defColor;
            /* Store the computed color so applyHeatMap uses it */
            if (!heatMapColorOverrides[key]) {
                heatMapColorOverrides[key] = activeColor;
            }

            const group = document.createElement('div');
            group.className = 'thread-group';
            if (!isVisible) group.style.opacity = '0.6';

            group.innerHTML = `
                <div class="thread-group-header">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <div class="group-icon group-vis-toggle" title="Toggle Visibility" style="cursor:pointer; opacity:0.9; color:#64748b;">
                             ${isVisible ?
                    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>' :
                    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M1 1l22 22"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/></svg>'
                }
                        </div>
                        <input type="color" class="group-color-picker" value="${activeColor}" style="width:24px; height:24px; border:none; padding:0; background:none; cursor:pointer;">
                        <span class="thread-group-title" style="${!isVisible ? 'text-decoration:line-through; color:#888;' : ''}">${key}</span>
                    </div>

                    <div style="display:flex; align-items:center; gap:8px;">
                        <span class="thread-group-count">${faceIds.length}</span>
                        <div class="group-icon group-delete" title="Delete Group" style="cursor:pointer; opacity:0.7; color:#ef4444; margin-left:4px;">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                        </div>
                    </div>
                </div>
                <div class="thread-group-content" style="${!isVisible ? 'display:none;' : ''}">
                    ${faceIds.map((fid, i) => `<div class="thread-item">Face ${i + 1}: ${String(fid).slice(0, 8)}</div>`).join('')}
                </div>
            `;

            /* Header click to expand (excluding icons) */
            const header = group.querySelector('.thread-group-header');
            header.addEventListener('click', (e) => {
                if (e.target.closest('.group-icon') || e.target.tagName === 'INPUT') return;
                group.classList.toggle('expanded');
            });

            /* Visibility Toggle */
            const visBtn = group.querySelector('.group-vis-toggle');
            visBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                heatMapVisibility[key] = !isVisible;
                loadHeatMapManager();
                if (isHeatMapActive) applyHeatMap();
            });

            /* Delete Group */
            const delBtn = group.querySelector('.group-delete');
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (!confirm(`Delete tolerance group "${key}"? This will remove tolerances from ${faceIds.length} faces.`)) return;

                const updates = faceIds.map(fid => ({ face_id: fid, tolerance: null }));

                fetch('/set_tolerance', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ updates })
                })
                    .then(r => r.json())
                    .then(data => {
                        if (data.ok) {
                            faceIds.forEach(fid => {
                                const rec = faceRegistry.get(fid);
                                if (rec) rec.tolerance = null;
                            });
                            clog(`Deleted tolerance group: ${key}`, "ok");
                            loadHeatMapManager();
                            if (isHeatMapActive) applyHeatMap();
                        } else {
                            clog("Failed to delete tolerance group", "err");
                            alert("Failed to delete tolerance group");
                        }
                    })
                    .catch(e => {
                        clog("Error deleting group: " + e, "err");
                    });
            });

            /* Color Picker */
            const picker = group.querySelector('.group-color-picker');
            picker.addEventListener('input', (e) => {
                e.stopPropagation();
                heatMapColorOverrides[key] = e.target.value;
                if (isHeatMapActive) applyHeatMap();

                /* Sync to backend */
                const updates = faceIds.map(fid => ({ face_id: fid, color: e.target.value }));
                syncBatchColor(updates);
            });
            picker.addEventListener('click', (e) => e.stopPropagation());

            hmGroups.appendChild(group);
        });
    }

    /* Ensure the viewport colors match the current group settings */
    if (isHeatMapActive) applyHeatMap();
}

/* ── Resize ─────────────────────────────────────── */
function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    const aspect = w / h;
    /* For orthographic camera, update frustum bounds */
    const frustum = camera.top - camera.bottom; /* current frustum height */
    camera.left = -frustum * aspect / 2;
    camera.right = frustum * aspect / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
}
window.addEventListener("resize", resize); resize();

/* ── ViewCube Animation ────────────────────────────── */
let vcAnimating = false;
const vcAnimStartOffset = new THREE.Vector3();
const vcAnimRotQuat = new THREE.Quaternion();
let vcAnimDist = 0;
let vcAnimStartTime = 0;
const _vcTempQuat = new THREE.Quaternion();
const _vcTempVec  = new THREE.Vector3();

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function animateToDirection(dir) {
    if (vcAnimating) return;
    const offset = camera.position.clone().sub(controls.target);
    vcAnimDist = offset.length();
    const startDir = offset.normalize();
    const endDir = dir.clone().normalize();

    /* Near-antiparallel (180° flip) → nudge to avoid degenerate quat */
    if (startDir.dot(endDir) < -0.999) {
        endDir.x += 0.01;
        endDir.normalize();
    }

    vcAnimStartOffset.copy(startDir);
    vcAnimRotQuat.setFromUnitVectors(startDir, endDir);
    vcAnimStartTime = performance.now();
    vcAnimating = true;
}

/* Roll animation (CW/CCW rotation of camera.up around view axis) */
let vcRollAnimating = false;
const vcRollStartUp = new THREE.Vector3();
const vcRollEndUp = new THREE.Vector3();
let vcRollStartTime = 0;

function animateRoll(angle) {
    if (vcAnimating || vcRollAnimating) return;
    const viewDir = camera.position.clone().sub(controls.target).normalize();
    const q = new THREE.Quaternion().setFromAxisAngle(viewDir, angle);
    vcRollStartUp.copy(camera.up);
    vcRollEndUp.copy(camera.up).applyQuaternion(q).normalize();
    vcRollStartTime = performance.now();
    vcRollAnimating = true;
}

/* Home: animate to top-right-front corner, reset roll to Z-up, fit model */
const VC_HOME_DIR = new THREE.Vector3(1, 1, 1).normalize();
vcHomeBtn.addEventListener('click', () => {
    vcRollAnimating = false;
    camera.up.set(0, 0, 1);
    animateToDirection(VC_HOME_DIR);
    if (faceGroup) {
        setTimeout(() => { fitCameraToGroup(faceGroup); }, VC_ANIM_DURATION + 50);
    }
});

/* Roll buttons */
vcWiddershinsBtn.addEventListener('click', () => { animateRoll(Math.PI / 2); });
vcClockwiseBtn.addEventListener('click', () => { animateRoll(-Math.PI / 2); });

/* Cancel animation when user grabs the camera */
controls.addEventListener('start', () => { vcAnimating = false; vcRollAnimating = false; });

/* ── ViewCube Interaction (on its own canvas) ──────── */
function vcHighlight(piece) {
    if (piece) for (const m of piece.mats) { m.emissive.setHex(VC_HOVER_EMISSIVE); m.emissiveIntensity = 0.4; }
}
function vcUnhighlight(piece) {
    if (piece) for (const m of piece.mats) m.emissive.setHex(0x000000);
}

function vcNDC(e) {
    const r = vcRenderer.domElement.getBoundingClientRect();
    vcMouse.x =  ((e.clientX - r.left) / r.width) * 2 - 1;
    vcMouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
}

let vcPtrDown = { x: 0, y: 0 };
vcRenderer.domElement.addEventListener('pointerdown', e => {
    vcPtrDown = { x: e.clientX, y: e.clientY };
});
vcRenderer.domElement.addEventListener('pointerup', e => {
    if (Math.hypot(e.clientX - vcPtrDown.x, e.clientY - vcPtrDown.y) > 5) return;
    vcNDC(e);
    vcRaycaster.setFromCamera(vcMouse, vcCamera);
    const hits = vcRaycaster.intersectObjects(vcMeshes);
    if (!hits.length) return;
    const piece = vcPieces.find(p => p.mesh === hits[0].object);
    if (piece) animateToDirection(piece.dir);
});

vcRenderer.domElement.addEventListener('pointermove', e => {
    vcNDC(e);
    vcRaycaster.setFromCamera(vcMouse, vcCamera);
    const hits = vcRaycaster.intersectObjects(vcMeshes);
    if (hits.length) {
        const piece = vcPieces.find(p => p.mesh === hits[0].object);
        if (piece && piece !== vcHoveredPiece) {
            vcUnhighlight(vcHoveredPiece);
            vcHoveredPiece = piece;
            vcHighlight(piece);
        }
        vcRenderer.domElement.style.cursor = 'pointer';
    } else {
        if (vcHoveredPiece) { vcUnhighlight(vcHoveredPiece); vcHoveredPiece = null; }
        vcRenderer.domElement.style.cursor = '';
    }
});
vcRenderer.domElement.addEventListener('pointerleave', () => {
    vcUnhighlight(vcHoveredPiece); vcHoveredPiece = null;
    vcRenderer.domElement.style.cursor = '';
});

/* ── Render loop ────────────────────────────────── */
(function animate() {
    requestAnimationFrame(animate);
    controls.update();

    /* ViewCube camera-snap animation tick */
    if (vcAnimating) {
        const elapsed = performance.now() - vcAnimStartTime;
        const t = Math.min(elapsed / VC_ANIM_DURATION, 1.0);
        const e = easeInOutCubic(t);
        const partialQuat = _vcTempQuat.identity().slerp(vcAnimRotQuat, e);
        const offset = _vcTempVec.copy(vcAnimStartOffset)
            .applyQuaternion(partialQuat).multiplyScalar(vcAnimDist);
        camera.position.copy(controls.target).add(offset);
        camera.lookAt(controls.target);
        camera.updateProjectionMatrix();
        if (t >= 1.0) vcAnimating = false;
    }

    /* ViewCube roll animation tick */
    if (vcRollAnimating) {
        const elapsed = performance.now() - vcRollStartTime;
        const t = Math.min(elapsed / VC_ANIM_DURATION, 1.0);
        const e = easeInOutCubic(t);
        camera.up.copy(vcRollStartUp).lerp(vcRollEndUp, e).normalize();
        camera.lookAt(controls.target);
        camera.updateProjectionMatrix();
        if (t >= 1.0) vcRollAnimating = false;
    }

    /* Hard zoom-out clamp */
    const baseFrustum = camera.top - camera.bottom;
    const minZoom = GRID_CONFIG.zoomOutMinFraction * baseFrustum / modelMaxDim;
    if (camera.zoom < minZoom) {
        camera.zoom = minZoom;
        camera.updateProjectionMatrix();
    }

    /* Selection highlight — 40% lerp towards bluish white + additive emissive */
    if (selectedFaceIds.size > 0 && !isColorPickerActive && mergedMesh) {
        const colorAttr = mergedMesh.geometry.getAttribute('color');
        for (const faceId of selectedFaceIds) {
            const record = faceRegistry.get(faceId);
            if (!record || record.meshType !== 'merged') continue;
            const base = record.originalColor;
            const r = Math.min(1, base.r * 0.6 + SELECT_TINT.r * 0.4 + 0.08);
            const g = Math.min(1, base.g * 0.6 + SELECT_TINT.g * 0.4 + 0.10);
            const b = Math.min(1, base.b * 0.6 + SELECT_TINT.b * 0.4 + 0.14);
            for (let i = 0; i < record.vertCount; i++) {
                colorAttr.setXYZ(record.vertStart + i, r, g, b);
            }
        }
        colorAttr.needsUpdate = true;
    }

    /* Thread mesh selection via aSelected attribute (shader handles tinting) */
    if (threadMesh) {
        const selAttr = threadMesh.geometry.getAttribute('aSelected');
        selAttr.array.fill(0);
        if (selectedFaceIds.size > 0 && !isColorPickerActive) {
            for (const faceId of selectedFaceIds) {
                const record = faceRegistry.get(faceId);
                if (!record || record.meshType !== 'thread') continue;
                for (let i = 0; i < record.vertCount; i++) {
                    selAttr.setX(record.vertStart + i, 1.0);
                }
            }
        }
        selAttr.needsUpdate = true;
    }

    /* Compute fwidth(worldPos.xy) on CPU for the grid plane (Z = const).
       Project pixel footprint onto the grid plane along the camera's
       view direction.  matrixWorld cols: [right, up, localZ, pos].
       localZ.z (mw[10]) → 0 as camera goes edge-on; clamp to prevent
       blowup while still correcting for moderate foreshortening. */
    if (gridMesh) {
        const zoom = camera.zoom || 1;
        const fh = (camera.top - camera.bottom) / zoom;
        const fw = (camera.right - camera.left) / zoom;
        const pr = window.devicePixelRatio || 1;
        const devW = (container.clientWidth || 1) * pr;
        const devH = (container.clientHeight || 1) * pr;
        const pxR = fw / devW;
        const pxU = fh / devH;
        const mw = camera.matrixWorld.elements;
        /* clamp localZ.z so correction stays finite (≈ 87° max tilt) */
        const fz = mw[10];
        const safeFz = Math.abs(fz) > 0.05 ? fz : (fz >= 0 ? 0.05 : -0.05);
        const k = 1.0 / safeFz;
        const fwX = Math.abs(pxR * (mw[0] - mw[2] * mw[8] * k))
                  + Math.abs(pxU * (mw[4] - mw[6] * mw[8] * k));
        const fwY = Math.abs(pxR * (mw[1] - mw[2] * mw[9] * k))
                  + Math.abs(pxU * (mw[5] - mw[6] * mw[9] * k));
        gridMesh.material.uniforms.uFwidthWorld.value.set(
            Math.max(fwX, 1e-8), Math.max(fwY, 1e-8));
    }

    renderer.render(scene, camera);

    /* ── ViewCube (separate canvas) ── */
    const vcDir = _vcTempVec.copy(camera.position).sub(controls.target).normalize();
    vcCamera.position.copy(vcDir.multiplyScalar(20));
    vcCamera.up.copy(camera.up);
    vcCamera.lookAt(0, 0, 0);
    vcRenderer.render(vcScene, vcCamera);
})();

/* ══════════════════════════════════════════════════
   LIGHTING MODAL
   ══════════════════════════════════════════════════ */
const lightingModal = document.getElementById("lighting-modal");
const closeLightingBtn = document.getElementById("close-lighting");
const lightPreset = document.getElementById("light-preset");
const lightAmbient = document.getElementById("light-ambient");
const lightKey = document.getElementById("light-key");
const lightFill = document.getElementById("light-fill");
const lightBack = document.getElementById("light-back");

if (closeLightingBtn) {
    closeLightingBtn.addEventListener("click", () => {
        lightingModal.classList.add("hidden");
    });
}

/* Update lights from sliders */
function updateLights() {
    ambientLight.intensity = parseFloat(lightAmbient.value);
    keyLight.intensity = parseFloat(lightKey.value);
    fillLight.intensity = parseFloat(lightFill.value);
    backLight.intensity = parseFloat(lightBack.value);
}

[lightAmbient, lightKey, lightFill, lightBack].forEach(el => {
    if (el) el.addEventListener("input", updateLights);
});

/* Presets */
if (lightPreset) {
    lightPreset.addEventListener("change", () => {
        const mode = parseInt(lightPreset.value);
        setLightingMode(mode);
    });
}
/* Override setLightingMode to update sliders too */
const _originalSetLightingMode = setLightingMode;
setLightingMode = function (mode) {
    /* Call original to set lights */
    _originalSetLightingMode(mode);

    /* Update UI sliders to match */
    lightAmbient.value = ambientLight.intensity;
    lightKey.value = keyLight.intensity;
    fillLight.value = fillLight.intensity;
    backLight.value = backLight.intensity;
    lightPreset.value = mode;
};

/* ══════════════════════════════════════════════════
   DROP ZONE & FILE IMPORT
   ══════════════════════════════════════════════════ */
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(evt => {
    dropZone.addEventListener(evt, e => { e.preventDefault(); e.stopPropagation(); });
});
['dragenter', 'dragover'].forEach(evt => {
    dropZone.addEventListener(evt, () => dropZone.classList.add('drag-over'));
});
['dragleave', 'drop'].forEach(evt => {
    dropZone.addEventListener(evt, () => dropZone.classList.remove('drag-over'));
});
dropZone.addEventListener('drop', e => {
    const files = e.dataTransfer.files;
    if (files.length) {
        fileInput.files = files;
        fileInput.dispatchEvent(new Event('change'));
    }
});
dropZone.addEventListener('click', () => fileInput.click());

fileInput.addEventListener("change", async () => {
    if (!fileInput.files.length) return;
    const file = fileInput.files[0];
    const name = file.name;
    uploadLabel.innerHTML = name;
    dropZone.classList.add('has-file');
    clog(`Uploading ${name}...`);

    const formData = new FormData();
    formData.append("file", file);

    /* Send pre-set thickness for DXF uploads */
    if (name.toLowerCase().endsWith(".dxf") && dxfThicknessInput.value) {
        formData.append("thickness", dxfThicknessInput.value);
    }

    loading.classList.remove("hidden");
    exportSection.classList.add("hidden");
    deselectAll();

    try {
        const resp = await fetch("/upload", { method: "POST", body: formData });
        const data = await resp.json();
        if (!resp.ok) { clog(data.error || "Upload failed", "err"); alert(data.error); return; }
        modelUuid = data.uuid || null;
        if (modelUuid) {
            modelUuidEl.textContent = modelUuid;
            history.pushState(null, '', '/' + modelUuid);
            clog(`Model persistent at /${modelUuid}`);
        }
        _applyDxfState(data);
        clog(`Loaded ${data.faces.length} faces from ${name}`, "ok");
        buildScene(data.faces);
    } catch (err) {
        clog("Upload error: " + err.message, "err");
    } finally {
        loading.classList.add("hidden");
    }
});

/* ── DXF thickness state ─────────────────────────── */
function _applyDxfState(data) {
    isDxfModel = !!data.is_dxf;
    if (isDxfModel) {
        currentThickness = data.thickness;
        dxfThicknessInput.value = currentThickness;
        dxfCurrentLabel.textContent = currentThickness.toFixed(4);
        dxfThicknessSection.classList.remove("hidden");
        clog(`DXF extruded at thickness ${currentThickness.toFixed(4)}`, "ok");
    } else {
        currentThickness = null;
        dxfThicknessSection.classList.add("hidden");
    }
}

dxfUpdateBtn.addEventListener("click", async () => {
    if (!modelUuid || !isDxfModel) return;
    const val = parseFloat(dxfThicknessInput.value);
    if (isNaN(val) || val <= 0) { clog("Invalid thickness", "err"); return; }

    loading.classList.remove("hidden");
    deselectAll();
    try {
        const resp = await fetch(`/re-extrude/${modelUuid}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ thickness: val }),
        });
        const data = await resp.json();
        if (!resp.ok) { clog(data.error || "Re-extrude failed", "err"); return; }
        currentThickness = data.thickness;
        dxfCurrentLabel.textContent = currentThickness.toFixed(4);
        dxfThicknessInput.value = currentThickness;
        clog(`Re-extruded at thickness ${currentThickness.toFixed(4)}`, "ok");
        buildScene(data.faces);
    } catch (err) {
        clog("Re-extrude error: " + err.message, "err");
    } finally {
        loading.classList.add("hidden");
    }
});

/* ══════════════════════════════════════════════════
   BUILD SCENE
   ══════════════════════════════════════════════════ */
function buildScene(faces, { fitCamera = true } = {}) {
    lastFacesData = faces;

    if (fitCamera && gridMesh) { scene.remove(gridMesh); gridMesh.geometry.dispose(); gridMesh.material.dispose(); gridMesh = null; }
    if (fitCamera && gridLineMesh) { scene.remove(gridLineMesh); gridLineMesh.geometry.dispose(); gridLineMesh.material.dispose(); gridLineMesh = null; }
    if (faceGroup) { scene.remove(faceGroup); faceGroup.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }); }
    if (edgeGroup) { scene.remove(edgeGroup); edgeGroup.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }); }
    if (highlightEdgeMesh) { scene.remove(highlightEdgeMesh); highlightEdgeMesh.geometry.dispose(); highlightEdgeMesh.material.dispose(); }
    faceRegistry.clear(); selectedFaceIds.clear();
    mergedMesh = null; threadMesh = null; mergedEdgeMesh = null; highlightEdgeMesh = null;
    faceGroup = new THREE.Group();
    edgeGroup = new THREE.Group();

    /* Edge extraction arrays (shared by both mesh groups) */
    const edgeArrays = [];
    const edgeFaceIdMap = [];
    let totalEdgeFloats = 0;

    function _extractEdgesAndNormals(fd) {
        const tmpGeo = new THREE.BufferGeometry();
        tmpGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fd.vertices), 3));
        const srcIdx = fd.indices || [];
        if (srcIdx.length) tmpGeo.setIndex(new THREE.BufferAttribute(new Uint32Array(srcIdx), 1));
        if (fd.normals?.length) {
            tmpGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(fd.normals), 3));
        } else {
            tmpGeo.computeVertexNormals();
        }
        const edgeGeo = new THREE.EdgesGeometry(tmpGeo, 15);
        const edgePos = edgeGeo.getAttribute('position');
        if (edgePos) {
            const arr = new Float32Array(edgePos.array);
            edgeArrays.push(arr);
            edgeFaceIdMap.push({ faceId: fd.id, vertCount: arr.length / 3 });
            totalEdgeFloats += arr.length;
        }
        edgeGeo.dispose();
        return tmpGeo; /* caller reads computed normals, then disposes */
    }

    /* ── Partition faces into normal vs threaded ───────── */
    const normalFaces = [];
    const threadedFaces = [];
    for (const fd of faces) {
        if (fd.thread?.type && fd.thread.type !== "None" && fd.cylinderInfo) {
            threadedFaces.push(fd);
        } else {
            normalFaces.push(fd);
        }
    }

    /* ── 1. Normal faces → merged Phong mesh ──────────── */
    let nTotalVerts = 0, nTotalIdx = 0;
    for (const fd of normalFaces) {
        const vc = fd.vertices.length / 3;
        nTotalVerts += vc;
        nTotalIdx += (fd.indices?.length) || vc;
    }

    if (nTotalVerts > 0) {
        const positions = new Float32Array(nTotalVerts * 3);
        const normals   = new Float32Array(nTotalVerts * 3);
        const colors    = new Float32Array(nTotalVerts * 3);
        const faceIdArr = new Int32Array(nTotalVerts);
        const indicesArr = new Uint32Array(nTotalIdx);
        let vertOff = 0, idxOff = 0;

        for (const fd of normalFaces) {
            const vCount = fd.vertices.length / 3;
            const srcIndices = fd.indices || [];
            const iCount = srcIndices.length || vCount;

            positions.set(fd.vertices, vertOff * 3);
            if (fd.normals?.length) normals.set(fd.normals, vertOff * 3);

            const faceColor = fd.color ? new THREE.Color(fd.color) : DEFAULT_COLOR.clone();
            for (let v = 0; v < vCount; v++) {
                const ci = (vertOff + v) * 3;
                colors[ci] = faceColor.r; colors[ci + 1] = faceColor.g; colors[ci + 2] = faceColor.b;
            }
            faceIdArr.fill(fd.id, vertOff, vertOff + vCount);

            if (srcIndices.length) {
                for (let i = 0; i < srcIndices.length; i++) indicesArr[idxOff + i] = srcIndices[i] + vertOff;
            } else {
                for (let i = 0; i < vCount; i++) indicesArr[idxOff + i] = vertOff + i;
            }

            const tmpGeo = _extractEdgesAndNormals(fd);
            if (!fd.normals?.length) normals.set(tmpGeo.getAttribute('normal').array, vertOff * 3);
            tmpGeo.dispose();

            faceRegistry.set(fd.id, {
                faceId: fd.id, vertStart: vertOff, vertCount: vCount,
                indexStart: idxOff, indexCount: iCount,
                originalColor: faceColor.clone(), savedColor: null,
                thread: fd.thread || null, tolerance: fd.tolerance || null,
                triCount: Math.floor(iCount / 3),
                surfaceType: fd.surfaceType || null,
                cylinderInfo: fd.cylinderInfo || null,
                meshType: 'merged',
            });
            vertOff += vCount; idxOff += iCount;
        }

        const mergedGeo = new THREE.BufferGeometry();
        mergedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        mergedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        mergedGeo.setAttribute('faceId', new THREE.BufferAttribute(faceIdArr, 1));
        mergedGeo.setIndex(new THREE.BufferAttribute(indicesArr, 1));

        mergedMesh = new THREE.Mesh(mergedGeo, new THREE.MeshPhongMaterial({
            vertexColors: true, side: THREE.DoubleSide,
            shininess: 40, specular: new THREE.Color(0x222222),
        }));
        faceGroup.add(mergedMesh);
    }

    /* ── 2. Threaded faces → custom shader mesh ───────── */
    if (threadedFaces.length > 0) {
        let tTotalVerts = 0, tTotalIdx = 0;
        for (const fd of threadedFaces) {
            const vc = fd.vertices.length / 3;
            tTotalVerts += vc;
            tTotalIdx += (fd.indices?.length) || vc;
        }

        const tPos  = new Float32Array(tTotalVerts * 3);
        const tNrm  = new Float32Array(tTotalVerts * 3);
        const tCol  = new Float32Array(tTotalVerts * 3);
        const tFid  = new Int32Array(tTotalVerts);
        const tIdx  = new Uint32Array(tTotalIdx);
        const tCylC = new Float32Array(tTotalVerts * 3);
        const tCylA = new Float32Array(tTotalVerts * 3);
        const tCylR = new Float32Array(tTotalVerts);
        const tPtch = new Float32Array(tTotalVerts);
        const tProf = new Float32Array(tTotalVerts);
        const tDep  = new Float32Array(tTotalVerts);
        const tInt  = new Float32Array(tTotalVerts);
        const tSel  = new Float32Array(tTotalVerts);

        let tVertOff = 0, tIdxOff = 0;

        for (const fd of threadedFaces) {
            const vCount = fd.vertices.length / 3;
            const srcIndices = fd.indices || [];
            const iCount = srcIndices.length || vCount;
            const cyl = fd.cylinderInfo;

            tPos.set(fd.vertices, tVertOff * 3);
            if (fd.normals?.length) tNrm.set(fd.normals, tVertOff * 3);

            const faceColor = fd.color ? new THREE.Color(fd.color) : DEFAULT_COLOR.clone();
            for (let v = 0; v < vCount; v++) {
                const ci = (tVertOff + v) * 3;
                tCol[ci] = faceColor.r; tCol[ci + 1] = faceColor.g; tCol[ci + 2] = faceColor.b;
            }
            tFid.fill(fd.id, tVertOff, tVertOff + vCount);

            if (srcIndices.length) {
                for (let i = 0; i < srcIndices.length; i++) tIdx[tIdxOff + i] = srcIndices[i] + tVertOff;
            } else {
                for (let i = 0; i < vCount; i++) tIdx[tIdxOff + i] = tVertOff + i;
            }

            /* Thread parameters from metadata */
            const pitch = parseThreadPitchMM(fd.thread);
            const halfAngle = getThreadHalfAngle(fd.thread?.type);
            const depth = computeThreadDepth(pitch, halfAngle);

            /* Internal detection: if normal points toward axis, it's a tapped hole */
            let isInternal = 0.0;
            if (fd.normals?.length >= 3) {
                const nx = fd.normals[0], ny = fd.normals[1], nz = fd.normals[2];
                const px = fd.vertices[0] - cyl.center[0];
                const py = fd.vertices[1] - cyl.center[1];
                const pz = fd.vertices[2] - cyl.center[2];
                const axDot = px * cyl.axis[0] + py * cyl.axis[1] + pz * cyl.axis[2];
                const rx = px - axDot * cyl.axis[0];
                const ry = py - axDot * cyl.axis[1];
                const rz = pz - axDot * cyl.axis[2];
                isInternal = (nx * rx + ny * ry + nz * rz) < 0 ? 1.0 : 0.0;
            }

            /* Per-vertex thread attributes (constant per face) */
            for (let v = 0; v < vCount; v++) {
                const ci3 = (tVertOff + v) * 3;
                const ci1 = tVertOff + v;
                tCylC[ci3] = cyl.center[0]; tCylC[ci3+1] = cyl.center[1]; tCylC[ci3+2] = cyl.center[2];
                tCylA[ci3] = cyl.axis[0];   tCylA[ci3+1] = cyl.axis[1];   tCylA[ci3+2] = cyl.axis[2];
                tCylR[ci1] = cyl.radius;
                tPtch[ci1] = pitch;
                tProf[ci1] = halfAngle;
                tDep[ci1]  = depth;
                tInt[ci1]  = isInternal;
            }

            const tmpGeo = _extractEdgesAndNormals(fd);
            if (!fd.normals?.length) tNrm.set(tmpGeo.getAttribute('normal').array, tVertOff * 3);
            tmpGeo.dispose();

            faceRegistry.set(fd.id, {
                faceId: fd.id, vertStart: tVertOff, vertCount: vCount,
                indexStart: tIdxOff, indexCount: iCount,
                originalColor: faceColor.clone(), savedColor: null,
                thread: fd.thread || null, tolerance: fd.tolerance || null,
                triCount: Math.floor(iCount / 3),
                surfaceType: fd.surfaceType || null,
                cylinderInfo: fd.cylinderInfo || null,
                meshType: 'thread',
            });
            tVertOff += vCount; tIdxOff += iCount;
        }

        const tGeo = new THREE.BufferGeometry();
        tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
        tGeo.setAttribute('normal',   new THREE.BufferAttribute(tNrm, 3));
        tGeo.setAttribute('color',    new THREE.BufferAttribute(tCol, 3));
        tGeo.setAttribute('faceId',   new THREE.BufferAttribute(tFid, 1));
        tGeo.setAttribute('aCylCenter',     new THREE.BufferAttribute(tCylC, 3));
        tGeo.setAttribute('aCylAxis',       new THREE.BufferAttribute(tCylA, 3));
        tGeo.setAttribute('aCylRadius',     new THREE.BufferAttribute(tCylR, 1));
        tGeo.setAttribute('aThreadPitch',   new THREE.BufferAttribute(tPtch, 1));
        tGeo.setAttribute('aThreadProfile', new THREE.BufferAttribute(tProf, 1));
        tGeo.setAttribute('aThreadDepth',   new THREE.BufferAttribute(tDep, 1));
        tGeo.setAttribute('aIsInternal',    new THREE.BufferAttribute(tInt, 1));
        tGeo.setAttribute('aSelected',      new THREE.BufferAttribute(tSel, 1));
        tGeo.setIndex(new THREE.BufferAttribute(tIdx, 1));

        threadMesh = new THREE.Mesh(tGeo, createThreadShaderMaterial());
        threadMesh.visible = vcThreadsOn;
        faceGroup.add(threadMesh);
    }

    /* ── 3. Merged edges (both mesh groups contribute) ── */
    mergedEdgeMesh = null;
    highlightEdgeMesh = null;
    if (totalEdgeFloats > 0) {
        const mergedEdgePositions = new Float32Array(totalEdgeFloats);
        let edgeOffset = 0, edgeVertOffset = 0;

        for (let i = 0; i < edgeArrays.length; i++) {
            const arr = edgeArrays[i];
            const info = edgeFaceIdMap[i];
            mergedEdgePositions.set(arr, edgeOffset);

            const record = faceRegistry.get(info.faceId);
            if (record) {
                record.edgeVertStart = edgeVertOffset;
                record.edgeVertCount = info.vertCount;
            }

            edgeOffset += arr.length;
            edgeVertOffset += info.vertCount;
        }

        const mergedEdgeGeo = new THREE.BufferGeometry();
        mergedEdgeGeo.setAttribute('position', new THREE.BufferAttribute(mergedEdgePositions, 3));
        mergedEdgeMesh = new THREE.LineSegments(
            mergedEdgeGeo,
            new THREE.LineBasicMaterial({ color: 0x37474f, opacity: 0.25, transparent: true, linewidth: 2 })
        );
        edgeGroup.add(mergedEdgeMesh);

        const hlGeo = new THREE.BufferGeometry();
        hlGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(totalEdgeFloats), 3));
        hlGeo.setDrawRange(0, 0);
        highlightEdgeMesh = new THREE.LineSegments(hlGeo,
            new THREE.LineBasicMaterial({ color: SELECT_EDGE_COLOR, depthTest: false, linewidth: 2 })
        );
        scene.add(highlightEdgeMesh);
    }

    scene.add(faceGroup);
    scene.add(edgeGroup);
    edgeGroup.visible = vcEdgesOn;

    if (fitCamera) {
        fitCameraToGroup(faceGroup);
        const box = new THREE.Box3().setFromObject(faceGroup);
        createGridPlane(box, modelCentroid);
    }

    exportSection.classList.remove("hidden");
    loadHoleManager();
}

/* ── Camera framing ─────────────────────────────── */
function fitCameraToGroup(group) {
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);

    /* Store model centroid for SolidWorks-style orbiting + zoom clamp */
    modelCentroid.copy(center);
    modelMaxDim = maxDim;
    controls.target.copy(center);

    /* Set orthographic frustum to fit model with padding */
    const padding = 1.5;
    const aspect = container.clientWidth / container.clientHeight;
    const frustumHeight = maxDim * padding;
    camera.top = frustumHeight / 2;
    camera.bottom = -frustumHeight / 2;
    camera.left = -frustumHeight * aspect / 2;
    camera.right = frustumHeight * aspect / 2;

    /* Position camera at home angle (top-right-front corner) */
    const isoOffset = new THREE.Vector3(1, 1, 1).normalize().multiplyScalar(maxDim * 2);
    camera.position.copy(center.clone().add(isoOffset));
    camera.up.set(0, 0, 1); /* Z-up for this view angle */
    camera.near = -maxDim * 100;
    camera.far = maxDim * 100;
    camera.updateProjectionMatrix();
    camera.lookAt(center);
    controls.update();
}

/* ══════════════════════════════════════════════════
   FACE PICKING
   ══════════════════════════════════════════════════ */
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let ptrDown = { x: 0, y: 0 };

renderer.domElement.addEventListener("pointerdown", e => {
    ptrDown = { x: e.clientX, y: e.clientY };
    renderer.domElement.addEventListener("pointerup", onPointerUp, { once: true });
});

function onPointerUp(e) {
    if (Math.hypot(e.clientX - ptrDown.x, e.clientY - ptrDown.y) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    mouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);

    /* Handle Multi-select with Shift/Ctrl */
    const pickTargets = [];
    if (mergedMesh) pickTargets.push(mergedMesh);
    if (threadMesh) pickTargets.push(threadMesh);
    if (!pickTargets.length) return;
    const hits = raycaster.intersectObjects(pickTargets);
    const isMulti = e.shiftKey || e.ctrlKey || e.metaKey;

    if (hits.length) {
        const hitMesh = hits[0].object;
        const faceIdAttr = hitMesh.geometry.getAttribute('faceId');
        const hitFaceId = faceIdAttr.getX(hits[0].face.a);
        selectFace(hitFaceId, isMulti);
    } else {
        deselectAll();
    }
}

function selectFace(faceId, isMulti = false) {
    const record = faceRegistry.get(faceId);
    if (!record) return;

    if (!isMulti) {
        if (!selectedFaceIds.has(faceId) || selectedFaceIds.size > 1) deselectAll();
    }

    if (selectedFaceIds.has(faceId)) {
        /* Toggle OFF — restore original color */
        setFaceVertexColor(faceId, record.originalColor);
        selectedFaceIds.delete(faceId);
        updateEdgeHighlight();
        if (selectedFaceIds.size === 0) rightPanel.classList.add("hidden");
    } else {
        /* Select new face — tint will be applied by render loop pulsing */
        selectedFaceIds.add(faceId);

        /* Switch to Properties View automatically */
        if (activeView !== 'props' || rightPanel.classList.contains("hidden")) {
            switchRightPanelView('props');
        } else {
            rightPanel.classList.remove("hidden");
        }

        /* Update UI with last selected face info */
        rpFaceId.textContent = selectedFaceIds.size > 1 ? `${selectedFaceIds.size} faces` : `#${faceId}`;
        rpFaceType.textContent = record.surfaceType || "Unknown";
        rpFaceArea.textContent = `${record.triCount} tris`;
        colorPicker.value = "#" + record.originalColor.getHexString();

        /* Only show thread info if single select */
        if (selectedFaceIds.size === 1) {
            const th = record.thread;
            if (cbThreadType) cbThreadType.setValue(th?.type || "");
            if (cbThreadSize) { cbThreadSize.setOptions(threadOptions.sizes[th?.type] || []); cbThreadSize.setValue(th?.size || ""); }
            if (cbThreadPitch) { cbThreadPitch.setOptions(threadOptions.pitches[th?.type] || []); cbThreadPitch.setValue(th?.pitch || ""); }
            if (cbThreadClass) cbThreadClass.setValue(th?.class || "");

            const tol = record.tolerance;
            if (cbTolType) cbTolType.setValue(tol?.type || "");
            if (cbTolValue) cbTolValue.setValue(tol?.value || "");
            if (inpDatum) inpDatum.value = tol?.datum || "";
        }

        rightPanel.classList.remove("hidden");
        clog(`Selected Face #${faceId}`);
    }
    updateEdgeHighlight();
}

function deselectAll() {
    for (const faceId of selectedFaceIds) {
        const record = faceRegistry.get(faceId);
        if (record) setFaceVertexColor(faceId, record.originalColor);
    }
    selectedFaceIds.clear();
    updateEdgeHighlight();
    rightPanel.classList.add("hidden");
}

/* Global Escape to deselect */
window.addEventListener("keydown", e => {
    if (e.key === "Escape") deselectAll();
});

rpClose.addEventListener("click", deselectAll);

/* ══════════════════════════════════════════════════
   COLOR SYNC
   ══════════════════════════════════════════════════ */
/* Disable selection tint while color picker is active */
colorPicker.addEventListener("focus", () => {
    isColorPickerActive = true;
    /* Restore original colors (stop tinting) */
    for (const faceId of selectedFaceIds) {
        const record = faceRegistry.get(faceId);
        if (record) setFaceVertexColor(faceId, record.originalColor);
    }
});

colorPicker.addEventListener("blur", () => {
    isColorPickerActive = false;
    /* Render loop will re-apply tint on next frame */
});

colorPicker.addEventListener("input", e => {
    if (selectedFaceIds.size === 0) return;
    const c = new THREE.Color(e.target.value);

    for (const faceId of selectedFaceIds) {
        const record = faceRegistry.get(faceId);
        if (record) {
            record.originalColor = c.clone();
            setFaceVertexColor(faceId, c);
        }
    }

    /* Batch sync color for all selected faces */
    pendingBatchUpdates = [];
    for (const faceId of selectedFaceIds) {
        pendingBatchUpdates.push({ face_id: faceId, color: e.target.value });
    }

    clearTimeout(colorSyncTimer);
    colorSyncTimer = setTimeout(() => syncBatchColor(pendingBatchUpdates), 150);
});

/* Batch update state */
let pendingBatchUpdates = [];

async function syncBatchColor(updates) {
    if (!updates || updates.length === 0) return;
    try {
        const r = await fetch("/set_color", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ updates: updates })
        });
        const d = await r.json();
        if (!r.ok) { clog("set_color: " + d.error, "err"); }
        else if (d.db_updated_count > 0) { clog(`DB updated colors for ${d.db_updated_count} faces`, "ok"); }
    } catch (e) { clog("syncBatchColor error: " + e, "err"); }
}

/* Compat wrapper for other callers (like reset button) */
async function syncColor(faceId, hex) {
    return syncBatchColor([{ face_id: faceId, color: hex }]);
}

async function flushColorSync() {
    if (colorSyncTimer) {
        clearTimeout(colorSyncTimer);
        colorSyncTimer = null;
        if (pendingBatchUpdates.length > 0) {
            await syncBatchColor(pendingBatchUpdates);
            pendingBatchUpdates = [];
        }
    }
    if (activeSyncPromise) await activeSyncPromise;
}

resetColorBtn.addEventListener("click", () => {
    if (selectedFaceIds.size === 0) return;
    clearTimeout(colorSyncTimer); pendingSyncFaceId = null; pendingSyncHex = null;

    const defHex = "#" + DEFAULT_COLOR.getHexString();
    colorPicker.value = defHex;

    const updates = [];
    for (const faceId of selectedFaceIds) {
        const record = faceRegistry.get(faceId);
        if (record) {
            record.originalColor = DEFAULT_COLOR.clone();
            setFaceVertexColor(faceId, DEFAULT_COLOR);
        }
        updates.push({ face_id: faceId, color: defHex });
    }

    syncBatchColor(updates);
    clog(`Reset color on ${selectedFaceIds.size} faces`);
});

/* ══════════════════════════════════════════════════
   EXPORT
   ══════════════════════════════════════════════════ */
exportBtn.addEventListener("click", async () => {
    exportBtn.disabled = true;
    exportBtn.textContent = "Syncing...";
    clog("Exporting STEP...");
    await flushColorSync();
    exportBtn.textContent = "Writing...";
    try {
        const resp = await fetch("/export");
        if (!resp.ok) { const d = await resp.json(); clog("Export failed: " + d.error, "err"); alert(d.error); return; }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = resp.headers.get("Content-Disposition")?.match(/filename="?(.+?)"?$/)?.[1] || "export.step";
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
        clog(`Exported ${(blob.size / 1024).toFixed(1)} KB`, "ok");
    } catch (e) { clog("Export error: " + e, "err"); }
    finally { exportBtn.disabled = false; exportBtn.textContent = "Export Colored STEP"; }
});

/* ══════════════════════════════════════════════════
   HOLE MANAGER & EXPANSION
   ══════════════════════════════════════════════════ */
const rpExpandBtn = document.getElementById("rp-expand-btn");
const holeManagerSection = document.getElementById("hole-manager-section");
const holeList = document.getElementById("hole-list");

if (rpExpandBtn) {
    rpExpandBtn.addEventListener("click", () => {
        rightPanel.classList.toggle("expanded");
        const expanded = rightPanel.classList.contains("expanded");
        rpExpandBtn.innerHTML = expanded ?
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 5l7 7-7 7" /></svg>' :
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 19l-7-7 7-7" /></svg>';

        if (expanded) {
            holeManagerSection.classList.remove("hidden");
            loadHoleManager();
        } else {
            holeManagerSection.classList.add("hidden");
        }
    });
}

/* ══════════════════════════════════════════════════
   TOLERANCE HEAT MAP
   ══════════════════════════════════════════════════ */
/* Panel Sections */
const heatmapSection = document.getElementById("heatmap-section");
const hmThreshold = document.getElementById("hm-threshold");
const hmVal = document.getElementById("hm-val");
const rpDefaultView = document.getElementById("rp-default-view");
// holeManagerSection is already declared above, no need to redeclare.

/* isHeatMapActive declared at top of file (or near ApplyHeatMap). 
   We remove this duplicate declaration if it exists, or rename it. 
   Actually, line 273 defines `let isHeatMapActive = false;`.
   Line 881 defines `let isHeatmapActive = false;`.
   We should remove line 881. */
/* let isHeatmapActive = false; // Removed */

/* Legacy Heat Map slider code removed */

/* Tolerance type checkboxes */
const hmShowLinear = document.getElementById("hm-show-linear");
const hmShowLimit = document.getElementById("hm-show-limit");
const hmShowGdt = document.getElementById("hm-show-gdt");
const hmShowFits = document.getElementById("hm-show-fits");

/* Checkbox handlers */
[hmShowLinear, hmShowLimit, hmShowGdt, hmShowFits].forEach(cb => {
    if (cb) cb.addEventListener("change", () => { if (isHeatMapActive) applyHeatMap(); });
});

/* ══════════════════════════════════════════════════
   EVENT BLOCKING (UI vs CANVAS)
   ══════════════════════════════════════════════════ */
/* Stop orbit/zoom when interacting with panels */
/* Note: 'sidebar' and 'rpPanel' are defined later in file, so we check them inside a DOMContentLoaded or verify scope. 
   Actually, they are defined at global scope near bottom. We should probably move this block to bottom or use DOMContentLoaded. 
   For now, we will add listeners to them assuming they exist or defer. 
   Refactor: Put this in init or ensure variables are hoisted/available. 
   Safe bet: Add a setup function or use document.getElementById directly here. */
const _sidebar = document.getElementById("sidebar");
const _rp = document.getElementById("right-panel");

[_sidebar, _rp].forEach(panel => {
    if (!panel) return;
    ['wheel', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove'].forEach(evt => {
        panel.addEventListener(evt, e => {
            e.stopPropagation();
        });
    });
});

/* Legacy Heat Map code removed */

/* ══════════════════════════════════════════════════
   HOLE WIZARD
/* ── Tabbed View Logic ───────────────────────────── */
const rpTabs = document.querySelectorAll(".rp-tab");
const rpTitle = document.getElementById("rp-title");

let activeView = 'props';

function switchRightPanelView(viewName) {
    if (activeView === viewName && !rightPanel.classList.contains("hidden")) {
        // Already active and open -> toggle close
        rightPanel.classList.add("hidden");
        rpTabs.forEach(t => t.classList.remove("active"));

        // Cleanup modes
        if (viewName === 'heatmap') { isHeatMapActive = false; removeHeatMap(); }
        if (viewName === 'holes') { removeHoleMode(); }
        return;
    }

    // Activate
    activeView = viewName;
    rightPanel.classList.remove("hidden");

    // Update Tabs
    rpTabs.forEach(t => {
        if (t.dataset.view === viewName) t.classList.add("active");
        else t.classList.remove("active");
    });

    // Hide all sections first
    if (rpDefaultView) rpDefaultView.classList.add("hidden");
    if (holeManagerSection) holeManagerSection.classList.add("hidden");
    if (heatmapSection) heatmapSection.classList.add("hidden");

    // Show specific section & logic
    if (viewName === 'props') {
        if (rpTitle) rpTitle.textContent = "PROPERTIES";
        if (rpDefaultView) rpDefaultView.classList.remove("hidden");

        // Disable heatmap if switching away
        if (isHeatMapActive) { isHeatMapActive = false; removeHeatMap(); }

        // Disable Hole Mode
        removeHoleMode();
    }
    else if (viewName === 'holes') {
        if (rpTitle) rpTitle.textContent = "HOLE WIZARD";
        if (holeManagerSection) holeManagerSection.classList.remove("hidden");
        loadHoleManager();

        if (isHeatMapActive) { isHeatMapActive = false; removeHeatMap(); }

        /* Enable Hole Coloring Mode */
        applyHoleMode();
    }
    else if (viewName === 'heatmap') {
        if (rpTitle) rpTitle.textContent = "TOLERANCES";
        if (heatmapSection) heatmapSection.classList.remove("hidden");

        /* Disable Hole Mode if active */
        removeHoleMode();

        // Auto-enable heatmap
        isHeatMapActive = true;
        loadHeatMapManager();
        applyHeatMap();
    }
}

// Bind Tab Clicks
rpTabs.forEach(tab => {
    tab.addEventListener("click", (e) => {
        e.stopPropagation(); // Prevent propagation to canvas
        switchRightPanelView(tab.dataset.view);
    });
});

/* ── Hole Coloring Logic ─────────────────────────── */
let isHoleModeActive = false;
const groupColorOverrides = {}; /* Stores user-selected colors for keys */
const groupVisibility = {}; /* Stores visibility state: true (visible) or false (hidden) */

const holePalette = [
    "#F44336", "#E91E63", "#9C27B0", "#673AB7", "#3F51B5",
    "#2196F3", "#03A9F4", "#00BCD4", "#009688", "#4CAF50",
    "#8BC34A", "#CDDC39", "#FFEB3B", "#FFC107", "#FF9800",
    "#FF5722", "#795548", "#9E9E9E", "#607D8B"
];

function applyHoleMode() {
    isHoleModeActive = true;
    if (!mergedMesh && !threadMesh) return;

    /* 1. Identify Groups */
    const threadMap = {};
    for (const [faceId, record] of faceRegistry) {
        const thread = record.thread;
        if (thread && thread.type && thread.type !== 'None') {
            const key = `${thread.type} ${thread.size || ''}`;
            if (!threadMap[key]) threadMap[key] = [];
            threadMap[key].push(faceId);
        }
    }

    /* Assign color index to keys */
    const keys = Object.keys(threadMap).sort();
    const colorMap = {};
    keys.forEach((k, i) => {
        /* Determine default color from first face */
        let defColor = holePalette[i % holePalette.length];
        const fids = threadMap[k];
        if (fids && fids.length > 0) {
            const rec = faceRegistry.get(fids[0]);
            if (rec && rec.originalColor.getHexString() !== "90a4ae") {
                defColor = "#" + rec.originalColor.getHexString();
            }
        }
        /* Use override if available, else default */
        colorMap[k] = groupColorOverrides[k] || defColor;
    });

    /* 2. Apply Colors */
    for (const [faceId, record] of faceRegistry) {
        // Save original color if not saved
        if (!record.savedColor) {
            record.savedColor = record.originalColor.clone();
        }

        const thread = record.thread;
        const isCyl = record.surfaceType === 'Cylinder';

        if (thread && thread.type && thread.type !== 'None') {
            // Threaded Hole -> Group Color
            const key = `${thread.type} ${thread.size || ''}`;
            if (groupVisibility[key] !== false) {
                setFaceVertexColor(faceId, new THREE.Color(colorMap[key]));
            } else {
                setFaceVertexColor(faceId, new THREE.Color(0xf0f0f0));
            }
        }
        else if (isCyl) {
            // Plain Cylinder -> Cyan for unthreaded cylinders
            setFaceVertexColor(faceId, new THREE.Color(0x00bcd4));
        }
        else {
            // Non-hole -> Ghost (Slight Gray)
            setFaceVertexColor(faceId, new THREE.Color(0xf0f0f0));
        }
    }
    clog("Hole Mode: Active");
}

function removeHoleMode() {
    if (!isHoleModeActive) return;
    isHoleModeActive = false;
    if (!mergedMesh && !threadMesh) return;

    for (const [faceId, record] of faceRegistry) {
        const restoreColor = record.savedColor || record.originalColor || DEFAULT_COLOR;
        setFaceVertexColor(faceId, restoreColor);
    }
    clog("Hole Mode: Deactivated");
}

async function deleteThreadGroup(threadKey, faceIds) {
    if (!confirm(`Remove thread "${threadKey}" from ${faceIds.length} faces?`)) return;

    /* Prepare updates to set thread to None */
    const updates = faceIds.map(fid => ({
        face_id: fid,
        thread: { type: "None", size: "None" }
    }));

    try {
        /* Send update to backend */
        const r = await fetch("/set_thread", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ updates: updates }),
        });
        const d = await r.json();
        if (d.db_updated_count) clog(`Removed thread from ${d.db_updated_count} faces`, "ok");

        /* Update local data and rebuild to move faces between meshes */
        faceIds.forEach(fid => {
            const rec = faceRegistry.get(fid);
            if (rec) rec.thread = { type: 'None', size: 'None' };
        });

        if (lastFacesData) {
            for (const fd of lastFacesData) {
                const rec = faceRegistry.get(fd.id);
                if (rec) fd.thread = rec.thread;
            }
            buildScene(lastFacesData, { fitCamera: false });
        }

        loadHoleManager();
    } catch (e) {
        clog("Failed to delete group: " + e, "err");
    }
}

/* Load hole manager data from face metadata (user-defined thread data) */
function loadHoleManager() {
    const threadGroups = document.getElementById('thread-groups');
    const holeList = document.getElementById('hole-list');

    if (!threadGroups) return;

    /* Collect faces with thread metadata */
    const threadMap = {};  /* { "UNC 1/4-20": [faceId1, faceId2, ...] } */
    const holeData = [];   /* Cylindrical faces with diameters */

    for (const [faceId, record] of faceRegistry) {
        const thread = record.thread;
        if (thread && thread.type && thread.type !== 'None') {
            const key = `${thread.type} ${thread.size || ''}`;
            if (!threadMap[key]) threadMap[key] = [];
            threadMap[key].push(faceId);
        }

        /* Also collect cylindrical faces by surface type */
        if (record.surfaceType === 'Cylinder') {
            holeData.push(faceId);
        }
    }

    /* Render thread groups */
    const threadKeys = Object.keys(threadMap);
    if (threadKeys.length === 0) {
        threadGroups.innerHTML = '<div style="color:#6b7280; font-size:11px; font-style:italic;">No threaded holes defined. Select a cylindrical face and assign thread data.</div>';
    } else {
        threadGroups.innerHTML = '';
        threadKeys.forEach(key => {
            const faceIds = threadMap[key];

            /* Determine default color from first face in group */
            const firstRecord = faceRegistry.get(faceIds[0]);
            let defaultColor = holePalette[threadKeys.indexOf(key) % holePalette.length];

            /* If face has a custom color (not default #90a4ae), use it */
            if (firstRecord && firstRecord.originalColor) {
                if (firstRecord.originalColor.getHexString() !== "90a4ae") {
                    defaultColor = "#" + firstRecord.originalColor.getHexString();
                }
            }

            const activeColor = groupColorOverrides[key] || defaultColor;
            const isVisible = groupVisibility[key] !== false;

            const group = document.createElement('div');
            group.className = 'thread-group';
            if (!isVisible) group.style.opacity = '0.6';

            group.innerHTML = `
                <div class="thread-group-header">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <!-- Eye Icon -->
                        <div class="group-icon group-vis-toggle" title="Toggle Visibility" style="cursor:pointer; opacity:0.9; color:#475569;">
                             ${isVisible ?
                    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>' :
                    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M1 1l22 22"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/></svg>'
                }
                        </div>

                        <input type="color" class="group-color-picker" value="${activeColor}" style="width:24px; height:24px; border:none; padding:0; background:none; cursor:pointer;">
                        <span class="thread-group-title" style="${!isVisible ? 'text-decoration:line-through; color:#888;' : ''}">${key}</span>
                    </div>

                    <div style="display:flex; align-items:center; gap:8px;">
                        <span class="thread-group-count">${faceIds.length}</span>
                        <!-- X Icon -->
                        <div class="group-icon group-delete-btn" title="Delete Group" style="cursor:pointer; opacity:0.7; color:#f44336; margin-left:8px;">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                        </div>
                    </div>
                </div>
                <div class="thread-group-content" style="${!isVisible ? 'display:none;' : ''}">
                    ${faceIds.map((fid, i) => `<div class="thread-item">Face ${i + 1}: ${String(fid).slice(0, 8)}</div>`).join('')}
                </div>
            `;

            /* Bind color picker change */
            const picker = group.querySelector('.group-color-picker');
            picker.addEventListener('input', (e) => {
                e.stopPropagation();
                groupColorOverrides[key] = e.target.value;
                if (isHoleModeActive) applyHoleMode();

                /* Sync to backend */
                const updates = faceIds.map(fid => ({ face_id: fid, color: e.target.value }));
                syncBatchColor(updates);
            });
            picker.addEventListener('click', (e) => e.stopPropagation());

            /* Bind Eye Icon */
            const eyeIcon = group.querySelector('.group-vis-toggle');
            eyeIcon.addEventListener('click', (e) => {
                e.stopPropagation();
                groupVisibility[key] = !isVisible;
                loadHoleManager(); /* Re-render UI */
            });

            /* Bind Delete Icon */
            const delIcon = group.querySelector('.group-delete-btn');
            delIcon.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteThreadGroup(key, faceIds);
            });

            group.querySelector('.thread-group-header').addEventListener('click', (e) => {
                if (e.target.closest('.group-icon') || e.target === picker) return;
                group.classList.toggle('expanded');
            });
            /* Click item to select face */
            group.querySelectorAll('.thread-item').forEach((item, i) => {
                item.style.cursor = 'pointer';
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    deselectAll();
                    selectFace(faceIds[i], false);
                });
            });
            threadGroups.appendChild(group);
        });
    }

    /* Render hole list (by diameter for cylindrical faces) */
    if (holeList) {
        if (holeData.length === 0) {
            holeList.innerHTML = '<div style="color:#6b7280; font-size:11px; font-style:italic;">No cylindrical faces detected.</div>';
        } else {
            holeList.innerHTML = `<div style="color:#d1d5db; font-size:11px;">${holeData.length} cylindrical face(s) found</div>`;
        }
    }

    clog(`Hole Wizard: ${threadKeys.length} thread types, ${holeData.length} cylinders`, 'info');

    /* Refresh coloring if active (e.g. metadata update) */
    if (isHoleModeActive) applyHoleMode();
}



/* ══════════════════════════════════════════════════
   BOOT TEST
   ══════════════════════════════════════════════════ */
async function bootTest() {
    if (!window.ENABLE_BOOT_TEST) {
        clog("Boot test skipped (not first load)", "info");
        return;
    }
    clog("Boot test starting...", "info");
    try {
        clog("Step 1: Fetching test cube...", "info");
        const resp = await fetch("/test_cube", { method: "POST" });

        clog("Step 2: Parsing response...", "info");
        const data = await resp.json();

        if (!resp.ok) { clog("Boot FAILED: " + (data.error || "unknown"), "err"); return; }

        clog(`Step 3: Building scene with ${data.faces.length} faces...`, "info");
        buildScene(data.faces);

        clog("Boot test COMPLETE", "ok");
    } catch (err) {
        clog("Boot FAILED: " + err.message, "err");
    }
}

/* ══════════════════════════════════════════════════
   PANEL COLLAPSE/EXPAND
   ══════════════════════════════════════════════════ */
const sidebar = document.getElementById("sidebar");
const sidebarPin = document.getElementById("sidebar-pin");
const rpPanel = document.getElementById("right-panel");
// const rpExpandBtn is already declared on line 880 (or earlier), so we use it directly.

if (sidebarPin) {
    sidebarPin.addEventListener("click", () => {
        sidebar.classList.toggle("collapsed");
        const isCollapsed = sidebar.classList.contains("collapsed");
        sidebarPin.innerHTML = isCollapsed
            ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6" /></svg>'
            : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6" /></svg>';
        /* Resize renderer after CSS transition completes */
        setTimeout(resize, 320);
        clog(`Sidebar ${isCollapsed ? "collapsed" : "expanded"}`);
    });
}

if (rpExpandBtn) {
    rpExpandBtn.addEventListener("click", () => {
        rpPanel.classList.toggle("collapsed");
        const isCollapsed = rpPanel.classList.contains("collapsed");
        /* Update Icon: Left (<) if collapsed (to expand), Right (>) if expanded (to collapse) */
        rpExpandBtn.innerHTML = isCollapsed
            ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6" /></svg>'
            : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6" /></svg>';
    });
}

/* ── Load from URL (Persistence) ─────────────────── */
window.addEventListener("DOMContentLoaded", () => {
    const path = window.location.pathname.replace("/", "");
    if (path.length > 5 && /^[a-f0-9]+$/i.test(path)) {
        clog(`Loading model from URL: ${path}...`);
        loading.classList.remove("hidden");
        fetch(`/api/model/${path}?t=${Date.now()}`)
            .then(r => r.json())
            .then(data => {
                if (data.error) { clog("Load error: " + data.error, "err"); return; }
                modelUuid = data.uuid;
                modelUuidEl.textContent = modelUuid;
                _applyDxfState(data);
                buildScene(data.faces);
                dropZone.classList.add('has-file');
                uploadLabel.innerHTML = `Loaded: ${modelUuid.substring(0, 8)}...`;
                clog(`Restored model ${modelUuid}`, "ok");
            })
            .catch(e => clog("Fetch error: " + e.message, "err"))
            .finally(() => loading.classList.add("hidden"));
    } else {
        /* Load Sample Model by default */
        clog("Loading sample model...", "info");
        loading.classList.remove("hidden");
        fetch("/test_sample?t=" + Date.now())
            .then(r => r.json())
            .then(data => {
                if (data.error) { clog("Sample load error: " + data.error, "err"); return; }
                buildScene(data.faces);
                uploadLabel.innerHTML = "Sample Model";
                clog("Loaded sample model", "ok");
            })
            .catch(e => clog("Sample fetch error: " + e.message, "err"))
            .finally(() => loading.classList.add("hidden"));
    }
});

/* ══════════════════════════════════════════════════
   ADMIN TOOLS
   ══════════════════════════════════════════════════ */
window.adminClearMetadata = async (scope = "all") => {
    let msg = "ADMIN: Confirm action?";
    if (scope === "db") msg = "Delete DB metadata for this model? (File untouched)";
    if (scope === "file") msg = "Strip embedded metadata from STEP file? (DB untouched)";
    if (scope === "all") msg = "NUKE EVERYTHING? Delete DB metadata AND strip STEP file?";

    if (!confirm(msg)) return;

    const uuid = modelUuid || "sample";
    clog(`ADMIN: Clearing metadata (${scope}) for ${uuid}...`, "info");

    try {
        const r = await fetch("/api/admin/clear_metadata", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uuid: uuid, scope: scope })
        });
        const d = await r.json();

        if (!r.ok) throw new Error(d.error || "Unknown error");

        clog(`ADMIN: Success! ${d.message}`, "ok");
        alert(`Success! ${d.message}\n\nModel is now clean in memory.\nYou can EXPORT it now.`);

        // Reset UI instead of reload
        if (modelUuid) {
            // Clear selection
            deselectAll();

            // Visual and Data reset
            for (const [faceId, record] of faceRegistry) {
                record.originalColor.setHex(0x90a4ae);
                record.thread = null;
                record.tolerance = null;
                setFaceVertexColor(faceId, DEFAULT_COLOR);
            }

            // Also clear heat map if active
            if (typeof removeHeatMap === "function") removeHeatMap();

            clog("Visual state reset to defaults.", "info");
        }

    } catch (e) {
        clog("ADMIN FAILED: " + e.message, "err");
        alert("Admin command failed: " + e.message);
    }
};

/* Bind Admin Buttons */
document.querySelectorAll(".admin-action").forEach(btn => {
    btn.addEventListener("click", () => {
        const scope = btn.getAttribute("data-scope");
        window.adminClearMetadata(scope);
    });
});
