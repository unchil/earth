from dataclasses import dataclass
from datetime import datetime, timedelta
import argparse
import gc
import gzip
import json
from pathlib import Path
import re
import sqlite3
import time
from typing import Dict, List, Optional, Tuple

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.geometry import MultiPolygon, Point, Polygon, box
import xarray as xr
import xesmf as xe

MODE = "diag"
# 가중치/마스크 기본 경로 (실제 저장 시 _{grade} 접미사가 붙어 분리됨)
DEFAULT_WEIGHTS_PATH = f"/Library/WebServer/Documents/data/rtofs/{MODE}_weights.nc"
DEFAULT_MASK_PATH = f"/Library/WebServer/Documents/data/rtofs/{MODE}_ocean_mask.npy"
DEFAULT_TOPO_PATH = "/Users/unchil/AndroidStudioProjects/earth/data/earth_geojson/ne_50m_land.geojson"
DEFAULT_DOWNLOAD_DIR = f"/Library/WebServer/Documents/data/download/{MODE}"
DEFAULT_OUTPUT_DIR = "/Library/WebServer/Documents/data/rtofs"
DEFAULT_DB_PATH = "/Users/unchil/AndroidStudioProjects/OceanWaterInfo/oceanwater.sqlite"
POLYGON_LAYER = "land"

GRADE_VALUES = {
    "A": 0.0625,
    "B": 0.125,
    "C": 0.25,
    "D": 0.50,
    "E": 1.0,
}

DEFAULT_CURRENTS_GRADE = "D"
DEFAULT_SCALAR_GRADE = "B"
MASK_SOURCE_VAR = "ssh"
CURRENTS_SOURCE_VARS = ("u_barotropic_velocity", "v_barotropic_velocity")


@dataclass
class GridContext:
    grade: str
    step_deg: float
    lons: np.ndarray
    lats: np.ndarray
    grid_lon: np.ndarray
    grid_lat: np.ndarray
    nx: int
    ny: int
    ocean_mask: np.ndarray
    regridder: xe.Regridder


VERIFICATION_COORDINATES: List[Tuple[str, Point, bool]] = [
    ("서울 (내륙)", Point(126.9780, 37.5665), True),
    ("안양 (내륙)", Point(126.9568, 37.3943), True),
    ("동해 (해상)", Point(131.0000, 36.5000), False),
    ("고위도1 (대륙 내륙)", Point(96.65, 72.07), True),
    ("고위도2 (대륙 내륙)", Point(96.26, 67.89), True),
    ("고위도3 (북극 해양)", Point(6.54, 68.72), False),
    ("고위도4 (북극 해양)", Point(6.25, 73.87), False),
    ("남반구 (남아프리카 내륙)", Point(24.00, -30.00), True),
    ("남반구 (남미 브라질 내륙)", Point(305.00, -10.00), True),
    ("남반구 (호주 내륙)", Point(118.93, -26.36), True),
    ("적도/남반구 (인도네시아 내륙)", Point(97.52, 4.37), True),
    ("남반구 (남극 내륙)", Point(90.00, -87.00), True),
    ("남반구 (남극 내륙)", Point(180.39, -87.00), True),
    ("남반구 (남극 내륙)", Point(240.00, -87.00), True),
    ("남반구 (남극 내륙)", Point(360.00, -87.00), True),
    ("남반구 (남극 해빙)", Point(174.85, -81.00), False),
]

batch_data: List[Tuple] = []
current_data: List[Tuple] = []


def make_valid_safe(geom, grid_size: Optional[float] = None):
    """Shapely 버전에 관계없이 안전하게 geometry를 보정합니다.
    make_valid()는 grid_size 인자를 받지 않으므로 필요 시 set_precision()을 먼저 적용합니다.
    """
    if grid_size is not None:
        geom = shapely.set_precision(geom, grid_size=grid_size)
    try:
        return shapely.make_valid(geom, method="structure")
    except TypeError:
        return shapely.make_valid(geom)


