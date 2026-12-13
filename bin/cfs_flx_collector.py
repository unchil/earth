from datetime import datetime, timedelta
from datetime import UTC
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import argparse
import json
import re
import shutil
import sqlite3
import ssl
import sys
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd
import xarray as xr
import xesmf as xe

import warnings
#warnings.filterwarnings("ignore", category=UserWarning)
#warnings.filterwarnings("ignore", message=".*특정 문구.*", category=UserWarning)

# SSL 인증서 검증 비활성화 설정
ssl._create_default_https_context = ssl._create_unverified_context

FILTER_URL = "https://nomads.ncep.noaa.gov/cgi-bin/filter_cfs_flx.pl"
DIR_DOWNLOAD = Path("/Library/WebServer/Documents/data/download/cfs_flx")
DB_PATH = Path("/Users/unchil/AndroidStudioProjects/OceanWaterInfo/oceanwater.sqlite")

# 현재 페이지(filter_cfs_flx.pl)에 선택된 다운로드 조건 기본값
DEFAULT_VARIABLES = ["ICEC", "ICETK", "LHTFL", "SHTFL", "UFLX", "VFLX"]
DEFAULT_LEVELS = ["surface"]
SUBREGION_DEFAULTS = {
    "subregion": "",
    "toplat": "90",
    "leftlon": "0",
    "rightlon": "360",
    "bottomlat": "-90",
}

# 목표 1도 격자 정의 (노트북 기준)
GRID_STEP_DEG = 1.0
TARGET_LATS = np.linspace(90.0, -90.0, 181)
TARGET_LONS = np.linspace(0.0, 359.0, 360)
TARGET_LAT_B = np.linspace(90.5, -90.5, 182)
TARGET_LON_B = np.linspace(-0.5, 359.5, 361)

MODE = "flux"
DEFAULT_WEIGHTS_PATH = f"/Library/WebServer/Documents/data/rtofs/{MODE}_weights.nc"

# 서버 에러 또는 데이터 미존재 시 응답 내용에 포함될 수 있는 패턴 목록
INVALID_RESPONSE_PATTERNS = [
    "data file is not present".encode("utf-8"),
    "404 Not Found".encode("utf-8"),
    "An error occurred".encode("utf-8"),
    "File not found".encode("utf-8"),
    "<html".encode("utf-8"),
]


def fetch_url(url: str) -> str:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=30) as response:
            return response.read().decode("utf-8", errors="replace")
    except Exception as e:
        print(f"URL 요청 실패 ({url}): {e}")
        return ""


def is_invalid_response(content: bytes) -> bool:
    lower_content = content.lower()
    return any(pattern.lower() in lower_content for pattern in INVALID_RESPONSE_PATTERNS)


