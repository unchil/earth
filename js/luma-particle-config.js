export const LUMA_PARTICLE_CONFIG = {
    modelParameters: {
        depthWriteEnabled: false,
        depthCompare: 'less-equal',
        blend: true,
        blendColorOperation: 'add',
        blendColorSrcFactor: 'src-alpha',
        blendColorDstFactor: 'one-minus-src-alpha'
    },
    windTexture: {
        format: 'rgba32float',
        sampler: {
            minFilter: 'nearest',
            magFilter: 'nearest',
            addressModeU: 'repeat',
            addressModeV: 'clamp-to-edge'
        }
    },
    colorLutTexture: {
        format: 'rgba8unorm',
        sampler: {
            minFilter: 'linear',
            magFilter: 'linear',
            addressModeU: 'clamp-to-edge',
            addressModeV: 'clamp-to-edge'
        }
    },
    geometry: {
        topology: 'triangle-list',
        quadVerts: [
            [-1, 0], [1, 0], [1, 1],
            [-1, 0], [1, 1], [-1, 1]
        ],
        latitudeClampFactor: 0.95,
        speedScaleRange: [0.85, 0.3]
    }
};

export const particleUniforms = {
    name: 'particleTrail',
    vs: `
        uniform particleTrailUniforms {
            vec2 uViewportSize;
            float uTime;
            float uSpeedFactor;
            float uTrailStep;
            float uCycleDuration;
            float uTrailWidth;
            float uOpacity;
            float uDataType;
            float uStyleCode;
            float uVelocityScale;
            float uMaxIntensity;
            vec2 uScaleBounds;
            vec4 uSpeedThresholds;
            vec2 uAlphaRange;
            float uMinDiscardAlpha;
        } particleTrail;
    `,
    fs: `
        uniform particleTrailUniforms {
            vec2 uViewportSize;
            float uTime;
            float uSpeedFactor;
            float uTrailStep;
            float uCycleDuration;
            float uTrailWidth;
            float uOpacity;
            float uDataType;
            float uStyleCode;
            float uVelocityScale;
            float uMaxIntensity;
            vec2 uScaleBounds;
            vec4 uSpeedThresholds;
            vec2 uAlphaRange;
            float uMinDiscardAlpha;
        } particleTrail;
    `,
    uniformTypes: {
        uViewportSize: 'vec2<f32>',
        uTime: 'f32',
        uSpeedFactor: 'f32',
        uTrailStep: 'f32',
        uCycleDuration: 'f32',
        uTrailWidth: 'f32',
        uOpacity: 'f32',
        uDataType: 'f32',
        uStyleCode: 'f32',
        uVelocityScale: 'f32',
        uMaxIntensity: 'f32',
        uScaleBounds: 'vec2<f32>',
        uSpeedThresholds: 'vec4<f32>',
        uAlphaRange: 'vec2<f32>',
        uMinDiscardAlpha: 'f32'
    }
};