def resolve_grade_for_output_type(
        output_type: str,
        currents_grade: str = DEFAULT_CURRENTS_GRADE,
        scalar_grade: str = DEFAULT_SCALAR_GRADE,
) -> str:
    if output_type == f"{MODE}_currents":
        return currents_grade
    return scalar_grade


def build_grid_spec(
        grade: str,
) -> Tuple[float, np.ndarray, np.ndarray, np.ndarray, np.ndarray, int, int]:
    step_deg = GRADE_VALUES[grade]
    lons = np.arange(0.0, 360.0, step_deg)
    lats = np.arange(90.0, -90.0 - step_deg, -step_deg)
    grid_lon, grid_lat = np.meshgrid(lons, lats)
    ny, nx = grid_lon.shape
    return step_deg, lons, lats, grid_lon, grid_lat, nx, ny


def grade_artifact_paths(base_weights: str, base_mask: str, grade: str) -> Tuple[Path, Path]:
    w_path = Path(base_weights)
    m_path = Path(base_mask)
    return (
        w_path.with_name(f"{w_path.stem}_{grade}{w_path.suffix}"),
        m_path.with_name(f"{m_path.stem}_{grade}{m_path.suffix}"),
    )


def load_land_360(
        topojson_path: str = DEFAULT_TOPO_PATH,
        layer: str = POLYGON_LAYER,
        fill_antarctica: bool = False,
):
    gdf = gpd.read_file(topojson_path)

    def _fill_antarctica_south_pole(
            land_360,
            south_lat_cutoff: float = -82.0,
            band_top_lat: float = -55.0,
    ):
        south_band = box(0.0, -90.0, 360.0, band_top_lat)
        pole_cap = box(0.0, -90.0, 360.0, south_lat_cutoff)

        non_south = shapely.difference(land_360, south_band)
        existing_south = shapely.intersection(land_360, south_band)

        merged_south = shapely.union_all([existing_south, pole_cap], grid_size=1e-7)
        merged_south = make_valid_safe(merged_south, grid_size=1e-7)

        result = shapely.union_all([non_south, merged_south], grid_size=1e-7)
        return make_valid_safe(result, grid_size=1e-7)

    def _unwrap_ring(coords):
        arr = np.asarray(coords, dtype=float).copy()
        if len(arr) < 2:
            return arr
        dx = np.diff(arr[:, 0])
        shifts = np.zeros(len(arr), dtype=float)
        shifts[1:] = np.cumsum(np.where(dx < -180.0, 360.0, np.where(dx > 180.0, -360.0, 0.0)))
        arr[:, 0] += shifts

        if abs(arr[-1, 0] - arr[0, 0]) > 180.0:
            return np.asarray(coords, dtype=float)
        return arr

    def _unwrap_geom(geom):
        if geom is None or geom.is_empty:
            return geom
        if isinstance(geom, Polygon):
            ext = _unwrap_ring(geom.exterior.coords)
            holes = [_unwrap_ring(h.coords) for h in geom.interiors]
            return Polygon(ext, holes)
        elif isinstance(geom, MultiPolygon):
            return MultiPolygon([_unwrap_geom(p) for p in geom.geoms])
        return geom

    unwrapped = gdf["geometry"].apply(_unwrap_geom)
    valid_geoms = make_valid_safe(unwrapped)

    west_box = box(-180.0, -90.0, 0.0, 90.0)
    east_box = box(0.0, -90.0, 360.0, 90.0)

    east_part = shapely.intersection(valid_geoms, east_box)
    west_part = shapely.intersection(valid_geoms, west_box)
    west_shifted = shapely.transform(west_part, lambda c: c + [360.0, 0.0])
    all_parts = make_valid_safe([*east_part, *west_shifted])
    land_360 = shapely.union_all(all_parts, grid_size=1e-7)

    if fill_antarctica:
        land_360 = _fill_antarctica_south_pole(land_360)

    return land_360


