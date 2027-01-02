import { APP_CONFIG, FLOW_PRESETS, SCALAR_PRESETS } from './app-config.js';
import { FLOW_SCALAR_MAP } from './constants.js';
import {
    getCachedUrlEntry,
    inFlightUrlRequests,
    setCachedUrlEntry,
    state
} from './app-state.js';
import { buildUrlWithLevel, buildUrlWithTime, extractRefTimeFromJson } from './time-url-utils.js';
import { updateActiveTimeUI, renderStatusNotice, showStatusNotice } from './hud-ui.js';
import {
    buildScalarTexturePayload,
    buildWindTexturePayload,
    resolveFlowType
} from './flow-config.js';

const GZIP_COMPRESSION = 'gzip';

function isBackgroundPlayback() {
    return Boolean(state.isAutoRotating || state.isTimelinePlaying);
}

export function setProgress(token, patch) {
    if (token !== undefined && token !== state.sessionToken) return;
    state.progress = { ...state.progress, ...patch };
    renderStatusNotice();
}

// 자동 회전/타임라인 재생 중에는 일반 진행률 UI를 건너뛰고 에러만 알림으로 표시
function updateProgress(token, payload) {
    if (isBackgroundPlayback()) {
        if (payload?.phase === 'error') {
            showStatusNotice(payload.detail, 1);
        }
        return;
    }
    setProgress(token, payload);
}

export function getEffectiveFlowUrl(flowType) {
    let url = APP_CONFIG.dataUrls[flowType] || APP_CONFIG.dataUrls.prog;
    if (flowType === 'air') url = buildUrlWithLevel(url, state.airLevel);
    return buildUrlWithTime(url, state.currentTime || 'current');
}

export function getEffectiveScalarUrl(overlayType) {
    const baseUrl = APP_CONFIG.scalarDataUrls[overlayType];
    if (!baseUrl) return null;

    let url = baseUrl;
    if ((FLOW_SCALAR_MAP.air || []).includes(overlayType) && overlayType !== 'off') {
        url = buildUrlWithLevel(url, state.airLevel);
    }
    return buildUrlWithTime(url, state.currentTime || 'current');
}

function createProgressReporter(token, label, rangeStart, rangeEnd, totalBytes, isCompressed) {
    let loadedBytes = 0;
    let unknownChunkCount = 0;

    return {
        report(byteLength) {
            loadedBytes += byteLength;
            if (token !== state.sessionToken) return;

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
                detail: isCompressed
                    ? `압축 데이터 수신 중 (${GZIP_COMPRESSION})`
                    : '데이터 다운로드 중'
            });
        },
        getLoadedBytes() {
            return loadedBytes;
        }
    };
}


function wrapWithCompressedProgress(body, onCompressedChunk) {
    return new ReadableStream({
        async start(controller) {
            const reader = body.getReader();
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    onCompressedChunk(value.byteLength);
                    controller.enqueue(value);
                }
                controller.close();
            } catch (err) {
                controller.error(err);
            }
        }
    });
}

