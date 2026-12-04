# Frontend: Storybook

Read this entire file when adding or reviewing `apps/app` Storybook stories, Relay fixtures, or interaction coverage.

## Figma에서 Production 화면까지

- 공용 UI는 Figma 디자인 계약 → Storybook에서 Production 컴포넌트 구현·검토 → Production 화면 조립과 runtime 연결 순서로 옮긴다. Production 화면은 story 코드를 복사하지 않고 Storybook에서 검토한 같은 컴포넌트를 조립한다. Storybook에서 합의한 상태와 interaction이 사용자가 실제로 쓰는 코드에 그대로 남게 하려는 순서다.
- Storybook에서 확인한 것만으로 Web·iOS·Android runtime이 끝났다고 보지 않는다. route, data, Relay, API, mutation, cache, 권한, 제품 정책과 플랫폼 동작은 대응 Product 이슈와 runtime 검증이 맡는다.

## Storybook

- 상태 카탈로그는 `apps/app`의 React Native Web Storybook을 사용한다. Svelte story나 UI package를 병행하지 않는다.
- Relay fragment component story는 production fragment ref 계약을 유지하는 Relay mock environment/payload를 사용한다. raw object를 `$key`로 cast해 runtime contract를 우회하지 않는다.
- fixture는 production visual component를 별도로 복제하지 않으며, 실제 popup/listbox primitive가 소유하는 keyboard navigation·dismiss·focus return을 다시 구현하지 않는다. 표시 UI를 검증할 때는 필요한 composed menu·trigger·상태만 조합한다.
- loading, error, empty, long display name/handle/content, selected/disabled, pagination retry와 platform width 상태를 포함한다.
- interactive element에는 접근성 metadata를 넣고 Storybook a11y 검증과 web static build를 함께 통과시킨다.
- 중간 프레임을 측정하는 `motion` 태그 스토리를 추가하면 `test:motion`의 대상 파일도 갱신한다.

## 분류와 title

이 분류와 `apps/app/src/stories/` 중앙 배치는 Storybook 공식 표준이 아니라 이 저장소의 catalog 정리 규칙이다.

- story는 `apps/app/src/stories/` 아래 `foundations/`, `components/`, `patterns/`, `screens/` 중 하나에 둔다.
- CSF title prefix는 분류에 따라 `KOSMO/Foundations`, `KOSMO/Components`, `KOSMO/Patterns`, `KOSMO/Screens`를 쓴다.
- 파일명과 title은 이슈 번호가 아니라 foundation·component·pattern·screen 이름을 쓴다. 예: `components/TextField.stories.tsx`는 `KOSMO/Components/TextField`. 상태와 viewport 이름은 title이 아니라 export와 parameters로 표현한다.
- 서로 다른 Production component를 하나의 `Catalog` title 아래 모으지 않는다. `Catalog` title은 아직 분리되지 않은 기존 대형 story의 임시 title이며 새 story에는 쓰지 않는다.
- foundation token은 `KOSMO/Foundations/Tokens` 아래에서 종류별 story로 나눈다.
- Theme은 Light·Dark story를 복제하지 않고 toolbar로 전환한다.

## 재사용 UI story 표면

재사용 가능한 component와 pattern은 다음 표면을 제공한다.

1. `Playground`: canonical 초기 args로 기본 상태를 보여 주며, component-owned props와 controlled state를 Controls로 조절하고 Actions로 callback을 관찰하는 수동 검토 표면이다. 같은 state나 Actions 기록을 바꾸는 `play`는 두지 않는다. 조절할 Control이 없는 component도 `Default`나 `Base` 대신 이 이름을 쓴다.
2. 대표 상태 story: Playground 하나로 비교하기 어려운 selected, disabled, loading, error, empty, long-content, responsive 상태를 정적으로 비교한다.
3. `Tests`: click, typing, keyboard, focus, timer와 callback을 자동 검증한다. main story의 fixture와 meta를 재사용하며 component의 `Tests` 하위 title에서 실행한다.

