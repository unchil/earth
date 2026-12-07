# earth

### Project Origin & Configuration Note
***"earth" can be found on GitHub at https://github.com/cambecc/earth. This is a copied project.***  
***"earth" is a project to visualize global weather and ocean conditions.***
**A customized instance of "earth" is available at https://earth.nullschool.net/.**

---


## A newly customized screenShot in my repository 
![earth preview](https://github.com/unchil/earth/blob/77989d56ac8be5f1793788daf3f13c22657b85f7/public/screenshot/screenshot.gif?raw=true)


### Topology file currently in use
***[earth-topo](https://github.com/unchil/earth/blob/42a925543d10453a46623917050cea3733238d25/public/topo/earth-topo.json)***

## About the Data

The **"Surface"** layer represents conditions at ground or water level. Overlays show another dimension of data using color across each selected mode.

### Data Sources
Operational model outputs are sourced from **[NOAA NCEP NOMADS](https://nomads.ncep.noaa.gov/)** (National Operational Model Archive and Distribution System). Directories are organized by forecast cycle date (`YYYYMMDD`) and run hour.

| Source | Endpoint / Directory | Description |
|:---|:---|:---|
| **NOMADS** | https://nomads.ncep.noaa.gov/ | NOAA/NCEP operational forecast server (HTTP/HTTPS, GRIB filter, OPeNDAP) |
| **GFS (prod)** | https://nomads.ncep.noaa.gov/pub/data/nccf/com/gfs/prod/ | Global Forecast System GRIB2 atmospheric products (`gfs.YYYYMMDD/CC/atmos/`, 00/06/12/18Z cycles) |
| **RTOFS (prod)** | https://nomads.ncep.noaa.gov/pub/data/nccf/com/rtofs/prod/ | Global Real-Time Ocean Forecast System NetCDF products (`rtofs.YYYYMMDD/`, prognostic / diagnostic / ice) |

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

#### 3. Ocean Diagnostic (`diag`)
Diagnostic ocean circulation and vertical layer structure at surface.

| Overlay | Description | Units | Color Scale Bounds |
|:---|:---|:---|:---|
| **Ocean** | Depth-averaged barotropic current vector speed and direction | `m/s`, `km/h`, `kn`, `mph` | `0` to `1.5 m/s` |
| **Height** | Sea surface height anomaly | `m` | `-1.5` to `1.5 m` |
| **BoundaryLayerThickness** | Sea surface boundary layer thickness | `m` | `0` to `300 m` |
| **MixedLayerThickness** | Sea mixed layer thickness | `m` | `0` to `300 m` |

#### 4. Polar Glaciers (`ice`)
Sea ice drift and physical ice properties at surface.

| Overlay | Description | Units | Color Scale Bounds |
|:---|:---|:---|:---|
| **Ice** | Sea ice drift vector speed and direction | `m/s`, `km/h`, `kn`, `mph` | `0` to `1.5 m/s` |
| **Temperature** | Sea ice temperature | `°C`, `°F`, `K` | `-40` to `0 °C` |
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

## Automated Data Collection & Conversion Scripts (`public/bin/`)

**NetCDF / GRIB2 download and conversion scripts are located in [`/public/bin`](https://github.com/unchil/earth/tree/dc399151da1c8bc7f8adc8452d2a14cb4b03aaa3/public/bin).**  
The `public/bin/` directory contains scripts that fetch and transform atmospheric (GFS) and oceanographic (RTOFS) data from NOAA NOMADS servers.

### Script Overview

| Script | Description & Implementation Details |
|:---|:---|
| `gfs_Collector.py` | **Automated GFS Atmospheric Data Collection & GRIB2 Decoding**<br>- Queries NOAA NOMADS (`filter_gfs_1p00.pl`) for the latest `gfs.YYYYMMDD` cycle and downloads 1.0° GRIB2 subsets (`UGRD`, `VGRD`, `TMP`, `RH`) across 7 isobaric levels (`1000`–`10 mb`) at 3-hour forecast intervals (`--maxH`, default `72`h)<br>- Validates binary responses against HTML/404 error patterns, automatically falls back to the previous day's latest cycle on missing data (`--retry`), and supports separate `all` / `download` / `decoding` execution modes (`--type`)<br>- Decodes fields via `xarray` + `cfgrib`, merges `u`/`v` components into `wind` payloads, upserts records into SQLite (`Earth_Tbl` & `Earth_Current_Tbl`, `--useDb Y`), and deletes processed GRIB2 files upon commit |
| `RtofsCollector.py` | **Automated RTOFS Ocean & Sea-Ice NetCDF Collection**<br>- Scrapes NOAA NOMADS (`rtofs/prod/ice`) to find the most recent `rtofs.YYYYMMDD` directory containing a complete forecast set (`--start-hour`, `--step-hours`, `--duration-hours`, default `f000`–`f072` every 3h)<br>- Streams and decompresses `.nc.gz` archives for selected dataset types (`--file-types`: `prog`, `diag`, `ice`) with automatic retry and partial-file cleanup |
| `RtofsProgToGribJson.py` | **RTOFS Prognostic (`prog`) Spherical Regridding & JSON Conversion**<br>- Regrids 2D ocean surface prognostic variables (`sst`, `sss`, `u_velocity` + `v_velocity` → `prog_currents`) onto a `0.5° × 0.5°` (`361 × 720`) global grid using `xESMF` (`nearest_s2d`, `periodic=True`) with cached NetCDF weights and a TopoJSON-derived (`countries-50m.json`) ocean mask<br>- Upserts payloads into SQLite (`Earth_Tbl` & `Earth_Current_Tbl`) or exports JSON files (`--useDb N`), prunes stale `Earth_Current_Tbl` rows, and cleans up source `prog.nc` files after successful DB commit |
| `RtofsDiagToGribJson.py` | **RTOFS Diagnostic (`diag`) Spherical Regridding & JSON Conversion**<br>- Regrids ocean diagnostic surface variables (`ssh`, `u_barotropic_velocity` + `v_barotropic_velocity` → `diag_currents`, `surface_boundary_layer_thickness`, `mixed_layer_thickness`) onto the `0.5° × 0.5°` global ocean grid via `xESMF` with reusable weights and land masking<br>- Upserts records into SQLite (`Earth_Tbl` & `Earth_Current_Tbl`) or writes JSON outputs, purges outdated current records, and deletes source `diag.nc` files upon commit |
| `RtofsIceToGribJson.py` | **RTOFS Sea Ice (`ice`) KD-Tree Interpolation & JSON Conversion**<br>- Interpolates polar sea-ice fields (`ice_coverage`, `ice_temperature`, `ice_thickness`, `ice_uvelocity` + `ice_vvelocity` → `ice_currents`) onto the `0.5° × 0.5°` global grid using a cached `scipy.spatial.cKDTree` (`shared_grid_ice.pkl`) bounded by `--max_dist_deg` (default `2.0°`)<br>- Applies dynamic `ice_coverage > 0` masking per timestamp (`build_no_ice_grid_mask`) so ice-free ocean cells remain `null`, upserts into SQLite (or writes JSON + `catalog.json`), and removes processed `ice.nc` files after commit |


---

## Data Processing & Analysis Notebooks (`public/notebook/`)

**Jupyter Notebooks for topology validation and GRIB2 conversion analysis are located in [`public/notebook/`](https://github.com/unchil/earth/tree/c8d366d470f72a7086092424fd8d4e5bf9028bfd/public/notebook).**

### Notebook Overview

| Notebook                                                                                                                                                                     | Description & Implementation Details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
|:-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------|:------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [`earth_topo_PointsValidityCheck.ipynb`](https://github.com/unchil/earth/blob/333d16be95ac2a3ed85688c0fab3f1b797ad955f/public/notebook/earth_topo_PointsValidityCheck.ipynb) | **TopoJSON Land Geometry Unwrapping & Spatial Validity Check**<br>- Extracts land geometry (`land1` layer) from `earth-topo.json` and performs anti-meridian (±180° date line) unwrapping (`_unwrap_geom`) to prevent polygon distortion/tearing when converting to a `0°`–`360°` longitude coordinate system<br>- Fills missing Antarctic inland and south pole (-90°) cap regions (`_fill_antarctica_south_pole`) for complete polar coverage<br>- Validates spatial accuracy using `shapely.covers()` against global benchmark coordinates (Seoul, East Sea, high-latitude Arctic/Siberia, South America, Australia, Antarctica) |
| [`GRIB_to_Json.ipynb`](https://github.com/unchil/earth/blob/39420bf7b14051cf0afa943ef5f7ac4855655005/public/notebook/GRIB_to_Json.ipynb)                                     | **GFS GRIB2 to JSON Conversion Pipeline Analysis**<br>- Analyzes the decoding and transformation pipeline for GFS 1.0° GRIB2 atmospheric products (`pgrb2.1p00`) using `xarray` and `cfgrib`<br>- Filters isobaric pressure levels (`1000`–`10 mb`) and groups vector components (`u`/`v` → `wind`) and scalar variables (`t` → `air_temperature`, `r` → `relative_humidity`)<br>- Constructs metadata headers (`centerName`, `refTime`, `forecastTime`, etc.) and formats payload arrays compatible with the `earth` visualization engine                                                                                          |
| [`RtofsNetCDF_to_Json.ipynb`](https://github.com/unchil/earth/blob/39420bf7b14051cf0afa943ef5f7ac4855655005/public/notebook/RtofsNetCDF_to_Json.ipynb)                       | **RTOFS Ocean NetCDF Regridding & JSON Conversion Pipeline Analysis**<br>- Analyzes conversion of RTOFS diagnostic (`diag`) and prognostic (`prog`) NetCDF variables to the `0.5° × 0.5°` (`361 × 720`) global grid<br>- Builds a global ocean mask from TopoJSON land geometry, normalizes source longitudes to `0°`–`360°`, and uses `xESMF` (`nearest_s2d`, `periodic=True`) to regrid ocean variables<br>- Groups vector components into current products, extracts forecast/reference-time and variable metadata, and constructs headers and flattened JSON-compatible data arrays<br>- The final payload currently inserts an empty string in each `data` field rather than the computed interpolated array |
| [`RtofsNetCDF_Ice_to_Json.ipynb`](https://github.com/unchil/earth/blob/5daba27df24763e413dd64930d85ddf87ea035ce/public/notebook/RtofsNetCDF_Ice_to_Json.ipynb)               | **RTOFS Sea-Ice NetCDF Nearest-Neighbor Interpolation & JSON Conversion Pipeline Analysis**<br>- Analyzes conversion of RTOFS sea-ice fields (`ice_coverage`, `ice_temperature`, `ice_thickness`, `ice_uvelocity` + `ice_vvelocity` → `ice_currents`) to the `0.5° × 0.5°` (`361 × 720`) global grid<br>- Builds a shared valid-source-cell mask and `scipy.spatial.cKDTree`, then interpolates each variable from its nearest valid observation within the configured maximum distance (`2.0°` by default)<br>- Applies a per-time `ice_coverage` mask so ice-free cells and out-of-range targets become `null`, and prepares variable metadata, grid headers, and flattened JSON-compatible arrays<br>- The final payload currently inserts an empty string in each `data` field instead of the computed interpolated array |

