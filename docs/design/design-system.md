# 디자인 시스템

React Native 앱 `apps/app`의 UI 구성 규칙 정본이다. 토큰 값은 `apps/app/src/theme/tokens.ts`가, 토큰의 역할과 공통 규칙은 [foundations.md](./foundations.md)가 정한다.

## 1. 원칙

- 화면과 기능 컴포넌트는 `apps/app/src/components/ui/`의 기본 컴포넌트만 조합해서 만든다.
- 시각 속성(색, 배경, 테두리, 글꼴, 그림자, 투명도, outline)은 기본 컴포넌트 안에서만 정한다. 화면은 `View`와 배치 속성(flex, gap, padding, margin, width, height, position 등)으로 기본 컴포넌트를 배열만 한다. `Box`, `Stack` 같은 레이아웃 컴포넌트는 만들지 않는다.
- 화면의 `View` style은 배치 속성만 쓰고, 간격 값(gap, padding, margin)은 `space` 토큰만 쓴다.
- `components/ui/` 안에도 두 단계가 있다. 기본 컴포넌트(primitive)만 RN 요소와 시각 속성을 직접 다룬다. 패턴 컴포넌트는 기본 컴포넌트를 조합만 한다.
- 기본 컴포넌트의 API는 닫혀 있다. 시각 차이는 토큰에 대응하는 enum prop(`variant`, `tone`, `size`)으로만 고른다. 임의 색, 임의 숫자 크기, 시각 속성을 담은 `style`을 받지 않는다. 기본 컴포넌트가 받는 `style`은 배치 속성만 허용하는 타입(`LayoutStyle`)으로 제한한다.
- `asChild`처럼 자식에 스타일을 합쳐 넣는 통로는 두지 않는다. 라우트 이동을 기본 컴포넌트에 연결하는 방식은 navigation guard와 scroll 기록을 소유한 `components/shell/NavigationLink`와 함께 컴포넌트 작업에서 정한다.
- 필요한 표현이 기본 컴포넌트로 안 되면 화면에서 직접 만들지 않는다. 기존 기본 컴포넌트에 variant를 추가하거나 새 기본 컴포넌트를 `components/ui/`에 만든다. 소비자 수는 조건이 아니다.
- 새 기본 컴포넌트와 새 variant는 Storybook story를 함께 둔다.
- ESLint 규칙 `ui-contract/primitives-only`가 `components/ui/` 밖의 RN 금지 요소와 시각 style 속성, lucide 아이콘을 JSX로 직접 그리는 것(`raw-icon`)을 파일별로 세고, 기존 위반 건수는 `scripts/ui-primitives-baseline.json`에 기록한다. 이 규칙은 오류로 동작하며 루트 `lint:eslint`는 경고도 실패로 처리한다. `LayoutStyle` 타입, 화면 간격 값의 `space` 토큰 제한, 기본 컴포넌트와 패턴 컴포넌트의 구분은 아직 도구가 검사하지 않는 목표다.

## 2. 기본 컴포넌트

