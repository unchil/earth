import { Deck, _GlobeView as GlobeView, FlyToInterpolator } from '@deck.gl/core';
import { ScatterplotLayer } from '@deck.gl/layers';
import { APP_CONFIG , FLOW_PRESETS, SCALAR_PRESETS} from './app-config.js';
import { AIR_HEIGHT_LEVELS, FLOW_SCALAR_MAP } from './constants.js';
import { state } from './app-state.js';
import { shiftTimeString } from './time-url-utils.js';
import { getBaseLayers } from './base-layers.js';
import { ParticleTrailGlobeLayer } from './particle-trail-layer.js';
import { ScalarGlobeLayer } from './scalar-globe-layer.js';
import { fetchFlowData, fetchScalarData } from './data-fetcher.js';
import {
    renderCombinedLegend,
    renderControlPanel,
    renderInspector,
    setProgress
} from './hud-ui.js';

let baseLayers = [];
let currentFlowLayers = [];
let currentScalarLayers = [];
let deckInstance = null;
let hasPlayedIntroZoom = false;

async function applyLayerSwitch(targetDeck, {
    label,
    prepare,
    fetchFlow = false,
    fetchScalar = false,
    resetFlowTexture = false,
    resetScalarOnOff = false,
    renderPanelBeforeFetch = false,
    renderPanelAfterFetch = true,
    renderLegendBeforeFetch = false,
    renderInspectorBeforeFetch = false
}) {
    const token = ++state.sessionToken;
    state.statusMessage = '';

    if (typeof prepare === 'function') {
        prepare(token);
    }

    if (resetFlowTexture) {
        state.windTextureData = null;
        currentFlowLayers = [];
    }

    const handlers = getControlHandlers(targetDeck);

    if (renderPanelBeforeFetch) renderControlPanel(handlers);
    if (renderLegendBeforeFetch) renderCombinedLegend();
    if (renderInspectorBeforeFetch) renderInspector();

    const allowedForFlow = FLOW_SCALAR_MAP[state.flowType] || ['off'];
    const hasScalar = Boolean(fetchScalar)
        && state.overlayType !== 'off'
        && allowedForFlow.includes(state.overlayType);

    if (resetScalarOnOff && !hasScalar) {
        state.scalarTextureData = null;
        currentScalarLayers = [];
        setProgress(token, { active: false, phase: 'idle', percent: 0, detail: '' });
        renderCombinedLegend();
        startAnimationLoop(targetDeck, token);
        return;
    }

    if (fetchFlow) {
        const flowRange = hasScalar ? [2, 55] : [2, 85];
        await fetchFlowData(state.flowType, token, flowRange, () => {
            currentFlowLayers = [];
        });
        if (token !== state.sessionToken) return;
    }

    if (hasScalar) {
        const scalarRange = fetchFlow ? [55, 88] : [2, 82];
        await fetchScalarData(state.overlayType, token, scalarRange, () => {
            currentScalarLayers = [];
        });
        if (token !== state.sessionToken) return;
    }

    if (renderPanelAfterFetch) renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(targetDeck, token);

    const resolvedLabel = typeof label === 'function' ? label(hasScalar) : label;
    if (resolvedLabel) {
        await finalizeRender(targetDeck, token, resolvedLabel);
    }
}

export async function switchTimeNav(targetDeck, navId, offsetHours) {
    await applyLayerSwitch(targetDeck, {
        prepare: () => {
            const isProgBaa = state.flowType === 'prog' && state.overlayType === 'prog_baa';
            state.currentTime = (isProgBaa || navId === 'current' || offsetHours === 0)
                ? 'current'
                : shiftTimeString(getNavAnchorTime(), offsetHours);
        },
        resetFlowTexture: true,
        renderPanelBeforeFetch: true,
        renderLegendBeforeFetch: true,
        renderInspectorBeforeFetch: true,
        fetchFlow: true,
        fetchScalar: true,
        label: (hasScalar) => {
            const flowLabel = `${FLOW_PRESETS[state.flowType]?.label || state.flowType} Flow`;
            const scalarLabel = `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar`;
            return hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel;
        }
    });
}

