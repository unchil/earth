import { APP_CONFIG, FLOW_PRESETS, SCALAR_PRESETS  } from './app-config.js';
import { state } from './app-state.js';
import { formatLatLon, normalizeLon180, shiftTimeString } from './time-url-utils.js';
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
    FLOW_SLIDER_CONTROLS
} from './constants.js';

import { setAutoRotate } from './deck-controller.js';

let presetStatusTimerId = null;
let lastOnClearInspector = null;
let navTimeZoneMode = 'utc'; // 'utc' | 'local'
// --- 하단 중앙 타임라인 플레이어 상태 ---
const TIMELINE_MIN_STEP = -20;
const TIMELINE_MAX_STEP = 20;

const timelineState = {
    step: 0,              // 현재 슬라이더 스텝 (-16 ~ +16, 중앙: 0)
    lastValidStep: 0,     // 로드 실패 시 롤백할 마지막 정상 스텝
    isPlaying: false,     // 재생 여부
    timerId: null,        // setInterval 핸들
    isLoading: false,     // 중복 호출 방지 플래그
    playIntervalMs: 1200, // 재생 간격 (ms)
    lastOnSelectNav: null // 외부 핸들러 참조
};


const panelOpenState = {
    data: true,
    particle: true,
    legend: true
};

// --- 파티클 프리셋 쿠키 관리 ---
const PARTICLE_PRESET_COOKIE_NAME = 'earth_particle_presets';
const COOKIE_MAX_AGE_DAYS = 7;
let selectedParticlePresetName = '';

const INITIAL_FLOW_PRESETS = Object.fromEntries(
    Object.entries(FLOW_PRESETS).map(([flowKey, preset]) => [
        flowKey,
        {
            particleCount: preset.particleCount,
            trailSegments: preset.trailSegments,
            ...Object.fromEntries(
                FLOW_SLIDER_CONTROLS.map((ctrl) => [ctrl.key, preset[ctrl.key]])
            )
        }
    ])
);


/**
 * 프리셋 관련 상태 메시지를 표시하고 지정된 초(seconds) 뒤에 제거
 */
export function showPresetStatusNotice(message, seconds = 3, containerId = APP_CONFIG.controlsId) {
    if (presetStatusTimerId !== null) {
        clearTimeout(presetStatusTimerId);
        presetStatusTimerId = null;
    }

    state.statusMessage = message;
    renderStatusNotice(containerId);

    if (!message || !Number.isFinite(seconds) || seconds <= 0) return;

    const expectedMessage = message;
    presetStatusTimerId = setTimeout(() => {
        presetStatusTimerId = null;
        // 그 사이에 다른 메시지로 바뀌었으면 덮어쓰지 않음
        if (state.statusMessage === expectedMessage) {
            state.statusMessage = '';
            renderStatusNotice(containerId);
        }
    }, seconds * 1000);
}


