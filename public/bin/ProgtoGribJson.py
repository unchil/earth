from datetime import datetime, timedelta
import argparse
import gc
import json
from pathlib import Path
import pickle
import re
import sqlite3
import time
from typing import Dict, List, Optional, Tuple
import warnings
import geopandas as gpd
import numpy as np
import pandas as pd
from scipy.interpolate import LinearNDInterpolator
from scipy.spatial import Delaunay
from shapely import transform
from shapely.validation import make_valid
import topojson as tp
import xarray as xr
import shapely
from shapely.geometry import Point, Polygon, MultiPolygon, box

MODE = "prog"
DB_MODE = "ocean"
DEFAULT_TOPO_PATH = "/Library/WebServer/Documents/data/earth_topo/countries-50m.json"
DEFAULT_LAND_BUFFER_METERS = 0.0
DEFAULT_DOWNLOAD_DIR = "/Library/WebServer/Documents/data/download"
DEFAULT_OUTPUT_DIR = "/Library/WebServer/Documents/data/rtofs"
DEFAULT_PROG_GRID_PATH = "/Library/WebServer/Documents/data/rtofs/shared_grid_prog.pkl"
DEFAULT_DB_PATH = "/Users/unchil/AndroidStudioProjects/OceanWaterInfo/oceanwater.sqlite"
POLYGON_LAYER = "land"
TARGET_LONS = np.arange(0, 360, 1.0)
TARGET_LATS = np.arange(90, -91, -1.0)
GRID_LON, GRID_LAT = np.meshgrid(TARGET_LONS, TARGET_LATS)
NY, NX = GRID_LON.shape
VERIFICATION_COORDINATES: List[Tuple[str, Point, bool]] = [
    ("서울 (내륙)", Point( 126.9780, 37.5665), True),
    ("안양 (내륙)", Point( 126.9568, 37.3943) , True),
    ("동해 (해상)", Point( 131.0000, 36.5000) , False),
    ("고위도1 (대륙 내륙)", Point( 96.65, 72.07) , True),
    ("고위도2 (대륙 내륙)", Point( 96.26, 67.89), True),
    ("고위도3 (븍극 해양)", Point( 6.54, 68.72) , False),
    ("고위도4 (븍극 해양)", Point( 6.25, 73.87) , False),
    # --- 아래 4개 좌표 수정 (경도, 위도 순서 및 남반구 '-' 부호 적용) ---
    ("남반구 (남아프리카 내륙)", Point(24.00, -30.00), True),
    ("남반구 (남미 브라질 내륙)", Point(305.00, -10.00), True),  # 서경 55° -> 305°
    ("남반구 (호주 내륙)", Point(118.93, -26.36), True),
    ("적도/남반구 (인도네시아 내륙)", Point(97.52, 4.37), True),
]
PROG_VARIABLE_SPECS: List[Dict] = [
    {
        "name": "sst",
        "output_type": "prog_temperature",
        "parameterCategory": 2,
        "parameterCategoryName": "Temperature",
        "parameterNumber": 0,
        "parameterNumberName": "Sea_surface_temperature",
        "parameterUnit": "degC",
        "surface1Type": 1,
        "surface1TypeName": "Ground or water surface",
        "surface1Value": 0,
        "has_layer": True,
    },
    {
        "name": "sss",
        "output_type": "prog_salinity",
        "parameterCategory": 3,
        "parameterCategoryName": "Mass",
        "parameterNumber": 1,
        "parameterNumberName": "Sea_surface_salinity",
        "parameterUnit": "psu",
        "surface1Type": 1,
        "surface1TypeName": "Ground or water surface",
        "surface1Value": 0,
        "has_layer": True,
    },
    {
        "name": "u_velocity",
        "output_type": "prog_currents",
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 2,
        "parameterNumberName": "U_component_of_current",
        "parameterUnit": "m.s-1",
        "surface1Type": 160,
        "surface1TypeName": "Depth below sea level",
        "surface1Value": 0,
        "has_layer": True,
    },
    {
        "name": "v_velocity",
        "output_type": "prog_currents",
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 3,
        "parameterNumberName": "V_component_of_current",
        "parameterUnit": "m.s-1",
        "surface1Type": 160,
        "surface1TypeName": "Depth below sea level",
        "surface1Value": 0,
        "has_layer": True,
    },
]

