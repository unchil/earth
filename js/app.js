import { Deck, _GlobeView as GlobeView, FlyToInterpolator } from '@deck.gl/core';
import { ScatterplotLayer } from '@deck.gl/layers';


import {
    FLOW_PRESETS,
    SCALAR_PRESETS,
    resolveFlowType,
    buildWindTexturePayload,
    buildScalarTexturePayload,
    buildLegendModel,
    buildScalarLegendModel,
    sampleFlowAtLonLat,
    sampleScalarAtLonLat
} from './flow-config.js';



import { ParticleTrailGlobeLayer } from './particle-trail-layer.js';
import { ScalarGlobeLayer } from './scalar-globe-layer.js';
import { baseLayers } from './base-layers.js';

// Flow가 'air'일 때 선택 가능한 기압면(Height) 레벨 목록
export const AIR_HEIGHT_LEVELS = [
    '1000hPa',
    '850hPa',
    '700hPa',
    '500hPa',
    '250hPa',
    '70hPa',
    '10hPa'
];

// 각 Flow별 하위 Scalar 오버레이 목록
export const FLOW_SCALAR_MAP = {
    air: [
        'off',
        'air_temperature',
        'air_relative_humidity'
    ],
    prog: [
        'off',
        'prog_sea_surface_temperature',
        'prog_sea_surface_salinity',
        'prog_baa'
    ],
    diag: [
        'off',
        'diag_sea_surface_elevation',
        'diag_surface_boundary_layer_thickness',
        'diag_ocean_mixed_layer_thickness'
    ],
    flux: [
        'off',
        'flux_siconc',
        'flux_sithick',
        'flux_slhtf',
        'flux_ishf'
    ]
};

export const APP_CONFIG = {
    containerId: 'map',
    legendId: 'legend',
    controlsId: 'controls',
    defaultFlowType: 'air',
    defaultOverlayType: 'off',
    defaultAirLevel: '1000hPa',
    defaultUnitIndex: 0,
    inspectorId: 'inspector',
    dataUrls: {
        air: 'http://192.168.55.6:7788/earth/env?time=current&mode=air&type=air_currents&surface=isobaric&level=1000hPa',
        prog: 'http://192.168.55.6:7788/earth/env?time=current&mode=prog&type=prog_currents&surface=surface&level=level',
        diag:'http://192.168.55.6:7788/earth/env?time=current&mode=diag&type=diag_currents&surface=surface&level=level',
        flux: 'http://192.168.55.6:7788/earth/env?time=current&mode=flux&type=flux_currents&surface=surface&level=level'
    },
    scalarDataUrls: {
        air_temperature: 'http://192.168.55.6:7788/earth/env?time=current&mode=air&type=air_temperature&surface=isobaric&level=1000hPa',
        air_relative_humidity: 'http://192.168.55.6:7788/earth/env?time=current&mode=air&type=relative_humidity&surface=isobaric&level=1000hPa',
        prog_sea_surface_temperature: 'http://192.168.55.6:7788/earth/env?time=current&mode=prog&type=prog_sea_surface_temperature&surface=surface&level=level',
        prog_sea_surface_salinity: 'http://192.168.55.6:7788/earth/env?time=current&mode=prog&type=prog_sea_surface_salinity&surface=surface&level=level',
        prog_baa: 'http://192.168.55.6:7788/earth/env?time=current&mode=prog&type=prog_baa&surface=surface&level=level',
        diag_sea_surface_elevation: 'http://192.168.55.6:7788/earth/env?time=current&mode=diag&type=diag_sea_surface_elevation&surface=surface&level=level',
        diag_surface_boundary_layer_thickness: 'http://192.168.55.6:7788/earth/env?time=current&mode=diag&type=diag_surface_boundary_layer_thickness&surface=surface&level=level',
        diag_ocean_mixed_layer_thickness: 'http://192.168.55.6:7788/earth/env?time=current&mode=diag&type=diag_ocean_mixed_layer_thickness&surface=surface&level=level',
        flux_siconc: 'http://192.168.55.6:7788/earth/env?time=current&mode=flux&type=flux_siconc&surface=surface&level=level',
        flux_sithick: 'http://192.168.55.6:7788/earth/env?time=current&mode=flux&type=flux_sithick&surface=surface&level=level',
        flux_slhtf: 'http://192.168.55.6:7788/earth/env?time=current&mode=flux&type=flux_slhtf&surface=surface&level=level',
        flux_ishf: 'http://192.168.55.6:7788/earth/env?time=current&mode=flux&type=flux_ishf&surface=surface&level=level'
    },
    globe: {
        id: 'globe',
        resolution: 2 // 기본값 5 -> 2로 상향 (곡면 정밀도 개선)
    },
    initialViewState: {
        longitude: 127.0,
        latitude: 37.5,
        zoom: 1.2,
        pitch: 0,
        bearing: 0
    },
    introZoom: {
        enabled: true,
        startZoom: 0.35,
        targetZoom: 2.2, // 현재 initialViewState.zoom(1.2)보다 살짝 더 고배율로 원하면 조정
        durationMs: 1800
    },
};



