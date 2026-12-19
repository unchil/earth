import { AIR_HEIGHT_LEVELS, APP_CONFIG, FLOW_SCALAR_MAP } from './app-config.js';
import { state } from './app-state.js';
import { formatLatLon, normalizeLon180, shiftTimeString } from './time-url-utils.js';
import {
    FLOW_PRESETS,
    SCALAR_PRESETS,
    buildLegendModel,
    buildScalarLegendModel,
    sampleFlowAtLonLat,
    sampleScalarAtLonLat
} from './flow-config.js';

function ensureProgressElement() {
    let el = document.getElementById('progress');
    if (!el) {
        el = document.createElement('div');
        el.id = 'progress';
        el.className = 'progress-hud';
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
    }
    return el;
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    const mb = bytes / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

export function renderProgress() {
    const el = ensureProgressElement();
    const p = state.progress;

    if (!p.active && p.phase !== 'error') {
        el.classList.remove('is-visible');
        el.innerHTML = '';
        return;
    }

    const clamped = Math.max(0, Math.min(100, Math.round(p.percent)));
    const sizeText = p.totalBytes > 0
        ? `${formatBytes(p.loadedBytes)} / ${formatBytes(p.totalBytes)}`
        : formatBytes(p.loadedBytes);

    el.classList.add('is-visible');
    el.dataset.phase = p.phase;
    el.innerHTML = `
        <div class="progress-row">
            <span class="progress-phase">${p.label || 'Loading'}</span>
            <span class="progress-pct">${p.phase === 'error' ? 'ERR' : `${clamped}%`}</span>
        </div>
        <div class="progress-track">
            <div class="progress-fill" style="width:${p.phase === 'error' ? 100 : clamped}%;"></div>
        </div>
        <div class="progress-meta">
            <span>${p.detail || ''}</span>
            <span>${sizeText}</span>
        </div>
    `;
}

export function setProgress(token, patch) {
    if (token !== undefined && token !== state.sessionToken) return;
    state.progress = { ...state.progress, ...patch };
    renderProgress();
}

export function getAllowedScalarsForFlow(flowType = state.flowType) {
    return (FLOW_SCALAR_MAP[flowType] || ['off'])
        .map((key) => [key, SCALAR_PRESETS[key]])
        .filter(([, preset]) => Boolean(preset));
}

function renderLegendSection(legend, unitIndex, onSelectUnit) {
    const unitButtons = legend.units
        .map((u, idx) => `<button type="button" data-unit-idx="${idx}" class="unit-btn ${idx === unitIndex ? 'active' : ''}">${u.label || 'ratio'}</button>`)
        .join('');
    const tickItems = legend.ticks
        .map((t) => `<div class="tick-item" style="left:${t.percent}%;"><span class="tick-dot" style="background:${t.hex};"></span><span class="tick-label">${t.value}</span></div>`)
        .join('');
    const levelBadge = legend.key === 'air' || (FLOW_SCALAR_MAP.air || []).includes(legend.key)
        ? ` · level: <strong>${state.airLevel}</strong>`
        : '';
    const metaExtra = legend.particles
        ? `${legend.typeId}${levelBadge} · style: <strong>${legend.particles.style}</strong> · max: <strong>${legend.particles.maxIntensity} ${legend.unitLabel}</strong>`
        : `${legend.typeId}${levelBadge}`;

    return {
        html: `
            <div class="legend-block" data-mode="${legend.mode}">
                <div class="legend-header">
                    <div>
                        <div class="legend-title">${legend.title}</div>
                        <div class="legend-meta">${metaExtra}</div>
                    </div>
                    <div class="unit-group">${unitButtons}</div>
                </div>
                <p class="legend-summary">${legend.summary}</p>
                <div class="gradient-bar" style="background:${legend.cssGradient};"></div>
                <div class="ticks-row">${tickItems}</div>
                <div class="bounds-footer">
                    <span>Bounds: ${legend.convertedBounds[0]} ~ ${legend.convertedBounds[1]} ${legend.unitLabel}</span>
                    ${legend.particleCount ? `<span>Particles: ${legend.particleCount.toLocaleString()}</span>` : '<span>Scalar Field</span>'}
                </div>
            </div>
        `,
        bindEvents(blockEl) {
            blockEl.querySelectorAll('.unit-btn').forEach((btn) => {
                btn.addEventListener('click', () => onSelectUnit(Number(btn.getAttribute('data-unit-idx')) || 0));
            });
        }
    };
}

export function renderCombinedLegend(containerId = APP_CONFIG.legendId) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const flowLegend = buildLegendModel(state.flowType, state.flowUnitIndex);
    const flowSection = renderLegendSection(flowLegend, state.flowUnitIndex, (nextIdx) => {
        state.flowUnitIndex = nextIdx;
        renderCombinedLegend(containerId);
        renderInspector();
    });

    const sections = [flowSection];
    const allowedKeys = (FLOW_SCALAR_MAP[state.flowType] || ['off']).filter((k) => k !== 'off');
    if (state.overlayType && state.overlayType !== 'off' && allowedKeys.includes(state.overlayType)) {
        const scalarLegend = buildScalarLegendModel(state.overlayType, state.scalarUnitIndex);
        sections.push(renderLegendSection(scalarLegend, state.scalarUnitIndex, (nextIdx) => {
            state.scalarUnitIndex = nextIdx;
            renderCombinedLegend(containerId);
            renderInspector();
        }));
    }

    const noticeHtml = state.statusMessage ? `<div class="status-note">${state.statusMessage}</div>` : '';
    el.innerHTML = noticeHtml + sections.map((s) => s.html).join('<hr class="legend-divider" />');

    const blockEls = el.querySelectorAll('.legend-block');
    sections.forEach((s, i) => {
        if (blockEls[i]) s.bindEvents(blockEls[i]);
    });
}

