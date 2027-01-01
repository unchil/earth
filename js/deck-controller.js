
import { Deck, _GlobeView as GlobeView, LinearInterpolator } from '@deck.gl/core';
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
    setProgress,
    renderRotateToggle
} from './hud-ui.js';

let baseLayers = [];
let currentFlowLayers = [];
let currentScalarLayers = [];
let deckInstance = null;
let hasPlayedIntroZoom = false;

let currentViewState = null;
let isIntroTransitioning = false;

let isAutoRotating = APP_CONFIG.autoRotate?.enabled ?? false;
state.isAutoRotating = isAutoRotating;

let lastFrameTime = null;
const ROTATE_DEG_PER_SEC = APP_CONFIG.autoRotate?.degPerSecond ?? 1.0;

let introTimerId = null;


export function playIntroZoom(targetDeck = deckInstance, config = APP_CONFIG) {
    const intro = config.introZoom;
    if (!intro?.enabled || hasPlayedIntroZoom || !targetDeck) return;

    hasPlayedIntroZoom = true;
    isIntroTransitioning = true;

    const base = config.initialViewState;
    const targetLongitude = intro.targetLongitude ?? base.longitude;
    const targetLatitude = intro.targetLatitude ?? base.latitude;
    const targetZoom = intro.targetZoom ?? base.zoom;
    const durationMs = intro.durationMs ?? 2200;

    if (introTimerId !== null) window.clearTimeout(introTimerId);

    targetDeck.setProps({
        initialViewState: {
            longitude: targetLongitude,
            latitude: targetLatitude,
            zoom: targetZoom,
            pitch: base.pitch ?? 0,
            bearing: base.bearing ?? 0,
            transitionDuration: durationMs,
            transitionInterpolator: new LinearInterpolator(['longitude', 'latitude', 'zoom']),
            transitionEasing: (t) => 1 - Math.pow(1 - t, 3),
            transitionInterruption: 1
        }
    });

    introTimerId = window.setTimeout(() => {
        introTimerId = null;
        isIntroTransitioning = false;
        lastFrameTime = performance.now();
        currentViewState = {
            ...(currentViewState || base),
            longitude: targetLongitude,
            latitude: targetLatitude,
            zoom: targetZoom
        };
    }, durationMs + 150);
}

// 1) 자전 상태를 명시적으로 제어하는 내부 함수 (무한 루프 방지용)
export function setAutoRotate(nextRotating, targetDeck = deckInstance) {
    const nextState = Boolean(nextRotating);
    if (isAutoRotating === nextState) return;

    isAutoRotating = nextState;
    state.isAutoRotating = nextState;
    lastFrameTime = performance.now();

    if (!currentViewState) {
        currentViewState = { ...APP_CONFIG.initialViewState };
    }

    if (!isAutoRotating && targetDeck) {
        const base = currentViewState || APP_CONFIG.initialViewState;
        const resetViewState = {
            longitude: normalizeLongitude(base.longitude ?? APP_CONFIG.initialViewState.longitude),
            latitude: base.latitude ?? APP_CONFIG.initialViewState.latitude,
            zoom: base.zoom ?? APP_CONFIG.initialViewState.zoom,
            pitch: base.pitch ?? 0,
            bearing: base.bearing ?? 0,
            transitionDuration: 0
        };

        currentViewState = { ...resetViewState };
        targetDeck.setProps({
            viewState: undefined,
            initialViewState: resetViewState,
            controller: true
        });
    }

    // UI 버튼 갱신 (상태 변경 후 렌더링)
    renderRotateToggle({
        isRotating: isAutoRotating,
        onToggle: () => toggleAutoRotate(targetDeck)
    });
}



