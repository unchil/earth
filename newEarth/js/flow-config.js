// --- 데이터 종류('air' | 'prog' | 'flux')별 설정 프리셋 ---
// factories.js 의 typeId('air_currents' | 'prog_currents' | 'flux_currents')와 매칭됩니다.

/*
export const FLOW_PRESETS = {
    air: {
        typeId: 'air_currents',
        dataTypeCode: 0.0,
        styleCode: 0.0, // 'trail'
        label: 'Atmosphere',
        guide: {
            params: ['Atmosphere Velocity'],
            summary: '공기가 동서(U)·남북(V) 방향으로 얼마나 세게 부는지 보여줍니다. 색이 진하거나 밝을수록 강풍입니다.'
        },
        uParamNames: ['U component of wind', 'U component', 'u-component'],
        vParamNames: ['V component of wind', 'V component', 'v-component'],
        units: [
            { label: 'm/s', conversion: (x) => x, precision: 1 },
            { label: 'km/h', conversion: (x) => x * 3.6, precision: 0 },
            { label: 'kn', conversion: (x) => x * 1.943844, precision: 0 },
            { label: 'mph', conversion: (x) => x * 2.236936, precision: 0 }
        ],
        scale: {
            bounds: [0, 100],
            stops: [
                [0,   [18, 34, 88]],
                [8,   [22, 95, 220]],
                [16,  [25, 185, 215]],
                [28,  [55, 215, 135]],
                [42,  [175, 225, 65]],
                [58,  [248, 195, 40]],
                [78,  [242, 95, 30]],
                [100, [205, 30, 75]]
            ]
        },
        particles: {
            velocityScale: 1 / 60000,
            maxIntensity: 17,
            style: 'trail'
        },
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
        typeId: 'prog_currents',
        dataTypeCode: 1.0,
        styleCode: 1.0, // 'pulse'
        label: 'Ocean Prognostic',
        guide: {
            params: ['Ocean Velocity'],
            summary: '바다 표면의 해류 방향과 세기입니다. 쿠로시오·걸프스트림 같은 주요 해류의 흐름을 볼 수 있습니다.'
        },
        uParamNames: ['eastward_sea_water_velocity', 'U component'],
        vParamNames: ['northward_sea_water_velocity', 'V component'],
        units: [
            { label: 'm/s', conversion: (x) => x, precision: 2 },
            { label: 'km/h', conversion: (x) => x * 3.6, precision: 1 },
            { label: 'kn', conversion: (x) => x * 1.943844, precision: 1 },
            { label: 'mph', conversion: (x) => x * 2.236936, precision: 1 }
        ],
        scale: {
            bounds: [0, 2.5],
            stops: [
                [0.0, [18, 32, 86]],
                [0.2, [24, 95, 225]],
                [0.5, [22, 195, 220]],
                [0.8, [45, 225, 130]],
                [1.2, [245, 220, 45]],
                [1.7, [245, 125, 30]],
                [2.2, [230, 35, 55]],
                [2.5, [165, 20, 95]]
            ]
        },
        particles: {
            velocityScale: 1 / 4400,
            maxIntensity: 0.7,
            style: 'pulse'
        },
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
    },
    diag: {
        typeId: 'diag_currents',
        dataTypeCode: 3.0,
        styleCode: 1.0, // 'arrow'
        label: 'Ocean Diagnostic',
        guide: {
            params: ['Barotropic Velocity'],
            summary: '수심 전체를 평균낸 순압 해류 흐름입니다. 물기둥 전체가 함께 움직이는 큰 순환 특성을 보여줍니다.'
        },
        uParamNames: ['u_barotropic_velocity', 'U component'],
        vParamNames: ['v_barotropic_velocity', 'V component'],
        units: [
            { label: 'm/s',  conversion: (x) => x,            precision: 2 },
            { label: 'km/h', conversion: (x) => x * 3.6,      precision: 1 },
            { label: 'kn',   conversion: (x) => x * 1.943844, precision: 1 },
            { label: 'mph',  conversion: (x) => x * 2.236936, precision: 1 }
        ],
        scale: {
            bounds: [0, 1.5],
            stops: [
                [0.0,  [18, 32, 86]],
                [0.15, [24, 95, 225]],
                [0.35, [22, 195, 220]],
                [0.6,  [45, 225, 130]],
                [0.9,  [245, 220, 45]],
                [1.2,  [245, 125, 30]],
                [1.5,  [215, 30, 75]]
            ]
        },
        particles: {
            velocityScale: 1 / 4400,
            maxIntensity: 0.7,
            style: 'arrow'
        },
        particleCount: 2000000,
        trailSegments: 1,
        speedFactor: 0.5,
        trailStep: 1.0,
        cycleDuration: 3.0,
        trailWidth: 3.0,
        opacity: 0.9,
        speedThresholds: [0.05, 0.2, 0.5, 1.0],
        alphaRange: [0.25, 1.0],
        minDiscardAlpha: 0.002
    },
    flux: {
        typeId: 'flux_currents',
        dataTypeCode: 2.0,
        styleCode: 2.0, // 'stress'
        label: 'Climate Flux',
        guide: {
            params: ['Flux Velocity'],
            summary: '바람이 바다나 지표면을 밀며 전달하는 운동량 플럭스(바람 응력, N/m²)입니다. 해류를 움직이는 힘입니다.'
        },
        uParamNames: ['U-component of atmospheric surface momentum flux', 'U component'],
        vParamNames: ['V-component of atmospheric surface momentum flux', 'V component'],
        units: [
            { label: 'N/m²', conversion: (x) => x, precision: 2 }
        ],
        scale: {
            bounds: [0, 1.2],
            stops: [
                [0.0,  [18, 34, 88]],
                [0.1,  [24, 95, 220]],
                [0.25, [25, 185, 215]],
                [0.45, [55, 215, 135]],
                [0.7,  [245, 215, 45]],
                [0.95, [245, 120, 25]],
                [1.2,  [210, 35, 70]]
            ]
        },
        particles: {
            velocityScale: 1 / 12000,
            maxIntensity: 1.2,
            style: 'stress'
        },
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

 */

