import xesmf as xe
from datetime import datetime, timedelta
import argparse
from pathlib import Path
import re
import sqlite3
import time
from typing import Dict, List, Optional, Tuple
import warnings
import geopandas as gpd
import numpy as np
import pandas as pd
import topojson as tp
import xarray as xr
import shapely
import json
import gc
from shapely.geometry import Point, Polygon, MultiPolygon, box


# 가중치 파일 기본 경로 (.nc 형식)
MODE = "diag"
DEFAULT_WEIGHTS_PATH = f"/Library/WebServer/Documents/data/rtofs/{MODE}_rtofs_to_1deg_weights.nc"
DEFAULT_MASK_PATH = f"/Library/WebServer/Documents/data/rtofs/{MODE}_target_ocean_mask.npy"

DEFAULT_TOPO_PATH = "/Library/WebServer/Documents/data/earth_topo/countries-50m.json"
DEFAULT_DOWNLOAD_DIR = "/Library/WebServer/Documents/data/download"
DEFAULT_OUTPUT_DIR = "/Library/WebServer/Documents/data/rtofs"
DEFAULT_DB_PATH = "/Users/unchil/AndroidStudioProjects/OceanWaterInfo/oceanwater.sqlite"
POLYGON_LAYER = "land"

GRID_STEP_DEG = 0.5
TARGET_LONS = np.arange(0.0, 360.0, GRID_STEP_DEG)
TARGET_LATS = np.arange(90.0, -90.0 - GRID_STEP_DEG * 0.5, -GRID_STEP_DEG)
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
    ("남반구 (남극 내륙)", Point(90.00, -87.00), True),
    ("남반구 (남극 내륙)", Point( 180.39, -87.00), True),
    ("남반구 (남극 내륙)", Point( 240.00, -87.00), True),
    ("남반구 (남극 내륙)", Point( 360.00, -87.00), True),
    ("남반구 (남극 해빙)", Point( 174.85, -81.00), False),
]
"""
VARIABLE_SPECS: Dict[str, Dict] = {
    "u_velocity": {
        "has_layer": True,
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 2,
        "parameterNumberName": "U_component_of_current",
        "parameterUnit": "m.s-1",
    },
    "v_velocity": {
        "has_layer": True,
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 3,
        "parameterNumberName": "V_component_of_current",
        "parameterUnit": "m.s-1",
    },
    "sst": {
        "has_layer": False,
        "parameterCategory": 0,
        "parameterCategoryName": "Temperature",
        "parameterNumber": 0,
        "parameterNumberName": "Sea_surface_temperature",
        "parameterUnit": "K",
    },
    "sss": {
        "has_layer": False,
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 0,
        "parameterNumberName": "Salinity",
        "parameterUnit": "psu",
    },
    "ssh": {
        "has_layer": False,
        "parameterCategory": 3,
        "parameterCategoryName": "Mass",
        "parameterNumber": 198,
        "parameterNumberName": "Sea_surface_height",
        "parameterUnit": "m",
    },
    "u_barotropic_velocity": {
        "has_layer": False,
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 2,
        "parameterNumberName": "Barotropic_u_velocity",
        "parameterUnit": "m.s-1",
    },
    "v_barotropic_velocity": {
        "has_layer": False,
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 3,
        "parameterNumberName": "Barotropic_v_velocity",
        "parameterUnit": "m.s-1",
    },
    "surface_boundary_layer_thickness": {
        "has_layer": False,
        "parameterCategory": 19,
        "parameterCategoryName": "Physical_oceanographic",
        "parameterNumber": 3,
        "parameterNumberName": "Surface_boundary_layer_thickness",
        "parameterUnit": "m",
    },
    "mixed_layer_thickness": {
        "has_layer": False,
        "parameterCategory": 19,
        "parameterCategoryName": "Physical_oceanographic",
        "parameterNumber": 3,
        "parameterNumberName": "Mixed_layer_depth",
        "parameterUnit": "m",
    },
    "ice_coverage": {
        "has_layer": False,
        "parameterCategory": 2,
        "parameterCategoryName": "Ice",
        "parameterNumber": 0,
        "parameterNumberName": "Ice_cover",
        "parameterUnit": "1",
    },
    "ice_temperature": {
        "has_layer": False,
        "parameterCategory": 2,
        "parameterCategoryName": "Ice",
        "parameterNumber": 2,
        "parameterNumberName": "Ice_surface_temperature",
        "parameterUnit": "K",
    },
    "ice_thickness": {
        "has_layer": False,
        "parameterCategory": 2,
        "parameterCategoryName": "Ice",
        "parameterNumber": 1,
        "parameterNumberName": "Ice_thickness",
        "parameterUnit": "m",
    },
    "ice_uvelocity": {
        "has_layer": False,
        "parameterCategory": 2,
        "parameterCategoryName": "Ice",
        "parameterNumber": 3,
        "parameterNumberName": "Ice_drift_u_velocity",
        "parameterUnit": "m.s-1",
    },
    "ice_vvelocity": {
        "has_layer": False,
        "parameterCategory": 2,
        "parameterCategoryName": "Ice",
        "parameterNumber": 4,
        "parameterNumberName": "Ice_drift_v_velocity",
        "parameterUnit": "m.s-1",
    },
}
"""
#(Diagnostic, 진단 변수)
# 예후 변수(prog)나 모델 내부 물리 계산 결과로부터 사후에 진단·산출되는 파생·진단 변수입니다.
# (예: 혼합층 깊이, 표면 열속·운동량 플럭스 등 진단 필드)
DIAG_VARIABLE_SPECS: List[Dict] = [

    {
        "name": "ssh",
        "output_type": f"{MODE}_ssh",
        "has_layer": False,
        "parameterCategory": 3,
        "parameterCategoryName": "Mass",
        "parameterNumber": 198,
        "parameterNumberName": "Sea_surface_height",
        "parameterUnit": "m",
        "surface1Type": 1,
        "surface1TypeName": "Ground or water surface",
        "surface1Value": 0,
    },
    {
        "name": "u_barotropic_velocity",
        "output_type": f"{MODE}_currents",
        "has_layer": False,
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 2,
        "parameterNumberName": "Barotropic_u_velocity",
        "parameterUnit": "m.s-1",
        "surface1Type": 1,
        "surface1TypeName": "Ground or water surface",
        "surface1Value": 0,
    },
    {
        "name": "v_barotropic_velocity",
        "output_type": f"{MODE}_currents",
        "has_layer": False,
        "parameterCategory": 1,
        "parameterCategoryName": "Currents",
        "parameterNumber": 3,
        "parameterNumberName": "Barotropic_v_velocity",
        "parameterUnit": "m.s-1",
        "surface1Type": 1,
        "surface1TypeName": "Ground or water surface",
        "surface1Value": 0,
    },
    {
        "name": "surface_boundary_layer_thickness",
        "output_type": f"{MODE}_surface_boundary_layer_thickness",
        "has_layer": False,
        "parameterCategory": 19,
        "parameterCategoryName": "Physical_oceanographic",
        "parameterNumber": 3,
        "parameterNumberName": "Surface_boundary_layer_thickness",
        "parameterUnit": "m",
        "surface1Type": 1,
        "surface1TypeName": "Ground or water surface",
        "surface1Value": 0,
    },
    {
        "name" : "mixed_layer_thickness",
        "output_type": f"{MODE}_mixed_layer_thickness",
        "has_layer": False,
        "parameterCategory": 19,
        "parameterCategoryName": "Physical_oceanographic",
        "parameterNumber": 3,
        "parameterNumberName": "Mixed_layer_depth",
        "parameterUnit": "m",
        "surface1Type": 1,
        "surface1TypeName": "Ground or water surface",
        "surface1Value": 0,
    }

]