function getNavAnchorTime() {
    if (state.currentTime && /^\d{10}$/.test(state.currentTime)) return state.currentTime;
    return state.refTime || new Date().toISOString().slice(0, 13).replace(/[-T]/g, '');
}

function getNavButtonsConfig() {
    const isProgBaa = state.flowType === 'prog' && state.overlayType === 'prog_baa';
    if (isProgBaa) {
        return [{
            id: 'current',
            icon: '⟳',
            ariaLabel: 'Current',
            offsetHours: 0,
            tooltip: state.refTime ? `Current (ref: ${state.refTime})` : 'Current'
        }];
    }

    const stepHours = state.flowType === 'flux' ? 6 : 3;
    const anchor = getNavAnchorTime();
    const currentLabel = state.currentTime === 'current'
        ? (state.refTime ? `Current (${state.refTime})` : 'Current')
        : `Reset to Current (${state.currentTime} → current)`;

    return [
        { id: 'backward', icon: '⏮', ariaLabel: 'Backward (-1 day)', offsetHours: -24, tooltip: `-1 day → ${shiftTimeString(anchor, -24)}` },
        { id: 'step-back', icon: '◀', ariaLabel: `Step Back (-${stepHours} hour)`, offsetHours: -stepHours, tooltip: `-${stepHours} hour → ${shiftTimeString(anchor, -stepHours)}` },
        { id: 'current', icon: '●', ariaLabel: 'Current', offsetHours: 0, tooltip: currentLabel },
        { id: 'step-forward', icon: '▶', ariaLabel: `Step Forward (+${stepHours} hour)`, offsetHours: stepHours, tooltip: `+${stepHours} hour → ${shiftTimeString(anchor, stepHours)}` },
        { id: 'forward', icon: '⏭', ariaLabel: 'Forward (+1 day)', offsetHours: 24, tooltip: `+1 day → ${shiftTimeString(anchor, 24)}` }
    ];
}

function getActiveTimeDisplayText() {
    if (state.currentTime && /^\d{10}$/.test(state.currentTime)) return state.currentTime;
    return state.refTime ? `${state.refTime} (current)` : 'current';
}

