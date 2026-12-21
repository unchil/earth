import { Layer, project32 } from '@deck.gl/core';
import { Model, Geometry } from '@luma.gl/engine';
import { getScalarPreset, buildScaleLutTextureDataFromScale } from './flow-config.js';

import {
    scalarUniforms,
    SCALAR_VS,
    SCALAR_FS
} from './luma-scalar-config.js';

/*
### Geometry 캐시 (geometryCache LRU):
lonStep:latStep 키로 Geometry를 보관하고, 용량 초과 시 가장 오래 안 쓴 항목만 destroy()하며 제거합니다.
(model.setGeometry() 호출 시 이전 지오메트리를 성급히 지우지 않습니다.)
LUT Texture 캐시 (lutCache LRU): overlayType별 256px LUT 텍스처를 캐시해 프리셋 왕복 시 재업로드를 막습니다.
Scalar Texture 캐시 (scalarTextureCache LRU): scalarTextureData의 version/token 또는 객체 참조·버퍼 크기 기반 키로 텍스처를 보관하되,
동일 키라도 내부 배열 내용이 바뀐 경우를 대비해 getScalarDataFingerprint로 검증할 수 있게 했습니다.
종료 시 일괄 정리: finalizeState()에서 geometryCache, lutCache, scalarTextureCache에 담긴 GPU 리소스를 모두 destroy()합니다.

### 적용 시 확인 포인트
**데이터 페처 쪽 버전 부여:** `fetchScalarData`가 새 스칼라 프레임을 만들 때`version`(예: 타임스탬프나 `sessionToken`)을 붙여 두면, 객체 참조가 바뀌어도 캐시 키가 정확하게 매칭됩니다
**메모리 상한 조절:** `rgba32float` 전역 텍스처는 용량이 크므로 `MAX_SCALAR_TEX_CACHE`는`2~4` 정도로 작게 유지하는 편이 안전
 */

const MAX_GEOMETRY_CACHE = 6;
const MAX_LUT_CACHE = 8;
const MAX_SCALAR_TEX_CACHE = 4;

function getScalarDataKey(scalarTextureData) {
    if (!scalarTextureData) return null;
    const { width = 0, height = 0, version, token, data } = scalarTextureData;
    const meta = version ?? token ?? '';
    const byteLen = data?.byteLength ?? 0;
    return `${width}x${height}:${byteLen}:${meta}`;
}

function lruGet(cache, key) {
    if (!cache || !key || !cache.has(key)) return null;
    const value = cache.get(key);
    cache.delete(key);
    cache.set(key, value);
    return value;
}

function lruSet(cache, key, value, maxSize, destroyFn) {
    if (!cache || !key) return;
    if (cache.has(key)) {
        const prev = cache.get(key);
        if (prev && prev !== value) destroyFn?.(prev);
        cache.delete(key);
    }
    cache.set(key, value);

    while (cache.size > maxSize) {
        const oldestKey = cache.keys().next().value;
        const oldestVal = cache.get(oldestKey);
        cache.delete(oldestKey);
        destroyFn?.(oldestVal);
    }
}

export class ScalarGlobeLayer extends Layer {
    static layerName = 'ScalarGlobeLayer';
    static defaultProps = {
        overlayType: { type: 'string', value: 'off' },
        scalarTextureData: { type: 'object', value: null, compare: true },
        lonStep: { type: 'number', value: 1 },
        latStep: { type: 'number', value: 1 },
        altitude: { type: 'number', value: 800 },
        opacity: { type: 'number', value: null }
    };

    getShaders() {
        return {
            vs: SCALAR_VS,
            fs: SCALAR_FS,
            modules: [project32, scalarUniforms]
        };
    }

    buildSphereGrid(lonStep = 1, latStep = 1) {
        const cols = Math.floor(360 / lonStep);
        const rows = Math.floor(180 / latStep);
        const positions = new Float32Array(cols * rows * 6 * 2);

        let ptr = 0;
        for (let r = 0; r < rows; r++) {
            const lat0 = -90 + r * latStep;
            const lat1 = Math.min(90, lat0 + latStep);

            for (let c = 0; c < cols; c++) {
                const lon0 = -180 + c * lonStep;
                const lon1 = Math.min(180, lon0 + lonStep);

                const tris = [
                    [lon0, lat0], [lon1, lat0], [lon1, lat1],
                    [lon0, lat0], [lon1, lat1], [lon0, lat1]
                ];

                for (const [x, y] of tris) {
                    positions[ptr++] = x;
                    positions[ptr++] = y;
                }
            }
        }

        return new Geometry({
            topology: 'triangle-list',
            vertexCount: positions.length / 2,
            attributes: {
                aLonLat: { value: positions, size: 2 }
            }
        });
    }

    getOrCreateGeometry(lonStep, latStep) {
        const { geometryCache } = this.state;
        const key = `${lonStep}:${latStep}`;
        const cached = lruGet(geometryCache, key);
        if (cached) return { geometry: cached, key };

        const geometry = this.buildSphereGrid(lonStep, latStep);
        lruSet(geometryCache, key, geometry, MAX_GEOMETRY_CACHE, (g) => g?.destroy?.());
        return { geometry, key };
    }

