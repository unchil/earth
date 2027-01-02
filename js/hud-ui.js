import { APP_CONFIG, FLOW_PRESETS, SCALAR_PRESETS } from './app-config.js';
import { state } from './app-state.js';
import {
    formatLatLon,
    shiftTimeString,
    formatNavTimeText,
    formatTimeBadgeText
} from './time-url-utils.js';

import {
    buildLegendModel,
    buildScalarLegendModel,
    sampleFlowAtLonLat,
    sampleScalarAtLonLat
} from './flow-config.js';
import {
    AIR_HEIGHT_LEVELS,
    FLOW_SCALAR_MAP,
    PARTICLE_COUNT_OPTIONS,
    TRAIL_SEGMENT_OPTIONS,
    FLOW_SLIDER_CONTROLS,
    DEFAULT_TIMELINE_MIN_STEP,
    DEFAULT_TIMELINE_MAX_STEP,
    FLUX_TIMELINE_MIN_STEP,
    FLUX_TIMELINE_MAX_STEP,
    PARTICLE_PRESET_COOKIE_NAME,
    COOKIE_MAX_AGE_DAYS
} from './constants.js';

let lastOnClearInspector = null;
let navTimeZoneMode = 'utc'; // 'utc' | 'local'
let selectedParticlePresetName = '';

const timelineState = {
    step: 0,              // 현재 슬라이더 스텝
    lastValidStep: 0,     // 로드 실패 시 롤백할 마지막 정상 스텝
    isPlaying: false,     // 자동 재생 여부
    timerId: null,        // setInterval 핸들
    isLoading: false,     // 중복 네비게이션 요청 방지 플래그
    playIntervalMs: 1200, // 재생 간격 (ms)
    lastOnSelectNav: null // 외부 네비게이션 핸들러
};

const panelOpenState = {
    data: true,
    particle: true,
    legend: true
};

const INITIAL_FLOW_PRESETS = Object.fromEntries(
    Object.entries(FLOW_PRESETS).map(([flowKey, preset]) => [
        flowKey,
        buildParticlePresetSnapshot(preset)
    ])
);

/**
 * 파티클 프리셋 객체를 슬라이더/카운트/세그먼트 스냅샷 형태로 정규화합니다.
 */
function buildParticlePresetSnapshot(source = {}) {
    const snapshot = {
        particleCount: source.particleCount ?? 300000,
        trailSegments: source.trailSegments ?? 2
    };
    for (const ctrl of FLOW_SLIDER_CONTROLS) {
        snapshot[ctrl.key] = source[ctrl.key] ?? ctrl.min;
    }
    return snapshot;
}

/**
 * 현재 Flow 타입에 맞는 타임라인 최소/최대 스텝 범위를 반환합니다.
 */
function getTimelineBounds(flowType = state.flowType) {
    return flowType === 'flux'
        ? { min: FLUX_TIMELINE_MIN_STEP, max: FLUX_TIMELINE_MAX_STEP }
        : { min: DEFAULT_TIMELINE_MIN_STEP, max: DEFAULT_TIMELINE_MAX_STEP };
}

/**
 * 상태 알림 메시지를 표시하고 지정된 시간(초) 뒤 자동으로 지웁니다.
 */
export function showStatusNotice(message, seconds = 3, containerId = APP_CONFIG.controlsId) {
    if (state.presetStatusTimerId !== null) {
        window.clearTimeout(state.presetStatusTimerId);
        state.presetStatusTimerId = null;
    }

    state.statusMessage = message;
    renderStatusNotice(containerId);

    if (!message || !Number.isFinite(seconds) || seconds <= 0) return;

    const expectedMessage = message;
    state.presetStatusTimerId = window.setTimeout(() => {
        state.presetStatusTimerId = null;
        if (state.statusMessage === expectedMessage) {
            state.statusMessage = '';
            renderStatusNotice(containerId);
        }
    }, seconds * 1000);
}

function getCookie(name) {
    const target = `${name}=`;
    const parts = document.cookie ? document.cookie.split('; ') : [];
    for (const part of parts) {
        if (part.startsWith(target)) {
            return decodeURIComponent(part.slice(target.length));
        }
    }
    return null;
}

