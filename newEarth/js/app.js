import { Deck, _GlobeView as GlobeView } from '@deck.gl/core';
import { FLOW_PRESETS, resolveFlowType, buildWindTexturePayload } from './flow-config.js';
import { ParticleTrailGlobeLayer } from './particle-trail-layer.js';
import { baseLayers } from './base-layers.js';

export const APP_CONFIG = {
    containerId: 'map',
    dataUrl: '/data/test/prog_currents.txt',
    defaultFlowType: 'prog',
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

export function createDeckInstance(config = APP_CONFIG) {
    return new Deck({
        parent: document.getElementById(config.containerId),
        views: new GlobeView(config.globe),
        initialViewState: config.initialViewState,
        controller: true,
        layers: baseLayers
    });
}

export async function initWindGlobe(
    deckInstance,
    dataUrl = APP_CONFIG.dataUrl,
    explicitFlowType = APP_CONFIG.defaultFlowType
) {
    const res = await fetch(dataUrl);
    const gribJson = await res.json();

    const flowType = resolveFlowType(dataUrl, gribJson, explicitFlowType);
    const preset = FLOW_PRESETS[flowType];
    const windTextureData = buildWindTexturePayload(gribJson, flowType);

    const startTime = performance.now();

    function renderFrame(now) {
        const elapsedSec = (now - startTime) * 0.001;

        const particleLayer = new ParticleTrailGlobeLayer({
            id: `${flowType}-particle-trail-layer`,
            flowType,
            windTextureData,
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
        });

        deckInstance.setProps({
            layers: [...baseLayers, particleLayer]
        });

        requestAnimationFrame(renderFrame);
    }

    requestAnimationFrame(renderFrame);
}

const deckInstance = createDeckInstance(APP_CONFIG);

initWindGlobe(deckInstance).catch((err) => {
    console.error('유동 데이터 로드 실패:', err);
});
