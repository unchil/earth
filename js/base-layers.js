import { GeoJsonLayer } from '@deck.gl/layers';

// --- Graticule 생성 ---
export function createGraticuleGeoJson(step = 10, sampleStep = 5) {
    const features = [];
    for (let lon = -180; lon <= 180; lon += step) {
        const coordinates = [];
        for (let lat = -90; lat <= 90; lat += sampleStep) {
            coordinates.push([lon, lat]);
        }
        if (coordinates[coordinates.length - 1][1] !== 90) coordinates.push([lon, 90]);
        features.push({
            type: 'Feature',
            properties: { axis: 'lon', value: lon, isPrime: lon === 0 },
            geometry: { type: 'LineString', coordinates }
        });
    }
    for (let lat = -80; lat <= 80; lat += step) {
        const coordinates = [];
        for (let lon = -180; lon <= 180; lon += sampleStep) {
            coordinates.push([lon, lat]);
        }
        if (coordinates[coordinates.length - 1][0] !== 180) coordinates.push([180, lat]);
        features.push({
            type: 'Feature',
            properties: { axis: 'lat', value: lat, isEquator: lat === 0 },
            geometry: { type: 'LineString', coordinates }
        });
    }
    return { type: 'FeatureCollection', features };
}

export const oceanGeoJsonLayer = new GeoJsonLayer({
    id: 'ocean-50m-layer',
    data: '/data/earth_geojson/ne_50m_ocean.geojson',
    filled: true,
    stroked: false,
    getFillColor: [10, 22, 46, 190]
});

export const landGeoJsonLayer = new GeoJsonLayer({
    id: 'land-50m-layer',
    data: '/data/earth_geojson/ne_50m_land.geojson',
    pickable: true,
    stroked: true,
    filled: true,
    extruded: false,
    lineWidthMinPixels: 1.0,
    getLineColor: [186, 204, 226, 205],
    getLineWidth: 1
});

export const coastlineGeoJsonLayer = new GeoJsonLayer({
    id: 'coastline-50m-layer',
    data: '/data/earth_geojson/ne_50m_coastline.geojson',
    pickable: false,
    stroked: true,
    filled: false,
    extruded: false,
    lineWidthMinPixels: 1.0,
    getLineColor: [186, 204, 226, 205],
    getLineWidth: 1
});

export const lakesGeoJsonLayer = new GeoJsonLayer({
    id: 'lakes-50m-layer',
    data: '/data/earth_geojson/ne_50m_lakes.geojson',
    pickable: false,
    stroked: true,
    filled: true,
    lineWidthMinPixels: 0.8,
    getFillColor: [10, 22, 46, 160],
    getLineColor: [165, 186, 212, 185],
    getLineWidth: 0.8
});

export const graticuleGeoJsonLayer = new GeoJsonLayer({
    id: 'graticule-10deg-layer',
    //data: createGraticuleGeoJson(10, 5),
    data: createGraticuleGeoJson(10, 1), // sampleStep: 5 -> 1
    pickable: false,
    stroked: true,
    filled: false,
    lineWidthMinPixels: 0.8,
    getLineColor: (f) => {
        if (f.properties?.isEquator || f.properties?.isPrime) {
            return [203, 219, 238, 130];
        }
        return [175, 195, 220, 65];
    },
    getLineWidth: (f) => (f.properties?.isEquator || f.properties?.isPrime ? 1.2 : 0.7)
});

export const baseLayers = [
    oceanGeoJsonLayer,
    landGeoJsonLayer,
    lakesGeoJsonLayer,
    graticuleGeoJsonLayer
];