function setCookie(name, value, days = COOKIE_MAX_AGE_DAYS) {
    const maxAge = days * 24 * 60 * 60;
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${maxAge}; path=/; SameSite=Lax`;
}

function loadSavedParticlePresets() {
    try {
        const raw = getCookie(PARTICLE_PRESET_COOKIE_NAME);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        console.warn('[Preset] 쿠키 파싱 실패:', e);
        return {};
    }
}

function saveParticlePresetsToCookie(presetsMap) {
    try {
        setCookie(PARTICLE_PRESET_COOKIE_NAME, JSON.stringify(presetsMap));
    } catch (e) {
        console.warn('[Preset] 쿠키 저장 실패:', e);
    }
}

function applyParticlePreset(presetData, handlers) {
    if (!presetData || !handlers) return;

    if (Number.isFinite(presetData.particleCount) && typeof handlers.onSelectParticleCount === 'function') {
        handlers.onSelectParticleCount(presetData.particleCount);
    }
    if (Number.isFinite(presetData.trailSegments) && typeof handlers.onSelectTrailSegments === 'function') {
        handlers.onSelectTrailSegments(presetData.trailSegments);
    }
    if (typeof handlers.onChangeFlowSlider === 'function') {
        for (const ctrl of FLOW_SLIDER_CONTROLS) {
            if (Number.isFinite(presetData[ctrl.key])) {
                handlers.onChangeFlowSlider(ctrl.key, presetData[ctrl.key]);
            }
        }
    }
}

function buildPanelToggleHtml({ key, title, summaryText, bodyId, extraClass = '' }) {
    const isOpen = panelOpenState[key];
    return `
        <button
            type="button"
            class="ctrl-panel-header ctrl-panel-toggle ${extraClass}"
            data-panel-toggle="${key}"
            aria-expanded="${isOpen}"
            aria-controls="${bodyId}"
        >
            <span class="ctrl-panel-title-wrap">
                <span>${title}</span>
                ${summaryText ? `<span class="ctrl-summary-badge">${summaryText}</span>` : ''}
            </span>
            <span class="ctrl-toggle-icon" aria-hidden="true">${isOpen ? '▾' : '▸'}</span>
        </button>
    `;
}

function applyPanelState(panelEl, toggleBtn, bodyEl, isOpen) {
    if (!panelEl || !toggleBtn || !bodyEl) return;

    toggleBtn.setAttribute('aria-expanded', String(isOpen));
    panelEl.classList.toggle('is-open', isOpen);
    panelEl.classList.toggle('is-collapsed', !isOpen);
    bodyEl.hidden = !isOpen;

    const iconEl = toggleBtn.querySelector('.ctrl-toggle-icon');
    if (iconEl) iconEl.textContent = isOpen ? '▾' : '▸';
}

function bindPanelToggle(rootEl, { key, panelSelector, toggleSelector, bodyId, onToggle }) {
    if (!rootEl) return;
    const panelEl = panelSelector ? rootEl.querySelector(panelSelector) : rootEl;
    const toggleBtn = rootEl.querySelector(toggleSelector);
    const bodyEl = rootEl.querySelector(`#${bodyId}`);

    applyPanelState(panelEl, toggleBtn, bodyEl, panelOpenState[key]);

    toggleBtn?.addEventListener('click', () => {
        panelOpenState[key] = !panelOpenState[key];
        applyPanelState(panelEl, toggleBtn, bodyEl, panelOpenState[key]);
        onToggle?.(panelOpenState[key]);
    });
}

function formatCompactCount(count) {
    if (!Number.isFinite(count)) return '';
    if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
    if (count >= 1_000) return `${Math.round(count / 1_000)}K`;
    return String(count);
}

function getDataPanelSummary() {
    const flowLabel = (FLOW_PRESETS[state.flowType]?.label || state.flowType || '').toUpperCase();
    return state.flowType === 'air' && state.airLevel
        ? `${flowLabel} · ${state.airLevel}`
        : flowLabel;
}

function getParticlePanelSummary() {
    const preset = FLOW_PRESETS[state.flowType] || {};
    const count = preset.particleCount ?? 300000;
    const segments = preset.trailSegments ?? 2;
    return `${formatCompactCount(count)} · ${segments}seg`;
}



function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    const mb = bytes / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

function buildProgressHtml() {
    const p = state.progress;
    if (!p || (!p.active && p.phase !== 'error')) return '';

    const clamped = Math.max(0, Math.min(100, Math.round(p.percent)));
    const sizeText = p.totalBytes > 0
        ? `${formatBytes(p.loadedBytes)} / ${formatBytes(p.totalBytes)}`
        : formatBytes(p.loadedBytes);

    return `
        <div class="progress-inline is-visible" data-phase="${p.phase || ''}">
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
        </div>
    `;
}

/**
 * 기존 renderProgress 호출부 호환용 래퍼입니다.
 */
function renderProgress(containerId = APP_CONFIG.controlsId) {
    renderStatusNotice(containerId);
}

/**
 * 현재 Flow에서 선택 가능한 스칼라 프리셋 목록을 반환합니다.
 */
function getAllowedScalarsForFlow(flowType = state.flowType) {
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

    return {
        html: `
            <div class="legend-block" data-mode="${legend.mode}">
                <div class="legend-header">
                    <div class="legend-title">${legend.title}</div>
                    <div class="unit-group">${unitButtons}</div>
                </div>
                <p class="legend-summary">${legend.summary}</p>
                <div class="gradient-bar" style="background:${legend.cssGradient};"></div>
                <div class="ticks-row">${tickItems}</div>
            </div>
        `,
        bindEvents(blockEl) {
            blockEl.querySelectorAll('.unit-btn').forEach((btn) => {
                btn.addEventListener('click', () => onSelectUnit(Number(btn.getAttribute('data-unit-idx')) || 0));
            });
        }
    };
}