const state = {
    flowType: APP_CONFIG.defaultFlowType,
    overlayType: APP_CONFIG.defaultOverlayType,
    airLevel: APP_CONFIG.defaultAirLevel,
    flowUnitIndex: APP_CONFIG.defaultUnitIndex,
    scalarUnitIndex: APP_CONFIG.defaultUnitIndex,
    refTime: null,       // 서버 데이터에서 추출한 기준 ref_time (YYYYMMDDHH)
    currentTime: 'current', // 현재 선택된 요청 time ('current' 또는 'YYYYMMDDHH')
    windTextureData: null,
    scalarTextureData: null,
    clickedCoord: null,
    zoom: APP_CONFIG.initialViewState.zoom,
    rafId: null,
    sessionToken: 0,
    statusMessage: '',
    progress: {
        active: false,
        phase: 'idle',
        label: '',
        percent: 0,
        loadedBytes: 0,
        totalBytes: 0,
        detail: ''
    }
};

const CACHE_TTL_MS = 3 * 60 * 60 * 1000; // 3시간

// URL별 응답 캐시: url -> { expiresAt: number, data: unknown, byteLength: number }
const urlResponseCache = new Map();
// 동일 URL 동시 요청 병합: url -> Promise<{ data: unknown, byteLength: number }>
const inFlightUrlRequests = new Map();

function getCachedUrlEntry(url) {
    const entry = urlResponseCache.get(url);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
        urlResponseCache.delete(url);
        return null;
    }
    return entry;
}

function setCachedUrlEntry(url, data, byteLength = 0) {
    urlResponseCache.set(url, {
        data,
        byteLength,
        expiresAt: Date.now() + CACHE_TTL_MS
    });
}

// 2. Progress 오버레이 렌더링 (DOM이 없으면 자동 생성)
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

function setProgress(token, patch) {
    if (token !== undefined && token !== state.sessionToken) return;
    state.progress = { ...state.progress, ...patch };
    renderProgress();
}

async function fetchJsonWithProgress(url, token, label, rangeStart, rangeEnd) {
    const cached = getCachedUrlEntry(url);
    if (cached) {
        const remainMs = Math.max(0, cached.expiresAt - Date.now());
        const remainMin = Math.ceil(remainMs / 60000);
        setProgress(token, {
            active: true,
            phase: 'downloading',
            label,
            percent: rangeEnd,
            loadedBytes: cached.byteLength,
            totalBytes: cached.byteLength,
            detail: `캐시 사용 (만료까지 약 ${remainMin}분)`
        });
        return cached.data;
    }

    let pending = inFlightUrlRequests.get(url);
    if (!pending) {
        pending = (async () => {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            const totalBytes = Number(res.headers.get('content-length')) || 0;
            if (!res.body) {
                const gribJson = await res.json();
                setCachedUrlEntry(url, gribJson, totalBytes);
                return { data: gribJson, byteLength: totalBytes, totalBytes, fromCache: false };
            }

            const reader = res.body.getReader();
            const chunks = [];
            let loadedBytes = 0;
            let unknownChunkCount = 0;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                chunks.push(value);
                loadedBytes += value.byteLength;

                // 현재 활성 세션이 이 URL을 기다리는 중일 때만 HUD 갱신
                if (token === state.sessionToken) {
                    const ratio = totalBytes > 0
                        ? Math.min(1, loadedBytes / totalBytes)
                        : 1 - Math.exp(-(++unknownChunkCount) / 25);

                    setProgress(token, {
                        active: true,
                        phase: 'downloading',
                        label,
                        percent: rangeStart + (rangeEnd - rangeStart) * ratio,
                        loadedBytes,
                        totalBytes,
                        detail: '데이터 다운로드 중'
                    });
                }
            }

            const merged = new Uint8Array(loadedBytes);
            let offset = 0;
            for (const chunk of chunks) {
                merged.set(chunk, offset);
                offset += chunk.byteLength;
            }
            const gribJson = JSON.parse(new TextDecoder().decode(merged));
            setCachedUrlEntry(url, gribJson, loadedBytes);
            return { data: gribJson, byteLength: loadedBytes, totalBytes, fromCache: false };
        })();

        inFlightUrlRequests.set(url, pending);
        pending.finally(() => {
            if (inFlightUrlRequests.get(url) === pending) {
                inFlightUrlRequests.delete(url);
            }
        });
    } else {
        setProgress(token, {
            active: true,
            phase: 'downloading',
            label,
            percent: Math.max(state.progress.percent, rangeStart + 5),
            detail: '진행 중인 동일 요청 공유 중'
        });
    }

    const result = await pending;
    return result?.data ?? null;
}


/**
 * 현재 줌 레벨에 따라 스칼라 구면 격자(위·경도 간격) 해상도를 결정합니다.
 */
function getScalarGridStep(zoom) {
    if (zoom >= 6) return 0.25;
    if (zoom >= 4) return 0.5;
    if (zoom >= 2.5) return 1.0;
    return 2.0;
}

/**
 * URL의 level 파라미터를 지정한 level 값으로 변경합니다.
 */
export function buildUrlWithLevel(rawUrl, level) {
    if (!rawUrl || !level) return rawUrl;
    try {
        const parsed = new URL(rawUrl, window.location.origin);
        parsed.searchParams.set('level', level);
        return parsed.toString();
    } catch {
        if (/([?&])level=[^&]*/i.test(rawUrl)) {
            return rawUrl.replace(/([?&])level=[^&]*/i, `$1level=${encodeURIComponent(level)}`);
        }
        const sep = rawUrl.includes('?') ? '&' : '?';
        return `${rawUrl}${sep}level=${encodeURIComponent(level)}`;
    }
}


