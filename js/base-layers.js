import { GeoJsonLayer } from '@deck.gl/layers';
import { BASE_TOPO_ENDPOINT } from './constants.js';

let geojsonLayers = [];
let graticuleJson = null;
let loadPromise = null;

export function loadBaseLayers({
   oceanUrl = `${BASE_TOPO_ENDPOINT}?name=ne_50m_ocean`,
   landUrl = `${BASE_TOPO_ENDPOINT}?name=ne_50m_land`,
   coastlineUrl = `${BASE_TOPO_ENDPOINT}?ne_50m_coastline`,
   lakesUrl = `${BASE_TOPO_ENDPOINT}?name=ne_50m_lakes`
} = {}) {
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
        try {
          //  const [oceanJson, landJson, coastlineJson, lakesJson] = await Promise.all([
            const [oceanJson, landJson, lakesJson] = await Promise.all([
                fetchJsonSafe(oceanUrl, 'Ocean GeoJSON'),
                fetchJsonSafe(landUrl, 'Land GeoJSON'),
       //         fetchJsonSafe(coastlineUrl, 'Coastline GeoJSON'),
                fetchJsonSafe(lakesUrl, 'Lakes GeoJSON')
            ]);

            graticuleJson = createGraticuleGeoJson();
            const graticuleLayers = graticuleJson ? createGraticuleLayers(graticuleJson) : [];
            const oceanLayers = oceanJson ? createOceanLayers(oceanJson) : [];
            const landLayers = landJson ? createLandLayers(landJson) : [];
     //       const coastlineLayers = coastlineJson ? createLandLayers(coastlineJson) : [];
            const lakesLayers = lakesJson ? createLakesLayers(lakesJson) : [];

            // 격자를 위에 두려면 순서 조정 고려
            geojsonLayers = [
                ...oceanLayers,
                ...landLayers,
          //      ...coastlineLayers,
                ...lakesLayers,
                ...graticuleLayers
            ];

            return getBaseLayers();
        } catch (err) {
            loadPromise = null;
            throw err;
        }
    })();

    return loadPromise;
}


// --- Graticule 생성 ---
function createGraticuleGeoJson(step = 10, sampleStep = 5) {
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

function createGraticuleLayers(geojson) {
    return [
        new GeoJsonLayer({
            id: 'graticule-layer',
            data: geojson,
            pickable: false,
            stroked: true,
            filled: false,
            lineWidthUnits: 'pixels',
            lineWidthMinPixels: 0.75,
            /*
            getLineColor: (f) => {
                if (f.properties?.isEquator || f.properties?.isPrime) {
                    return [203, 219, 238, 130];
                }
                return [175, 195, 220, 65];
            },
             */
            //getLineWidth: (f) => (f.properties?.isEquator || f.properties?.isPrime ? 1.2 : 0.7),
            getLineColor: (f) => { return [175, 195, 220, 65]; },
            getLineWidth: (f) =>  { return 0.7; },
            updateTriggers: {
                getLineColor: geojson
            }
        })
    ];
}



function createOceanLayers(geojson) {
    return [
        new GeoJsonLayer({
            id: 'ocean-50m-layer',
            data: geojson,
            pickable: true,
            stroked: true,
            filled: true,
            getFillColor: [4, 10, 24, 255]
        })
    ];
}


function createLandLayers(geojson) {
    return [
        new GeoJsonLayer({
            id: 'land-50m-layer',
            data: geojson,
            pickable: true,
            wireframe: true,
            filled: true,
            extruded: true,
            getElevation: 500,
            lineWidthMinPixels: 1.0,
         //   getFillColor:[24, 34, 54, 255],
            getFillColor:[38, 50, 74, 255],
            getLineColor: [255, 255, 255, 255],
         //   getLineColor:[175, 198, 225, 175],
            getLineWidth: 1
        })
    ];
}



function createCoastlineLayers(geojson) {
    return [
        new GeoJsonLayer({
            id: 'coastline-50m-layer',
            data: geojson,
            pickable: true,
            stroked: true,
            filled: false,
            extruded: false,
            lineWidthMinPixels: 1.0,
            getLineColor: [175, 198, 225, 175],
            getLineWidth: 1
        })
    ];
}




function createLakesLayers(geojson) {
    return [
        new GeoJsonLayer({
            id: 'lakes-50m-layer',
            data: geojson,
            pickable: true,
            wireframe: true,
            filled: true,
            extruded: true,
            getElevation: 550,
            lineWidthMinPixels: 0.8,
         //   getFillColor:[6, 15, 32, 220],
            getFillColor:[10, 22, 46, 255],
         //   getLineColor:[110, 130, 160, 140],
            getLineColor:[140, 165, 195, 160],
            getLineWidth: 0.8
        })
    ];
}

async function fetchJsonSafe(url, label) {
    if (!url) return null;

    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${label} HTTP ${res.status}`);

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const isOctetStream = contentType.includes('application/octet-stream');


        if (isOctetStream) {
            const ds = new DecompressionStream('gzip');
            const decompressedStream = res.body.pipeThrough(ds);
            const jsonData = await new Response(decompressedStream).json();
            return jsonData;
        }else {
            return await res.json();
        }


    } catch (err) {
        console.warn(`${label} 로드 실패:`, err);
        return null;
    }
}



export function getBaseLayers() {
    // 렌더 순서: 격자 -> 국가/해안선
    return [...geojsonLayers];
}

