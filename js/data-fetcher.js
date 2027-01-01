import { APP_CONFIG, FLOW_PRESETS, SCALAR_PRESETS } from './app-config.js';
import { FLOW_SCALAR_MAP } from './constants.js';
import {
    getCachedUrlEntry,
    inFlightUrlRequests,
    setCachedUrlEntry,
    state
} from './app-state.js';
import { buildUrlWithLevel, buildUrlWithTime, extractRefTimeFromJson } from './time-url-utils.js';
import {  updateActiveTimeUI, renderStatusNotice, showStatusNotice } from './hud-ui.js';
import {
    buildScalarTexturePayload,
    buildWindTexturePayload,
    resolveFlowType
} from './flow-config.js';


export function setProgress(token, patch) {
    if (token !== undefined && token !== state.sessionToken) return;
    state.progress = { ...state.progress, ...patch };
    renderStatusNotice();
}

// isAutoRotating이 true일 때는 setProgress 호출을 무시하는 래퍼 함수
function updateProgress(token, payload) {
    if ( state.isAutoRotating || state.isTimelinePlaying){
        if(payload.phase == 'error'){
            showStatusNotice(state.statusMessage, 1);
            return;
        }else{
            return;
        }
    }else{
        setProgress(token, payload);
        return;
    }
}

export function getEffectiveFlowUrl(flowType) {
    let url = APP_CONFIG.dataUrls[flowType] || APP_CONFIG.dataUrls.prog;
    if (flowType === 'air') url = buildUrlWithLevel(url, state.airLevel);
    return buildUrlWithTime(url, state.currentTime || 'current');
}

export function getEffectiveScalarUrl(overlayType) {
    let url = APP_CONFIG.scalarDataUrls[overlayType];
    if (!url) return null;
    if ((FLOW_SCALAR_MAP.air || []).includes(overlayType) && overlayType !== 'off') {
        url = buildUrlWithLevel(url, state.airLevel);
    }
    return buildUrlWithTime(url, state.currentTime || 'current');
}