def extract_forecast_hour(file_path: Path) -> Optional[int]:
    match = re.search(r"_f(\d{3})_", file_path.name)
    if not match:
        return None
    return int(match.group(1))


def build_ocean_mask(land_360, grid_lon: np.ndarray, grid_lat: np.ndarray, grade: str) -> np.ndarray:
    ny, nx = grid_lon.shape
    step_deg = GRADE_VALUES[grade]
    print(f"[타겟 {step_deg}° 격자(grade={grade}, {ny}x{nx}) 해양 마스크 생성]")
    shapely.prepare(land_360)
    target_pts = shapely.points(grid_lon, grid_lat)
    mask = ~shapely.covers(land_360, target_pts)
    print(f"[2D 해양 마스크 생성 완료] grade={grade}")
    return mask


def save_weights(
        regridder: xe.Regridder,
        target_ocean_mask: np.ndarray,
        weights_file: Path,
        mask_file: Path,
) -> None:
    print(f"[가중치, 마스크 데이터 저장 시작] weights={weights_file.name}, mask={mask_file.name}")
    weights_file.parent.mkdir(parents=True, exist_ok=True)
    mask_file.parent.mkdir(parents=True, exist_ok=True)

    regridder.to_netcdf(str(weights_file))
    np.save(mask_file, target_ocean_mask)
    print("[가중치, 마스크 데이터 저장 완료]")


def get_or_create_grid_context(
        grade: str,
        land_360,
        first_nc_file: Path,
        base_weights_path: str = DEFAULT_WEIGHTS_PATH,
        base_mask_path: str = DEFAULT_MASK_PATH,
        rebuild: str = "Y",
) -> GridContext:
    step_deg, lons, lats, grid_lon, grid_lat, nx, ny = build_grid_spec(grade)
    weights_file, mask_file = grade_artifact_paths(base_weights_path, base_mask_path, grade)
    weights_file.parent.mkdir(parents=True, exist_ok=True)
    mask_file.parent.mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    reuse = False if rebuild == "Y" else (weights_file.exists() and mask_file.exists())

    print(
        f"[xESMF GridContext 준비] grade={grade} ({step_deg}°, {ny}x{nx}), "
        f"reuse={reuse}, weights={weights_file.name}"
    )

    if reuse:
        ocean_mask = np.load(mask_file)
    else:
        ocean_mask = build_ocean_mask(land_360, grid_lon, grid_lat, grade)

    with xr.open_dataset(first_nc_file, chunks={"MT": 1}) as ds:
        lon_2d = ds["Longitude"].compute().values % 360.0
        lat_2d = ds["Latitude"].compute().values
        mask_var = MASK_SOURCE_VAR if MASK_SOURCE_VAR in ds else next(iter(ds.data_vars))
        ssh_2d = ds[mask_var].isel(MT=0).squeeze().compute().values
        src_mask = np.isfinite(ssh_2d) & np.isfinite(lon_2d) & np.isfinite(lat_2d)

        ds_in_grid = xr.Dataset(
            coords={
                "lat": (["Y", "X"], np.asarray(lat_2d, dtype=np.float64)),
                "lon": (["Y", "X"], np.asarray(lon_2d, dtype=np.float64)),
            },
            data_vars={
                "mask": (["Y", "X"], src_mask.astype(np.int8)),
            },
        )

    ds_out_grid = xr.Dataset(
        coords={
            "lat": (["lat"], np.asarray(lats, dtype=np.float64)),
            "lon": (["lon"], np.asarray(lons, dtype=np.float64)),
        },
        data_vars={
            "mask": (["lat", "lon"], ocean_mask.astype(np.int8)),
        },
    )

    if reuse:
        regridder = xe.Regridder(
            ds_in_grid,
            ds_out_grid,
            method="nearest_s2d",
            periodic=True,
            weights=str(weights_file),
        )
    else:
        regridder = xe.Regridder(
            ds_in_grid,
            ds_out_grid,
            method="nearest_s2d",
            periodic=True,
            filename=str(weights_file),
            reuse_weights=False,
        )
        save_weights(regridder, ocean_mask, weights_file, mask_file)

    print(
        f"[xESMF GridContext 완료] grade={grade}, reuse={reuse}, "
        f"파일={weights_file.name}, 소요={time.time() - t0:.2f}초"
    )

    return GridContext(
        grade=grade,
        step_deg=step_deg,
        lons=lons,
        lats=lats,
        grid_lon=grid_lon,
        grid_lat=grid_lat,
        nx=nx,
        ny=ny,
        ocean_mask=ocean_mask,
        regridder=regridder,
    )