function getDefaultParticlePreset(flowType = state.flowType) {
    const base = INITIAL_FLOW_PRESETS[flowType] || {};
    const snapshot = {
        particleCount: base.particleCount ?? 300000,
        trailSegments: base.trailSegments ?? 2
    };
    FLOW_SLIDER_CONTROLS.forEach((ctrl) => {
        snapshot[ctrl.key] = base[ctrl.key] ?? ctrl.min;
    });
    return snapshot;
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

function captureCurrentParticlePreset() {
    const current = FLOW_PRESETS[state.flowType] || {};
    const snapshot = {
        particleCount: current.particleCount ?? 300000,
        trailSegments: current.trailSegments ?? 2
    };
    FLOW_SLIDER_CONTROLS.forEach((ctrl) => {
        snapshot[ctrl.key] = current[ctrl.key] ?? ctrl.min;
    });
    return snapshot;
}

function applyParticlePreset(presetData, handlers) {
    if (!presetData) return;

    if (
        Number.isFinite(presetData.particleCount) &&
        typeof handlers.onSelectParticleCount === 'function'
    ) {
        handlers.onSelectParticleCount(presetData.particleCount);
    }

    if (
        Number.isFinite(presetData.trailSegments) &&
        typeof handlers.onSelectTrailSegments === 'function'
    ) {
        handlers.onSelectTrailSegments(presetData.trailSegments);
    }

    if (typeof handlers.onChangeFlowSlider === 'function') {
        FLOW_SLIDER_CONTROLS.forEach((ctrl) => {
            if (Number.isFinite(presetData[ctrl.key])) {
                handlers.onChangeFlowSlider(ctrl.key, presetData[ctrl.key]);
            }
        });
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

function applyPanelState(panelEl, toggleBtn, bodyEl, isOpen) {
    if (!panelEl || !toggleBtn || !bodyEl) return;

    toggleBtn.setAttribute('aria-expanded', String(isOpen));
    panelEl.classList.toggle('is-open', isOpen);
    panelEl.classList.toggle('is-collapsed', !isOpen);
    bodyEl.hidden = !isOpen;

    const iconEl = toggleBtn.querySelector('.ctrl-toggle-icon');
    if (iconEl) iconEl.textContent = isOpen ? '▾' : '▸';
}

function formatCompactCount(count) {
    if (!Number.isFinite(count)) return '';
    if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
    if (count >= 1_000) return `${Math.round(count / 1_000)}K`;
    return String(count);
}

function getDataPanelSummary() {
    const flowLabel = (FLOW_PRESETS[state.flowType]?.label || state.flowType || '').toUpperCase();
    const parts = [flowLabel];

    if (state.flowType === 'air' && state.airLevel) {
        parts.push(state.airLevel);
    }
    return parts.join(' · ');
}

function getParticlePanelSummary() {
    const preset = FLOW_PRESETS[state.flowType] || {};
    const count = preset.particleCount ?? 300000;
    const segments = preset.trailSegments ?? 2;
    return `${formatCompactCount(count)} · ${segments}seg`;
}

function getLegendPanelSummary() {

    return '';
}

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

/**
 * 프로그레스 바 HTML 생성 (renderStatusNotice 내부에서 사용)
 */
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
 * 기존 renderProgress 호출부 호환: renderStatusNotice로 위임
 */
export function renderProgress(containerId = APP_CONFIG.controlsId) {
    renderStatusNotice(containerId);
}

export function setProgress(token, patch) {
    if (token !== undefined && token !== state.sessionToken) return;
    state.progress = { ...state.progress, ...patch };
    renderStatusNotice();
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
        renderInspector(APP_CONFIG.inspectorId);
    });

    const sections = [flowSection];
    const allowedKeys = (FLOW_SCALAR_MAP[state.flowType] || ['off']).filter((k) => k !== 'off');
    if (state.overlayType && state.overlayType !== 'off' && allowedKeys.includes(state.overlayType)) {
        const scalarLegend = buildScalarLegendModel(state.overlayType, state.scalarUnitIndex);
        sections.push(renderLegendSection(scalarLegend, state.scalarUnitIndex, (nextIdx) => {
            state.scalarUnitIndex = nextIdx;
            renderCombinedLegend(containerId);
            renderInspector(APP_CONFIG.inspectorId);
        }));
    }

    const bodyHtml = sections.map((s) => s.html).join('<hr class="legend-divider" />');

    const legendSummaryText = getLegendPanelSummary();

    el.innerHTML = `
        ${buildPanelToggleHtml({
            key: 'legend',
            title: 'Legend',
            summaryText: legendSummaryText,
            bodyId: 'legend-panel-body',
            extraClass: 'legend-panel-toggle'
        })}
        <div id="legend-panel-body" class="legend-panel-body" ${panelOpenState.legend ? '' : 'hidden'}>
            ${bodyHtml}
        </div>
    `;
// blockEls 이벤트 바인딩 후:
    bindPanelToggle(el, {
        key: 'legend',
        panelSelector: null,
        toggleSelector: '.legend-panel-toggle',
        bodyId: 'legend-panel-body'
    });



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
            tooltip: state.refTime ? `current → ${state.refTime}` : 'current'
        }];
    }

    const stepHours = state.flowType === 'flux' ? 6 : 3;
    const anchor = getNavAnchorTime();
    const currentLabel = state.currentTime === 'current'
        ? (state.refTime ? `current → ${state.refTime}` : 'current')
        : `current → ${state.refTime}`;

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
        return formatNavTimeText(state.refTime, navTimeZoneMode);
    }
    return 'current';
}


/**
 * state.refTime 또는 state.currentTime 변경 후
 * 패널 전체 리렌더링 없이 시간 배지 텍스트들만 갱신
 */
