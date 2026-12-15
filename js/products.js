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


        var mode =   attr.param ;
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

    function gfsStep(date, step) {
        var offset = Math.abs(step) === 10 ? (step < 0 ? -24 : 24) : step * 3;
        var adjusted = new Date(date);
        adjusted.setHours(adjusted.getHours() + offset);
        return adjusted;
    }

    function describeSurface(attr) {
        return attr.surface === "surface" ? "Surface" : µ.capitalize(attr.level);
    }

    function localize(table) {
        return function(langCode) {
            var result = {};
            _.each(table, function(value, key) {
                result[key] = value[langCode] || value.en || value;
            });
            return result;
        }
    }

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

    window.productFactoryContext = {
        buildProduct: buildProduct,
        earthDataServiceUrl: earthDataServiceUrl,
        gfsDate: gfsDate,
        describeSurface: describeSurface,
        localize: localize,
        bilinearInterpolateVector: bilinearInterpolateVector,
        bilinearInterpolateScalar: bilinearInterpolateScalar
    };

    var FACTORIES = window.FACTORIES || {};

    function productsFor(attributes) {
        var results = [];
        var isVector = attributes.overlayType.includes("_currents");

        if (isVector) {
            results.push(window.FACTORIES[attributes.overlayType].create(attributes));
        }else{
            var vector_key = attributes.param + "_currents";
            results.push(window.FACTORIES[vector_key].create(attributes));
            results.push(window.FACTORIES[attributes.overlayType].create(attributes));
        }
        return results.filter(µ.isValue);
    }


    return {
        productsFor: productsFor,
    };

}();
