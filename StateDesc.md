## app-state.js 

*state* 

1. state 속성별 상세 설명
   state는 크게 데이터 설정, 시간, 렌더링 텍스처, 사용자 인터랙션, 비동기/UI 상태의 5가지 범주로 나눌 수 있습니다


| 범주 | 속성명 | 초기값 | 역할 및 사용처 |
| :--- | :--- | :--- | :--- |
| **데이터 설정** | `flowType` | `APP_CONFIG.defaultFlowType` | 현재 선택된 흐름 데이터 종류 (예: 표면 해류, 바람 등). URL 생성, 허용 스칼라 목록 필터링, 프리셋 조회에 사용 |
| | `overlayType` | `APP_CONFIG.defaultOverlayType` | 현재 겹쳐 보여줄 스칼라 오버레이 종류 (`'off'`일 경우 비활성화) |
| | `airLevel` | `APP_CONFIG.defaultAirLevel` | `flowType`이 `'air'`일 때 사용하는 등압면 고도 레벨. URL 쿼리 및 UI 배지 표시에 사용 |
| | `flowUnitIndex` | `APP_CONFIG.defaultUnitIndex` | 범례 및 인스펙터에서 표시할 흐름 데이터의 단위 인덱스 (예: m/s, km/h, kn, mph) |
| | `scalarUnitIndex` | `APP_CONFIG.defaultUnitIndex` | 범례 및 인스펙터에서 표시할 스칼라 데이터의 단위 인덱스 |
| **시간 제어** | `refTime` | `null` | 서버에서 받아온 JSON의 기준 시각(`YYYYMMDDHH`). `'current'` 모드일 때 네비게이션 기준점 및 화면 표시에 사용 |
| | `currentTime` | `'current'` | 현재 사용자가 요청 중인 시각. `'current'`이거나 `YYYYMMDDHH` 형식의 문자열로 URL 생성 시 반영 |
| **렌더링 텍스처** | `windTextureData` | `null` | `data-fetcher.js`에서 가공된 파티클(흐름)용 텍스처 데이터. `ParticleTrailGlobeLayer`와 인스펙터 샘플링에 사용 |
| | `scalarTextureData` | `null` | 가공된 스칼라 오버레이용 텍스처 데이터. `ScalarGlobeLayer`와 인스펙터 샘플링에 사용 |
| **카메라 및<br>인터랙션** | `clickedCoord` | `null` | 사용자가 지구본에서 클릭한 `{ lon, lat }` 좌표. 클릭 마커 레이어와 인스펙터 패널 표시 여부를 결정 |
| | `zoom` | `APP_CONFIG.initialViewState.zoom` | 현재 카메라 줌 레벨. `getScalarGridStep(zoom)`을 통해 스칼라 격자 해상도(LOD)를 동적으로 조절하는 데 사용 |
| **비동기 제어 및<br>UI 상태** | `rafId` | `null` | `requestAnimationFrame` 루프 ID. 레이어 전환 시 이전 애니메이션 루프를 취소(`cancelAnimationFrame`)하기 위해 저장 |
| | `sessionToken` | `0` | 레이어/시간 전환 시마다 증가(`++state.sessionToken`)하는 작업 토큰. 이전 비동기 요청이나 루프가 뒤늦게 덮어쓰는 **경쟁 상태(Race Condition)를 방지** |
| | `statusMessage` | `''` | 데이터 로드 실패 등 사용자에게 안내할 텍스트 메시지 (`hud-ui.js`의 상태 알림 영역에 렌더링) |
| | `progress` | `{ active, phase, label, percent, loadedBytes, totalBytes, detail }` | 다운로드/렌더링 진행 상태 객체. 인라인 프로그레스 바 UI를 갱신하는 데 사용 |