export function updateActiveTimeUI(containerId = APP_CONFIG.controlsId) {
    const activeTimeText = getActiveTimeDisplayText();
    const tzLabel = navTimeZoneMode === 'local' ? 'Local' : 'UTC';

    // 1) 우측 상단 Data & Time 패널의 nav-tz-toggle 버튼 갱신
    const ctrlEl = document.getElementById(containerId);
    const tzBtn = ctrlEl?.querySelector('.nav-tz-toggle');
    if (tzBtn) {
        tzBtn.textContent = `${tzLabel}:${activeTimeText}`;
        tzBtn.setAttribute('data-tz-mode', navTimeZoneMode);
    }

    // 1) Current 버튼의 tooltip도 refTime 반영
    const currentBtn = ctrlEl?.querySelector('.nav-btn[data-nav-id="current"]');
    if (currentBtn && state.currentTime === 'current' && state.refTime) {
        currentBtn.setAttribute('data-tooltip', `Current (${state.refTime})`);
    }


    // 2) navButtons 재계산 후 기존 버튼 DOM 동기화
    const navButtons = getNavButtonsConfig();
    const btnMap = new Map(navButtons.map((b) => [b.id, b]));

    ctrlEl?.querySelectorAll('.nav-btn[data-nav-id]').forEach((btnEl) => {
        const navId = btnEl.getAttribute('data-nav-id');
        const cfg = btnMap.get(navId);
        if (!cfg) return;

        btnEl.setAttribute('data-offset-hours', String(cfg.offsetHours));
        btnEl.setAttribute('data-tooltip', cfg.tooltip);
        btnEl.setAttribute('aria-label', cfg.ariaLabel);

        const isActive =
            (cfg.id === 'current' && state.currentTime === 'current') ||
            (cfg.id !== 'current' &&
                state.currentTime !== 'current' &&
                cfg.tooltip.endsWith(state.currentTime));
        btnEl.classList.toggle('active', isActive);
    });




    // 3) Legend 패널 요약 배지 시간도 함께 동기화 (선택)
    const legendSummary = document.querySelector('#legend .ctrl-summary-badge');
    if (legendSummary) {
        legendSummary.textContent = getLegendPanelSummary();
    }

    // 4) 하단 중앙 타임라인 시간 배지 갱신
    updateBottomTimelineUI();
}


/**
 * 1) 데이터 / 시간 제어 패널 (우측 상단 #controls)
 */
