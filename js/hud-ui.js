import { APP_CONFIG, FLOW_PRESETS, SCALAR_PRESETS  } from './app-config.js';
import {  AIR_HEIGHT_LEVELS, FLOW_SCALAR_MAP, PARTICLE_COUNT_OPTIONS } from './constants.js';
import { state } from './app-state.js';
import { formatLatLon, normalizeLon180, shiftTimeString } from './time-url-utils.js';
import {
    buildLegendModel,
    buildScalarLegendModel,
    sampleFlowAtLonLat,
    sampleScalarAtLonLat
} from './flow-config.js';

let lastOnClearInspector = null;
let navTimeZoneMode = 'utc'; // 'utc' | 'local'

function parseUtcYmdh(timeStr) {
    if (!/^\d{10}$/.test(timeStr)) return null;
    const year = Number(timeStr.slice(0, 4));
    const month = Number(timeStr.slice(4, 6)) - 1;
    const day = Number(timeStr.slice(6, 8));
    const hour = Number(timeStr.slice(8, 10));
    return new Date(Date.UTC(year, month, day, hour, 0, 0));
}

function formatNavTimeText(rawTime, tzMode = navTimeZoneMode) {
    if (!rawTime || rawTime === 'current') return 'current';

    // "2026122006 (current)" 같은 형태도 대응
    const match = String(rawTime).match(/^(\d{10})(.*)$/);
    if (!match) return String(rawTime);

    const [, ymdh, suffix] = match;
    const date = parseUtcYmdh(ymdh);
    if (!date || Number.isNaN(date.getTime())) return String(rawTime);

    const pad2 = (n) => String(n).padStart(2, '0');
    const isLocal = tzMode === 'local';

    const year = isLocal ? date.getFullYear() : date.getUTCFullYear();
    const month = pad2((isLocal ? date.getMonth() : date.getUTCMonth()) + 1);
    const day = pad2(isLocal ? date.getDate() : date.getUTCDate());
    const hour = pad2(isLocal ? date.getHours() : date.getUTCHours());

    return `${year}/${month}/${day} ${hour} hour${suffix}`;
}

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


    return {
        html: `
            <div class="legend-block" data-mode="${legend.mode}">
                <div class="legend-header">
                    <div>
                        <div class="legend-title">${legend.title}</div>
                    </div>
                    <div class="unit-group">${unitButtons}</div>
                </div>
                <p class="legend-summary">${legend.summary}</p>
                <div class="gradient-bar" style="background:${legend.cssGradient};"></div>
                <div class="ticks-row">${tickItems}</div>
                
                <!--
                <div class="bounds-footer">
                    ${legend.particleCount ? `<span>Particles: ${legend.particleCount.toLocaleString()}</span>` : '<span>Scalar Field</span>'}
                </div>
                -->
                
                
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

    el.innerHTML = sections.map((s) => s.html).join('<hr class="legend-divider" />');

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
    if (state.currentTime && /^\d{10}$/.test(state.currentTime)) {
        return formatNavTimeText(state.currentTime, navTimeZoneMode);
    }
    if (state.refTime) {
        return formatNavTimeText(`${state.refTime} (current)`, navTimeZoneMode);
    }
    return 'current';
}

export function renderControlPanel(handlers, containerId = APP_CONFIG.controlsId) {
    const { onSelectNav, onSelectParticleCount, onSelectFlow, onSelectHeight, onSelectOverlay } = handlers;
    const el = document.getElementById(containerId);
    if (!el) return;

    const navButtons = getNavButtonsConfig();
    const activeTimeText = getActiveTimeDisplayText();
    const tzLabel = navTimeZoneMode === 'local' ? 'Local' : 'UTC';

    const navHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label">Nav</label>
                <button
                    type="button"
                    class="nav-time-badge nav-tz-toggle"
                    data-tz-mode="${navTimeZoneMode}"
                    title="클릭하여 UTC / Local 전환"
                    aria-label="Toggle UTC and Local time"
                >${tzLabel}:${activeTimeText}</button>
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

    // --- 추가: 현재 Flow의 particleCount 기준 버튼 그룹 ---
    const currentParticleCount = FLOW_PRESETS[state.flowType]?.particleCount ?? 300000;


    const particleCountHtml = `
    <div class="ctrl-group">
        <div class="ctrl-label-row">
            <label class="ctrl-label">Particle Count</label>
            <span class="nav-time-badge">${currentParticleCount.toLocaleString()}</span>
        </div>
        <div class="nav-btn-group particle-btn-group" role="group" aria-label="Particle Count">
            ${PARTICLE_COUNT_OPTIONS.map((opt) => {
        const isActive = currentParticleCount === opt.value ? 'active' : '';
        const tooltipText = `${opt.value.toLocaleString()} particles`;
        return `
                    <button
                        type="button"
                        class="nav-btn particle-btn ${isActive}"
                        data-count="${opt.value}"
                        data-tooltip="${tooltipText}"
                        aria-label="${tooltipText}"
                    >${opt.label}</button>
                `;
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
        ${particleCountHtml}
        <div class="ctrl-group"><label class="ctrl-label" for="flow-select">Flow</label><select id="flow-select" class="ctrl-select">${flowOptions}</select></div>
        ${heightGroupHtml}
        <div class="ctrl-group"><label class="ctrl-label" for="scalar-select">Scalar (${currentFlowLabel})</label><select id="scalar-select" class="ctrl-select">${scalarOptions}</select></div>`

    renderStatusNotice(containerId);

    el.querySelector('.nav-tz-toggle')?.addEventListener('click', () => {
        navTimeZoneMode = navTimeZoneMode === 'utc' ? 'local' : 'utc';
        renderControlPanel(handlers, containerId);
    });

    /*
    el.querySelectorAll('.nav-btn').forEach((btn) => {
        btn.addEventListener('click', () => onSelectNav(btn.getAttribute('data-nav-id'), Number(btn.getAttribute('data-offset-hours')) || 0));
    });

     */

    el.querySelectorAll('.nav-btn[data-nav-id]').forEach((btn) => {
        btn.addEventListener('click', () => onSelectNav(btn.getAttribute('data-nav-id'), Number(btn.getAttribute('data-offset-hours')) || 0));
    });

    // --- 추가: Particle Count 버튼 클릭 이벤트 ---
    el.querySelectorAll('.particle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextCount = Number(btn.getAttribute('data-count'));
            if (typeof onSelectParticleCount === 'function') {
                onSelectParticleCount(nextCount);
            }
        });
    });


    el.querySelector('#flow-select')?.addEventListener('change', (e) => onSelectFlow(e.target.value));
    el.querySelector('#air-height-select')?.addEventListener('change', (e) => onSelectHeight(e.target.value));
    el.querySelector('#scalar-select')?.addEventListener('change', (e) => onSelectOverlay(e.target.value));
}


export function renderStatusNotice(containerId = APP_CONFIG.controlsId) {
    const ctrlEl = document.getElementById(containerId);
    if (!ctrlEl) return;

    const msg = (state.statusMessage || '').trim();
    const existing = ctrlEl.querySelector('.status-note');

    if (!msg) {
        existing?.remove();
        return;
    }

    const noteEl = existing || document.createElement('div');
    noteEl.className = 'status-note';
    noteEl.setAttribute('role', 'status');
    noteEl.setAttribute('aria-live', 'polite');
    noteEl.textContent = msg; // HTML 주입이 꼭 필요한 경우에만 별도 sanitize 후 innerHTML

    if (!existing) {
        ctrlEl.appendChild(noteEl);
    }
}

export function renderInspector(containerId = APP_CONFIG.inspectorId, options = {}) {
    // 첫 번째 인자로 options 객체가 넘어온 경우 처리 (예: renderInspector({ onClear }))
    if (typeof containerId === 'object' && containerId !== null) {
        options = containerId;
        containerId = APP_CONFIG.inspectorId;
    }
    if (typeof options.onClear === 'function') {
        lastOnClearInspector = options.onClear;
    }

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
            blocks.push(`<div class="inspector-section"><div class="inspector-sec-head"><span>FLOW · ${flowSample.label}</span></div><div class="inspector-main-val">${flowSample.primary.formatted}</div></div>`);
        }
    }

    if (hasActiveScalar) {
        const scalarSample = sampleScalarAtLonLat(state.scalarTextureData, state.overlayType, lon, lat, state.scalarUnitIndex);
        if (scalarSample) {
            blocks.push(`<div class="inspector-section"><div class="inspector-sec-head"><span>SCALAR · ${scalarSample.label}</span></div><div class="inspector-main-val">${scalarSample.primary.formatted}</div></div>`);
        }
    }

    const bodyHtml = blocks.length > 0
        ? blocks.join('<hr class="inspector-divider" />')
        : '<div class="inspector-empty">현재 표시 중인 FLOW/SCALAR 데이터가 없습니다.</div>';

    // 헤더에 닫기(×) 버튼 추가
    el.innerHTML = `
        <div class="inspector-header" style="display:flex; justify-content:space-between; align-items:center;">
            <span class="inspector-coord">${formatLatLon(lon, lat)}</span>
            <button type="button" class="inspector-clear-btn" aria-label="Clear marker and reset inspector" title="초기화 (ESC)">✕</button>
        </div>
        <hr class="inspector-divider" />
        ${bodyHtml}
    `;

    el.querySelector('.inspector-clear-btn')?.addEventListener('click', () => {
        if (lastOnClearInspector) {
            lastOnClearInspector();
        } else {
            state.clickedCoord = null;
            renderInspector(containerId);
        }
    });
}
