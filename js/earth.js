(function() {
    "use strict";

    // =========================================================================
    // 1. 상수 및 설정 정의
    // =========================================================================
    var SECOND = 1000;
    var MINUTE = 60 * SECOND;
    var HOUR = 60 * MINUTE;
    var THREE_HOURS = 3 * HOUR;

    var MAX_TASK_TIME = 100;                  // 태스크가 제어권을 양보하기 전 최대 실행 시간(ms)
    var MIN_SLEEP_TIME = 25;                  // 다음 배치 재개 전 대기 시간(ms)
    var MIN_MOVE = 4;                         // 드래그 판정 최소 이동 거리(px)
    var MOVE_END_WAIT = 1000;                 // 이동 종료 판정 대기 시간(ms)
    var REDRAW_WAIT = 5;                      // 리드로우 스로틀 간격(ms)
    var RESIZE_DEBOUNCE_WAIT = 200;           // 리사이즈 디바운스 간격(ms)

    var OVERLAY_ALPHA = Math.floor(0.4 * 255);
    var INTENSITY_SCALE_STEP = 10;
    var MAX_PARTICLE_AGE = 100;
    var PARTICLE_LINE_WIDTH = 1.0;
    var PARTICLE_MULTIPLIER = 7;
    var PARTICLE_REDUCTION = 0.75;
    var MAX_PARTICLE_STEP = 15;               // 프레임당 최대 이동 픽셀 제한
    var FRAME_RATE = 40;

    var NULL_WIND_VECTOR = [NaN, NaN, null];
    var HOLE_VECTOR = [NaN, NaN, null];
    var TRANSPARENT_BLACK = [0, 0, 0, 0];
    var REMAINING = "▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫▫";
    var COMPLETED = "▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪";

    var DEFAULT_MODE_CONFIG = window.DEFAULT_MODE || {};
    var DEFAULT_OVERLAYS = DEFAULT_MODE_CONFIG.DEFAULT_OVERLAYS || {};
    var MODE_LABELS = DEFAULT_MODE_CONFIG.MODE_LABELS || {};
    var INIT_CONFIG = DEFAULT_MODE_CONFIG.INIT_CONFIG || {};
    var SELECT_MAP = DEFAULT_MODE_CONFIG.SELECT_MAP || {};
    var SELECT_VALUE = DEFAULT_MODE_CONFIG.SELECT_VALUE || {};
    var MODES = DEFAULT_MODE_CONFIG.MODES || [];
    var OVERLAY_SELECT_CONFIGS = DEFAULT_MODE_CONFIG.OVERLAY_SELECT_CONFIGS || {};


    var NAV_BUTTON_SELECTORS = "#nav-backward-more, #nav-backward, #nav-now, #nav-forward, #nav-forward-more";

    var PROJECTION_MAP = {
        "A": "atlantis",
        "AE": "azimuthal_equidistant",
        "CE": "conic_equidistant",
        "E": "equirectangular",
        "O": "orthographic",
        "S": "stereographic",
        "WB": "waterman",
        "W3": "winkel3"
    };
    var REVERSE_PROJECTION_MAP = _.invert(PROJECTION_MAP);


    // =========================================================================
    // 2. 핵심 상태 및 에이전트 초기화
    // =========================================================================
    var view = µ.view();
    var log = µ.log();
    var activeLocation = {};
    var downloadsInProgress = 0;

    var report = createReporter();

    function createReporter() {
        var statusEl = d3.select("#status");
        var progressEl = d3.select("#progress");
        var total = REMAINING.length;

        return {
            status: function(msg) {
                return statusEl.classed("bad") ? statusEl : statusEl.text(msg);
            },
            error: function(err) {
                var msg = err.status ? err.status + " " + err.message : err;
                if (err.status === -1) msg = "Server Down";
                else if (err.status === 404) msg = "No Data";

                log.error(err);
                return statusEl.classed("bad", true).text(msg);
            },
            reset: function() {
                return statusEl.classed("bad", false).text("");
            },
            progress: function(amount) {
                if (0 <= amount && amount < 1) {
                    var count = Math.ceil(amount * total);
                    var bar = COMPLETED.substr(0, count) + REMAINING.substr(0, total - count);
                    return progressEl.classed("invisible", false).text(bar);
                }
                return progressEl.classed("invisible", true).text("");
            }
        };
    }

    function newAgent() {
        return µ.newAgent().on({ reject: report.error, fail: report.error });
    }

    var configuration = µ.buildConfiguration(globes);
    var inputController = buildInputController();
    var meshAgent = newAgent();
    var globeAgent = newAgent();
    var gridAgent = newAgent();
    var rendererAgent = newAgent();
    var fieldAgent = newAgent();
    var animatorAgent = newAgent();
    var overlayAgent = newAgent();

    // =========================================================================
    // 3. 입력 컨트롤러 (드래그 / 줌 / 위치 찾기)
    // =========================================================================
    function buildInputController() {
        var globe;
        var op = null;
        var syncingZoom = false;

        function newOp(startMouse, startScale) {
            return {
                type: "click",
                startMouse: startMouse,
                startScale: startScale,
                manipulator: globe.manipulator(startMouse, startScale)
            };
        }

        var signalEnd = _.debounce(function() {
            if (!op || (op.type !== "drag" && op.type !== "zoom")) {
                configuration.save({ orientation: globe.orientation() }, { source: "moveEnd" });
                dispatch.trigger("moveEnd");
            }
        }, MOVE_END_WAIT);

        var zoom = d3.zoom()
            .on("start", function(event) {
                if (syncingZoom) return;
                op = op || newOp(d3.pointer(event.sourceEvent || event, this), d3.zoomTransform(this).k);
            })
            .on("zoom", function(event) {
                if (syncingZoom) return;
                var currentMouse = d3.pointer(event.sourceEvent || event, this);
                var currentScale = event.transform.k;
                op = op || newOp(currentMouse, 1);

                if (op.type === "click" || op.type === "spurious") {
                    var distanceMoved = µ.distance(currentMouse, op.startMouse);
                    if (currentScale === op.startScale && distanceMoved < MIN_MOVE) {
                        op.type = distanceMoved > 0 ? "click" : "spurious";
                        return;
                    }
                    dispatch.trigger("moveStart");
                    op.type = "drag";
                }

                if (currentScale !== op.startScale) {
                    op.type = "zoom";
                }

                op.manipulator.move(op.type === "zoom" ? null : currentMouse, currentScale);
                dispatch.trigger("move");
            })
            .on("end", function() {
                if (syncingZoom) return;
                op.manipulator.end();

                if (op.type === "click") {
                    dispatch.trigger("click", op.startMouse, globe.projection.invert(op.startMouse) || []);
                } else if (op.type !== "spurious") {
                    signalEnd();
                }
                op = null;
            });

        function setZoomScale(scale) {
            syncingZoom = true;
            try {
                d3.select("#display").call(zoom.transform, d3.zoomIdentity.scale(scale));
            } finally {
                syncingZoom = false;
            }
        }

        function reorient() {
            var options = arguments[3] || {};
            if (!globe || options.source === "moveEnd") return;

            dispatch.trigger("moveStart");
            globe.orientation(configuration.get("orientation"), view);
            setZoomScale(globe.projection.scale());
            dispatch.trigger("moveEnd");
        }

        d3.select("#display").call(zoom);

        d3.select("#show-location").on("click", function() {
            if (!navigator.geolocation) return;
            report.status("Finding current position...");
            navigator.geolocation.getCurrentPosition(function(pos) {
                report.status("");
                var coord = [pos.coords.longitude, pos.coords.latitude];
                var rotate = globe.locate(coord);
                if (rotate) {
                    globe.projection.rotate(rotate);
                    configuration.save({ orientation: globe.orientation() });
                }
                dispatch.trigger("click", globe.projection(coord), coord);
            }, log.error);
        });

        var dispatch = _.extend({
            globe: function(nextGlobe) {
                if (nextGlobe) {
                    globe = nextGlobe;
                    zoom.scaleExtent(globe.scaleExtent());
                    reorient();
                    return this;
                }
                return globe;
            }
        }, Backbone.Events);

        return dispatch.listenTo(configuration, "change:orientation", reorient);
    }

    // =========================================================================
    // 4. 데이터 로더 및 그리드 탐색
    // =========================================================================
    function buildMesh(resource) {
        var cancel = this.cancel;
        report.status("Downloading...");
        return µ.loadJson(resource).then(function(topo) {
            if (cancel.requested) return null;
            var o = topo.objects;
            return {
                coastLo: topojson.feature(topo, o.land2),
                coastHi: topojson.feature(topo, o.land1),
                lakesLo: topojson.feature(topo, o.lakes_110m),
                lakesHi: topojson.feature(topo, o.lakes_50m)
            };
        });
    }

    function buildGlobe(projectionName) {
        var builder = globes.get(projectionName);
        if (!builder) {
            return when.reject("Unknown projection: " + projectionName);
        }
        return when(builder(view));
    }

    function buildGrids() {
        report.status("Downloading...");
        var cancel = this.cancel;
        downloadsInProgress++;

        var loaded = when.map(products.productsFor(configuration.attributes), function(product) {
            return product.load(cancel);
        });

        return when.all(loaded)
            .then(function(loadedProducts) {
                return {
                    primaryGrid: loadedProducts[0],
                    overlayGrid: loadedProducts[1] || loadedProducts[0]
                };
            })
            .ensure(function() {
                downloadsInProgress--;
            });
    }

    function navigate(step) {
        if (downloadsInProgress > 0) {
            log.debug("Download in progress--ignoring nav request.");
            return;
        }
        var primaryGrid = gridAgent.value().primaryGrid;
        var next = primaryGrid.navigate(step);
        if (next) {
            configuration.save(µ.dateToConfig(next, configuration.get("param")));
        }
    }

    // =========================================================================
    // 5. 지도 렌더러, 벡터 필드 보간, 파티클 애니메이션
    // =========================================================================
    function buildRenderer(mesh, globe) {
        if (!mesh || !globe) return null;

        report.status("Rendering Globe...");

        var dispatch = _.clone(Backbone.Events);
        if (rendererAgent._previous) {
            rendererAgent._previous.stopListening();
        }
        rendererAgent._previous = dispatch;

        µ.removeChildren(d3.select("#map").node());
        µ.removeChildren(d3.select("#foreground").node());
        globe.defineMap(d3.select("#map"), d3.select("#foreground"));

        var path = d3.geoPath(globe.projection).pointRadius(7);
        var coastline = d3.select(".coastline");
        var lakes = d3.select(".lakes");
        d3.selectAll("path").attr("d", path);

        function drawLocationMark(point, coord) {
            var currentField = fieldAgent.value();
            if (currentField && !currentField.isInsideBoundary(point[0], point[1])) {
                return;
            }
            if (coord && _.isFinite(coord[0]) && _.isFinite(coord[1])) {
                var mark = d3.select(".location-mark");
                if (!mark.node()) {
                    mark = d3.select("#foreground").append("path").attr("class", "location-mark");
                }
                mark.datum({ type: "Point", coordinates: coord }).attr("d", path);
            }
        }

        if (activeLocation.point && activeLocation.coord) {
            drawLocationMark(activeLocation.point, activeLocation.coord);
        }

        var doDrawThrottled = _.throttle(function() {
            d3.selectAll("path").attr("d", path);
            rendererAgent.trigger("redraw");
        }, REDRAW_WAIT, { leading: false });

        dispatch.listenTo(inputController, {
            moveStart: function() {
                coastline.datum(mesh.coastLo);
                lakes.datum(mesh.lakesLo);
                rendererAgent.trigger("start");
            },
            move: doDrawThrottled,
            moveEnd: function() {
                coastline.datum(mesh.coastHi);
                lakes.datum(mesh.lakesHi);
                d3.selectAll("path").attr("d", path);
                rendererAgent.trigger("render");
            },
            click: drawLocationMark
        });

        when(true).then(function() {
            inputController.globe(globe);
        });

        return "ready";
    }

    function createMask(globe) {
        if (!globe) return null;

        var width = view.width;
        var height = view.height;
        var canvas = d3.select(document.createElement("canvas"))
            .attr("width", width)
            .attr("height", height)
            .node();
        var context = globe.defineMask(canvas.getContext("2d"));
        context.fillStyle = "rgba(255, 0, 0, 1)";
        context.fill();

        var imageData = context.getImageData(0, 0, width, height);
        var data = imageData.data;

        return {
            imageData: imageData,
            isVisible: function(x, y) {
                var idx = (y * width + x) * 4;
                return data[idx + 3] > 0;
            },
            set: function(x, y, rgba) {
                var idx = (y * width + x) * 4;
                data[idx] = rgba[0];
                data[idx + 1] = rgba[1];
                data[idx + 2] = rgba[2];
                data[idx + 3] = rgba[3];
                return this;
            }
        };
    }

    function createField(columns, bounds, mask) {
        function field(x, y) {
            var column = columns[Math.round(x)];
            return (column && column[Math.round(y)]) || NULL_WIND_VECTOR;
        }

        field.isDefined = function(x, y) {
            return field(x, y)[2] !== null;
        };

        field.isInsideBoundary = function(x, y) {
            return field(x, y) !== NULL_WIND_VECTOR;
        };

        field.release = function() {
            columns = [];
        };

        field.randomize = function(target) {
            var x, y;
            var safetyNet = 0;
            do {
                x = Math.round(_.random(bounds.x, bounds.xMax));
                y = Math.round(_.random(bounds.y, bounds.yMax));
            } while (!field.isDefined(x, y) && safetyNet++ < 30);

            target.x = x;
            target.y = y;
            return target;
        };

        field.overlay = mask.imageData;
        return field;
    }

    function distort(projection, λ, φ, x, y, scale, wind) {
        var u = wind[0] * scale;
        var v = wind[1] * scale;
        var d = µ.distortion(projection, λ, φ, x, y);

        var dx = d[0] * u + d[2] * v;
        var dy = d[1] * u + d[3] * v;
        var dist = Math.sqrt(dx * dx + dy * dy);

        if (!isFinite(dist) || dist === 0) {
            wind[0] = 0;
            wind[1] = 0;
        } else if (dist > MAX_PARTICLE_STEP) {
            var ratio = MAX_PARTICLE_STEP / dist;
            wind[0] = dx * ratio;
            wind[1] = dy * ratio;
        } else {
            wind[0] = dx;
            wind[1] = dy;
        }
        return wind;
    }

    function interpolateField(globe, grids) {
        if (!globe || !grids) return null;

        var mask = createMask(globe);
        var primaryGrid = grids.primaryGrid;
        var overlayGrid = grids.overlayGrid;
        var deferred = when.defer();
        var cancel = this.cancel;

        var projection = globe.projection;
        var bounds = globe.bounds(view);
        var velocityScale = bounds.height * primaryGrid.particles.velocityScale;
        var columns = [];
        var point = [];
        var x = bounds.x;
        var hasDistinctOverlay = primaryGrid !== overlayGrid;

        function interpolateColumn(colX) {
            var column = [];
            for (var y = bounds.y; y <= bounds.yMax; y += 2) {
                if (!mask.isVisible(colX, y)) continue;

                point[0] = colX;
                point[1] = y;
                var coord = projection.invert(point);
                var color = TRANSPARENT_BLACK;
                var wind = null;

                if (coord && isFinite(coord[0])) {
                    var λ = coord[0];
                    var φ = coord[1];
                    wind = primaryGrid.interpolate(λ, φ);
                    var scalar = null;

                    if (wind) {
                        wind = distort(projection, λ, φ, colX, y, velocityScale, wind);
                        scalar = wind[2];
                    }
                    if (hasDistinctOverlay) {
                        scalar = overlayGrid.interpolate(λ, φ);
                    }
                    if (µ.isValue(scalar) && overlayGrid.scale) {
                        color = overlayGrid.scale.gradient(scalar, OVERLAY_ALPHA);
                    }
                }

                column[y + 1] = column[y] = wind || HOLE_VECTOR;
                mask.set(colX, y, color)
                    .set(colX + 1, y, color)
                    .set(colX, y + 1, color)
                    .set(colX + 1, y + 1, color);
            }
            columns[colX + 1] = columns[colX] = column;
        }

        report.status("");

        (function batchInterpolate() {
            try {
                if (!cancel.requested) {
                    var start = Date.now();
                    while (x < bounds.xMax) {
                        interpolateColumn(x);
                        x += 2;
                        if ((Date.now() - start) > MAX_TASK_TIME) {
                            report.progress((x - bounds.x) / (bounds.xMax - bounds.x));
                            setTimeout(batchInterpolate, MIN_SLEEP_TIME);
                            return;
                        }
                    }
                }
                deferred.resolve(createField(columns, bounds, mask));
            } catch (e) {
                deferred.reject(e);
            }
            report.progress(1);
        })();

        return deferred.promise;
    }

    function getParticlePreset(style) {
        var isFF = µ.isFF();
        var presets = {
            trail: {
                fadeAlpha: isFF ? 0.95 : 0.97,
                lineWidth: PARTICLE_LINE_WIDTH,
                maxAge: MAX_PARTICLE_AGE,
                countScalar: PARTICLE_MULTIPLIER,
                arrowHead: false,
                headDot: false,
                buoyMode: false,
                segmentScale: 1
            },
            arrow: {
                fadeAlpha: isFF ? 0.90 : 0.93,
                lineWidth: 1.15,
                maxAge: 75,
                countScalar: PARTICLE_MULTIPLIER * 0.75,
                arrowHead: true,
                headDot: false,
                buoyMode: false,
                segmentScale: 1
            },
            pulse: {
                fadeAlpha: isFF ? 0.92 : 0.94,
                lineWidth: 1.0,
                maxAge: 85,
                countScalar: PARTICLE_MULTIPLIER * 0.85,
                arrowHead: false,
                headDot: true,
                buoyMode: false,
                segmentScale: 1
            },
            buoy: {
                fadeAlpha: isFF ? 0.84 : 0.88,
                lineWidth: 1.2,
                maxAge: 140,
                countScalar: PARTICLE_MULTIPLIER * 0.55,
                arrowHead: false,
                headDot: false,
                buoyMode: true,
                segmentScale: 1
            },
            stress: {
                fadeAlpha: isFF ? 0.86 : 0.89,
                lineWidth: 1.25,
                maxAge: 65,
                countScalar: PARTICLE_MULTIPLIER * 0.8,
                arrowHead: true,
                headDot: false,
                buoyMode: false,
                segmentScale: 0.75
            }
        };
        return presets[style] || presets.trail;
    }

    function drawArrowHead(ctx, x1, y1, x2, y2) {
        var dx = x2 - x1;
        var dy = y2 - y1;
        var len = Math.sqrt(dx * dx + dy * dy);
        if (len < 0.8) return;

        var ux = dx / len;
        var uy = dy / len;
        var headLen = Math.min(5.0, Math.max(2.5, len * 0.9));
        var wing = headLen * 0.55;

        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - ux * headLen - uy * wing, y2 - uy * headLen + ux * wing);
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - ux * headLen + uy * wing, y2 - uy * headLen - ux * wing);
    }

    function animate(globe, field, grids) {
        if (!globe || !field || !grids) return;

        var cancel = this.cancel;
        var bounds = globe.bounds(view);
        var particleConfig = (grids.primaryGrid && grids.primaryGrid.particles) || {};
        var style = configuration.get("particleStyle") || particleConfig.style || "trail";
        var preset = getParticlePreset(style);

        var colorStyles = µ.windIntensityColorScale(INTENSITY_SCALE_STEP, particleConfig.maxIntensity);
        var buckets = colorStyles.map(function() { return []; });
        var particleCount = Math.round(bounds.width * preset.countScalar);
        if (µ.isMobile()) {
            particleCount = Math.round(particleCount * PARTICLE_REDUCTION);
        }

        var fadeFillStyle = "rgba(0, 0, 0, " + preset.fadeAlpha + ")";
        log.info("particle style: " + style + ", count: " + particleCount);

        var particles = [];
        for (var i = 0; i < particleCount; i++) {
            particles.push(field.randomize({ age: _.random(0, preset.maxAge) }));
        }

        function evolve() {
            buckets.forEach(function(bucket) { bucket.length = 0; });
            particles.forEach(function(particle) {
                if (particle.age > preset.maxAge) {
                    field.randomize(particle).age = 0;
                }
                var v = field(particle.x, particle.y);
                var m = v[2];
                if (m === null) {
                    particle.age = preset.maxAge;
                } else {
                    var xt = particle.x + v[0];
                    var yt = particle.y + v[1];
                    if (field.isDefined(xt, yt)) {
                        particle.xt = xt;
                        particle.yt = yt;
                        particle.mag = m;
                        buckets[colorStyles.indexFor(m)].push(particle);
                    } else {
                        particle.age = preset.maxAge;
                    }
                }
                particle.age += 1;
            });
        }

        var ctx = d3.select("#animation").node().getContext("2d");
        ctx.lineWidth = preset.lineWidth;
        ctx.lineCap = "round";
        ctx.fillStyle = fadeFillStyle;

        function drawBuoyBucket(bucket, bucketIndex, strokeColor) {
            ctx.strokeStyle = strokeColor;
            ctx.beginPath();
            bucket.forEach(function(particle) {
                ctx.moveTo(particle.x, particle.y);
                ctx.lineTo(particle.xt, particle.yt);
            });
            ctx.stroke();

            ctx.fillStyle = strokeColor;
            ctx.beginPath();
            var radius = 1.1 + (bucketIndex / Math.max(1, colorStyles.length - 1)) * 1.1;
            bucket.forEach(function(particle) {
                ctx.moveTo(particle.xt + radius, particle.yt);
                ctx.arc(particle.xt, particle.yt, radius, 0, Math.PI * 2);
                particle.x = particle.xt;
                particle.y = particle.yt;
            });
            ctx.fill();
        }

        function drawTrailBucket(bucket, strokeColor) {
            ctx.strokeStyle = strokeColor;
            ctx.beginPath();
            bucket.forEach(function(particle) {
                var x1 = particle.x;
                var y1 = particle.y;
                var x2 = x1 + (particle.xt - x1) * preset.segmentScale;
                var y2 = y1 + (particle.yt - y1) * preset.segmentScale;

                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                if (preset.arrowHead) {
                    drawArrowHead(ctx, x1, y1, x2, y2);
                }
                particle.x = particle.xt;
                particle.y = particle.yt;
            });
            ctx.stroke();

            if (preset.headDot) {
                ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
                ctx.beginPath();
                bucket.forEach(function(particle) {
                    ctx.rect(particle.x - 0.6, particle.y - 0.6, 1.2, 1.2);
                });
                ctx.fill();
            }
        }

        function draw() {
            var prevComposite = ctx.globalCompositeOperation;
            ctx.globalCompositeOperation = "destination-in";
            ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
            ctx.globalCompositeOperation = prevComposite;

            buckets.forEach(function(bucket, idx) {
                if (bucket.length === 0) return;
                var strokeColor = colorStyles[idx];
                if (preset.buoyMode) {
                    drawBuoyBucket(bucket, idx, strokeColor);
                } else {
                    drawTrailBucket(bucket, strokeColor);
                }
            });

            ctx.fillStyle = fadeFillStyle;
        }

        (function frame() {
            try {
                if (cancel.requested) {
                    field.release();
                    return;
                }
                evolve();
                draw();
                setTimeout(frame, FRAME_RATE);
            } catch (e) {
                report.error(e);
            }
        })();
    }

    // =========================================================================
    // 6. 오버레이 및 컬러 스케일 렌더링
    // =========================================================================
    function drawGridPoints(ctx, grid, globe) {
        if (!grid || !globe || !configuration.get("showGridPoints")) return;

        ctx.fillStyle = "rgba(255, 255, 255, 1)";
        var stream = globe.projection.stream({
            point: function(x, y) {
                ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
            }
        });
        grid.forEachPoint(function(λ, φ, d) {
            if (µ.isValue(d)) {
                stream.point(λ, φ);
            }
        });
    }

    function ensureScaleTooltip() {
        var tooltip = d3.select("#scale-tooltip");
        if (!tooltip.empty()) return tooltip;

        return d3.select("body").append("div")
            .attr("id", "scale-tooltip")
            .style("position", "absolute")
            .style("padding", "4px 8px")
            .style("background", "rgba(0, 0, 0, 0.75)")
            .style("color", "#fff")
            .style("border-radius", "3px")
            .style("font-size", "11px")
            .style("pointer-events", "none")
            .style("display", "none")
            .style("z-index", "1000");
    }

    function drawOverlay(field, overlayType) {
        if (!field) return;

        var grids = gridAgent.value() || {};
        var overlayCanvas = d3.select("#overlay").node();
        var scaleCanvas = d3.select("#scale").node();
        var ctx = overlayCanvas.getContext("2d");
        var overlayGrid = grids.overlayGrid;

        µ.clearCanvas(overlayCanvas);
        µ.clearCanvas(scaleCanvas);

        if (overlayType) {
            if (overlayType !== "off") {
                ctx.putImageData(field.overlay, 0, 0);
            }
            drawGridPoints(ctx, overlayGrid, globeAgent.value());
        }

        var hasDistinctOverlay = Boolean(
            overlayGrid &&
            overlayGrid !== grids.primaryGrid &&
            overlayType &&
            overlayType !== "off" &&
            overlayType !== DEFAULT_OVERLAYS[field.param]
        );

        var scaleGrid = hasDistinctOverlay ? overlayGrid : grids.primaryGrid;
        if (!scaleGrid || !scaleGrid.scale) return;

        var menuNode = d3.select("#menu").node();
        if (!scaleCanvas.width && menuNode) {
            scaleCanvas.width = Math.max(100, Math.floor(menuNode.offsetWidth * 0.97));
        }

        var scale = scaleGrid.scale;
        var bounds = scale.bounds;
        var scaleCtx = scaleCanvas.getContext("2d");
        var maxX = scaleCanvas.width - 1;

        for (var i = 0; i <= maxX; i++) {
            var v = µ.spread(i / maxX, bounds[0], bounds[1]);
            var rgb = scale.gradient(v, 1);
            scaleCtx.fillStyle = "rgb(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + ")";
            scaleCtx.fillRect(i, 0, 1, scaleCanvas.height);
        }

        var tooltip = ensureScaleTooltip();
        var colorBar = d3.select("#scale");

        colorBar.on("mousemove", function(event) {
            var x = d3.pointer(event, this)[0];
            var actualWidth = this.offsetWidth || scaleCanvas.width;
            var pct = µ.clamp(x / actualWidth, 0, 1);
            var value = µ.spread(pct, bounds[0], bounds[1]);
            var unitSelector = scaleGrid.field === "vector" ? "#location-wind-units" : "#location-value-units";
            var units = createUnitToggle(unitSelector, scaleGrid).value();

            tooltip
                .style("display", "block")
                .style("left", (event.pageX + 10) + "px")
                .style("top", (event.pageY - 25) + "px")
                .text(µ.formatScalar(value, units) + (units.label ? " " + units.label : ""));
        });

        colorBar.on("mouseout", function() {
            tooltip.style("display", "none");
        });
    }

    // =========================================================================
    // 7. 날짜, 메타데이터 및 위치 상세 정보 표시
    // =========================================================================
    function validityDate(grids) {
        var configDate = configuration.get("date") || "";
        var parts = configDate.split("/");
        var hhmm = configuration.get("hour") || "";

        if (grids && grids.primaryGrid) {
            var primaryGrid = grids.primaryGrid;
            if (configDate === "current" && primaryGrid.refTime) {
                return primaryGrid.refTime.getTime();
            }
            if (primaryGrid.date) {
                return primaryGrid.date.getTime();
            }
        }

        var now = Math.floor(Date.now() / THREE_HOURS) * THREE_HOURS;
        return parts.length > 1
            ? Date.UTC(+parts[0], parts[1] - 1, +parts[2], +hhmm.substring(0, 2))
            : (parts[0] === "current" ? now : null);
    }

    function showDate(grids) {
        var date = new Date(validityDate(grids));
        var isLocal = d3.select("#data-date").classed("local");
        var formatted = isLocal ? µ.toLocalISO(date) : µ.toUTCISO(date);

        d3.select("#data-date").text(formatted + " " + (isLocal ? "Local" : "UTC"));
        d3.select("#toggle-zone").text("⇄ " + (isLocal ? "UTC" : "Local"));
    }

    function showGridDetails(grids) {
        showDate(grids);
        var description = "";
        var center = "";

        if (grids) {
            var pd = grids.primaryGrid.description;
            var od = grids.overlayGrid.description;
            description = od.name + od.qualifier;
            if (grids.primaryGrid !== grids.overlayGrid) {
                var primaryLabel = pd.qualifier === od.qualifier ? pd.name : pd.name + pd.qualifier;
                description = primaryLabel + " + " + description;
            }
            center = grids.overlayGrid.source;
        }

        d3.select("#data-layer").text(description);
        d3.select("#data-center").text(center);
    }

    function createUnitToggle(selector, product) {
        var units = product.units;
        var size = units.length;
        var index = +(d3.select(selector).attr("data-index") || 0) % size;

        return {
            value: function() {
                return units[index];
            },
            next: function() {
                index = (index + 1) % size;
                d3.select(selector).attr("data-index", index);
            }
        };
    }

    function showWindAtLocation(wind, product) {
        var unitToggle = createUnitToggle("#location-wind-units", product);
        var units = unitToggle.value();
        d3.select("#location-wind").text(µ.formatVector(wind, units));
        d3.select("#location-wind-units").text(units.label).on("click", function() {
            unitToggle.next();
            showWindAtLocation(wind, product);
        });
    }

    function showOverlayValueAtLocation(value, product) {
        var unitToggle = createUnitToggle("#location-value-units", product);
        var units = unitToggle.value();
        d3.select("#location-value").text(µ.formatScalar(value, units));
        d3.select("#location-value-units").text(units.label).on("click", function() {
            unitToggle.next();
            showOverlayValueAtLocation(value, product);
        });
    }

    function showLocationDetails(point, coord) {
        point = point || [];
        coord = coord || [];
        var grids = gridAgent.value();
        var field = fieldAgent.value();
        var λ = coord[0];
        var φ = coord[1];

        if (!field || !field.isInsideBoundary(point[0], point[1])) {
            return;
        }

        clearLocationDetails(false);
        activeLocation = { point: point, coord: coord };

        if (_.isFinite(λ) && _.isFinite(φ)) {
            d3.select("#location-coord").text(µ.formatCoordinates(λ, φ));
            d3.select("#location-close").classed("invisible", false);
        }

        if (field.isDefined(point[0], point[1]) && grids) {
            var wind = grids.primaryGrid.interpolate(λ, φ);
            if (µ.isValue(wind)) {
                showWindAtLocation(wind, grids.primaryGrid);
            }
            if (grids.overlayGrid !== grids.primaryGrid) {
                var value = grids.overlayGrid.interpolate(λ, φ);
                if (µ.isValue(value)) {
                    showOverlayValueAtLocation(value, grids.overlayGrid);
                }
            }
        }
    }

    function updateLocationDetails() {
        showLocationDetails(activeLocation.point, activeLocation.coord);
    }

    function clearLocationDetails(clearEverything) {
        d3.select("#location-coord").text("");
        d3.select("#location-close").classed("invisible", true);
        d3.select("#location-wind").text("");
        d3.select("#location-wind-units").text("");
        d3.select("#location-value").text("");
        d3.select("#location-value-units").text("");

        if (clearEverything) {
            activeLocation = {};
            d3.select(".location-mark").remove();
        }
    }

    function stopCurrentAnimation(alsoClearCanvas) {
        animatorAgent.cancel();
        if (alsoClearCanvas) {
            µ.clearCanvas(d3.select("#animation").node());
        }
    }

    // =========================================================================
    // 8. 상단 오버레이 배너 및 UI 컨트롤 바인딩
    // =========================================================================
    function getSelectedOverlayOptionLabel(param, overlayType) {
        var selector = SELECT_MAP[param];
        if (!selector) return overlayType || DEFAULT_OVERLAYS[param];

        var el = d3.select(selector).node();
        if (!el || el.selectedIndex < 0) return overlayType || DEFAULT_OVERLAYS[param];
        return el.options[el.selectedIndex].text;
    }

    function renderOverlayBannerGuide(guideInfo, fallbackType) {
        var resolved = guideInfo || {
            params: [fallbackType || DEFAULT_OVERLAYS.air],
            summary: "선택한 기상·해양 모델의 변수 분포를 색상 스케일로 나타낸 오버레이입니다."
        };
        var paramBadges = (resolved.params || [])
            .map(function(p) { return "<span class=\"param-tag\">" + p + "</span>"; })
            .join("");

        d3.select("#banner-overlay-guide").html(paramBadges + "<span>" + resolved.summary + "</span>");
    }

    function buildConvertedBoundsHtml(scaleObj, unitsList) {
        if (!scaleObj || !Array.isArray(scaleObj.bounds) || scaleObj.bounds.length < 2 || !unitsList.length) {
            return "";
        }

        var bMin = scaleObj.bounds[0];
        var bMax = scaleObj.bounds[1];
        var convertedParts = unitsList
            .map(function(u) {
                if (typeof u.conversion !== "function") return null;
                var prec = typeof u.precision === "number" ? u.precision : 1;
                var minText = Number(u.conversion(bMin)).toFixed(prec);
                var maxText = Number(u.conversion(bMax)).toFixed(prec);
                return minText + " ~ " + maxText + (u.label ? " " + u.label : "");
            })
            .filter(Boolean);

        if (!convertedParts.length) return "";
        return "<span class=\"param-tag\">Scale Bounds</span><span>" + convertedParts.join(" / ") + "</span>";
    }

    function updateTopOverlayBanner() {
        var banner = d3.select("#overlay-top-banner");
        if (banner.empty()) return;

        var param = configuration.get("param") || "air";
        var overlayType = configuration.get("overlayType") || DEFAULT_OVERLAYS[param];
        var modeText = MODE_LABELS[param] || param;
        var selectedOptionText = getSelectedOverlayOptionLabel(param, overlayType);
        var grids = gridAgent.value();
        var activeGrid = (grids && grids.overlayGrid) || (grids && grids.primaryGrid);

        d3.select("#banner-mode-label").text("MODE: " + modeText + "  |  OVERLAY: " + selectedOptionText);

        if (overlayType === "off") {
            d3.select("#banner-overlay-meta").html("<span>표시 중인 스칼라 오버레이 없음</span>");
            renderOverlayBannerGuide((activeGrid && activeGrid.guide) || null, "off");
            banner.classed("hidden", false);
            return;
        }

        var scaleObj = activeGrid && activeGrid.scale;
        var unitsList = (activeGrid && activeGrid.units) || [];
        var convertedBoundsHtml = buildConvertedBoundsHtml(scaleObj, unitsList);

        d3.select("#banner-overlay-meta").html(convertedBoundsHtml);
        renderOverlayBannerGuide((activeGrid && activeGrid.guide) || null, overlayType);
        banner.classed("hidden", false);
    }

    function selectOptionByValue(selectEl, targetValue) {
        if (!selectEl) return;
        for (var i = 0; i < selectEl.options.length; i++) {
            if (selectEl.options[i].value === targetValue) {
                selectEl.selectedIndex = i;
                return;
            }
        }
    }

    function bindOverlaySelect(modeKey, config) {
        d3.select(config.selector).on("change", function() {
            var nextConfig = config.optionToConfig[this.value];
            if (nextConfig) {
                configuration.save(nextConfig);
            }
        });

        configuration.on("change:overlayType", function(model, overlayType) {
            if (configuration.get("param") !== modeKey) return;
            var selectNode = d3.select(config.selector).node();
            var optionValue = config.overlayToOption[overlayType] || overlayType || "None";
            selectOptionByValue(selectNode, optionValue);
        });
    }

    function bindAgentPipeline() {
        configuration.on("change", report.reset);

        meshAgent.listenTo(configuration, "change:topology", function(context, attr) {
            meshAgent.submit(buildMesh, attr);
        });

        globeAgent.listenTo(configuration, "change:projection", function(source, attr) {
            globeAgent.submit(buildGlobe, attr);
        });

        gridAgent.listenTo(configuration, "change", function() {
            var changed = _.keys(configuration.changedAttributes());
            var param = configuration.get("param");
            var overlayType = configuration.get("overlayType") || DEFAULT_OVERLAYS[param];
            var grids = gridAgent.value() || {};

            var layerChanged = _.intersection(changed, ["date", "hour", "param", "surface", "level"]).length > 0;
            var overlayChanged = _.indexOf(changed, "overlayType") >= 0 && overlayType !== "off" && (
                !grids.overlayGrid ||
                !(overlayType === DEFAULT_OVERLAYS[param] && grids.primaryGrid === grids.overlayGrid)
            );

            if (layerChanged || overlayChanged) {
                gridAgent.submit(buildGrids);
            }
        });

        gridAgent.on("submit", function() {
            showGridDetails(null);
        });
        gridAgent.on("update", function(grids) {
            showGridDetails(grids);
        });

        function startRendering() {
            rendererAgent.submit(buildRenderer, meshAgent.value(), globeAgent.value());
        }

        function startInterpolation() {
            fieldAgent.submit(interpolateField, globeAgent.value(), gridAgent.value());
        }

        function cancelInterpolation() {
            fieldAgent.cancel();
        }

        rendererAgent.listenTo(meshAgent, "update", startRendering);
        rendererAgent.listenTo(globeAgent, "update", startRendering);

        fieldAgent.listenTo(gridAgent, "update", startInterpolation);
        fieldAgent.listenTo(rendererAgent, "render", startInterpolation);
        fieldAgent.listenTo(rendererAgent, "start", cancelInterpolation);
        fieldAgent.listenTo(rendererAgent, "redraw", cancelInterpolation);

        animatorAgent.listenTo(fieldAgent, "update", function(field) {
            animatorAgent.submit(animate, globeAgent.value(), field, gridAgent.value());
        });
        animatorAgent.listenTo(rendererAgent, "start", stopCurrentAnimation.bind(null, true));
        animatorAgent.listenTo(gridAgent, "submit", stopCurrentAnimation.bind(null, false));
        animatorAgent.listenTo(fieldAgent, "submit", stopCurrentAnimation.bind(null, false));

        overlayAgent.listenTo(fieldAgent, "update", function() {
            overlayAgent.submit(drawOverlay, fieldAgent.value(), configuration.get("overlayType"));
        });
        overlayAgent.listenTo(rendererAgent, "start", function() {
            overlayAgent.submit(drawOverlay, fieldAgent.value(), null);
        });
        overlayAgent.listenTo(configuration, "change", function() {
            var changed = _.keys(configuration.changedAttributes());
            if (_.intersection(changed, ["overlayType", "showGridPoints"]).length > 0) {
                overlayAgent.submit(drawOverlay, fieldAgent.value(), configuration.get("overlayType"));
            }
        });

        inputController.on("click", showLocationDetails);
        fieldAgent.on("update", updateLocationDetails);
        d3.select("#location-close").on("click", _.partial(clearLocationDetails, true));
    }

    function bindModeAndNavigationControls() {
        function updateNavigation(mode) {
            var isFlux = mode === "flux";
            var step = isFlux ? 2 : 1;
            var hours = isFlux ? 6 : 3;

            d3.select("#nav-backward").attr("title", "-" + hours + " Hours").on("click", navigate.bind(null, -step));
            d3.select("#nav-forward").attr("title", "+" + hours + " Hours").on("click", navigate.bind(null, +step));
            d3.select("#nav-backward-more").attr("title", "-1 Day");
            d3.select("#nav-forward-more").attr("title", "+1 Day");
        }

        function updateNavAvailability() {
            var isBaaMode = configuration.get("param") === "prog" &&
                configuration.get("overlayType") === "prog_baa";

            d3.selectAll(NAV_BUTTON_SELECTORS)
                .classed("disabled", isBaaMode)
                .attr("disabled", isBaaMode ? "disabled" : null)
                .style("pointer-events", isBaaMode ? "none" : null)
                .style("opacity", isBaaMode ? "0.4" : null);
        }

        configuration.on("change:param", function(context, mode) {
            MODES.forEach(function(m) {
                d3.selectAll("." + m + "-mode").classed("invisible", mode !== m);
            });
            updateNavigation(mode);

            var selectNode = d3.select("#mode-select").node();
            if (selectNode && MODES.indexOf(mode) >= 0) {
                var capitalized = mode.charAt(0).toUpperCase() + mode.slice(1);
                selectNode.value = capitalized;
                var overlaySelectNode = d3.select("#overlay-select-" + mode).node();
                if (overlaySelectNode && SELECT_VALUE[mode] !== undefined) {
                    overlaySelectNode.value = SELECT_VALUE[mode];
                }
            }
        });

        configuration.on("change:param change:overlayType", updateNavAvailability);
        updateNavigation(configuration.get("param"));
        updateNavAvailability();

        d3.select("#mode-select").on("change", function() {
            var modeKey = this.value.toLowerCase();
            if (MODES.indexOf(modeKey) >= 0 && configuration.get("param") !== modeKey && INIT_CONFIG[modeKey]) {
                stopCurrentAnimation(true);
                configuration.save(INIT_CONFIG[modeKey]);
            }
        });

        d3.select("#nav-backward-more").on("click", navigate.bind(null, -10));
        d3.select("#nav-forward-more").on("click", navigate.bind(null, +10));
        d3.select("#nav-now").on("click", function() {
            configuration.save({ date: "current", hour: "" });
        });

        d3.select("#toggle-zone").on("click", function() {
            var dateEl = d3.select("#data-date");
            dateEl.classed("local", !dateEl.classed("local"));
            showDate(gridAgent.cancel.requested ? null : gridAgent.value());
        });
    }

    function bindFilterAndViewportControls() {
        d3.select("#option-show-grid").on("click", function() {
            configuration.save({ showGridPoints: !configuration.get("showGridPoints") });
        });
        configuration.on("change:showGridPoints", function(model, showGridPoints) {
            d3.select("#option-show-grid").classed("highlighted", showGridPoints);
        });

        d3.select("#height-select").on("change", function() {
            var selectedOption = this.options[this.selectedIndex];
            var parts = selectedOption.id.split("-");
            configuration.save({ param: "air", surface: parts[0], level: parts[1] });
        });
        configuration.on("change", function(model) {
            var surface = model.get("surface");
            var level = model.get("level");
            var targetId = level ? surface + "-" + level : surface;
            selectOptionByValue(d3.select("#height-select").node(), targetId);
        });

        _.each(OVERLAY_SELECT_CONFIGS, function(config, modeKey) {
            bindOverlaySelect(modeKey, config);
        });

        d3.select("#projection-select").on("change", function() {
            var projKey = PROJECTION_MAP[this.value] || this.value;
            configuration.save({ projection: projKey, orientation: "" });
        });
        configuration.on("change:projection", function(model, proj) {
            var targetValue = REVERSE_PROJECTION_MAP[proj] || proj;
            selectOptionByValue(d3.select("#projection-select").node(), targetValue);
        });

        function handleViewportResize() {
            view = µ.view();
            d3.selectAll(".fill-screen")
                .attr("width", view.width)
                .attr("height", view.height);
            globeAgent.submit(buildGlobe, configuration.get("projection"));
        }

        d3.select(window).on("orientationchange", handleViewportResize);
        d3.select(window).on("resize", _.debounce(handleViewportResize, RESIZE_DEBOUNCE_WAIT));
    }

    function init() {
        report.status("Initializing...");

        configuration.on("change:param change:overlayType change:surface change:level", updateTopOverlayBanner);
        gridAgent.on("update", updateTopOverlayBanner);

        d3.selectAll(".fill-screen").attr("width", view.width).attr("height", view.height);

        var menuNode = d3.select("#menu").node();
        if (menuNode) {
            d3.select("#scale").attr("width", menuNode.offsetWidth * 0.97);
        }

        d3.select("#show-menu").on("click", function() {
            var menu = d3.select("#menu");
            menu.classed("invisible", !menu.classed("invisible"));
        });

        if (µ.isFF()) {
            d3.select("#display").classed("firefox", true);
        }

        if ("ontouchstart" in document.documentElement) {
            d3.select(document).on("touchstart", function() {});
        } else {
            d3.select(document.documentElement).classed("no-touch", true);
        }

        d3.select(window).on("hashchange", function() {
            log.debug("hashchange");
            configuration.fetch({ trigger: "hashchange" });
        });

        bindAgentPipeline();
        bindModeAndNavigationControls();
        bindFilterAndViewportControls();
    }

    function start() {
        configuration.fetch();
    }

    when(true).then(init).then(start).otherwise(report.error);
})();
