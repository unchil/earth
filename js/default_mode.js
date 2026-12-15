var DEFAULT_MODE = window.DEFAULT_MODE = (function () {
    "use strict";

    var DEFAULT_OVERLAYS = {
        air: "air_currents",
        prog: "prog_currents" ,
        diag: "diag_currents" ,
        ice: "ice_currents" ,
        flux: "flux_currents" ,
    };

    var MODE_LABELS = {
        air: "Atmosphere (Air)",
        prog: "Ocean Prognostic",
        diag: "Ocean Diagnostic",
        ice: "Polar Glaciers",
        flux: "Climate Flux"
    };

    var SELECT_MAP = {
        air: "#overlay-select_air",
        prog: "#overlay-select-prog",
        diag: "#overlay-select-diag",
        ice: "#overlay-select-ice",
        flux: "#overlay-select-flux"
    };

    var SELECT_VALUE = {
        air: "AirCurrents",
        prog: "ProgCurrents",
        diag: "DiagCurrents",
        ice: "IceCurrents",
        flux: "FluxCurrents"
    };

    var INIT_CONFIG = {
        air: {
            param: "air",
            surface: "surface",
            level: "level",
            overlayType: DEFAULT_OVERLAYS["air"],
            date:"current",
            field: "vector"
        },
        prog: {
            param: "prog",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS["prog"],
            date:"current",
            field: "vector"
        },
        diag: {
            param: "diag",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS["diag"],
            date: "current",
            field: "vector"
        },
        ice: {
            param: "ice",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS["ice"],
            date:"current",
            field: "vector"
        },
        flux: {
            param: "flux",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS["flux"],
            date:"current",
            field: "vector"
        }
    }

    return {
        DEFAULT_OVERLAYS: DEFAULT_OVERLAYS,
        MODE_LABELS: MODE_LABELS,
        SELECT_MAP: SELECT_MAP,
        INIT_CONFIG: INIT_CONFIG,
        SELECT_VALUE:SELECT_VALUE

    }

})();