export const PARTICLE_VS = `#version 300 es
in vec2 aQuad;           // x: [-1..1] 선 폭 방향, y: [0..1] 세그먼트 시작~끝
in vec4 aParticleSeed;   // x: initLon, y: initLat, z: phaseOffset, w: speedScale
in float aSegmentT;      // 0.0 (선두) ~ 1.0 (꼬리 끝)

uniform sampler2D uWindTex;
uniform sampler2D uColorLut;
out vec4 vColor;

vec2 fetchWindTexel(int ix, int iy, ivec2 texSize) {
    int wrappedX = ix % texSize.x;
    if (wrappedX < 0) wrappedX += texSize.x;
    int clampedY = clamp(iy, 0, texSize.y - 1);
    return texelFetch(uWindTex, ivec2(wrappedX, clampedY), 0).xy;
}

vec2 sampleWind(vec2 lonLat) {
    float lon = mod(lonLat.x, 360.0);
    if (lon < 0.0) lon += 360.0;
    float lat = clamp(lonLat.y, -89.5, 89.5);

    float uTex = lon / 360.0;
    float vTex = (lat + 90.0) / 180.0;

    ivec2 texSize = textureSize(uWindTex, 0);
    vec2 texelPos = vec2(uTex * float(texSize.x), vTex * float(texSize.y)) - 0.5;

    int x0 = int(floor(texelPos.x));
    int y0 = int(floor(texelPos.y));
    int x1 = x0 + 1;
    int y1 = y0 + 1;

    vec2 f = fract(texelPos);

    vec2 v00 = fetchWindTexel(x0, y0, texSize);
    vec2 v10 = fetchWindTexel(x1, y0, texSize);
    vec2 v01 = fetchWindTexel(x0, y1, texSize);
    vec2 v11 = fetchWindTexel(x1, y1, texSize);

    vec2 bottom = mix(v00, v10, f.x);
    vec2 top = mix(v01, v11, f.x);
    return mix(bottom, top, f.y);
}

vec2 advectLonLat(vec2 baseLonLat, float ageSec, float speedGain) {
    float cosLat = max(0.18, cos(radians(baseLonLat.y)));
    vec2 uv = sampleWind(baseLonLat);
    // velocityScale을 반영해 데이터셋별 이동 스케일을 맞춤
    float scaleBoost = max(0.05, particleTrail.uVelocityScale * 60000.0);
    float gain = particleTrail.uSpeedFactor * speedGain * scaleBoost * ageSec;
    float dLon = (uv.x * gain) / cosLat;
    float dLat = uv.y * gain;
    return vec2(baseLonLat.x + dLon, clamp(baseLonLat.y + dLat, -86.0, 86.0));
}

vec3 speedToRgbFromBounds(float speed) {
    float minB = particleTrail.uScaleBounds.x;
    float maxB = particleTrail.uScaleBounds.y;
    float span = max(maxB - minB, 0.0001);
    float norm = clamp((speed - minB) / span, 0.0, 1.0);
    return texture(uColorLut, vec2(norm, 0.5)).rgb;
}

float computeIntensityAlpha(float speed, float lifeNorm, float segT) {
    float aMin = particleTrail.uAlphaRange.x;
    float aMax = particleTrail.uAlphaRange.y;
    float maxI = max(particleTrail.uMaxIntensity, 0.0001);
    float intensityRatio = clamp(speed / maxI, 0.0, 1.0);

    // styleCode: 0 = trail, 1 = pulse, 2 = stress
    //if (abs(particleTrail.uStyleCode - 1.0) < 0.25) {
    //    float pulseWave = 0.65 + 0.35 * sin(lifeNorm * 12.5663706 - segT * 4.0);
    //    return mix(aMin, aMax, intensityRatio) * pulseWave;
    //}
    //if (abs(particleTrail.uStyleCode - 2.0) < 0.25) {
    //    float stressBoost = pow(intensityRatio, 0.7);
    //    return mix(aMin * 0.7, min(1.15, aMax * 1.15), stressBoost);
    //}

    vec4 th = particleTrail.uSpeedThresholds;
    if (speed < th.x) return aMin;
    if (speed < th.y) return mix(aMin, aMax, 0.30);
    if (speed < th.z) return mix(aMin, aMax, 0.82);
    if (speed >= th.w) return min(1.15, aMax * 1.15);
    return aMax;
}

void main() {
    float cycle = particleTrail.uCycleDuration;
    float localPhase = mod(particleTrail.uTime + aParticleSeed.z * cycle, cycle);
    float lifeNorm = localPhase / cycle;

    float lifeEnvelope = sin(lifeNorm * 3.14159265);
    float segT = mix(0.0, aSegmentT, aQuad.y);

    float segOffset = segT * particleTrail.uTrailStep;
    float evalAge = max(0.0, localPhase - segOffset);

    vec2 lonLat = advectLonLat(aParticleSeed.xy, evalAge, aParticleSeed.w);
    vec2 headUv = sampleWind(advectLonLat(aParticleSeed.xy, localPhase, aParticleSeed.w));
    float speed = length(headUv);

    float bandAlpha = computeIntensityAlpha(speed, lifeNorm, segT);
    float trailFade = pow(1.0 - segT, 1.2);

    vec3 worldPos = vec3(lonLat.x, lonLat.y, 1500.0);
    vec4 commonPos = project_position(vec4(worldPos, 1.0));

    vec4 clipPos = project_common_position_to_clipspace(commonPos);
    float widthScale = mix(1.0, 0.35, segT);
    vec2 pixelOffset = vec2(aQuad.x * particleTrail.uTrailWidth * widthScale * 0.5);
    vec2 viewportSize = max(particleTrail.uViewportSize, vec2(1.0));
    clipPos.xy += (pixelOffset / viewportSize) * clipPos.w * 2.0;

    gl_Position = clipPos;

    float finalAlpha = clamp(
        lifeEnvelope * trailFade * bandAlpha * particleTrail.uOpacity,
        0.0,
        1.0
    );
    vColor = vec4(speedToRgbFromBounds(speed), finalAlpha);
}
`;

export const PARTICLE_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;

void main() {
    if (vColor.a < particleTrail.uMinDiscardAlpha) discard;
    fragColor = vColor;
}
`;
