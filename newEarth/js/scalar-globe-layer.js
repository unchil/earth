import { Layer, project32 } from '@deck.gl/core';
import { Model, Geometry } from '@luma.gl/engine';
import { getScalarPreset, buildScaleLutTextureDataFromScale } from './flow-config.js';

const scalarUniforms = {
    name: 'scalarField',
    vs: `
        uniform scalarFieldUniforms {
            vec2 uScaleBounds;
            float uOpacity;
            float uAltitude;
        } scalarField;
    `,
    fs: `
        uniform scalarFieldUniforms {
            vec2 uScaleBounds;
            float uOpacity;
            float uAltitude;
        } scalarField;
    `,
    uniformTypes: {
        uScaleBounds: 'vec2<f32>',
        uOpacity: 'f32',
        uAltitude: 'f32'
    }
};

const SCALAR_VS = `#version 300 es
in vec2 aLonLat;
out vec2 vLonLat;

void main() {
    vLonLat = aLonLat;
    vec4 commonPos = project_position(vec4(aLonLat.x, aLonLat.y, scalarField.uAltitude, 1.0));
    gl_Position = project_common_position_to_clipspace(commonPos);
}
`;

const SCALAR_FS = `#version 300 es
precision highp float;
in vec2 vLonLat;
uniform sampler2D uScalarTex;
uniform sampler2D uColorLut;
out vec4 fragColor;

vec4 fetchScalarTexel(int ix, int iy, ivec2 texSize) {
    int wrappedX = ix % texSize.x;
    if (wrappedX < 0) wrappedX += texSize.x;
    int clampedY = clamp(iy, 0, texSize.y - 1);
    return texelFetch(uScalarTex, ivec2(wrappedX, clampedY), 0);
}
vec4 sampleScalarBilinear(vec2 lonLat) {
    float lon = mod(lonLat.x, 360.0);
    if (lon < 0.0) lon += 360.0;
    float lat = clamp(lonLat.y, -89.5, 89.5);

    float uTex = lon / 360.0;
    float vTex = (lat + 90.0) / 180.0;

    ivec2 texSize = textureSize(uScalarTex, 0);
    vec2 texelPos = vec2(uTex * float(texSize.x), vTex * float(texSize.y)) - 0.5;

    int x0 = int(floor(texelPos.x));
    int y0 = int(floor(texelPos.y));
    int x1 = x0 + 1;
    int y1 = y0 + 1;

    vec2 f = fract(texelPos);

    vec4 s00 = fetchScalarTexel(x0, y0, texSize);
    vec4 s10 = fetchScalarTexel(x1, y0, texSize);
    vec4 s01 = fetchScalarTexel(x0, y1, texSize);
    vec4 s11 = fetchScalarTexel(x1, y1, texSize);


//    float validMin = min(min(s00.z, s10.z), min(s01.z, s11.z));
//    vec4 bottom = mix(s00, s10, f.x);
//    vec4 top = mix(s01, s11, f.x);
//    vec4 sampled = mix(bottom, top, f.y);
//    sampled.z = validMin;
//    return sampled;


    // 이중선형 가중치
    float w00 = (1.0 - f.x) * (1.0 - f.y);
    float w10 = f.x * (1.0 - f.y);
    float w01 = (1.0 - f.x) * f.y;
    float w11 = f.x * f.y;

    // 1. 유효한(바다) 텍셀만 가중 평균하여 bounds[0]이 섞이는 색 왜곡 방지
    float vw00 = w00 * s00.z;
    float vw10 = w10 * s10.z;
    float vw01 = w01 * s01.z;
    float vw11 = w11 * s11.z;

    float validWeightSum = vw00 + vw10 + vw01 + vw11;
    float value = validWeightSum > 0.0001
        ? (s00.x * vw00 + s10.x * vw10 + s01.x * vw01 + s11.x * vw11) / validWeightSum
        : 0.0;

    // 2. 보간된 유효 확률(0.0 ~ 1.0)을 그대로 반환
    return vec4(value, 0.0, validWeightSum, 1.0);    
}

void main() {
    vec4 s = sampleScalarBilinear(vLonLat);
    if (s.z < 0.001 || scalarField.uOpacity <= 0.001) discard;

    float minB = scalarField.uScaleBounds.x;
    float maxB = scalarField.uScaleBounds.y;
    float span = max(maxB - minB, 0.0001);
    float norm = clamp((s.x - minB) / span, 0.0, 1.0);

    vec3 rgb = texture(uColorLut, vec2(norm, 0.5)).rgb;
    //fragColor = vec4(rgb, scalarField.uOpacity);
    // 3. hard discard 대신 smoothstep으로 경계면 페더링(안티앨리어싱) 적용
    float edgeAlpha = smoothstep(0.15, 0.85, s.z);
    fragColor = vec4(rgb, scalarField.uOpacity * edgeAlpha);

}
`;

