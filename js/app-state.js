import { APP_CONFIG } from './app-config.js';
import {  CACHE_TTL_MS } from './constants.js';


export const state = {
    flowType: APP_CONFIG.defaultFlowType,
    overlayType: APP_CONFIG.defaultOverlayType,
    airLevel: APP_CONFIG.defaultAirLevel,
    flowUnitIndex: APP_CONFIG.defaultUnitIndex,
    scalarUnitIndex: APP_CONFIG.defaultUnitIndex,
    refTime: null,
    currentTime: 'current',
    windTextureData: null,
    scalarTextureData: null,
    clickedCoord: null,
    zoom: APP_CONFIG.initialViewState.zoom,
    currentViewState: null,
    hasPlayedIntroZoom: false,
    isIntroTransitioning: false,
    rafId: null,
    sessionToken: 0,
    statusMessage: '',
    isAutoRotating: false,
    isTimelinePlaying: false,
    presetStatusTimerId: null,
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

export const urlResponseCache = new Map();
export const inFlightUrlRequests = new Map();

export function getCachedUrlEntry(url) {
    const entry = urlResponseCache.get(url);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
        urlResponseCache.delete(url);
        return null;
    }
    return entry;
}

export function setCachedUrlEntry(url, data, byteLength = 0) {
    urlResponseCache.set(url, {
        data,
        byteLength,
        expiresAt: Date.now() + CACHE_TTL_MS
    });
}