def interpolate_variable_xesmf(
        ds: xr.Dataset,
        spec: Dict,
        mt_idx: int,
        grid_ctx: GridContext,
) -> List[Optional[float]]:
    var_name = spec["name"]
    da = ds[var_name].isel(MT=mt_idx)
    if spec.get("has_layer", False) and "Layer" in da.dims:
        da = da.isel(Layer=0)

    da_2d = da.squeeze().compute()
    da_in = xr.DataArray(
        np.asarray(da_2d.values, dtype=np.float64),
        dims=["Y", "X"],
        coords={
            "lat": (["Y", "X"], np.asarray(ds["Latitude"].values, dtype=np.float64)),
            "lon": (["Y", "X"], np.asarray(ds["Longitude"].values % 360.0, dtype=np.float64)),
        },
    )

    regridded_da = grid_ctx.regridder(da_in)
    grid = regridded_da.values.copy()
    grid[~grid_ctx.ocean_mask] = np.nan

    return to_json_data(grid)


def process_rtofs_file(
        file_info: Tuple[Path, str, int],
        grid_contexts: Dict[str, GridContext],
        output_dir: str,
        conn: Optional[sqlite3.Connection] = None,
        currents_grade: str = DEFAULT_CURRENTS_GRADE,
        scalar_grade: str = DEFAULT_SCALAR_GRADE,
) -> List[str]:
    generated_files: List[str] = []
    file_path, ref_time, forecast_hour = file_info

    print(f"[{MODE} 파일 처리 시작] file={file_path.name}, ref_time={ref_time}, forecast_hour={forecast_hour}")

    with xr.open_dataset(file_path, chunks={"MT": 1}) as ds:
        diag_variable_specs = [
            {
                "name": var,
                "output_type": (
                    f"{MODE}_currents"
                    if var in CURRENTS_SOURCE_VARS
                    else f"{MODE}_{ds.data_vars[var].attrs.get('standard_name', var)}"
                ),
                "parameterName": ds.data_vars[var].attrs.get("standard_name", var),
                "parameterUnit": ds.data_vars[var].attrs.get("units", "unknown"),
                "surfaceName": "Sea Surface",
            }
            for var in ds.data_vars
        ]

        mt_raw = ds["MT"].compute().values
        mt_array = pd.to_datetime(mt_raw)

        if mt_array.size == 0:
            print(f"[스킵] MT가 비어 있습니다: {file_path}")
            return generated_files

        start_idx = 0
        end_idx = mt_array.size - 1

        grouped_specs: Dict[str, List[Dict]] = {}
        for spec in diag_variable_specs:
            if spec["name"] not in ds:
                print(f"[변수 없음] {file_path.name}: {spec['name']} 스킵")
                continue
            grouped_specs.setdefault(spec["output_type"], []).append(spec)

        center_name = ds.attrs.get("institution")

        for mt_idx in range(start_idx, end_idx + 1):
            t0 = time.time()
            time_str = pd.to_datetime(mt_array[mt_idx]).strftime("%Y%m%d%H")

            print(
                f" MT={mt_idx}/{mt_array.size - 1}, ref_time={ref_time}, "
                f"forecast_time={time_str}, forecast_hour={forecast_hour}"
            )

            for output_type, output_specs in grouped_specs.items():
                grade = resolve_grade_for_output_type(
                    output_type=output_type,
                    currents_grade=currents_grade,
                    scalar_grade=scalar_grade,
                )
                grid_ctx = grid_contexts[grade]
                payload: List[Dict] = []

                print(f"  -> output_type={output_type}, grade={grade} ({grid_ctx.step_deg}°)")

                for spec in output_specs:
                    try:
                        data = interpolate_variable_xesmf(
                            ds=ds,
                            spec=spec,
                            mt_idx=mt_idx,
                            grid_ctx=grid_ctx,
                        )

                        header = build_header(
                            spec=spec,
                            ref_time=ref_time,
                            forecast_time=forecast_hour,
                            data_length=len(data),
                            center_name=center_name,
                            grid_ctx=grid_ctx,
                        )

                        payload.append({"header": header, "data": data})
                    except Exception as error:
                        print(f"[변수 처리 오류] {file_path.name} / {spec['name']}: {error}")
                    finally:
                        gc.collect()

                if payload:
                    if conn:
                        payload_json = json.dumps(payload)
                        payload_gz = sqlite3.Binary(
                            gzip.compress(payload_json.encode("utf-8"), compresslevel=6)
                        )
                        record = (
                            time_str,
                            MODE,
                            output_type,
                            "surface",
                            "level",
                            payload_json,
                            payload_gz,
                        )
                        batch_data.append(record)
                        if forecast_hour == 0:
                            current_data.append(record)
                    else:
                        output_filename = save_payload(
                            output_dir=output_dir,
                            time_str=time_str,
                            output_type=output_type,
                            payload=payload,
                            step_deg=grid_ctx.step_deg,
                        )
                        generated_files.append(output_filename)

            print(f"[MT 완료] 소요 시간: {time.time() - t0:.2f}초")
            gc.collect()

    print(f"[{MODE} 파일 처리 완료] {file_path.name}")
    return generated_files