batch_data: List[Tuple] = []
current_data: List[Tuple] = []

def load_land_360(topojson_path: str= DEFAULT_TOPO_PATH, layer:str= POLYGON_LAYER):
    gdf = gpd.read_file(topojson_path, layer=layer)

    def _unwrap_ring(coords):
        arr = np.asarray(coords, dtype=float).copy()
        if len(arr) < 2:
            return arr
        # 인접 꼭짓점 경도 차이가 180°를 넘으면(±180° 날짜변경선 횡단) 연속 좌표로 펼침
        dx = np.diff(arr[:, 0])
        shifts = np.zeros(len(arr), dtype=float)
        shifts[1:] = np.cumsum(np.where(dx < -180.0, 360.0, np.where(dx > 180.0, -360.0, 0.0)))
        arr[:, 0] += shifts

        # 남극처럼 지구 한 바퀴(360°)를 통째로 감싸 시작점과 끝점이 360° 차이나는 링은 원본 유지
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

    # 1. [핵심] 어떠한 공간 연산보다 먼저 ±180° 점프 선분을 연속 좌표로 언래핑
    unwrapped = gdf["geometry"].apply(_unwrap_geom)
    valid_geoms = shapely.make_valid(unwrapped, method="structure")

    # 2. 이제 모든 폴리곤이 [-180, 360] 범위 내에서 찢어짐 없이 유효하므로 0° 기준으로 분할
    west_box = box(-180.0, -90.0, 0.0, 90.0)
    east_box = box(0.0, -90.0, 360.0, 90.0)

    east_part = shapely.intersection(valid_geoms, east_box)  # 0 ~ 360 (유라시아+추코트카 포함)
    west_part = shapely.intersection(valid_geoms, west_box)  # -180 ~ 0 (아메리카, 서유럽/아프리카)
    west_shifted = shapely.transform(west_part, lambda c: c + [360.0, 0.0])  # 180 ~ 360으로 이동

    # 3. 최종 병합
    all_parts = shapely.make_valid([*east_part, *west_shifted], method="structure")

    return shapely.union_all(all_parts, grid_size=1e-7)



def validate_land_360(
        land_360: gpd.GeoDataFrame
) -> None:
    for name, pt, expected in VERIFICATION_COORDINATES:
        actual = land_360.covers(pt)
        status = "PASS" if actual == expected else "FAIL"
        print(f"[{status}] {name}: {pt} -> actual={actual} (expected={expected})")


def compute_ocean_mask(
        land_360,
        ds: xr.Dataset,
        lat_name: str = "Latitude",
        lon_name: str = "Longitude"
) -> np.ndarray:
    t0 = time.time()

    print(f"[compute_ocean_mask] 시작 대량 격자 연산을 위한 R-tree 인덱스 생성 필수")

    shapely.prepare(land_360)

    lat = ds[lat_name].compute().values
    lon = ds[lon_name].compute().values

    if lat.ndim == 1 and lon.ndim == 1:
        lon_2d, lat_2d = np.meshgrid(lon, lat)
    else:
        lon_2d, lat_2d = lon, lat

    print(f"[compute_ocean_mask] 경도를 0~360 범위로 정규화하여 포인트 생성 및  마스크 생성")

    pts = shapely.points(lon_2d % 360.0, lat_2d)
    is_ocean = ~shapely.covers(land_360, pts)

    print(f"[compute_ocean_mask] 완료 (해양 셀={is_ocean.sum():,}개, 소요={time.time() - t0:.2f}초)")
    return is_ocean.flatten()