export async function fetchJsonWithProgress(url, token, label, rangeStart, rangeEnd) {
    const cached = getCachedUrlEntry(url);
    if (cached) {
        const remainMs = Math.max(0, cached.expiresAt - Date.now());
        const remainMin = Math.ceil(remainMs / 60000);

        // 캐시 사용 시 프로그레스 바를 숨김
        updateProgress(token, {
            active: false,
            phase: 'idle',
            label,
            percent: rangeEnd,
            loadedBytes: 0,
            totalBytes: 0,
            detail: ''
        });

        return cached.data;
    }

    let pending = inFlightUrlRequests.get(url);
    if (!pending) {
        pending = (async () => {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            const totalBytes = Number(res.headers.get('content-length')) || 0;
            const contentType = (res.headers.get('content-type') || '').toLowerCase();

            const isOctetStream = contentType.includes('application/octet-stream');
            const CustomCompression = 'gzip';


            if (!res.body) {
                const gribJson = await res.json();
                setCachedUrlEntry(url, gribJson, totalBytes);
                return { data: gribJson, byteLength: totalBytes };
            }

            let loadedBytes = 0;
            let unknownChunkCount = 0;

            const reportProgress = (chunkByteLength) => {
                loadedBytes += chunkByteLength;
                if (token === state.sessionToken) {
                    const ratio = totalBytes > 0
                        ? Math.min(1, loadedBytes / totalBytes)
                        : 1 - Math.exp(-(++unknownChunkCount) / 25);

                    updateProgress(token, {
                        active: true,
                        phase: 'downloading',
                        label,
                        percent: rangeStart + (rangeEnd - rangeStart) * ratio,
                        loadedBytes,
                        totalBytes,
                        detail: CustomCompression
                            ? `압축 데이터 수신 중 (${CustomCompression})`
                            : '데이터 다운로드 중'
                    });
                }
            };

            let streamToRead = res.body;

            if (isOctetStream) {

                // 압축 바이트 기준 진행률을 먼저 집계한 뒤 DecompressionStream으로 전달
                const progressStream = new ReadableStream({
                    async start(controller) {
                        const rawReader = res.body.getReader();
                        try {
                            while (true) {
                                const { done, value } = await rawReader.read();
                                if (done) break;
                                reportProgress(value.byteLength);
                                controller.enqueue(value);
                            }
                            controller.close();
                        } catch (err) {
                            controller.error(err);
                        }
                    }
                });

                const ds = new DecompressionStream(CustomCompression);
                streamToRead = progressStream.pipeThrough(ds);
            }

            const reader = streamToRead.getReader();
            const chunks = [];
            let decodedByteLength = 0;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                chunks.push(value);
                decodedByteLength += value.byteLength;

                if (!isOctetStream) {
                    reportProgress(value.byteLength);
                }
            }

            const merged = new Uint8Array(decodedByteLength);
            let offset = 0;
            for (const chunk of chunks) {
                merged.set(chunk, offset);
                offset += chunk.byteLength;
            }

            const gribJson = JSON.parse(new TextDecoder().decode(merged));
            const cacheByteLength = isOctetStream ? (loadedBytes || decodedByteLength) : loadedBytes;
            setCachedUrlEntry(url, gribJson, cacheByteLength);
            return { data: gribJson, byteLength: cacheByteLength };



        })();

        inFlightUrlRequests.set(url, pending);
        pending.finally(() => {
            if (inFlightUrlRequests.get(url) === pending) {
                inFlightUrlRequests.delete(url);
            }
        });
    } else {
        updateProgress(token, {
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




export async function fetchFlowData(flowType, token, range = [0, 100], onEmptyFlow = null) {
    const url = getEffectiveFlowUrl(flowType);
    const label = `${FLOW_PRESETS[flowType]?.label || flowType} Flow`;
    try {

        updateProgress(token, { active: true, phase: 'downloading', label, percent: range[0], detail: '연결 중' });

        const gribJson = await fetchJsonWithProgress(url, token, label, range[0], range[1]);
        if (!gribJson || token !== state.sessionToken) return;

        const extractedRef = extractRefTimeFromJson(gribJson);
        if (extractedRef && state.currentTime === 'current') {
            state.refTime = extractedRef;
            updateActiveTimeUI();
        }

        const resolved = resolveFlowType(url, gribJson, flowType);
        state.flowType = resolved;
        state.windTextureData = buildWindTexturePayload(gribJson, resolved);
    } catch (err) {
        if (token !== state.sessionToken) return;
        state.windTextureData = null;
        onEmptyFlow?.();
        state.statusMessage = `${FLOW_PRESETS[flowType].label} 데이터(${url})를 불러오지 못해 프리셋 범례만 표시 중입니다.`;
        updateProgress(token, { active: false, phase: 'error', label, percent: 100, detail: err.message });
    }
}

export async function fetchScalarData(overlayType, token, range = [0, 100], onEmptyScalar = null) {
    if (!overlayType || overlayType === 'off') {
        state.scalarTextureData = null;
        onEmptyScalar?.();
        return;
    }

    const url = getEffectiveScalarUrl(overlayType);
    const label = `${SCALAR_PRESETS[overlayType]?.label || overlayType} Scalar`;
    try {

        updateProgress(token, { active: true, phase: 'downloading', label, percent: range[0], detail: '스칼라 연결 중' });

        const gribJson = await fetchJsonWithProgress(url, token, label, range[0], range[1]);
        if (!gribJson || token !== state.sessionToken) return;

        const extractedRef = extractRefTimeFromJson(gribJson);
        if (extractedRef && state.currentTime === 'current') state.refTime = extractedRef;

        updateProgress(token, {
            active: true,
            phase: 'building',
            label,
            percent: Math.min(95, range[1] + 10),
            detail: '스칼라 텍스처 생성 중'
        });


        state.scalarTextureData = buildScalarTexturePayload(gribJson, overlayType);
    } catch (err) {
        if (token !== state.sessionToken) return;
        state.scalarTextureData = null;
        onEmptyScalar?.();
        state.statusMessage = `${SCALAR_PRESETS[overlayType].label} 데이터(${url})를 불러오지 못해 범례만 표시합니다.`;
        updateProgress(token, { active: false, phase: 'error', label, percent: 100, detail: err.message });
    }
}