export async function switchFlowType(targetDeck, nextFlowType) {
    await applyLayerSwitch(targetDeck, {
        prepare: () => {
            state.flowType = nextFlowType;
            state.flowUnitIndex = 0;

            const allowedForFlow = FLOW_SCALAR_MAP[nextFlowType] || ['off'];
            if (!allowedForFlow.includes(state.overlayType)) {
                state.overlayType = 'off';
                state.scalarTextureData = null;
                state.scalarUnitIndex = 0;
                currentScalarLayers = [];
            }
        },
        resetFlowTexture: true,
        renderPanelBeforeFetch: true,
        renderLegendBeforeFetch: true,
        renderInspectorBeforeFetch: true,
        renderPanelAfterFetch: false,
        fetchFlow: true,
        fetchScalar: true,
        label: (hasScalar) => {
            const flowLabel = `${FLOW_PRESETS[nextFlowType]?.label || nextFlowType} Flow`;
            const scalarLabel = `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar`;
            return hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel;
        }
    });
}

export async function switchAirHeightLevel(targetDeck, nextLevel) {
    if (!AIR_HEIGHT_LEVELS.includes(nextLevel)) return;

    await applyLayerSwitch(targetDeck, {
        prepare: () => {
            state.airLevel = nextLevel;
        },
        resetFlowTexture: true,
        renderPanelBeforeFetch: true,
        renderLegendBeforeFetch: true,
        renderInspectorBeforeFetch: true,
        renderPanelAfterFetch: false,
        fetchFlow: true,
        fetchScalar: true,
        label: (hasScalar) => {
            const flowLabel = `${FLOW_PRESETS.air?.label || 'air'} (${nextLevel}) Flow`;
            const scalarLabel = `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar`;
            return hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel;
        }
    });
}

export async function switchScalarOverlay(targetDeck, nextOverlayType) {
    const allowedForFlow = FLOW_SCALAR_MAP[state.flowType] || ['off'];
    const targetOverlay = allowedForFlow.includes(nextOverlayType) ? nextOverlayType : 'off';
    const isProgBaa = state.flowType === 'prog' && targetOverlay === 'prog_baa';
    const shouldResetTimeToCurrent = isProgBaa && state.currentTime !== 'current';

    await applyLayerSwitch(targetDeck, {
        prepare: () => {
            state.overlayType = targetOverlay;
            state.scalarUnitIndex = 0;
            if (shouldResetTimeToCurrent) state.currentTime = 'current';
        },
        resetFlowTexture: shouldResetTimeToCurrent,
        resetScalarOnOff: targetOverlay === 'off',
        renderPanelBeforeFetch: true,
        renderInspectorBeforeFetch: true,
        fetchFlow: shouldResetTimeToCurrent,
        fetchScalar: targetOverlay !== 'off',
        label: () => {
            const flowLabel = `${FLOW_PRESETS[state.flowType]?.label || state.flowType} Flow`;
            const scalarLabel = `${SCALAR_PRESETS[targetOverlay]?.label || targetOverlay} Scalar`;
            return shouldResetTimeToCurrent ? `${flowLabel} + ${scalarLabel}` : scalarLabel;
        }
    });
}


/*
function isGlobeSurfaceClick(info) {
    if (!info?.coordinate || info.coordinate.length < 2) return false;
    const [lon, lat] = info.coordinate;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;

    // deck.gl GlobeView에서 실제 레이어/피킹 정보가 있거나,
    // base 레이어 id가 매칭되는지 확인 (환경에 따라 info.layer가 null일 수 있으므로 fallback 포함)
    const layerId = info.layer?.id || '';
    if (layerId.startsWith('click-marker-')) return false;

    // 만약 빈 배경 클릭 시에도 info.coordinate가 찍히는 버전이라면,
    // deck.gl의 pickObject 또는 viewport unproject로 구면 교차 여부를 확인합니다.
    if (info.bitmap?.pixel) {
        const [r, g, b, a] = info.bitmap.pixel;
        if (a === 0 && r === 0 && g === 0 && b === 0) return false;
    }

    return true;
}

 */

function getScalarGridStep(zoom) {
    if (zoom >= 6) return 0.25;
    if (zoom >= 4) return 0.5;
    if (zoom >= 2.5) return 1.0;
    return 2.0;
}

function getNavAnchorTime() {
    if (state.currentTime && /^\d{10}$/.test(state.currentTime)) return state.currentTime;
    return state.refTime || new Date().toISOString().slice(0, 13).replace(/[-T]/g, '');
}

