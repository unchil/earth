// --- 데이터 종류('air' | 'prog')별 설정 프리셋 ---
export const FLOW_PRESETS = {
    air: {
        typeId: 0.0,
        uParamNames: ['U component', 'u-component'],
        vParamNames: ['V component', 'v-component'],
        particleCount: 300000,
        trailSegments: 2,
        speedFactor: 0.03,
        trailStep: 2.0,
        cycleDuration: 6.0,
        trailWidth: 2.0,
        opacity: 0.75,
        speedThresholds: [5.0, 10.0, 15.0, 22.0],
        alphaRange: [0.08, 1.0],
        minDiscardAlpha: 0.01
    },
    prog: {
        typeId: 1.0,
        uParamNames: ['eastward_sea_water_velocity', 'U component'],
        vParamNames: ['northward_sea_water_velocity', 'V component'],
        particleCount: 3000000,
        trailSegments: 1,
        speedFactor: 0.5,
        trailStep: 1.0,
        cycleDuration: 3.0,
        trailWidth: 3.0,
        opacity: 0.9,
        speedThresholds: [0.05, 0.2, 0.5, 1.0],
        alphaRange: [0.25, 1.0],
        minDiscardAlpha: 0.002
    }
};

export function resolveFlowType(dataUrl, gribJson = [], explicitType = null) {
    if (explicitType === 'air' || explicitType === 'prog') {
        return explicitType;
    }
    const lowerUrl = (dataUrl || '').toLowerCase();
    if (lowerUrl.includes('prog')) {
        return 'prog';
    }
    const hasCurrentParam = Array.isArray(gribJson) && gribJson.some((d) => {
        const p = (d.header?.parameterName || '').toLowerCase();
        return p.includes('sea_water_velocity') || p.includes('prog');
    });
    return hasCurrentParam ? 'prog' : 'air';
}

function findComponent(gribJson, candidates) {
    for (const key of candidates) {
        const lowerKey = key.toLowerCase();
        const found = gribJson.find((d) => (d.header?.parameterName || '').toLowerCase().includes(lowerKey));
        if (found) return found;
    }
    return null;
}

// --- GRIB2-JSON / 해류 JSON -> Float32 RGBA 텍스처 데이터 변환 ---
export function buildWindTexturePayload(gribJson, flowType = 'air') {
    const preset = FLOW_PRESETS[flowType] || FLOW_PRESETS.air;
    const fallbackPreset = flowType === 'prog' ? FLOW_PRESETS.air : FLOW_PRESETS.prog;

    const uComp =
        findComponent(gribJson, preset.uParamNames) ||
        findComponent(gribJson, fallbackPreset.uParamNames);
    const vComp =
        findComponent(gribJson, preset.vParamNames) ||
        findComponent(gribJson, fallbackPreset.vParamNames);

    const header = (uComp || vComp)?.header;
    if (!header) {
        throw new Error('유효한 U/V 속도 성분의 header를 찾을 수 없습니다.');
    }

    const { nx, ny, lo1, la1, dx, dy } = header;
    const uData = uComp ? uComp.data : new Float32Array(nx * ny);
    const vData = vComp ? vComp.data : new Float32Array(nx * ny);

    // R: U (m/s), G: V (m/s), B: Speed (m/s), A: 1.0
    const rgba = new Float32Array(nx * ny * 4);
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            const srcIdx = j * nx + i;
            const dstRow = ny - 1 - j;
            const dstIdx = (dstRow * nx + i) * 4;

            const rawU = uData[srcIdx];
            const rawV = vData[srcIdx];
            const u = Number.isFinite(rawU) ? rawU : 0;
            const v = Number.isFinite(rawV) ? rawV : 0;
            const speed = Math.hypot(u, v);

            rgba[dstIdx] = u;
            rgba[dstIdx + 1] = v;
            rgba[dstIdx + 2] = speed;
            rgba[dstIdx + 3] = 1.0;
        }
    }

    return {
        flowType,
        width: nx,
        height: ny,
        lo1,
        la1,
        dx,
        dy,
        data: rgba
    };
}
