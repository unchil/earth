# earth

### Project Origin & Configuration Note
**"earth" is available at https://github.com/cambecc/earth.**

---


## A newly customized screenShot in my repository 
![earth screenshot](screenshot/ocean.png)
![earth preview](screenshot/screenshot.gif)

### Topology file currently in use
***[earth-topo](https://github.com/unchil/earth/tree/main/topo/)***

## About the Data

The **"Surface"** layer represents conditions at ground or water level. Overlays show another dimension of data using color across each selected mode.

### Data Sources
Operational model outputs are sourced from **[NOAA NCEP NOMADS](https://nomads.ncep.noaa.gov/)** (National Operational Model Archive and Distribution System). Directories are organized by forecast cycle date (`YYYYMMDD`) and run hour.

| Source           | Endpoint / Directory                                       | Description |
|:-----------------|:-----------------------------------------------|:-------------------------------------------------------|
| **NOMADS**       |https://nomads.ncep.noaa.gov/| NOAA/NCEP operational forecast server (HTTP/HTTPS, GRIB filter, OPeNDAP) |
| **GFS (prod)**   |https://nomads.ncep.noaa.gov/pub/data/nccf/com/gfs/prod/| Global Forecast System GRIB2 atmospheric products (`gfs.YYYYMMDD/CC/atmos/`, 00/06/12/18Z cycles) |
| **RTOFS (prod)** |https://nomads.ncep.noaa.gov/pub/data/nccf/com/rtofs/prod/| Global Real-Time Ocean Forecast System NetCDF products (`rtofs.YYYYMMDD/`, prognostic / diagnostic / ice) |
| **CFS (flx)**    |https://nomads.ncep.noaa.gov/cgi-bin/filter_cfs_flx.pl| Climate Forecast System GRIB2 surface flux products (`cfs.YYYYMMDD/CC/6hrly_grib_01/`) |
| **NOAA CRW**     |https://upwell.pfeg.noaa.gov/erddap/griddap<br/>https://coralreefwatch.noaa.gov/product/5km/| NOAA Coral Reef Watch ERDDAP server (`CRW_BAA_7D_MAX` 5km 7-day max bleaching alert area products) |


---

### Modes & Overlays

#### 1. Atmosphere (`air`)
Atmospheric vector flow and scalar overlays across pressure levels or surface.

| Overlay | Description | Units | Color Scale Bounds |
|:---|:---|:---|:---|
| **Air** | Wind vector speed and direction | `m/s`, `km/h`, `kn`, `mph` | `0` to `100 m/s` |
| **Temperature** | Air temperature at selected level | `K`, `°C`, `°F` | `193` to `328 K` |
| **Relative Humidity** | Relative humidity at selected level | `%` | `0` to `100 %` |

#### 2. Ocean Prognostic (`prog`)
Prognostic ocean state variables at surface.

| Overlay | Description | Units | Color Scale Bounds |
|:---|:---|:---|:---|
| **Ocean** | Surface ocean current vector speed and direction | `m/s`, `km/h`, `kn`, `mph` | `0` to `2.5 m/s` |
| **Temperature** | Sea surface temperature | `°C` | `-2.5` to `35 °C` |
| **Salinity** | Sea surface salinity | `psu` | `0` to `45 psu` |
| **Bleaching Alert Area** | Coral bleaching thermal stress / alert level (`CRW_BAA_7D_MAX`, 0: No Stress ~ 7: Alert Level 5) | Level | `0` to `7` |


#### 3. Ocean Diagnostic (`diag`)
Diagnostic ocean circulation and vertical layer structure at surface.

| Overlay | Description | Units | Color Scale Bounds |
|:---|:---|:---|:---|
| **Ocean** | Depth-averaged barotropic current vector speed and direction | `m/s`, `km/h`, `kn`, `mph` | `0` to `1.5 m/s` |
| **Height** | Sea surface height anomaly | `m` | `-1.5` to `1.5 m` |
| **BoundaryLayerThickness** | Sea surface boundary layer thickness | `m` | `0` to `300 m` |
| **MixedLayerThickness** | Sea mixed layer thickness | `m` | `0` to `300 m` |


#### 4. Surface Fluxes (`flux` / `cfs`)
Surface energy exchange and momentum flux overlays sourced from NOAA CFS (Climate Forecast System).

| Overlay | Description | Units | Color Scale Bounds |
|:---|:---|:---|:---|
| **Latent Heat Flux** | Surface latent heat net flux (`LHTFL`, evaporation/condensation energy transfer) | `W/m²` | `-500` to `500 W/m²` |
| **Sensible Heat Flux** | Surface sensible heat net flux (`SHTFL`, conduction/convection heat exchange) | `W/m²` | `-200` to `500 W/m²` |
| **Momentum Flux / Wind Stress** | Surface zonal and meridional momentum flux / wind stress vector (`UFLX`, `VFLX`) | `N/m²`, `Pa` | `0` to `1.5 N/m²` |
| **Coverage** | Sea ice concentration / coverage fraction | — | `0` to `1` |
| **Thickness** | Sea ice thickness | `m` | `0` to `2 m` |
---

### Pressure Levels
Atmospheric pressure corresponds roughly to altitude. Several pressure layers are meteorologically interesting and show data assuming the earth is completely smooth (`1 hPa = 1 mb`).

| Pressure Level | Approx. Altitude | Meteorological Feature |
|:---|:---|:---|
| **1000 hPa** | ~100 m | Near sea level conditions |
| **850 hPa** | ~1,500 m | [Planetary boundary layer](https://en.wikipedia.org/wiki/Planetary_boundary_layer), low |
| **700 hPa** | ~3,500 m | [Planetary boundary layer](https://en.wikipedia.org/wiki/Planetary_boundary_layer), high |
| **500 hPa** | ~5,000 m | [Vorticity](https://en.wikipedia.org/wiki/Vorticity) |
| **250 hPa** | ~10,500 m | [Jet stream](https://en.wikipedia.org/wiki/Jet_stream) |
| **70 hPa** | ~17,500 m | [Stratosphere](https://en.wikipedia.org/wiki/Stratosphere) |
| **10 hPa** | ~26,500 m | Even more stratosphere |

---


## Automated Data Collection & Conversion Scripts (`bin/`)

**NetCDF / GRIB2 download and conversion scripts are located in [`/bin`](https://github.com/unchil/earth/tree/main/bin).**  
The `bin/` directory contains scripts that fetch and transform atmospheric (GFS) and oceanographic (RTOFS) data from NOAA NOMADS servers.

### Script Overview

| Script | Description & Implementation Details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
|:---|:---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `gfs_Collector.py` | **Automated GFS Atmospheric Data Collection & GRIB2 Decoding**<br>- Queries NOAA NOMADS (`filter_gfs_1p00.pl`) for the latest `gfs.YYYYMMDD` cycle and downloads 1.0° GRIB2 subsets (`UGRD`, `VGRD`, `TMP`, `RH`) across 7 isobaric levels (`1000`–`10 mb`) at 3-hour forecast intervals (`--maxH`, default `72`h)<br>- Validates binary responses against HTML/404 error patterns, automatically falls back to the previous day's latest cycle on missing data (`--retry`), and supports separate `all` / `download` / `decoding` execution modes (`--type`)<br>- Decodes fields via `xarray` + `cfgrib`, merges `u`/`v` components into `wind` payloads, upserts records into SQLite (`Earth_Tbl` & `Earth_Current_Tbl`, `--useDb Y`), and deletes processed GRIB2 files upon commit |
| `RtofsCollector.py` | **Automated RTOFS Ocean & Sea-Ice NetCDF Collection**<br>- Scrapes NOAA NOMADS (`rtofs/prod/ice`) to find the most recent `rtofs.YYYYMMDD` directory containing a complete forecast set (`--start-hour`, `--step-hours`, `--duration-hours`, default `f000`–`f072` every 3h)<br>- Streams and decompresses `.nc.gz` archives for selected dataset types (`--file-types`: `prog`, `diag`, `ice`) with automatic retry and partial-file cleanup                                                                                                                                                                                                                                                                                                                                          |
| `cfs_flx_collector.py` | **Automated NOAA CFS (Climate Forecast System) Flux Collection & Conservative Regridding**<br>- Queries NOAA NOMADS (`filter_cfs_flx.pl`) for the latest `cfs.YYYYMMDD` cycle and downloads surface flux GRIB2 products (`LHTFL`, `SHTFL`, `UFLX`, `VFLX`)<br>- Regrids T126 Gaussian grid (`190 × 384`, ~0.94° non-equidistant latitude, 0.9375° longitude) onto a standard `1.0° × 1.0°` (`181 × 360`) global grid using `xESMF` area-preserving `conservative` regridding with cached weights (`flux_weights.nc`)<br>- Formats payloads with standardized grid headers (`centerName`, `refTime`, `forecastTime`, `parameterName`, `parameterUnit`, etc.) and handles server errors with automatic daily fallback                                                                    |
| `crw_baa7Dmax_collector.py` | **Automated NOAA Coral Reef Watch (CRW) 7-Day Max Bleaching Alert Area Collection & JSON Conversion**<br>- Queries NOAA ERDDAP (`upwell.pfeg.noaa.gov`) via `griddap` API to fetch the latest 5-km 7-Day Maximum Coral Bleaching Alert Area (`CRW_BAA_7D_MAX` & `CRW_BAA_7D_MAX_mask`) NetCDF file<br>- Aligns coordinates to standard `0°`–`360°` longitude & `90°`–`-90°` latitude grid, extracts valid ocean water codes (`flag_values` / `flag_meanings`), and applies a TopoJSON-derived ocean mask (`crw_baa_ocean_mask.npy`)<br>- Formats standardized grid headers (`refTime`, `parameterName`, `parameterUnit`, etc.) and upserts records into SQLite (`Earth_Tbl` & `Earth_Current_Tbl`, `--useDb Y`) or exports JSON files (`--useDb N`)                                    |
| `RtofsProgToGribJson.py` | **RTOFS Prognostic (`prog`) Spherical Regridding & JSON Conversion**<br>- Regrids 2D ocean surface prognostic variables (`sst`, `sss`, `u_velocity` + `v_velocity` → `prog_currents`) onto a `0.5° × 0.5°` (`361 × 720`) global grid using `xESMF` (`nearest_s2d`, `periodic=True`) with cached NetCDF weights and a TopoJSON-derived (`countries-50m.json`) ocean mask<br>- Upserts payloads into SQLite (`Earth_Tbl` & `Earth_Current_Tbl`) or exports JSON files (`--useDb N`), prunes stale `Earth_Current_Tbl` rows, and cleans up source `prog.nc` files after successful DB commit                                                                                                                                                                                              |
| `RtofsDiagToGribJson.py` | **RTOFS Diagnostic (`diag`) Spherical Regridding & JSON Conversion**<br>- Regrids ocean diagnostic surface variables (`ssh`, `u_barotropic_velocity` + `v_barotropic_velocity` → `diag_currents`, `surface_boundary_layer_thickness`, `mixed_layer_thickness`) onto the `0.5° × 0.5°` global ocean grid via `xESMF` with reusable weights and land masking<br>- Upserts records into SQLite (`Earth_Tbl` & `Earth_Current_Tbl`) or writes JSON outputs, purges outdated current records, and deletes source `diag.nc` files upon commit                                                                                                                                                                                                                                                |
| `RtofsIceToGribJson.py` | **RTOFS Sea Ice (`ice`) KD-Tree Interpolation & JSON Conversion**<br>- Interpolates polar sea-ice fields (`ice_coverage`, `ice_temperature`, `ice_thickness`, `ice_uvelocity` + `ice_vvelocity` → `ice_currents`) onto the `0.5° × 0.5°` global grid using a cached `scipy.spatial.cKDTree` (`shared_grid_ice.pkl`) bounded by `--max_dist_deg` (default `2.0°`)<br>- Applies dynamic `ice_coverage > 0` masking per timestamp (`build_no_ice_grid_mask`) so ice-free ocean cells remain `null`, upserts into SQLite (or writes JSON + `catalog.json`), and removes processed `ice.nc` files after commit                                                                                                                                                                              |



---
### Core Python Technologies & Libraries (bin/)
- xarray: Multi-dimensional labeled array data handling for NetCDF4 and GRIB2 datasets. Enables coordinate slicing, pressure level indexing, variable grouping, and metadata extraction.
- cfgrib (ECMWF eccodes): Specialized GRIB2 binary decoding backend engine for parsing NOAA GFS atmospheric and CFS climate flux model outputs into xarray.Dataset structures.
- xESMF: High-performance 2D spherical regridding library built on ESMF (Earth System Modeling Framework):
- conservative: Area-weighted flux-conserving regridding for T126 Gaussian grids (cfs_flx_collector.py).
- nearest_s2d (periodic=True): Spherical nearest-neighbor ocean grid interpolation with wrap-around longitude handling (RtofsProgToGribJson.py, RtofsDiagToGribJson.py).
- scipy.spatial.cKDTree: High-speed spatial k-d tree indexing for polar sea-ice grid interpolation within a spatial distance threshold (--max_dist_deg) (RtofsIceToGribJson.py).
- shapely & geopandas:
- Anti-meridian (±180° date line) unwrapping (_unwrap_geom), 0°–360° longitude transformation, and Antarctic south pole cap gap-filling.
- Vectorized spatial point-in-polygon land/ocean masking using shapely.covers() and shapely.prepare().
- sqlite3: Embedded database storage for grid payloads (Earth_Tbl & Earth_Current_Tbl), metadata indexing, and automated stale record purging.
- urllib / ssl: Automated HTTP/HTTPS scraping and streaming downloads from NOAA NOMADS and NOAA ERDDAP (griddap API) with daily fallback and retry loops.
- numpy & pandas: Fast 2D array flattening, coordinate alignment, NaN/null masking, numeric rounding, and ISO 8601 date/time parsing (datetime, timedelta).

---


## Data Processing & Analysis Notebooks (`notebook/`)

**Jupyter Notebooks for topology validation and GRIB2 conversion analysis are located in [`notebook/`](https://github.com/unchil/earth/tree/main/notebook).**

### Notebook Overview

| Notebook                                                                                                                                 | Description & Implementation Details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
|:-----------------------------------------------------------------------------------------------------------------------------------------|:------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [`earth_topo_PointsValidityCheck.ipynb`](https://github.com/unchil/earth/tree/main/notebook/earth_topo_PointsValidityCheck.ipynb) | **TopoJSON Land Geometry Unwrapping & Spatial Validity Check**<br>- Extracts land geometry (`land1` layer) from `earth-topo.json` and performs anti-meridian (±180° date line) unwrapping (`_unwrap_geom`) to prevent polygon distortion/tearing when converting to a `0°`–`360°` longitude coordinate system<br>- Fills missing Antarctic inland and south pole (-90°) cap regions (`_fill_antarctica_south_pole`) for complete polar coverage<br>- Validates spatial accuracy using `shapely.covers()` against global benchmark coordinates (Seoul, East Sea, high-latitude Arctic/Siberia, South America, Australia, Antarctica)                                                                                                                                                                                           |
| [`GRIB_to_Json.ipynb`](https://github.com/unchil/earth/tree/main/notebook/GRIB_to_Json.ipynb)                                     | **GFS GRIB2 to JSON Conversion Pipeline Analysis**<br>- Analyzes the decoding and transformation pipeline for GFS 1.0° GRIB2 atmospheric products (`pgrb2.1p00`) using `xarray` and `cfgrib`<br>- Filters isobaric pressure levels (`1000`–`10 mb`) and groups vector components (`u`/`v` → `wind`) and scalar variables (`t` → `air_temperature`, `r` → `relative_humidity`)<br>- Constructs metadata headers (`centerName`, `refTime`, `forecastTime`, etc.) and formats payload arrays compatible with the `earth` visualization engine                                                                                                                                                                                                                                                                                    |
| [`ClimateNetCDF_to_Json.ipynb`](https://github.com/unchil/earth/tree/main/notebook/ClimateNetCDF_to_Json.ipynb)                   | **NOAA CFS Flux Gaussian Grid Regridding & JSON Conversion Pipeline Analysis**<br>- Analyzes NOAA CFS (Climate Forecast System) T126 Gaussian Grid structure (`190 × 384`, `N=95` Gaussian latitudes from -89.28° to +89.28° and 384 longitude divisions)<br>- Evaluates bilinear interpolation with wrap/edge boundary padding vs. area-weighted flux-conserving regridding using `xESMF` (`conservative` method) with calculated midpoint cell bounds (`lat_b`, `lon_b`)<br>- Parses forecast valid/init times from file naming patterns (`flxfYYYYMMDDHH.01.YYYYMMDDHH.grb2`), constructs standard `earth` metadata headers, and flattens 2D arrays for JSON conversion                                                                                                                                                    |
| [`CrwBaaNetCDF_to_Json.ipynb`](https://github.com/unchil/earth/tree/main/notebook/CrwBaaNetCDF_to_Json.ipynb)                     | **NOAA Coral Reef Watch (CRW) Bleaching Alert Area NetCDF Analysis & JSON Conversion**<br>- Analyzes ERDDAP-sourced NetCDF structure for Coral Reef Watch 7-day maximum bleaching alert area (`CRW_BAA_7D_MAX`)<br>- Inspects dataset attributes, time bounds, coordinate system mapping (`-180°`–`180°` to `0°`–`360°`), and valid water mask metadata<br>- Evaluates JSON payload structure and header formatting required for integration into the `earth` visualization engine                                                                                                                                                                                                                                                                                                                                            |
| [`RtofsNetCDF_to_Json.ipynb`](https://github.com/unchil/earth/tree/main/notebook/RtofsNetCDF_to_Json.ipynb)                       | **RTOFS Ocean NetCDF Regridding & JSON Conversion Pipeline Analysis**<br>- Analyzes conversion of RTOFS diagnostic (`diag`) and prognostic (`prog`) NetCDF variables to the `0.5° × 0.5°` (`361 × 720`) global grid<br>- Builds a global ocean mask from TopoJSON land geometry, normalizes source longitudes to `0°`–`360°`, and uses `xESMF` (`nearest_s2d`, `periodic=True`) to regrid ocean variables<br>- Groups vector components into current products, extracts forecast/reference-time and variable metadata, and constructs headers and flattened JSON-compatible data arrays<br>- The final payload currently inserts an empty string in each `data` field rather than the computed interpolated array                                                                                                             |
| [`RtofsNetCDF_Ice_to_Json.ipynb`](https://github.com/unchil/earth/tree/main/notebook/RtofsNetCDF_Ice_to_Json.ipynb)               | **RTOFS Sea-Ice NetCDF Nearest-Neighbor Interpolation & JSON Conversion Pipeline Analysis**<br>- Analyzes conversion of RTOFS sea-ice fields (`ice_coverage`, `ice_temperature`, `ice_thickness`, `ice_uvelocity` + `ice_vvelocity` → `ice_currents`) to the `0.5° × 0.5°` (`361 × 720`) global grid<br>- Builds a shared valid-source-cell mask and `scipy.spatial.cKDTree`, then interpolates each variable from its nearest valid observation within the configured maximum distance (`2.0°` by default)<br>- Applies a per-time `ice_coverage` mask so ice-free cells and out-of-range targets become `null`, and prepares variable metadata, grid headers, and flattened JSON-compatible arrays<br>- The final payload currently inserts an empty string in each `data` field instead of the computed interpolated array |

---

## Web Frontend Architecture & Rendering Engine (`js/`)

The web frontend utilizes a modern **ES Module architecture** powered by **Deck.gl** and **Luma.gl** to render high-performance, GPU-accelerated 3D interactive weather and ocean visualization on a WebGL globe.

### Core Technologies & Libraries

* **Deck.gl (`@deck.gl/core`, `@deck.gl/layers`)**: High-performance WebGL2-powered 3D visualization framework.
    - **`GlobeView`**: Provides an interactive 3D spherical globe camera with zoom, pitch, bearing, and automated intro fly-to animations.
    - **`GeoJsonLayer`**: Renders geographic basemap layers (continents, oceans, lakes) and custom 10° lat/lon Graticule lines.
    - **`ScatterplotLayer`**: Renders interactive position markers upon coordinate click inspections.
* **Luma.gl (`@luma.gl/engine`)**: Low-level WebGL2/WebGPU graphics pipeline and shader engine.
    - Custom GLSL 300 es vertex and fragment shaders for 3D sphere geometries, GPU uniform buffers, and bilinear/trilinear texture samplers.
* **Native ES Modules & Web APIs**:
    - Modular component structure (`app.js`, `app-config.js`, `app-state.js`, `data-fetcher.js`, etc.).
    - `Fetch API` + `ReadableStream` for real-time byte tracking and downloading progress HUD feedback.
    - 3-hour TTL-based in-memory URL response caching (`urlResponseCache`).

---

### Frontend Architecture & Custom GPU Layers

| File / Component | Architectural Role & Implementation Details |
|:---|:---|
| `particle-trail-layer.js`<br>`luma-particle-config.js` | **Custom GPU Vector Particle Trail Layer (`ParticleTrailGlobeLayer`)**<br>- Computes and animates up to 300,000 active 3D particle trails entirely on the GPU via custom GLSL shaders<br>- Real-time sampling and blending of vector velocity textures (wind speed, ocean currents, sea-ice drift) with 1D Color LUT textures |
| `scalar-globe-layer.js`<br>`luma-scalar-config.js` | **Custom GPU Scalar Overlay Globe Layer (`ScalarGlobeLayer`)**<br>- Renders continuous 2D scalar fields (air temperature, humidity, salinity, sea height anomaly, coral bleaching alert levels, surface heat fluxes) over a 3D spherical mesh<br>- Performs high-speed WebGL bilinear interpolation and dynamic 1D Color Look-Up Table (LUT) texture color mapping |
| `deck-controller.js`<br>`base-layers.js` | **Deck.gl Viewport & Layer Tree Composition**<br>- Manages Deck.gl `GlobeView` camera viewports, intro zoom fly-to sequences, and layer tree compositing (Base Map, Scalar, Particle Trail, and Click Marker layers)<br>- Dynamically adjusts scalar grid resolution (`0.25°` to `2.0°`) based on zoom level |
| `flow-config.js`<br>`app-config.js` | **Flow & Scalar Presets, Color LUT Builder & Sampling**<br>- Defines color scale bounds, stops, units (`m/s`, `km/h`, `kn`, `°C`, `K`, `W/m²`), and metadata guides across all modes (`air`, `prog`, `diag`, `ice`, `flux`)<br>- Generates 1D RGBA Color LUT texture data dynamically and provides coordinate (Lon/Lat) bilinear sampling functions |
| `hud-ui.js`<br>`time-url-utils.js` | **Interactive HUD UI System & Time/URL Utilities**<br>- Renders the control panel (mode/overlay/pressure level selectors), download progress HUD, dynamic color scale legend, and coordinate inspector window<br>- Handles API query parameter construction (`time`, `level`), YYYYMMDDHH timestamp offset parsing, and coordinate formatting |

---