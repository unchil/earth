import { Deck, _GlobeView as GlobeView } from '@deck.gl/core';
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
        resolution: 5
    },
    initialViewState: {
        longitude: 127.0,
        latitude: 37.5,
        zoom: 1.2,
        pitch: 0,
        bearing: 0
    }
};


const state = {
    flowType: APP_CONFIG.defaultFlowType,
    overlayType: APP_CONFIG.defaultOverlayType,
    airLevel: APP_CONFIG.defaultAirLevel,
    flowUnitIndex: APP_CONFIG.defaultUnitIndex,
    scalarUnitIndex: APP_CONFIG.defaultUnitIndex,
    windTextureData: null,
    scalarTextureData: null,
    clickedCoord: null, // { lon, lat }
    rafId: null,
    sessionToken: 0,
    statusMessage: ''
};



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

function getEffectiveFlowUrl(flowType) {
    const baseUrl = APP_CONFIG.dataUrls[flowType] || APP_CONFIG.dataUrls.prog;
    return flowType === 'air' ? buildUrlWithLevel(baseUrl, state.airLevel) : baseUrl;
}

function getEffectiveScalarUrl(overlayType) {
    const baseUrl = APP_CONFIG.scalarDataUrls[overlayType];
    if (!baseUrl) return null;
    const isAirScalar = (FLOW_SCALAR_MAP.air || []).includes(overlayType) && overlayType !== 'off';
    return isAirScalar ? buildUrlWithLevel(baseUrl, state.airLevel) : baseUrl;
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

/*
function renderControlPanel(handlers, containerId = APP_CONFIG.controlsId) {
    const { onSelectFlow, onSelectHeight, onSelectOverlay } = handlers;
    const el = document.getElementById(containerId);
    if (!el) return;

    const flowKeys = Object.keys(FLOW_PRESETS);
    const flowButtons = flowKeys
        .map((key) => {
            const p = FLOW_PRESETS[key];
            const active = state.flowType === key ? 'active' : '';
            return `<button type="button" data-flow="${key}" class="ctrl-btn ${active}">${p.label}</button>`;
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
    const scalarButtons = allowedScalars
        .map(([key, p]) => {
            const active = state.overlayType === key ? 'active' : '';
            return `<button type="button" data-overlay="${key}" class="ctrl-btn ${active}">${p.label}</button>`;
        })
        .join('');

    const currentFlowLabel = FLOW_PRESETS[state.flowType]?.label || state.flowType;

    el.innerHTML = `
        <div class="ctrl-group">
            <span class="ctrl-label">Flow</span>
            <div class="ctrl-buttons">${flowButtons}</div>
        </div>
        ${heightGroupHtml}
        <div class="ctrl-group">
            <span class="ctrl-label">Scalar (${currentFlowLabel})</span>
            <div class="ctrl-buttons">${scalarButtons}</div>
        </div>
    `;

    el.querySelectorAll('[data-flow]').forEach((btn) => {
        btn.addEventListener('click', () => {
            onSelectFlow(btn.getAttribute('data-flow'));
        });
    });

    const heightSelect = el.querySelector('#air-height-select');
    if (heightSelect) {
        heightSelect.addEventListener('change', (e) => {
            onSelectHeight(e.target.value);
        });
    }

    el.querySelectorAll('[data-overlay]').forEach((btn) => {
        btn.addEventListener('click', () => {
            onSelectOverlay(btn.getAttribute('data-overlay'));
        });
    });
}
*/

function renderControlPanel(handlers, containerId = APP_CONFIG.controlsId) {
    const { onSelectFlow, onSelectHeight, onSelectOverlay } = handlers;
    const el = document.getElementById(containerId);
    if (!el) return;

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



function getControlHandlers(deckInstance) {
    return {
        onSelectFlow: (f) => switchFlowType(deckInstance, f),
        onSelectHeight: (h) => switchAirHeightLevel(deckInstance, h),
        onSelectOverlay: (o) => switchScalarOverlay(deckInstance, o)
    };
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
            layers.push(
                new ScalarGlobeLayer({
                    id: `scalar-${state.overlayType}-${flowType === 'air' ? state.airLevel : 'surface'}-layer`,
                    overlayType: state.overlayType,
                    scalarTextureData: state.scalarTextureData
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

async function fetchFlowData(flowType, token) {
    const url = getEffectiveFlowUrl(flowType);
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const gribJson = await res.json();
        if (token !== state.sessionToken) return;

        const resolved = resolveFlowType(url, gribJson, flowType);
        state.flowType = resolved;
        state.windTextureData = buildWindTexturePayload(gribJson, resolved);
    } catch (err) {
        if (token !== state.sessionToken) return;
        console.warn(`유동 데이터(${url}) 로드 실패:`, err);
        state.statusMessage = `${FLOW_PRESETS[flowType].label} 데이터(${url})를 불러오지 못해 프리셋 범례만 표시 중입니다.`;
    }
}

async function fetchScalarData(overlayType, token) {
    if (!overlayType || overlayType === 'off') {
        state.scalarTextureData = null;
        return;
    }
    const url = getEffectiveScalarUrl(overlayType);
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const gribJson = await res.json();
        if (token !== state.sessionToken) return;

        state.scalarTextureData = buildScalarTexturePayload(gribJson, overlayType);
    } catch (err) {
        if (token !== state.sessionToken) return;
        console.warn(`스칼라 데이터(${url}) 로드 실패:`, err);
        state.scalarTextureData = null;
        state.statusMessage = `${SCALAR_PRESETS[overlayType].label} 데이터(${url})를 불러오지 못해 범례만 표시합니다.`;
    }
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

    await fetchFlowData(nextFlowType, token);
    if (token !== state.sessionToken) return;

    if (state.overlayType !== 'off' && allowedForFlow.includes(state.overlayType)) {
        await fetchScalarData(state.overlayType, token);
        if (token !== state.sessionToken) return;
    }

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);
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
    await fetchFlowData('air', token);
    if (token !== state.sessionToken) return;

    const allowedAirScalars = (FLOW_SCALAR_MAP.air || []).filter((k) => k !== 'off');
    if (state.overlayType !== 'off' && allowedAirScalars.includes(state.overlayType)) {
        await fetchScalarData(state.overlayType, token);
        if (token !== state.sessionToken) return;
    }

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);
}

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

    await fetchScalarData(targetOverlay, token);
    if (token !== state.sessionToken) return;

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(deckInstance, token);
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




export function createDeckInstance(config = APP_CONFIG) {
    return new Deck({
        parent: document.getElementById(config.containerId),
        views: new GlobeView(config.globe),
        initialViewState: config.initialViewState,
        controller: true,
        layers: baseLayers,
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

    const pointData = [{ position: [lon, lat] }];

    return [
        // 바깥 반투명 링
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
            lineWidthUnits: 'pixels',
            lineWidthMinPixels: 1.5,
            getFillColor: [56, 189, 248, 45],
            getLineColor: [248, 250, 252, 235]
        }),
        // 중심 포인트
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
            lineWidthUnits: 'pixels',
            lineWidthMinPixels: 1,
            getFillColor: [14, 165, 233, 255],
            getLineColor: [255, 255, 255, 255]
        })
    ];
}


const deckInstance = createDeckInstance(APP_CONFIG);
renderInspector();
switchFlowType(deckInstance, APP_CONFIG.defaultFlowType);