async function downloadAndParseJson(url, token, label, rangeStart, rangeEnd) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP Status:${res.status}`);
    if (!res.body) return null;

    const totalBytes = Number(res.headers.get('content-length')) || 0;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isOctetStream = contentType.includes('application/octet-stream');

    const reporter = createProgressReporter(token, label, rangeStart, rangeEnd, totalBytes, isOctetStream);
    let wireBytes = 0;

    let stream = res.body;
    if (isOctetStream) {
        const progressStream = wrapWithCompressedProgress(res.body, (byteLength) => {
            wireBytes += byteLength;
            if (!isBackgroundPlayback()) {
                reporter.report(byteLength);
            }
        });
        stream = progressStream.pipeThrough(new DecompressionStream(GZIP_COMPRESSION));
    }

    const reader = stream.getReader();
    const chunks = [];
    let decodedByteLength = 0;

    while (true) {
        const {done, value} = await reader.read();
        if (done) break;

        chunks.push(value);
        decodedByteLength += value.byteLength;

        if (!isOctetStream && !isBackgroundPlayback()) {
            reporter.report(value.byteLength);
        }
    }

    const merged = mergeChunks(chunks, decodedByteLength);
    const gribJson = JSON.parse(new TextDecoder().decode(merged));
    const cacheByteLength = isOctetStream ? wireBytes : decodedByteLength;

    if (cacheByteLength <= 0) {
        throw new Error('Custom Error: 수신된 데이터 크기가 0바이트입니다.');
    }
    setCachedUrlEntry(url, gribJson, cacheByteLength);

    return {data: gribJson, byteLength: cacheByteLength};
}


function mergeChunks(chunks, totalLength) {
    const merged = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}


export async function fetchJsonWithProgress(url, token, label, rangeStart, rangeEnd) {
    const cached = getCachedUrlEntry(url);
    if (cached) {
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
    if (pending) {
        updateProgress(token, {
            active: true,
            phase: 'downloading',
            label,
            percent: Math.max(state.progress.percent, rangeStart + 5),
            detail: '진행 중인 동일 요청 공유 중'
        });
    } else {
        pending = downloadAndParseJson(url, token, label, rangeStart, rangeEnd);
        inFlightUrlRequests.set(url, pending);
        pending.finally(() => {
            if (inFlightUrlRequests.get(url) === pending) {
                inFlightUrlRequests.delete(url);
            }
        });
    }

    const result = await pending;
    return result?.data ?? null;
}

function syncRefTimeIfCurrent(gribJson) {
    const extractedRef = extractRefTimeFromJson(gribJson);
    if (extractedRef && state.currentTime === 'current') {
        state.refTime = extractedRef;
        updateActiveTimeUI();
    }
}

function handleFetchError(err, token, label, presetLabel, url, onEmpty) {
    if (token !== state.sessionToken) return;
    onEmpty?.();
    state.statusMessage = `${presetLabel}:데이터(${url})를 불러오지 못해 범례만 표시 중입니다.`;
    updateProgress(token, {
        active: false,
        phase: 'error',
        label,
        percent: 100,
        detail: `${err.message}`
    });
}

export async function fetchFlowData(flowType, token, range = [0, 100], onEmptyFlow = null) {
    const url = getEffectiveFlowUrl(flowType);
    const presetLabel = FLOW_PRESETS[flowType]?.label || flowType;
    const label = `${presetLabel} Flow`;

    try {
        updateProgress(token, {
            active: true,
            phase: 'downloading',
            label,
            percent: range[0],
            detail: '연결 중'
        });

        const gribJson = await fetchJsonWithProgress(url, token, label, range[0], range[1]);
        if (!gribJson || token !== state.sessionToken) return;

        syncRefTimeIfCurrent(gribJson);

        const resolved = resolveFlowType(url, gribJson, flowType);
        state.flowType = resolved;
        state.windTextureData = buildWindTexturePayload(gribJson, resolved);
    } catch (err) {
        state.windTextureData = null;
        handleFetchError(err, token, label, presetLabel, url, onEmptyFlow);
    }
}

export async function fetchScalarData(overlayType, token, range = [0, 100], onEmptyScalar = null) {
    if (!overlayType || overlayType === 'off') {
        state.scalarTextureData = null;
        onEmptyScalar?.();
        return;
    }

    const url = getEffectiveScalarUrl(overlayType);
    const presetLabel = SCALAR_PRESETS[overlayType]?.label || overlayType;
    const label = `${presetLabel} Scalar`;

    try {
        updateProgress(token, {
            active: true,
            phase: 'downloading',
            label,
            percent: range[0],
            detail: '스칼라 연결 중'
        });

        const gribJson = await fetchJsonWithProgress(url, token, label, range[0], range[1]);
        if (!gribJson || token !== state.sessionToken) return;

        syncRefTimeIfCurrent(gribJson);

        updateProgress(token, {
            active: true,
            phase: 'building',
            label,
            percent: Math.min(95, range[1] + 10),
            detail: '스칼라 텍스처 생성 중'
        });

        state.scalarTextureData = buildScalarTexturePayload(gribJson, overlayType);
    } catch (err) {
        state.scalarTextureData = null;
        handleFetchError(err, token, label, presetLabel, url, onEmptyScalar);
    }
}
