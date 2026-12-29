from datetime import datetime
from datetime import UTC
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import argparse
import json
import shutil
import sqlite3
import ssl
import urllib.parse
import urllib.request

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.geometry import MultiPolygon, Polygon, box
import xarray as xr

import gzip

# SSL 인증서 검증 비활성화 설정
ssl._create_default_https_context = ssl._create_unverified_context

ERDDAP_BASE = "https://upwell.pfeg.noaa.gov/erddap/griddap/NOAA_DHW.nc"
DIR_DOWNLOAD = Path("/Library/WebServer/Documents/data/download/crw_baa_7d_max")
DB_PATH = Path("/Users/unchil/AndroidStudioProjects/OceanWaterInfo/oceanwater.sqlite")

#DEFAULT_TOPO_PATH = "/Library/WebServer/Documents/data/earth_topo/countries-50m.json"
DEFAULT_TOPO_PATH = "/Users/unchil/AndroidStudioProjects/earth/data/earth_geojson/ne_50m_land.geojson"
DEFAULT_MASK_PATH = "/Library/WebServer/Documents/data/rtofs/crw_baa_ocean_mask.npy"
POLYGON_LAYER = "land"

MODE = "prog"
DATA_TYPE = f"{MODE}_baa"
SURFACE = "surface"
LEVEL = "level"

TARGET_LATS = np.linspace(90.0, -90.0, 181)
TARGET_LONS = np.linspace(0.0, 359.0, 360)

BAA_LABELS = {
    0: "No Stress",
    1: "Bleaching Watch",
    2: "Bleaching Warning",
    3: "Alert Level 1",
    4: "Alert Level 2",
    5: "Alert Level 3",
    6: "Alert Level 4",
    7: "Alert Level 5",
}

INVALID_RESPONSE_PATTERNS = [
    b"404 Not Found",
    b"An error occurred",
    b"File not found",
    b"Error {",
    b"<html",
    b"<!DOCTYPE html",
]


batch_data: List[Tuple] = []
current_data: List[Tuple] = []


def is_invalid_response(content: bytes) -> bool:
    lowered = content.lower()
    return any(pattern.lower() in lowered for pattern in INVALID_RESPONSE_PATTERNS)


def build_griddap_nc_url(
        include_mask: bool = False,
        lat_min: float = -89.975,
        lat_max: float = 89.975,
        lon_min: float = -179.975,
        lon_max: float = 179.975,
        stride: int = 5,
) -> str:
    """
    NOAA_DHW griddap에서 최신 time([(last)]) 기준 CRW_BAA_7D_MAX NetCDF 요청 URL을 생성합니다.
    """
    lat_start = max(lat_min, lat_max)
    lat_stop = min(lat_min, lat_max)
    lon_start = min(lon_min, lon_max)
    lon_stop = max(lon_min, lon_max)

    time_slice = "[(last)]"
    lat_slice = f"[({lat_start}):{stride}:({lat_stop})]"
    lon_slice = f"[({lon_start}):{stride}:({lon_stop})]"

    queries = [f"CRW_BAA_7D_MAX{time_slice}{lat_slice}{lon_slice}"]
    if include_mask:
        queries.append(f"CRW_BAA_7D_MAX_mask{time_slice}{lat_slice}{lon_slice}")

    encoded_query = urllib.parse.quote(",".join(queries), safe="[],():+-")
    return f"{ERDDAP_BASE}?{encoded_query}"