export function renderDataControlPanel(handlers, containerId = APP_CONFIG.controlsId) {
    const {
        onSelectNav,
        onSelectFlow,
        onSelectHeight,
        onSelectOverlay
    } = handlers;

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

    const dataSummaryText = getDataPanelSummary();

    el.innerHTML = `
        <div class="ctrl-panel ctrl-panel-data ${panelOpenState.data ? 'is-open' : 'is-collapsed'}">
            ${buildPanelToggleHtml({
                key: 'data',
                title: 'Data & Time',
                summaryText: dataSummaryText,
                bodyId: 'data-panel-body'
            })}
            <div id="data-panel-body" class="ctrl-panel-body" ${panelOpenState.data ? '' : 'hidden'}>
                    ${navHtml}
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
        renderDataControlPanel(handlers, containerId);
    });

    el.querySelectorAll('.nav-btn[data-nav-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const navId = btn.getAttribute('data-nav-id');
            const offsetHours = Number(btn.getAttribute('data-offset-hours')) || 0;

            // 수동 nav 버튼 조작 시 재생 중지 및 슬라이더 스텝 동기화
            stopTimelinePlayback();
            syncTimelineStepFromNav(navId, offsetHours);

            handleNavRequest(onSelectNav, navId, offsetHours);
        });
    });

    // 하단 중앙 타임라인 UI도 함께 렌더링 및 핸들러 최신화
    renderBottomTimeline({ onSelectNav });



    el.querySelector('#flow-select')?.addEventListener('change', (e) => {
        const nextFlow = e.target.value;
        // 1) UI 상에서 current 버튼을 즉시 활성화
        state.currentTime = 'current';
        resetTimelineToCurrent();

        // 2) 재생 중이었다면 상태 연동 유지, 멈춰있었다면 정지 유지
        //    (만약 Flow 변경 시 무조건 멈추고 싶다면 stopTimelinePlayback(true) 호출)
        onSelectFlow(nextFlow);
    });



    el.querySelector('#air-height-select')?.addEventListener('change', (e) => onSelectHeight(e.target.value));
    el.querySelector('#scalar-select')?.addEventListener('change', (e) => onSelectOverlay(e.target.value));
}

/**
 * 타임라인을 current(step 0)로 초기화 (Flow 변경 시 호출)
 */
export function resetTimelineToCurrent() {
    timelineState.step = 0;
    timelineState.lastValidStep = 0;
    updateBottomTimelineUI();
}


function getSelectedParticlePresetName() {
    return selectedParticlePresetName;
}



function defaultPreset(handlers, containerId = 'particle-controls') {
    selectedParticlePresetName = '';
    const defaultPresetData = getDefaultParticlePreset(state.flowType);
    Object.assign(FLOW_PRESETS[state.flowType] || {}, defaultPresetData);

    if (handlers) {
        applyParticlePreset(defaultPresetData, handlers);
        renderParticleControlPanel(handlers, containerId);
    }

    showPresetStatusNotice('파티클 설정을 초기값으로 리셋했습니다.');
}


/**
 * 2) 파티클 렌더링 제어 패널 (우측 하단 #particle-controls)
 */

export function renderParticleControlPanel(handlers, containerId = 'particle-controls') {
    const {
        onSelectParticleCount,
        onSelectTrailSegments,
        onChangeFlowSlider
    } = handlers;

    const el = document.getElementById(containerId);
    if (!el) return;

    const currentPreset = FLOW_PRESETS[state.flowType] || {};
    const currentParticleCount = currentPreset.particleCount ?? 300000;
    const savedPresets = loadSavedParticlePresets();
    const presetNames = Object.keys(savedPresets);

    const presetManagerHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label" for="particle-preset-select">Presets</label>
                 ${ selectedParticlePresetName ? `<span class="nav-time-badge">${selectedParticlePresetName}</span>` : ''}
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
                <select id="particle-preset-select" class="ctrl-select" style="flex:1; min-width:0;">
                    <option value="">default</option>
                    ${presetNames.map((name) => `<option value="${name}">${name}</option>`).join('')}
                </select>
                <button
                    type="button"
                    id="btn-save-particle-preset"
                    class="nav-btn"
                    title="현재 설정을 쿠키에 저장"
                    style="padding: 0 10px; white-space: nowrap; font-size: 12px;"
                >Save</button>
                <button
                    type="button"
                    id="btn-delete-particle-preset"
                    class="nav-btn"
                    title="선택한 프리셋 삭제"
                    style="padding: 0 8px; white-space: nowrap; font-size: 12px;"
                >Del</button>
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

    const currentSegments = currentPreset.trailSegments ?? 2;
    const trailSegmentsHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label">Trail Segments</label>
                <span class="nav-time-badge">${currentSegments}</span>
            </div>
            <div class="nav-btn-group" role="group" aria-label="Trail Segments">
                ${TRAIL_SEGMENT_OPTIONS.map((opt) => {
        const isActive = currentSegments === opt.value ? 'active' : '';
        return `
                        <button
                            type="button"
                            class="nav-btn segment-btn ${isActive}"
                            data-segments="${opt.value}"
                        >${opt.label}</button>
                    `;
    }).join('')}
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
                <input
                    id="slider-${ctrl.key}"
                    class="ctrl-slider"
                    type="range"
                    data-key="${ctrl.key}"
                    min="${ctrl.min}"
                    max="${ctrl.max}"
                    step="${ctrl.step}"
                    value="${val}"
                />
            </div>
        `;
    }).join('');

    const particleSummaryText = getParticlePanelSummary();

    el.innerHTML = `
        <div class="ctrl-panel ctrl-panel-particle ${panelOpenState.particle ? 'is-open' : 'is-collapsed'}">
            ${buildPanelToggleHtml({
        key: 'particle',
        title: 'Particle Appearance',
        summaryText: particleSummaryText,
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

    // --- 프리셋 저장 / 로드 / 삭제 이벤트 바인딩 ---
    const presetSelect = el.querySelector('#particle-preset-select');
    const saveBtn = el.querySelector('#btn-save-particle-preset');
    const deleteBtn = el.querySelector('#btn-delete-particle-preset');

    // 드롭다운 선택 시 프리셋 즉시 적용
    presetSelect?.addEventListener('change', (e) => {
        const selectedName = e.target.value;

        // PRESET("") 선택 시 이름 및 설정값 초기화
        if (!selectedName) {
            defaultPreset(handlers, containerId);
            return;
        }

        const presets = loadSavedParticlePresets();
        const targetPreset = presets[selectedName];
        if (!targetPreset) return;

        selectedParticlePresetName = selectedName;

        applyParticlePreset(targetPreset, handlers);

        // UI(슬라이더, 버튼, 배지)도 즉시 최신 값으로 반영
        renderParticleControlPanel(handlers, containerId);
        const refreshedSelect = el.querySelector('#particle-preset-select');
        if (refreshedSelect) refreshedSelect.value = selectedName;

        showPresetStatusNotice(`프리셋 '${selectedName}' 적용 완료`);

    });

    // 현재 설정값 쿠키에 저장
    saveBtn?.addEventListener('click', () => {
        const defaultName = `${state.flowType}-${formatCompactCount(currentParticleCount)}`;
        const name = window.prompt('저장할 프리셋 이름을 입력하세요:', defaultName)?.trim();
        if (!name) return;

        const presets = loadSavedParticlePresets();
        presets[name] = captureCurrentParticlePreset();
        saveParticlePresetsToCookie(presets);

        renderParticleControlPanel(handlers, containerId);
        const refreshedSelect = el.querySelector('#particle-preset-select');
        if (refreshedSelect) refreshedSelect.value = name;

        showPresetStatusNotice(`프리셋 '${name}' 저장 완료`);
    });

    // 선택된 프리셋 삭제
    deleteBtn?.addEventListener('click', () => {
        const selectedName = presetSelect?.value;
        if (!selectedName) {
            showPresetStatusNotice( '삭제할 프리셋을 먼저 선택하세요.');
            return;
        }

        const presets = loadSavedParticlePresets();
        if (!(selectedName in presets)) return;

        delete presets[selectedName];
        saveParticlePresetsToCookie(presets);

        defaultPreset(handlers, containerId);

        renderParticleControlPanel(handlers, containerId);

        showPresetStatusNotice(`프리셋 '${selectedName}' 삭제 완료`);

        return;
    });

    el.querySelectorAll('.particle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextCount = Number(btn.getAttribute('data-count'));
            if (typeof onSelectParticleCount === 'function') {
                onSelectParticleCount(nextCount);
            }
        });
    });

    el.querySelectorAll('.segment-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextSeg = Number(btn.getAttribute('data-segments'));
            if (typeof onSelectTrailSegments === 'function') {
                onSelectTrailSegments(nextSeg);
            }
        });
    });

    el.querySelectorAll('.ctrl-slider').forEach((input) => {
        input.addEventListener('input', (e) => {
            const key = e.target.getAttribute('data-key');
            const val = Number(e.target.value);
            const meta = FLOW_SLIDER_CONTROLS.find((c) => c.key === key);
            const badgeEl = el.querySelector(`#val-${key}`);
            if (badgeEl && meta) badgeEl.textContent = meta.format(val);
            if (typeof onChangeFlowSlider === 'function') {
                onChangeFlowSlider(key, val);
            }
        });
    });
}

