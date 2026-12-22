

```Plaintest
├── index.html                # 메인 HTML 페이지 (Deck.gl 캔버스 컨테이너 #map, 컨트롤 패널, 프로그레스 HUD, 범례 UI)
└── js/
    ├── app.js                # 애플리케이션 진입점 (DOM 로드 시 Base Layer 로드, Deck 컨트롤러 초기화 및 데이터 수신 루프 실행)
    ├── app-config.js         # 전역 구성 옵션 (기압층 목록, 모드별 오버레이 맵, REST API 엔드포인트 URL, 초기 카메라/뷰포트 설정, 캐시 TTL)
    ├── app-state.js          # 전역 반응형 앱 상태 (현재 유동/스칼라 모드, 시간, 클릭 좌표, 다운로드 프로그레스) 및 URL 응답 캐시 관리
    ├── base-layers.js        # 글로브 배경 레이어 (TopoJSON 기반 Ocean, Land, Lakes GeoJSON 레이어 및 10° 간격 Graticule 위경도 격자선 생성)
    ├── data-fetcher.js       # 백엔드 API 데이터 비동기 수신, 다운로드 프로그레스 HUD 업데이트 및 캐시/텍스처 데이터 변환 유틸리티 연동
    ├── deck-controller.js    # Deck.gl GlobeView 인스턴스 제어, 카메라 FlyTo 이동, 레이어 트리(Base, Scalar, Particle, Marker) 합성 렌더링
    ├── flow-config.js        # 유동/스칼라 프리셋 (FLOW_PRESETS, SCALAR_PRESETS, 단위 변환, 색상 LUT 텍스처 데이터 생성 및 바이리니어 샘플링)
    ├── hud-ui.js             # HUD UI 컴포넌트 렌더링 (모드/수준 전환 컨트롤 패널, 다운로드 프로그레스 바, 색상 범례, 클릭 좌표 인스펙터 정보 창)
    ├── luma-particle-config.js # Luma.gl 기반 파티클 트레일 셰이더(GLSL/WGSL), 유니폼 구조체 및 텍스처 샘플러 설정
    ├── luma-scalar-config.js   # Luma.gl 기반 스칼라 오버레이 셰이더, 구면 위경도 변환, 바이리니어 텍스처 샘플링 및 LUT 색상 매핑 셰이더 설정
    ├── particle-trail-layer.js # Deck.gl 커스텀 파티클 글로브 레이어 (유동 텍스처 & 색상 LUT 텍스처를 활용한 3D 동적 파티클 트레일 렌더링)
    ├── scalar-globe-layer.js   # Deck.gl 커스텀 스칼라 글로브 레이어 (3D 구면 메시 상의 바이리니어 보간 및 스케일 LUT 색상 오버레이 렌더링)
    └── time-url-utils.js     # API URL 쿼리 파라미터(time, level) 생성/조작, YYYYMMDDHH 시간 파싱/오프셋 계산 및 위경도 좌표 포맷팅
```