def to_json_data(grid: np.ndarray, round_digits: int = 2) -> List[Optional[float]]:
    rounded = np.round(grid, round_digits).flatten()
    nan_mask = np.isnan(rounded)
    return [None if is_nan else float(value) for value, is_nan in zip(rounded, nan_mask)]


def save_payload(
        output_dir: str,
        time_str: str,
        output_type: str,
        payload: List[Dict],
        step_deg: float,
) -> str:
    output_filename = f"{time_str}-surface-{output_type}-rtofs-{step_deg}.json"
    output_path = Path(output_dir) / output_filename

    with open(output_path, "w", encoding="utf-8") as file:
        json.dump(payload, file, ensure_ascii=False)

    size_mb = output_path.stat().st_size / 1024 / 1024
    print(f"[저장 완료] {MODE} / {output_type}: {output_filename} ({size_mb:.2f} MB)")
    return output_filename


def build_header(
        spec: Dict,
        ref_time: str,
        forecast_time: int,
        data_length: int,
        center_name: str,
        grid_ctx: GridContext,
) -> Dict:
    return {
        "parameterName": spec["parameterName"],
        "parameterUnit": spec["parameterUnit"],
        "refTime": ref_time,
        "forecastTime": forecast_time,
        "surfaceName": spec["surfaceName"],
        "centerName": center_name,
        "numberPoints": data_length,
        "nx": grid_ctx.nx,
        "ny": grid_ctx.ny,
        "lo1": float(grid_ctx.lons[0]),
        "la1": float(grid_ctx.lats[0]),
        "lo2": float(grid_ctx.lons[-1]),
        "la2": float(grid_ctx.lats[-1]),
        "dx": float(grid_ctx.step_deg),
        "dy": float(grid_ctx.step_deg),
    }


