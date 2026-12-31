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
from scipy.ndimage import distance_transform_edt, gaussian_filter
import shapely
from shapely.geometry import box
import xarray as xr
import xesmf as xe

MODE = "diag"
DEFAULT_WEIGHTS_PATH = f"/Library/WebServer/Documents/data/rtofs/{MODE}_weights.nc"
DEFAULT_MASK_PATH = f"/Library/WebServer/Documents/data/rtofs/{MODE}_ocean_mask.npy"
DEFAULT_OCEAN_PATH = "/Users/unchil/AndroidStudioProjects/earth/data/earth_geojson/ne_50m_ocean.geojson"
DEFAULT_DOWNLOAD_DIR = f"/Library/WebServer/Documents/data/download/{MODE}"
DEFAULT_OUTPUT_DIR = "/Library/WebServer/Documents/data/rtofs"
DEFAULT_DB_PATH = "/Users/unchil/AndroidStudioProjects/OceanWaterInfo/oceanwater.sqlite"

GRADE_VALUES = {
    "A": 0.0625,
    "B": 0.125,
    "C": 0.20,
    "D": 0.25,
    "E": 0.50,
    "F": 1.0,
}

DEFAULT_SCALAR_SMOOTH_SIGMA = 0.6  # 0이면 비활성화 (계단 완화용)

DEFAULT_CURRENTS_GRADE = "D"
DEFAULT_SCALAR_GRADE = "C"
# 해안선 계단 현상 방지용 육지 방향 확장(dilation) 셀 수
DEFAULT_COASTAL_BUFFER_CELLS = 0
# 변수별 소수점 반올림 자릿수
DEFAULT_SCALAR_ROUND_DIGITS = 1
DEFAULT_CURRENTS_ROUND_DIGITS = 2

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
    dilated_mask: np.ndarray
    regridder: xe.Regridder


batch_data: List[Tuple] = []
current_data: List[Tuple] = []


def smooth_ocean_grid(grid: np.ndarray, mask: np.ndarray, sigma: float) -> np.ndarray:
    """육지(NaN)가 주변 바다 값에 섞이지 않도록 정규화 컨볼루션(Normalized Convolution)으로 스무딩합니다."""
    if sigma <= 0:
        grid[~mask] = np.nan
        return grid

    valid = mask & np.isfinite(grid)
    if not np.any(valid):
        return grid

    vals = np.where(valid, grid, 0.0)
    weights = valid.astype(np.float64)

    num = gaussian_filter(vals, sigma=sigma, mode="nearest")
    den = gaussian_filter(weights, sigma=sigma, mode="nearest")

    out = grid.copy()
    usable = mask & (den > 1e-6)
    out[usable] = num[usable] / den[usable]
    return out


def make_valid_safe(geom, grid_size: Optional[float] = None):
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


def grade_artifact_paths(
        base_weights: str,
        base_mask: str,
        grade: str,
        method: str,
) -> Tuple[Path, Path]:
    w_path = Path(base_weights)
    m_path = Path(base_mask)
    return (
        w_path.with_name(f"{w_path.stem}_{grade}_{method}{w_path.suffix}"),
        m_path.with_name(f"{m_path.stem}_{grade}{m_path.suffix}"),
    )


def load_ocean_360(ocean_geojson_path: str = DEFAULT_OCEAN_PATH):
    gdf = gpd.read_file(ocean_geojson_path)
    valid = make_valid_safe(gdf["geometry"])

    shifted = shapely.transform(valid, lambda c: c + [360.0, 0.0])
    world_360_domain = box(0.0, -90.0, 360.0, 90.0)

    parts = [
        shapely.intersection(valid, world_360_domain),
        shapely.intersection(shifted, world_360_domain),
    ]
    valid_parts = [p for p in make_valid_safe(parts) if p is not None and not shapely.is_empty(p)]
    ocean_360 = shapely.union_all(valid_parts, grid_size=1e-7)
    return make_valid_safe(ocean_360)


def extract_forecast_hour(file_path: Path) -> Optional[int]:
    match = re.search(r"_f(\d{3})_", file_path.name)
    if not match:
        return None
    return int(match.group(1))