/**
 * Flow 및 활성 Scalar 범례 패널을 렌더링합니다.
 */
export function renderCombinedLegend(containerId = APP_CONFIG.legendId) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const bindUnitChange = (stateKey, nextIdx) => {
        state[stateKey] = nextIdx;
        renderCombinedLegend(containerId);
        renderInspector(APP_CONFIG.inspectorId);
    };

    const flowLegend = buildLegendModel(state.flowType, state.flowUnitIndex);
    const sections = [
        renderLegendSection(flowLegend, state.flowUnitIndex, (idx) => bindUnitChange('flowUnitIndex', idx))
    ];

    const allowedKeys = (FLOW_SCALAR_MAP[state.flowType] || ['off']).filter((k) => k !== 'off');
    if (state.overlayType && state.overlayType !== 'off' && allowedKeys.includes(state.overlayType)) {
        const scalarLegend = buildScalarLegendModel(state.overlayType, state.scalarUnitIndex);
        sections.push(
            renderLegendSection(scalarLegend, state.scalarUnitIndex, (idx) => bindUnitChange('scalarUnitIndex', idx))
        );
    }

    el.innerHTML = `
        ${buildPanelToggleHtml({
        key: 'legend',
        title: 'Legend',
        summaryText: '',
        bodyId: 'legend-panel-body',
        extraClass: 'legend-panel-toggle'
    })}
        <div id="legend-panel-body" class="legend-panel-body" ${panelOpenState.legend ? '' : 'hidden'}>
            ${sections.map((s) => s.html).join('<hr class="legend-divider" />')}
        </div>
    `;

    bindPanelToggle(el, {
        key: 'legend',
        panelSelector: null,
        toggleSelector: '.legend-panel-toggle',
        bodyId: 'legend-panel-body'
    });

    const blockEls = el.querySelectorAll('.legend-block');
    sections.forEach((s, i) => blockEls[i] && s.bindEvents(blockEls[i]));
}

function getNavAnchorTime() {
    if (state.currentTime && /^\d{10}$/.test(state.currentTime)) return state.currentTime;
    return state.refTime || new Date().toISOString().slice(0, 13).replace(/[-T]/g, '');
}

function getNavButtonsConfig() {
    if (state.flowType === 'prog' && state.overlayType === 'prog_baa') {
        return [{ id: 'current', icon: '⟳', ariaLabel: 'Current', offsetHours: 0, tooltip: 'current' }];
    }

    const stepHours = state.flowType === 'flux' ? 6 : 3;
    return [
        { id: 'backward', icon: '⏮', ariaLabel: 'Backward (-1 day)', offsetHours: -24, tooltip: '-1 day' },
        { id: 'step-back', icon: '◀', ariaLabel: `Step Back (-${stepHours} hour)`, offsetHours: -stepHours, tooltip: `-${stepHours} hour` },
        { id: 'current', icon: '●', ariaLabel: 'Current', offsetHours: 0, tooltip: 'current' },
        { id: 'step-forward', icon: '▶', ariaLabel: `Step Forward (+${stepHours} hour)`, offsetHours: stepHours, tooltip: `+${stepHours} hour` },
        { id: 'forward', icon: '⏭', ariaLabel: 'Forward (+1 day)', offsetHours: 24, tooltip: '+1 day' }
    ];
}

function getActiveTimeDisplayText() {
    const raw = (/^\d{10}$/.test(state.currentTime || '') ? state.currentTime : state.refTime) || 'current';
    return formatNavTimeText(raw, navTimeZoneMode);
}

/**
 * 전체 패널 재렌더 없이 시간 배지와 하단 타임라인 UI만 갱신합니다.
 */
export function updateActiveTimeUI(containerId = APP_CONFIG.controlsId) {
    const tzBtn = document.getElementById(containerId)?.querySelector('.nav-tz-toggle');
    if (tzBtn) {
        const tzLabel = navTimeZoneMode === 'local' ? 'Local' : 'UTC';
        tzBtn.textContent = `${tzLabel}:${getActiveTimeDisplayText()}`;
        tzBtn.setAttribute('data-tz-mode', navTimeZoneMode);
    }
    updateBottomTimelineUI();
}

/**
 * 데이터·시간 제어 패널(#controls)을 렌더링하고 이벤트를 연결합니다.
 */