def parse_cfs_filename(filename: str) -> Optional[Dict]:
    """
    예시: flxf2026121006.01.2026120918.grb2
    - valid_time: 예측 유효 시각 (YYYYMMDDHH, str)
    - init_time: 모델 초기화 시각 (YYYYMMDDHH, str)
    - time_delta: 예측 선행 시간 (int, hours)
    """
    basename = Path(filename).name
    match = re.match(r"^flxf(\d{10})\.(\d{2})\.(\d{10})\.grb2$", basename)
    if not match:
        return None

    valid_str, member, init_str = match.groups()
    fmt = "%Y%m%d%H"
    valid_dt = datetime.strptime(valid_str, fmt)
    init_dt = datetime.strptime(init_str, fmt)
    time_delta = int((valid_dt - init_dt).total_seconds() // 3600)

    return {
        "valid_time": valid_str,
        "member": member,
        "init_time": init_str,
        "time_delta": time_delta,
        "valid_dt": valid_dt,
        "init_dt": init_dt,
    }


def resolve_latest_date_and_cycle(max_retry: int) -> Tuple[str, str, str]:
    """
    NOMADS filter_cfs_flx.pl에서 최신 날짜(cfs.YYYYMMDD)와 사이클을 탐색합니다.
    데이터가 없으면 이전 날짜로 폴백합니다.
    """
    html_content = fetch_url(FILTER_URL)
    match_dir = re.search(r">\s*(cfs\.\d{8})\s*<", html_content) or re.search(
        r"(cfs\.\d{8})", html_content
    )

    if match_dir:
        latest_dir = match_dir.group(1)
        date_str = latest_dir.split(".")[1]
    else:
        date_str = datetime.now(UTC).strftime("%Y%m%d")
        latest_dir = f"cfs.{date_str}"
        print("경고: 최신 날짜 디렉터리를 페이지에서 찾지 못해 UTC 오늘 날짜로 시작합니다.")

    cycle_html = fetch_url(f"{FILTER_URL}?dir=/{latest_dir}")
    cycles = re.findall(r">(\d{2})</a>", cycle_html)
    if cycles:
        return date_str, latest_dir, max(cycles, key=int)

    for retry_count in range(1, max_retry + 1):
        print(
            f"-> [{retry_count}/{max_retry}] : 날짜({date_str})에 유효한 사이클이 없습니다."
            " 하루 이전 날짜로 전환합니다."
        )
        prev_dt = datetime.strptime(date_str, "%Y%m%d") - timedelta(days=1)
        date_str = prev_dt.strftime("%Y%m%d")
        latest_dir = f"cfs.{date_str}"

        prev_cycle_html = fetch_url(f"{FILTER_URL}?dir=/{latest_dir}")
        prev_cycles = re.findall(r">(\d{2})</a>", prev_cycle_html)
        if prev_cycles:
            latest_cycle = max(prev_cycles, key=int)
            print(f"-> 전환된 날짜: {date_str} ({latest_dir}), 사이클: {latest_cycle}")
            return date_str, latest_dir, latest_cycle

    print(f"오류: 최대 재시도 횟수({max_retry})를 초과했습니다. 프로그램을 종료합니다.")
    sys.exit(0)


def build_conservative_regridder(
        ds: xr.Dataset,
        weights_file_path: str = DEFAULT_WEIGHTS_PATH,
        rebuild: str = "Y"
) -> xe.Regridder:

    weights_file = Path(weights_file_path)
    weights_file.parent.mkdir(parents=True, exist_ok=True)

    if rebuild == "Y":
        reuse = False
    else:
        reuse = weights_file.exists()


    """
    가우시안 격자(190 x 384) 셀 경계(lat_b, lon_b)를 계산하고
    xESMF method='conservative' Regridder를 생성합니다.
    """
    lat = np.asarray(ds["latitude"].values, dtype=np.float64)
    lon = np.asarray(ds["longitude"].values, dtype=np.float64)

    lat_mid = 0.5 * (lat[:-1] + lat[1:])
    lat_b = np.concatenate([[90.0], lat_mid, [-90.0]])

    lon_mid = 0.5 * (lon[:-1] + lon[1:])
    lon_b = np.concatenate([[0.0], lon_mid, [360.0]])

    ds_in = {
        "lat": lat,
        "lon": lon,
        "lat_b": lat_b,
        "lon_b": lon_b,
    }
    ds_out = {
        "lat": TARGET_LATS,
        "lon": TARGET_LONS,
        "lat_b": TARGET_LAT_B,
        "lon_b": TARGET_LON_B,
    }


    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=UserWarning)

        regridder = xe.Regridder(
            ds_in=ds_in,
            ds_out=ds_out,
            method="conservative",
            reuse_weights=reuse,
            filename=weights_file_path,
        )


    return regridder




