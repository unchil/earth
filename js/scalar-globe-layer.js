import { Layer, project32 } from '@deck.gl/core';
import { Model, Geometry } from '@luma.gl/engine';
import { getScalarPreset, buildScaleLutTextureDataFromScale } from './flow-config.js';

import {
    scalarUniforms,
    SCALAR_VS,
    SCALAR_FS
} from './luma-scalar-config.js';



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