export class ScalarGlobeLayer extends Layer {
    static layerName = 'ScalarGlobeLayer';
    static defaultProps = {
        overlayType: { type: 'string', value: 'off' },
        scalarTextureData: { type: 'object', value: null, compare: true },
        lonStep: { type: 'number', value: 1 },
        latStep: { type: 'number', value: 1 },
        altitude: { type: 'number', value: 500 },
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

    syncColorLut(props = this.props) {
        const { device } = this.context;
        const { model, colorLutTexture, activeOverlayType } = this.state;
        if (!device || !model) return;

        const overlayType = props.overlayType || 'off';
        if (overlayType === 'off') return;
        if (colorLutTexture && activeOverlayType === overlayType) return;

        colorLutTexture?.destroy?.();
        const preset = getScalarPreset(overlayType);
        const lut = buildScaleLutTextureDataFromScale(preset.scale, 256);

        const nextLut = device.createTexture({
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

        model.setBindings({ uColorLut: nextLut });
        this.setState({
            colorLutTexture: nextLut,
            activeOverlayType: overlayType
        });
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
        const geometry = this.buildSphereGrid(lonStep, latStep);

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
            scalarTexture: null,
            colorLutTexture: null,
            activeOverlayType: null,
            geoLonStep: lonStep,
            geoLatStep: latStep
        });

        this.syncColorLut(this.props);
        this.syncUniforms(this.props);
    }

    updateState({ props, oldProps, changeFlags }) {
        super.updateState({props, oldProps, changeFlags});
        const {device} = this.context;
        const {model} = this.state;

        // 줌 레벨 변화로 lonStep / latStep이 바뀌면 지오메트리 재생성
        if (
            props.lonStep !== this.state.geoLonStep ||
            props.latStep !== this.state.geoLatStep
        ) {
            const nextGeometry = this.buildSphereGrid(props.lonStep, props.latStep);
            const oldGeometry = model.geometry;
            model.setGeometry(nextGeometry);
            oldGeometry?.destroy?.();
            this.setState({
                geoLonStep: props.lonStep,
                geoLatStep: props.latStep
            });
        }

        if (props.scalarTextureData && props.scalarTextureData !== oldProps.scalarTextureData) {
            this.state.scalarTexture?.destroy?.();
            const {width, height, data} = props.scalarTextureData;
            const scalarTexture = device.createTexture({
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
            model.setBindings({uScalarTex: scalarTexture});
            this.setState({scalarTexture});
        }

        this.syncColorLut(props);
        this.syncUniforms(props);
    }

    draw() {
        const { model, scalarTexture, colorLutTexture } = this.state;
        if (!model || !scalarTexture || !colorLutTexture || this.props.overlayType === 'off') return;
        this.syncColorLut(this.props);
        this.syncUniforms(this.props);
        model.draw(this.context.renderPass);
    }

    finalizeState() {
        super.finalizeState();
        this.state.scalarTexture?.destroy?.();
        this.state.colorLutTexture?.destroy?.();
        this.state.model?.destroy?.();
    }
}