def interpolate_variable_xesmf(
        da: xr.DataArray,
        regridder: xe.Regridder,
        round_digits: int = 2,
) -> List[Optional[float]]:
    lat = np.asarray(da["latitude"].values, dtype=np.float64)
    lon = np.asarray(da["longitude"].values, dtype=np.float64)

    da = da.fillna(0.0)

    da_in = xr.DataArray(
        np.asarray(da.values, dtype=np.float64),
        dims=["lat", "lon"],
        coords={"lat": lat, "lon": lon},
    )

    regridded_da = regridder(da_in)
    grid = np.asarray(regridded_da.values, dtype=np.float64)

    rounded = np.round(grid, round_digits).flatten()
    nan_mask = np.isnan(rounded)
    return [None if is_nan else float(val) for val, is_nan in zip(rounded, nan_mask)]


def build_cfs_header(
        spec: Dict,
        ref_time: str,
        forecast_time: int,
        data_length: int,
        center_name: str,
) -> Dict:
    return {
        "parameterName": spec["parameterName"],
        "parameterUnit": spec["parameterUnit"],
        "refTime": ref_time,
        "forecastTime": forecast_time,
        "surfaceName": spec["surfaceName"],
        "centerName": center_name,
        "numberPoints": data_length,
        "nx": int(TARGET_LONS.size),
        "ny": int(TARGET_LATS.size),
        "lo1": float(TARGET_LONS[0]),
        "la1": float(TARGET_LATS[0]),
        "lo2": float(TARGET_LONS[-1]),
        "la2": float(TARGET_LATS[-1]),
        "dx": float(GRID_STEP_DEG),
        "dy": float(GRID_STEP_DEG),
    }


def download_cfs_flux(
        max_hour: int,
        step_hours: int,
        max_retry: int,
        member: str = "01",
        variables: Optional[List[str]] = None,
        levels: Optional[List[str]] = None,
) -> None:
    variables = variables or DEFAULT_VARIABLES
    levels = levels or DEFAULT_LEVELS

    print("=== NOMADS CFS Flux 서버에서 최신 날짜 및 사이클 정보 확인 중 ===")
    date_str, latest_dir, latest_cycle = resolve_latest_date_and_cycle(max_retry)

    subdir = f"6hrly_grib_{member}"
    dir_path = f"/{latest_dir}/{latest_cycle}/{subdir}"
    init_dt = datetime.strptime(f"{date_str}{latest_cycle}", "%Y%m%d%H")

    print(f"-> 감지된 날짜: {date_str} ({latest_dir})")
    print(f"-> 감지된 사이클: {latest_cycle} (서브디렉터리: {subdir})")
    print(f"-> 파라미터: {variables}, 레벨: {levels}, 서브레인지: {SUBREGION_DEFAULTS}")
    print("=== CFS Flux 다운로드 시작 ===")

    params_dict = {f"var_{v}": "on" for v in variables}
    params_dict.update({f"lev_{l}": "on" for l in levels})
    params_dict.update(SUBREGION_DEFAULTS)

    DIR_DOWNLOAD.mkdir(parents=True, exist_ok=True)
    query_string = urllib.parse.urlencode(params_dict)
    encoded_dir = urllib.parse.quote(dir_path, safe="")

    for offset_hours in range(0, max_hour + 1, step_hours):
        valid_dt = init_dt + timedelta(hours=offset_hours)
        valid_str = valid_dt.strftime("%Y%m%d%H")
        init_str = init_dt.strftime("%Y%m%d%H")
        filename = f"flxf{valid_str}.{member}.{init_str}.grb2"

        download_url = f"{FILTER_URL}?dir={encoded_dir}&file={filename}&{query_string}"
        print(f"Downloading {filename} (time_delta={offset_hours}h)...")

        tmp_file = DIR_DOWNLOAD / f"{filename}.tmp"
        final_file = DIR_DOWNLOAD / filename

        try:
            urllib.request.urlretrieve(download_url, tmp_file)
        except Exception as e:
            print(f"다운로드 중 오류 발생 ({filename}): {e}")
            tmp_file.unlink(missing_ok=True)
            continue

        try:
            with open(tmp_file, "rb") as f:
                header_bytes = f.read(2048)

            if not header_bytes or is_invalid_response(header_bytes):
                tmp_file.unlink(missing_ok=True)
                print(f"invalid_response: {filename} (임시 파일 삭제됨)")
                continue

            shutil.move(str(tmp_file), str(final_file))
            print(f"저장 완료: {final_file}")
        except Exception as e:
            print(f"파일 검증/이동 중 오류 발생 ({filename}): {e}")
            tmp_file.unlink(missing_ok=True)

    print("=== 모든 CFS Flux 데이터 다운로드 완료 ===")