/**
 * 다양한 형태의 ref_time(ISO 문자열, YYYYMMDDHH, Date 등)을 Date(UTC)로 파싱합니다.
 */
function parseRefTimeToDate(raw) {
    if (!raw) return null;
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;

    const str = String(raw).trim();
    // YYYYMMDDHH 형식
    const mCompact = str.match(/^(\d{4})(\d{2})(\d{2})(\d{2})$/);
    if (mCompact) {
        const [, y, mo, d, h] = mCompact;
        return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), 0, 0));
    }

    // ISO 또는 일반 날짜 문자열
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    return null;
}

/**
 * Date(UTC)를 'YYYYMMDDHH' 문자열로 변환합니다.
 */
function formatDateToYYYYMMDDHH(date) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    const h = String(date.getUTCHours()).padStart(2, '0');
    return `${y}${m}${d}${h}`;
}

/**
 * 기준 시간 문자열(YYYYMMDDHH)에서 offsetHours 만큼 더한 'YYYYMMDDHH' 반환
 */
function shiftTimeString(baseTimeStr, offsetHours) {
    const baseDate = parseRefTimeToDate(baseTimeStr) || new Date();
    const shifted = new Date(baseDate.getTime() + offsetHours * 3600 * 1000);
    return formatDateToYYYYMMDDHH(shifted);
}

/**
 * GRIB JSON 응답에서 ref_time을 추출합니다.
 */
function extractRefTimeFromJson(gribJson) {
    if (!gribJson) return null;
    const item = Array.isArray(gribJson) ? gribJson[0] : gribJson;
    const candidate =
        item?.header?.refTime ??
        item?.header?.ref_time ??
        item?.refTime ??
        item?.ref_time ??
        null;
    const dt = parseRefTimeToDate(candidate);
    return dt ? formatDateToYYYYMMDDHH(dt) : null;
}

/**
 * URL의 time 파라미터를 지정한 값('current' 또는 'YYYYMMDDHH')으로 변경합니다.
 */
export function buildUrlWithTime(rawUrl, timeValue = 'current') {
    if (!rawUrl || !timeValue) return rawUrl;
    try {
        const parsed = new URL(rawUrl, window.location.origin);
        parsed.searchParams.set('time', timeValue);
        return parsed.toString();
    } catch {
        if (/([?&])time=[^&]*/i.test(rawUrl)) {
            return rawUrl.replace(/([?&])time=[^&]*/i, `$1time=${encodeURIComponent(timeValue)}`);
        }
        const sep = rawUrl.includes('?') ? '&' : '?';
        return `${rawUrl}${sep}time=${encodeURIComponent(timeValue)}`;
    }
}



/**
 * Nav 계산용 현재 기준 시각('YYYYMMDDHH')을 반환합니다.
 * - 이미 이동한 상태(YYYYMMDDHH)면 그 값을 누적 기준으로 사용
 * - 'current' 상태면 서버에서 받은 refTime(없으면 현재 UTC)을 사용
 */
function getNavAnchorTime() {
    if (state.currentTime && /^\d{10}$/.test(state.currentTime)) {
        return state.currentTime;
    }
    return state.refTime || formatDateToYYYYMMDDHH(new Date());
}

function getNavButtonsConfig() {
    const isProgBaa = state.flowType === 'prog' && state.overlayType === 'prog_baa';
    if (isProgBaa) {
        return [
            {
                id: 'current',
                icon: '⟳',
                ariaLabel: 'Current',
                offsetHours: 0,
                tooltip: state.refTime ? `Current (ref: ${state.refTime})` : 'Current'
            }
        ];
    }

    const stepHours = state.flowType === 'flux' ? 6 : 3;
    const anchor = getNavAnchorTime();
    const currentLabel =
        state.currentTime === 'current'
            ? (state.refTime ? `Current (${state.refTime})` : 'Current')
            : `Reset to Current (${state.currentTime} → current)`;

    return [
        {
            id: 'backward',
            icon: '⏮',
            ariaLabel: 'Backward (-1 day)',
            offsetHours: -24,
            tooltip: `-1 day → ${shiftTimeString(anchor, -24)}`
        },
        {
            id: 'step-back',
            icon: '◀',
            ariaLabel: `Step Back (-${stepHours} hour)`,
            offsetHours: -stepHours,
            tooltip: `-${stepHours} hour → ${shiftTimeString(anchor, -stepHours)}`
        },
        {
            id: 'current',
            icon: '●',
            ariaLabel: 'Current',
            offsetHours: 0,
            tooltip: currentLabel
        },
        {
            id: 'step-forward',
            icon: '▶',
            ariaLabel: `Step Forward (+${stepHours} hour)`,
            offsetHours: stepHours,
            tooltip: `+${stepHours} hour → ${shiftTimeString(anchor, stepHours)}`
        },
        {
            id: 'forward',
            icon: '⏭',
            ariaLabel: 'Forward (+1 day)',
            offsetHours: 24,
            tooltip: `+1 day → ${shiftTimeString(anchor, 24)}`
        }
    ];
}




function getEffectiveFlowUrl(flowType) {
    let url = APP_CONFIG.dataUrls[flowType] || APP_CONFIG.dataUrls.prog;
    if (flowType === 'air') {
        url = buildUrlWithLevel(url, state.airLevel);
    }
    return buildUrlWithTime(url, state.currentTime || 'current');
}