def build_ocean_mask(ocean_360, grid_lon: np.ndarray, grid_lat: np.ndarray, grade: str) -> np.ndarray:
    ny, nx = grid_lon.shape
    step_deg = GRADE_VALUES[grade]
    print(f"[타겟 {step_deg}° 격자(grade={grade}, {ny}x{nx}) 해양 마스크 생성]")
    shapely.prepare(ocean_360)
    target_pts = shapely.points(grid_lon, grid_lat)
    mask = shapely.covers(ocean_360, target_pts)
    print(f"[2D 해양 마스크 생성 완료] grade={grade}")
    return mask


def build_dilated_mask(ocean_mask: np.ndarray, buffer_cells: int) -> np.ndarray:
    """해양 경계로부터 육지 방향으로 buffer_cells 만큼 확장된 마스크를 반환합니다."""
    if buffer_cells <= 0:
        return ocean_mask.copy()
    dist = distance_transform_edt(~ocean_mask)
    return dist <= buffer_cells


def fill_coastal_values(grid: np.ndarray, target_mask: np.ndarray) -> np.ndarray:
    """target_mask 내부의 NaN을 가장 가까운 유효 바다 셀 값으로 채웁니다."""
    valid_mask = np.isfinite(grid)
    if not np.any(valid_mask):
        return grid

    fill_targets = target_mask & (~valid_mask)
    if not np.any(fill_targets):
        out = grid.copy()
        out[~target_mask] = np.nan
        return out

    _, indices = distance_transform_edt(~valid_mask, return_indices=True)
    out = grid.copy()
    out[fill_targets] = grid[indices[0][fill_targets], indices[1][fill_targets]]
    out[~target_mask] = np.nan
    return out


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
        ocean_360,
        first_nc_file: Path,
        base_weights_path: str = DEFAULT_WEIGHTS_PATH,
        base_mask_path: str = DEFAULT_MASK_PATH,
        rebuild: str = "Y",
        regrid_method: str = "nearest_s2d",
        coastal_buffer_cells: int = DEFAULT_COASTAL_BUFFER_CELLS,
) -> GridContext:
    step_deg, lons, lats, grid_lon, grid_lat, nx, ny = build_grid_spec(grade)
    weights_file, mask_file = grade_artifact_paths(base_weights_path, base_mask_path, grade, regrid_method)
    weights_file.parent.mkdir(parents=True, exist_ok=True)
    mask_file.parent.mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    reuse = False if rebuild == "Y" else (weights_file.exists() and mask_file.exists())

    print(
        f"[xESMF GridContext 준비] grade={grade} ({step_deg}°, {ny}x{nx}), "
        f"method={regrid_method}, buffer={coastal_buffer_cells}cells, "
        f"reuse={reuse}, weights={weights_file.name}"
    )

    if reuse:
        ocean_mask = np.load(mask_file)
    else:
        ocean_mask = build_ocean_mask(ocean_360, grid_lon, grid_lat, grade)

    dilated_mask = build_dilated_mask(ocean_mask, coastal_buffer_cells)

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
    """
    # 전역 경도를 감싸는 격자라면 periodic=True
    # method="bilinear" 일때
    # ignore_degenerate=True : 퇴화 격자 오류(rc = 506 등): 격자 셀이 찌그러져 실패할 때 우회
    # skipna와 na_thres는 xe.Regridder 객체를 생성할 때가 아니라, 실제 데이터를 넣고 실행(호출)할 때 전달
    # skipna=True : 주변 4개 점 중 NaN인 점은 계산에서 제외하고, 유효한(정상) 점들의 가중치만 다시 정규화(합이 1이 되도록 비율 조정)하여 평균을 냅니다.
    # na_thres (결측 임계치, 0.0 ~ 1.0) : skipna=True를 켰을 때, "주변에 NaN이 어느 정도 비율까지 있을 때만 유효한 값으로 인정할 것인가?"를 결정하는 기준선

    # 참고 (정적 마스크와의 차이):
    만약 육지/해양 마스크가 시간에 따라 변하지 않고 고정되어 있다면, ds_in['mask']와 ds_out['mask']를 미리 정의해서 
    xe.Regridder 생성 시 넘겨주는 것이 가장 정확합니다. 
    반대로 시간에 따라 구름이나 해빙 등으로 NaN 위치가 계속 변하는 데이터라면 위처럼 skipna=True와 na_thres를 사용하는 것이 적합합니다.
    --------------------------------------------------------------------------------------------------------------------
    설정 예시	                   | 동작 방식	                                 |       특징 및 용도
    --------------------------------------------------------------------------------------------------------------------
    skipna=False  (기본값)       |    주변 4점 중 NaN이 1개라도 있으면 결과는 NaN	 | 가장 보수적. 경계면 데이터 손실이 큼.
    skipna=True, na_thres=1.0  |    주변 4점 중 NaN이 3개 있어도 남은 1개 값으로 채움  | 데이터 영역을 최대한 넓게 보존 (외삽에 가까운 효과).
    skipna=True, na_thres=0.5  |    NaN의 가중치 합이 50% 이하일 때만 값을 계산	     | 가장 널리 쓰이는 균형점. 왜곡을 줄이면서 경계 보존.
    skipna=True, na_thres=0.0  |    NaN 가중치가 0을 초과하면 NaN 처리	         | 사실상 skipna=False와 동일하게 작동.
    --------------------------------------------------------------------------------------------------------------------
    """
    if reuse:
        regridder = xe.Regridder(
            ds_in_grid,
            ds_out_grid,
            method=regrid_method,
            ignore_degenerate=True,
            periodic=True,
            weights=str(weights_file),
        )
    else:
        regridder = xe.Regridder(
            ds_in_grid,
            ds_out_grid,
            method=regrid_method,
            ignore_degenerate=True,
            periodic=True,
            filename=str(weights_file),
            reuse_weights=False,
        )
        save_weights(regridder, ocean_mask, weights_file, mask_file)

    print(
        f"[xESMF GridContext 완료] grade={grade}, method={regrid_method}, "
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
        dilated_mask=dilated_mask,
        regridder=regridder,
    )