def decode_cfs_flux(use_db: str) -> None:
    print("=== CFS Flux 보간(xESMF conservative) 및 디코딩 시작 ===")

    src_files = sorted(
        DIR_DOWNLOAD.glob("flxf*.*.grb2"),
        key=lambda p: (parse_cfs_filename(p.name) or {}).get("time_delta", 10**9),
    )

    if not src_files:
        print(f"정보: {DIR_DOWNLOAD} 에 디코딩할 GRIB2 파일이 없습니다. 종료합니다.")
        return

    conn = None
    cursor = None
    if use_db == "Y":
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(DB_PATH))
        cursor = conn.cursor()


    regridder: Optional[xe.Regridder] = None
    total_batch_rows = 0
    total_current_rows = 0
    deleted_count = 0

    for src_file in src_files:
        if not src_file.is_file():
            continue

        meta = parse_cfs_filename(src_file.name)
        if not meta:
            print(f"[파일명 형식 불일치] {src_file.name} 스킵")
            continue

        valid_time = meta["valid_time"]
        time_delta = meta["time_delta"]
        db_insert_ok = False

        try:
            with xr.open_dataset(
                    src_file,
                    engine="cfgrib",
                    backend_kwargs={
                        "filter_by_keys": {"typeOfLevel": "surface"},
                        "indexpath": "",
                    },
            ) as ds:

                ds = ds.sortby("latitude", ascending=False)


                if regridder is None:
                    regridder = build_conservative_regridder(ds, DEFAULT_WEIGHTS_PATH,)

                center_name = (
                        ds.attrs.get("institution")
                        or ds.attrs.get("GRIB_centreDescription")
                        or "unknown"
                )
                ref_time = pd.to_datetime(ds["time"].values).strftime("%Y-%m-%dT%H:%M:%S.000Z")

                specs = [
                    {
                        "name": var,
                        "output_type": f"{MODE}_currents" if var in ["utaua", "vtaua"] else  f"{MODE}_{var}",
                        "parameterName": ds.data_vars[var].attrs.get("GRIB_name", var),
                        "parameterUnit": (
                                ds.data_vars[var].attrs.get("GRIB_units")
                                or ds.data_vars[var].attrs.get("units")
                                or "unknown"
                        ),
                        "surfaceName": "Sea Surface",
                    }
                    for var in ds.data_vars
                ]

                grouped_specs: Dict[str, List[Dict]] = {}
                for spec in specs:
                    if spec["name"] not in ds.data_vars:
                        print(f"[변수 없음] {src_file.name}: {spec['name']} 스킵")
                        continue
                    grouped_specs.setdefault(spec["output_type"], []).append(spec)

                file_records = []
                for output_type, output_specs in grouped_specs.items():
                    payload: List[Dict] = []
                    for spec in output_specs:

                        with warnings.catch_warnings():
                            warnings.simplefilter("ignore", category=UserWarning)

                            data = interpolate_variable_xesmf(
                                da=ds[spec["name"]],
                                regridder=regridder,
                                round_digits=2,
                            )

                        header = build_cfs_header(
                            spec=spec,
                            ref_time=ref_time,
                            forecast_time=time_delta,
                            data_length=len(data),
                            center_name=center_name,
                        )
                        payload.append({"header": header, "data": data})

                    if payload:
                        payload_json = json.dumps(payload)
                        record = (
                            valid_time,
                            MODE,
                            output_type,
                            "surface",
                            "level",
                            payload_json,
                        )
                        file_records.append(record)

            if use_db == "Y" and cursor is not None:
                query_batch = """
                              INSERT INTO Earth_Tbl (forecast_time, mode, type, surface, level, grib2json)
                              VALUES (?, ?, ?, ?, ?, ?)
                                  ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
                                  grib2json = excluded.grib2json \
                              """
                cursor.executemany(query_batch, file_records)
                total_batch_rows += len(file_records)

                if time_delta == 0 and file_records:
                    query_current = """
                                    INSERT INTO Earth_Current_Tbl (forecast_time, mode, type, surface, level, grib2json)
                                    VALUES (?, ?, ?, ?, ?, ?)
                                        ON CONFLICT(forecast_time, mode, type, surface, level) DO UPDATE SET
                                        grib2json = excluded.grib2json \
                                    """
                    cursor.executemany(query_current, file_records)
                    total_current_rows += len(file_records)

                conn.commit()
                db_insert_ok = True
                print(
                    f">> {src_file.name}: valid_time={valid_time}, time_delta={time_delta}h "
                    f"({len(file_records)}개 레코드 Insert 완료)"
                )

        except Exception as e:
            if conn:
                conn.rollback()
            print(f"데이터 디코딩/Insert 중 오류 발생 ({src_file.name}): {e}")


        if db_insert_ok and use_db == "Y":
            time_str = meta["valid_dt"].strftime("%Y%m%d%H")
            conn.cursor().execute(
                "DELETE FROM Earth_Current_Tbl WHERE mode = :mode AND  type LIKE :type_prefix AND forecast_time < :forecast_time",
                {"mode": MODE, "type_prefix": f"{MODE}%", "forecast_time": time_str},
            )
            conn.commit()

            try:
                src_file.unlink()
                deleted_count += 1
                print(f">> 다운로드 파일 삭제 완료: {src_file}")
            except Exception as del_err:
                print(f"다운로드 파일 삭제 실패 ({src_file}): {del_err}")

    if conn:
        print(
            f">> Earth_Tbl:{total_batch_rows}, Earth_Current_Tbl:{total_current_rows} "
            f"데이터 처리 완료 (삭제된 파일: {deleted_count}개)"
        )
        conn.close()

    print("=== 모든 CFS Flux 데이터 디코딩 완료 ===")