function getEffectiveScalarUrl(overlayType) {
    let url = APP_CONFIG.scalarDataUrls[overlayType];
    if (!url) return null;
    const isAirScalar = (FLOW_SCALAR_MAP.air || []).includes(overlayType) && overlayType !== 'off';
    if (isAirScalar) {
        url = buildUrlWithLevel(url, state.airLevel);
    }
    return buildUrlWithTime(url, state.currentTime || 'current');
}







export function getAllowedScalarsForFlow(flowType = state.flowType) {
    const allowedKeys = FLOW_SCALAR_MAP[flowType] || ['off'];
    return allowedKeys
        .map((key) => [key, SCALAR_PRESETS[key]])
        .filter(([, preset]) => Boolean(preset));
}

function renderLegendSection(legend, unitIndex, onSelectUnit) {
    const unitButtons = legend.units
        .map(
            (u, idx) => `
            <button type="button" data-unit-idx="${idx}" class="unit-btn ${idx === unitIndex ? 'active' : ''}">
                ${u.label || 'ratio'}
            </button>`
        )
        .join('');

    const tickItems = legend.ticks
        .map(
            (t) => `
            <div class="tick-item" style="left:${t.percent}%;">
                <span class="tick-dot" style="background:${t.hex};"></span>
                <span class="tick-label">${t.value}</span>
            </div>`
        )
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
                btn.addEventListener('click', () => {
                    onSelectUnit(Number(btn.getAttribute('data-unit-idx')) || 0);
                });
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
        const scalarSection = renderLegendSection(scalarLegend, state.scalarUnitIndex, (nextIdx) => {
            state.scalarUnitIndex = nextIdx;
            renderCombinedLegend(containerId);
            renderInspector();
        });
        sections.push(scalarSection);
    }

    const noticeHtml = state.statusMessage
        ? `<div class="status-note">${state.statusMessage}</div>`
        : '';

    el.innerHTML = noticeHtml + sections.map((s) => s.html).join('<hr class="legend-divider" />');

    const blockEls = el.querySelectorAll('.legend-block');
    sections.forEach((s, i) => {
        if (blockEls[i]) s.bindEvents(blockEls[i]);
    });
}

function getActiveTimeDisplayText() {
    if (state.currentTime && /^\d{10}$/.test(state.currentTime)) {
        return state.currentTime;
    }
    return state.refTime ? `${state.refTime} (current)` : 'current';
}

function renderControlPanel(handlers, containerId = APP_CONFIG.controlsId) {
    const { onSelectNav, onSelectFlow, onSelectHeight, onSelectOverlay } = handlers;
    const el = document.getElementById(containerId);
    if (!el) return;

    const navButtons = getNavButtonsConfig();
    const activeTimeText = getActiveTimeDisplayText();
    const navHtml = `
        <div class="ctrl-group">
            <div class="ctrl-label-row">
               <label class="ctrl-label">Nav</label> 
               <span class="nav-time-badge" title="현재 선택된 데이터 시각 (UTC)">${activeTimeText}</span>
            </div>
            <div class="nav-btn-group" role="group" aria-label="Time Navigation">
                ${navButtons
        .map((btn) => {
            const isActive =
                (btn.id === 'current' && state.currentTime === 'current') ||
                (btn.id !== 'current' && state.currentTime !== 'current' && btn.tooltip.endsWith(state.currentTime))
                    ? 'active'
                    : '';
            return `
                        <button
                            type="button"
                            class="nav-btn ${isActive}"
                            data-nav-id="${btn.id}"
                            data-offset-hours="${btn.offsetHours}"
                            data-tooltip="${btn.tooltip}"
                            aria-label="${btn.ariaLabel}"
                        >
                            ${btn.icon}
                        </button>`;
        })
        .join('')}
            </div>
        </div>
    `;

    const flowKeys = Object.keys(FLOW_PRESETS);
    const flowOptions = flowKeys
        .map((key) => {
            const p = FLOW_PRESETS[key];
            const selected = state.flowType === key ? 'selected' : '';
            return `<option value="${key}" ${selected}>${p.label || key}</option>`;
        })
        .join('');

    const heightGroupHtml = state.flowType === 'air'
        ? `
        <div class="ctrl-group">
            <label class="ctrl-label" for="air-height-select">Height (Isobaric Level)</label>
            <select id="air-height-select" class="ctrl-select">
                ${AIR_HEIGHT_LEVELS.map(
            (lvl) => `<option value="${lvl}" ${state.airLevel === lvl ? 'selected' : ''}>${lvl}</option>`
        ).join('')}
            </select>
        </div>
        `
        : '';

    const allowedScalars = getAllowedScalarsForFlow(state.flowType);
    const scalarOptions = allowedScalars
        .map(([key, p]) => {
            const selected = state.overlayType === key ? 'selected' : '';
            return `<option value="${key}" ${selected}>${p.label || key}</option>`;
        })
        .join('');

    const currentFlowLabel = FLOW_PRESETS[state.flowType]?.label || state.flowType;

    el.innerHTML = `
        ${navHtml}
        <div class="ctrl-group">
            <label class="ctrl-label" for="flow-select">Flow</label>
            <select id="flow-select" class="ctrl-select">
                ${flowOptions}
            </select>
        </div>
        ${heightGroupHtml}
        <div class="ctrl-group">
            <label class="ctrl-label" for="scalar-select">Scalar (${currentFlowLabel})</label>
            <select id="scalar-select" class="ctrl-select">
                ${scalarOptions}
            </select>
        </div>
    `;



    el.querySelectorAll('.nav-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const navId = btn.getAttribute('data-nav-id');
            const offsetHours = Number(btn.getAttribute('data-offset-hours')) || 0;
            onSelectNav(navId, offsetHours);
        });
    });



    const flowSelect = el.querySelector('#flow-select');
    if (flowSelect) {
        flowSelect.addEventListener('change', (e) => {
            onSelectFlow(e.target.value);
        });
    }

    const heightSelect = el.querySelector('#air-height-select');
    if (heightSelect) {
        heightSelect.addEventListener('change', (e) => {
            onSelectHeight(e.target.value);
        });
    }

    const scalarSelect = el.querySelector('#scalar-select');
    if (scalarSelect) {
        scalarSelect.addEventListener('change', (e) => {
            onSelectOverlay(e.target.value);
        });
    }
}