batch_data: List[Tuple] = []
current_data: List[Tuple] = []



def load_land_360(topojson_path: str= DEFAULT_TOPO_PATH, layer:str= POLYGON_LAYER, fill_antarctica: bool = True):
    gdf = gpd.read_file(topojson_path, layer=layer)


    def _fill_antarctica_south_pole(
            land_360,
            south_lat_cutoff: float = -82.0,
            band_top_lat: float = -55.0):
        """
        0~360° 경도 기준 육지 지오메트리에서 남극 내륙/남극점(-90°) 부근이 비어 있는 경우,
        기존 남반구 고위도 육지와 남극점(-90°)까지 이어지는 영역을 보완합니다.
        south_lat_cutoff(-78.0)는 남극 내륙(-87° 및 -90° 남극점)을 포함하면서도 남극 외해(-60°~-75° 부근)는 최대한 유지하기 위한 값입니다.
        남극 반도나 일부 고위도 만(Bay·Sea) 주변의 미세한 해안선 굴곡까지 더 정밀하게 맞추고 싶다면,
        south_lat_cutoff 값을 countries-50m.json의 남극 폴리곤 남단 위도 범위에 맞춰 -75.0~-82.0 사이에서 조정해 보시면 됩니다.
        """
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
    all_parts = shapely.make_valid([*east_part, *west_shifted], method="structure")
    land_360 = shapely.union_all(all_parts, grid_size=1e-7)

    #  남극점(-90°) 부근 육지 보완
    if fill_antarctica:
        land_360 = _fill_antarctica_south_pole(land_360)

    return land_360



