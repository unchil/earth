export const AIR_HEIGHT_LEVELS = [
    '1000hPa', '850hPa', '700hPa', '500hPa', '250hPa', '70hPa', '10hPa'
];

export const FLOW_SCALAR_MAP = {
    air: ['off', 'air_temperature', 'air_relative_humidity'],
    prog: ['off', 'prog_sea_surface_temperature', 'prog_sea_surface_salinity', 'prog_baa'],
    diag: [
        'off',
        'diag_sea_surface_elevation',
        'diag_surface_boundary_layer_thickness',
        'diag_ocean_mixed_layer_thickness'
    ],
    flux: ['off', 'flux_siconc', 'flux_sithick', 'flux_slhtf', 'flux_ishf']
};

const BASE_ENV_URL = 'http://192.168.55.6:7788/earth/env?time=current';

export const APP_CONFIG = {
    containerId: 'map',
    legendId: 'legend',
    controlsId: 'controls',
    inspectorId: 'inspector',
    defaultFlowType: 'air',
    defaultOverlayType: 'off',
    defaultAirLevel: '1000hPa',
    defaultUnitIndex: 0,
    dataUrls: {
        air: `${BASE_ENV_URL}&mode=air&type=air_currents&surface=isobaric&level=1000hPa`,
        prog: `${BASE_ENV_URL}&mode=prog&type=prog_currents&surface=surface&level=level`,
        diag: `${BASE_ENV_URL}&mode=diag&type=diag_currents&surface=surface&level=level`,
        flux: `${BASE_ENV_URL}&mode=flux&type=flux_currents&surface=surface&level=level`
    },
    scalarDataUrls: {
        air_temperature: `${BASE_ENV_URL}&mode=air&type=air_temperature&surface=isobaric&level=1000hPa`,
        air_relative_humidity: `${BASE_ENV_URL}&mode=air&type=relative_humidity&surface=isobaric&level=1000hPa`,
        prog_sea_surface_temperature: `${BASE_ENV_URL}&mode=prog&type=prog_sea_surface_temperature&surface=surface&level=level`,
        prog_sea_surface_salinity: `${BASE_ENV_URL}&mode=prog&type=prog_sea_surface_salinity&surface=surface&level=level`,
        prog_baa: `${BASE_ENV_URL}&mode=prog&type=prog_baa&surface=surface&level=level`,
        diag_sea_surface_elevation: `${BASE_ENV_URL}&mode=diag&type=diag_sea_surface_elevation&surface=surface&level=level`,
        diag_surface_boundary_layer_thickness: `${BASE_ENV_URL}&mode=diag&type=diag_surface_boundary_layer_thickness&surface=surface&level=level`,
        diag_ocean_mixed_layer_thickness: `${BASE_ENV_URL}&mode=diag&type=diag_ocean_mixed_layer_thickness&surface=surface&level=level`,
        flux_siconc: `${BASE_ENV_URL}&mode=flux&type=flux_siconc&surface=surface&level=level`,
        flux_sithick: `${BASE_ENV_URL}&mode=flux&type=flux_sithick&surface=surface&level=level`,
        flux_slhtf: `${BASE_ENV_URL}&mode=flux&type=flux_slhtf&surface=surface&level=level`,
        flux_ishf: `${BASE_ENV_URL}&mode=flux&type=flux_ishf&surface=surface&level=level`
    },
    globe: { id: 'globe', resolution: 2 },
    initialViewState: { longitude: 127.0, latitude: 37.5, zoom: 1.2, pitch: 0, bearing: 0 },
    introZoom: { enabled: true, startZoom: 0.35, targetZoom: 2.2, durationMs: 1800 }
};

export const CACHE_TTL_MS = 3 * 60 * 60 * 1000;