2. 핵심 작동 방식
   1. 캐시 및 중복 요청 방지 (urlResponseCache, inFlightUrlRequests)
      - app-state.js는 state 외에도 두 개의 Map을 제공합니다.
      - urlResponseCache: URL을 키로 하여 응답 JSON, 바이트 크기, 만료 시각(Date.now() + CACHE_TTL_MS)을 저장해 재요청을 줄입니다.
      - inFlightUrlRequests: 동일한 URL로 이미 fetch가 진행 중일 때, 새 요청을 보내지 않고 기존 Promise를 공유하게 해 네트워크 낭비를 막습니다.
   2. sessionToken 기반 비동기 안전장치
      - 사용자가 시간이나 레이어를 빠르게 연속으로 바꾸면, deck-controller.js의 applyLayerSwitch()가 호출될 때마다 const token = ++state.sessionToken;으로 토큰을 갱신합니다.
      - data-fetcher.js의 다운로드 스트림, setProgress(), finalizeRender(), 그리고 startAnimationLoop()의 renderFrame() 내부에서 매번 token !== state.sessionToken을 검사합니다.
      - 토큰이 다르면(즉, 그 사이에 더 최신 요청이 발생했으면) 진행 중인 작업을 즉시 중단하여 오래된 데이터가 최신 화면을 덮어쓰지 못하게 합니다.
   3. 단방향 제어 및 직접 변이(Direct Mutation) 구조
      - 별도의 상태 관리 라이브러리(Redux, Zustand 등) 없이 ES Module로 export된 state 객체를 각 모듈이 직접 수정합니다.
      - UI 이벤트 → deck-controller.js의 핸들러 실행 → state 갱신 → data-fetcher.js 호출(state에 텍스처 저장) → hud-ui.js 재렌더링 → requestAnimationFrame 루프에서 최신 state를 읽어 Deck.gl 레이어 재생성 순으로 동작합니다.

3. 전체 작동 흐름도
```Plaintest
[사용자 UI 조작] (시간 이동 / Flow·Scalar·고도 변경 / 단위 변경 / 지도 클릭·줌)
│
├──► (1) 지도 클릭 / 줌 변경 (deck-controller.js)
│          ├─ 클릭 시: state.clickedCoord 갱신 → 인스펙터 렌더링 + 마커 레이어 동기화
│          └─ 줌 변경: state.zoom 갱신 → 다음 프레임에서 스칼라 격자 간격(LOD) 자동 조정
│
├──► (2) 단위 변경 (hud-ui.js)
│          └─ state.flowUnitIndex / scalarUnitIndex 갱신 → 범례 & 인스펙터 재렌더링
│
└──► (3) 데이터·시간 전환 (deck-controller.js: applyLayerSwitch)
│
├─ 1. token = ++state.sessionToken (이전 비동기 작업 무효화)
├─ 2. prepare(): state.currentTime, flowType, overlayType, airLevel 등 갱신
├─ 3. 기존 텍스처 초기화(필요 시) 및 UI 선반영 (renderControlPanel 등)
│
▼
[데이터 페칭] (data-fetcher.js)
├─ 캐시 확인 (urlResponseCache) ──► 적중 시 즉시 반환
├─ 진행 중 요청 확인 (inFlightUrlRequests) ──► 존재 시 Promise 공유
└─ 신규 fetch & 스트림 다운로드
├─ 청크 수신마다 setProgress() → state.progress 갱신 → HUD 바 렌더링
├─ 응답 완료 시 refTime 추출 (state.refTime)
└─ 텍스처 빌드 → state.windTextureData / state.scalarTextureData 저장
└─ (에러 시 state.statusMessage 기록 및 progress.phase = 'error')
│
▼
[렌더링 루프 시작] (deck-controller.js: startAnimationLoop)
├─ 기존 state.rafId 취소 후 새 rAF 루프 등록
├─ 매 프레임 token === state.sessionToken 검증
├─ 최신 state(텍스처, zoom, clickedCoord 등)로 Deck.gl 레이어 조합
│    ├─ Base Layers
│    ├─ ScalarGlobeLayer (state.scalarTextureData + state.zoom 기반 LOD)
│    ├─ ParticleTrailGlobeLayer (state.windTextureData + FLOW_PRESETS)
│    └─ Click Marker Layers (state.clickedCoord)
└─ finalizeRender() → state.progress = 'done' → 0.5초 후 'idle' 숨김
```