| 분류     | 컴포넌트                                                                                   | 상태                | 닫힌 API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 텍스트   | `Text`                                                                                     | 있음                | `variant`: foundations.md 역할 9개(`headingM`, `headingS`, `copyL`, `copyM`, `copyS`, `labelL`, `labelM`, `labelS`, `contentM`, 각각 tokens.ts `textStyles`의 `uiHeadingM` 등에 대응). `headingM`, `headingS`는 `accessibilityRole="header"`를 자동으로 붙인다. `contentM`은 포스트 본문과 긴 입력 전용(`fontFamilies.content`)이고, 나머지 variant는 UI 글꼴(`fontFamilies.ui`)이다. `tone`: 3절 표. 중첩된 `Text`는 variant와 tone을 지정하지 않으면 부모를 상속한다                                                                                                                                                                                                                                        |
| 텍스트   | `TextLink`                                                                                 | 있음                | `Text`의 variant 상속, `actionLink*` 토큰으로 hover, pressed 표현, `accessibilityRole="link"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 텍스트   | `VisuallyHidden`                                                                           | 있음                | Text 계열 props를 받고 `style`, `tone`, `variant`는 받지 않는다. 화면에서는 1x1 영역에 숨기고 접근성 트리와 live region에는 남긴다.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 상호작용 | `PressableSurface`                                                                         | 있음                | 모든 누르는 요소의 바탕. hover(`stateHover`), pressed(`statePressed`), focus ring(`stateFocusRing`), disabled(`stateDisabledSurface`, `stateDisabledForeground`)를 소유. `radius` enum                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 상호작용 | `Button`                                                                                   | 있음, API 닫기 필요 | `tone`(`ghost` 추가: 테두리와 배경 없는 저강조), `size`(`compact` 최소 높이 32와 글자 labelM, `default` 40과 labelM, `large` 48과 글자 labelL 16/24 600. 가로 여백은 `default`와 같은 16이다. 모두 최소 너비 안에서 내용 크기를 따른다), `shape`(`pill`), `attached`(`start`/`end`, 같은 행에서 이어 붙는 조각), `focusRing`(`default`/`inset`), `loading`(크기를 유지하고 보조기술에 진행 상태를 알린다). `style`은 레이아웃 속성만 받는다. 색, 테두리, 배경, 그림자는 enum으로만 정한다. `tone`의 context로 자식 `Text`와 `Icon`의 tone을 정한다(자식이 tone을 따로 지정하지 않으면 따른다)                                                                                                                 |
| 상호작용 | `IconButton`                                                                               | 있음, API 닫기 필요 | `accessibilityLabel` 필수(타입 수준). `size`(`platform`, `32`, `36`, `40`, `44`, `48`: 보이는 원의 지름), `touchTarget`(레이아웃 한 변, 생략하면 `size`와 같고 실제 레이아웃은 `max(size, touchTarget)`). 모양 prop은 없고 항상 원형이다(시각 요소, 바탕, 피드백, 포커스 링, web의 Pressable 자체와 브라우저 기본 포커스 링이 모두 원이다). 둥근 사각형 컨트롤은 `Button`을 쓴다. `tone`(`default`, `scrim`, `inverse`, `overlay`), `background`와 `border`(`Surface`의 `tone`, `border` 값, 2.1 표), `focusRing`(`browser`, `outset`, `none`, web 전용). 사진 위 컨트롤은 `inverse`나 `overlay`를 쓴다.                                                                                                      |
| 아이콘   | `Icon`                                                                                     | 있음                | `icon`(LucideIcon), `size`(16, 18, 20, 24, 48, 64: `iconSizes` 값과 같다), `tone`(선택, 기본 `default`, 3절 표)만 받는다. 획 굵기는 48과 64에서 1.5, 나머지는 2로 정해지고 호출부가 고르지 않는다. 장식이므로 접근성 트리에서 숨긴다. `Button`, `Badge`가 자식 `Icon`의 tone을 정하는 context는 각 컴포넌트 작업에서 추가한다                                                                                                                                                                                                                                                                                                                                                                                 |
| 입력     | `TextField`, `TextArea`                                                                    | 있음, API 닫기 필요 | `label`, `error`, `variant`, `tone`(`default`/`muted`)과 `TextInput` props를 받는다. 라벨, 오류, 테두리 상자, focus ring을 그린다. `style`은 레이아웃 속성만 받는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 입력     | `TextInput`                                                                                | 있음                | 글자 입력 필드 본체. 글꼴은 `variant`, 글자색은 `tone`(`default`/`muted`), 흐린 placeholder 색으로 정한다. `style`은 레이아웃 속성만 받으며 색과 시각 속성은 막는다. 테두리, 라벨, focus 표시는 감싸는 컴포넌트가 소유한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 입력     | `Checkbox`                                                                                 | 있음                | 체크 상태와 `checked`, `disabled`, `onCheckedChange`를 받는다. `accessibilityLabel`은 생략할 수 있고, 안에 있는 `Field`의 label을 접근 이름으로 쓴다. `Field` 라벨을 누르면 체크 상태가 바뀐다. `Field`에 도움말이나 오류가 있으면 웹에서는 `aria-describedby`로 연결하고 오류가 있으면 `aria-invalid`도 단다. 네이티브는 `accessibilityHint`로 도움말과 오류를 이어 읽게 한다. 색은 토큰으로 고정한다.                                                                                                                                                                                                                                                                                                       |
| 입력     | `RadioGroup`, `RadioOption`, `SelectTrigger`, `SegmentedControl`, `Slider`                 | 있음                |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 입력     | `Switch`                                                                                   | 있음                | RN `Switch`를 감싸고 색은 토큰으로 고정한다. `value`, `onValueChange`, `disabled`, `accessibilityLabel`, `testID`만 받는다. 안에 있는 `Field`의 label과 도움말을 이어받는다. 웹에서는 role이 있는 안쪽 input에 `aria-describedby`로 도움말과 오류를 잇고 오류가 있으면 `aria-invalid`를 달며, 네이티브는 `accessibilityHint`에 도움말과 오류를 이어 담는다                                                                                                                                                                                                                                                                                                                                                    |
| 입력     | `Field`                                                                                    | 있음                | `label`, `description`, `error`, `disabled`, `controlPosition`, `labelVariant`(`label` 또는 `body`, 기본 `label`)과 컨트롤 하나를 받는 묶음. `label`은 입력 컨트롤의 이름표 모양이고, `body`는 체크 문장처럼 본문 크기 글을 컨트롤 옆에 둘 때 쓴다. 라벨을 누르면 안의 `Switch`가 켜지고 꺼지며, 안의 `Checkbox`가 체크 상태를 바꾼다. `Checkbox`는 `accessibilityLabel`을 생략하면 `Field` 라벨을 접근 이름으로 쓴다. 도움말과 오류 텍스트에는 고유 id를 붙여 안의 컨트롤이 웹 `aria-describedby`로 가리킨다                                                                                                                                                                                                 |
| 표면     | `Surface`                                                                                  | 있음                | `tone`(canvas, surface, elevated, inverse: `background*` 토큰. `elevated`는 배경색(`backgroundElevated`)이고 그림자는 `elevation`이 따로 정한다. `disabled`는 `stateDisabledSurface`), `border`(none, subtle, default, strong: `border*` 토큰. `disabled`는 `borderDisabled`), `padding`(값은 `space` 토큰 키), `radius` enum(tokens.ts `radius` 키), `corners`(`all`, `left`, `right`, `top`, `bottom`. 기본 `all`이고, 그 밖의 값은 가리킨 쪽 모서리에만 `radius`를 주고 반대쪽은 0이다. 드로어 패널처럼 한쪽만 둥근 면용), `elevation`(tokens.ts `elevations` 키), `ref`(바탕 View로 전달한다). `tone`에는 모달 뒤를 덮는 `scrim`(`overlayScrim`)도 있다. 카드, 패널, 다이얼로그 바탕이 모두 이것          |
| 표면     | `Separator`                                                                                | 있음                | `orientation`(horizontal, vertical), `tone`(subtle, default). 기본적으로 접근성 트리에서 숨김                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 목록     | `ListItem`                                                                                 | 있음                | 목록 행의 모양과 간격을 소유한다. `title`(필수), `description`, `leading`, `trailing`, `density`(`default`, `compact`), `divider`, `selected`, `disabled`, `highlighted`, `itemRole`(`link`, `option`), `variant`(`row`, `option`, `link`, `menuitem`, 테두리와 여백), `radius`(tokens.ts `radius` 키, 기본 0, 모서리의 유일한 출처)를 받고, `style`은 `LayoutStyle`만 받는다. 선택 배경과 테두리는 덮개 레이어로 그려 행 크기를 바꾸지 않는다. `SettingsItem`, `SettingsLinkRow`, `ListboxOption`이 이 위에 있다. `menuitem`은 웹 `role="menuitem"`, 네이티브 `accessibilityRole="menuitem"`을 쓰고, 구분선은 `dividerEdge`(`top`, `bottom`)로 정한다. `ActionMenu` 항목은 `menuitem` 변형으로 이 위에 있다. |
| 상태     | `Badge`                                                                                    | 있음                | 모양은 셋 중 하나만 고른다: `count`(숫자, `max` 기본 9를 넘으면 `9+`, 지름 24), `dot`(`size` 8 또는 12, `ring`은 `backgroundCanvas` 테두리로 바탕과 떼어 놓는다), `label`(짧은 글, `uiLabelS`). `tone`: 2.1 표. `count`와 `dot`은 접근성 트리에서 숨기고 `label`은 읽힌다. 읽지 않음 상태의 알림은 호출부가 따로 준다. 위치는 호출부 View가 정하고 `style`은 `LayoutStyle`만 받는다. 자식 `Text`와 `Icon`의 tone context는 필요해질 때 추가한다                                                                                                                                                                                                                                                               |
| 상태     | `Progress`                                                                                 | 있음                | 단계 막대만 그린다. 퍼센트 막대는 만들지 않는다. `value`(현재 단계), `total`(단계 수), `accessibilityLabel`(필수)만 받고 `style`은 `LayoutStyle`만 받는다. 호출부가 `value`를 1 이상 `total` 이하 정수로 검증한다. 채운 단계는 `actionPrimaryBase`, 남은 단계는 `borderDefault` 토큰으로 그린다. 접근성 트리에서는 progressbar 역할과 현재 값을 읽는다                                                                                                                                                                                                                                                                                                                                                        |
| 상태     | `StateView`                                                                                | 있음, API 닫기 필요 | 빈 상태 전용(`EmptyState`)으로 좁히고 로딩은 `Spinner`/`Skeleton`, 오류는 `Banner`로 나눌지 컴포넌트 작업에서 정한다. `actionStyle` 제거                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 상태     | `Skeleton`                                                                                 | 있음, API 닫기 필요 | 바깥에서 크기를 style로 줄 수 없으므로 모양별 API를 둔다: `text`(줄 수), `circle`(`Avatar` `size` enum), `box`(배치 속성으로 크기). 세부 API는 컴포넌트 작업에서 닫는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 상태     | `LoadingIndicator`                                                                         | 있음                | 이름은 유지. `color` 제거                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 상태     | `Toast`, `Banner`                                                                          | 있음                |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 정체성   | `Avatar`                                                                                   | 있음, API 닫기 필요 | 숫자 `size` 대신 enum(`24`, `28`, `32`, `40`, `48`, `64`, `88`, `96`, `120`, 값은 그대로 둔다). `elevation`은 `none`과 `hero`를 받는다. `hero`의 그림자 `1px 1px 2px rgba(0, 0, 0, 0.25)`는 elevation 토큰에 대응하는 값이 없어서 토큰이 아니라 컴포넌트가 가진다. `style`은 레이아웃만 받는다                                                                                                                                                                                                                                                                                                                                                                                                                |
| 탐색     | `Tabs`(`TabList`, `Tab`)                                                                   | 있음                |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 오버레이 | `ModalOverlay`, `ModalSheet`, `BottomSheetSurface`, `Dropdown`, `Tooltip`, `ListboxOption` | 있음                | 바탕은 `Surface`. `Dropdown`은 앵커 표면(popover) 역할이면 `Popover`로 이름을 바꾸고, 선택 목록 역할이면 `SelectTrigger`나 `ActionMenu`에 흡수한다. 컴포넌트 작업에서 정한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 오버레이 | `DrawerLayout`                                                                             | 있음                | native 드로어(`react-native-drawer-layout`)를 감싼다. 라이브러리 기본 바탕 white와 가림막 rgba(0,0,0,.5)를 `backgroundElevated`, `elevation.overlay`, 오른쪽 모서리 `radius` 16, `overlayScrim`으로 바꾼다. 호출부는 `drawerWidth`와 드로어 동작 props만 넘기고 색과 모양 style은 넘기지 않는다. web 드로어는 `ModalSheetHost` 위에 `Surface tone="scrim"` 가림막과 `Surface corners="right"` 패널을 쓴다                                                                                                                                                                                                                                                                                                     |

값 목록은 컴포넌트 작업에서 정한다.

| 컴포넌트     | 값 목록을 정하는 prop                                                   |
| ------------ | ----------------------------------------------------------------------- |
| `Button`     | `tone`, `size`                                                          |
| `IconButton` | `size`, `tone`, `background`, `border`, `focusRing` (2.1 표에서 고른다) |
| `Avatar`     | `size`, `elevation`                                                     |
| `Icon`       | `size`, `tone`                                                          |
| `Badge`      | `tone`                                                                  |

### 2.1 enum과 토큰 대응

`Surface`

| prop        | 값                                            | 토큰 키                          |
| ----------- | --------------------------------------------- | -------------------------------- |
| `tone`      | `canvas`                                      | `backgroundCanvas`               |
| `tone`      | `surface`                                     | `backgroundSurface`              |
| `tone`      | `elevated`                                    | `backgroundElevated`             |
| `tone`      | `inverse`                                     | `backgroundInverse`              |
| `tone`      | `disabled`                                    | `stateDisabledSurface`           |
| `tone`      | `scrim`                                       | `overlayScrim`                   |
| `border`    | `none`                                        | 색 토큰 없음, `borderWidths` `0` |
| `border`    | `subtle`                                      | `borderSubtle`                   |
| `border`    | `default`                                     | `borderDefault`                  |
| `border`    | `strong`                                      | `borderStrong`                   |
| `border`    | `disabled`                                    | `borderDisabled`                 |
| `corners`   | `all`, `left`, `right`, `top`, `bottom`       | 색 토큰 없음, 둥글릴 모서리 선택 |
| `padding`   | `0`, `4`, `8`, `12`, `16`, `24`, `32`, `48`   | `space` 키 그대로                |
| `radius`    | `0`, `4`, `8`, `12`, `16`, `20`, `24`, `full` | `radius` 키 그대로               |
| `elevation` | `flat`, `raised`, `floating`, `overlay`       | `elevations` 키 그대로           |

`Separator`

| prop   | 값        | 토큰 키         |
| ------ | --------- | --------------- |
| `tone` | `subtle`  | `borderSubtle`  |
| `tone` | `default` | `borderDefault` |

`PressableSurface`의 `radius`는 `Surface`의 `radius`와 같은 `radius` 키를 쓴다.

`Badge`

| prop   | 값        | 토큰 키                                                                                   |
| ------ | --------- | ----------------------------------------------------------------------------------------- |
| `tone` | `primary` | 배경과 테두리 `actionPrimaryBase`, 글자 `actionPrimaryOnBase`                             |
| `tone` | `inverse` | 배경과 테두리 `backgroundInverse`, 글자 `foregroundInverse`                               |
| `tone` | `danger`  | 배경 `feedbackDangerSubtle`, 테두리 `feedbackDangerBorder`, 글자 `feedbackDangerOnSubtle` |

`Icon`의 `size`

| 값                                 | 토큰                  |
| ---------------------------------- | --------------------- |
| `16`, `18`, `20`, `24`, `48`, `64` | `iconSizes` 키 그대로 |

`IconButton`

| prop          | 값                           | 뜻                                                                                                                             |
| ------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `size`        | `32`, `36`, `40`, `44`, `48` | 보이는 원의 지름(px). 생략하면 `32`이며 모든 플랫폼이 같은 값을 쓴다                                                           |
| `touchTarget` | `32`, `36`, `40`, `44`, `48` | 레이아웃이 차지하는 한 변 길이. 생략하면 `size`와 같다. 플랫폼마다 달라지지 않는다                                             |
| `tone`        | `default`                    | 배경 없음. hover와 pressed는 `stateHover`, `statePressed`                                                                      |
| `background`  | `Surface`의 `tone` 값        | 시각 요소 바탕. 생략하면 칠하지 않는다. hover와 pressed는 `stateHover`, `statePressed`                                         |
| `border`      | `Surface`의 `border` 값      | 시각 요소 안쪽에 1px로 그려 크기와 아이콘 위치를 바꾸지 않는다. 생략하거나 `none`이면 그리지 않는다. `Surface`로 감싸지 않는다 |
| `tone`        | `scrim`                      | `fixedBlack` 바탕. hover와 pressed는 흰색 반투명                                                                               |
| `tone`        | `inverse`                    | 사진 위 컨트롤. hover와 pressed는 흰색 반투명, 포커스 링은 흰색 고정                                                           |
| `tone`        | `overlay`                    | `inverse`와 같고, web에서는 아이콘에 그림자(drop-shadow)를 준다                                                                |
| `focusRing`   | `browser`, `outset`, `none`  | web 전용. `inverse`와 `overlay`에서는 무시한다. `outset`과 `none`은 브라우저 기본 outline을 `outline-style: none`으로 끈다     |

### 2.2 패턴 컴포넌트

패턴 컴포넌트는 `apps/app/src/components/ui/`에 있지만 기본 컴포넌트를 조합만 한다. `View`와 배치 속성은 쓸 수 있고, RN 요소와 시각 속성은 직접 쓰지 않는다. 현재 패턴 컴포넌트는 `ConfirmationContent`, `FormOverlay`, `Coachmark`, `MultiSelectCombobox`, `RouteTabList`, `BottomTabBar`, `SidebarNavigation`, `TimestampText`, `ActionMenu`, `ColorPickerPanel`, `ColorWell`, `SearchToolbar`다. `SidebarNavigation`은 별도 패턴 컴포넌트로 남기고, 정적 텍스트만 `Text` 기본 컴포넌트를 쓴다. 값이 애니메이션되는 `Animated` 요소와 아이콘은 정적 기본 컴포넌트로 바꿀 수 없어 그대로 둔다.

## 3. `Text` variant와 tone

`variant`

| variant    | foundations 역할 | `textStyles` 키 |
| ---------- | ---------------- | --------------- |
| `headingM` | `UI/Heading/M`   | `uiHeadingM`    |
| `headingS` | `UI/Heading/S`   | `uiHeadingS`    |
| `copyL`    | `UI/Copy/L`      | `uiCopyL`       |
| `copyM`    | `UI/Copy/M`      | `uiCopyM`       |
| `copyS`    | `UI/Copy/S`      | `uiCopyS`       |
| `labelL`   | `UI/Label/L`     | `uiLabelL`      |
| `labelM`   | `UI/Label/M`     | `uiLabelM`      |
| `labelS`   | `UI/Label/S`     | `uiLabelS`      |
| `contentM` | `Content/M`      | `contentM`      |

`tone` (light/dark 공통 토큰 키)

| tone        | 토큰 키               |
| ----------- | --------------------- |
| `default`   | `foregroundPrimary`   |
| `secondary` | `foregroundSecondary` |
| `muted`     | `foregroundMuted`     |
| `disabled`  | `foregroundDisabled`  |
| `inverse`   | `foregroundInverse`   |
| `danger`    | `feedbackDangerText`  |
| `link`      | `actionLinkBase`      |

`Button`의 `tone="primary"`와 뜻이 겹치지 않도록 기본 글자색은 `default`라고 부른다.

`link` tone은 밑줄을 함께 표시한다.

위험 글자색은 배경에 따라 토큰을 나눈다. 캔버스나 일반 표면 위의 오류 글자와 아이콘은 `feedbackDangerText`(light `#B42318`, dark `#F04438`)를 쓰고, 일반 표면의 입력 필드와 글쓰기 화면의 오류 테두리와 포커스 링도 같은 `feedbackDangerText`를 쓴다. `feedbackDangerBorder`는 `feedbackDangerSubtle` 배경 위의 danger Badge 테두리에만 쓴다. `feedbackDangerSubtle` 배경 위의 글자와 아이콘(Badge, Toast 등)은 `feedbackDangerOnSubtle`을 쓴다. 레거시 별칭 `theme.danger`는 `feedbackDangerText`를 가리킨다.

