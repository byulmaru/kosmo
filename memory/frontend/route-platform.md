# Frontend: Route And Platform

Read this entire file when working on Expo Router routes, the shared Web/Native shell, or platform-specific UI boundaries.

## Purpose

- `apps/app`의 Expo Router, React Native/React Native Web, React Relay, Storybook 컴포넌트를 구현하거나 리뷰할 때 이 메모를 적용한다.
- `apps/app`은 Android/iOS/Web에서 공유하는 유일한 UI와 route tree를 소유한다. `apps/web`은 Expo web asset, 로그인, GraphQL proxy, ActivityPub을 제공하는 Hono BFF이며 UI를 소유하지 않는다.
- fragment colocation, actor별 Relay cache, universal UI semantics와 상태 카탈로그를 플랫폼 간에 일관되게 유지한다.

## Route And Platform Boundaries

- canonical route는 `apps/app/src/app`의 Expo Router file route로 정의한다. 같은 화면을 web 전용 route tree에 다시 만들지 않는다.
- 공용 화면과 컴포넌트는 Expo Router와 React Native primitive 및 framework 기본 동작으로 공통 UX를 우선한다. 플랫폼별 요구사항부터 전제하지 않는다. 현재 사용자 흐름에서 필요한 상호작용 차이나 플랫폼 API·기능 제약으로 공통 구현이 불가능하다는 구체적 근거가 있을 때만 요구사항과 구현을 분기한다. 기존 구조나 추측성 호환성은 근거가 아니며, `Platform.OS`와 `.web.tsx`/`.native.tsx`는 그 차이에 한정하고 영향받는 플랫폼 동작을 검증한다.
- route component는 URL parameter와 top-level query를 소유한다. loading/error/success를 포함한 entry focus의 복원도 route 경계에서 책임진다. 표시 컴포넌트는 Expo Router parameter나 navigation singleton을 직접 읽지 않고 필요한 callback 또는 fragment ref를 받는다.
- layout이 navigator(`Stack` 등)를 렌더하는 경우 그 navigator를 suspend하거나 조건부로 unmount하지 않는다. Expo Router는 navigator를 layout effect에서 등록하므로 navigator가 내려가면 중첩 stack 상태가 초기화된다. route query와 loading/error 경계는 화면 파일 안쪽에 둔다. 예: `first-profile/_layout.tsx`의 `Stack`은 유지하고 각 step 화면이 `FirstProfileOnboardingStepBoundary`로 query를 감싼다.
- `[profileHandle]/_layout.tsx`는 navigator만 렌더하고, 프로필 query·chrome·missing/blocked 상태는 각 화면의 `ProfileRouteFrame`이 소유한다.
- actor 경계(`RelayActorBoundary`/`withActorRoute`)는 navigator 바깥이 아니라 leaf route 안쪽에 둔다. actor 전환 때 navigator를 remount하면 native back stack이 사라지므로, 현재 actor에 묶인 화면만 key remount한다.
- 뒤로가기·fallback·scroll은 기존 navigation 경계를 재사용한다. callback identity를 기억하는 전역 WeakSet이나 기능별 history/popstate stack을 추가하지 않으며, 별도 history 계약이 승인된 경우에만 예외를 둔다.
- 프로필 route에는 표시용 `relativeHandle`과 lookup용 bare/federated handle을 혼동하지 않는다. URL을 만들 때는 `relativeHandle`, GraphQL lookup/validation에는 정규화한 route parameter를 사용한다.
- BFF는 기존 공개 프로필·게시글 경로(팔로워·팔로잉·reaction 하위 화면 포함)의 HTML 문서 요청에 `Sec-Fetch-Mode: navigate`를 요구하지 않는다. 헤더가 없는 크롤러에도 기존 SPA shell을 제공하며, ActivityPub representation과 알 수 없는 경로·누락된 정적 파일의 오류 응답은 유지한다. Shell의 HTTP 200은 해당 프로필·게시글의 존재나 Google 색인 완료를 보장하지 않으며, 데이터 존재·공개 범위는 기존 API가 판정한다.
- web shell breakpoint는 `apps/app/src/theme/tokens.ts`의 `breakpoints`를 사용하며 컴포넌트마다 같은 숫자를 다시 쓰지 않는다. native shell은 화면 폭과 무관하게 mobile layout을 유지하고 safe area를 기준으로 한다.
- web 링크가 새 탭 열기, 주소 복사, 키보드 활성화 같은 browser 의미를 가져야 하면 Expo Router `Link`를 사용한다. local action은 `Pressable`/`Button`을 사용하고 접근성 role, label, state를 함께 지정한다.
- `Link asChild`는 Web에서 `onClick`, Native에서 `onPress`를 주입한다. `NavigationLink`의 자식 handler·이동 guard는 두 경로에서 모두 실행되어야 한다. 특히 Web `Text`는 `onClick`이 있으면 `onPress`를 건너뛰므로 inline link의 전파 차단을 `onPress`에만 배선하지 않는다. 회귀 검증의 router mock도 이 플랫폼별 이벤트 경로를 유지한다.
