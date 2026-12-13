import numpy as np
import geopandas as gpd
import shapely
from shapely.geometry import Point, Polygon, MultiPolygon, box
from typing import List, Tuple

DATA_DIR = "/Library/WebServer/Documents/data/earth_topo"
TOPO_PATH = f"{DATA_DIR}/countries-50m.json"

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
    ("남반구 (남극 해빙)", Point( 162.77, -84.76), False),
    ("남반구 (남극 해빙)", Point( 128.14, -85.23), False),
]
def load_land_360_safe(topojson_path: str):
    gdf = gpd.read_file(topojson_path, layer="land")


    def _fill_antarctica_south_pole(
            land_360,
            south_lat_cutoff: float = -86.0,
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

    # 3. 최종 병합
    all_parts = shapely.make_valid([*east_part, *west_shifted], method="structure")
    land_360 = shapely.union_all(all_parts, grid_size=1e-7)
    land_360 = _fill_antarctica_south_pole(land_360)



    return land_360


def validate_land_gdf(
        land_360: gpd.GeoDataFrame
) -> None:
    shapely.prepare(land_360)
    for name, pt, expected in VERIFICATION_COORDINATES:
        actual = land_360.covers(pt)
        status = "PASS" if actual == expected else "FAIL"
        print(f"[{status}] {name}: {pt} -> actual={actual} (expected={expected})")


if __name__ == "__main__":
    land_360 = load_land_360_safe(TOPO_PATH)
    validate_land_gdf(land_360)