def download_latest_baa_7d_max(
        output_dir: Path = DIR_DOWNLOAD,
        include_mask: bool = True,
        lat_min: float = -89.975,
        lat_max: float = 89.975,
        lon_min: float = -179.975,
        lon_max: float = 179.975,
        stride: int = 5,
) -> Optional[Path]:
    output_dir.mkdir(parents=True, exist_ok=True)

    url = build_griddap_nc_url(
        include_mask=include_mask,
        lat_min=lat_min,
        lat_max=lat_max,
        lon_min=lon_min,
        lon_max=lon_max,
        stride=stride,
    )

    run_stamp = datetime.now(UTC).strftime("%Y%m%d")
    suffix = "_with_mask" if include_mask else ""
    filename = f"BAA_7D_MAX_{run_stamp}{suffix}.nc"
    tmp_file = output_dir / f"{filename}.tmp"
    final_file = output_dir / filename

    print(f"요청 URL: {url}")
    print(f"다운로드 중: {filename} ...")

    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})

    try:
        with urllib.request.urlopen(req, timeout=180) as resp, open(tmp_file, "wb") as out:
            shutil.copyfileobj(resp, out)
    except Exception as e:
        if tmp_file.exists():
            tmp_file.unlink()
        print(f"다운로드 중 오류 발생: {e}")
        return None

    with open(tmp_file, "rb") as f:
        header_bytes = f.read(2048)
        is_netcdf_sig = header_bytes.startswith((b"CDF", b"\x89HDF"))
        if is_invalid_response(header_bytes) or (not is_netcdf_sig and len(header_bytes) > 0):
            tmp_file.unlink()
            print(f"유효하지 않은 응답으로 삭제됨: {tmp_file}")
            return None

    shutil.move(str(tmp_file), str(final_file))
    print(f"저장 완료: {final_file} ({final_file.stat().st_size:,} bytes)")
    return final_file


def load_land_360(
        topojson_path: str = DEFAULT_TOPO_PATH,
        layer: str = POLYGON_LAYER,
        fill_antarctica: bool = False,
):
    """
    RtofsProgToGribJson.py 방식대로 ±180° 경계 언래핑 후 [0, 360) 육지 폴리곤을 생성합니다.
    """
    #gdf = gpd.read_file(topojson_path, layer=layer)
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
        merged_south = shapely.make_valid(merged_south, method="structure")

        result = shapely.union_all([non_south, merged_south], grid_size=1e-7)
        return shapely.make_valid(result, method="structure")

    def _unwrap_ring(coords):
        arr = np.asarray(coords, dtype=float).copy()
        if len(arr) < 2:
            return arr
        dx = np.diff(arr[:, 0])
        shifts = np.zeros(len(arr), dtype=float)
        shifts[1:] = np.cumsum(
            np.where(dx < -180.0, 360.0, np.where(dx > 180.0, -360.0, 0.0))
        )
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
    valid_geoms = shapely.make_valid(unwrapped, method="structure")

    west_box = box(-180.0, -90.0, 0.0, 90.0)
    east_box = box(0.0, -90.0, 360.0, 90.0)

    east_part = shapely.intersection(valid_geoms, east_box)
    west_part = shapely.intersection(valid_geoms, west_box)
    west_shifted = shapely.transform(west_part, lambda c: c + [360.0, 0.0])
    all_parts = shapely.make_valid([*east_part, *west_shifted], method="structure")
    land_360 = shapely.union_all(all_parts, grid_size=1e-7)

    if fill_antarctica:
        land_360 = _fill_antarctica_south_pole(land_360)

    return land_360


def build_ocean_mask_for_grid(
        land_360,
        lats: np.ndarray,
        lons: np.ndarray,
        mask_file_path: Optional[str] = DEFAULT_MASK_PATH,
        rebuild: str = "N",
) -> np.ndarray:
    """
    정렬된 위·경도 격자(lons, lats)에 대한 2D 해양 마스크(True=바다, False=육지)를 생성/로드합니다.
    """
    grid_lon, grid_lat = np.meshgrid(np.asarray(lons, dtype=float), np.asarray(lats, dtype=float))

    if mask_file_path:
        mask_file = Path(mask_file_path)
        mask_file.parent.mkdir(parents=True, exist_ok=True)
        if rebuild != "Y" and mask_file.exists():
            cached = np.load(mask_file)
            if cached.shape == grid_lon.shape:
                return cached.astype(bool)

    shapely.prepare(land_360)
    target_pts = shapely.points(grid_lon, grid_lat)
    ocean_mask = ~shapely.covers(land_360, target_pts)

    if mask_file_path:
        np.save(Path(mask_file_path), ocean_mask)

    return ocean_mask