def get_prog_ref_time(first_diag_file: Path, first_forecast_hour: int) -> str:
    with xr.open_dataset(first_diag_file, chunks={"MT": 1}) as ds:
        mt_array = pd.to_datetime(ds["MT"].compute().values)
        if mt_array.size == 0:
            raise ValueError(f"기준 {MODE} 파일의 MT가 비어 있습니다: {first_diag_file}")

        ref_time = pd.to_datetime(mt_array[0]).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        if first_forecast_hour != 0:
            cur_dt = datetime.fromisoformat(ref_time.replace("Z", "+00:00"))
            target_dt = cur_dt - timedelta(hours=first_forecast_hour)
            ref_time = pd.to_datetime(target_dt).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    return ref_time


def get_first_rtofs_file(files_by_hour: Dict[int, Path]) -> Tuple[int, Path]:
    for forecast_hour, nc_file in files_by_hour.items():
        if nc_file.exists():
            return forecast_hour, nc_file

    raise FileNotFoundError(f"fxxx 순서의 첫 번째 {MODE}.nc 파일을 찾을 수 없습니다.")


def insert_payload(conn: sqlite3.Connection) -> bool:
    cursor = conn.cursor()

    try:
        stmt_batch = """INSERT INTO Earth_Tbl (forecast_time, mode, type, surface, level, grib2json, gzip)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
            grib2json = excluded.grib2json,
                                                                                          gzip = excluded.gzip
                     """

        cursor.executemany(stmt_batch, batch_data)
    except Exception as e:
        conn.rollback()
        print(f"Earth_Tbl Insert 중 오류 발생: {e}")
        return False

    try:
        stmt_current_del = """
                           DELETE FROM Earth_Current_Tbl
                           WHERE mode = :mode
                             AND type LIKE :type_prefix
                           """

        stmt_current_del_params = {
            "mode": MODE,
            "type_prefix": f"{MODE}%",
        }
        cursor.execute(stmt_current_del, stmt_current_del_params)
    except Exception as e:
        conn.rollback()
        print(f"Earth_Current_Tbl Delete 중 오류 발생: {e}")
        return False

    try:
        stmt_current = """INSERT INTO Earth_Current_Tbl (forecast_time, mode, type, surface, level, grib2json, gzip)
                          VALUES (?, ?, ?, ?, ?, ?, ?)
                              ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
            grib2json = excluded.grib2json,
                                                                                            gzip = excluded.gzip
                       """

        cursor.executemany(stmt_current, current_data)
    except Exception as e:
        conn.rollback()
        print(f"Earth_Current_Tbl Insert 중 오류 발생: {e}")
        return False

    conn.commit()
    print(f"batch_data[{len(batch_data)}], current_data[{len(current_data)}]: 데이터가 Insert 되었습니다.")
    return True


def cleanup_downloaded_files(download_dir: str, mode: str = MODE) -> int:
    download_path = Path(download_dir)
    pattern = f"rtofs_glo_*_f???_{mode}.nc"
    deleted_count = 0

    for file_path in sorted(download_path.glob(pattern)):
        if not file_path.is_file():
            continue
        try:
            file_path.unlink()
            deleted_count += 1
            print(f"[다운로드 파일 삭제 완료] {file_path}")
        except Exception as e:
            print(f"[다운로드 파일 삭제 실패] {file_path}: {e}")

    print(f"[정리 완료] {download_path} ({pattern}) 삭제된 파일 수: {deleted_count}개")
    return deleted_count


def validate_land_360(land_360) -> None:
    for name, pt, expected in VERIFICATION_COORDINATES:
        actual = land_360.covers(pt)
        status = "PASS" if actual == expected else "FAIL"
        print(f"[{status}] {name}: {pt} -> actual={actual} (expected={expected})")


def collect_rtofs_files(download_dir: str) -> Dict[int, Path]:
    download_path = Path(download_dir)
    pattern = f"rtofs_glo_*_f???_{MODE}.nc"
    files_by_hour: Dict[int, Path] = {}

    for file_path in sorted(download_path.glob(pattern)):
        forecast_hour = extract_forecast_hour(file_path)
        if forecast_hour is None:
            continue
        files_by_hour[forecast_hour] = file_path

    return dict(sorted(files_by_hour.items(), key=lambda item: item[0]))