export function renderDataControlPanel(handlers, containerId = APP_CONFIG.controlsId) {
    const { onSelectNav, onSelectFlow, onSelectHeight, onSelectOverlay } = handlers;
    const el = document.getElementById(containerId);
    if (!el) return;

    const navButtons = getNavButtonsConfig();
    const tzLabel = navTimeZoneMode === 'local' ? 'Local' : 'UTC';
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

    renderStatusNotice(containerId);

    el.innerHTML = `
        <div class="ctrl-panel ctrl-panel-data ${panelOpenState.data ? 'is-open' : 'is-collapsed'}">
            ${buildPanelToggleHtml({
        key: 'data',
        title: 'Data & Time',
        summaryText: getDataPanelSummary(),
        bodyId: 'data-panel-body'
    })}
            <div id="data-panel-body" class="ctrl-panel-body" ${panelOpenState.data ? '' : 'hidden'}>
                <div class="ctrl-group">
                    <div class="ctrl-label-row">
                        <label class="ctrl-label">Nav</label>
                        <button type="button" class="nav-time-badge nav-tz-toggle" data-tz-mode="${navTimeZoneMode}" title="클릭하여 UTC / Local 전환" aria-label="Toggle UTC and Local time">${tzLabel}:${getActiveTimeDisplayText()}</button>
                    </div>
                    <div class="nav-btn-group" role="group" aria-label="Time Navigation">
                        ${navButtons.map((btn) => `<button type="button" class="nav-btn" data-nav-id="${btn.id}" data-offset-hours="${btn.offsetHours}" data-tooltip="${btn.tooltip}" aria-label="${btn.ariaLabel}">${btn.icon}</button>`).join('')}
                    </div>
                </div>
                <div class="ctrl-group">
                    <label class="ctrl-label" for="flow-select">Flow</label>
                    <select id="flow-select" class="ctrl-select">${flowOptions}</select>
                </div>
                ${heightGroupHtml}
                <div class="ctrl-group">
                    <label class="ctrl-label" for="scalar-select">Scalar (${currentFlowLabel})</label>
                    <select id="scalar-select" class="ctrl-select">${scalarOptions}</select>
                </div>
            </div>
        </div>
    `;

    bindPanelToggle(el, {
        key: 'data',
        panelSelector: '.ctrl-panel-data',
        toggleSelector: '[data-panel-toggle="data"]',
        bodyId: 'data-panel-body'
    });

    el.querySelector('.nav-tz-toggle')?.addEventListener('click', () => {
        navTimeZoneMode = navTimeZoneMode === 'utc' ? 'local' : 'utc';
        updateActiveTimeUI(containerId);
    });

    el.querySelectorAll('.nav-btn[data-nav-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (btn.disabled || timelineState.isLoading) return;
            const navId = btn.getAttribute('data-nav-id');
            const offsetHours = Number(btn.getAttribute('data-offset-hours')) || 0;

            if (navId !== 'current') {
                const { min, max } = getTimelineBounds();
                const nextStep = timelineState.step + Math.round(offsetHours / getStepHoursForCurrentFlow());
                if (nextStep < min || nextStep > max) {
                    updateNavButtonsState(containerId);
                    return;
                }
            }

            syncTimelineStepFromNav(navId, offsetHours);
            handleNavRequest(onSelectNav, navId, offsetHours);
        });
    });

    renderBottomTimeline({ onSelectNav });

    el.querySelector('#flow-select')?.addEventListener('change', (e) => {
        state.currentTime = 'current';
        resetTimelineToCurrent();
        defaultPreset(handlers, containerId);
        onSelectFlow(e.target.value);
    });

    el.querySelector('#air-height-select')?.addEventListener('change', (e) => onSelectHeight(e.target.value));

    el.querySelector('#scalar-select')?.addEventListener('change', (e) => {
        const nextOverlay = e.target.value;
        if (nextOverlay === 'prog_baa') stopTimelinePlayback();
        onSelectOverlay(nextOverlay);
        updateBottomTimelineUI();
    });
}

/**
 * 타임라인 스텝을 현재 시점(0)으로 초기화합니다.
 */
function resetTimelineToCurrent() {
    timelineState.step = 0;
    timelineState.lastValidStep = 0;
    updateBottomTimelineUI();
}

function defaultPreset(handlers, containerId = 'particle-controls') {
    selectedParticlePresetName = '';
    const defaultPresetData = buildParticlePresetSnapshot(INITIAL_FLOW_PRESETS[state.flowType]);
    Object.assign(FLOW_PRESETS[state.flowType] || {}, defaultPresetData);

    if (handlers) {
        applyParticlePreset(defaultPresetData, handlers);
        renderParticleControlPanel(handlers, containerId);
    }
    showStatusNotice('파티클 설정을 초기값으로 리셋했습니다.');
}

/**
 * 파티클 외형 제어 패널(#particle-controls)을 렌더링합니다.
 */