/*
function getControlHandlers(deckInstance) {
    return {
        onSelectFlow: (f) => switchFlowType(deckInstance, f),
        onSelectHeight: (h) => switchAirHeightLevel(deckInstance, h),
        onSelectOverlay: (o) => switchScalarOverlay(deckInstance, o)
    };
}

 */

function getControlHandlers(deckInstance) {
    return {
        onSelectNav: (navId, offsetHours) => switchTimeNav(deckInstance, navId, offsetHours),
        onSelectFlow: (f) => switchFlowType(deckInstance, f),
        onSelectHeight: (h) => switchAirHeightLevel(deckInstance, h),
        onSelectOverlay: (o) => switchScalarOverlay(deckInstance, o)
    };
}


export async function switchTimeNav(deckInstance, navId, offsetHours) {
    const isProgBaa = state.flowType === 'prog' && state.overlayType === 'prog_baa';

    if (isProgBaa || navId === 'current' || offsetHours === 0) {
        state.currentTime = 'current';
    } else {
        const anchor = getNavAnchorTime();
        state.currentTime = shiftTimeString(anchor, offsetHours);
    }

    const token = ++state.sessionToken;
    state.statusMessage = '';

    const handlers = getControlHandlers(deckInstance);
    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();

    const allowedForFlow = FLOW_SCALAR_MAP[state.flowType] || ['off'];
    const hasScalar = state.overlayType !== 'off' && allowedForFlow.includes(state.overlayType);
    const flowLabel = `${FLOW_PRESETS[state.flowType]?.label || state.flowType} Flow`;
    const scalarLabel = hasScalar
        ? `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar`
        : '';

    await fetchFlowData(state.flowType, token, hasScalar ? [2, 55] : [2, 85]);
    if (token !== state.sessionToken) return;

    if (hasScalar) {
        await fetchScalarData(state.overlayType, token, [55, 88]);
        if (token !== state.sessionToken) return;
    }

    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);

    const finalLabel = hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel;
    await finalizeRender(deckInstance, token, finalLabel);
}





function startAnimationLoop(deckInstance, token) {
    if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
    }

    const startTime = performance.now();

    function renderFrame(now) {
        if (token !== state.sessionToken) return;

        const elapsedSec = (now - startTime) * 0.001;
        const flowType = state.flowType;
        const preset = FLOW_PRESETS[flowType];
        const layers = [...baseLayers];
        const allowedKeys = FLOW_SCALAR_MAP[flowType] || ['off'];

        if (
            state.overlayType !== 'off' &&
            allowedKeys.includes(state.overlayType) &&
            state.scalarTextureData
        ) {
            const gridStep = getScalarGridStep(state.zoom);
            layers.push(
                new ScalarGlobeLayer({
                    id: `scalar-${state.overlayType}-${flowType === 'air' ? state.airLevel : 'surface'}-layer`,
                    overlayType: state.overlayType,
                    scalarTextureData: state.scalarTextureData,
                    lonStep: gridStep,
                    latStep: gridStep
                })
            );
        }

        if (state.windTextureData) {
            layers.push(
                new ParticleTrailGlobeLayer({
                    id: `${preset.typeId}-${flowType === 'air' ? state.airLevel : 'surface'}-particle-trail-layer`,
                    flowType,
                    windTextureData: state.windTextureData,
                    particleCount: preset.particleCount,
                    trailSegments: preset.trailSegments,
                    time: elapsedSec,
                    speedFactor: preset.speedFactor,
                    trailStep: preset.trailStep,
                    cycleDuration: preset.cycleDuration,
                    trailWidth: preset.trailWidth,
                    opacity: preset.opacity,
                    speedThresholds: preset.speedThresholds,
                    alphaRange: preset.alphaRange,
                    minDiscardAlpha: preset.minDiscardAlpha
                })
            );
        }


        layers.push(...buildClickMarkerLayers(state.clickedCoord));


        deckInstance.setProps({ layers });
        state.rafId = requestAnimationFrame(renderFrame);
    }

    state.rafId = requestAnimationFrame(renderFrame);
}