export const FLOW_PRESETS = {
    air: {
        typeId: 'air_currents',
        dataTypeCode: 0.0,
        styleCode: 0.0, // 'trail'
        label: '바람 (Wind)',
        guide: {
            params: ['Wind Speed & Direction'],
            summary: '하늘에서 부는 바람의 방향과 세기입니다. 밝고 붉을수록 강한 바람이나 제트기류가 흐르는 곳입니다.'
        },
        uParamNames: ['U component of wind', 'U component', 'u-component'],
        vParamNames: ['V component of wind', 'V component', 'v-component'],
        units: [
            { label: 'm/s', conversion: (x) => x, precision: 1 },
            { label: 'km/h', conversion: (x) => x * 3.6, precision: 0 },
            { label: 'kn', conversion: (x) => x * 1.943844, precision: 0 },
            { label: 'mph', conversion: (x) => x * 2.236936, precision: 0 }
        ],
        scale: {
            bounds: [0, 100],
            stops: [
                [0,   [18, 34, 88]],
                [8,   [22, 95, 220]],
                [16,  [25, 185, 215]],
                [28,  [55, 215, 135]],
                [42,  [175, 225, 65]],
                [58,  [248, 195, 40]],
                [78,  [242, 95, 30]],
                [100, [205, 30, 75]]
            ]
        },
        particles: {
            velocityScale: 1 / 60000,
            maxIntensity: 32,
            style: 'trail'
        },
        particleCount: 300000,
        trailSegments: 2,
        speedFactor: 0.03,
        trailStep: 2.0,
        cycleDuration: 6.0,
        trailWidth: 2.0,
        opacity: 0.75,
        speedThresholds: [5.0, 12.0, 20.0, 32.0],
        alphaRange: [0.08, 1.0],
        minDiscardAlpha: 0.01
    },
    prog: {
        typeId: 'prog_currents',
        dataTypeCode: 1.0,
        styleCode: 1.0, // 'pulse'
        label: '표면 해류 (Surface Currents)',
        guide: {
            params: ['Surface Ocean Currents'],
            summary: '바다 표면의 물길 흐름입니다. 쿠로시오·걸프스트림처럼 선박 항로나 수온 이동을 좌우하는 주요 해류를 보여줍니다.'
        },
        uParamNames: ['eastward_sea_water_velocity', 'U component'],
        vParamNames: ['northward_sea_water_velocity', 'V component'],
        units: [
            { label: 'm/s', conversion: (x) => x, precision: 2 },
            { label: 'km/h', conversion: (x) => x * 3.6, precision: 1 },
            { label: 'kn', conversion: (x) => x * 1.943844, precision: 1 },
            { label: 'mph', conversion: (x) => x * 2.236936, precision: 1 }
        ],
        scale: {
            bounds: [0, 2.5],
            stops: [
                [0.0, [18, 32, 86]],
                [0.2, [24, 95, 225]],
                [0.5, [22, 195, 220]],
                [0.8, [45, 225, 130]],
                [1.2, [245, 220, 45]],
                [1.7, [245, 125, 30]],
                [2.2, [230, 35, 55]],
                [2.5, [165, 20, 95]]
            ]
        },
        particles: {
            velocityScale: 1 / 4400,
            maxIntensity: 1.4,
            style: 'pulse'
        },
        particleCount: 3000000,
        trailSegments: 1,
        speedFactor: 0.05, //0.05~0.10
        trailStep: 0.5,
        cycleDuration: 3.0,
        trailWidth: 3.0,
        opacity: 0.9,
        speedThresholds: [0.15, 0.45, 0.9, 1.5],
        alphaRange: [0.25, 1.0],
        minDiscardAlpha: 0.002
    },
    diag: {
        typeId: 'diag_currents',
        dataTypeCode: 3.0,
        styleCode: 1.0, // 'arrow'
        label: '전체 해류 (Depth-Avg Currents)',
        guide: {
            params: ['Depth-Averaged Currents'],
            summary: '해수면부터 해저까지 물기둥 전체가 평균적으로 움직이는 큰 흐름입니다. 표면 바람에 의한 일시적 출렁임보다 거대 순환을 파악하기 쉽습니다.'
        },
        uParamNames: ['u_barotropic_velocity', 'U component'],
        vParamNames: ['v_barotropic_velocity', 'V component'],
        units: [
            { label: 'm/s',  conversion: (x) => x,            precision: 2 },
            { label: 'km/h', conversion: (x) => x * 3.6,      precision: 1 },
            { label: 'kn',   conversion: (x) => x * 1.943844, precision: 1 },
            { label: 'mph',  conversion: (x) => x * 2.236936, precision: 1 }
        ],
        scale: {
            bounds: [0, 1.5],
            stops: [
                [0.0,  [18, 32, 86]],
                [0.15, [24, 95, 225]],
                [0.35, [22, 195, 220]],
                [0.6,  [45, 225, 130]],
                [0.9,  [245, 220, 45]],
                [1.2,  [245, 125, 30]],
                [1.5,  [215, 30, 75]]
            ]
        },
        particles: {
            velocityScale: 1 / 4400,
            maxIntensity: 0.9,
            style: 'arrow'
        },
        particleCount: 2000000,
        trailSegments: 1,
        speedFactor: 0.06,
        trailStep: 1.0,
        cycleDuration: 3.0,
        trailWidth: 3.0,
        opacity: 0.9,
        speedThresholds: [0.1, 0.3, 0.6, 1.0],
        alphaRange: [0.25, 1.0],
        minDiscardAlpha: 0.002
    },
    flux: {
        typeId: 'flux_currents',
        dataTypeCode: 2.0,
        styleCode: 2.0, // 'stress'
        label: '바람 응력 (Wind Stress)',
        guide: {
            params: ['Surface Wind Stress'],
            summary: '바람이 바다와 땅 표면을 문지르며 미는 힘입니다. 이 힘이 쌓여 해류가 만들어지고 파도가 커집니다.'
        },
        uParamNames: ['U-component of atmospheric surface momentum flux', 'U component'],
        vParamNames: ['V-component of atmospheric surface momentum flux', 'V component'],
        units: [
            { label: 'N/m²', conversion: (x) => x, precision: 2 }
        ],
        scale: {
            bounds: [0, 1.2],
            stops: [
                [0.0,  [18, 34, 88]],
                [0.1,  [24, 95, 220]],
                [0.25, [25, 185, 215]],
                [0.45, [55, 215, 135]],
                [0.7,  [245, 215, 45]],
                [0.95, [245, 120, 25]],
                [1.2,  [210, 35, 70]]
            ]
        },
        particles: {
            velocityScale: 1 / 12000,
            maxIntensity: 0.8,
            style: 'stress'
        },
        particleCount: 3000000,
        trailSegments: 1,
        speedFactor: 0.5,
        trailStep: 1.0,
        cycleDuration: 3.0,
        trailWidth: 3.0,
        opacity: 0.9,
        speedThresholds: [0.08, 0.25, 0.5, 0.85],
        alphaRange: [0.25, 1.0],
        minDiscardAlpha: 0.002
    }
};