function buildLayers({ base, flow = [], scalar = [], marker = [] }) {
    return [...base, ...scalar, ...flow, ...marker];
}

function buildClickMarkerLayers(clickedCoord) {
    if (!clickedCoord) return [];
    const { lon, lat } = clickedCoord;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [];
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
            billboard: true,
            lineWidthUnits: 'pixels',
            lineWidthMinPixels: 1.5,
            getFillColor: [56, 189, 248, 45],
            getLineColor: [248, 250, 252, 235],
            parameters: { depthTest: false }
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
            parameters: { depthTest: false }
        })
    ];
}

export function syncDeckLayers(targetDeck = deckInstance, nextBaseLayers = null) {
    if (Array.isArray(nextBaseLayers)) baseLayers = nextBaseLayers;
    if (!targetDeck) return;

    targetDeck.setProps({
        layers: buildLayers({
            base: baseLayers.length ? baseLayers : getBaseLayers(),
            flow: currentFlowLayers,
            scalar: currentScalarLayers,
            marker: buildClickMarkerLayers(state.clickedCoord)
        })
    });
}

// deck-controller.js: handleSelectParticleCount에서 불필요한 token 증가 대신 기존 루프가 최신 preset.particleCount를 읽게 할지 결정
function handleSelectParticleCount(targetDeck, nextCount) {
    const preset = FLOW_PRESETS[state.flowType];
    if (!preset || preset.particleCount === nextCount) return;

    preset.particleCount = nextCount;
    renderControlPanel(getControlHandlers(targetDeck));
    syncDeckLayers(targetDeck);
}





export function getControlHandlers(targetDeck = deckInstance) {
    return {
        onSelectNav: (navId, offsetHours) => switchTimeNav(targetDeck, navId, offsetHours),
        onSelectParticleCount:(f) => handleSelectParticleCount(targetDeck,  f),
        onSelectFlow: (f) => switchFlowType(targetDeck, f),
        onSelectHeight: (h) => switchAirHeightLevel(targetDeck, h),
        onSelectOverlay: (o) => switchScalarOverlay(targetDeck, o)
    };
}

/*
const controlHandlers = {
    onSelectNav: handleSelectNav,
    onSelectParticleCount: handleSelectParticleCount, // 추가
    onSelectFlow: handleSelectFlow,
    onSelectHeight: handleSelectHeight,
    onSelectOverlay: handleSelectOverlay
};

 */

export function playIntroZoom(targetDeck = deckInstance, config = APP_CONFIG) {
    const intro = config.introZoom;
    if (!intro?.enabled || hasPlayedIntroZoom || !targetDeck) return;
    hasPlayedIntroZoom = true;

    targetDeck.setProps({
        initialViewState: {
            ...config.initialViewState,
            zoom: intro.targetZoom ?? config.initialViewState.zoom,
            transitionDuration: intro.durationMs ?? 1800,
            transitionInterpolator: new FlyToInterpolator({ speed: 1.2 })
        }
    });
}


// 1. 공통 초기화 함수 추가 및 export
export function clearClickedPoint(targetDeck = deckInstance) {
    if (!state.clickedCoord) return;
    state.clickedCoord = null;
    renderInspector();
    syncDeckLayers(targetDeck);
}

// 2. createDeckInstance 내부 onClick 및 ESC 키 이벤트 수정
export function createDeckInstance(config = APP_CONFIG) {
    const startViewState = config.introZoom?.enabled
        ? { ...config.initialViewState, zoom: config.introZoom.startZoom }
        : config.initialViewState;

    deckInstance = new Deck({
        parent: document.getElementById(config.containerId),
        views: new GlobeView(config.globe),
        initialViewState: startViewState,
        controller: true,
        layers: getBaseLayers(),
        parameters: { clearColor: [0, 0, 0, 0] },
        onViewStateChange: ({ viewState }) => {
            if (Number.isFinite(viewState?.zoom)) state.zoom = viewState.zoom;
        },

        onClick: (info) => {
            // 베이스 지구본(또는 스칼라/플로우 레이어) 위가 아니면 빈 배경으로 간주
            const hitLayerId = info?.layer?.id;
            const isHitOnEarth =
                Boolean(hitLayerId) &&
                !hitLayerId.startsWith('click-marker-');

            if (!isHitOnEarth) {
                clearClickedPoint(deckInstance);
                return;
            }

            const [lon, lat] = info.coordinate ?? [];
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
                clearClickedPoint(deckInstance);
                return;
            }

            state.clickedCoord = { lon, lat };
            renderInspector({ onClear: () => clearClickedPoint(deckInstance) });
            syncDeckLayers(deckInstance);
        }


    });

    // ESC 키로 초기화
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            clearClickedPoint(deckInstance);
        }
    });

    return deckInstance;
}