export function renderControlPanel(handlers, containerId = APP_CONFIG.controlsId) {
    const { onSelectNav, onSelectFlow, onSelectHeight, onSelectOverlay } = handlers;
    const el = document.getElementById(containerId);
    if (!el) return;

    const navButtons = getNavButtonsConfig();
    const activeTimeText = getActiveTimeDisplayText();
    const navHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label">Nav</label>
                <span class="nav-time-badge">${activeTimeText}</span>
            </div>
            <div class="nav-btn-group" role="group" aria-label="Time Navigation">
                ${navButtons.map((btn) => {
        const isActive = (btn.id === 'current' && state.currentTime === 'current') ||
        (btn.id !== 'current' && state.currentTime !== 'current' && btn.tooltip.endsWith(state.currentTime))
            ? 'active' : '';
        return `<button type="button" class="nav-btn ${isActive}" data-nav-id="${btn.id}" data-offset-hours="${btn.offsetHours}" data-tooltip="${btn.tooltip}" aria-label="${btn.ariaLabel}">${btn.icon}</button>`;
    }).join('')}
            </div>
        </div>
    `;

    const flowOptions = Object.keys(FLOW_PRESETS)
        .map((key) => `<option value="${key}" ${state.flowType === key ? 'selected' : ''}>${FLOW_PRESETS[key].label || key}</option>`)
        .join('');

    const heightGroupHtml = state.flowType === 'air'
        ? `<div class="ctrl-group"><label class="ctrl-label" for="air-height-select">Height (Isobaric Level)</label><select id="air-height-select" class="ctrl-select">${AIR_HEIGHT_LEVELS.map((lvl) => `<option value="${lvl}" ${state.airLevel === lvl ? 'selected' : ''}>${lvl}</option>`).join('')}</select></div>`
        : '';

    const scalarOptions = getAllowedScalarsForFlow(state.flowType)
        .map(([key, p]) => `<option value="${key}" ${state.overlayType === key ? 'selected' : ''}>${p.label || key}</option>`)
        .join('');

    const currentFlowLabel = FLOW_PRESETS[state.flowType]?.label || state.flowType;

    el.innerHTML = `
        ${navHtml}
        <div class="ctrl-group"><label class="ctrl-label" for="flow-select">Flow</label><select id="flow-select" class="ctrl-select">${flowOptions}</select></div>
        ${heightGroupHtml}
        <div class="ctrl-group"><label class="ctrl-label" for="scalar-select">Scalar (${currentFlowLabel})</label><select id="scalar-select" class="ctrl-select">${scalarOptions}</select></div>
    `;

    el.querySelectorAll('.nav-btn').forEach((btn) => {
        btn.addEventListener('click', () => onSelectNav(btn.getAttribute('data-nav-id'), Number(btn.getAttribute('data-offset-hours')) || 0));
    });
    el.querySelector('#flow-select')?.addEventListener('change', (e) => onSelectFlow(e.target.value));
    el.querySelector('#air-height-select')?.addEventListener('change', (e) => onSelectHeight(e.target.value));
    el.querySelector('#scalar-select')?.addEventListener('change', (e) => onSelectOverlay(e.target.value));
}

export function renderInspector(containerId = APP_CONFIG.inspectorId) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!state.clickedCoord) {
        el.innerHTML = `<div class="inspector-title">Point Inspector</div><div class="inspector-empty">지구 맵의 지점을 클릭하면 위·경도와 활성 레이어 값을 표시합니다.</div>`;
        return;
    }

    const { lon, lat } = state.clickedCoord;
    const blocks = [];
    const allowedKeys = (FLOW_SCALAR_MAP[state.flowType] || ['off']).filter((k) => k !== 'off');
    const hasActiveScalar = state.overlayType !== 'off' && allowedKeys.includes(state.overlayType) && Boolean(state.scalarTextureData);

    if (state.windTextureData) {
        const flowSample = sampleFlowAtLonLat(state.windTextureData, state.flowType, lon, lat, state.flowUnitIndex);
        if (flowSample) {
            const unitChips = flowSample.conversions.map((c) => `<span class="unit-chip">${c.formatted}</span>`).join('');
            blocks.push(`<div class="inspector-section"><div class="inspector-sec-head"><span>FLOW · ${flowSample.label}</span><span class="inspector-code">${flowSample.typeId}</span></div><div class="inspector-main-val">${flowSample.primary.formatted}</div><div class="inspector-sub">U: ${flowSample.u.toFixed(2)} m/s · V: ${flowSample.v.toFixed(2)} m/s</div><div class="unit-chips">${unitChips}</div></div>`);
        }
    }

    if (hasActiveScalar) {
        const scalarSample = sampleScalarAtLonLat(state.scalarTextureData, state.overlayType, lon, lat, state.scalarUnitIndex);
        if (scalarSample) {
            const unitChips = scalarSample.conversions.map((c) => `<span class="unit-chip">${c.formatted}</span>`).join('');
            blocks.push(`<div class="inspector-section"><div class="inspector-sec-head"><span>SCALAR · ${scalarSample.label}</span><span class="inspector-code">${scalarSample.id}</span></div><div class="inspector-main-val">${scalarSample.primary.formatted}</div>${unitChips ? `<div class="unit-chips">${unitChips}</div>` : ''}</div>`);
        }
    }

    const bodyHtml = blocks.length > 0
        ? blocks.join('<hr class="inspector-divider" />')
        : '<div class="inspector-empty">현재 표시 중인 FLOW/SCALAR 데이터가 없습니다.</div>';

    el.innerHTML = `<div class="inspector-header"><span class="inspector-title">Point Inspector</span><span class="inspector-coord">${formatLatLon(lon, lat)}</span></div><div class="inspector-raw">lon ${normalizeLon180(lon).toFixed(3)}, lat ${lat.toFixed(3)}</div>${bodyHtml}`;
}