// --- factories.js 기반 스칼라 오버레이 프리셋 ---
export const SCALAR_PRESETS = {
    off: {
        id: 'off',
        label: 'None (Off)',
        guide: {
            params: ['Overlay Off'],
            summary: '스칼라 배경 오버레이를 끄고 입자 흐름만 표시합니다.'
        },
        units: [],
        scale: { bounds: [0, 1], stops: [[0, [0, 0, 0]], [1, [0, 0, 0]]] },
        opacity: 0
    },
    air_temperature: {
        id: 'air_temperature',
        label: 'Air Temp',
        paramNames: ['Temperature', 'air_temperature', 'TMP'],
        guide: {
            params: ['Temperature'],
            summary: '선택한 고도나 지표 부근 공기의 온도입니다. 0°C(273.15 K) 기준으로 한랭·온난 기단 분포를 파악할 수 있습니다.'
        },
        units: [
            { label: '°C', conversion: (x) => x - 273.15, precision: 1 },
            { label: '°F', conversion: (x) => x * 9 / 5 - 459.67, precision: 1 },
            { label: 'K', conversion: (x) => x, precision: 1 }
        ],
        scale: {
            bounds: [193, 328],
            stops: [
                [193.0,  [42, 12, 88]],
                [215.0,  [55, 35, 165]],
                [233.15, [35, 110, 220]],
                [255.37, [25, 185, 220]],
                [273.15, [45, 210, 145]],
                [285.15, [130, 220, 75]],
                [293.15, [245, 215, 45]],
                [303.15, [245, 130, 30]],
                [315.15, [225, 40, 50]],
                [328.0,  [135, 20, 75]]
            ]
        },
        opacity: 0.52
    },
    air_relative_humidity: {
        id: 'air_relative_humidity',
        label: 'Humidity',
        paramNames: ['relative_humidity', 'Relative Humidity', 'RH'],
        guide: {
            params: ['Relative Humidity'],
            summary: '공기가 머금을 수 있는 수증기량 대비 실제 습도 비율(%)입니다. 높을수록 구름 생성이나 비가 올 가능성이 큽니다.'
        },
        units: [
            { label: '%', conversion: (x) => x, precision: 0 }
        ],
        scale: {
            bounds: [0, 100],
            stops: [
                [0,   [195, 110, 45]],
                [20,  [235, 155, 45]],
                [40,  [240, 215, 65]],
                [60,  [95, 215, 130]],
                [75,  [35, 195, 220]],
                [85,  [30, 125, 230]],
                [95,  [45, 65, 200]],
                [100, [75, 35, 165]]
            ]
        },
        opacity: 0.52
    },
    prog_sea_surface_temperature: {
        id: 'prog_sea_surface_temperature',
        label: 'Sea Temp',
        paramNames: ['Sea Surface Temperature', 'sea_surface_temperature', 'water_temp', 'SST'],
        guide: {
            params: ['Sea Surface Temperature'],
            summary: '바닷물 표면 온도(SST)입니다. 따뜻한 난류와 차가운 한류의 경계, 해양 열파 등을 확인할 수 있습니다.'
        },
        units: [
            { label: '°C', conversion: (x) => x, precision: 1 }
        ],
        scale: {
            bounds: [-2.5, 35],
            stops: [
                [-2.5,  [38, 12, 84]],
                [-1.8,  [72, 34, 168]],
                [0.0,   [45, 130, 220]],
                [5.0,   [25, 195, 215]],
                [10.0,  [42, 210, 135]],
                [15.0,  [145, 225, 65]],
                [20.0,  [250, 220, 45]],
                [25.0,  [245, 135, 30]],
                [30.0,  [225, 45, 45]],
                [35.0,  [135, 20, 75]]
            ]
        },
        opacity: 0.56
    },
    prog_sea_surface_salinity: {
        id: 'prog_sea_surface_salinity',
        label: 'Salinity',
        paramNames: ['Sea Surface Salinity', 'sea_surface_salinity', 'salinity'],
        guide: {
            params: ['Sea Surface Salinity'],
            summary: '바다 표면의 염분 농도(psu)입니다. 큰 강물이 유입되는 연안은 낮고, 증발이 활발한 외양은 높게 나타납니다.'
        },
        units: [
            { label: 'psu', conversion: (x) => x, precision: 1 }
        ],
        scale: {
            bounds: [0, 45],
            stops: [
                [0,  [139, 90, 43]],
                [15, [110, 125, 65]],
                [25, [32, 110, 150]],
                [30, [24, 78, 196]],
                [33, [18, 165, 224]],
                [35, [35, 235, 195]],
                [37, [245, 195, 45]],
                [45, [215, 45, 95]]
            ]
        },
        opacity: 0.55
    },
    prog_baa: {
        id: 'prog_baa',
        label: 'Coral BAA',
        paramNames: ['Bleaching Alert Area', 'BAA_7D_MAX', 'baa'],
        guide: {
            params: ['Bleaching Alert Area (7-Day Max)'],
            summary: '최근 7일간 산호가 겪은 최대 열 스트레스(백화 경보 등급 0~7)입니다. 높을수록 백화·폐사 위험이 큽니다.'
        },
        units: [
            { label: 'Level', conversion: (x) => x, precision: 0 }
        ],
        scale: {
            bounds: [0, 7],
            stops: [
                [0, [38, 125, 210]],
                [1, [45, 195, 215]],
                [2, [245, 215, 45]],
                [3, [250, 165, 35]],
                [4, [240, 105, 30]],
                [5, [220, 45, 50]],
                [6, [175, 25, 85]],
                [7, [105, 15, 70]]
            ]
        },
        opacity: 0.62
    },

    diag_sea_surface_elevation: {
        id: 'diag_sea_surface_elevation',
        label: 'SSH',
        paramNames: ['Sea Surface Elevation', 'ssh', 'elevation'],
        guide: {
            params: ['Sea Surface Elevation'],
            summary: '기준면 대비 해수면 높이 차이(m)입니다. 해류 기울기나 수온·기압 변화에 따른 해수면 변동을 나타냅니다.'
        },
        units: [
            { label: 'm', conversion: (x) => x, precision: 1 }
        ],
        scale: {
            bounds: [-1.5, 1.5],
            stops: [
                [-1.5, [42, 18, 95]],
                [-0.8, [35, 75, 195]],
                [-0.3, [25, 165, 220]],
                [0.0,  [45, 215, 160]],
                [0.3,  [185, 225, 65]],
                [0.7,  [248, 195, 40]],
                [1.1,  [242, 105, 30]],
                [1.5,  [185, 25, 75]]
            ]
        },
        opacity: 0.55
    },
    diag_surface_boundary_layer_thickness: {
        id: 'diag_surface_boundary_layer_thickness',
        label: 'Boundary Layer',
        paramNames: ['Surface Boundary Layer Thickness', 'boundary_layer_thickness'],
        guide: {
            params: ['Surface Boundary Layer Thickness'],
            summary: '바람과 표면 작용의 영향을 직접 받는 바닷물 층의 두께(m)입니다.'
        },
        units: [
            { label: 'm', conversion: (x) => x, precision: 1 }
        ],
        scale: {
            bounds: [0, 300],
            stops: [
                [0,   [22, 38, 92]],
                [20,  [26, 115, 220]],
                [50,  [25, 195, 215]],
                [100, [55, 215, 130]],
                [160, [245, 215, 45]],
                [230, [245, 125, 30]],
                [300, [195, 30, 75]]
            ]
        },
        opacity: 0.55
    },
    diag_ocean_mixed_layer_thickness: {
        id: 'diag_ocean_mixed_layer_thickness',
        label: 'Mixed Layer',
        paramNames: ['Mixed Layer Thickness', 'mixed_layer_thickness'],
        guide: {
            params: ['Mixed Layer Thickness'],
            summary: '수온과 밀도가 비교적 고르게 섞여 있는 해양 혼합층 깊이(m)입니다. 깊을수록 열 저장 용량이 큽니다.'
        },
        units: [
            { label: 'm', conversion: (x) => x, precision: 1 }
        ],
        scale: {
            bounds: [0, 300],
            stops: [
                [0,   [22, 38, 92]],
                [20,  [26, 115, 220]],
                [50,  [25, 195, 215]],
                [100, [55, 215, 130]],
                [160, [245, 215, 45]],
                [230, [245, 125, 30]],
                [300, [195, 30, 75]]
            ]
        },
        opacity: 0.55
    },

    flux_slhtf: {
        id: 'flux_slhtf',
        label: 'Latent Heat',
        paramNames: ['Latent Heat Net Flux', 'slhtf', 'LHTFL'],
        guide: {
            params: ['Latent Heat Net Flux'],
            summary: '증발과 응결 과정에서 오가는 잠열 플럭스(W/m²)입니다. 양수(+)면 증발로 열이 방출되고, 음수(-)면 응결 등 반대 방향을 뜻합니다.'
        },
        units: [
            { label: 'W/m²', conversion: (x) => x, precision: 0 }
        ],
        scale: {
            bounds: [-150, 450],
            stops: [
                [-150, [48, 28, 130]],
                [-50,  [35, 110, 220]],
                [0,    [35, 195, 215]],
                [100,  [75, 215, 130]],
                [220,  [245, 215, 45]],
                [340,  [245, 125, 30]],
                [450,  [210, 35, 70]]
            ]
        },
        opacity: 0.54
    },
    flux_ishf: {
        id: 'flux_ishf',
        label: 'Sensible Heat',
        paramNames: ['Sensible Heat Net Flux', 'ishf', 'SHTFL'],
        guide: {
            params: ['Sensible Heat Net Flux'],
            summary: '온도 차이에 의해 지표와 대기 사이에 직접 주고받는 현열 플럭스(W/m²)입니다.'
        },
        units: [
            { label: 'W/m²', conversion: (x) => x, precision: 0 }
        ],
        scale: {
            bounds: [-100, 350],
            stops: [
                [-100, [45, 22, 115]],
                [-30,  [32, 115, 220]],
                [0,    [30, 195, 215]],
                [70,   [75, 215, 130]],
                [150,  [245, 215, 45]],
                [250,  [245, 125, 30]],
                [350,  [210, 35, 70]]
            ]
        },
        opacity: 0.54
    },
    flux_siconc: {
        id: 'flux_siconc',
        label: 'Ice Cover',
        paramNames: ['siconc', 'Ice Cover', 'Sea Ice Concentration', 'ICEC'],
        guide: {
            params: ['Glaciers Coverage'],
            summary: '기후 플럭스(CFS) 자료 기준 해빙 면적 비율입니다. 0~1(또는 0~100%) 범위로 얼음 분포를 보여줍니다.'
        },
        units: [
            { label: '%', conversion: (x) => x * 100, precision: 0 },
            { label: '', conversion: (x) => x, precision: 2 }
        ],
        scale: {
            bounds: [0, 1],
            stops: [
                [0.0,  [18, 42, 110]],
                [0.15, [28, 95, 200]],
                [0.55, [45, 155, 235]],
                [0.75, [120, 210, 245]],
                [1.0,  [245, 250, 255]]
            ]
        },
        opacity: 0.58
    },
    flux_sithick: {
        id: 'flux_sithick',
        label: 'Ice Thickness',
        paramNames: ['sithick', 'Ice Thickness', 'ICETK'],
        guide: {
            params: ['Glaciers Thickness'],
            summary: '기후 플럭스(CFS) 자료 기준 해빙 두께(m)입니다.'
        },
        units: [
            { label: 'm', conversion: (x) => x, precision: 2 },
            { label: 'cm', conversion: (x) => x * 100, precision: 0 }
        ],
        scale: {
            bounds: [0, 3],
            stops: [
                [0.0, [18, 42, 110]],
                [0.5, [28, 95, 200]],
                [1.2, [45, 155, 235]],
                [2.0, [120, 210, 245]],
                [3.0, [245, 250, 255]]
            ]
        },
        opacity: 0.58
    }
};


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
        particles: preset.particles ? { ...preset.particles } : null,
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