export function renderParticleControlPanel(handlers, containerId = 'particle-controls') {
    const { onSelectParticleCount, onSelectTrailSegments, onChangeFlowSlider } = handlers;
    const el = document.getElementById(containerId);
    if (!el) return;

    const currentPreset = FLOW_PRESETS[state.flowType] || {};
    const currentParticleCount = currentPreset.particleCount ?? 300000;
    const currentSegments = currentPreset.trailSegments ?? 2;
    const presetNames = Object.keys(loadSavedParticlePresets());

    const presetManagerHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label" for="particle-preset-select">Presets</label>
                ${selectedParticlePresetName ? `<span class="nav-time-badge">${selectedParticlePresetName}</span>` : ''}
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
                <select id="particle-preset-select" class="ctrl-select" style="flex:1; min-width:0;">
                    <option value="" ${!selectedParticlePresetName ? 'selected' : ''}>default</option>
                    ${presetNames.map((name) => `<option value="${name}" ${selectedParticlePresetName === name ? 'selected' : ''}>${name}</option>`).join('')}
                </select>
                <button type="button" id="btn-save-particle-preset" class="nav-btn" title="현재 설정을 쿠키에 저장" style="padding:0 10px; white-space:nowrap; font-size:12px;">Save</button>
                <button type="button" id="btn-delete-particle-preset" class="nav-btn" title="선택한 프리셋 삭제" style="padding:0 8px; white-space:nowrap; font-size:12px;">Del</button>
            </div>
        </div>
    `;

    const particleCountHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label">Particle Count</label>
                <span class="nav-time-badge">${currentParticleCount.toLocaleString()}</span>
            </div>
            <div class="nav-btn-group particle-btn-group" role="group" aria-label="Particle Count">
                ${PARTICLE_COUNT_OPTIONS.map((opt) => {
        const active = currentParticleCount === opt.value ? 'active' : '';
        const tooltip = `${opt.value.toLocaleString()} particles`;
        return `<button type="button" class="nav-btn particle-btn ${active}" data-count="${opt.value}" data-tooltip="${tooltip}" aria-label="${tooltip}">${opt.label}</button>`;
    }).join('')}
            </div>
        </div>
    `;

    const trailSegmentsHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label">Trail Segments</label>
                <span class="nav-time-badge">${currentSegments}</span>
            </div>
            <div class="nav-btn-group" role="group" aria-label="Trail Segments">
                ${TRAIL_SEGMENT_OPTIONS.map((opt) => `<button type="button" class="nav-btn segment-btn ${currentSegments === opt.value ? 'active' : ''}" data-segments="${opt.value}">${opt.label}</button>`).join('')}
            </div>
        </div>
    `;

    const slidersHtml = FLOW_SLIDER_CONTROLS.map((ctrl) => {
        const val = currentPreset[ctrl.key] ?? ctrl.min;
        return `
            <div class="ctrl-group">
                <div class="ctrl-label-row">
                    <label class="ctrl-label" for="slider-${ctrl.key}">${ctrl.label}</label>
                    <span class="nav-time-badge" id="val-${ctrl.key}">${ctrl.format(val)}</span>
                </div>
                <input id="slider-${ctrl.key}" class="ctrl-slider" type="range" data-key="${ctrl.key}" min="${ctrl.min}" max="${ctrl.max}" step="${ctrl.step}" value="${val}" />
            </div>
        `;
    }).join('');

    el.innerHTML = `
        <div class="ctrl-panel ctrl-panel-particle ${panelOpenState.particle ? 'is-open' : 'is-collapsed'}">
            ${buildPanelToggleHtml({
        key: 'particle',
        title: 'Particle Appearance',
        summaryText: getParticlePanelSummary(),
        bodyId: 'particle-panel-body'
    })}
            <div id="particle-panel-body" class="ctrl-panel-body" ${panelOpenState.particle ? '' : 'hidden'}>
                ${presetManagerHtml}
                ${particleCountHtml}
                ${trailSegmentsHtml}
                ${slidersHtml}
            </div>
        </div>
    `;

    bindPanelToggle(el, {
        key: 'particle',
        panelSelector: '.ctrl-panel-particle',
        toggleSelector: '[data-panel-toggle="particle"]',
        bodyId: 'particle-panel-body'
    });

    const presetSelect = el.querySelector('#particle-preset-select');
    const saveBtn = el.querySelector('#btn-save-particle-preset');
    const deleteBtn = el.querySelector('#btn-delete-particle-preset');

    presetSelect?.addEventListener('change', (e) => {
        const selectedName = e.target.value;
        if (!selectedName) {
            defaultPreset(handlers, containerId);
            return;
        }
        const targetPreset = loadSavedParticlePresets()[selectedName];
        if (!targetPreset) return;

        selectedParticlePresetName = selectedName;
        applyParticlePreset(targetPreset, handlers);
        renderParticleControlPanel(handlers, containerId);
        showStatusNotice(`프리셋 '${selectedName}' 적용 완료`);
    });

    saveBtn?.addEventListener('click', () => {
        const defaultName = `${state.flowType}-${formatCompactCount(currentParticleCount)}`;
        const name = window.prompt('저장할 프리셋 이름을 입력하세요:', defaultName)?.trim();
        if (!name) return;

        const presets = loadSavedParticlePresets();
        presets[name] = buildParticlePresetSnapshot(FLOW_PRESETS[state.flowType]);
        saveParticlePresetsToCookie(presets);

        selectedParticlePresetName = name;
        renderParticleControlPanel(handlers, containerId);
        showStatusNotice(`프리셋 '${name}' 저장 완료`);
    });

    deleteBtn?.addEventListener('click', () => {
        const selectedName = presetSelect?.value;
        if (!selectedName) {
            showStatusNotice('삭제할 프리셋을 먼저 선택하세요.');
            return;
        }
        const presets = loadSavedParticlePresets();
        if (!(selectedName in presets)) return;

        delete presets[selectedName];
        saveParticlePresetsToCookie(presets);
        defaultPreset(handlers, containerId);
        showStatusNotice(`프리셋 '${selectedName}' 삭제 완료`);
    });

    el.querySelectorAll('.particle-btn').forEach((btn) => {
        btn.addEventListener('click', () => onSelectParticleCount?.(Number(btn.getAttribute('data-count'))));
    });

    el.querySelectorAll('.segment-btn').forEach((btn) => {
        btn.addEventListener('click', () => onSelectTrailSegments?.(Number(btn.getAttribute('data-segments'))));
    });

    el.querySelectorAll('.ctrl-slider').forEach((input) => {
        input.addEventListener('input', (e) => {
            const key = e.target.getAttribute('data-key');
            const val = Number(e.target.value);
            const meta = FLOW_SLIDER_CONTROLS.find((c) => c.key === key);
            const badgeEl = el.querySelector(`#val-${key}`);
            if (badgeEl && meta) badgeEl.textContent = meta.format(val);
            onChangeFlowSlider?.(key, val);
        });
    });
}

