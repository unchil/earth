import numpy as np
import geopandas as gpd
import shapely
from shapely.geometry import Point, Polygon, MultiPolygon, box

DATA_DIR = "/Library/WebServer/Documents/data/earth_topo"
TOPO_PATH = f"{DATA_DIR}/countries-50m.json"
DEFAULT_LAND_BUFFER_METERS = 0.0
VERIFICATION_COORDINATES: List[Tuple[str, point, bool]] = [
    ("서울 (내륙)", Point( 126.9780, 37.5665), True),
    ("안양 (내륙)", Point( 126.9568, 37.3943) , True),
    ("동해 (해상)", Point( 131.0000, 36.5000) , False),
    ("고위도1 (대륙 내륙)", Point( 96.65, 72.07) , True),
    ("고위도2 (대륙 내륙)", Point( 96.26, 67.89), True),
    ("고위도3 (븍극 해양)", Point( 6.54, 68.72) , False),
    ("고위도4 (븍극 해양)", Point( 6.25, 73.87) , False)
]

def load_land_360_safe(topojson_path: str):
    gdf = gpd.read_file(topojson_path, layer="land")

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
    #gdf["geometry"] = shapely.union_all(all_parts, grid_size=1e-7)
    return shapely.union_all(all_parts, grid_size=1e-7)

def validate_land_gdf(
        land_360: gpd.GeoDataFrame
) -> None:
    for name, pt, expected in VERIFICATION_COORDINATES:
        actual = land_360.covers(pt)
        status = "PASS" if actual == expected else "FAIL"
        print(f"[{status}] {name}: {pt} -> actual={actual} (expected={expected})")


if __name__ == "__main__":
    land_360 = load_land_360_safe(TOPO_PATH)
    validate_land_gdf(land_360)




