import { APP_CONFIG } from './app-config.js';
import { loadBaseLayers, getBaseLayers } from './base-layers.js';
import {
    createDeckInstance,
    playIntroZoom,
    syncDeckLayers,
    switchFlowType
} from './deck-controller.js';
import { renderInspector } from './hud-ui.js';

async function bootstrap() {
    const deckInstance = createDeckInstance(APP_CONFIG);
    renderInspector();

    loadBaseLayers()
        .then((loaded) => {
            syncDeckLayers(deckInstance, loaded || getBaseLayers());
        })
        .catch(() => {
            syncDeckLayers(deckInstance, getBaseLayers());
        });

    await switchFlowType(deckInstance, APP_CONFIG.defaultFlowType);
    requestAnimationFrame(() => playIntroZoom(deckInstance, APP_CONFIG));
}

bootstrap();