async function fetchFlowData(flowType, token, range = [0, 100]) {
    const url = getEffectiveFlowUrl(flowType);
    const label = `${FLOW_PRESETS[flowType]?.label || flowType} Flow`;

    try {
        setProgress(token, { active: true, phase: 'downloading', label, percent: range[0], detail: '연결 중' });
        const gribJson = await fetchJsonWithProgress(url, token, label, range[0], range[1]);
        if (!gribJson || token !== state.sessionToken) return;


        const extractedRef = extractRefTimeFromJson(gribJson);
        if (extractedRef && state.currentTime === 'current') {
            state.refTime = extractedRef;
        }



       // setProgress(token, { active: true, phase: 'building', label, percent: range[1] + 5, detail: '텍스처 생성 중' });
        const resolved = resolveFlowType(url, gribJson, flowType);
        state.flowType = resolved;
        state.windTextureData = buildWindTexturePayload(gribJson, resolved);
    } catch (err) {
        if (token !== state.sessionToken) return;
        console.warn(`유동 데이터(${url}) 로드 실패:`, err);
        state.statusMessage = `${FLOW_PRESETS[flowType].label} 데이터(${url})를 불러오지 못해 프리셋 범례만 표시 중입니다.`;
        setProgress(token, { active: false, phase: 'error', label, percent: 100, detail: err.message });
    }
}


async function fetchScalarData(overlayType, token, range = [0, 100]) {
    if (!overlayType || overlayType === 'off') {
        state.scalarTextureData = null;
        return;
    }

    const url = getEffectiveScalarUrl(overlayType);
    const label = `${SCALAR_PRESETS[overlayType]?.label || overlayType} Scalar`;

    try {
        setProgress(token, {
            active: true,
            phase: 'downloading',
            label,
            percent: range[0],
            loadedBytes: 0,
            totalBytes: 0,
            detail: '스칼라 연결 중'
        });

        const gribJson = await fetchJsonWithProgress(url, token, label, range[0], range[1]);
        if (!gribJson || token !== state.sessionToken) return;


        const extractedRef = extractRefTimeFromJson(gribJson);
        if (extractedRef && state.currentTime === 'current') {
            state.refTime = extractedRef;
        }


        setProgress(token, {
            active: true,
            phase: 'building',
            label,
            percent: Math.min(95, range[1] + 10),
            detail: '스칼라 텍스처 생성 중'
        });

        state.scalarTextureData = buildScalarTexturePayload(gribJson, overlayType);
    } catch (err) {
        if (token !== state.sessionToken) return;
        console.warn(`스칼라 데이터(${url}) 로드 실패:`, err);
        state.scalarTextureData = null;
        state.statusMessage = `${SCALAR_PRESETS[overlayType].label} 데이터(${url})를 불러오지 못해 범례만 표시합니다.`;
        setProgress(token, {
            active: false,
            phase: 'error',
            label,
            percent: 100,
            detail: err.message
        });
    }
}

async function finalizeRender(deckInstance, token, label) {
    setProgress(token, {
        active: true,
        phase: 'rendering',
        label,
        percent: 98,
        detail: '구면 레이어 렌더링 중'
    });

    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (token !== state.sessionToken) return;

    setProgress(token, {
        active: true,
        phase: 'done',
        label,
        percent: 100,
        detail: '렌더링 완료'
    });

    window.setTimeout(() => {
        if (token === state.sessionToken && state.progress.phase === 'done') {
            setProgress(token, { active: false, phase: 'idle', percent: 0, detail: '' });
        }
    }, 500);
}


export async function switchFlowType(deckInstance, nextFlowType) {
    const token = ++state.sessionToken;
    state.flowType = nextFlowType;
    state.flowUnitIndex = 0;
    state.statusMessage = '';

    const allowedForFlow = FLOW_SCALAR_MAP[nextFlowType] || ['off'];
    if (!allowedForFlow.includes(state.overlayType)) {
        state.overlayType = 'off';
        state.scalarTextureData = null;
        state.scalarUnitIndex = 0;
    }

    const handlers = getControlHandlers(deckInstance);
    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();

    const hasScalar = state.overlayType !== 'off' && allowedForFlow.includes(state.overlayType);
    const flowLabel = `${FLOW_PRESETS[nextFlowType]?.label || nextFlowType} Flow`;
    const scalarLabel = hasScalar
        ? `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar`
        : '';

    await fetchFlowData(nextFlowType, token, hasScalar ? [2, 55] : [2, 85]);
    if (token !== state.sessionToken) return;

    if (hasScalar) {
        await fetchScalarData(state.overlayType, token, [55, 88]);
        if (token !== state.sessionToken) return;
    }

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);

    const finalLabel = hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel;
    await finalizeRender(deckInstance, token, finalLabel);

}


export async function switchAirHeightLevel(deckInstance, nextLevel) {
    if (!AIR_HEIGHT_LEVELS.includes(nextLevel)) return;

    const token = ++state.sessionToken;
    state.airLevel = nextLevel;
    state.statusMessage = '';

    const handlers = getControlHandlers(deckInstance);
    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();

    const allowedAirScalars = (FLOW_SCALAR_MAP.air || []).filter((k) => k !== 'off');
    const hasScalar = state.overlayType !== 'off' && allowedAirScalars.includes(state.overlayType);
    const flowLabel = `${FLOW_PRESETS.air?.label || 'air'} (${nextLevel}) Flow`;
    const scalarLabel = hasScalar
        ? `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar`
        : '';

    await fetchFlowData('air', token, hasScalar ? [2, 55] : [2, 85]);
    if (token !== state.sessionToken) return;

    if (hasScalar) {
        await fetchScalarData(state.overlayType, token, [55, 88]);
        if (token !== state.sessionToken) return;
    }

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);

    const finalLabel = hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel;
    await finalizeRender(deckInstance, token, finalLabel);
}

