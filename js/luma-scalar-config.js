
export const scalarUniforms = {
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

export const SCALAR_VS = `#version 300 es
in vec2 aLonLat;
out vec2 vLonLat;

void main() {
    vLonLat = aLonLat;
    vec4 commonPos = project_position(vec4(aLonLat.x, aLonLat.y, scalarField.uAltitude, 1.0));
    gl_Position = project_common_position_to_clipspace(commonPos);
}
`;

export const SCALAR_FS = `#version 300 es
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