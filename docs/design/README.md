# KOSMO 디자인 문서

KOSMO의 UI/시각 디자인, 상호작용 표현, 접근성 결정을 기록하고 공유하는 문서 모음이다. 디자인 관련 코드
변경이나 Figma 작업을 하기 전에 이 문서들을 먼저 확인한다. 제품 도메인 정책·권한·상태 전이·서버 행동의
정본은 `docs/domain`, 승인된 ADR과 Linear 이슈에 있으며, 이 문서 모음은 그 정책을 대신 결정하거나 재정의하지
않는다.

## 문서 목록

- [첫 프로필 온보딩](first-profile-onboarding.md)
- [figma.md](./figma.md) — Figma 파일 구조와 작업 규칙
- [storybook.md](./storybook.md) — Figma 디자인 계약을 Production 공용 UI와 Storybook으로 이관하는 기준
- [coachmark.md](./coachmark.md) — 온보딩 Coachmark의 배치, dismiss, focus와 Storybook 검증 계약
- [accessibility.md](./accessibility.md) — Web·Android·iOS 접근성 목표, target과 검증 기준
- [colors.md](./colors.md) — 컬러 토큰 정책
- [foundations.md](./foundations.md) — typography, spacing, radius, border, elevation, icon, density와 UI 일관성 Inventory
- [icons.md](./icons.md) — Lucide 정본, semantic mapping, Figma handoff와 시각 검토 queue
- [motion.md](./motion.md) — duration, easing, component motion과 OS reduced-motion 대체 규칙
- [logo.md](./logo.md) — 확정 로고 자산, clear space와 플랫폼별 소비처
- [page-header.md](./page-header.md) — 주요 화면 공용 헤더의 variant, 높이와 소유권
- [settings.md](./settings.md) — 인증 설정 화면의 시각 구조, 반응형 배치, 공통 상태 표현과 접근성
- [feedback.md](./feedback.md) — Web 피드백 page의 정보 위계와 후속 popup 재사용 경계
- [typography.md](./typography.md) — 폰트 사용 규칙
- [support-acknowledgement.md](./support-acknowledgement.md) — AI·SW마에스트로 지원 문구와 표시 위치
- [breakpoints.md](./breakpoints.md) — 레이아웃 브레이크포인트 단계와 컨벤션
- [post-action-bar.md](./post-action-bar.md) — Post Action Bar의 28px geometry, 배치, Repost 메뉴와 오류 toast 계약
- [post-media-gallery.md](./post-media-gallery.md) — Post 첨부 이미지 1~4장의 surface, Sensitive·오류·상호작 경계
- [post-media-viewer.md](./post-media-viewer.md) — 선택한 Post 이미지의 modal 탐색, 원문 panel과 Action Bar 배치 계약
- [post-composer.md](./post-composer.md) — 일반 Post·Reply·Quote가 공유하는 Composer와 관계형 modal·fullscreen 계약
- [post-thread.md](./post-thread.md) — Post 상세 thread의 renderer·connector·row boundary 소유권과 geometry
- [post-content-link-preview.md](./post-content-link-preview.md) — 발행된 Post Content의 공용 Link Preview 카드 presentation과 consumer 범위
- [post-content-mentions.md](./post-content-mentions.md) — canonical Mention 표시, 기존 Profile route 이동, fallback과 플랫폼 접근성 계약
- [post-content-hashtags.md](./post-content-hashtags.md) — 본문 Hashtag inline 표시와 PROD-827까지의 비대화형 경계
- [media-upload-errors.md](./media-upload-errors.md) — Post Composer·Profile 편집의 공통 이미지 업로드 오류 분류와 복구 안내
- [reactions.md](./reactions.md) — Reaction Quick·Full Picker, 요약 token toggle과 Reaction People route의 형태·상태·대상 Post 계약
- [profile-edit.md](./profile-edit.md) — Local Profile 편집 화면의 필드, 상태와 route 연결 경계
- [profile-lifecycle.md](./profile-lifecycle.md) — Profile 비활성화·재활성화·영구 삭제 공용 UI와 Storybook 검증 경계
- [profile-hero.md](./profile-hero.md) — 공개 Profile Hero의 header 이미지 비율, 상태와 검증 범위
- [profile-mute-block.md](./profile-mute-block.md) — Profile Mute·Block action, 관리 목록, 제한된 Profile과 Toast 계약
- [profile-tags.md](./profile-tags.md) — Profile Tag 편집·공개 표시의 플랫폼 공통 계약
- [hashtag-related-profiles.md](./hashtag-related-profiles.md) — Hashtag 관련 Profile 목록 탐색의 결과·상태 계약
- [local-timeline.md](./local-timeline.md) — Home·Local 타임라인 탭, route, 상태와 재조회 계약
- [notifications.md](./notifications.md) — 인앱 알림과 Native Push의 공통 정보 표시 경계
- [post-edited.md](./post-edited.md) — Post 목록 카드의 `*` 표시와 상세 `마지막 수정` 줄

- [public-content-onboarding.md](./public-content-onboarding.md) — 공개 방문자 안내의 Web 배치·닫기·접근성

- [first-profile-tag-discovery.md](./first-profile-tag-discovery.md) — 첫 Profile 저장 태그 선택·사람 찾기·팔로우 상태와 진행 표현

## 갱신 규칙

- 디자인 결정이 바뀌면 그 변경을 담는 PR에서 관련 문서도 함께 갱신한다.
- 문서는 결정 이력이 아니라 "현재 유효한 결정"을 담는다. 과거 결정이 궁금하면 git 히스토리를 본다.
- 시점에 따라 달라지는 진행 현황은 최소한으로 적고, 적어야 할 때는 기준 날짜를 명시한다.