같은 기본 검토 표면을 `Default`, `Base`, `Playground`로 나누거나 같은 상태 조합을 Playground와 개별 story에 중복하지 않는다.

- 일반 story는 render 검토 표면이다. 자동화가 렌더 결과를 읽기만 하거나 수동 입력과 겹치지 않는 setup만 수행하면 같은 story에 둘 수 있다.
- `userEvent`, `fireEvent`, 직접 click·focus, timer와 callback 실행처럼 상태나 Actions 기록을 바꾸는 검증은 `Tests` 하위 title로 분리한다.
- Tests story는 결정적인 args와 비활성화된 Controls를 사용한다. main story에서는 `excludeStories`로 숨기고, 얇은 `*.tests.stories.tsx` wrapper에서 한 번만 노출한다.
- viewport collision, fallback tab stop, timer·교체·cleanup, 환경 전환 뒤 늦은 완료 같은 lifecycle 검증도 같은 Tests 경계를 쓴다.
- `*.test.stories.*`와 `*.tests.stories.*`는 UI 계약 classifier의 component·pattern story 검사, UI owner catalog, custom icon 대표 story 증거에서 제외되는 보조 테스트 표면이다. 이 제외는 Tests story에서 Production UI를 복제해도 된다는 뜻이 아니며, Storybook test 실행을 끄지도 않는다.

## Production 컴포넌트와 fixture 경계

- Story는 `apps/app/src`의 실제 Production 컴포넌트나 screen을 직접 렌더링한다.
- args를 controlled prop에 연결하거나 사용자 시나리오를 구성하는 얇은 fixture는 허용한다. Production UI, 상태 전이 또는 시각 구조를 story 전용 컴포넌트로 복제하지 않는다.
- 승인된 범위가 기존 Production primitive의 합성 가능성 검증이면, 그 primitive를 직접 조합하는 consumer fixture를 쓸 수 있다. 이때 새 public component나 Production caller를 의무화하지 않는다. 검증 결과는 primitive 합성과 UI 계약에 한정하며 실제 route, 검색 결과, debounce, 제품 정책의 회귀 검증으로 일반화하지 않는다.
- 공용 Theme, Safe Area, Toast, Content Warning, Relay와 Router 환경은 `.storybook/preview.tsx`의 decorator와 mock을 재사용한다. component가 직접 소유하지 않는 provider를 일반 story마다 중복하지 않는다. 두 theme의 semantic style을 한 번에 비교하는 자동화 전용 `Tests` fixture만 명시적인 `ThemeProvider`를 중첩할 수 있다.
- route·Relay·platform mock은 해당 story를 실행하는 데 필요한 최소 경계만 제공한다. mock 성공은 Production route, network, cache나 platform integration의 증거가 아니다.

## Page와 Screen

- Page·Screen에는 Controls를 억지로 추가하지 않는다.
- 활성·비활성, loading·error·empty·data, 관계·권한 상태처럼 사용자가 구분할 수 있는 대표 시나리오를 story로 제공한다.
- route·data 정책을 바꾸지 않고, Production screen이 이미 지원하는 입력과 공용 mock으로만 구성한다.

## Controls, toolbar와 Actions

- Controls에는 Production 컴포넌트가 공개 prop 또는 controlled state로 실제 소유하는 값만 노출한다.
- 폭처럼 사용처 layout이 소유하는 값은 Production prop으로 추가하지 않고, 필요한 Playground에서 `containerWidth` 같은 fixture arg로 분리한다.
- 사용자가 보는 label, title, description, message, placeholder와 action 문구는 Playground에서 수정할 수 있게 한다. `style` 객체와 내부 구현 값은 Controls에서 제외한다.
- `theme`, viewport와 reduced motion처럼 Storybook 전역에서 관리하는 값은 toolbar와 viewport parameters를 쓴다. 같은 값을 component args로 중복하지 않는다.
- Relay fragment ref, route 객체, 내부 token과 구현 세부사항을 사람이 조절하는 Control로 노출하지 않는다.
- callback prop은 `storybook/test`의 `fn()` 등 Storybook spy를 args에 연결해 Actions에서 호출과 입력을 관찰할 수 있게 한다.
- 컴포넌트 내부에서만 발생하는 상태를 Control에 노출하려고 test-only prop을 추가하지 않는다. 사용자 interaction으로 도달하게 하고 Tests story의 `play`에서 검증한다.