def build_shared_triangulation(
        first_nc_file: Path,
        variable_specs: List[Dict],
        topojson_path: str ,
        layer:str,
        pad_deg: float = 2.0  # 0°/360° 양쪽 경계에 2도씩 여유 패딩 추가
) -> Dict:
    print(f"[build_shared_triangulation] 공통 Delaunay 생성 기준 파일: {first_nc_file}")
    t0 = time.time()

    land_360 = load_land_360( topojson_path=topojson_path, layer=layer )
    validate_land_360(land_360=land_360)

    with xr.open_dataset(first_nc_file, chunks={"MT": 1}) as ds:
        mt_array = pd.to_datetime(ds["MT"].compute().values)
        if mt_array.size == 0:
            raise ValueError(f"기준 파일의 MT가 비어 있습니다: {first_nc_file}")

        print(f"[build_shared_triangulation] RTOFS 경도가 360을 넘을 수 있으므로 0~360으로 정규화")
        lon_raw = (ds["Longitude"].compute().values % 360.0).flatten()
        lat_raw = ds["Latitude"].compute().values.flatten()
        n_cells = lon_raw.size

        print(f"[build_shared_triangulation] 해양 좌표 마스크 추출")
        ocean_mask_1d = compute_ocean_mask(land_360, ds)

        # 2) 모든 변수의  유효(non-NaN)한 격자 마스크 생성 (|= 사용)
        vars_valid_mask = np.ones(n_cells, dtype=bool)
        checked_vars: List[str] = []

        for spec in variable_specs:
            var_name = spec["name"]
            if var_name not in ds:
                print(f"[경고] '{var_name}' 변수가 파일에 없어 제외합니다.")
                continue

            has_layer = bool(spec.get("has_layer", False))
            try:
                da = ds[var_name]
                if "MT" in da.dims:
                    da = da.isel(MT=0)
                if has_layer and "Layer" in da.dims:
                    da = da.isel(Layer=0)
                val_1d = da.squeeze().compute().values.flatten()
            except Exception as exc:
                print(f"[경고] '{var_name}' 변수 로드 실패로 제외합니다: {exc}")
                continue

            if val_1d.size != n_cells:
                print( f"[경고] '{var_name}' 원소 수({val_1d.size})가 격자 수({n_cells})와 달라 제외합니다.")
                continue

            vars_valid_mask |= np.isfinite(val_1d)
            checked_vars.append(var_name)

        if not checked_vars:
            raise ValueError("유효성 검사에 성공한 변수가 하나도 없습니다.")


        # 3) 해양 마스크 + 변수 유효 마스크 + 좌표 결측치 제거 결합
        valid_mask = ocean_mask_1d & vars_valid_mask & np.isfinite(lon_raw) & np.isfinite(lat_raw)
        valid_indices = np.flatnonzero(valid_mask)

        if len(valid_indices) == 0:
            raise ValueError("공통 Delaunay 생성을 위한 유효 points가 없습니다.")

        base_lon = lon_raw[valid_indices]
        base_lat = lat_raw[valid_indices]
        base_idx = np.arange(len(base_lon))

        # --- [핵심] 0°/360° 경계면 패딩(Wrapping) 처리 ---
        # 1) 0° ~ pad_deg 구간 점들을 +360° 이동시켜 오른쪽(360°~362°)에 복제
        left_edge = base_lon < pad_deg
        right_pad_lon = base_lon[left_edge] + 360.0
        right_pad_lat = base_lat[left_edge]
        right_pad_idx = base_idx[left_edge]

        # 2) (360° - pad_deg) ~ 360° 구간 점들을 -360° 이동시켜 왼쪽(-2°~0°)에 복제
        right_edge = base_lon > (360.0 - pad_deg)
        left_pad_lon = base_lon[right_edge] - 360.0
        left_pad_lat = base_lat[right_edge]
        left_pad_idx = base_idx[right_edge]

        # 3) 원본 + 좌/우 패딩 점 결합
        padded_lon = np.concatenate([base_lon, right_pad_lon, left_pad_lon])
        padded_lat = np.concatenate([base_lat, right_pad_lat, left_pad_lat])
        wrap_indices = np.concatenate([base_idx, right_pad_idx, left_pad_idx])

        points = np.column_stack((padded_lon, padded_lat))

        #points = np.column_stack((lon_raw[valid_indices], lat_raw[valid_indices]))

    gc.collect()
    print(
        f"[바다 영역 유효 격자 추출 완료] 원본={len(base_lon):,}개, "
        f"패딩 추가={len(points) - len(base_lon):,}개, 총 points={len(points):,}개"
    )
    print(f"[공통 Delaunay] points={len(points):,} 생성 중...")

    tri = Delaunay(points)

    elapsed = time.time() - t0
    print(f"[build_shared_triangulation] 공통 Delaunay 완료 소요 시간: {elapsed:.2f}초")

    return {
        "tri": tri,
        "valid_mask": valid_mask,
        "wrap_indices": wrap_indices,  # 보간 시 값 배열 매핑용 인덱스 저장
        "points": points,
        "total_cells": int(valid_mask.size),
        "source_file": str(first_nc_file),
    }