/*
export async function switchScalarOverlay(deckInstance, nextOverlayType) {
    const allowedForFlow = FLOW_SCALAR_MAP[state.flowType] || ['off'];
    const targetOverlay = allowedForFlow.includes(nextOverlayType) ? nextOverlayType : 'off';

    const token = ++state.sessionToken;
    state.overlayType = targetOverlay;
    state.scalarUnitIndex = 0;
    state.statusMessage = '';

    const handlers = getControlHandlers(deckInstance);
    renderControlPanel(handlers);
    renderInspector();

    if (targetOverlay === 'off') {
        state.scalarTextureData = null;
        setProgress(token, { active: false, phase: 'idle', percent: 0, detail: '' });
        renderCombinedLegend();
        startAnimationLoop(deckInstance, token);
        return;
    }

    const finalLabel = `${SCALAR_PRESETS[targetOverlay]?.label || targetOverlay} Scalar`;
    await fetchScalarData(targetOverlay, token, [2, 82]);
    if (token !== state.sessionToken) return;

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);

    // 여기서 1회 호출: 첫 프레임 렌더 완료 확인 후 100% -> 자동 숨김
    await finalizeRender(deckInstance, token, finalLabel);

}
*/

export async function switchScalarOverlay(deckInstance, nextOverlayType) {
    const allowedForFlow = FLOW_SCALAR_MAP[state.flowType] || ['off'];
    const targetOverlay = allowedForFlow.includes(nextOverlayType) ? nextOverlayType : 'off';

    const token = ++state.sessionToken;
    state.overlayType = targetOverlay;
    state.scalarUnitIndex = 0;
    state.statusMessage = '';

    // FLOW가 'prog'이고 SCALAR로 'prog_baa'를 선택했을 때 currentTime이 'current'가 아니면 리셋
    const isProgBaa = state.flowType === 'prog' && targetOverlay === 'prog_baa';
    const shouldResetTimeToCurrent = isProgBaa && state.currentTime !== 'current';
    if (shouldResetTimeToCurrent) {
        state.currentTime = 'current';
    }

    const handlers = getControlHandlers(deckInstance);
    renderControlPanel(handlers);
    renderInspector();

    if (targetOverlay === 'off') {
        state.scalarTextureData = null;
        setProgress(token, { active: false, phase: 'idle', percent: 0, detail: '' });
        renderCombinedLegend();
        startAnimationLoop(deckInstance, token);
        return;
    }

    // 시간이 'current'로 리셋된 경우, Flow(prog_currents)도 'current' 기준으로 다시 동기화
    if (shouldResetTimeToCurrent) {
        await fetchFlowData(state.flowType, token, [2, 50]);
        if (token !== state.sessionToken) return;

        await fetchScalarData(targetOverlay, token, [50, 88]);
        if (token !== state.sessionToken) return;
    } else {
        await fetchScalarData(targetOverlay, token, [2, 82]);
        if (token !== state.sessionToken) return;
    }

    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);

    const flowLabel = `${FLOW_PRESETS[state.flowType]?.label || state.flowType} Flow`;
    const scalarLabel = `${SCALAR_PRESETS[targetOverlay]?.label || targetOverlay} Scalar`;
    const finalLabel = shouldResetTimeToCurrent ? `${flowLabel} + ${scalarLabel}` : scalarLabel;

    await finalizeRender(deckInstance, token, finalLabel);
}


