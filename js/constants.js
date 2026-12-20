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