def load_shared_grid(
        shared_grid_path: str
) -> Dict:
    grid_file = Path(shared_grid_path)
    if not grid_file.exists():
        raise FileNotFoundError(f"shared_grid 파일을 찾을 수 없습니다: {grid_file}")

    with open(grid_file, "rb") as f:
        shared_grid = pickle.load(f)

    required_keys = {"tri", "valid_mask", "points", "wrap_indices"}
    missing = required_keys - set(shared_grid.keys())
    if missing:
        raise ValueError(f"shared_grid 필수 키가 누락되었습니다: {sorted(missing)}")

    valid_mask = np.asarray(shared_grid["valid_mask"], dtype=bool)
    points = np.asarray(shared_grid["points"])
    tri: Delaunay = shared_grid["tri"]
    wrap_indices = np.asarray(shared_grid["wrap_indices"], dtype=np.int64)

    if valid_mask.ndim != 1:
        raise ValueError(f"valid_mask는 1차원 배열이어야 합니다. 현재 ndim={valid_mask.ndim}")

    if len(wrap_indices) != len(points) or len(points) != tri.npoints:
        raise ValueError("shared_grid 내부 정합성 오류")

    print(f"[shared_grid 로드 완료] {grid_file} (points={len(points)})")
    return shared_grid


def save_shared_grid(shared_grid: Dict, shared_grid_path: str) -> Path:
    grid_file = Path(shared_grid_path)
    grid_file.parent.mkdir(parents=True, exist_ok=True)

    with open(grid_file, "wb") as f:
        pickle.dump(shared_grid, f, protocol=pickle.HIGHEST_PROTOCOL)

    size_mb = grid_file.stat().st_size / 1024 / 1024
    print(f"[shared_grid 저장 완료] {grid_file} ({size_mb:.2f} MB)")
    return grid_file


def get_or_create_shared_grid(
        shared_grid_path: str ,
        first_nc_file: Path ,
        variable_specs: List[Dict] ,
        topojson_path: str ,
        rebuild: bool ,
        layer
) -> Dict:
    grid_file = Path(shared_grid_path)
    if grid_file.exists() and not rebuild:
        return load_shared_grid(shared_grid_path)

    shared_grid = build_shared_triangulation(
        first_nc_file=first_nc_file,
        variable_specs=variable_specs,
        topojson_path=topojson_path,
        layer=layer
    )
    save_shared_grid(shared_grid, shared_grid_path)
    return shared_grid


def get_prog_ref_time(first_prog_file: Path, first_forecast_hour: int) -> str:
    with xr.open_dataset(first_prog_file, chunks={"MT": 1}) as ds:
        mt_array = pd.to_datetime(ds["MT"].compute().values)
        if mt_array.size == 0:
            raise ValueError(f"기준 prog 파일의 MT가 비어 있습니다: {first_prog_file}")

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


def extract_forecast_hour(file_path: Path) -> Optional[int]:
    match = re.search(r"_f(\d{3})_", file_path.name)
    if not match:
        return None
    return int(match.group(1))