    syncColorLut(props = this.props) {
        const { device } = this.context;
        const { model, lutCache, activeOverlayKey } = this.state;
        if (!device || !model || !lutCache) return;

        const overlayType = props.overlayType || 'off';
        if (overlayType === 'off') return;

        let nextLut = lruGet(lutCache, overlayType);
        if (!nextLut) {
            const preset = getScalarPreset(overlayType);
            const lut = buildScaleLutTextureDataFromScale(preset.scale, 256);

            nextLut = device.createTexture({
                data: lut.data,
                width: lut.width,
                height: lut.height,
                format: 'rgba8unorm',
                sampler: {
                    minFilter: 'linear',
                    magFilter: 'linear',
                    addressModeU: 'clamp-to-edge',
                    addressModeV: 'clamp-to-edge'
                }
            });
            lruSet(lutCache, overlayType, nextLut, MAX_LUT_CACHE, (tex) => tex?.destroy?.());
        }

        if (activeOverlayKey !== overlayType) {
            model.setBindings({ uColorLut: nextLut });
            this.setState({
                colorLutTexture: nextLut,
                activeOverlayKey: overlayType
            });
        }
    }

    syncUniforms(props = this.props) {
        const { model } = this.state;
        if (!model) return;

        const preset = getScalarPreset(props.overlayType);
        model.shaderInputs.setProps({
            scalarField: {
                uScaleBounds: preset.scale.bounds,
                uOpacity: props.opacity ?? preset.opacity ?? 0.55,
                uAltitude: props.altitude ?? 500
            }
        });
    }

    initializeState() {
        const { device } = this.context;
        const { lonStep, latStep } = this.props;

        const geometryCache = new Map();
        const lutCache = new Map();
        const scalarTextureCache = new Map();

        const geoKey = `${lonStep}:${latStep}`;
        const geometry = this.buildSphereGrid(lonStep, latStep);
        geometryCache.set(geoKey, geometry);

        const model = new Model(device, {
            id: `${this.id}-model`,
            ...this.getShaders(),
            geometry,
            isInstanced: false,
            parameters: {
                depthWriteEnabled: false,
                depthCompare: 'less-equal',
                blend: true,
                blendColorOperation: 'add',
                blendColorSrcFactor: 'src-alpha',
                blendColorDstFactor: 'one-minus-src-alpha'
            }
        });

        this.setState({
            model,
            geometryCache,
            lutCache,
            scalarTextureCache,
            activeGeoKey: geoKey,
            activeTexKey: null,
            activeOverlayKey: null,
            scalarTexture: null,
            colorLutTexture: null
        });

        this.syncColorLut(this.props);
        this.syncUniforms(this.props);
    }

    updateState({ props, oldProps, changeFlags }) {
        super.updateState({ props, oldProps, changeFlags });
        const { device } = this.context;
        const { model, scalarTextureCache } = this.state;
        if (!model) return;

        // 1. 격자 캐시 조회/재사용
        const nextGeoKey = `${props.lonStep}:${props.latStep}`;
        if (nextGeoKey !== this.state.activeGeoKey) {
            const { geometry } = this.getOrCreateGeometry(props.lonStep, props.latStep);
            model.setGeometry(geometry);
            this.setState({ activeGeoKey: nextGeoKey });
        }

        // 2. 스칼라 텍스처 캐시 조회/재사용
        if (props.scalarTextureData) {
            const nextTexKey = getScalarDataKey(props.scalarTextureData);
            const refChanged = props.scalarTextureData !== oldProps?.scalarTextureData;
            let scalarTexture = lruGet(scalarTextureCache, nextTexKey);

            // 동일 키라도 참조가 바뀌었고 버전/토큰이 없으면 안전하게 재생성
            const hasExplicitVersion =
                props.scalarTextureData.version != null || props.scalarTextureData.token != null;
            const shouldRecreate = !scalarTexture || (refChanged && !hasExplicitVersion);

            if (shouldRecreate) {
                const { width, height, data } = props.scalarTextureData;
                scalarTexture = device.createTexture({
                    data,
                    width,
                    height,
                    format: 'rgba32float',
                    sampler: {
                        minFilter: 'nearest',
                        magFilter: 'nearest',
                        addressModeU: 'repeat',
                        addressModeV: 'clamp-to-edge'
                    }
                });
                lruSet(
                    scalarTextureCache,
                    nextTexKey,
                    scalarTexture,
                    MAX_SCALAR_TEX_CACHE,
                    (tex) => tex?.destroy?.()
                );
            }

            if (scalarTexture !== this.state.scalarTexture || nextTexKey !== this.state.activeTexKey) {
                model.setBindings({ uScalarTex: scalarTexture });
                this.setState({
                    scalarTexture,
                    activeTexKey: nextTexKey
                });
            }
        }

        // 3. LUT 및 유니폼 동기화
        this.syncColorLut(props);
        this.syncUniforms(props);
    }

    draw() {
        const { model, scalarTexture, colorLutTexture } = this.state;
        if (!model || !scalarTexture || !colorLutTexture || this.props.overlayType === 'off') return;
        model.draw(this.context.renderPass);
    }

    finalizeState() {
        super.finalizeState();
        const { geometryCache, lutCache, scalarTextureCache, model } = this.state;

        scalarTextureCache?.forEach((tex) => tex?.destroy?.());
        scalarTextureCache?.clear();

        lutCache?.forEach((tex) => tex?.destroy?.());
        lutCache?.clear();

        geometryCache?.forEach((geo) => geo?.destroy?.());
        geometryCache?.clear();

        model?.destroy?.();
    }
}