// 2) 기존 toggleAutoRotate: 타임라인 재생과 연동
export function toggleAutoRotate(targetDeck = deckInstance) {
    const nextRotating = !isAutoRotating;
    setAutoRotate(nextRotating, targetDeck);

}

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
        if(!isAutoRotating){
            setProgress(token, { active: false, phase: 'idle', percent: 0, detail: '' });
        }
        renderCombinedLegend();
        ensureAnimationLoop(targetDeck);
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
    ensureAnimationLoop(targetDeck);


    const resolvedLabel = typeof label === 'function' ? label(hasScalar) : label;
    if (resolvedLabel && !isAutoRotating && !state.isTimelinePlaying) {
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
        resetFlowTexture: false, // 기존 화면을 유지한 채 백그라운드에서 새 데이터 패치
        renderPanelBeforeFetch: false, // 불필요한 전체 DOM 리렌더링 방지
        renderPanelAfterFetch: true,  // 시간 배지 갱신만 수행하도록 최적화
        renderLegendBeforeFetch: false,
        renderInspectorBeforeFetch: false,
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
현재 카메라 줌(state.zoom)에 맞춰 스칼라 레이어(ScalarGlobeLayer)의 위·경도 격자 간격(단위: 도, °)을 동적으로 결정하는 LOD(Level of Detail) 계산 코드
사용자가 휠로 확대/축소하면 다음 프레임부터 레이어 간격이 갱신

state.zoom 조건,반환 gridStep,역할 및 시각적 트레이드오프
zoom >= 6,0.25,매우 근접 확대. 가장 촘촘한 격자로 기온·습도 등 경계를 세밀하게 표현
zoom >= 4,0.5,지역/국가 단위 확대. 중간 해상도
zoom >= 2.5,1.0,대륙/해역 수준. 기본적인 디테일 유지
그 외 (< 2.5),2.0,지구본 전체 뷰. 격자 수를 줄여 프레임 드롭 방지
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



function handleSelectTrailSegments(targetDeck, nextSegments) {
    const preset = FLOW_PRESETS[state.flowType];
    if (!preset || preset.trailSegments === nextSegments) return;

    preset.trailSegments = nextSegments;
    renderControlPanel(getControlHandlers(targetDeck));
    syncDeckLayers(targetDeck);
}

function handleChangeFlowSlider(key, nextValue) {
    const preset = FLOW_PRESETS[state.flowType];
    if (!preset || !Number.isFinite(nextValue)) return;
    preset[key] = nextValue;
}

export function getControlHandlers(targetDeck = deckInstance) {
    return {
        onSelectNav: (navId, offsetHours) => switchTimeNav(targetDeck, navId, offsetHours),
        onSelectParticleCount: (c) => handleSelectParticleCount(targetDeck, c),
        onSelectTrailSegments: (s) => handleSelectTrailSegments(targetDeck, s),
        onChangeFlowSlider: (key, val) => handleChangeFlowSlider(key, val),
        onSelectFlow: (f) => switchFlowType(targetDeck, f),
        onSelectHeight: (h) => switchAirHeightLevel(targetDeck, h),
        onSelectOverlay: (o) => switchScalarOverlay(targetDeck, o)
    };
}


function normalizeLongitude(lon) {
    return ((((lon + 180) % 360) + 360) % 360) - 180;
}



// 1. 공통 초기화 함수 추가 및 export
export function clearClickedPoint(targetDeck = deckInstance) {
    if (!state.clickedCoord) return;
    state.clickedCoord = null;
    renderInspector();
    syncDeckLayers(targetDeck);
}


export function createDeckInstance(config = APP_CONFIG) {
    const intro = config.introZoom;
    const useIntroStart = Boolean(intro?.enabled);

    const startViewState = {
        ...config.initialViewState,
        longitude: useIntroStart && Number.isFinite(intro.startLongitude)
            ? normalizeLongitude(intro.startLongitude)
            : config.initialViewState.longitude,
        latitude: useIntroStart && Number.isFinite(intro.startLatitude)
            ? intro.startLatitude
            : config.initialViewState.latitude,
        zoom: useIntroStart && Number.isFinite(intro.startZoom)
            ? intro.startZoom
            : config.initialViewState.zoom
    };

    currentViewState = { ...startViewState };

    // createDeckInstance 내부 입력 리스너 (stopIdleDrift 제거)
    const containerEl = document.getElementById(config.containerId);
    const onUserInputStart = () => {
        lastFrameTime = performance.now();
    };
    containerEl?.addEventListener('pointerdown', onUserInputStart, { passive: true });
    containerEl?.addEventListener('wheel', onUserInputStart, { passive: true });

    deckInstance = new Deck({
        parent: document.getElementById(config.containerId),
        views: new GlobeView(config.globe),
        initialViewState: startViewState,
        controller: true,
        layers: getBaseLayers(),
        parameters: { clearColor: [0, 0, 0, 0] },

        // 추가: 사용자 드래그/줌 변경 사항을 currentViewState에 동기화
        onViewStateChange: ({ viewState }) => {
            if (Number.isFinite(viewState?.zoom)) {
                state.zoom = viewState.zoom;
            }
            currentViewState = { ...viewState };
            return viewState;
        },

        onClick: (info) => {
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

    renderRotateToggle({
        isRotating: isAutoRotating,
        onToggle: () => toggleAutoRotate(deckInstance)
    });

    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            clearClickedPoint(deckInstance);
        }
    });


    return deckInstance;
}


let isLoopRunning = false;
let lastScalarTextureRef = null;
let lastScalarOverlayType = null;
let lastScalarGridStep = null;

export function ensureAnimationLoop(targetDeck = deckInstance) {
    if (isLoopRunning || !targetDeck) return;
    isLoopRunning = true;

    const startTime = performance.now();
    lastFrameTime = startTime;

    function renderFrame(now) {
        if (!isLoopRunning) return;

        // 프레임 드롭이 생겨도 자연스럽게 이어지도록 delta 계산
        const rawDt = (now - (lastFrameTime ?? now)) * 0.001;
        const dtSec = Math.min(Math.max(rawDt, 0), 0.1);
        lastFrameTime = now;

        const elapsedSec = (now - startTime) * 0.001;
        const flowType = state.flowType;
        const preset = FLOW_PRESETS[flowType];
        const activeBase = baseLayers.length ? baseLayers : getBaseLayers();
        const allowedKeys = FLOW_SCALAR_MAP[flowType] || ['off'];



        // 스칼라 레이어: 새 데이터가 준비되었을 때만 교체 (매 프레임 new 생성 방지 가능)
        if (state.overlayType !== 'off' && allowedKeys.includes(state.overlayType) && state.scalarTextureData) {
            const gridStep = getScalarGridStep(state.zoom);

            const needsRebuild =
                lastScalarTextureRef !== state.scalarTextureData ||
                lastScalarOverlayType !== state.overlayType ||
                lastScalarGridStep !== gridStep;

            if (needsRebuild) {
                currentScalarLayers = [
                    new ScalarGlobeLayer({
                        id: 'scalar-globe-layer',
                        overlayType: state.overlayType,
                        scalarTextureData: state.scalarTextureData,
                        lonStep: gridStep,
                        latStep: gridStep
                    })
                ];
                lastScalarTextureRef = state.scalarTextureData;
                lastScalarOverlayType = state.overlayType;
                lastScalarGridStep = gridStep;
            }

        } else {
            currentScalarLayers = [];
            lastScalarTextureRef = null;
        }

        // 플로우 레이어: 이전 데이터가 있다면 새 데이터 로딩 중에도 유지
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

        const nextProps = {
            layers: buildLayers({
                base: activeBase,
                flow: currentFlowLayers,
                scalar: currentScalarLayers,
                marker: buildClickMarkerLayers(state.clickedCoord)
            })
        };

        if (isAutoRotating && !isIntroTransitioning && currentViewState) {
            currentViewState = {
                ...currentViewState,
                longitude: normalizeLongitude(currentViewState.longitude - dtSec * ROTATE_DEG_PER_SEC),
                transitionDuration: 0
            };
            nextProps.viewState = currentViewState;
        }

        targetDeck.setProps(nextProps);
        state.rafId = requestAnimationFrame(renderFrame);
    }

    state.rafId = requestAnimationFrame(renderFrame);
}

let isAnimationLoopStarted = false;

function startAnimationLoop(targetDeck = deckInstance) {
    if (!targetDeck) return;
    if (isAnimationLoopStarted) return;

    if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
    }

    isAnimationLoopStarted = true;
    const startTime = performance.now();
    lastFrameTime = startTime;

    function renderFrame(now) {
        const dtSec = lastFrameTime ? Math.min((now - lastFrameTime) * 0.001, 0.1) : 0;
        lastFrameTime = now;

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

        const nextProps = {
            layers: buildLayers({
                base: activeBase,
                flow: currentFlowLayers,
                scalar: currentScalarLayers,
                marker: buildClickMarkerLayers(state.clickedCoord)
            })
        };

        if (isAutoRotating && !isIntroTransitioning && currentViewState) {
            currentViewState = {
                ...currentViewState,
                longitude: normalizeLongitude(currentViewState.longitude - dtSec * ROTATE_DEG_PER_SEC),
                transitionDuration: 0
            };
            nextProps.viewState = currentViewState;
        }

        targetDeck.setProps(nextProps);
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

