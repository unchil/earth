
import { FLOW_SCALAR_MAP, BASE_ENV_ENDPOINT, BASE_ENV_URL } from './constants.js';

const FLOW_KEYS = Object.keys(FLOW_SCALAR_MAP);


export function buildEnvUrl({
    time = 'current',
    mode,
    type,
    surface = 'surface',
    level = 'level'
}) {
    const params = new URLSearchParams({
        time,
        mode,
        type,
        surface,
        level
    });
    return `${BASE_ENV_ENDPOINT}?${params.toString()}`;
}

function inferModeFromScalarKey(scalarKey) {
    const prefix = scalarKey.split('_')[0];
    return FLOW_SCALAR_MAP[prefix] ? prefix : 'air';
}

export function buildFlowDataUrls(flowKeys = FLOW_KEYS, defaultAirLevel = '1000hPa') {
    return Object.fromEntries(
        flowKeys.map((flowKey) => {
            const isAir = flowKey === 'air';
            return [
                flowKey,
                buildEnvUrl({
                    mode: flowKey,
                    type: `${flowKey}_currents`,
                    surface: isAir ? 'isobaric' : 'surface',
                    level: isAir ? defaultAirLevel : 'level'
                })
            ];
        })
    );
}

export function buildScalarDataUrls(flowScalarMap = FLOW_SCALAR_MAP, defaultAirLevel = '1000hPa') {
    const entries = [];
    for (const [flowKey, scalarKeys] of Object.entries(flowScalarMap)) {
        for (const scalarKey of scalarKeys) {
            if (scalarKey === 'off') continue;
            const mode = FLOW_SCALAR_MAP[flowKey] ? flowKey : inferModeFromScalarKey(scalarKey);
            const isAir = mode === 'air';
            entries.push([
                scalarKey,
                buildEnvUrl({
                    mode,
                    type: scalarKey,
                    surface: isAir ? 'isobaric' : 'surface',
                    level: isAir ? defaultAirLevel : 'level'
                })
            ]);
        }
    }
    return Object.fromEntries(entries);
}

export function buildUrlWithParam(rawUrl, key, value) {
    if (!rawUrl || !value) return rawUrl;
    try {
        const parsed = new URL(rawUrl, window.location.origin);
        parsed.searchParams.set(key, value);
        return parsed.toString();
    } catch {
        const re = new RegExp(`([?&])${key}=[^&]*`, 'i');
        if (re.test(rawUrl)) return rawUrl.replace(re, `$1${key}=${encodeURIComponent(value)}`);
        const sep = rawUrl.includes('?') ? '&' : '?';
        return `${rawUrl}${sep}${key}=${encodeURIComponent(value)}`;
    }
}

export const buildUrlWithLevel = (rawUrl, level) => buildUrlWithParam(rawUrl, 'level', level);
export const buildUrlWithTime = (rawUrl, timeValue = 'current') => buildUrlWithParam(rawUrl, 'time', timeValue);

export function parseRefTimeToDate(raw) {
    if (!raw) return null;
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
    const str = String(raw).trim();
    const m = str.match(/^(\d{4})(\d{2})(\d{2})(\d{2})$/);
    if (m) {
        const [, y, mo, d, h] = m;
        return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), 0, 0));
    }
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDateToYYYYMMDDHH(date) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    const h = String(date.getUTCHours()).padStart(2, '0');
    return `${y}${m}${d}${h}`;
}

export function shiftTimeString(baseTimeStr, offsetHours) {
    const baseDate = parseRefTimeToDate(baseTimeStr) || new Date();
    return formatDateToYYYYMMDDHH(new Date(baseDate.getTime() + offsetHours * 3600 * 1000));
}

export function extractRefTimeFromJson(gribJson) {
    if (!gribJson) return null;
    const item = Array.isArray(gribJson) ? gribJson[0] : gribJson;
    const candidate = item?.header?.refTime ?? item?.header?.ref_time ?? item?.refTime ?? item?.ref_time ?? null;
    const dt = parseRefTimeToDate(candidate);
    return dt ? formatDateToYYYYMMDDHH(dt) : null;
}

export function normalizeLon180(lon) {
    return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function formatLatLon(lon, lat) {
    const lon180 = normalizeLon180(lon);
    return `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon180).toFixed(2)}° ${lon180 >= 0 ? 'E' : 'W'}`;
}

export function formatNavTimeText(rawTime, tzMode = 'utc') {
    if (!rawTime || rawTime === 'current') return 'current';

    const match = String(rawTime).match(/^(\d{10})(.*)$/);
    if (!match) return String(rawTime);

    const [, ymdh, suffix] = match;
    const date = parseRefTimeToDate(ymdh);
    if (!date || Number.isNaN(date.getTime())) return String(rawTime);

    const pad2 = (n) => String(n).padStart(2, '0');
    const isLocal = tzMode === 'local';
    const year = isLocal ? date.getFullYear() : date.getUTCFullYear();
    const month = pad2((isLocal ? date.getMonth() : date.getUTCMonth()) + 1);
    const day = pad2(isLocal ? date.getDate() : date.getUTCDate());
    const hour = pad2(isLocal ? date.getHours() : date.getUTCHours());

    return `${year}/${month}/${day} ${hour} hour${suffix}`;
}

export function formatTimeBadgeText(rawTime, tzMode = 'utc') {
    const tzLabel = tzMode === 'local' ? 'Local' : 'UTC';
    return `${tzLabel}:${formatNavTimeText(rawTime, tzMode)}`;
}