/**
 * 데이터·시간 패널과 파티클 패널을 함께 렌더링하는 호환 래퍼입니다.
 */
export function renderControlPanel(
    handlers,
    dataContainerId = APP_CONFIG.controlsId,
    particleContainerId = 'particle-controls'
) {
    renderDataControlPanel(handlers, dataContainerId);
    renderParticleControlPanel(handlers, particleContainerId);
}

/**
 * 상태 메시지와 진행률 바를 통합 렌더링합니다.
 */
export function renderStatusNotice(containerId = APP_CONFIG.controlsId) {
    const ctrlEl = document.getElementById(containerId);
    if (!ctrlEl) return;

    const targetEl = ctrlEl.querySelector('.ctrl-panel-data') || ctrlEl;
    const msg = (state.statusMessage || '').trim();
    const progressHtml = buildProgressHtml();

    let noticeArea = targetEl.querySelector('.status-notice-area');
    if (!msg && !progressHtml) {
        noticeArea?.remove();
        return;
    }

    if (!noticeArea) {
        noticeArea = document.createElement('div');
        noticeArea.className = 'status-notice-area';
        noticeArea.setAttribute('role', 'status');
        noticeArea.setAttribute('aria-live', 'polite');
        targetEl.appendChild(noticeArea);
    }

    noticeArea.innerHTML = '';
    if (msg) {
        const noteEl = document.createElement('div');
        noteEl.className = 'status-note';
        noteEl.textContent = msg;
        noticeArea.appendChild(noteEl);
    }
    if (progressHtml) {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = progressHtml;
        noticeArea.appendChild(wrapper.firstElementChild);
    }
}

/**
 * 상단 중앙 자전 토글 HUD 버튼을 렌더링합니다.
 */
export function renderRotateToggle({ isRotating = false, onToggle } = {}) {
    let container = document.getElementById('rotate-toggle-hud');
    if (!container) {
        container = document.createElement('div');
        container.id = 'rotate-toggle-hud';
        Object.assign(container.style, {
            position: 'fixed',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: '1000',
            pointerEvents: 'auto'
        });
        document.body.appendChild(container);
    }

    container.innerHTML = `
        <button type="button" id="btn-rotate-toggle" class="ctrl-panel-header ${isRotating ? 'is-active' : ''}" aria-pressed="${isRotating}">
            <span aria-hidden="true">${isRotating ? '⏸' : '▶'}</span>
            <span>${isRotating ? 'Stop' : 'Rotation'}</span>
        </button>
    `;
    container.querySelector('#btn-rotate-toggle')?.addEventListener('click', () => onToggle?.());
}

/**
 * 선택 좌표의 Flow/Scalar 샘플 값을 표시하는 인스펙터를 렌더링합니다.
 */
export function renderInspector(containerId = APP_CONFIG.inspectorId, options = {}) {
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
        el.innerHTML = `<div class="inspector-title">Earth's Environment</div><div class="inspector-empty">지구의 대기, 해양, 빙하를 모니터링 합니다.</div>`;
        return;
    }

    const { lon, lat } = state.clickedCoord;
    const blocks = [];
    const allowedKeys = (FLOW_SCALAR_MAP[state.flowType] || ['off']).filter((k) => k !== 'off');
    const hasActiveScalar = state.overlayType !== 'off' && allowedKeys.includes(state.overlayType) && Boolean(state.scalarTextureData);

    if (state.windTextureData) {
        const sample = sampleFlowAtLonLat(state.windTextureData, state.flowType, lon, lat, state.flowUnitIndex);
        if (sample) {
            blocks.push(`<div class="inspector-section"><div class="inspector-sec-head"><span>FLOW · ${sample.label}</span></div><div class="inspector-main-val">${sample.primary.formatted}</div></div>`);
        }
    }

    if (hasActiveScalar) {
        const sample = sampleScalarAtLonLat(state.scalarTextureData, state.overlayType, lon, lat, state.scalarUnitIndex);
        if (sample) {
            blocks.push(`<div class="inspector-section"><div class="inspector-sec-head"><span>SCALAR · ${sample.label}</span></div><div class="inspector-main-val">${sample.primary.formatted}</div></div>`);
        }
    }

    const bodyHtml = blocks.length
        ? blocks.join('<hr class="inspector-divider" />')
        : '<div class="inspector-empty">현재 표시 중인 FLOW/SCALAR 데이터가 없습니다.</div>';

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