/*
export function renderParticleControlPanel(handlers, containerId = 'particle-controls') {
    const {
        onSelectParticleCount,
        onSelectTrailSegments,
        onChangeFlowSlider
    } = handlers;

    const el = document.getElementById(containerId);
    if (!el) return;

    const currentPreset = FLOW_PRESETS[state.flowType] || {};
    const currentParticleCount = currentPreset.particleCount ?? 300000;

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

    const currentSegments = currentPreset.trailSegments ?? 2;
    const trailSegmentsHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
                <label class="ctrl-label">Trail Segments</label>
                <span class="nav-time-badge">${currentSegments}</span>
            </div>
            <div class="nav-btn-group" role="group" aria-label="Trail Segments">
                ${TRAIL_SEGMENT_OPTIONS.map((opt) => {
        const isActive = currentSegments === opt.value ? 'active' : '';
        return `
                        <button
                            type="button"
                            class="nav-btn segment-btn ${isActive}"
                            data-segments="${opt.value}"
                        >${opt.label}</button>
                    `;
    }).join('')}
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
                <input
                    id="slider-${ctrl.key}"
                    class="ctrl-slider"
                    type="range"
                    data-key="${ctrl.key}"
                    min="${ctrl.min}"
                    max="${ctrl.max}"
                    step="${ctrl.step}"
                    value="${val}"
                />
            </div>
        `;
    }).join('');

    const particleSummaryText = getParticlePanelSummary();



    el.innerHTML = `
        <div class="ctrl-panel ctrl-panel-particle ${panelOpenState.particle ? 'is-open' : 'is-collapsed'}">
            ${buildPanelToggleHtml({
                key: 'particle',
                title: 'Particle Appearance',
                summaryText: particleSummaryText,
                bodyId: 'particle-panel-body'
            })}
            <div id="particle-panel-body" class="ctrl-panel-body" ${panelOpenState.particle ? '' : 'hidden'}>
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

    el.querySelectorAll('.particle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextCount = Number(btn.getAttribute('data-count'));
            if (typeof onSelectParticleCount === 'function') {
                onSelectParticleCount(nextCount);
            }
        });
    });

    el.querySelectorAll('.segment-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextSeg = Number(btn.getAttribute('data-segments'));
            if (typeof onSelectTrailSegments === 'function') {
                onSelectTrailSegments(nextSeg);
            }
        });
    });

    el.querySelectorAll('.ctrl-slider').forEach((input) => {
        input.addEventListener('input', (e) => {
            const key = e.target.getAttribute('data-key');
            const val = Number(e.target.value);
            const meta = FLOW_SLIDER_CONTROLS.find((c) => c.key === key);
            const badgeEl = el.querySelector(`#val-${key}`);
            if (badgeEl && meta) badgeEl.textContent = meta.format(val);
            if (typeof onChangeFlowSlider === 'function') {
                onChangeFlowSlider(key, val);
            }
        });
    });
}
*/