def collect_rtofs_files(download_dir: str) -> Dict[int, Path]:
    """download_dir에서 prog에 해당하는 nc 파일을 수집하여 forecast_hour 오름차순으로 반환"""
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
        description="Convert RTOFS prog.nc files to GRIB2 JSON using a reusable shared_grid file."
    )
    parser.add_argument(
        "--download_dir",
        type=str,
        default=DEFAULT_DOWNLOAD_DIR,
        help="RTOFS NetCDF download directory",
    )
    parser.add_argument(
        "--output_dir",
        type=str,
        default=DEFAULT_OUTPUT_DIR,
        help="Output directory for JSON files",
    )
    parser.add_argument(
        "--shared_grid_path",
        type=str,
        default=DEFAULT_PROG_GRID_PATH,
        help="Path to save/load reusable shared_grid pickle file",
    )
    parser.add_argument(
        "--topo_path",
        type=str,
        default=DEFAULT_TOPO_PATH,
        help="Path to TopoJSON land/coastline file",
    )
    parser.add_argument(
        "--buffer_meters",
        type=float,
        default=DEFAULT_LAND_BUFFER_METERS,
        help="Land polygon buffer in meters (default: 0.0)",
    )
    parser.add_argument(
        "--rebuild_shared_grid",
        action="store_true",
        help="Force rebuild and overwrite shared_grid file even if it already exists",
    )
    parser.add_argument(
        "--check_coords",
        action="store_true",
        help="Verify masked (lon, lat) coordinates against shared_grid points",
    )
    parser.add_argument(
        "--verify_data",
        type=str,
        default="N",
        choices=["Y", "N"],
        help="Verify inland/ocean sample coordinates on generated data (default: N)",
    )
    parser.add_argument(
        "--mt_range",
        type=int,
        nargs=2,
        default=None,
        help="Optional MT index range: --mt_range 0 0",
    )
    parser.add_argument(
        "--useDb",
        type=str,
        default="Y",
        choices=["Y", "N"],
        help="Whether a database insert occurred (default: Y)",
    )
    parser.add_argument(
        "--db_path",
        type=str,
        default=DEFAULT_DB_PATH,
        help="SQLite database file path",
    )
    return parser


def validate_dataset_grid_compatibility(
        ds: xr.Dataset,
        shared_grid: Dict,
        file_path: Path,
        check_coords: bool = False,
        coord_atol: float = 1e-4,
) -> None:
    valid_mask: np.ndarray = shared_grid["valid_mask"]
    wrap_indices = shared_grid["wrap_indices"]
    points: np.ndarray = shared_grid["points"]
    tri: Delaunay = shared_grid["tri"]

    if "Latitude" not in ds or "Longitude" not in ds:
        raise KeyError(f"좌표 변수(Latitude/Longitude)가 없습니다: {file_path.name}")

    lat_flat = ds["Latitude"].compute().values.flatten()
    lon_flat = normalize_longitude(ds)

    if lat_flat.size != valid_mask.size or lon_flat.size != valid_mask.size:
        raise ValueError(
            f"좌표 격자 크기 불일치 ({file_path.name}): "
            f"lat={lat_flat.size}, lon={lon_flat.size}, valid_mask={valid_mask.size}"
        )

    masked_points = np.column_stack((lon_flat[wrap_indices], lat_flat[wrap_indices]))
    if masked_points.shape != points.shape:
        raise ValueError(
            f"유효 포인트 배열 형태 불일치 ({file_path.name}): "
            f"current={masked_points.shape}, shared={points.shape}"
        )

    if masked_points.shape[0] != tri.npoints:
        raise ValueError(
            f"유효 포인트 수와 Delaunay 정점 수 불일치 ({file_path.name}): "
            f"current={masked_points.shape[0]}, tri.npoints={tri.npoints}"
        )

    if check_coords and not np.allclose(masked_points, points, atol=coord_atol, equal_nan=False):
        raise ValueError(
            f"유효 좌표(lon, lat) 값 불일치 ({file_path.name}, atol={coord_atol}). "
            f"--rebuild_shared_grid 옵션으로 재생성 여부를 확인하세요."
        )