function normalizeLon180(lon) {
    return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function formatLatLon(lon, lat) {
    const lon180 = normalizeLon180(lon);
    const ns = lat >= 0 ? 'N' : 'S';
    const ew = lon180 >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(2)}° ${ns}, ${Math.abs(lon180).toFixed(2)}° ${ew}`;
}

export function renderInspector(containerId = APP_CONFIG.inspectorId) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!state.clickedCoord) {
        el.innerHTML = `
            <div class="inspector-title">Point Inspector</div>
            <div class="inspector-empty">지구 맵의 지점을 클릭하면 위·경도와 활성 레이어 값을 표시합니다.</div>
        `;
        return;
    }

    const { lon, lat } = state.clickedCoord;
    const blocks = [];

    const allowedKeys = (FLOW_SCALAR_MAP[state.flowType] || ['off']).filter((k) => k !== 'off');
    const hasActiveScalar =
        state.overlayType !== 'off' &&
        allowedKeys.includes(state.overlayType) &&
        Boolean(state.scalarTextureData);

    if (state.windTextureData) {
        const flowSample = sampleFlowAtLonLat(
            state.windTextureData,
            state.flowType,
            lon,
            lat,
            state.flowUnitIndex
        );
        if (flowSample) {
            const unitChips = flowSample.conversions
                .map((c) => `<span class="unit-chip">${c.formatted}</span>`)
                .join('');
            blocks.push(`
                <div class="inspector-section">
                    <div class="inspector-sec-head">
                        <span>FLOW · ${flowSample.label}</span>
                        <span class="inspector-code">${flowSample.typeId}</span>
                    </div>
                    <div class="inspector-main-val">${flowSample.primary.formatted}</div>
                    <div class="inspector-sub">U: ${flowSample.u.toFixed(2)} m/s · V: ${flowSample.v.toFixed(2)} m/s</div>
                    <div class="unit-chips">${unitChips}</div>
                </div>
            `);
        }
    }

    if (hasActiveScalar) {
        const scalarSample = sampleScalarAtLonLat(
            state.scalarTextureData,
            state.overlayType,
            lon,
            lat,
            state.scalarUnitIndex
        );
        if (scalarSample) {
            const unitChips = scalarSample.conversions
                .map((c) => `<span class="unit-chip">${c.formatted}</span>`)
                .join('');
            blocks.push(`
                <div class="inspector-section">
                    <div class="inspector-sec-head">
                        <span>SCALAR · ${scalarSample.label}</span>
                        <span class="inspector-code">${scalarSample.id}</span>
                    </div>
                    <div class="inspector-main-val">${scalarSample.primary.formatted}</div>
                    ${unitChips ? `<div class="unit-chips">${unitChips}</div>` : ''}
                </div>
            `);
        }
    }

    const bodyHtml = blocks.length > 0
        ? blocks.join('<hr class="inspector-divider" />')
        : '<div class="inspector-empty">현재 표시 중인 FLOW/SCALAR 데이터가 없습니다.</div>';

    el.innerHTML = `
        <div class="inspector-header">
            <span class="inspector-title">Point Inspector</span>
            <span class="inspector-coord">${formatLatLon(lon, lat)}</span>
        </div>
        <div class="inspector-raw">lon ${normalizeLon180(lon).toFixed(3)}, lat ${lat.toFixed(3)}</div>
        ${bodyHtml}
    `;
}

/*
export function createDeckInstance(config = APP_CONFIG) {
    return new Deck({
        parent: document.getElementById(config.containerId),
        views: new GlobeView(config.globe),
        initialViewState: config.initialViewState,
        controller: true,
        layers: baseLayers,
        parameters: {
            clearColor: [0, 0, 0, 0] // 캔버스 배경을 투명하게 설정
        },
        onViewStateChange: ({ viewState }) => {
            if (Number.isFinite(viewState?.zoom)) {
                state.zoom = viewState.zoom;
            }
        },
        onClick: (info) => {
            if (!info?.coordinate || info.coordinate.length < 2) return;
            const [lon, lat] = info.coordinate;
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
            state.clickedCoord = { lon, lat };
            renderInspector();
        }
    });
}

 */

let hasPlayedIntroZoom = false;

export function playIntroZoom(deckInstance, config = APP_CONFIG) {
    const intro = config.introZoom;
    if (!intro?.enabled || hasPlayedIntroZoom || !deckInstance) return;
    hasPlayedIntroZoom = true;

    const targetZoom = intro.targetZoom ?? config.initialViewState.zoom;
    const duration = intro.durationMs ?? 1800;

    deckInstance.setProps({
        initialViewState: {
            ...config.initialViewState,
            zoom: targetZoom,
            transitionDuration: duration,
            transitionInterpolator: new FlyToInterpolator({ speed: 1.2 })
        }
    });
}

export function createDeckInstance(config = APP_CONFIG) {
    const startViewState = config.introZoom?.enabled
        ? {
            ...config.initialViewState,
            zoom: config.introZoom.startZoom
        }
        : config.initialViewState;

    return new Deck({
        parent: document.getElementById(config.containerId),
        views: new GlobeView(config.globe),
        initialViewState: startViewState,
        controller: true,
        layers: baseLayers,
        parameters: {
            clearColor: [0, 0, 0, 0]
        },
        onViewStateChange: ({ viewState }) => {
            if (Number.isFinite(viewState?.zoom)) {
                state.zoom = viewState.zoom;
            }
        },
        onClick: (info) => {
            if (!info?.coordinate || info.coordinate.length < 2) return;
            const [lon, lat] = info.coordinate;
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
            state.clickedCoord = { lon, lat };
            renderInspector();
        }
    });
}


function buildClickMarkerLayers(clickedCoord) {
    if (!clickedCoord) return [];

    const { lon, lat } = clickedCoord;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [];

// 지표면 메쉬(Scalar/Base)보다 살짝 위에 위치하도록 z값(고도, 미터 단위) 추가
    const pointData = [{ position: [lon, lat, 15000] }];

    return [
        new ScatterplotLayer({
            id: 'click-marker-ring-layer',
            data: pointData,
            pickable: false,
            coordinateSystem: 'lnglat',
            getPosition: (d) => d.position,
            getRadius: 7,
            radiusUnits: 'pixels',
            stroked: true,
            filled: true,
            billboard: true, // 항상 카메라를 향하도록 설정
            lineWidthUnits: 'pixels',
            lineWidthMinPixels: 1.5,
            getFillColor: [56, 189, 248, 45],
            getLineColor: [248, 250, 252, 235],
            parameters: {
                depthTest: false // 다른 레이어/메쉬에 가려지지 않도록 설정
            }
        }),
        new ScatterplotLayer({
            id: 'click-marker-core-layer',
            data: pointData,
            pickable: false,
            coordinateSystem: 'lnglat',
            getPosition: (d) => d.position,
            getRadius: 3,
            radiusUnits: 'pixels',
            stroked: true,
            filled: true,
            billboard: true,
            lineWidthUnits: 'pixels',
            lineWidthMinPixels: 1,
            getFillColor: [14, 165, 233, 255],
            getLineColor: [255, 255, 255, 255],
            parameters: {
                depthTest: false
            }
        })
    ];
}

const deckInstance = createDeckInstance(APP_CONFIG);

renderInspector();
switchFlowType(deckInstance, APP_CONFIG.defaultFlowType).then(() => {
    requestAnimationFrame(() => playIntroZoom(deckInstance, APP_CONFIG));
});
