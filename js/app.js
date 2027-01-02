import { APP_CONFIG } from './app-config.js';
import { loadBaseLayers, getBaseLayers } from './base-layers.js';
import {
    createDeckInstance,
    playIntroZoom,
    syncDeckLayers,
    switchFlowType,
    stopAnimationLoop
} from './deck-controller.js';
import { renderInspector } from './hud-ui.js';


async function initBaseLayers(deckInstance) {
    let baseLayers = getBaseLayers();

    try {
        const loaded = await loadBaseLayers();
        if (loaded) baseLayers = loaded;
    } catch {
        // 기본 레이어 로드 실패 시 기존 폴백 레이어를 유지합니다.
    }

    syncDeckLayers(deckInstance, baseLayers);
}

async function bootstrap() {
    const deckInstance = createDeckInstance(APP_CONFIG);
    renderInspector();

    // 초기 진입 속도를 위해 기본 레이어는 백그라운드로 동기화합니다.
    const baseLayersTask = initBaseLayers(deckInstance);

    await switchFlowType(deckInstance, APP_CONFIG.defaultFlowType);
    requestAnimationFrame(() => playIntroZoom(deckInstance, APP_CONFIG));

    await baseLayersTask;
}

window.addEventListener('pagehide', stopAnimationLoop);
window.addEventListener('beforeunload', stopAnimationLoop);


bootstrap();


