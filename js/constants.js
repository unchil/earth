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

export const BASE_TOPO_ENDPOINT = 'http://192.168.55.6:7788/earth/topo';
export const BASE_ENV_ENDPOINT = 'http://192.168.55.6:7788/earth/env';
export  const BASE_ENV_URL = `${BASE_ENV_ENDPOINT}?time=current`;

export const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