def main() -> None:
    parser = argparse.ArgumentParser(description="NCEP CFS Flux GRIB2 Collector")
    parser.add_argument("--maxH", type=int, default=72, help="최대 예측 선행 시간(hours, 기본값: 72)")
    parser.add_argument("--stepH", type=int, default=6, help="예측 시간 간격(hours, 기본값: 6)")
    parser.add_argument("--retry", type=int, default=3, help="이전 날짜 폴백 최대 재시도 횟수(기본값: 3)")
    parser.add_argument("--member", type=str, default="01", help="앙상블 멤버(기본값: 01)")
    parser.add_argument("--useDb", type=str, default="Y", choices=["Y", "N"], help="DB 저장 여부(기본값: Y)")
    parser.add_argument(
        "--type",
        type=str,
        default="all",
        choices=["all", "download", "decoding"],
        help="실행 모드(기본값: all)",
    )

    args = parser.parse_args()
    print(
        f"입력된 옵션: maxH[{args.maxH}], stepH[{args.stepH}], retry[{args.retry}], "
        f"member[{args.member}], useDb[{args.useDb}], type[{args.type}]"
    )

    if args.type != "decoding":
        download_cfs_flux(
            max_hour=args.maxH,
            step_hours=args.stepH,
            max_retry=args.retry,
            member=args.member,
        )

    if args.type != "download":
        decode_cfs_flux(use_db=args.useDb)


if __name__ == "__main__":
    main()