def creat_argparse() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Convert RTOFS diag.nc files to GRIB2 JSON with per-type grid resolutions."
    )
    parser.add_argument("--download_dir", type=str, default=DEFAULT_DOWNLOAD_DIR)
    parser.add_argument("--output_dir", type=str, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--weights_path", type=str, default=DEFAULT_WEIGHTS_PATH)
    parser.add_argument("--mask_path", type=str, default=DEFAULT_MASK_PATH)
    parser.add_argument("--topo_path", type=str, default=DEFAULT_TOPO_PATH)
    parser.add_argument("--rebuild", type=str, default="Y", choices=["Y", "N"])
    parser.add_argument("--verify_data", type=str, default="N", choices=["Y", "N"])
    parser.add_argument("--fill_antarctica", type=str, default="N", choices=["Y", "N"])
    parser.add_argument(
        "--currents_grade",
        type=str,
        default=DEFAULT_CURRENTS_GRADE,
        choices=list(GRADE_VALUES.keys()),
        help="Grid grade for diag_currents (default: D = 0.50°)",
    )
    parser.add_argument(
        "--scalar_grade",
        type=str,
        default=DEFAULT_SCALAR_GRADE,
        choices=list(GRADE_VALUES.keys()),
        help="Grid grade for non-currents variables (default: B = 0.125°)",
    )
    parser.add_argument("--useDb", type=str, default="Y", choices=["Y", "N"])
    parser.add_argument("--db_path", type=str, default=DEFAULT_DB_PATH)
    return parser


def main() -> None:
    args = creat_argparse().parse_args()
    fill_antarctica = args.fill_antarctica == "Y"

    land_360 = load_land_360(
        topojson_path=args.topo_path,
        layer="land",
        fill_antarctica=fill_antarctica,
    )

    if args.verify_data == "Y":
        print("[데이터 검증 시작]")
        validate_land_360(land_360=land_360)
        raise SystemExit(0)

    conn: Optional[sqlite3.Connection] = None
    if args.useDb == "Y":
        conn = sqlite3.connect(args.db_path)

    Path(args.output_dir).mkdir(parents=True, exist_ok=True)
    files_by_hour = collect_rtofs_files(args.download_dir)
    if not files_by_hour:
        raise FileNotFoundError(f"처리할 RTOFS {MODE}.nc 파일이 없습니다: {args.download_dir}")

    first_hour, first_nc_file = get_first_rtofs_file(files_by_hour)
    print(f"[첫 번째 {MODE}.nc] f{first_hour:03d}: {first_nc_file.name}")

    ref_time = get_prog_ref_time(first_nc_file, first_hour)

    required_grades = list(dict.fromkeys([args.currents_grade, args.scalar_grade]))
    grid_contexts: Dict[str, GridContext] = {
        grade: get_or_create_grid_context(
            grade=grade,
            land_360=land_360,
            first_nc_file=first_nc_file,
            base_weights_path=args.weights_path,
            base_mask_path=args.mask_path,
            rebuild=args.rebuild,
        )
        for grade in required_grades
    }

    for forecast_hour, nc_file in files_by_hour.items():
        print(f"\n========== f{forecast_hour:03d} ({MODE}) 처리 시작 ==========")
        try:
            process_rtofs_file(
                file_info=(nc_file, ref_time, forecast_hour),
                grid_contexts=grid_contexts,
                output_dir=args.output_dir,
                conn=conn,
                currents_grade=args.currents_grade,
                scalar_grade=args.scalar_grade,
            )
        except Exception as error:
            print(f"[파일 처리 오류] {nc_file}: {error}")
        finally:
            gc.collect()
        print(f"========== f{forecast_hour:03d} ({MODE}) 처리 완료 ==========")

    if conn:
        if insert_payload(conn):
            cleanup_downloaded_files(args.download_dir, MODE)
        conn.close()


if __name__ == "__main__":
    main()
