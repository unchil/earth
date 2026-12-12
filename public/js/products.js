/**
 * products - defines the behavior of weather data grids, including grid construction, interpolation, and color scales.
 *
 * Copyright (c) 2014 Cameron Beccario
 * The MIT License - http://opensource.org/licenses/MIT
 *
 * https://github.com/cambecc/earth
 */
var products = function() {
    "use strict";
    var ENDPOINT = "http://192.168.55.6:7788/earth/env";

    function buildProduct(overrides) {
        return _.extend({
            guide: {
                params: ["default"],
                summary: "선택한 기상·해양 모델의 변수 분포를 색상 스케일로 나타낸 오버레이입니다."
            },
            description: "",
            paths: [],
            date: null,
            navigate: function(step) {
                return gfsStep(this.date, step);
            },
            load: function(cancel) {
                var me = this;
                return when.map(this.paths, µ.loadJson).then(function(files) {
                    return cancel.requested ? null : _.extend(me, buildGrid(me.builder.apply(me, files)));
                });
            }
        }, overrides);
    }


    function earthDataServiceUrl(attr, type){


        var mode =  attr.param === 'wind' ? 'air' : attr.param ;
        var stamp, level, surface , url, prefix;

        if( mode === 'air'){
            stamp = attr.date === "current" ? "current" : attr.date.replace(/\//g, "") + attr.hour.slice(0, 2);
            surface = attr.surface === "surface" ? "isobaric" : attr.surface;
            level = attr.level === "level" ? "1000hPa" : attr.level;
            url = `${ENDPOINT}?time=${stamp}&mode=${mode}&type=${type}&surface=${surface}&level=${level}`;
            return url;
        }else{
            prefix = µ.ymdRedelimit(attr.date, "/", "", attr.param);
            stamp = attr.date === "current" ? "current" : prefix + attr.hour.slice(0, 2);
            surface = "surface";
            level = "level";
            url = `${ENDPOINT}?time=${stamp}&mode=${mode}&type=${type}&surface=${surface}&level=${level}`;
            return url;
        }
    }

    function gfsDate(attr) {
        if (attr.date === "current") {
            // Construct the date from the current time, rounding down to the nearest three-hour block.
            var now = new Date(Date.now()), hour = Math.floor(now.getUTCHours() / 3);
            return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour));
        }
        var parts = attr.date.split("/");
        return new Date(Date.UTC(+parts[0], parts[1] - 1, +parts[2], +attr.hour.substring(0, 2)));
    }

    /**
     * Returns a date for the chronologically next or previous data layer. Steps of ±1 move 3 hours, ±2 move 6 hours,
     * and ±10 move 24 hours.
     */
    function gfsStep(date, step) {
        var offset = Math.abs(step) === 10 ? (step < 0 ? -24 : 24) : step * 3;
        var adjusted = new Date(date);
        adjusted.setHours(adjusted.getHours() + offset);
        return adjusted;
    }

    function netcdfHeader(time, lat, lon, center) {
        return {
            lo1: lon.sequence.start,
            la1: lat.sequence.start,
            dx: lon.sequence.delta,
            dy: -lat.sequence.delta,
            nx: lon.sequence.size,
            ny: lat.sequence.size,
            refTime: time.data[0],
            forecastTime: 0,
            centerName: center
        };
    }

    function describeSurface(attr) {
        return attr.surface === "surface" ? "Surface" : µ.capitalize(attr.level);
    }

    /**
     * Returns a function f(langCode) that, given table:
     *     {foo: {en: "A", ja: "あ"}, bar: {en: "I", ja: "い"}}
     * will return the following when called with "en":
     *     {foo: "A", bar: "I"}
     * or when called with "ja":
     *     {foo: "あ", bar: "い"}
     */
    function localize(table) {
        return function(langCode) {
            var result = {};
            _.each(table, function(value, key) {
                result[key] = value[langCode] || value.en || value;
            });
            return result;
        }
    }

    // wind 를 제외한 다른 overlayType 은 default 인 wind를 (matches: _.matches({param: "wind"}),)호출한후 호출한다.
    // 그래서 earthDataServiceUrl 호출시 반드시 overlayType 을 넘겨야 한다.
    var FACTORIES = {
        "wind": {
            matches: _.matches({param: "wind"}),
            create: function(attr) {
                return buildProduct({
                    field: "vector",
                    type: "wind",
                    guide: {
                        params: ["Atmosphere Velocity"],
                        summary: "공기가 동서(U)·남북(V) 방향으로 얼마나 세게 부는지 보여줍니다. 색이 진하거나 밝을수록 강풍입니다."
                    },
                    description: localize({
                        name: {en: "Air"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                  paths: [ earthDataServiceUrl(attr, 'wind') ],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: bilinearInterpolateVector,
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
                        /*
                        gradient: µ.segmentedColorScale([
                            [0,   [22, 36, 92]],     //  0: 정온/극약풍 (딥 인디고-블루)
                            [10,  [25, 110, 225]],   // 10: 약한 바람 (로열 블루)
                            [20,  [24, 195, 215]],   // 20: 완만한 바람 (시안)
                            [35,  [65, 215, 130]],   // 35: 보통~신선한 바람 (에메랄드 그린)
                            [50,  [245, 215, 45]],   // 50: 강한 바람 (옐로우)
                            [68,  [245, 125, 30]],   // 68: 매우 강한 바람 (오렌지)
                            [85,  [225, 40, 55]],    // 85: 폭풍/강한 제트 (레드)
                            [100, [165, 20, 95]]     // 100: 최대 상한 (크림슨/마젠타)
                        ])

                         */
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
            matches: _.matches({param: "wind", overlayType: "air_temperature"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "air_temperature",
                    guide: {
                        params: ["Temperature"],
                        summary: "선택한 고도나 지표 부근 공기의 온도입니다. 0°C(273.15 K) 기준으로 한랭·온난 기단 분포를 파악할 수 있습니다."
                    },
                    description: localize({
                        name: {en: "Temperature"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "wind", overlayType: "relative_humidity"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "relative_humidity",
                    guide: {
                        params: ["Relative Humidity"],
                        summary: "공기가 머금을 수 있는 수증기량 대비 실제 습도 비율(%)입니다. 높을수록 구름 생성이나 비가 올 가능성이 큽니다."
                    },
                    description: localize({
                        name: {en: "Relative Humidity"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "prog"}),
            create: function(attr) {
                    return buildProduct({
                        date: gfsDate(attr),
                        field: "vector",
                        type: "prog_currents",
                        guide: {
                            params: ["Ocean Velocity"],
                            summary: "바다 표면의 해류 방향과 세기입니다. 쿠로시오·걸프스트림 같은 주요 해류의 흐름을 볼 수 있습니다."
                        },
                        description: localize({
                            name: {en: "Ocean"},
                            qualifier: {en: " @ Surface"}
                        }),
                        paths: [ earthDataServiceUrl(attr, 'prog_currents') ],

                        builder: function(file) {
                            var uData = file[0].data, vData = file[1].data;
                            return {
                                header: file[0].header,
                                interpolate: bilinearInterpolateVector,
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
            matches: _.matches({param: "prog", overlayType: "prog_sea_surface_temperature"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "prog_sea_surface_temperature",
                    guide: {
                        params: ["Sea Surface Temperature"],
                        summary: "바닷물 표면 온도(SST)입니다. 따뜻한 난류와 차가운 한류의 경계, 해양 열파 등을 확인할 수 있습니다."
                    },
                    description: localize({
                        name: {en: "Temperature"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "prog", overlayType: "prog_sea_surface_salinity"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "prog_sea_surface_salinity",
                    guide: {
                        params: ["Sea Surface Salinity"],
                        summary: "바다 표면의 염분 농도(psu)입니다. 큰 강물이 유입되는 연안은 낮고, 증발이 활발한 외양은 높게 나타납니다."
                    },
                    description: localize({
                        name: {en: "Salinity"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
/*
단계	등급명	산호에게 일어나는 일
0	스트레스 없음 (No Stress)	평온한 상태입니다.
1	백화 주시 (Watch)	수온이 평소보다 살짝 높아지기 시작했습니다.
2	백화 주의 (Warning)	열 스트레스가 쌓여 백화가 시작될 수 있습니다.
3	경보 1단계 (Alert Level 1)	산호초 전반에 걸쳐 백화 현상이 나타날 가능성이 큽니다.
4	경보 2단계 (Alert Level 2)	열에 약한 산호들이 죽기 시작합니다.
5	경보 3단계 (Alert Level 3)	여러 종의 산호가 집단으로 폐사할 위험이 큽니다.
6	경보 4단계 (Alert Level 4)	50% 이상의 산호가 죽는 심각한 피해가 예상됩니다.
7	경보 5단계 (Alert Level 5)	80% 이상의 산호가 폐사하는 재앙적 수준입니다.
 */
        "prog_baa": {
            matches: _.matches({param: "prog", overlayType: "prog_baa"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "prog_baa",
                    guide: {
                        params: ["Bleaching Alert Area (7-Day Max)"],
                        summary: "최근 7일간 산호가 겪은 최대 열 스트레스(백화 경보 등급 0~7)입니다. 높을수록 백화·폐사 위험이 큽니다."
                    },
                    description: localize({
                        name: {en: "Bleaching Alert Area"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;

                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "diag"}),
            create: function(attr) {
                return buildProduct({
                    date: gfsDate(attr),
                    field: "vector",
                    type: "diag_currents",
                    guide: {
                        params: ["Barotropic Velocity"],
                        summary: "수심 전체를 평균낸 순압 해류 흐름입니다. 물기둥 전체가 함께 움직이는 큰 순환 특성을 보여줍니다."
                    },
                    description: localize({
                        name: {en: "Ocean"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ earthDataServiceUrl(attr, 'diag_currents') ],

                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: bilinearInterpolateVector,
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
            matches: _.matches({param: "diag", overlayType: "diag_sea_surface_elevation"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "diag_sea_surface_elevation",
                    guide: {
                        params: ["Sea Surface Elevation"],
                        summary: "기준면 대비 해수면 높이 차이(m)입니다. 해류 기울기나 수온·기압 변화에 따른 해수면 변동을 나타납니다."
                    },
                    description: localize({
                        name: {en: "Height"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "diag", overlayType: "diag_surface_boundary_layer_thickness"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "diag_surface_boundary_layer_thickness",
                    guide: {
                        params: ["Surface Boundary Layer Thickness"],
                        summary: "바람과 표면 작용의 영향을 직접 받는 바닷물 층의 두께(m)입니다."
                    },
                    description: localize({
                        name: {en: "BoundaryLayerThickness"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "diag", overlayType: "diag_ocean_mixed_layer_thickness"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "diag_ocean_mixed_layer_thickness",
                    guide: {
                        params: ["Mixed Layer Thickness"],
                        summary: "수온과 밀도가 비교적 고르게 섞여 있는 해양 혼합층 깊이(m)입니다. 깊을수록 열 저장 용량이 큽니다."
                    },
                    description: localize({
                        name: {en: "MixedLayerThickness"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "ice"}),
            create: function(attr) {
                return buildProduct({
                    date: gfsDate(attr),
                    field: "vector",
                    type: "ice_currents",
                    guide: {
                        params: ["Glaciers Velocity"],
                        summary: "극지방 바다 얼음(해빙)이 바람과 해류를 타고 이동하는 속도와 방향입니다."
                    },
                    description: localize({
                        name: {en: "Ice"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ earthDataServiceUrl(attr, 'ice_currents') ],

                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: bilinearInterpolateVector,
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
            matches: _.matches({param: "ice", overlayType: "ice_temperature"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "ice_temperature",
                    guide: {
                        params: ["Glaciers Temperature"],
                        summary: "바다 얼음 표면의 온도입니다. 어는점(0°C)에 가까울수록 얼음이 녹기 쉬운 상태입니다."
                    },
                    description: localize({
                        name: {en: "Temperature"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "ice", overlayType: "ice_coverage"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "ice_coverage",
                    guide: {
                        params: ["Glaciers Coverage"],
                        summary: "해당 구역이 바다 얼음으로 덮인 비율(0~1)입니다. 1에 가까울수록 빽빽하게 얼어 있습니다."
                    },
                    description: localize({
                        name: {en: "Coverage"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "ice", overlayType: "ice_thickness"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "ice_thickness",
                    guide: {
                        params: ["Glaciers Thickness"],
                        summary: "바다 얼음의 두께(m)입니다. 두꺼울수록 계절 변화에도 잘 녹지 않는 다년생 얼음일 가능성이 높습니다."
                    },
                    description: localize({
                        name: {en: "Thickness"},
                        qualifier: {en: " @ " + describeSurface(attr)}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType)],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "flux"}),
            create: function(attr) {
                return buildProduct({
                    field: "vector",
                    type: "flux_currents",
                    guide: {
                        params: ["Flux Velocity"],
                        summary: "바람이 바다나 지표면을 밀며 전달하는 운동량 플럭스(바람 응력, N/m²)입니다. 해류를 움직이는 힘입니다."
                    },
                    description: localize({
                        name: {en: "Climate Flux"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ earthDataServiceUrl(attr, "flux_currents") ],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var uData = file[0].data, vData = file[1].data;
                        return {
                            header: file[0].header,
                            interpolate: bilinearInterpolateVector,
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
            matches: _.matches({param: "flux", overlayType: "flux_slhtf"}),
            create: function(attr) {
                return buildProduct({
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
                    paths: [ earthDataServiceUrl(attr, attr.overlayType) ],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "flux", overlayType: "flux_ishf"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "flux_ishf",
                    guide: {
                        params: ["Sensible Heat Net Flux"],
                        summary: "온도 차이에 의해 지표와 대기 사이에 직접 주고받는 현열 플럭스(W/m²)입니다."
                    },
                    description: localize({
                        name: {en: "Sensible Heat Flux"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType) ],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "flux", overlayType: "flux_siconc"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "flux_siconc",
                    guide: {
                        params: ["Glaciers Coverage"],
                        summary: "기후 플럭스(CFS) 자료 기준 해빙 면적 비율입니다. 0~1(또는 0~100%) 범위로 얼음 분포를 보여줍니다."
                    },
                    description: localize({
                        name: {en: "Ice Cover"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType) ],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({param: "flux", overlayType: "flux_sithick"}),
            create: function(attr) {
                return buildProduct({
                    field: "scalar",
                    type: "flux_sithick",
                    guide: {
                        params: ["Glaciers Thickness"],
                        summary: "기후 플럭스(CFS) 자료 기준 해빙 두께(m)입니다."
                    },
                    description: localize({
                        name: {en: "Ice Thickness"},
                        qualifier: {en: " @ Surface"}
                    }),
                    paths: [ earthDataServiceUrl(attr, attr.overlayType) ],
                    date: gfsDate(attr),
                    builder: function(file) {
                        var record = file[0], data = record.data;
                        return {
                            header: record.header,
                            interpolate: bilinearInterpolateScalar,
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
            matches: _.matches({overlayType: "off"}),

            create: function() {
                return null;
            }
        }
    };


    function bilinearInterpolateScalar(x, y, g00, g10, g01, g11) {
        var rx = (1 - x);
        var ry = (1 - y);
        return g00 * rx * ry + g10 * x * ry + g01 * rx * y + g11 * x * y;
    }

    function bilinearInterpolateVector(x, y, g00, g10, g01, g11) {
        var rx = (1 - x);
        var ry = (1 - y);
        var a = rx * ry,  b = x * ry,  c = rx * y,  d = x * y;
        var u = g00[0] * a + g10[0] * b + g01[0] * c + g11[0] * d;
        var v = g00[1] * a + g10[1] * b + g01[1] * c + g11[1] * d;
        return [u, v, Math.sqrt(u * u + v * v)];
    }

    /**
     * Builds an interpolator for the specified data in the form of JSON-ified GRIB files. Example:
     *
     *     [
     *       {
     *         "header": {
     *           "centerName": "NCEP",
     *           "refTime": "2013-11-30T18:00:00.000Z",
     *           "forecastTime": 6,
     *           "nx": 360,
     *           "ny": 181,
     *           "lo1": 0,
     *           "la1": 90,
     *           "lo2": 359,
     *           "la2": -90,
     *           "dx": 1,
     *           "dy": 1
     *         },
     *         "data": [3.42, 3.31, 3.19, 3.08, 2.96, 2.84, 2.72, 2.6, 2.47, ...]
     *       }
     *     ]
     *
     */
    function buildGrid(builder) {
        // var builder = createBuilder(data);

        var header = builder.header;
        var λ0 = header.lo1, φ0 = header.la1;  // the grid's origin (e.g., 0.0E, 90.0N)
        var Δλ = header.dx, Δφ = header.dy;    // distance between grid points (e.g., 2.5 deg lon, 2.5 deg lat)
        var ni = header.nx, nj = header.ny;    // number of grid points W-E and N-S (e.g., 144 x 73)


        var refTime = new Date(header.refTime);
        var data_source = header.centerName;
        var forecastTime = +(header.forecastTime || 0);
        var date = new Date(refTime.getTime());
        date.setHours(date.getHours() + forecastTime);


        // Scan mode 0 assumed. Longitude increases from λ0, and latitude decreases from φ0.
        // http://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_table3-4.shtml
        var grid = [], p = 0;
        var isContinuous = Math.floor(ni * Δλ) >= 360;
        for (var j = 0; j < nj; j++) {
            var row = [];
            for (var i = 0; i < ni; i++, p++) {
                row[i] = builder.data(p);
            }
            if (isContinuous) {
                // For wrapped grids, duplicate first column as last column to simplify interpolation logic
                row.push(row[0]);
            }
            grid[j] = row;
        }

        function interpolate(λ, φ) {
            var i = µ.floorMod(λ - λ0, 360) / Δλ;  // calculate longitude index in wrapped range [0, 360)
            var j = (φ0 - φ) / Δφ;                 // calculate latitude index in direction +90 to -90

            //         1      2           After converting λ and φ to fractional grid indexes i and j, we find the
            //        fi  i   ci          four points "G" that enclose point (i, j). These points are at the four
            //         | =1.4 |           corners specified by the floor and ceiling of i and j. For example, given
            //      ---G--|---G--- fj 8   i = 1.4 and j = 8.3, the four surrounding grid points are (1, 8), (2, 8),
            //    j ___|_ .   |           (1, 9) and (2, 9).
            //  =8.3   |      |
            //      ---G------G--- cj 9   Note that for wrapped grids, the first column is duplicated as the last
            //         |      |           column, so the index ci can be used without taking a modulo.

            var fi = Math.floor(i), ci = fi + 1;
            var fj = Math.floor(j), cj = fj + 1;

            var row;
            if ((row = grid[fj])) {
                var g00 = row[fi];
                var g10 = row[ci];
                if (µ.isValue(g00) && µ.isValue(g10) && (row = grid[cj])) {
                    var g01 = row[fi];
                    var g11 = row[ci];
                    if (µ.isValue(g01) && µ.isValue(g11)) {
                        // All four points found, so interpolate the value.
                        return builder.interpolate(i - fi, j - fj, g00, g10, g01, g11);
                    }
                }
            }
            // console.log("cannot interpolate: " + λ + "," + φ + ": " + fi + " " + ci + " " + fj + " " + cj);
            return null;
        }

        return {
            source: data_source,
            refTime: refTime,
            forecastTime: forecastTime,
            date: date,
            interpolate: interpolate,
            forEachPoint: function(cb) {
                for (var j = 0; j < nj; j++) {
                    var row = grid[j] || [];
                    for (var i = 0; i < ni; i++) {
                        cb(µ.floorMod(180 + λ0 + i * Δλ, 360) - 180, φ0 - j * Δφ, row[i]);
                    }
                }
            }
        };
    }



    function productsFor(attributes) {
        var attr = _.clone(attributes)
        var results = [];

        _.values(FACTORIES).forEach(function(factory) {
            if (factory.matches(attr)) {
                results.push(factory.create(attr));
            }
        });
        return results.filter(µ.isValue);
    }



    function factoryProductFor(attributes) {
        var list = productsFor(attributes);
        if (!list || list.length === 0) return null;
        // overlayType이 지정된 경우 별도 스칼라/오버레이 factory(보통 마지막 요소)를 우선 선택하고,
        // 없으면 기본(벡터/primary) factory를 반환합니다.
        return list[list.length - 1];
    }

    return {
        overlayTypes: new Set(_.keys(FACTORIES)),
        productsFor: productsFor,
        factoryProductFor: factoryProductFor,
    };

}();
