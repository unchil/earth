import { Layer, project32 } from '@deck.gl/core';
import { Model, Geometry } from '@luma.gl/engine';
import { FLOW_PRESETS } from './flow-config.js';
import {
    LUMA_PARTICLE_CONFIG,
    particleUniforms,
    PARTICLE_VS,
    PARTICLE_FS
} from './luma-particle-config.js';

export class ParticleTrailGlobeLayer extends Layer {
    static layerName = 'ParticleTrailGlobeLayer';
    static defaultProps = {
        flowType: { type: 'string', value: 'air' },
        windTextureData: { type: 'object', value: null, compare: true },
        particleCount: { type: 'number', value: 12000, min: 100, max: 300000 },
        trailSegments: { type: 'number', value: 40, min: 2, max: 200 },
        time: { type: 'number', value: 0 },
        speedFactor: { type: 'number', value: 0.15 },
        trailStep: { type: 'number', value: 0.15 },
        cycleDuration: { type: 'number', value: 4.5 },
        trailWidth: { type: 'number', value: 1.2 },
        opacity: { type: 'number', value: 0.75 },
        speedThresholds: { type: 'array', value: [5.0, 10.0, 15.0, 22.0] },
        alphaRange: { type: 'array', value: [0.08, 1.0] },
        minDiscardAlpha: { type: 'number', value: 0.01 }
    };

    getShaders() {
        return {
            vs: PARTICLE_VS,
            fs: PARTICLE_FS,
            modules: [project32, particleUniforms]
        };
    }

    getViewportSize() {
        const vp = this.context?.viewport;
        if (vp?.width && vp?.height) {
            return [vp.width, vp.height];
        }
        const canvas = this.context?.device?.canvas;
        if (canvas?.width && canvas?.height) {
            return [canvas.width, canvas.height];
        }
        return [window.innerWidth || 1, window.innerHeight || 1];
    }

    getPreset(props = this.props) {
        const key = props.flowType === 'prog' ? 'prog' : 'air';
        return FLOW_PRESETS[key];
    }

    syncShaderUniforms(props = this.props) {
        const { model } = this.state;
        if (!model) return;

        const preset = this.getPreset(props);

        model.shaderInputs.setProps({
            particleTrail: {
                uViewportSize: this.getViewportSize(),
                uTime: props.time,
                uSpeedFactor: props.speedFactor ?? preset.speedFactor,
                uTrailStep: props.trailStep ?? preset.trailStep,
                uCycleDuration: props.cycleDuration ?? preset.cycleDuration,
                uTrailWidth: props.trailWidth ?? preset.trailWidth,
                uOpacity: props.opacity ?? preset.opacity,
                uDataType: preset.typeId,
                uSpeedThresholds: props.speedThresholds ?? preset.speedThresholds,
                uAlphaRange: props.alphaRange ?? preset.alphaRange,
                uMinDiscardAlpha: props.minDiscardAlpha ?? preset.minDiscardAlpha
            }
        });
    }

    buildGeometry(particleCount, trailSegments) {
        const { topology, quadVerts, latitudeClampFactor, speedScaleRange } = LUMA_PARTICLE_CONFIG.geometry;
        const segmentCount = particleCount * trailSegments;
        const vertexCount = segmentCount * 6;

        const quadAttr = new Float32Array(vertexCount * 2);
        const seedAttr = new Float32Array(vertexCount * 4);
        const segTAttr = new Float32Array(vertexCount);

        let vPtr = 0;
        for (let p = 0; p < particleCount; p++) {
            const initLon = Math.random() * 360 - 180;
            const initLat = ((Math.asin(Math.random() * 2 - 1) * 180) / Math.PI) * latitudeClampFactor;
            const phaseOffset = Math.random();
            const speedScale = speedScaleRange[0] + Math.random() * speedScaleRange[1];

            for (let s = 0; s < trailSegments; s++) {
                const segStartT = s / trailSegments;
                const segEndT = (s + 1) / trailSegments;

                for (let q = 0; q < 6; q++) {
                    const [qx, qy] = quadVerts[q];
                    quadAttr[vPtr * 2] = qx;
                    quadAttr[vPtr * 2 + 1] = qy;

                    seedAttr[vPtr * 4] = initLon;
                    seedAttr[vPtr * 4 + 1] = initLat;
                    seedAttr[vPtr * 4 + 2] = phaseOffset;
                    seedAttr[vPtr * 4 + 3] = speedScale;

                    segTAttr[vPtr] = qy === 0 ? segStartT : segEndT;
                    vPtr++;
                }
            }
        }

        return new Geometry({
            topology,
            vertexCount,
            attributes: {
                aQuad: { value: quadAttr, size: 2 },
                aParticleSeed: { value: seedAttr, size: 4 },
                aSegmentT: { value: segTAttr, size: 1 }
            }
        });
    }

    initializeState() {
        const { device } = this.context;
        const { particleCount, trailSegments } = this.props;

        const geometry = this.buildGeometry(particleCount, trailSegments);

        const model = new Model(device, {
            id: `${this.id}-model`,
            ...this.getShaders(),
            geometry,
            isInstanced: false,
            parameters: LUMA_PARTICLE_CONFIG.modelParameters
        });

        this.setState({
            model,
            windTexture: null,
            geoParticleCount: particleCount,
            geoTrailSegments: trailSegments
        });
    }

    updateState({ props, oldProps, changeFlags }) {
        super.updateState({ props, oldProps, changeFlags });
        const { device } = this.context;
        const { model } = this.state;

        if (
            props.particleCount !== this.state.geoParticleCount ||
            props.trailSegments !== this.state.geoTrailSegments
        ) {
            const nextGeometry = this.buildGeometry(props.particleCount, props.trailSegments);
            const oldGeometry = model.geometry;
            model.setGeometry(nextGeometry);
            oldGeometry?.destroy?.();
            this.setState({
                geoParticleCount: props.particleCount,
                geoTrailSegments: props.trailSegments
            });
        }

        if (props.windTextureData && props.windTextureData !== oldProps.windTextureData) {
            if (this.state.windTexture) {
                this.state.windTexture.destroy();
            }
            const { width, height, data } = props.windTextureData;
            const { format, sampler } = LUMA_PARTICLE_CONFIG.windTexture;
            const windTexture = device.createTexture({
                data,
                width,
                height,
                format,
                sampler
            });
            model.setBindings({ uWindTex: windTexture });
            this.setState({ windTexture });
        }

        this.syncShaderUniforms(props);
    }

    draw() {
        const { model } = this.state;
        if (!model || !this.state.windTexture) return;
        this.syncShaderUniforms(this.props);
        model.draw(this.context.renderPass);
    }

    finalizeState() {
        super.finalizeState();
        this.state.windTexture?.destroy();
        this.state.model?.destroy();
    }
}