function startAnimationLoop(targetDeck, token) {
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
        const activeBase = baseLayers.length ? baseLayers : getBaseLayers();
        const allowedKeys = FLOW_SCALAR_MAP[flowType] || ['off'];

        currentScalarLayers = [];
        if (state.overlayType !== 'off' && allowedKeys.includes(state.overlayType) && state.scalarTextureData) {
            const gridStep = getScalarGridStep(state.zoom);
            currentScalarLayers = [
                new ScalarGlobeLayer({
                    id: 'scalar-globe-layer',
                    overlayType: state.overlayType,
                    scalarTextureData: state.scalarTextureData,
                    lonStep: gridStep,
                    latStep: gridStep
                })
            ];
        }

        currentFlowLayers = [];
        if (state.windTextureData && preset) {
            currentFlowLayers = [
                new ParticleTrailGlobeLayer({
                    id: 'particle-trail-globe-layer',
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
            ];
        }

        targetDeck.setProps({
            layers: buildLayers({
                base: activeBase,
                flow: currentFlowLayers,
                scalar: currentScalarLayers,
                marker: buildClickMarkerLayers(state.clickedCoord)
            })
        });

        state.rafId = requestAnimationFrame(renderFrame);
    }

    state.rafId = requestAnimationFrame(renderFrame);
}

async function finalizeRender(targetDeck, token, label) {
    setProgress(token, { active: true, phase: 'rendering', label, percent: 98, detail: '구면 레이어 렌더링 중' });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (token !== state.sessionToken) return;

    setProgress(token, { active: true, phase: 'done', label, percent: 100, detail: '렌더링 완료' });
    window.setTimeout(() => {
        if (token === state.sessionToken && state.progress.phase === 'done') {
            setProgress(token, { active: false, phase: 'idle', percent: 0, detail: '' });
        }
    }, 500);
}


/*
export async function switchTimeNav(targetDeck, navId, offsetHours) {
    const isProgBaa = state.flowType === 'prog' && state.overlayType === 'prog_baa';
    state.currentTime = (isProgBaa || navId === 'current' || offsetHours === 0)
        ? 'current'
        : shiftTimeString(getNavAnchorTime(), offsetHours);

    const token = ++state.sessionToken;
    state.statusMessage = '';
    state.windTextureData = null;
    currentFlowLayers = [];

    const handlers = getControlHandlers(targetDeck);
    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();

    const allowedForFlow = FLOW_SCALAR_MAP[state.flowType] || ['off'];
    const hasScalar = state.overlayType !== 'off' && allowedForFlow.includes(state.overlayType);

    await fetchFlowData(state.flowType, token, hasScalar ? [2, 55] : [2, 85], () => {
        currentFlowLayers = [];
    });
    if (token !== state.sessionToken) return;
    if (hasScalar) {
        await fetchScalarData(state.overlayType, token, [55, 88], () => {
            currentScalarLayers = [];
        });
        if (token !== state.sessionToken) return;
    }

    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(targetDeck, token);

    const flowLabel = `${FLOW_PRESETS[state.flowType]?.label || state.flowType} Flow`;
    const scalarLabel = hasScalar ? `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar` : '';
    await finalizeRender(targetDeck, token, hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel);
}

 */
/*
export async function switchFlowType(targetDeck, nextFlowType) {
    const token = ++state.sessionToken;
    state.flowType = nextFlowType;
    state.flowUnitIndex = 0;
    state.statusMessage = '';
    state.windTextureData = null;
    currentFlowLayers = [];

    const allowedForFlow = FLOW_SCALAR_MAP[nextFlowType] || ['off'];
    if (!allowedForFlow.includes(state.overlayType)) {
        state.overlayType = 'off';
        state.scalarTextureData = null;
        state.scalarUnitIndex = 0;
        currentScalarLayers = [];
    }

    const handlers = getControlHandlers(targetDeck);
    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();

    const hasScalar = state.overlayType !== 'off' && allowedForFlow.includes(state.overlayType);
    await fetchFlowData(nextFlowType, token, hasScalar ? [2, 55] : [2, 85], () => {
        currentFlowLayers = [];
    });
    if (token !== state.sessionToken) return;
    if (hasScalar) {
        await fetchScalarData(state.overlayType, token, [55, 88], () => {
            currentScalarLayers = [];
        });
        if (token !== state.sessionToken) return;
    }

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(targetDeck, token);

    const flowLabel = `${FLOW_PRESETS[nextFlowType]?.label || nextFlowType} Flow`;
    const scalarLabel = hasScalar ? `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar` : '';
    await finalizeRender(targetDeck, token, hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel);
}

 */

/*
export async function switchAirHeightLevel(targetDeck, nextLevel) {
    if (!AIR_HEIGHT_LEVELS.includes(nextLevel)) return;

    const token = ++state.sessionToken;
    state.airLevel = nextLevel;
    state.statusMessage = '';
    state.windTextureData = null;
    currentFlowLayers = [];

    const handlers = getControlHandlers(targetDeck);
    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();

    const allowedAirScalars = (FLOW_SCALAR_MAP.air || []).filter((k) => k !== 'off');
    const hasScalar = state.overlayType !== 'off' && allowedAirScalars.includes(state.overlayType);

    await fetchFlowData('air', token, hasScalar ? [2, 55] : [2, 85], () => {
        currentFlowLayers = [];
    });
    if (token !== state.sessionToken) return;
    if (hasScalar) {
        await fetchScalarData(state.overlayType, token, [55, 88], () => {
            currentScalarLayers = [];
        });
        if (token !== state.sessionToken) return;
    }

    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(targetDeck, token);

    const flowLabel = `${FLOW_PRESETS.air?.label || 'air'} (${nextLevel}) Flow`;
    const scalarLabel = hasScalar ? `${SCALAR_PRESETS[state.overlayType]?.label || state.overlayType} Scalar` : '';
    await finalizeRender(targetDeck, token, hasScalar ? `${flowLabel} + ${scalarLabel}` : flowLabel);
}

 */

/*
export async function switchScalarOverlay(targetDeck, nextOverlayType) {
    const allowedForFlow = FLOW_SCALAR_MAP[state.flowType] || ['off'];
    const targetOverlay = allowedForFlow.includes(nextOverlayType) ? nextOverlayType : 'off';

    const token = ++state.sessionToken;
    state.overlayType = targetOverlay;
    state.scalarUnitIndex = 0;
    state.statusMessage = '';

    const isProgBaa = state.flowType === 'prog' && targetOverlay === 'prog_baa';
    const shouldResetTimeToCurrent = isProgBaa && state.currentTime !== 'current';
    if (shouldResetTimeToCurrent) state.currentTime = 'current';

    const handlers = getControlHandlers(targetDeck);
    renderControlPanel(handlers);
    renderInspector();

    if (targetOverlay === 'off') {
        state.scalarTextureData = null;
        currentScalarLayers = [];
        setProgress(token, { active: false, phase: 'idle', percent: 0, detail: '' });
        renderCombinedLegend();
        startAnimationLoop(targetDeck, token);
        return;
    }

    if (shouldResetTimeToCurrent) {
        state.windTextureData = null;
        currentFlowLayers = [];
        await fetchFlowData(state.flowType, token, [2, 50], () => {
            currentFlowLayers = [];
        });
        if (token !== state.sessionToken) return;
        await fetchScalarData(targetOverlay, token, [50, 88], () => {
            currentScalarLayers = [];
        });
        if (token !== state.sessionToken) return;
    } else {
        await fetchScalarData(targetOverlay, token, [2, 82], () => {
            currentScalarLayers = [];
        });
        if (token !== state.sessionToken) return;
    }

    renderControlPanel(handlers);
    renderCombinedLegend();
    renderInspector();
    startAnimationLoop(targetDeck, token);

    const flowLabel = `${FLOW_PRESETS[state.flowType]?.label || state.flowType} Flow`;
    const scalarLabel = `${SCALAR_PRESETS[targetOverlay]?.label || targetOverlay} Scalar`;
    await finalizeRender(targetDeck, token, shouldResetTimeToCurrent ? `${flowLabel} + ${scalarLabel}` : scalarLabel);
}

 */