def to_json_data(grid: np.ndarray, round_digits: int = 2) -> List[Optional[float]]:
    rounded = np.round(grid, round_digits).flatten()
    nan_mask = np.isnan(rounded)
    return [None if is_nan else float(value) for value, is_nan in zip(rounded, nan_mask)]


def build_header(
        spec: Dict,
        ref_time: str,
        forecast_time: int,
        data_length: int,
) -> Dict:
    return {
        "discipline": 10,
        "disciplineName": "Oceanographic products",
        "center": -3,
        "centerName": "National Centers for Environmental Prediction",
        "refTime": ref_time,
        "forecastTime": forecast_time,
        "parameterCategory": spec["parameterCategory"],
        "parameterCategoryName": spec["parameterCategoryName"],
        "parameterNumber": spec["parameterNumber"],
        "parameterNumberName": spec["parameterNumberName"],
        "parameterUnit": spec["parameterUnit"],
        "surface1Type": spec["surface1Type"],
        "surface1TypeName": spec["surface1TypeName"],
        "surface1Value": spec["surface1Value"],
        "numberPoints": data_length,
        "nx": NX,
        "ny": NY,
        "lo1": float(TARGET_LONS[0]),
        "la1": float(TARGET_LATS[0]),
        "lo2": float(TARGET_LONS[-1]),
        "la2": float(TARGET_LATS[-1]),
        "dx": 1.0,
        "dy": 1.0,
    }


def interpolate_variable(
        ds: xr.Dataset,
        spec: Dict,
        mt_idx: int,
        shared_grid: Dict,
        file_path: Path,
) -> List[Optional[float]]:

    raw = get_variable_2d(
        ds=ds,
        variable_name=spec["name"],
        mt_idx=mt_idx,
        has_layer=spec["has_layer"],
    )

    values = validate_variable_compatibility(
        raw_1d=raw,
        shared_grid=shared_grid,
        file_path=file_path,
        variable_name=spec["name"],
    )


    interpolator = LinearNDInterpolator(shared_grid["tri"], values)
    grid = interpolator(GRID_LON, GRID_LAT)

    return to_json_data(grid)


def save_payload(
        output_dir: str,
        time_str: str,
        output_type: str,
        payload: List[Dict],
) -> str:
    output_filename = f"{time_str}-surface-{output_type}-rtofs-1.0.json"
    output_path = Path(output_dir) / output_filename

    with open(output_path, "w", encoding="utf-8") as file:
        json.dump(payload, file, ensure_ascii=False)

    size_mb = output_path.stat().st_size / 1024 / 1024
    print(f"[저장 완료] {MODE} / {output_type}: {output_filename} ({size_mb:.2f} MB)")

    return output_filename