function getStepHoursForCurrentFlow() {
    return state.flowType === 'flux' ? 6 : 3;
}

function clampTimelineStep(step) {
    const { min, max } = getTimelineBounds();
    return Math.max(min, Math.min(max, step));
}

function syncTimelineStepFromNav(navId, offsetHours) {
    if (navId === 'current') {
        timelineState.step = 0;
        timelineState.lastValidStep = 0;
        return;
    }
    const deltaSteps = Math.round(offsetHours / getStepHoursForCurrentFlow());
    if (deltaSteps !== 0) {
        timelineState.step = clampTimelineStep(timelineState.step + deltaSteps);
    }
}

/**
 * 타임라인 자동 재생을 정지하고 상태를 동기화합니다.
 */
function stopTimelinePlayback() {
    const { max } = getTimelineBounds();
    if (timelineState.step >= max) {
        showStatusNotice(`최대 시점(+${max} 스텝)에 도달했습니다.`);
    }
    if (timelineState.timerId !== null) {
        clearInterval(timelineState.timerId);
        timelineState.timerId = null;
    }
    timelineState.isPlaying = false;
    state.isTimelinePlaying = false;
    updateBottomTimelineUI();
}

async function handleNavRequest(onSelectNav, navId, offsetHours) {
    if (typeof onSelectNav !== 'function' || timelineState.isLoading) return false;
    timelineState.isLoading = true;
    await onSelectNav(navId, offsetHours);
    timelineState.lastValidStep = timelineState.step;
    timelineState.isLoading = false;
    updateBottomTimelineUI();
}

async function moveTimelineToStep(nextStep) {
    if (isTimelineDisabled()) return;
    const clamped = clampTimelineStep(nextStep);
    const delta = clamped - timelineState.step;
    if (delta === 0) return;

    const offsetHours = delta * getStepHoursForCurrentFlow();
    timelineState.step = clamped;
    updateBottomTimelineUI();

    await handleNavRequest(timelineState.lastOnSelectNav, delta > 0 ? 'step-forward' : 'step-back', offsetHours);

    const { max } = getTimelineBounds();
    if (timelineState.isPlaying && timelineState.step >= max) {
        stopTimelinePlayback();
    }
}

function toggleTimelinePlayback() {
    if (isTimelineDisabled() || timelineState.isPlaying) {
        stopTimelinePlayback();
        return;
    }

    timelineState.isPlaying = true;
    state.isTimelinePlaying = true;
    updateBottomTimelineUI();

    timelineState.timerId = setInterval(() => {
        if (timelineState.isLoading) return;
        if (state.progress?.phase === 'error') {
            stopTimelinePlayback();
            return;
        }
        const { max } = getTimelineBounds();
        if (timelineState.step >= max) {
            stopTimelinePlayback();
            return;
        }
        moveTimelineToStep(timelineState.step + 1);
    }, timelineState.playIntervalMs);
}

function isTimelineDisabled() {
    return state.overlayType === 'prog_baa';
}

function updateNavButtonsState(containerId = APP_CONFIG.controlsId) {
    const ctrlEl = document.getElementById(containerId);
    if (!ctrlEl) return;

    const { min, max } = getTimelineBounds();
    const stepHours = getStepHoursForCurrentFlow();
    const timelineDisabled = isTimelineDisabled();

    ctrlEl.querySelectorAll('.nav-btn[data-nav-id]').forEach((btn) => {
        const navId = btn.getAttribute('data-nav-id');
        const offsetHours = Number(btn.getAttribute('data-offset-hours')) || 0;

        if (navId === 'current') {
            const isDisabled = timelineState.isLoading || (timelineState.step === 0 && state.currentTime === 'current');
            btn.disabled = isDisabled;
            btn.setAttribute('aria-disabled', String(isDisabled));
            btn.title = isDisabled ? '현재 시점입니다.' : '현재 시점으로 이동';
            return;
        }

        const nextStep = timelineState.step + Math.round(offsetHours / stepHours);
        const isOutOfBounds = nextStep < min || nextStep > max;
        const shouldDisable = timelineDisabled || timelineState.isLoading || isOutOfBounds;

        btn.disabled = shouldDisable;
        btn.setAttribute('aria-disabled', String(shouldDisable));
        btn.title = isOutOfBounds ? `타임라인 범위(${min} ~ +${max} step)를 벗어납니다.` : '';
    });
}

