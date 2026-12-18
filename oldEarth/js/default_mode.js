var DEFAULT_MODE = window.DEFAULT_MODE = (function () {
    "use strict";

    var MODES = ["air", "prog", "diag", "ice", "flux"];

    var DEFAULT_OVERLAYS = {
        air: "air_currents",
        prog: "prog_currents",
        diag: "diag_currents",
        ice: "ice_currents",
        flux: "flux_currents"
    };

    var MODE_LABELS = {
        air: "Atmosphere (Air)",
        prog: "Ocean Prognostic",
        diag: "Ocean Diagnostic",
        ice: "Polar Glaciers",
        flux: "Climate Flux"
    };

    var SELECT_MAP = {
        air: "#overlay-select-air",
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
            overlayType: DEFAULT_OVERLAYS.air,
            date: "current",
            field: "vector"
        },
        prog: {
            param: "prog",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS.prog,
            date: "current",
            field: "vector"
        },
        diag: {
            param: "diag",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS.diag,
            date: "current",
            field: "vector"
        },
        ice: {
            param: "ice",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS.ice,
            date: "current",
            field: "vector"
        },
        flux: {
            param: "flux",
            surface: "surface",
            level: "currents",
            overlayType: DEFAULT_OVERLAYS.flux,
            date: "current",
            field: "vector"
        }
    };

    var OVERLAY_SELECT_CONFIGS = {
        air: {
            selector: SELECT_MAP.air,
            optionToConfig: {
                "None": { overlayType: "off" },
                "AirCurrents": { param: "air", overlayType: "air_currents", field: "vector" },
                "Temperature": { overlayType: "air_temperature", field: "scalar" },
                "RelativeHumidity": { overlayType: "relative_humidity", field: "scalar" }
            },
            overlayToOption: {
                "off": "None",
                "air_currents": "AirCurrents",
                "air_temperature": "Temperature",
                "relative_humidity": "RelativeHumidity"
            }
        },
        prog: {
            selector: SELECT_MAP.prog,
            optionToConfig: {
                "None": { overlayType: "off" },
                "ProgCurrents": { param: "prog", overlayType: "prog_currents", field: "vector" },
                "SeaSurfaceTemperature": { overlayType: "prog_sea_surface_temperature", field: "scalar" },
                "SeaSurfaceSalinity": { overlayType: "prog_sea_surface_salinity", field: "scalar" },
                "BleachingAlertArea": { overlayType: "prog_baa", date: "current", hour: "", field: "scalar" }
            },
            overlayToOption: {
                "off": "None",
                "prog_currents": "ProgCurrents",
                "prog_sea_surface_temperature": "SeaSurfaceTemperature",
                "prog_sea_surface_salinity": "SeaSurfaceSalinity",
                "prog_baa": "BleachingAlertArea"
            }
        },
        diag: {
            selector: SELECT_MAP.diag,
            optionToConfig: {
                "None": { overlayType: "off" },
                "DiagCurrents": { param: "diag", overlayType: "diag_currents", field: "vector" },
                "SeaSurfaceHeight": { overlayType: "diag_sea_surface_elevation", field: "scalar" },
                "BoundaryLayerThickness": { overlayType: "diag_surface_boundary_layer_thickness", field: "scalar" },
                "MixedLayerThickness": { overlayType: "diag_ocean_mixed_layer_thickness", field: "scalar" }
            },
            overlayToOption: {
                "off": "None",
                "diag_currents": "DiagCurrents",
                "diag_sea_surface_elevation": "SeaSurfaceHeight",
                "diag_surface_boundary_layer_thickness": "BoundaryLayerThickness",
                "diag_ocean_mixed_layer_thickness": "MixedLayerThickness"
            }
        },
        ice: {
            selector: SELECT_MAP.ice,
            optionToConfig: {
                "None": { overlayType: "off" },
                "IceCurrents": { param: "ice", overlayType: "ice_currents", field: "vector" },
                "IceCoverage": { overlayType: "ice_coverage", field: "scalar" },
                "IceTemperature": { overlayType: "ice_temperature", field: "scalar" },
                "IceThickness": { overlayType: "ice_thickness", field: "scalar" }
            },
            overlayToOption: {
                "off": "None",
                "ice_currents": "IceCurrents",
                "ice_coverage": "IceCoverage",
                "ice_temperature": "IceTemperature",
                "ice_thickness": "IceThickness"
            }
        },
        flux: {
            selector: SELECT_MAP.flux,
            optionToConfig: {
                "None": { overlayType: "off" },
                "FluxCurrents": { param: "flux", overlayType: "flux_currents", field: "vector" },
                "IceCoverage": { overlayType: "flux_siconc", field: "scalar" },
                "IceThickness": { overlayType: "flux_sithick", field: "scalar" },
                "LHTFL": { overlayType: "flux_slhtf", field: "scalar" },
                "SHTFL": { overlayType: "flux_ishf", field: "scalar" }
            },
            overlayToOption: {
                "off": "None",
                "flux_currents": "FluxCurrents",
                "flux_siconc": "IceCoverage",
                "flux_sithick": "IceThickness",
                "flux_slhtf": "LHTFL",
                "flux_ishf": "SHTFL"
            }
        }
    };

    return {
        MODES: MODES,
        DEFAULT_OVERLAYS: DEFAULT_OVERLAYS,
        MODE_LABELS: MODE_LABELS,
        SELECT_MAP: SELECT_MAP,
        INIT_CONFIG: INIT_CONFIG,
        SELECT_VALUE: SELECT_VALUE,
        OVERLAY_SELECT_CONFIGS: OVERLAY_SELECT_CONFIGS
    };
})();