def extract_forecast_hour(file_path: Path) -> Optional[int]:
    match = re.search(r"_f(\d{3})_", file_path.name)
    if not match:
        return None
    return int(match.group(1))



def build_target_ocean_mask(land_360) -> np.ndarray:
    print("[타겟 1°x1° 격자(181x360)에 대한 2D 해양 마스크(True=바다, False=육지) 생성]")
    shapely.prepare(land_360)
    target_pts = shapely.points(GRID_LON, GRID_LAT)
    print("[2D 해양 마스크 생성 완료]")
    return ~shapely.covers(land_360, target_pts)


def save_weights(regridder:xe.Regridder, target_ocean_mask:np.ndarray, weights_file_path: str, mask_file_path: str):
    print("[가중치, 마스크 데이터 저장 시작]")

    weights_file = Path(weights_file_path)
    weights_file.parent.mkdir(parents=True, exist_ok=True)

    mask_file = Path(mask_file_path)
    mask_file.parent.mkdir(parents=True, exist_ok=True)

    regridder.to_netcdf(str(weights_file))  # 가중치 저장
    np.save(mask_file, target_ocean_mask)   # 타겟 육지/해양 마스크도 함께 저장
    print("[가중치, 마스크 데이터 저장 완료]")

"""
------------------------------------------------------------------------------------------------------------------------
보간 알고리즘(method) 선택 기준
------------------------------------------------------------------------------------------------------------------------
method 값 |	원리 및 특징 |	필수 좌표 조건 |	추천 용도
------------------------------------------------------------------------------------------------------------------------
"bilinear"	    | 구면 상의 4개 인접 격자점을 이중선형 보간	    | 중심 좌표(lat, lon)	| 수온(SST), 염분, 기온 등 연속적인 스칼라 장 (가장 범용적)
"conservative"	| 격자 셀 면적 비율에 따라 물리량을 보존하며 평균	| 셀 꼭짓점 경계 좌표(lat_b, lon_b) 필수	| 고해상도 → 저해상도 다운샘플링 시 물리량(강수량, 열플럭스 등) 보존
"conservative_normed" |	conservative와 동일하나 육지 마스크(mask) 비율로 정규화	| lat_b, lon_b + mask	| 해안선 마스킹이 포함된 고해상도 해양 데이터를 저해상도로 집약할 때 최적
"nearest_s2d"	| 출력 격자 중심에서 가장 가까운 입력 격자 1개 매핑 (Source to Dest)	| lat, lon	| 범주형 데이터(토지피복, 해빙 마스크 등) 또는 빠른 매핑
"nearest_d2s"	| 입력 격자 각각을 가장 가까운 출력 격자에 할당 (Dest to Source)	| lat, lon	| 입력 격자가 출력 격자보다 훨씬 촘촘할 때 모든 입력 셀을 반영할 목적
"patch"	        | 다항식 패치 피팅 기반 고차 보간	            | lat, lon	| bilinear보다 매끄러운 기울기(미분값)가 필요할 때
------------------------------------------------------------------------------------------------------------------------
"""

