# ADR 0021: Profile Edit Selected Owner Route Boundary

## 상태

Accepted

## 날짜

2026-07-29

## 후속 결정

Account-Profile Membership을 viewer 기준 관계로 조회 결과에 제공하고 Profile 편집 eligibility가 이를 사용하는
계약은 [ADR 0023](./0023-profile-viewer-membership-edit-eligibility.md)이 정의한다. 이 ADR의 selected
Owner를 server-authoritative하게 확인하는 경계, presentation과 production route의 분리, Profile Tag와
Follow Approval Policy의 생명주기 결정은 계속 적용된다.

## 맥락

Profile 편집 UI는 selected Profile을 대상으로 하지만, 현재 클라이언트 session은 selected Profile id만 제공하고, Profile의 Instance 종류는 Local 여부만 알려 준다. 이 정보만으로 Account-Profile Membership Role이 Owner인지
판단할 수 없다. API 연결 전에 실제 protected route를 만들면 직접 URL로 접근한 Member나 권한 없는 사용자가
편집 가능 UI를 볼 수 있고, UI-only 구현이 존재하지 않는 저장 성공을 가장할 위험이 있다.

Profile Tag presentation은 Profile 편집 UI와 함께 먼저 만들 수 있지만 저장·API 연결·공개 표시는 별도의 Profile
Tag 계약과 서버 기반을 기다린다. 이 두 생명주기를 분리하면서도 editor UI를 중복 작성하지 않아야 한다.

## 결정

- 실제 `/profile-edit` 경로는 selected Profile을 행위 주체로 요구하는 요청의 확인 경계의 selected Active/Normal Local Profile과 해당
  Account의 Owner Membership을 서버가 확인해 주는 조회가 준비될 때만 제공한다.
- client는 selected Profile id, Local origin, route 존재나 화면에서 받은 scalar만으로 Owner 권한을 추측하지
  않는다.
- UI 선제작 slice는 경로 없이 외부에서 제어하는 Profile 편집 화면·form과 상태 카탈로그만 제공한다.
  제출 처리가 연결되지 않으면 저장 action을 비활성으로 표현하고 production navigation을 활성화하지 않는다.
- API 연결 slice가 보호된 경로, Owner 확인 조회, 초기값 조회, 제출과 API 연결, Media 선택·업로드,
  성공 navigation과 production 진입점을 함께 소유한다.
- Profile Tag editor presentation은 UI 선제작 slice가 만들고, Profile Tag 연결 slice는 같은 편집 UI를
  재사용해 저장 행동·서버 검증·API 연결과 공개 Profile 표시를 연결한다.
- Follow Approval Policy는 Profile 객체의 정책으로 유지한다. `PROD-531`에서 제어를 `/settings/profile`로
  이전하고 기본 Post Visibility와 함께 항목별 변경 즉시 자동 저장한다. Profile 편집의 중복 제어와 저장을 제거한다.
  Switch는 Follow Approval Policy의 Open/Approval Required 값에 대응하고 정책 변경은 기존 Pending Follow Request를 바꾸지 않는다.

## 이유

화면 구성을 경로와 분리하면 API가 준비되기 전에도 반응형·접근성·상태를 검증할 수 있다. 반대로
권한 조회가 없는 상태에서 경로까지 선제작하면 클라이언트의 추측을 권한 경계로 오해하게 된다. 경로와 실제
저장을 같은 slice에 두면 권한, 초기값, 저장 행동과 navigation이 함께 검증되고, UI 선제작 범위도 저장이나
API 구조로 확장되지 않는다.

Profile Tag editor를 한 번만 만들면 Profile 편집과 Tag 저장 change의 생명주기가 달라도 같은 interaction과
접근성 계약을 재사용할 수 있다.

## 결과

- `PROD-491`은 production 경로, API 조회·저장 연결, Media 선택·업로드와 navigation을 소유하지 않는다.
- `PROD-492`가 완료되기 전에는 Profile 편집 진입점을 production에 노출하지 않는다.
- `PROD-527`은 Profile Tag editor를 재작성하지 않고 연결과 공개 표시를 소유한다.
- `PROD-492`는 Settings 이전 전까지 Profile 편집 draft/save에서 Follow Approval Policy의 초기값 조회와
  정책 값 저장을 함께 소유하며, `PROD-531`은 Settings 진입점 제공 뒤 이 경계를 이전한다.
- `PROD-492`의 production 진입점 책임은 공개 Profile의 Owner 전용 편집 button과 보호된 경로 연결을
  의미한다. route 준비 뒤 shared responsive navigation에 같은 server-authoritative eligibility를 재사용하는
  진입점은 `PROD-660`이 별도 전달하며, client-side Owner 추측이나 새 권한 정책을 추가하지 않는다.
- 향후 modal presentation이 필요하면 form을 재사용할 수 있지만 현재 승인 UX는 shell 안의 전용 route다.

## 근거

- [PROD-490](https://linear.app/byulmaru/issue/PROD-490/local-profile-수정-화면과-저장-흐름을-제공한다)
- [PROD-491](https://linear.app/byulmaru/issue/PROD-491/프로필-수정-페이지-ui를-선제작한다)
- [PROD-492](https://linear.app/byulmaru/issue/PROD-492/프로필-수정-페이지를-api와-media-관계에-연결한다)
- [PROD-527](https://linear.app/byulmaru/issue/PROD-527/프로필-수정공개-화면에-프로필-태그를-연결한다)
- [PROD-531](https://linear.app/byulmaru/issue/PROD-531/local-profile의-팔로우-승인-정책을-설정-화면에서-변경할-수-있게-한다)
- [PROD-660](https://linear.app/byulmaru/issue/PROD-660/프로필-편집-진입점을-반응형-내비게이션에-복원한다)
- [ADR 0019](./0019-selected-profile-authorization-boundary.md)

## 문서 반영

- [Profile 편집 디자인](../../design/profile-edit.md)은 필드·상태·반응형 UI와 전달 경계를 정의한다.
- [Profile Tag 디자인](../../design/profile-tags.md)은 editor presentation과 저장·공개 연결 경계를 정의한다.
