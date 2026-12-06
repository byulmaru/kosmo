# Frontend: UI Contract Enforcement

이 문서는 KOSMO의 정적 UI 계약 검사와 PR 경계를 설명한다. 검사 통과는 Figma 일치, 의미적 시각 중복의 부재, Web·iOS·Android runtime 또는 원격 merge ruleset 적용을 증명하지 않는다. PR classifier 결과는 참고용 UI Contract Review이며, 그 결과 하나로 PR 분리나 제품 구조 변경을 기계적으로 강제하지 않는다.

## 변경 분류와 PR 경계

- 이미 공개된 named prop·variant와 기존 composition point를 재사용하는 consumer 변경은 기능 PR에서 진행할 수 있다. Production component와 story/source 경로를 근거로 남긴다.
- 새 component·variant·public visual prop을 만들거나 작은 visual contract를 바꾸는 변경은 canonical component와 대표 story의 근거를 남긴다. route·data·Relay·API·mutation·cache·권한·feature flag 같은 runtime 통합은 대응 runtime 경로의 증거와 함께 보고한다.
- 기존 Production component의 state·variant·callback·interaction 지원은 component/story 근거와 runtime 영향 범위를 함께 검토한다. 배치·placement·margin·flex·width·height·padding 같은 caller-owned layout 조정은 그 자체로 visual contract 변경으로 분류하지 않는다.
- 기존 recipe와 예외는 현재 UI를 보존하기 위해 유지할 수 있지만, legacy snapshot에 있다는 사실은 새 디자인 승인이나 새 consumer의 면제가 아니다. 버그 복구·의도적 recipe는 근거와 영향 범위를 리뷰에서 설명한다.
- UI 시각 변경과 runtime 기능 변경의 동시 존재는 `reviewNotes`로 component/recipe 재사용 여부와 새 variant/public visual prop 근거를 확인하는 참고 신호로만 표시한다. 이 신호만으로 PR 분리를 강제하지 않으며, 불필요한 중복 UI는 canonical component 재사용을 우선하고 variant 변경은 상태와 근거를 자세히 리뷰한다.

## Legacy snapshot과 migration

- snapshot entry는 기존 UI를 보존하기 위한 정확한 예외 기록이지 file-wide suppression이 아니다.
- consumer가 기존 entry를 제거하거나 occurrence를 줄이는 migration만 matching visual fingerprint와 함께 허용한다. 이미 존재하는 named variant를 선택하는 consumer 정리도 이 좁은 제거 경로에 포함한다.
- 새 entry·count 증가·값/경로/메타데이터 변경은 다른 파일과의 조합에 관계없이 예외 변경 진단으로 표시하며, 기존 예외를 늘리거나 바꿀 근거를 리뷰에서 확인한다. snapshot을 자동 재생성하는 CLI나 blanket `eslint-disable`는 제공하지 않는다.
- 남은 entry는 계속 재현 가능해야 하며, unused entry는 제거를 유도한다. 기존 recipe를 snapshot에 남겼다고 해서 새 코드가 같은 override를 추가할 수 있는 것은 아니다.

## 기본 컴포넌트 조합 규칙

조합 규칙의 정본은 [Design System](../../docs/design/design-system.md)이다. 이 절은 그 규칙을 검사하는 ESLint 규칙 `ui-contract/primitives-only`의 범위와 한계만 설명한다.