def get_or_create_xesmf_regridder(
        land_360,
        first_nc_file: Path,
        weights_file_path: str = DEFAULT_WEIGHTS_PATH,
        mask_file_path: str = DEFAULT_MASK_PATH,
        rebuild: bool = False
)  -> Tuple[xe.Regridder, np.ndarray]:
    print("[xESMF 구면 Regridder와 타겟 1°x1° 해양 마스크를 생성/로드합니다.]")

    t0 = time.time()

    weights_file = Path(weights_file_path)
    mask_file = Path(mask_file_path)
    weights_file.parent.mkdir(parents=True, exist_ok=True)
    reuse = weights_file.exists()  and mask_file.exists() and not rebuild

    if reuse:
        target_ocean_mask = np.load(mask_file)
    else:
        target_ocean_mask = build_target_ocean_mask(land_360)


    with xr.open_dataset(first_nc_file, chunks={"MT": 1}) as ds:
        # 1) 원본 RTOFS 좌표 정규화 (0~360) 및 유효 해양 마스크 적용
        # xESMF는 입력 데이터셋에 'mask' 변수가 있으면 NaN 셀을 자동으로 제외하고 가중치를 계산함!
        lon_2d = (ds["Longitude"].compute().values % 360.0)
        lat_2d = ds["Latitude"].compute().values

        # 첫 번째 변수(ssh 등)의 유효 해양 셀을 입력 마스크(1=바다, 0=육지/NaN)로 설정
        sst_2d = ds["ssh"].isel(MT=0).squeeze().compute().values
        src_mask = np.isfinite(sst_2d) & np.isfinite(lon_2d) & np.isfinite(lat_2d)
        print("[src_mask 마스크를 생성]")

        ds_in_grid = xr.Dataset(
            coords={
                "lat": (["Y", "X"], np.asarray(lat_2d, dtype=np.float64)),
                "lon": (["Y", "X"], np.asarray(lon_2d, dtype=np.float64)),
            },
            data_vars={
                "mask": (["Y", "X"], src_mask.astype(np.int8)),
            },
        )
        print("[ds_in_grid  생성]")

    # 2) 타겟 1°x1° 정규 격자 정의 (타겟 해양 마스크 포함)
    ds_out_grid = xr.Dataset(
        coords={
            "lat": (["lat"], np.asarray(TARGET_LATS, dtype=np.float64)),
            "lon": (["lon"], np.asarray(TARGET_LONS, dtype=np.float64)),
        },
        data_vars={
            "mask": (["lat", "lon"], target_ocean_mask.astype(np.int8)),
        },
    )
    print("[ds_out_grid  생성]")

    if reuse:
        # 1. 저장된 가중치(.nc)와 타겟 해양 마스크(.npy) 즉시 로드 (0.05초 소요)

        regridder = xe.Regridder(
            ds_in_grid,
            ds_out_grid,
            method="nearest_s2d",
            periodic=True,
            weights= weights_file_path,  # 저장된 가중치 파일 재사용
        )
        return regridder, target_ocean_mask

    else:

        print("[xESMF 구면 이중선형 보간 + 해안선 외삽(nearest_s2d) Regridder 생성 시작]")
        regridder = xe.Regridder(
            ds_in_grid,
            ds_out_grid,
            method="nearest_s2d",
            periodic=True,                # 0°/360° 경계면 자동 래핑 (수동 pad_deg 불필요)
            filename= weights_file_path,
            reuse_weights=reuse,
        )
        print("[regridder  생성 완료]")
        save_weights(regridder, target_ocean_mask, weights_file_path, mask_file_path)

        print(
            f"[xESMF Regridder 준비 완료] reuse={reuse}, "
            f"파일={weights_file.name}, 소요={time.time() - t0:.2f}초"
        )

        return regridder, target_ocean_mask


def interpolate_variable_xesmf(
        ds: xr.Dataset,
        spec: Dict,
        mt_idx: int,
        regridder: xe.Regridder,
        target_ocean_mask: np.ndarray,
) -> List[Optional[float]]:

    var_name = spec["name"]

    da = ds[var_name].isel(MT=mt_idx)
    if spec.get("has_layer", False) and "Layer" in da.dims:
        da = da.isel(Layer=0)

    # xESMF 입력 차원명("Y", "X")과 좌표 동기화
    da_2d = da.squeeze().compute()
    da_in = xr.DataArray(
        np.asarray(da_2d.values, dtype=np.float64),
        dims=["Y", "X"],
        coords={
            "lat": (["Y", "X"], np.asarray(ds["Latitude"].values, dtype=np.float64)),
            "lon": (["Y", "X"], np.asarray(ds["Longitude"].values % 360.0, dtype=np.float64))
        },
    )

    # 구면 재격자화 수행 (0.005초 내외)
    regridded_da = regridder(da_in)
    grid = regridded_da.values.copy()

    # 최종 육지 영역은 엄격하게 NaN 처리하여 육지 침범 방지
    grid[~target_ocean_mask] = np.nan

    return to_json_data(grid)



