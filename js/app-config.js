import { AIR_HEIGHT_LEVELS, FLOW_SCALAR_MAP } from './constants.js';
import { buildFlowDataUrls, buildScalarDataUrls } from './time-url-utils.js';

export const APP_CONFIG = {
    containerId: 'map',
    legendId: 'legend',
    controlsId: 'controls',
    inspectorId: 'inspector',
    defaultFlowType: 'air',
    defaultOverlayType: 'off',
    defaultAirLevel: '850hPa',
    defaultUnitIndex: 0,
    dataUrls:  buildFlowDataUrls(),
    scalarDataUrls: buildScalarDataUrls(),
    globe: { id: 'globe', resolution: 2 },
    initialViewState: { longitude: 127.0, latitude: 37.5, zoom: 2.2, pitch: 0, bearing: 0 },
    autoRotate: {
        enabled: false,       // 초기 상태: 멈춤 (false)
        degPerSecond: 10.0     // 1초에 1도씩 자전
    },
    introZoom: {
        enabled: true,
        startLongitude: 0.0,
        startLatitude: 0.0,
        startZoom: 0.25,
        targetLongitude: 127.0,
        targetLatitude: 37.5,
        targetZoom: 2.0,
        durationMs: 3800,
        speed: 1.0
    }
};




// --- 데이터 종류('air' | 'prog' |'diag' | 'flux')별 설정 프리셋 ---

export const FLOW_PRESETS = {
    air: {
        typeId: 'air_currents',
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

        particleCount: 300000,
        trailSegments: 2,
        speedFactor: 0.03,
        trailStep: 2.0,
        cycleDuration: 6.0,
        trailWidth: 2.0,
        opacity: 0.9,
        speedThresholds: [5.0, 12.0, 20.0, 32.0],
        alphaRange: [0.08, 1.0],
        minDiscardAlpha: 0.01
    },
    prog: {
        typeId: 'prog_currents',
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

        particleCount: 600000,
        trailSegments: 2,
        speedFactor: 0.35,
        trailStep: 6.0,
        cycleDuration: 3.0,
        trailWidth: 2.0,
        opacity: 0.9,
        speedThresholds: [0.0, 0.5, 1.5, 2.5],
        alphaRange: [0.25, 1.0],
        minDiscardAlpha: 0.002
    },
    diag: {
        typeId: 'diag_currents',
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

        particleCount: 600000,
        trailSegments: 2,
        speedFactor: 0.55,
        trailStep: 6.0,
        cycleDuration: 3.0,
        trailWidth: 4.0,
        opacity: 0.9,
        speedThresholds: [0.0, 0.5, 0.15, 0.25],
        alphaRange: [0.25, 1.0],
        minDiscardAlpha: 0.002
    },
    flux: {
        typeId: 'flux_currents',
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

        particleCount: 600000,
        trailSegments: 2,
        speedFactor: 0.25,
        trailStep: 6.0,
        cycleDuration: 3.0,
        trailWidth: 2.0,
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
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
        opacity: 0.35
    }
};