def interpolate_variable_xesmf(
        ds: xr.Dataset,
        spec: Dict,
        mt_idx: int,
        grid_ctx: GridContext,
        is_scalar: bool,
        coastal_buffer_cells: int,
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

    if is_scalar:
        grid = smooth_ocean_grid(grid, grid_ctx.dilated_mask, sigma=DEFAULT_SCALAR_SMOOTH_SIGMA)
        round_digits = DEFAULT_SCALAR_ROUND_DIGITS
    else:
        grid[~grid_ctx.ocean_mask] = np.nan
        round_digits = DEFAULT_CURRENTS_ROUND_DIGITS

    return to_json_data(grid, round_digits=round_digits)


def process_rtofs_file(
        file_info: Tuple[Path, str, int],
        grid_contexts: Dict[str, GridContext],
        output_dir: str,
        conn: Optional[sqlite3.Connection] = None,
        currents_grade: str = DEFAULT_CURRENTS_GRADE,
        scalar_grade: str = DEFAULT_SCALAR_GRADE,
        coastal_buffer_cells: int = DEFAULT_COASTAL_BUFFER_CELLS,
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
                is_scalar = output_type != f"{MODE}_currents"
                grade = resolve_grade_for_output_type(
                    output_type=output_type,
                    currents_grade=currents_grade,
                    scalar_grade=scalar_grade,
                )
                grid_ctx = grid_contexts[output_type]
                payload: List[Dict] = []

                print(f"  -> output_type={output_type}, grade={grade} ({grid_ctx.step_deg}°)")

                for spec in output_specs:
                    try:
                        data = interpolate_variable_xesmf(
                            ds=ds,
                            spec=spec,
                            mt_idx=mt_idx,
                            grid_ctx=grid_ctx,
                            is_scalar=is_scalar,
                            coastal_buffer_cells=coastal_buffer_cells,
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
                    payload_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
                    if conn:
                        payload_gz = sqlite3.Binary(
                            gzip.compress(payload_json.encode("utf-8"), compresslevel=6)
                        )
                        record = (
                            time_str,
                            MODE,
                            output_type,
                            "surface",
                            "level",
                            "",
                            payload_gz,
                        )
                        batch_data.append(record)
                        if forecast_hour == 0:
                            current_data.append(record)
                    else:
                        output_filename = save_payload_text(
                            output_dir=output_dir,
                            time_str=time_str,
                            output_type=output_type,
                            payload_json=payload_json,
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


def save_payload_text(
        output_dir: str,
        time_str: str,
        output_type: str,
        payload_json: str,
        step_deg: float,
) -> str:
    output_filename = f"{time_str}-surface-{output_type}-rtofs-{step_deg}.json"
    output_path = Path(output_dir) / output_filename

    with open(output_path, "w", encoding="utf-8") as file:
        file.write(payload_json)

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


def get_diag_ref_time(first_diag_file: Path, first_forecast_hour: int) -> str:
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
        description="Convert RTOFS diag.nc files to GRIB2 JSON with coastal anti-aliasing dilation."
    )
    parser.add_argument("--download_dir", type=str, default=DEFAULT_DOWNLOAD_DIR)
    parser.add_argument("--output_dir", type=str, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--weights_path", type=str, default=DEFAULT_WEIGHTS_PATH)
    parser.add_argument("--mask_path", type=str, default=DEFAULT_MASK_PATH)
    parser.add_argument("--ocean_path", type=str, default=DEFAULT_OCEAN_PATH)
    parser.add_argument("--rebuild", type=str, default="Y", choices=["Y", "N"])
    parser.add_argument("--useDb", type=str, default="Y", choices=["Y", "N"])
    parser.add_argument(
        "--currents_grade",
        type=str,
        default=DEFAULT_CURRENTS_GRADE,
        choices=list(GRADE_VALUES.keys()),
    )
    parser.add_argument(
        "--scalar_grade",
        type=str,
        default=DEFAULT_SCALAR_GRADE,
        choices=list(GRADE_VALUES.keys()),
        help="Grid grade for scalar variables (default: C = 0.20°)",
    )
    parser.add_argument(
        "--coastal_buffer",
        type=int,
        default=DEFAULT_COASTAL_BUFFER_CELLS,
        help="Number of land cells adjacent to coast to fill with nearest ocean value (default: 0)",
    )
    parser.add_argument(
        "--scalar_method",
        type=str,
        default="nearest_s2d",
        choices=["nearest_s2d", "bilinear"],
        help="xESMF regridding method for scalar variables (default: nearest_s2d)",
    )
    parser.add_argument("--db_path", type=str, default=DEFAULT_DB_PATH)
    return parser


def main() -> None:
    args = creat_argparse().parse_args()

    ocean_360 = load_ocean_360(ocean_geojson_path=args.ocean_path)

    conn: Optional[sqlite3.Connection] = None
    if args.useDb == "Y":
        conn = sqlite3.connect(args.db_path)

    Path(args.output_dir).mkdir(parents=True, exist_ok=True)
    files_by_hour = collect_rtofs_files(args.download_dir)
    if not files_by_hour:
        raise FileNotFoundError(f"처리할 RTOFS {MODE}.nc 파일이 없습니다: {args.download_dir}")

    first_hour, first_nc_file = get_first_rtofs_file(files_by_hour)
    ref_time = get_diag_ref_time(first_nc_file, first_hour)

    with xr.open_dataset(first_nc_file, chunks={"MT": 1}) as ds:
        output_types = list(dict.fromkeys([
            f"{MODE}_currents"
            if var in CURRENTS_SOURCE_VARS
            else f"{MODE}_{ds.data_vars[var].attrs.get('standard_name', var)}"
            for var in ds.data_vars
        ]))

    ctx_cache: Dict[Tuple[str, str], GridContext] = {}
    grid_contexts: Dict[str, GridContext] = {}
    for output_type in output_types:
        is_scalar = output_type != f"{MODE}_currents"
        grade = args.scalar_grade if is_scalar else args.currents_grade
        method = args.scalar_method if is_scalar else "nearest_s2d"
        key = (grade, method)
        if key not in ctx_cache:
            ctx_cache[key] = get_or_create_grid_context(
                grade=grade,
                ocean_360=ocean_360,
                first_nc_file=first_nc_file,
                base_weights_path=args.weights_path,
                base_mask_path=args.mask_path,
                rebuild=args.rebuild,
                regrid_method=method,
                coastal_buffer_cells=args.coastal_buffer if is_scalar else 0,
            )
        grid_contexts[output_type] = ctx_cache[key]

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
                coastal_buffer_cells=args.coastal_buffer,
            )
        except Exception as error:
            print(f"[파일 처리 오류] {nc_file}: {error}")
        finally:
            gc.collect()
        print(f"========== f{forecast_hour:03d} ({MODE}) 처리 완료 ==========")

    if conn:
        if insert_payload(conn):
            #cleanup_downloaded_files(args.download_dir, MODE)
            conn.close()


if __name__ == "__main__":
    main()