- 규칙 범위는 `apps/app/src/**/*.tsx`에서 `apps/app/src/components/ui/`, 테스트, fixture, `__generated__`를 제외한 파일이다. 이 범위에서 RN `Text`, `Pressable`, `TextInput`, `Modal`, `Switch`, `ActivityIndicator`, Touchable 계열과 `react-native-gesture-handler`의 대응 요소, 이들을 감싼 `Animated` 컴포넌트를 JSX로 쓰거나, 이름이 `style`이거나 `Style`로 끝나는 prop과 `StyleSheet.create` 안에 시각 속성(색, 배경, 테두리, 글꼴, 그림자, 투명도, outline)을 쓰면 위반으로 센다.
- 위반은 `raw-primitive`, `visual-style`, `raw-icon` 범주로 파일별 건수를 센다. `raw-icon`은 lucide 아이콘을 JSX로 직접 렌더하는 것만 센다. 아이콘을 `icon={Bell}`처럼 값으로 넘기는 것과 `import type`은 세지 않으며, props로 전달된 아이콘은 잡지 못한다는 한계가 있다.
- 규칙은 `error`다.
- `scripts/ui-primitives-baseline.json`은 기존 위반의 파일별 건수를 기록한다. 건수는 감소만 허용하며, 새 파일이나 건수 증가는 오류로 보고된다.
- 새 범주는 `node scripts/update-ui-primitives-baseline.mjs --add-category <name>`로 기존 baseline 파일에 추가한다. 이 옵션은 범주가 아직 어떤 파일에도 없을 때만 받고, 그 범주의 증가 검사를 건너뛴다. `--bootstrap`과 함께 쓸 수 없다.
- baseline은 `node scripts/update-ui-primitives-baseline.mjs`로 갱신한다. 이 명령은 건수가 늘면 파일을 쓰지 않고 실패한다. 건수가 줄었을 때만 파일을 갱신한다. 손으로 JSON 숫자를 올리는 것은 아직 CI가 막지 않으므로 리뷰에서 확인한다.
- 위 Legacy snapshot 절의 "자동 재생성 CLI는 제공하지 않는다"는 `ui-contract-legacy.json`에만 적용한다. primitives baseline의 갱신 명령은 감소만 기록하므로 이 제한과 충돌하지 않는다.
- 위반이 남은 파일을 옮기거나 이름을 바꾸면 같은 변경에서 baseline 항목의 경로도 바꾼다. 새 파일로 위반을 옮기면 건수 증가로 보인다.
- 같은 파일 안의 변수에 담아 넘긴 스타일 객체는 따라가서 센다. 다른 파일에서 import한 스타일 객체, hook이나 함수 호출 결과, prop으로 받은 style은 세지 않으므로 리뷰에서 확인한다.

## Icon source guardrail

`svgOwnerFiles`는 현재 ESLint `no-restricted-imports` 설정이 파일 단위 SVG value import를 허용하는 목록이다. 여섯 owner의 근거와 역할은 다음과 같다.

- `ui/BottomTabBarIcon.tsx`: 제품 전용 custom glyph
- `ui/StateView.tsx`: loading shimmer
- `ui/RadioGroup.tsx`: 선택 indicator
- `ui/ColorPickerPanel.tsx`: color gradient/picker surface
- `reaction/ReactionPendingSpinner.tsx`: reaction loading indicator
- `post/PostComposer.tsx`: composer progress ring

이 목록은 기존 내부 SVG 사용을 보존하는 경계다. 새 geometry·새 owner·새 예외의 근거는 별도 리뷰 책임으로 남고, raw `<svg>`와 Lucide custom API 제한은 계속 적용된다.

Lucide는 일반 named glyph import를 사용한다. builtin `no-restricted-imports` 경계는 namespace import를 `createLucideIcon`·`Icon` custom API와 구분하지 못한다. 크기·stroke·color·문자 glyph, owner 내부 geometry 변경, CSS drawing과 외부 asset binary의 의미는 정적 검사가 판정하지 않으므로 리뷰에서 확인한다.

새 custom icon은 owner 등록, canonical UI component와 component/pattern representative story의 근거를 요구한다. 별도의 icon-only story는 요구하지 않으며 실제 runtime consumer·Relay·route·feature flag 연결의 영향과 검증은 별도로 기록한다. 등록 배열은 기존 literal entry를 보존한 채 정확한 `components/*` 경로만 추가할 수 있고, 해당 source의 SVG value import와 변경된 대표 story의 직접 또는 one-hop component import가 함께 있어야 한다. 새 owner 등록과 등록된 custom owner source 변경은 PR 본문에 `고려한 Lucide 대안:`과 `미채택 이유:`를 각각 비어 있지 않게 적어야 한다. 다섯 canonical SVG owner의 기존 geometry 변경에는 이 본문 요구를 적용하지 않는다. 이 검사기는 대안의 의미·승인 품질을 판정하지 않는다.

## PR classifier와 실행 경계

일반 검토에서는 정확한 base/head ref를 지정해 다음과 같이 실행한다.

```sh
node scripts/check-ui-contract-pr.mjs --base <base-sha> --head <head-sha>
```

검사 정책·config·legacy snapshot은 현재 PR base를 신뢰하고, changed paths와 source·catalog·visual/non-visual AST 비교는 base/head의 공통 조상부터 head까지의 변경만 분석한다.

## 검토 증거와 남은 한계

PR에는 재사용한 component prop/variant와 Production story/source 근거, runtime 영향과 검증 범위를 적는다. 이 텍스트와 템플릿 항목, advisory classifier 결과는 reviewer 판단을 위한 증거일 뿐 자동 승인 조건이나 기계적인 PR 분리의 대체·강제가 아니다. 직접 ESLint 규칙은 blocking 검증으로 유지하며, 로컬 `test:eslint`·lint·workflow 검증, 원격 CI/required check·merge ruleset, Native device QA와 Storybook/Production runtime 검증은 각각 별도 상태로 보고한다.