/**
 * 기존 호출부 호환용 래퍼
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
 * 상태 메시지 + 프로그레스 바 통합 렌더링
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
        const progressWrapper = document.createElement('div');
        progressWrapper.innerHTML = progressHtml;
        noticeArea.appendChild(progressWrapper.firstElementChild);
    }
}

/**
 * 화면 상단 중앙 자전/멈춤 토글 버튼 렌더링
 */
export function renderRotateToggle({ isRotating = false, onToggle } = {}) {
    let container = document.getElementById('rotate-toggle-hud');
    if (!container) {
        container = document.createElement('div');
        container.id = 'rotate-toggle-hud';
        // 기존 CSS 파일이 없어도 바로 동작하도록 기본 스타일 지정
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
        <button
            type="button"
            id="btn-rotate-toggle"
            class="ctrl-panel-header ${isRotating ? 'is-active' : ''}"
            aria-pressed="${isRotating}"
            style="
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 6px 16px;
                border-radius: 999px;
                border: 1px solid ${isRotating ? 'rgba(56, 189, 248, 0.7)' : 'rgba(255, 255, 255, 0.2)'};
                background: ${isRotating ? 'rgba(14, 165, 233, 0.25)' : 'rgba(15, 23, 42, 0.72)'};
                backdrop-filter: blur(8px);
                color: #f8fafc;
                font-size: 13px;
                font-weight: 600;
                cursor: pointer;
                transition: all 0.2s ease;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
            "
        >
            <span aria-hidden="true">${isRotating ? '▶':   '⏸'}</span>
            <span>${isRotating ? 'Rotation' :   'Stop' }</span>
        </button>
    `;

    const btn = container.querySelector('#btn-rotate-toggle');
    btn?.addEventListener('click', () => {
        if (typeof onToggle === 'function') {
            onToggle();
        }
    });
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
        el.innerHTML = `<div class="inspector-title">Earth's Environment</div><div class="inspector-empty">지구의 대기, 해양, 빙하를 모니터링 합니다.</div>`;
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







function getStepHoursForCurrentFlow() {
    return state.flowType === 'flux' ? 6 : 3;
}

function clampTimelineStep(step) {
    return Math.max(TIMELINE_MIN_STEP, Math.min(TIMELINE_MAX_STEP, step));
}

/**
 * 우측 패널의 nav 버튼 클릭 시 하단 슬라이더 위치 동기화
 */
function syncTimelineStepFromNav(navId, offsetHours) {
    const stepHours = getStepHoursForCurrentFlow();
    if (navId === 'current') {
        timelineState.step = 0;
        timelineState.lastValidStep = 0;
        return;
    }

    const deltaSteps = Math.round(offsetHours / stepHours);
    if (deltaSteps !== 0) {
        timelineState.step = clampTimelineStep(timelineState.step + deltaSteps);
    }
}

/**
 * 자동 재생 정지
 */
export function stopTimelinePlayback() {

    if( timelineState.step >= TIMELINE_MAX_STEP ){
        state.statusMessage = `최대 시점(+${TIMELINE_MAX_STEP} 스텝)에 도달했습니다.`;
        renderStatusNotice();
    }

    if (timelineState.timerId !== null) {
        clearInterval(timelineState.timerId);
        timelineState.timerId = null;
    }
    timelineState.isPlaying = false;
    updateBottomTimelineUI();
}

/**
 * 데이터 로드 실패 시 예외 처리 (재생 중단, 에러 표시, 슬라이더 롤백)
 */
function handleTimelineLoadError(err) {
    console.error('[Timeline] 데이터 로드 실패:', err);

    stopTimelinePlayback();

    // 직전 정상 위치로 롤백
    timelineState.step = timelineState.lastValidStep;
    updateBottomTimelineUI();

    const errMsg = err?.message ? `데이터 로드 실패: ${err.message}` : '데이터를 불러오지 못했습니다. 이전 시점으로 되돌립니다.';
    state.statusMessage = errMsg;
    state.progress = {
        ...state.progress,
        active: false,
        phase: 'error',
        label: 'Load Error',
        detail: errMsg
    };
    renderStatusNotice();
}

/**
 * onSelectNav 호출 래퍼 (동기/비동기 에러 및 중복 요청 방지)
 */
async function handleNavRequest(onSelectNav, navId, offsetHours, rollbackOnFail = true) {
    if (typeof onSelectNav !== 'function') return false;
    if (timelineState.isLoading) return false;

    const prevStep = timelineState.lastValidStep;
    timelineState.isLoading = true;

    try {
        const result = await onSelectNav(navId, offsetHours);

        // 상위 로더가 false를 반환하거나 error phase를 세팅한 경우도 실패로 간주
        if (result === false || state.progress?.phase === 'error') {
            throw new Error(state.statusMessage || '요청한 시간대의 데이터가 없습니다.');
        }

        timelineState.lastValidStep = timelineState.step;
        return true;
    } catch (err) {
        if (rollbackOnFail) {
            timelineState.lastValidStep = prevStep;
        }
        handleTimelineLoadError(err);
        return false;
    } finally {
        timelineState.isLoading = false;
        updateBottomTimelineUI();
    }
}

/**
 * 지정된 스텝 차이만큼 step-forward / step-back 연동 실행
 */
async function moveTimelineToStep(nextStep) {
    const clamped = clampTimelineStep(nextStep);
    const delta = clamped - timelineState.step;
    if (delta === 0) return;

    const stepHours = getStepHoursForCurrentFlow();
    const isForward = delta > 0;
    const navId = isForward ? 'step-forward' : 'step-back';
    const offsetHours = delta * stepHours;

    timelineState.step = clamped;
    updateBottomTimelineUI();

    const ok = await handleNavRequest(timelineState.lastOnSelectNav, navId, offsetHours, true);
    if (!ok) return;

    // 끝에 도달하면 자동 재생 종료
    if (timelineState.isPlaying && timelineState.step >= TIMELINE_MAX_STEP) {
        stopTimelinePlayback();
    }
}

/**
 * 플레이 / 멈춤 토글
 */
function toggleTimelinePlayback() {

    setAutoRotate(timelineState.isPlaying);

    if (timelineState.isPlaying ) {
        stopTimelinePlayback();
        return;
    }

    timelineState.isPlaying = true;
    updateBottomTimelineUI();

    timelineState.timerId = setInterval(() => {
        if (timelineState.isLoading) return;
        if (state.progress?.phase === 'error') {
            stopTimelinePlayback();
            return;
        }
        if (timelineState.step >= TIMELINE_MAX_STEP) {
            stopTimelinePlayback();
            return;
        }
        moveTimelineToStep(timelineState.step + 1);
    }, timelineState.playIntervalMs);
}

/**
 * 하단 타임라인 DOM 상태만 빠르게 갱신
 */
function updateBottomTimelineUI() {
    const container = document.getElementById('bottom-timeline-hud');
    if (!container) return;

    const playBtn = container.querySelector('#btn-timeline-play');
    const slider = container.querySelector('#timeline-step-slider');
    const stepBadge = container.querySelector('#timeline-step-badge');
    const timeBadge = container.querySelector('#timeline-time-badge');

    if (playBtn) {
        playBtn.setAttribute('aria-pressed', String(timelineState.isPlaying));
        playBtn.setAttribute('aria-label', timelineState.isPlaying ? 'Pause' : 'Play');
        playBtn.style.borderColor = timelineState.isPlaying ? 'rgba(56, 189, 248, 0.7)' : 'rgba(255, 255, 255, 0.22)';
        playBtn.style.background = timelineState.isPlaying ? 'rgba(14, 165, 233, 0.28)' : 'rgba(15, 23, 42, 0.78)';
        playBtn.innerHTML = `<span aria-hidden="true">${timelineState.isPlaying ? '⏸' : '▶'}</span>`;
    }

    if (slider) {
        slider.value = String(timelineState.step);
        slider.disabled = timelineState.isLoading;
    }

    if (stepBadge) {
        const sign = timelineState.step > 0 ? '+' : '';
        stepBadge.textContent = `${sign}${timelineState.step} step`;
    }

    if (timeBadge) {
        const tzLabel = navTimeZoneMode === 'local' ? 'Local' : 'UTC';
        const stepHours = getStepHoursForCurrentFlow();
        const anchor = state.refTime || getNavAnchorTime();
        const targetTime = timelineState.step === 0
            ? (state.refTime || anchor)
            : shiftTimeString(anchor, timelineState.step * stepHours);
        timeBadge.textContent = tzLabel + ":" + formatNavTimeText(targetTime, navTimeZoneMode);
    }
}

/**
 * 화면 하단 중앙 플레이 버튼 + 슬라이드바 (-16 ~ +16, 초기 중앙 0) 렌더링
 */
export function renderBottomTimeline({ onSelectNav, playIntervalMs } = {}) {
    if (typeof onSelectNav === 'function') {
        timelineState.lastOnSelectNav = onSelectNav;
    }
    if (Number.isFinite(playIntervalMs) && playIntervalMs >= 300) {
        timelineState.playIntervalMs = playIntervalMs;
    }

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
            <button
                type="button"
                id="btn-timeline-play"
                aria-pressed="false"
                aria-label="Play"
                style="
                    width: 34px;
                    height: 34px;
                    border-radius: 50%;
                    border: 1px solid rgba(255, 255, 255, 0.22);
                    background: rgba(15, 23, 42, 0.78);
                    color: #f8fafc;
                    font-size: 13px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    flex-shrink: 0;
                    transition: all 0.2s ease;
                "
            ><span aria-hidden="true">▶</span></button>
            <div style="display:flex; flex-direction:column; gap:4px; min-width:260px;">
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:#cbd5e1;">
                    <span id="timeline-time-badge">current</span>
                    <span id="timeline-step-badge">0 step</span>
                </div>
                <input
                    id="timeline-step-slider"
                    type="range"
                    min="${TIMELINE_MIN_STEP}"
                    max="${TIMELINE_MAX_STEP}"
                    step="1"
                    value="${timelineState.step}"
                    aria-label="Timeline step slider (-16 to +16)"
                    style="width:100%; cursor:pointer; accent-color:#38bdf8;"
                />
            </div>
        `;

        const playBtn = container.querySelector('#btn-timeline-play');
        const slider = container.querySelector('#timeline-step-slider');

        playBtn?.addEventListener('click', toggleTimelinePlayback);

        // 드래그 중에는 배지 미리보기만 갱신 (과도한 네트워크 요청 방지)
        slider?.addEventListener('input', (e) => {
            const previewStep = clampTimelineStep(Number(e.target.value));
            const stepHours = getStepHoursForCurrentFlow();
            const stepBadge = container.querySelector('#timeline-step-badge');
            const timeBadge = container.querySelector('#timeline-time-badge');

            if (stepBadge) {
                stepBadge.textContent = `${previewStep > 0 ? '+' : ''}${previewStep} step`;
            }
            if (timeBadge) {
                const anchor = state.refTime || getNavAnchorTime();
                const targetTime = previewStep === 0
                    ? (state.refTime || anchor)
                    : shiftTimeString(anchor, previewStep * stepHours);
                timeBadge.textContent = formatNavTimeText(targetTime, navTimeZoneMode);
            }
        });

        // 드래그 완료 시 실제 step-forward / step-back 요청 실행
        slider?.addEventListener('change', (e) => {
            const nextStep = clampTimelineStep(Number(e.target.value));
            stopTimelinePlayback();
            moveTimelineToStep(nextStep);
        });
    }

    updateBottomTimelineUI();
}