## `play` interaction

- Tests story의 `play`는 menu 열기·선택·dismiss, keyboard 이동, focus 복원, form validation·recovery처럼 component가 직접 소유하는 핵심 interaction을 검증한다.
- Playground의 `play`는 수동 Controls·Actions와 겹치지 않는 read-only assertion이나 setup에만 사용한다.
- 접근 가능한 role, name과 state로 요소를 찾고 `userEvent`를 우선 사용한다.
- 사용자가 관찰하는 결과와 callback을 검증한다. 내부 state, private 함수 호출 횟수나 DOM 구현 세부사항을 계약으로 고정하지 않는다.
- `meta.args`나 module scope의 `fn()` spy를 여러 story와 재실행에서 공유하면 각 `play` 시작 시 관련 spy를 초기화하고, 과거 기록이 아니라 현재 실행의 호출 횟수와 인자를 검증한다.
- route navigation, network, mutation, cache와 권한 정책의 전체 동작은 대응 Product 테스트가 소유한다. Storybook에서는 component 경계의 callback과 표시 상태까지만 확인한다.

## UI 계약 변경과 consumer 경계

- 기존 컴포넌트가 공개한 named prop·variant와 조합 지점을 재사용하는 consumer 변경은 Production source와 story 근거를 함께 제시하는 기능 PR에서 진행할 수 있다. caller-owned layout 조정도 이 경계에 속한다.
- 새 component·variant·public visual prop을 만들거나 작은 시각 계약을 바꾸는 변경은 canonical Production component와 대표 story의 근거를 함께 제시한다. route·data·Relay·API·mutation·cache·권한·feature flag 같은 runtime 통합은 대응 Production 경로의 증거와 함께 보고한다.
- `style`의 시각 override는 배치 조정과 다르다. color·background·border·font·shadow·opacity·outline 같은 component-owned visual 계약을 바꿀 때는 canonical component/recipe의 근거와 예외 책임을 명시한다.
- Custom icon 예외 등록은 canonical UI component와 대표 component/pattern story의 근거를 요구한다.
- 기존 Production component의 state·variant·callback·interaction 지원을 보강하면 해당 Storybook 근거와 runtime 영향 범위를 함께 기록한다. Story를 추가했다는 사실만으로 새 public 계약이나 runtime 완료를 추론하지 않는다.
- 새 Production 컴포넌트, 제품 동작, dependency나 Storybook 설정이 필요하면 현재 작업에서 조용히 확장하지 않고 대상 이슈와 검증 책임을 먼저 확인한다.

## 검증 범위

- Static build(`pnpm --filter @kosmo/app build-storybook`)는 현재 head의 story와 asset이 정적 bundle로 생성되는지만 입증한다. story별 interaction이나 runtime 배포는 입증하지 않는다.
- Storybook browser test(`pnpm --filter @kosmo/app test:storybook`)는 Playwright Chromium에서 story render, `play`와 설정된 a11y 규칙을 입증한다. iOS·Android, Production route·network는 입증하지 않는다.
- `.storybook/preview.tsx`는 a11y 검사에서 `color-contrast`를 제외한다. 따라서 `test:storybook` 통과를 색상 대비를 포함한 전체 접근성 완료로 보고하지 않는다.
- Visual contract, Theme, Responsive 검토는 Figma와 대표 story를 직접 비교하는 정적 검토다. 자동 pixel regression이나 Native 기기 검증이 아니다.
- Storybook 검증과 Web·iOS·Android Production runtime 증거는 PR과 이슈에서 분리해 보고한다.