def get_valid_water_codes(mask_da: xr.DataArray) -> List[int]:
    """
    mask 변수의 flag_values / flag_meanings 속성에서 유효 수역(valid-water) 코드를 찾습니다.
    속성이 없으면 기본값 [1]을 반환합니다.
    """
    flag_values = mask_da.attrs.get("flag_values")
    flag_meanings = mask_da.attrs.get("flag_meanings")

    if flag_values is not None and flag_meanings is not None:
        meanings = (
            flag_meanings.strip().split()
            if isinstance(flag_meanings, str)
            else [str(m) for m in flag_meanings]
        )
        values = np.atleast_1d(flag_values).tolist()
        if len(values) == len(meanings):
            matched = []
            for val, meaning in zip(values, meanings):
                low = meaning.lower()
                if "valid" in low or "water" in low:
                    try:
                        matched.append(int(val))
                    except (ValueError, TypeError):
                        continue
            if matched:
                return matched
    return [1]


def align_coords_to_target_convention(
        arr_2d: np.ndarray,
        lats: np.ndarray,
        lons: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    보간 없이 배열의 위도(90 -> -90 내림차순) 및 경도(0 -> 359 오름차순) 축 순서와
    경도 좌표 체계([0, 360))만 맞춥니다.
    """
    lat_arr = np.asarray(lats, dtype=float)
    lon_arr = np.asarray(lons, dtype=float)
    val_arr = np.asarray(arr_2d, dtype=float)

    lon_360 = np.mod(lon_arr, 360.0)
    lon_order = np.argsort(lon_360)
    lons_aligned = lon_360[lon_order]
    val_aligned = val_arr[:, lon_order]

    lat_order = np.argsort(lat_arr)[::-1]
    lats_aligned = lat_arr[lat_order]
    val_aligned = val_aligned[lat_order, :]

    return val_aligned, lats_aligned, lons_aligned


def build_cfs_header(
        spec: Dict,
        ref_time: str,
        data_length: int,
        center_name: Optional[str],
        nx: int,
        ny: int,
        lo1: float,
        la1: float,
        lo2: float,
        la2: float,
) -> Dict:
    dx = float(360.0 / nx) if nx > 0 else 0.0
    dy = float(180.0 / ny) if ny > 0 else 0.0
    return {
        "parameterName": spec["parameterName"],
        "parameterUnit": spec["parameterUnit"],
        "refTime": ref_time,
        "forecastTime": 0,
        "surfaceName": "Sea Surface",
        "centerName": center_name,
        "numberPoints": data_length,
        "nx": nx,
        "ny": ny,
        "lo1": lo1,
        "la1": la1,
        "lo2": lo2,
        "la2": la2,
        "dx": dx,
        "dy": dy,
    }


def extract_valid_baa(
        nc_file: Path,
        strict_valid_water: bool = True,
        ocean_mask: Optional[np.ndarray] = None,
        topo_path: str = DEFAULT_TOPO_PATH,
        mask_path: Optional[str] = DEFAULT_MASK_PATH,
        fill_antarctica: bool = True,
        rebuild_mask: str = "N",
) -> tuple[List[Dict], str]:
    """
    NetCDF 파일을 열어 _FillValue(-5)와 mask를 처리하고,
    결측/null 포인트를 0.0으로 치환한 뒤 TopoJSON 육지 마스크를 적용하여
    payload와 valid_time(YYYYMMDDHH)을 반환합니다.
    """
    with xr.open_dataset(nc_file, mask_and_scale=True) as ds:
        if "CRW_BAA_7D_MAX" not in ds.data_vars:
            raise KeyError(
                f"데이터셋에 CRW_BAA_7D_MAX 변수가 없습니다: {list(ds.data_vars)}"
            )

        baa_da = ds["CRW_BAA_7D_MAX"]
        if "time" in baa_da.dims:
            baa_da = baa_da.isel(time=-1)

        lat_name = "latitude" if "latitude" in baa_da.coords else "lat"
        lon_name = "longitude" if "longitude" in baa_da.coords else "lon"

        raw_vals = baa_da.values.astype(float)
        is_valid_grade = np.isfinite(raw_vals) & (raw_vals >= 0.0) & (raw_vals <= 7.0)

        if "CRW_BAA_7D_MAX_mask" in ds.data_vars:
            mask_da = ds["CRW_BAA_7D_MAX_mask"]
            if "time" in mask_da.dims:
                mask_da = mask_da.isel(time=-1)

            mask_vals = mask_da.values.astype(float)
            if strict_valid_water:
                water_codes = get_valid_water_codes(mask_da)
                is_mask_ok = np.isfinite(mask_vals) & np.isin(np.rint(mask_vals), water_codes)
            else:
                is_mask_ok = np.isfinite(mask_vals) & (mask_vals >= 0.0)

            is_valid_grade = is_valid_grade & is_mask_ok

        cleaned_vals = np.where(is_valid_grade, np.rint(raw_vals), np.nan)

        aligned_vals, lats_aligned, lons_aligned = align_coords_to_target_convention(
            arr_2d=cleaned_vals,
            lats=baa_da[lat_name].values,
            lons=baa_da[lon_name].values,
        )

        # 1) 육지 영역 마스킹 전에 값이 없거나 null(NaN)인 포인트를 0.0으로 치환
        zero_filled_vals = np.where(np.isfinite(aligned_vals), aligned_vals, 0.0)

        # 2) TopoJSON 기반 해양 마스크 생성/로드 후 육지 영역을 엄격하게 NaN 처리
        if ocean_mask is None:
            land_360 = load_land_360(
                topojson_path=topo_path,
                layer=POLYGON_LAYER,
                fill_antarctica=fill_antarctica,
            )
            resolved_ocean_mask = build_ocean_mask_for_grid(
                land_360=land_360,
                lats=lats_aligned,
                lons=lons_aligned,
                mask_file_path=mask_path,
                rebuild=rebuild_mask,
            )
        else:
            resolved_ocean_mask = ocean_mask

        if resolved_ocean_mask.shape != zero_filled_vals.shape:
            raise ValueError(
                f"ocean_mask shape {resolved_ocean_mask.shape}가 "
                f"정렬된 데이터 shape {zero_filled_vals.shape}와 일치하지 않습니다."
            )

        masked_vals = zero_filled_vals.copy()
        masked_vals[~resolved_ocean_mask] = np.nan

        flat_vals = masked_vals.flatten()
        data: List[Optional[float]] = [
            None if np.isnan(val) else float(val) for val in flat_vals
        ]

        time_ts = pd.to_datetime(ds["time"].values)
        if isinstance(time_ts, pd.DatetimeIndex):
            time_ts = time_ts[-1]
        ref_time = time_ts.strftime("%Y-%m-%dT%H:%M:%S.000Z")
        valid_time = time_ts.strftime("%Y%m%d%H")
        center_name = ds.attrs.get("creator_name")

        spec = {
            "parameterName": "CRW_BAA_7D_MAX",
            "parameterUnit": "grade",
        }

        nx = int(len(lons_aligned))
        ny = int(len(lats_aligned))

        header = build_cfs_header(
            spec=spec,
            ref_time=ref_time,
            data_length=len(data),
            center_name=center_name,
            nx=nx,
            ny=ny,
            lo1=float(lons_aligned[0]),
            la1=float(lats_aligned[0]),
            lo2=float(lons_aligned[-1]),
            la2=float(lats_aligned[-1]),
        )

        return [{"header": header, "data": data}], valid_time



def insert_payload(conn: sqlite3.Connection) -> bool:

    cursor = conn.cursor()

    try:
        stmt_batch = """
                     INSERT INTO Earth_Tbl (forecast_time, mode, type, surface, level, grib2json, gzip)
                     VALUES (?, ?, ?, ?, ?, ?, ?)
                         ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
                         grib2json = excluded.grib2json,
                         gzip = excluded.gzip \
                     """

        stmt_current_del = """
                           DELETE FROM Earth_Current_Tbl
                           WHERE mode = :mode
                             AND type = :type \
                           """

        stmt_current_del_params = {
            "mode": MODE,
            "type": DATA_TYPE,
        }

        stmt_current = """
                       INSERT INTO Earth_Current_Tbl (forecast_time, mode, type, surface, level, grib2json, gzip)
                       VALUES (?, ?, ?, ?, ?, ?, ?)
                           ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
                           grib2json = excluded.grib2json,
                           gzip = excluded.gzip \
                       """

        cursor.executemany(stmt_batch, batch_data)
        cursor.execute(stmt_current_del, stmt_current_del_params)
        cursor.executemany(stmt_current, current_data)

        conn.commit()
        print(f"batch_data[{len(batch_data)}], current_data[{len(current_data)}]: 데이터가 Insert 되었습니다.")
        return True

    except Exception as e:
        conn.rollback()
        print(f"데이터 Insert 중 오류 발생: {e}")
        return False



def decode_and_insert_baa(
        input_dir: Path = DIR_DOWNLOAD,
        use_db: str = "Y",
        strict_valid_water: bool = True,
        delete_after_insert: bool = True,
        topo_path: str = DEFAULT_TOPO_PATH,
        mask_path: Optional[str] = DEFAULT_MASK_PATH,
        fill_antarctica: bool = True,
        rebuild_mask: str = "N",
) -> None:
    print(f"=== CRW BAA 디코딩 시작 (mode={MODE}, type={DATA_TYPE}) ===")

    src_files = sorted(
        [
            p
            for p in input_dir.glob("*.nc*")
            if p.is_file() and not p.name.endswith(".tmp")
        ],
        key=lambda p: p.stat().st_mtime,
    )

    if not src_files:
        print(f"정보: {input_dir} 에 디코딩할 NetCDF 파일이 없습니다. 종료합니다.")
        return

    land_360 = load_land_360(
        topojson_path=topo_path,
        layer=POLYGON_LAYER,
        fill_antarctica=fill_antarctica,
    )
    shared_ocean_mask: Optional[np.ndarray] = None

    conn = None

    if use_db == "Y":
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(DB_PATH))

    total_batch_rows = 0
    total_current_rows = 0
    deleted_count = 0

    for src_file in src_files:
        db_insert_ok = False
        try:
            if shared_ocean_mask is None:
                with xr.open_dataset(src_file, mask_and_scale=True) as ds_sample:
                    da_sample = ds_sample["CRW_BAA_7D_MAX"]
                    if "time" in da_sample.dims:
                        da_sample = da_sample.isel(time=-1)
                    lat_n = "latitude" if "latitude" in da_sample.coords else "lat"
                    lon_n = "longitude" if "longitude" in da_sample.coords else "lon"
                    _, lats_s, lons_s = align_coords_to_target_convention(
                        arr_2d=np.zeros(da_sample.shape, dtype=float),
                        lats=da_sample[lat_n].values,
                        lons=da_sample[lon_n].values,
                    )
                    shared_ocean_mask = build_ocean_mask_for_grid(
                        land_360=land_360,
                        lats=lats_s,
                        lons=lons_s,
                        mask_file_path=mask_path,
                        rebuild=rebuild_mask,
                    )

            payload, valid_time = extract_valid_baa(
                nc_file=src_file,
                strict_valid_water=strict_valid_water,
                ocean_mask=shared_ocean_mask,
                topo_path=topo_path,
                mask_path=mask_path,
                fill_antarctica=fill_antarctica,
                rebuild_mask=rebuild_mask,
            )
            payload_json = json.dumps(payload)
            payload_gz = sqlite3.Binary(
                gzip.compress(payload_json.encode("utf-8"), compresslevel=6)
            )
            record = (
                valid_time,
                MODE,
                DATA_TYPE,
                SURFACE,
                LEVEL,
                payload_json,
                payload_gz,
            )

            if payload:
                batch_data.append(record)
                current_data.append(record)


        except Exception as e:
            print(f"데이터 디코딩 중 오류 발생 ({src_file.name}): {e}")


        if use_db == "Y":
            try:
                src_file.unlink()
                deleted_count += 1
                print(f">> 다운로드 파일 삭제 완료: {src_file}")
            except Exception as del_err:
                print(f"다운로드 파일 삭제 실패 ({src_file}): {del_err}")

    if conn:
        insert_payload(conn)
        conn.close()

    print("=== CRW BAA 디코딩 완료 ===")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="NOAA ERDDAP CRW BAA (7-d max) Collector & SQLite Inserter (with Land Masking)"
    )
    parser.add_argument("--out-dir", type=Path, default=DIR_DOWNLOAD, help="다운로드/입력 디렉터리 경로")
    parser.add_argument("--lat-min", type=float, default=-89.975, help="최소 위도 (기본값: -89.975)")
    parser.add_argument("--lat-max", type=float, default=89.975, help="최대 위도 (기본값: 89.975)")
    parser.add_argument("--lon-min", type=float, default=-179.975, help="최소 경도 (기본값: -179.975)")
    parser.add_argument("--lon-max", type=float, default=179.975, help="최대 경도 (기본값: 179.975)")
    parser.add_argument("--stride", type=int, default=1, help="공간 격자 stride (기본값: 1)")
    parser.add_argument("--topo_path", type=str, default=DEFAULT_TOPO_PATH, help="TopoJSON 육지 폴리곤 경로")
    parser.add_argument("--mask_path", type=str, default=DEFAULT_MASK_PATH, help="해양 마스크(.npy) 캐시 경로")
    parser.add_argument(
        "--rebuild_mask",
        type=str,
        default="Y",
        choices=["Y", "N"],
        help="해양 마스크(.npy) 재생성 여부 (기본값: N)",
    )
    parser.add_argument(
        "--fill_antarctica",
        type=str,
        default="Y",
        choices=["Y", "N"],
        help="남극점 부근 육지 보완 여부 (기본값: Y)",
    )
    parser.add_argument("--useDb", type=str, default="Y", choices=["Y", "N"], help="DB 저장 여부 (기본값: Y)")
    parser.add_argument(
        "--type",
        type=str,
        default="all",
        choices=["all", "download", "decoding"],
        help="실행 모드 (기본값: all)",
    )

    args = parser.parse_args()
    fill_ant = args.fill_antarctica == "Y"

    print(
        f"입력된 옵션: mode[{MODE}], data_type[{DATA_TYPE}], useDb[{args.useDb}], "
        f"type[{args.type}], stride[{args.stride}], rebuild_mask[{args.rebuild_mask}]"
    )

    if args.type != "decoding":
        download_latest_baa_7d_max(
            output_dir=args.out_dir,
            lat_min=args.lat_min,
            lat_max=args.lat_max,
            lon_min=args.lon_min,
            lon_max=args.lon_max,
            stride=args.stride,
        )

    if args.type != "download":
        decode_and_insert_baa(
            input_dir=args.out_dir,
            use_db=args.useDb,
            topo_path=args.topo_path,
            mask_path=args.mask_path,
            fill_antarctica=fill_ant,
            rebuild_mask=args.rebuild_mask,
        )


if __name__ == "__main__":
    main()