## 4. 조합 계층

| 계층          | 위치                                                                               | 할 수 있는 것                                                                                               |
| ------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 기본 컴포넌트 | `apps/app/src/components/ui/`                                                      | 토큰 소비, 시각 속성, RN `Text`, `Pressable`, `TextInput`, `Modal`, `Switch`, `ActivityIndicator` 직접 사용 |
| 패턴 컴포넌트 | `apps/app/src/components/ui/`                                                      | 기본 컴포넌트 조합, `View`와 배치 속성                                                                      |
| 기능 컴포넌트 | `apps/app/src/components/<영역>/` (예: `PageHeader`, `SettingsItem`, `PostLayout`) | 기본 컴포넌트 조합, `View`와 배치 속성                                                                      |
| 화면          | `apps/app/src/app/`                                                                | 기능 컴포넌트와 같음                                                                                        |

현재 ESLint 규칙은 `components/ui/` 전체를 기본 컴포넌트로 본다. 패턴 컴포넌트 구분은 아직 lint가 검사하지 않는다.

## 5. 예외

| 대상                                        | 예외                                                |
| ------------------------------------------- | --------------------------------------------------- |
| `PostMediaViewer`, `PostMediaViewerSurface` | 고정 black, white와 강한 overlay. baseline에 남긴다 |

그 밖의 예외는 두지 않는다. 기존 위반은 예외가 아니라 이관 대상이다.

## 6. 관련 문서

| 문서                                   | 내용                           |
| -------------------------------------- | ------------------------------ |
| [foundations.md](./foundations.md)     | 토큰 값과 역할                 |
| [colors.md](./colors.md)               | 색 토큰                        |
| [typography.md](./typography.md)       | 글꼴과 `textStyles`            |
| [accessibility.md](./accessibility.md) | 포커스, 접근성 이름, 상태      |
| [icons.md](./icons.md)                 | 아이콘 정본과 semantic mapping |