function computeTimelineTargetTime(step) {
    const anchor = state.refTime || getNavAnchorTime();
    return step === 0 ? (state.refTime || anchor) : shiftTimeString(anchor, step * getStepHoursForCurrentFlow());
}

function updateBottomTimelineUI() {
    const container = document.getElementById('bottom-timeline-hud');
    if (!container) return;

    const disabled = isTimelineDisabled();
    const playBtn = container.querySelector('#btn-timeline-play');
    const slider = container.querySelector('#timeline-step-slider');
    const stepBadge = container.querySelector('#timeline-step-badge');
    const timeBadge = container.querySelector('#timeline-time-badge');

    container.style.opacity = disabled ? '0.45' : '1';
    container.style.pointerEvents = 'auto';
    container.style.filter = disabled ? 'grayscale(0.6)' : 'none';
    container.setAttribute('aria-disabled', String(disabled));

    const tooltipText = disabled ? 'Coral BAA (7-Day Max)는 고정 시점 데이터라 타임라인이 비활성화됩니다.' : '';
    if (tooltipText) container.setAttribute('data-tooltip', tooltipText);
    else container.removeAttribute('data-tooltip');

    if (playBtn) {
        playBtn.disabled = disabled;
        playBtn.setAttribute('aria-pressed', String(timelineState.isPlaying));
        playBtn.setAttribute('aria-label', timelineState.isPlaying ? 'Pause' : 'Play');
        playBtn.classList.toggle('is-active', timelineState.isPlaying);
        playBtn.innerHTML = `<span aria-hidden="true">${timelineState.isPlaying ? '⏸' : '▶'}</span>`;
    }

    if (slider) {
        const { min, max } = getTimelineBounds();
        slider.min = String(min);
        slider.max = String(max);
        slider.setAttribute('aria-label', `Timeline step slider (${min} to ${max})`);
        timelineState.step = clampTimelineStep(timelineState.step);
        slider.value = String(timelineState.step);
        slider.disabled = disabled || timelineState.isLoading;
        slider.style.cursor = disabled ? 'not-allowed' : 'pointer';
    }

    if (stepBadge) {
        stepBadge.textContent = disabled
            ? 'BAA fixed · 7d max'
            : `${timelineState.step > 0 ? '+' : ''}${timelineState.step} step`;
    }

    if (timeBadge) {
        const targetTime = disabled ? state.refTime : computeTimelineTargetTime(timelineState.step);
        timeBadge.textContent = formatTimeBadgeText(targetTime, navTimeZoneMode);
    }

    updateNavButtonsState();
}

/**
 * 하단 중앙 타임라인 플레이어 HUD를 렌더링하고 드래그/재생 이벤트를 연결합니다.
 */
function renderBottomTimeline({ onSelectNav, playIntervalMs } = {}) {
    const { min, max } = getTimelineBounds();

    if (typeof onSelectNav === 'function') timelineState.lastOnSelectNav = onSelectNav;
    if (Number.isFinite(playIntervalMs) && playIntervalMs >= 300) timelineState.playIntervalMs = playIntervalMs;

    let container = document.getElementById('bottom-timeline-hud');
    if (!container) {
        container = document.createElement('div');
        container.id = 'bottom-timeline-hud';
        Object.assign(container.style, {
            position: 'fixed',
            bottom: '18px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: '1000',
            pointerEvents: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '8px 14px',
            borderRadius: '999px',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            background: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(8px)',
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.35)',
            color: '#f8fafc'
        });
        document.body.appendChild(container);

        container.innerHTML = `
            <button type="button" id="btn-timeline-play" aria-pressed="false" aria-label="Play"><span aria-hidden="true">▶</span></button>
            <div style="display:flex; flex-direction:column; gap:4px; min-width:260px;">
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:#cbd5e1;">
                    <span id="timeline-time-badge">current</span>
                    <span id="timeline-step-badge">0 step</span>
                </div>
                <input id="timeline-step-slider" type="range" min="${min}" max="${max}" step="1" value="${timelineState.step}" aria-label="Timeline step slider (${min} to ${max})" style="width:100%; cursor:pointer; accent-color:#38bdf8;" />
            </div>
        `;

        container.querySelector('#btn-timeline-play')?.addEventListener('click', toggleTimelinePlayback);

        const slider = container.querySelector('#timeline-step-slider');
        slider?.addEventListener('input', (e) => {
            const previewStep = clampTimelineStep(Number(e.target.value));
            const stepBadge = container.querySelector('#timeline-step-badge');
            const timeBadge = container.querySelector('#timeline-time-badge');
            if (stepBadge) stepBadge.textContent = `${previewStep > 0 ? '+' : ''}${previewStep} step`;
            if (timeBadge) timeBadge.textContent = formatNavTimeText(computeTimelineTargetTime(previewStep), navTimeZoneMode);
        });

        slider?.addEventListener('change', (e) => {
            const nextStep = clampTimelineStep(Number(e.target.value));
            stopTimelinePlayback();
            moveTimelineToStep(nextStep);
        });
    }

    updateBottomTimelineUI();
}