def process_rtofs_file(
        file_info: Tuple[Path, str, int],
        variable_specs: List[Dict],
        shared_grid: Dict,
        output_dir: str,
        mt_range: Optional[Tuple[int, int]] = None,
        check_coords: bool = False,
        conn: Optional[sqlite3.Connection] = None,
) -> List[str]:
    generated_files: List[str] = []
    file_path, ref_time, forecast_hour = file_info

    print(f"[{MODE} 파일 처리 시작] file={file_path.name}, ref_time={ref_time}, forecast_hour={forecast_hour}")

    with xr.open_dataset(file_path, chunks={"MT": 1}) as ds:
        validate_dataset_grid_compatibility(
            ds=ds,
            shared_grid=shared_grid,
            file_path=file_path,
            check_coords=check_coords,
        )

        mt_raw = ds["MT"].compute().values
        mt_array = pd.to_datetime(mt_raw)

        if mt_array.size == 0:
            print(f"[스킵] MT가 비어 있습니다: {file_path}")
            return generated_files

        start_idx = 0
        end_idx = mt_array.size - 1

        if mt_range is not None:
            start_idx = max(mt_range[0], 0)
            end_idx = min(mt_range[1], mt_array.size - 1)

        if start_idx > end_idx:
            print(f"[스킵] 처리 가능한 MT 범위가 없습니다: {file_path}")
            return generated_files

        grouped_specs: Dict[str, List[Dict]] = {}
        for spec in variable_specs:
            if spec["name"] not in ds:
                print(f"[변수 없음] {file_path.name}: {spec['name']} 스킵")
                continue
            grouped_specs.setdefault(spec["output_type"], []).append(spec)

        for mt_idx in range(start_idx, end_idx + 1):
            t0 = time.time()
            time_str = pd.to_datetime(mt_array[mt_idx]).strftime("%Y%m%d%H")

            print(
                f" MT={mt_idx}/{mt_array.size - 1}, ref_time={ref_time}, "
                f"forecast_time={time_str}, forecast_hour={forecast_hour}"
            )

            for output_type, output_specs in grouped_specs.items():
                payload: List[Dict] = []

                for spec in output_specs:
                    try:
                        data = interpolate_variable(
                            ds=ds,
                            spec=spec,
                            mt_idx=mt_idx,
                            shared_grid=shared_grid,
                            file_path=file_path,
                        )
                        payload.append(
                            {
                                "header": build_header(
                                    spec=spec,
                                    ref_time=ref_time,
                                    forecast_time=forecast_hour,
                                    data_length=len(data),
                                ),
                                "data": data,
                            }
                        )
                    except Exception as error:
                        print(f"[변수 처리 오류] {file_path.name} / {spec['name']}: {error}")
                    finally:
                        gc.collect()

                if payload:
                    if conn:
                        record = (time_str, DB_MODE, output_type, "surface", "level", json.dumps(payload))
                        batch_data.append(record)
                        if forecast_hour == 0:
                            current_data.append(record)
                    else:
                        output_filename = save_payload(
                            output_dir=output_dir,
                            time_str=time_str,
                            output_type=output_type,
                            payload=payload,
                        )
                        generated_files.append(output_filename)

            print(f"[MT 완료] 소요 시간: {time.time() - t0:.2f}초")
            gc.collect()

    print(f"[{MODE} 파일 처리 완료] {file_path.name}")
    return generated_files

def insert_payload(conn: sqlite3.Connection) -> None:
    try:
        query_batch = """INSERT INTO Earth_Tbl (forecast_time, mode, type, surface, level, grib2json)
                         VALUES (?, ?, ?, ?, ?, ?)
                             ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
            grib2json = excluded.grib2json"""
        conn.cursor().executemany(query_batch, batch_data)
        conn.commit()

        query_current = """INSERT INTO Earth_Current_Tbl (forecast_time, mode, type, surface, level, grib2json)
                           VALUES (?, ?, ?, ?, ?, ?)
                               ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
            grib2json = excluded.grib2json"""
        conn.cursor().executemany(query_current, current_data)
        conn.commit()
        print(f"batch_data[{len(batch_data)}], current_data[{len(current_data)}]: 데이터가 Insert 되었습니다.")

    except Exception as e:
        print(f"데이터 Insert 중 오류 발생: {e}")



def validate_variable_compatibility(
        raw_1d: np.ndarray,
        shared_grid: Dict,
        file_path: Path,
        variable_name: str,
) -> np.ndarray:
    valid_mask: np.ndarray = shared_grid["valid_mask"]
    tri: Delaunay = shared_grid["tri"]

    if raw_1d.ndim != 1:
        raise ValueError(f"{variable_name} 배열은 1차원이어야 합니다. ndim={raw_1d.ndim}")

    if raw_1d.size != valid_mask.size:
        raise ValueError(
            f"변수 격자 셀 수 불일치 ({file_path.name} / {variable_name}): "
            f"raw={raw_1d.size}, valid_mask={valid_mask.size}"
        )

    # 1) 원본 격자에서 유효 해양 값 추출 후, 패딩된 삼각망 크기에 맞게 값 복제 확장
    base_values = raw_1d[valid_mask].astype(np.float64)
    padded_values = base_values[shared_grid["wrap_indices"]]

    if padded_values.size != tri.npoints:
        raise ValueError(
            f"마스킹 후 유효 값 수 불일치 ({file_path.name} / {variable_name}): "
            f"values={padded_values.size}, tri.npoints={tri.npoints}"
        )

    return padded_values



