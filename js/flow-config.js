import { FLOW_PRESETS, SCALAR_PRESETS } from './app-config.js';


export function getFlowPreset(flowType = 'air') {
    if (FLOW_PRESETS[flowType]) return FLOW_PRESETS[flowType];
    const matchedByTypeId = Object.values(FLOW_PRESETS).find((p) => p.typeId === flowType);
    return matchedByTypeId || FLOW_PRESETS.air;
}

export function getScalarPreset(overlayType = 'off') {
    return SCALAR_PRESETS[overlayType] || SCALAR_PRESETS.off;
}

export function resolveFlowType(dataUrl, gribJson = [], explicitType = null) {
    if (explicitType && FLOW_PRESETS[explicitType]) {
        return explicitType;
    }
    if (explicitType) {
        const keyById = Object.keys(FLOW_PRESETS).find((k) => FLOW_PRESETS[k].typeId === explicitType);
        if (keyById) return keyById;
    }

    const lowerUrl = (dataUrl || '').toLowerCase();
    if (lowerUrl.includes('flux')) return 'flux';
    if (lowerUrl.includes('diag')) return 'diag';
    if (lowerUrl.includes('prog')) return 'prog';

    const hasFluxParam = Array.isArray(gribJson) && gribJson.some((d) => {
        const p = (d.header?.parameterName || '').toLowerCase();
        return p.includes('momentum flux') || p.includes('flux_currents');
    });
    if (hasFluxParam) return 'flux';

    const hasCurrentParam = Array.isArray(gribJson) && gribJson.some((d) => {
        const p = (d.header?.parameterName || '').toLowerCase();
        return p.includes('sea_water_velocity') || p.includes('prog');
    });
    return hasCurrentParam ? 'prog' : 'air';
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function clamp01(v) {
    return Math.max(0, Math.min(1, v));
}

export function normalizeToBounds(value, bounds = [0, 1]) {
    const [minVal, maxVal] = bounds;
    if (!Number.isFinite(value) || maxVal === minVal) return 0;
    return clamp01((value - minVal) / (maxVal - minVal));
}

export function sampleColorFromScale(value, scale) {
    const stops = scale?.stops || [];
    if (stops.length === 0) return [128, 128, 128];
    if (value <= stops[0][0]) return [...stops[0][1]];
    if (value >= stops[stops.length - 1][0]) return [...stops[stops.length - 1][1]];

    for (let i = 0; i < stops.length - 1; i++) {
        const [v0, c0] = stops[i];
        const [v1, c1] = stops[i + 1];
        if (value >= v0 && value <= v1) {
            const t = v1 === v0 ? 0 : (value - v0) / (v1 - v0);
            return [
                Math.round(lerp(c0[0], c1[0], t)),
                Math.round(lerp(c0[1], c1[1], t)),
                Math.round(lerp(c0[2], c1[2], t))
            ];
        }
    }
    return [...stops[stops.length - 1][1]];
}

export function buildLegendModelFromPreset(preset, unitIndex = 0, mode = 'flow') {
    const [minBound, maxBound] = preset.scale.bounds;
    const span = maxBound - minBound || 1;
    const stops = preset.scale.stops;
    const units = preset.units && preset.units.length > 0
        ? preset.units
        : [{ label: '', conversion: (x) => x, precision: 1 }];
    const unit = units[unitIndex] || units[0];

    const cssStops = stops.map(([val, [r, g, b]]) => {
        const pct = (clamp01((val - minBound) / span) * 100).toFixed(1);
        return `rgb(${r}, ${g}, ${b}) ${pct}%`;
    });

    const ticks = stops.map(([val, [r, g, b]]) => {
        const ratio = clamp01((val - minBound) / span);
        const converted = unit.conversion(val);
        return {
            rawValue: val,
            value: Number(converted.toFixed(unit.precision)),
            formattedValue: `${converted.toFixed(unit.precision)}${unit.label ? ` ${unit.label}` : ''}`,
            ratio,
            percent: Number((ratio * 100).toFixed(1)),
            rgb: [r, g, b],
            hex: `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
        };
    });

    return {
        mode,
        key: preset.id || preset.typeId,
        typeId: preset.typeId || preset.id,
        label: preset.label,
        title: preset.guide?.params?.[0] || preset.label,
        summary: preset.guide?.summary || '',
        unitLabel: unit.label,
        units,
        bounds: [minBound, maxBound],
        convertedBounds: [
            Number(unit.conversion(minBound).toFixed(unit.precision)),
            Number(unit.conversion(maxBound).toFixed(unit.precision))
        ],
        cssGradient: `linear-gradient(90deg, ${cssStops.join(', ')})`,
        particleCount: preset.particleCount ?? null,
        ticks
    };
}

export function buildLegendModel(flowType = 'air', unitIndex = 0) {
    return buildLegendModelFromPreset(getFlowPreset(flowType), unitIndex, 'flow');
}

export function buildScalarLegendModel(overlayType = 'air_temperature', unitIndex = 0) {
    return buildLegendModelFromPreset(getScalarPreset(overlayType), unitIndex, 'scalar');
}

export function buildScaleLutTextureDataFromScale(scale, width = 256) {
    const [minVal, maxVal] = scale?.bounds || [0, 1];
    const data = new Uint8Array(width * 4);

    for (let i = 0; i < width; i++) {
        const t = width > 1 ? i / (width - 1) : 0;
        const val = lerp(minVal, maxVal, t);
        const [r, g, b] = sampleColorFromScale(val, scale);
        const idx = i * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
    }

    return {
        width,
        height: 1,
        bounds: [minVal, maxVal],
        data
    };
}

export function buildScaleLutTextureData(flowType = 'air', width = 256) {
    const preset = getFlowPreset(flowType);
    return buildScaleLutTextureDataFromScale(preset.scale, width);
}

function findComponent(gribJson, candidates = []) {
    if (!Array.isArray(gribJson)) return null;
    for (const key of candidates) {
        const lowerKey = key.toLowerCase();
        const found = gribJson.find((d) => (d.header?.parameterName || '').toLowerCase().includes(lowerKey));
        if (found) return found;
    }
    return null;
}

// --- GRIB2-JSON / 해류 JSON -> Float32 RGBA 텍스처 데이터 변환 ---
export function buildWindTexturePayload(gribJson, flowType = 'air') {
    const preset = getFlowPreset(flowType);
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
            rgba[dstIdx + 3] = normalizeToBounds(speed, preset.scale.bounds);
        }
    }

    return {
        flowType,
        typeId: preset.typeId,
        bounds: preset.scale.bounds,
        particles: preset.particles,
        width: nx,
        height: ny,
        lo1,
        la1,
        dx,
        dy,
        data: rgba
    };
}

// --- GRIB2-JSON / 스칼라 JSON -> Float32 RGBA 텍스처 데이터 변환 ---
export function buildScalarTexturePayload(gribJson, overlayType = 'air_temperature') {
    const preset = getScalarPreset(overlayType);
    if (!preset || preset.id === 'off') return null;

    const record = findComponent(gribJson, preset.paramNames) || (Array.isArray(gribJson) ? gribJson[0] : null);
    if (!record?.header || !record?.data) {
        throw new Error(`스칼라 오버레이(${overlayType})에 사용할 유효한 레코드를 찾을 수 없습니다.`);
    }

    const { nx, ny, lo1, la1, dx, dy } = record.header;
    const values = record.data;
    const rgba = new Float32Array(nx * ny * 4);

    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            const srcIdx = j * nx + i;
            const dstRow = ny - 1 - j;
            const dstIdx = (dstRow * nx + i) * 4;

            const raw = values[srcIdx];
            const valid = Number.isFinite(raw);
            const val = valid ? raw : preset.scale.bounds[0];

            rgba[dstIdx] = val;
            rgba[dstIdx + 1] = normalizeToBounds(val, preset.scale.bounds);
            rgba[dstIdx + 2] = valid ? 1.0 : 0.0;
            rgba[dstIdx + 3] = 1.0;
        }
    }


    return {
        overlayType: preset.id,
        bounds: preset.scale.bounds,
        width: nx,
        height: ny,
        lo1,
        la1,
        dx,
        dy,
        data: rgba
    };
}


function wrapLon360(lon) {
    const m = lon % 360;
    return m < 0 ? m + 360 : m;
}

function sampleFloatGridBilinear(payload, lon, lat, channelCount = 4) {
    if (!payload?.data || !payload.width || !payload.height) return null;

    const { width, height, data } = payload;
    const lon360 = wrapLon360(lon);
    const clampedLat = Math.max(-89.5, Math.min(89.5, lat));

    const uTex = lon360 / 360.0;
    const vTex = (clampedLat + 90.0) / 180.0;

    const gx = uTex * width - 0.5;
    const gy = vTex * height - 0.5;

    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;

    const sampleTexel = (ix, iy) => {
        const wx = ((ix % width) + width) % width;
        const wy = Math.max(0, Math.min(height - 1, iy));
        const base = (wy * width + wx) * channelCount;
        const out = new Array(channelCount);
        for (let c = 0; c < channelCount; c++) {
            out[c] = data[base + c];
        }
        return out;
    };

    const t00 = sampleTexel(x0, y0);
    const t10 = sampleTexel(x0 + 1, y0);
    const t01 = sampleTexel(x0, y1(y0));
    const t11 = sampleTexel(x0 + 1, y1(y0));

    function y1(y) {
        return y + 1;
    }

    const result = new Array(channelCount);
    for (let c = 0; c < channelCount; c++) {
        const bottom = lerp(t00[c], t10[c], fx);
        const top = lerp(t01[c], t11[c], fx);
        result[c] = lerp(bottom, top, fy);
    }
    return result;
}

function formatUnitValue(rawValue, units = [], unitIndex = 0) {
    if (!Number.isFinite(rawValue)) return { formatted: 'N/A', label: '' };
    const unit = units[unitIndex] || units[0] || { label: '', conversion: (x) => x, precision: 1 };
    const converted = unit.conversion(rawValue);
    const label = unit.label || 'ratio';
    return {
        formatted: `${converted.toFixed(unit.precision)} ${label}`.trim(),
        label
    };
}

/**
 * 클릭 좌표(lon, lat)에서 FLOW 텍스처의 U, V, Speed 및 단위 변환 정보를 반환합니다.
 */
export function sampleFlowAtLonLat(windTextureData, flowType = 'air', lon, lat, unitIndex = 0) {
    const sampled = sampleFloatGridBilinear(windTextureData, lon, lat, 4);
    if (!sampled) return null;

    const [u, v, speed] = sampled;
    const preset = getFlowPreset(flowType);
    const primary = formatUnitValue(speed, preset.units, unitIndex);
    const conversions = (preset.units || []).map((uDef, idx) => formatUnitValue(speed, preset.units, idx));

    return {
        typeId: preset.typeId,
        label: preset.label,
        u,
        v,
        speed,
        primary,
        conversions
    };
}

/**
 * 클릭 좌표(lon, lat)에서 SCALAR 텍스처의 값 및 단위 변환 정보를 반환합니다.
 */
export function sampleScalarAtLonLat(scalarTextureData, overlayType, lon, lat, unitIndex = 0) {
    const preset = getScalarPreset(overlayType);
    if (!preset || preset.id === 'off') return null;

    const sampled = sampleFloatGridBilinear(scalarTextureData, lon, lat, 4);
    if (!sampled) return null;

    const [rawValue, , validFlag] = sampled;
    const valid = validFlag >= 0.5 && Number.isFinite(rawValue);
    const primary = valid ? formatUnitValue(rawValue, preset.units, unitIndex) : { formatted: 'N/A', label: '' };
    const conversions = valid
        ? (preset.units || []).map((uDef, idx) => formatUnitValue(rawValue, preset.units, idx))
        : [];

    return {
        id: preset.id,
        label: preset.label,
        valid,
        rawValue,
        primary,
        conversions
    };
}