def process_rtofs_file(
        file_info: Tuple[Path, str, int],
        variable_specs: List[Dict],
        regridder: xe.Regridder,
        target_ocean_mask:np.ndarray,
        output_dir: str,
        conn: Optional[sqlite3.Connection] = None,
) -> List[str]:
    generated_files: List[str] = []
    file_path, ref_time, forecast_hour = file_info

    print(f"[{MODE} 파일 처리 시작] file={file_path.name}, ref_time={ref_time}, forecast_hour={forecast_hour}")

    with xr.open_dataset(file_path, chunks={"MT": 1}) as ds:


        mt_raw = ds["MT"].compute().values
        mt_array = pd.to_datetime(mt_raw)

        if mt_array.size == 0:
            print(f"[스킵] MT가 비어 있습니다: {file_path}")
            return generated_files

        start_idx = 0
        end_idx = mt_array.size - 1

        if start_idx > end_idx:
            print(f"[스킵] 처리 가능한 MT 범위가 없습니다: {file_path}")
            return generated_files

        grouped_specs: Dict[str, List[Dict]] = {}
        for spec in variable_specs:
            if spec["name"] not in ds:
                print(f"[변수 없음] {file_path.name}: {spec['name']} 스킵")
                continue
            grouped_specs.setdefault(spec["output_type"], []).append(spec)


        center_name =  ds.attrs.get('institution')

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
                        data = interpolate_variable_xesmf(
                            ds=ds,
                            spec=spec,
                            mt_idx=mt_idx,
                            regridder=regridder,
                            target_ocean_mask=target_ocean_mask,
                        )

                        payload.append(
                            {
                                "header": build_header(
                                    spec=spec,
                                    ref_time=ref_time,
                                    forecast_time=forecast_hour,
                                    data_length=len(data),
                                    center_name=center_name,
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
                        record = (time_str, MODE, output_type, "surface", "level", json.dumps(payload))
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


def to_json_data(grid: np.ndarray, round_digits: int = 2) -> List[Optional[float]]:
    rounded = np.round(grid, round_digits).flatten()
    nan_mask = np.isnan(rounded)
    return [None if is_nan else float(value) for value, is_nan in zip(rounded, nan_mask)]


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




def build_header(
        spec: Dict,
        ref_time: str,
        forecast_time: int,
        data_length: int,
        center_name: str,
) -> Dict:
    return {
        "discipline": 10,
        "disciplineName": "Oceanographic products",
        "centerName": center_name,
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
        "dx": float(GRID_STEP_DEG),
        "dy": float(GRID_STEP_DEG),
    }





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



def insert_payload(conn: sqlite3.Connection) -> bool:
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
        return True

    except Exception as e:
        conn.rollback()
        print(f"데이터 Insert 중 오류 발생: {e}")
        return False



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


def validate_land_360(
        land_360: gpd.GeoDataFrame
) -> None:
    for name, pt, expected in VERIFICATION_COORDINATES:
        actual = land_360.covers(pt)
        status = "PASS" if actual == expected else "FAIL"
        print(f"[{status}] {name}: {pt} -> actual={actual} (expected={expected})")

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
        "--weights_path",
        type=str,
        default=DEFAULT_WEIGHTS_PATH,
        help="Path to save/load reusable weights.nc file",
    )
    parser.add_argument(
        "--mask_path",
        type=str,
        default=DEFAULT_MASK_PATH,
        help="Path to save/load reusable mask file",
    )
    parser.add_argument(
        "--topo_path",
        type=str,
        default=DEFAULT_TOPO_PATH,
        help="Path to TopoJSON land/coastline file",
    )
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Force rebuild and overwrite weights.nc file even if it already exists",
    )

    parser.add_argument(
        "--verify_data",
        type=str,
        default="N",
        choices=["Y", "N"],
        help="Verify inland/ocean sample coordinates on generated data (default: N)",
    )

    parser.add_argument(
        "--fill_antarctica",
        type=str,
        default="Y",
        choices=["Y", "N"],
        help="남극점 부근을 육지로 보완(default: Y)",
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

def main() -> None:
    args = creat_argparse().parse_args()

    land_360 = load_land_360( topojson_path=args.topo_path, layer="land" , fill_antarctica=args.fill_antarctica)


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

    regridder, target_ocean_mask = get_or_create_xesmf_regridder(
        land_360,
        first_nc_file,
        weights_file_path = args.weights_path,
        mask_file_path = args.mask_path,
        rebuild = args.rebuild
    )

    for forecast_hour, nc_file in files_by_hour.items():
        print(f"\n========== f{forecast_hour:03d} ({MODE}) 처리 시작 ==========")
        try:
            process_rtofs_file(
                file_info=(nc_file, ref_time, forecast_hour),
                variable_specs=DIAG_VARIABLE_SPECS,
                regridder= regridder,
                target_ocean_mask = target_ocean_mask,
                output_dir=args.output_dir,
                conn=conn,
            )

        except Exception as error:
            print(f"[파일 처리 오류] {nc_file}: {error}")
        finally:
            gc.collect()
        print(f"========== f{forecast_hour:03d} ({MODE}) 처리 완료 ==========")


    if conn:
        if insert_payload(conn):
            time_str = pd.to_datetime(ref_time).strftime("%Y%m%d%H")
            conn.cursor().execute(
                "DELETE FROM Earth_Current_Tbl WHERE mode = :mode AND forecast_time < :forecast_time",
                {"mode": MODE, "forecast_time": time_str},
            )
            conn.commit()
            cleanup_downloaded_files(args.download_dir, MODE)
        conn.close()


if __name__ == "__main__":
    main()

