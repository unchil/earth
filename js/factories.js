var FACTORIES = window.FACTORIES = (function () {
    "use strict";

    var context = window.productFactoryContext;

    return {
        "air_currents": {
            create: function(attr) {
                return context.buildProduct({
                    field: "vector",
                    type: "air",
                    guide: {
                        params: ["Atmosphere Velocity"],
                        summary: "공기가 동서(U)·남북(V) 방향으로 얼마나 세게 부는지 보여줍니다. 색이 진하거나 밝을수록 강풍입니다."
                    },
                    description: context.localize({
                        name: {en: "Air"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr,  "air_currents") ],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: context.bilinearInterpolateVector,
                            data: function(i) {
                                return [uData[i], vData[i]];
                            }
                        }
                    },
                    units: [
                        {label: "km/h", conversion: function(x) { return x * 3.6; },      precision: 0},
                        {label: "m/s",  conversion: function(x) { return x; },            precision: 1},
                        {label: "kn",   conversion: function(x) { return x * 1.943844; }, precision: 0},
                        {label: "mph",  conversion: function(x) { return x * 2.236936; }, precision: 0}
                    ],
                    scale: {
                        bounds: [0, 100],
                        gradient: µ.segmentedColorScale([
                            [0,   [18, 34, 88]],
                            [8,   [22, 95, 220]],
                            [16,  [25, 185, 215]],
                            [28,  [55, 215, 135]],
                            [42,  [175, 225, 65]],
                            [58,  [248, 195, 40]],
                            [78,  [242, 95, 30]],
                            [100, [205, 30, 75]]
                        ])
                    },
                    particles: {velocityScale: 1/60000, maxIntensity: 17, style: "trail"}
                });
            }
        } ,
        "air_temperature": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "air_temperature",
                    guide: {
                        params: ["Temperature"],
                        summary: "선택한 고도나 지표 부근 공기의 온도입니다. 0°C(273.15 K) 기준으로 한랭·온난 기단 분포를 파악할 수 있습니다."
                    },
                    description: context.localize({
                        name: {en: "Temperature"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "°C", conversion: function(x) { return x - 273.15; },       precision: 1},
                        {label: "°F", conversion: function(x) { return x * 9/5 - 459.67; }, precision: 1},
                        {label: "K",  conversion: function(x) { return x; },                precision: 1}
                    ],
                    scale: {
                        bounds: [193, 328],
                        gradient: µ.segmentedColorScale([
                            [193.0,  [42, 12, 88]],     // 193.0 K (-80.15°C): 극한 한랭 상층/극지방 (딥 퍼플-인디고)
                            [215.0,  [55, 35, 165]],    // 215.0 K (-58.15°C): 강추위 (바이올렛 블루)
                            [233.15, [35, 110, 220]],   // 233.15 K (-40.0°C): -40°C 기준 (로열 블루)
                            [255.37, [25, 185, 220]],   // 255.37 K (-17.78°C / 0°F): 한랭 공기 (시안)
                            [273.15, [45, 210, 145]],   // 273.15 K (0.0°C): 결빙/빙점 기준선 (에메랄드/청록)
                            [285.15, [130, 220, 75]],   // 285.15 K (12.0°C): 서늘~온대 (옐로우 그린)
                            [293.15, [245, 215, 45]],   // 293.15 K (20.0°C): 온화한 기온 (옐로우)
                            [303.15, [245, 130, 30]],   // 303.15 K (30.0°C): 더운 기온/여름 (오렌지)
                            [315.15, [225, 40, 50]],    // 315.15 K (42.0°C): 폭염 (레드)
                            [328.0,  [135, 20, 75]]     // 328.0 K (54.85°C): 최고 상한 (다크 크림슨/마젠타)
                        ])

                    }
                });
            }
        },
        "relative_humidity": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "relative_humidity",
                    guide: {
                        params: ["Relative Humidity"],
                        summary: "공기가 머금을 수 있는 수증기량 대비 실제 습도 비율(%)입니다. 높을수록 구름 생성이나 비가 올 가능성이 큽니다."
                    },
                    description: context.localize({
                        name: {en: "Relative Humidity"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        };
                    },
                    units: [
                        {label: "%", conversion: function(x) { return x; }, precision: 0}
                    ],
                    scale: {
                        bounds: [0, 100],
                        gradient: µ.segmentedColorScale([
                            [0,   [195, 110, 45]],   //  0%: 매우 건조 (웜 브라운/앰버)
                            [20,  [235, 155, 45]],   // 20%: 건조 (오렌지)
                            [40,  [240, 215, 65]],   // 40%: 다소 건조~보통 (옐로우)
                            [60,  [95, 215, 130]],   // 60%: 보통~다습 진입 (에메랄드/그린)
                            [75,  [35, 195, 220]],   // 75%: 다습 (시안)
                            [85,  [30, 125, 230]],   // 85%: 고습 (스카이/로열 블루)
                            [95,  [45, 65, 200]],    // 95%: 포화 근접 (딥 블루)
                            [100, [75, 35, 165]]     // 100%: 최대 포화 (인디고/바이올렛)
                        ])
                    }
                });
            }
        },

        "prog_currents": {
            create: function(attr) {
                return context.buildProduct({
                    date: context.gfsDate(attr),
                    field: "vector",
                    type: "prog_currents",
                    guide: {
                        params: ["Ocean Velocity"],
                        summary: "바다 표면의 해류 방향과 세기입니다. 쿠로시오·걸프스트림 같은 주요 해류의 흐름을 볼 수 있습니다."
                    },
                    description: context.localize({
                        name: {en: "Ocean"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr,  "prog_currents") ],

                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: context.bilinearInterpolateVector,
                            data: function(i) {
                                var u = uData[i], v = vData[i];
                                return µ.isValue(u) && µ.isValue(v) ? [u, v] : null;
                            }
                        }
                    },
                    units: [
                        {label: "m/s",  conversion: function(x) { return x; },            precision: 2},
                        {label: "km/h", conversion: function(x) { return x * 3.6; },      precision: 1},
                        {label: "kn",   conversion: function(x) { return x * 1.943844; }, precision: 1},
                        {label: "mph",  conversion: function(x) { return x * 2.236936; }, precision: 1}
                    ],
                    scale: {
                        bounds: [0, 2.5],
                        gradient: µ.segmentedColorScale([
                            [0.0,  [18, 32, 86]],     // 0.0: 정체/극미약 (딥 네이비-블루)
                            [0.2,  [24, 95, 225]],    // 0.2: 약한 흐름 (로열 블루)
                            [0.5,  [22, 195, 220]],   // 0.5: 완만한 흐름 (시안/청록)
                            [0.8,  [45, 225, 130]],   // 0.8: 보통 유속 (에메랄드 그린)
                            [1.2,  [245, 220, 45]],   // 1.2: 다소 빠른 흐름 (옐로우)
                            [1.7,  [245, 125, 30]],   // 1.7: 강한 해류 (오렌지)
                            [2.2,  [230, 35, 55]],    // 2.2: 매우 강한 해류 (레드)
                            [2.5,  [165, 20, 95]]     // 2.5: 최대 상한 (크림슨/마젠타)
                        ])
                    },
                    particles: {velocityScale: 1/4400, maxIntensity: 0.7, style: "pulse"}
                });
            }
        },
        "prog_sea_surface_temperature": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "prog_sea_surface_temperature",
                    guide: {
                        params: ["Sea Surface Temperature"],
                        summary: "바닷물 표면 온도(SST)입니다. 따뜻한 난류와 차가운 한류의 경계, 해양 열파 등을 확인할 수 있습니다."
                    },
                    description: context.localize({
                        name: {en: "Temperature"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "°C", conversion: function(x) { return x ; },       precision: 1}
                    ],
                    scale: {
                        bounds: [-2.5, 35],
                        gradient: µ.segmentedColorScale([
                            [-2.5,  [38, 12, 84]],     // -2.5°C: 극저수온/결빙 임계 (딥 퍼플-인디고)
                            [-1.8,  [72, 34, 168]],    // -1.8°C: 해수 빙점 부근 (바이올렛 블루)
                            [0.0,   [45, 130, 220]],   //  0.0°C: 어는점 기준선 (선명한 블루)
                            [5.0,   [25, 195, 215]],   //  5.0°C: 한랭 해역 (시안/청록)
                            [10.0,  [42, 210, 135]],   // 10.0°C: 냉온대 해역 (에메랄드/그린)
                            [15.0,  [145, 225, 65]],   // 15.0°C: 온대 중간수온 (옐로우 그린)
                            [20.0,  [250, 220, 45]],   // 20.0°C: 난수 진입 (옐로우)
                            [25.0,  [245, 135, 30]],   // 25.0°C: 난류/아열대 (오렌지)
                            [30.0,  [225, 45, 45]],    // 30.0°C: 고수온 (레드)
                            [35.0,  [135, 20, 75]]     // 35.0°C: 최고 수온 상한 (다크 크림슨/마젠타)
                        ])
                    }
                });
            }
        },
        "prog_sea_surface_salinity": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "prog_sea_surface_salinity",
                    guide: {
                        params: ["Sea Surface Salinity"],
                        summary: "바다 표면의 염분 농도(psu)입니다. 큰 강물이 유입되는 연안은 낮고, 증발이 활발한 외양은 높게 나타납니다."
                    },
                    description: context.localize({
                        name: {en: "Salinity"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "psu", conversion: function(x) { return x ; },    precision: 1},
                    ],
                    scale: {
                        bounds: [0, 45],
                        gradient: µ.segmentedColorScale([
                            [0,  [139, 90, 43]],    // 0: 담수/하구 토사 톤 (갈색)
                            [15, [110, 125, 65]],   // 15: 저염분 연안 (올리브)
                            [25, [32, 110, 150]],   // 25: 기수/연안 혼합수 (청록)
                            [30, [24, 78, 196]],    // 30: 연안~외양 경계 (딥 블루)
                            [33, [18, 165, 224]],   // 33: 외양 진입 (스카이/시안 블루)
                            [35, [35, 235, 195]],   // 35: 표준 해수 부근 (청록-민트 포인트)
                            [37, [245, 195, 45]],   // 37: 고염분 (앰버/옐로우)
                            [45, [215, 45, 95]]     // 45: 최고 염분 (크림슨/마젠타)
                        ])
                    }
                });
            }
        },

        "prog_baa": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "prog_baa",
                    guide: {
                        params: ["Bleaching Alert Area (7-Day Max)"],
                        summary: "최근 7일간 산호가 겪은 최대 열 스트레스(백화 경보 등급 0~7)입니다. 높을수록 백화·폐사 위험이 큽니다."
                    },
                    description: context.localize({
                        name: {en: "Bleaching Alert Area"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;

                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                //data(i)에서 육지/마스크(null, undefined, NaN 등 유효하지 않은 값)를 null로 걸러내야 주변 유효 값과 섞여 육지 경계나 마스크 영역에 잘못된 보간 값이 생기는 것을 막을 수 있습니다.
                                return data[i];
                                //return µ.isValue(data[i]) ? data[i] : 0.0;
                            }
                        }
                    },
                    units: [
                        {label: "Level", conversion: function(x) { return x; }, precision: 0}
                    ],
                    scale: {
                        bounds: [0, 7],
                        gradient: µ.segmentedColorScale([
                            [0, [38, 125, 210]],
                            [1, [45, 195, 215]],
                            [2, [245, 215, 45]],
                            [3, [250, 165, 35]],
                            [4, [240, 105, 30]],
                            [5, [220, 45, 50]],
                            [6, [175, 25, 85]],
                            [7, [105, 15, 70]]
                        ])
                    }
                });
            }
        },
        //순압 유속 (barotropic velocity). 해수면부터 해저면까지 수심 전체에 대해 수직 평균(depth-averaged)을 취한 유속입니다.
        // 밀도 성층화에 의한 수직적인 유속 차이(경압 성분, baroclinic)를 제외한, 해수면 경사나 기압 차이에 의해 물기둥 전체가 동일하게 움직이는 흐름을 나타냅니다.
        //barotropic_currents (u_barotropic_velocity + v_barotropic_velocity, 단위: m/s)
        //(단일 성분 스칼라 오버레이로 별도 노출할 경우 bounds: [-1.5, 1.5]로 두고 0을 중립색으로 잡는 대칭 스케일을 권장합니다.)
        "diag_currents": {
            create: function(attr) {
                return context.buildProduct({
                    date: context.gfsDate(attr),
                    field: "vector",
                    type: "diag_currents",
                    guide: {
                        params: ["Barotropic Velocity"],
                        summary: "수심 전체를 평균낸 순압 해류 흐름입니다. 물기둥 전체가 함께 움직이는 큰 순환 특성을 보여줍니다."
                    },
                    description: context.localize({
                        name: {en: "Ocean"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr,  "diag_currents") ],

                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: context.bilinearInterpolateVector,
                            data: function(i) {
                                var u = uData[i], v = vData[i];
                                return µ.isValue(u) && µ.isValue(v) ? [u, v] : null;
                            }
                        }
                    },
                    units: [
                        {label: "m/s",  conversion: function(x) { return x; },            precision: 2},
                        {label: "km/h", conversion: function(x) { return x * 3.6; },      precision: 1},
                        {label: "kn",   conversion: function(x) { return x * 1.943844; }, precision: 1},
                        {label: "mph",  conversion: function(x) { return x * 2.236936; }, precision: 1}
                    ],
                    scale: {
                        bounds: [0, 1.5],
                        gradient: µ.segmentedColorScale([
                            [0.0,  [18, 32, 86]],     // 0.00 m/s: 정체/극미약 (딥 네이비-블루)
                            [0.15, [24, 95, 225]],    // 0.15 m/s: 약한 순압 흐름 (로열 블루)
                            [0.35, [22, 195, 220]],   // 0.35 m/s: 완만한 흐름 (시안/청록)
                            [0.6,  [45, 225, 130]],   // 0.60 m/s: 보통 순압 유속 (에메랄드 그린)
                            [0.9,  [245, 220, 45]],   // 0.90 m/s: 다소 빠른 흐름 (옐로우)
                            [1.2,  [245, 125, 30]],   // 1.20 m/s: 강한 순압 흐름 (오렌지)
                            [1.5,  [215, 30, 75]]     // 1.50 m/s: 최대 상한 (크림슨/마젠타)
                        ])
                    },
                    particles: {velocityScale: 1/4400, maxIntensity: 0.7, style: "arrow"}
                });
            }
        },
        //ssh (해수면 고도 / Sea Surface Height, 단위: m)
        "diag_sea_surface_elevation": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "diag_sea_surface_elevation",
                    guide: {
                        params: ["Sea Surface Elevation"],
                        summary: "기준면 대비 해수면 높이 차이(m)입니다. 해류 기울기나 수온·기압 변화에 따른 해수면 변동을 나타납니다."
                    },
                    description: context.localize({
                        name: {en: "Height"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "m", conversion: function(x) { return x ; },    precision: 1},
                    ],
                    scale: {
                        bounds: [-1.5, 1.5],
                        gradient: µ.segmentedColorScale([
                            [-1.5, [42, 18, 95]],     // -1.5 m: 강한 부(-) 이상/저수위 (딥 퍼플-인디고)
                            [-0.8, [35, 75, 195]],    // -0.8 m: 부(-) 편차 (로열 블루)
                            [-0.3, [25, 165, 220]],   // -0.3 m: 약한 부(-) 편차 (스카이/시안 블루)
                            [0.0,  [45, 215, 160]],   //  0.0 m: 기준면 중립 (에메랄드/민트)
                            [0.3,  [185, 225, 65]],   // +0.3 m: 약한 정(+) 편차 (옐로우 그린)
                            [0.7,  [248, 195, 40]],   // +0.7 m: 정(+) 편차/난수역·해류 경도 (옐로우)
                            [1.1,  [242, 105, 30]],   // +1.1 m: 높은 해수면 이상 (오렌지)
                            [1.5,  [185, 25, 75]]     // +1.5 m: 최대 상한 (크림슨/마젠타)
                        ])
                    }
                });
            }
        },
        //surface_boundary_layer_thickness (표면 경계층 두께, 단위: m)
        "diag_surface_boundary_layer_thickness": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "diag_surface_boundary_layer_thickness",
                    guide: {
                        params: ["Surface Boundary Layer Thickness"],
                        summary: "바람과 표면 작용의 영향을 직접 받는 바닷물 층의 두께(m)입니다."
                    },
                    description: context.localize({
                        name: {en: "BoundaryLayerThickness"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "m", conversion: function(x) { return x ; },    precision: 1},
                    ],
                    scale: {
                        bounds: [0, 300],
                        gradient: µ.segmentedColorScale([
                            [0,   [22, 38, 92]],     //   0 m: 매우 얇은 경계층 (딥 인디고-블루)
                            [20,  [26, 115, 220]],   //  20 m: 얕은 경계층 (로열 블루)
                            [50,  [25, 195, 215]],   //  50 m: 일반 상부 경계층 (시안/청록)
                            [100, [55, 215, 130]],   // 100 m: 중간 두께 (에메랄드 그린)
                            [160, [245, 215, 45]],   // 160 m: 다소 깊은 경계층 (옐로우)
                            [230, [245, 125, 30]],   // 230 m: 깊은 혼합/경계층 (오렌지)
                            [300, [195, 30, 75]]     // 300 m: 심층 경계층 상한 (크림슨/마젠타)
                        ])
                    }
                });
            }
        },
        //mixed_layer_thickness (혼합층 두께 / MLD, 단위: m)
        "diag_ocean_mixed_layer_thickness": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "diag_ocean_mixed_layer_thickness",
                    guide: {
                        params: ["Mixed Layer Thickness"],
                        summary: "수온과 밀도가 비교적 고르게 섞여 있는 해양 혼합층 깊이(m)입니다. 깊을수록 열 저장 용량이 큽니다."
                    },
                    description: context.localize({
                        name: {en: "MixedLayerThickness"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "m", conversion: function(x) { return x ; },    precision: 1},
                    ],
                    scale: {
                        bounds: [0, 300],
                        gradient: µ.segmentedColorScale([
                            [0,   [22, 38, 92]],     //   0 m: 극얕은 혼합층 (딥 인디고-블루)
                            [20,  [26, 115, 220]],   //  20 m: 얕은 MLD / 강한 성층 (로열 블루)
                            [50,  [25, 195, 215]],   //  50 m: 보통 MLD (시안/청록)
                            [100, [55, 215, 130]],   // 100 m: 중간 MLD (에메랄드 그린)
                            [160, [245, 215, 45]],   // 160 m: 다소 깊은 MLD (옐로우)
                            [230, [245, 125, 30]],   // 230 m: 깊은 MLD (오렌지)
                            [300, [195, 30, 75]]     // 300 m: 최대 상한 (크림슨/마젠타)
                        ])
                    }
                });
            }
        },

        "ice_currents": {
            create: function(attr) {
                return context.buildProduct({
                    field: "vector",
                    type: "ice_currents",
                    guide: {
                        params: ["Glaciers Velocity"],
                        summary: "극지방 바다 얼음(해빙)이 바람과 해류를 타고 이동하는 속도와 방향입니다."
                    },
                    description: context.localize({
                        name: {en: "Ice"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr,   "ice_currents") ],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: context.bilinearInterpolateVector,
                            data: function(i) {
                                var u = uData[i], v = vData[i];
                                return µ.isValue(u) && µ.isValue(v) ? [u, v] : null;
                            }
                        }
                    },
                    units: [
                        {label: "m/s",  conversion: function(x) { return x; },            precision: 2},
                        {label: "km/h", conversion: function(x) { return x * 3.6; },      precision: 1},
                        {label: "kn",   conversion: function(x) { return x * 1.943844; }, precision: 1},
                        {label: "mph",  conversion: function(x) { return x * 2.236936; }, precision: 1}
                    ],
                    scale: {
                        bounds: [0, 1.5],
                        gradient: µ.segmentedColorScale([
                            [0.0,  [22, 36, 92]],     // 0.0 m/s: 정체/극미약 (딥 인디고-블루)
                            [0.15, [25, 110, 225]],   // 0.15 m/s: 미약한 표류 (로열 블루)
                            [0.35, [24, 195, 215]],   // 0.35 m/s: 약한~보통 표류 (시안)
                            [0.6,  [55, 220, 125]],   // 0.6 m/s: 보통 이동 (에메랄드 그린)
                            [0.9,  [245, 215, 45]],   // 0.9 m/s: 다소 빠른 표류 (옐로우)
                            [1.2,  [245, 120, 25]],   // 1.2 m/s: 빠른 유빙 이동 (오렌지)
                            [1.5,  [220, 35, 65]]     // 1.5 m/s: 최대 상한 (크림슨/레드)
                        ])
                    },
                    particles: {velocityScale: 1/4400, maxIntensity: 0.7, style: "buoy" }
                });
            }
        },
        "ice_temperature": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "ice_temperature",
                    guide: {
                        params: ["Glaciers Temperature"],
                        summary: "바다 얼음 표면의 온도입니다. 어는점(0°C)에 가까울수록 얼음이 녹기 쉬운 상태입니다."
                    },
                    description: context.localize({
                        name: {en: "Temperature"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "°C", conversion: function(x) { return x ; },       precision: 1},
                        {label: "°F", conversion: function(x) { return  (x * 1.8) + 32; }, precision: 1},
                        {label: "K",  conversion: function(x) { return x + 273.15; },  precision: 1}
                    ],
                    scale: {
                        bounds: [-40, 0],
                        gradient: µ.segmentedColorScale([
                            [-40, [45, 15, 95]],     // -40°C: 극저온 (딥 퍼플-인디고)
                            [-30, [50, 45, 175]],    // -30°C: 매우 낮은 해빙 온도 (바이올렛 블루)
                            [-22, [30, 125, 225]],   // -22°C: 강추위 해빙 (로열/스카이 블루)
                            [-15, [25, 195, 215]],   // -15°C: 중저온 해빙 (시안/청록)
                            [-10, [65, 215, 130]],   // -10°C: 중간 온도 (에메랄드 그린)
                            [-5,  [245, 215, 45]],   //  -5°C: 융해 전이 (옐로우)
                            [-2,  [245, 125, 30]],   //  -2°C: 해수 빙점 부근 (오렌지)
                            [0,   [215, 35, 65]]     //   0°C: 어는점/융해 상한 (크림슨/레드)
                        ])
                    }
                });
            }
        },
        "ice_coverage": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "ice_coverage",
                    guide: {
                        params: ["Glaciers Coverage"],
                        summary: "해당 구역이 바다 얼음으로 덮인 비율(0~1)입니다. 1에 가까울수록 빽빽하게 얼어 있습니다."
                    },
                    description: context.localize({
                        name: {en: "Coverage"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "", conversion: function(x) { return x ; },       precision: 1}
                    ],
                    scale: {
                        bounds: [0, 1],
                        gradient: µ.segmentedColorScale([
                            [0.0, [18, 42, 110]],
                            [0.15, [28, 95, 200]],
                            [0.55, [45, 155, 235]],
                            [0.75, [120, 210, 245]],
                            [1.0, [245, 250, 255]]
                        ])
                    }
                });
            }
        },
        "ice_thickness": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "ice_thickness",
                    guide: {
                        params: ["Glaciers Thickness"],
                        summary: "바다 얼음의 두께(m)입니다. 두꺼울수록 계절 변화에도 잘 녹지 않는 다년생 얼음일 가능성이 높습니다."
                    },
                    description: context.localize({
                        name: {en: "Thickness"},
                        qualifier: {en: " @ " + context.describeSurface(attr)}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType)],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        }
                    },
                    units: [
                        {label: "m", conversion: function(x) { return x ; },       precision: 1}
                    ],
                    scale: {
                        bounds: [0, 3],
                        gradient: µ.segmentedColorScale([
                            [0.0, [18, 42, 110]],
                            [0.5, [28, 95, 200]],
                            [1.2, [45, 155, 235]],
                            [2.0, [120, 210, 245]],
                            [3.0, [245, 250, 255]]
                        ])
                    }
                });
            }
        },



        // UFLX + VFLX 결합 벡터 (Momentum Flux / Wind Stress, 단위: N/m^2)
        "flux_currents": {
            create: function(attr) {
                return context.buildProduct({
                    field: "vector",
                    type: "flux_currents",
                    guide: {
                        params: ["Flux Velocity"],
                        summary: "바람이 바다나 지표면을 밀며 전달하는 운동량 플럭스(바람 응력, N/m²)입니다. 해류를 움직이는 힘입니다."
                    },
                    description: context.localize({
                        name: {en: "Climate Flux"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr,  "flux_currents") ],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: context.bilinearInterpolateVector,
                            data: function(i) {
                                var u = uData[i], v = vData[i];
                                return µ.isValue(u) && µ.isValue(v) ? [u, v] : null;
                            }
                        };
                    },
                    units: [
                        {label: "N/m²", conversion: function(x) { return x; }, precision: 2}
                    ],
                    scale: {
                        bounds: [0, 1.2],
                        gradient: µ.segmentedColorScale([
                            [0.0,  [18, 34, 88]],     // 0.00 N/m²: 정온/극미약 응력 (딥 인디고-블루)
                            [0.1,  [24, 95, 220]],    // 0.10 N/m²: 약한 표면 응력 (로열 블루)
                            [0.25, [25, 185, 215]],   // 0.25 N/m²: 완만한 응력 (시안)
                            [0.45, [55, 215, 135]],   // 0.45 N/m²: 보통 응력 (에메랄드 그린)
                            [0.7,  [245, 215, 45]],   // 0.70 N/m²: 강한 무역풍·편서풍 응력 (옐로우)
                            [0.95, [245, 120, 25]],   // 0.95 N/m²: 매우 강한 응력 (오렌지)
                            [1.2,  [210, 35, 70]]     // 1.20 N/m²: 폭풍급 최대 응력 상한 (크림슨/레드)
                        ])
                    },
                    particles: {velocityScale: 1/12000, maxIntensity: 1.2, style: "stress"}

                });
            }
        },

        // LHTFL 스칼라 (Latent Heat Net Flux, 단위: W/m^2)
        "flux_slhtf": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "flux_slhtf",
                    guide: {
                        params: ["Latent Heat Net Flux"],
                        summary: "증발과 응결 과정에서 오가는 잠열 플럭스(W/m²)입니다. 양수(+)면 증발로 열이 방출되고, 음수(-)면 응결 등 반대 방향을 뜻합니다."
                    },
                    description: localize({
                        name: {en: "Latent Heat Flux"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType) ],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        };
                    },
                    units: [
                        {label: "W/m²", conversion: function(x) { return x; }, precision: 0}
                    ],
                    scale: {
                        bounds: [-150, 450],
                        gradient: µ.segmentedColorScale([
                            [-150, [48, 28, 130]],   // -150 W/m²: 강한 응결/하향 잠열 (딥 퍼플-인디고)
                            [-50,  [35, 110, 220]],  //  -50 W/m²: 약한 응결/하향 (로열 블루)
                            [0,    [35, 195, 215]],  //    0 W/m²: 기준선 (시안)
                            [100,  [75, 215, 130]],  //  100 W/m²: 보통 증발 (에메랄드 그린)
                            [220,  [245, 215, 45]],  //  220 W/m²: 활발한 증발 (옐로우)
                            [340,  [245, 125, 30]],  //  340 W/m²: 강한 증발 플럭스 (오렌지)
                            [450,  [210, 35, 70]]    //  450 W/m²: 매우 강한 잠열 방출 (크림슨/레드)
                        ])
                    }

                });
            }
        },

        // SHTFL 스칼라 (Sensible Heat Net Flux, 단위: W/m^2)
        "flux_ishf": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "flux_ishf",
                    guide: {
                        params: ["Sensible Heat Net Flux"],
                        summary: "온도 차이에 의해 지표와 대기 사이에 직접 주고받는 현열 플럭스(W/m²)입니다."
                    },
                    description: context.localize({
                        name: {en: "Sensible Heat Flux"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType) ],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        };
                    },
                    units: [
                        {label: "W/m²", conversion: function(x) { return x; }, precision: 0}
                    ],
                    scale: {
                        bounds: [-100, 350],
                        gradient: µ.segmentedColorScale([
                            [-100, [45, 22, 115]],   // -100 W/m²: 대기 → 지표 가열 (딥 퍼플-블루)
                            [-30,  [32, 115, 220]],  //  -30 W/m²: 약한 하향 현열 (로열 블루)
                            [0,    [30, 195, 215]],  //    0 W/m²: 기준선 (시안)
                            [70,   [75, 215, 130]],  //   70 W/m²: 약한 상향 가열 (에메랄드 그린)
                            [150,  [245, 215, 45]],  //  150 W/m²: 보통 현열 방출 (옐로우)
                            [250,  [245, 125, 30]],  //  250 W/m²: 강한 지표 가열 (오렌지)
                            [350,  [210, 35, 70]]    //  350 W/m²: 극심한 현열 플럭스 (크림슨/레드)
                        ])
                    }

                });
            }
        },

        // ICEC 스칼라 (Ice Cover / Sea Ice Concentration, cfgrib shortName: siconc, 단위: 0~1 비율)
        "flux_siconc": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "flux_siconc",
                    guide: {
                        params: ["Glaciers Coverage"],
                        summary: "기후 플럭스(CFS) 자료 기준 해빙 면적 비율입니다. 0~1(또는 0~100%) 범위로 얼음 분포를 보여줍니다."
                    },
                    description: context.localize({
                        name: {en: "Ice Cover"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType) ],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        };
                    },
                    units: [
                        {label: "%",  conversion: function(x) { return x * 100; }, precision: 0},
                        {label: "",   conversion: function(x) { return x; },       precision: 2}
                    ],
                    scale: {
                        bounds: [0, 1],
                        gradient: µ.segmentedColorScale([
                            [0.0, [18, 42, 110]],
                            [0.15, [28, 95, 200]],
                            [0.55, [45, 155, 235]],
                            [0.75, [120, 210, 245]],
                            [1.0, [245, 250, 255]]
                        ])
                    }
                });
            }
        },

        // ICETK 스칼라 (Ice Thickness, cfgrib shortName: sithick, 단위: m / 작을수록 청색 → 두꺼울수록 흰색)
        "flux_sithick": {
            create: function(attr) {
                return context.buildProduct({
                    field: "scalar",
                    type: "flux_sithick",
                    guide: {
                        params: ["Glaciers Thickness"],
                        summary: "기후 플럭스(CFS) 자료 기준 해빙 두께(m)입니다."
                    },
                    description: context.localize({
                        name: {en: "Ice Thickness"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ context.earthDataServiceUrl(attr, attr.overlayType) ],
                    date: context.gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: context.bilinearInterpolateScalar,
                            data: function(i) {
                                return data[i];
                            }
                        };
                    },
                    units: [
                        {label: "m",  conversion: function(x) { return x; },       precision: 2},
                        {label: "cm", conversion: function(x) { return x * 100; }, precision: 0}
                    ],
                    scale: {
                        bounds: [0, 3],
                        gradient: µ.segmentedColorScale([
                            [0.0, [18, 42, 110]],
                            [0.5, [28, 95, 200]],
                            [1.2, [45, 155, 235]],
                            [2.0, [120, 210, 245]],
                            [3.0, [245, 250, 255]]
                        ])
                    }
                });
            }
        },

        "off": {
            create: function() {
                return null;
            }
        }
    };
})();