def get_variable_2d(
        ds: xr.Dataset,
        variable_name: str,
        mt_idx: int,
        has_layer: bool,
) -> np.ndarray:
    if variable_name not in ds:
        raise KeyError(f"{variable_name} 변수가 파일에 없습니다.")

    if has_layer and "Layer" in ds[variable_name].dims:
        return ds[variable_name].isel(MT=mt_idx, Layer=0).compute().values.flatten()

    return ds[variable_name].isel(MT=mt_idx).compute().values.flatten()



def normalize_longitude(ds: xr.Dataset) -> np.ndarray:
    lon_raw = ds["Longitude"].compute()
    lon_360 = np.mod(lon_raw, 360.0)
    return lon_360.values.flatten()


def update_catalog(output_dir: str, generated_files: List[str]) -> None:
    if not generated_files:
        print("[catalog] 생성된 파일이 없어 catalog.json을 갱신하지 않습니다.")
        return

    catalog_path = Path(output_dir) / "catalog.json"

    if catalog_path.exists():
        with open(catalog_path, "r", encoding="utf-8") as file:
            catalog = json.load(file)
    else:
        catalog = {"files": [], "total_count": 0}

    generated_files = sorted(list(set(generated_files)))
    merged_files = merge_and_overwrite(catalog.get("files", []), generated_files)

    catalog_data = {
        "files": merged_files,
        "total_count": len(merged_files),
    }

    with open(catalog_path, "w", encoding="utf-8") as file:
        json.dump(catalog_data, file, ensure_ascii=False, indent=4)

    print(f"[catalog 저장 완료] {catalog_path} / total_count={len(merged_files)}")




def main() -> None:
    args = creat_argparse().parse_args()

    if args.verify_data == "Y":
        print("[데이터 검증 시작]")
        land_360 = load_land_360( topojson_path=args.topo_path, layer="land" )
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

    shared_grid = get_or_create_shared_grid(
        shared_grid_path=args.shared_grid_path,
        first_nc_file=first_nc_file,
        variable_specs=PROG_VARIABLE_SPECS,
        topojson_path=args.topo_path,
        rebuild=args.rebuild_shared_grid,
        layer = POLYGON_LAYER
    )

    all_generated_files: List[str] = []


    for forecast_hour, nc_file in files_by_hour.items():
        print(f"\n========== f{forecast_hour:03d} ({MODE}) 처리 시작 ==========")
        try:
            generated_files = process_rtofs_file(
                file_info=(nc_file, ref_time, forecast_hour),
                variable_specs=PROG_VARIABLE_SPECS,
                shared_grid=shared_grid,
                output_dir=args.output_dir,
                mt_range=tuple(args.mt_range) if args.mt_range else None,
                check_coords=args.check_coords,
                conn=conn,
            )
            all_generated_files.extend(generated_files)
        except Exception as error:
            print(f"[파일 처리 오류] {nc_file}: {error}")
        finally:
            gc.collect()
        print(f"========== f{forecast_hour:03d} ({MODE}) 처리 완료 ==========")



    if conn:
        insert_payload(conn)
        cutoff_time = pd.to_datetime(ref_time).strftime("%Y%m%d%H")
        conn.cursor().execute(
            "DELETE FROM Earth_Current_Tbl WHERE mode = ? AND type LIKE ? AND forecast_time < ?",
            (DB_MODE, f"{MODE}%", cutoff_time),
        )
        conn.commit()
        conn.close()
    else:
        update_catalog(args.output_dir, all_generated_files)

    print("[작업 종료]")



if __name__ == "__main__":
    main()

