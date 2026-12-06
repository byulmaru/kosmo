# Post Content Mention renderer

`PROD-910`은 `PROD-340`이 저장한 canonical Post Content Mention을 읽어 본문에 표시하고, 조회 가능한 Profile로 이동하는 consumer 계약을 소유한다. 이 문서는 저장·인식 계약을 다시 정의하지 않으며, 현재 Post Content와 같은 revision의 Profile 관계를 renderer에 연결하는 표시 경계를 정한다.

## 입력과 의미

- renderer는 현재 Post Content 본문의 Mention과 같은 revision에서 확인된 Mentioned Profile 관계를 입력으로 받는다. Mention이 가리키는 Profile과 관계로 전달된 Profile이 정확히 같은 Profile일 때만 Mention 이동 대상을 만든다.
- 전달되는 Mentioned Profile은 기존 Profile 조회 조건(Profile이 `ACTIVE`이고 소속 Instance가 `SUSPENDED`가 아님)을 통과한 같은 revision의 Profile뿐이며, 같은 Profile은 한 번만 전달한다. Post 조회 범위와 자격은 Post Content 조회의 기존 정책을 적용하고, 여기서 viewer별 Profile Domain Block 정책을 새로 조합하지 않는다. Profile Block 관계(어느 방향이든)는 이 표시의 조건이 아니므로, 조회 가능한 Profile은 Block 관계여도 `relativeHandle`로 표시하고 조회할 수 없을 때만 `@알 수 없는 사용자`로 표시한다. 본문 안 등장 순서는 본문이 소유하므로, 전달된 Profile 목록의 나열 순서를 표시 순서로 쓰지 않는다.
- renderer는 ActivityPub `tag`, actor URI, 본문 anchor를 다시 해석하지 않는다. Mention 대상을 찾으려고 원격 조회를 하거나 표시 문자열·handle 문자열을 비교하지도 않는다.
- 본문의 Mention은 가리키는 Profile과, 저장 시점에 이미 확인된 Profile의 `relativeHandle` snapshot을 함께 가질 수 있다. 이 snapshot은 본문을 텍스트로 옮길 때만 쓰고, Mention 대상을 고르는 데 쓰지 않는다. 서로 다른 Profile을 가리키는 Mention은 각각의 Profile로 구분하고, 표시 문자열·handle 문자열로 대상을 합치거나 고르지 않는다.
- 본문에 renderer가 모르는 요소가 있으면 그 요소와 그 안의 내용을 표시하지 않고, 아는 형제 요소의 순서와 표시를 유지한다. 이때 링크와 Mention은 그대로 표시한다. Content Warning, 알려진 Media와 Sensitive Media 상태는 이 생략으로 바뀌지 않는다.
- 일반 링크는 기존 link 의미를 유지한다. `PROD-340`에서 대상을 확인하지 못한 Mention, 형식이 어긋난 Mention과 대상이 일치하지 않는 Mention은 저장된 안전한 링크 또는 텍스트로 표시하고 Profile 이동을 붙이지 않는다.

## Profile 이동

- 관계된 Profile이 기존 Profile 조회 조건을 통과하고 현재 Post 조회 정책으로 노출되면 그 Profile의 `relativeHandle`을 inline 이동 link로 표시한다. 이동 대상은 앱이 이미 사용하는 KOSMO 내부 Profile 화면(`/${relativeHandle}`)이다.
- 본문의 Mention과 전달된 Profile을 나열 순서로 짝지어 맞추지 않는다. 같은 Profile로 정확히 확인되지 않으면 Profile 이동 대상을 만들지 않는다.
- 활성 Mention link는 [Profile identity](./typography.md#profile-identity)의 기존 text-link 의미·타이포그래피 강조 계약과 일반 link 의미를 재사용해 본문 일반 link와 구분한다. 새 색상·타이포그래피 token이나 tooltip은 추가하지 않는다. accessible name에는 visible `relativeHandle`과 target Profile의 `displayName`을 포함한다.
- 새로운 Mention 전용 화면, 외부 actor URL로의 직접 이동 또는 원격 Profile redirect를 만들지 않는다. Post 조회 범위와 자격은 기존 조회 결과를 그대로 사용하며, viewer별 Profile Domain Block 정책은 이 표시 계약에서 새로 완성하지 않는다. Mention 관계가 viewer의 접근 범위를 넓히지 않는다.
- 확인된 Mention은 그 Profile의 `relativeHandle`을 표시하고 기존 Profile 화면(`/${relativeHandle}`)으로 이동한다. Profile이 전달되지 않아 이용할 수 없거나 삭제된 경우에는 저장된 handle snapshot이 있어도 `@알 수 없는 사용자`를 표시하고 Profile 이동 없이 비활성 상태로 둔다. 다른 대체 문구를 만들거나 actor URI·외부 URL로 우회하지 않으며, 비활성 상태는 클릭, keyboard focus와 이동 대상을 제공하지 않는 텍스트로 수렴한다.
- 같은 Post에서 Mention이 여러 번 등장하면 본문 순서를 유지하고 확인된 Profile의 `relativeHandle`을 각각 표시한다. 같은 Profile을 가리킨다는 이유로 여러 등장을 하나로 합쳐 표시하지 않는다.
- 비대화형 본문에서는 확인된 Profile의 `relativeHandle`을 이동 대상이 없는 일반 텍스트로 표시한다.

## Web·Native 접근성

- 표시 중인 본문 텍스트는 각 플랫폼의 표준 방식으로 범위를 선택하고 복사할 수 있다. 본문 탭의 게시글 이동, inline link·Mention의 기존 대상 이동, Content Warning으로 가린 본문 처리는 유지한다.
- Mention은 본문 안의 inline link 또는 텍스트로 표시한다. 본문을 눌렀을 때의 기존 부모 Post 이동은 유지한다. 활성 Mention link를 누르면 부모 Post 이동이 함께 일어나지 않게 하며, Mention을 독립 icon button으로 바꾸지 않는다.
- Web link는 keyboard로 도달·실행할 수 있고 link role, visible `relativeHandle`·target Profile `displayName`을 식별하는 accessible name과 `focus-visible`을 제공한다. link가 아닌 fallback text는 tab 순서에 들어가지 않는다.
- Native의 Post Content Mention은 이 표시에 한정해 inline text-link로 표시한다. 활성 link는 link role, visible `relativeHandle`과 target Profile `displayName`을 식별하는 accessible name, 기존 Profile 화면 이동과 부모 Post 이동 차단을 유지하지만 독립적인 minimum touch target이나 별도 focus boundary를 약속하지 않는다. 다른 대화형 control의 공통 접근성 기준은 변경하지 않는다.
- 긴 handle·본문은 Native와 Web의 기존 inline text layout에서 본문 폭 안에 줄바꿈하며 target identity를 잃지 않는다. Light·Dark 모두 기존 semantic link/text token과 focus indicator를 사용하고, 색상만으로 Mention 여부나 Profile availability를 전달하지 않는다.

## 검증 경계

- 타임라인 본문과 결합한 Web interaction 검증은 멘션 클릭·Enter 실행이 대상 Profile로만 이동하고 부모 본문 이동을 실행하지 않는지 확인한다. 일반 본문과 비활성 fallback 클릭은 기존 게시글 상세 이동을 유지한다.
- 자동 또는 Storybook 검증은 확인된 Mention, 반복 Mention, 서로 다른 Profile, 일반 link, 대상을 확인하지 못한 fallback, 이용할 수 없거나 삭제된 Profile, 긴 handle, Light·Dark와 link·비link focus 상태를 확인한다. Mention 표시 검증은 `relativeHandle` 표시, Profile 화면 이동, 부모 Post 이동 차단, 이용할 수 없는 Profile의 fallback, 비대화형 표시와 inline link의 role·accessible name을 확인한다. 본문 전체 표시 검증은 Profile 확인의 정확성, 본문 등장 순서, fallback 결과와 inline 표현, 줄 수 제한 전달을 확인한다.
- 조회 검증은 현재 revision의 Mention과 Profile 관계가 함께 조회되고 기존 Profile 조회 조건과 Post 조회 범위·자격이 유지되는지 확인한다. viewer별 Profile Domain Block 정책을 이 change의 완료 증거로 주장하지 않으며, 과거 revision이나 관계가 없는 fallback에서 Profile 이동을 만들지 않는다.
- Web runtime에서는 keyboard 이동, screen reader name·role, focus indicator와 reflow를 확인한다. Native inline Mention의 표시된 role·이름·이동 대상은 표시 동작의 증거일 뿐 실제 touch target, focus boundary, VoiceOver·TalkBack focus·announcement runtime 완료를 의미하지 않는다. 이 inline 예외는 다른 대화형 control의 공통 접근성 기준을 대체하지 않는다.
- 구 reader 2.x의 본문·Media·Content Warning 호환성 gate는 별도 후속 검증으로 미뤄 둔 상태다. 이 미뤄 둔 증거를 `PROD-910` 표시 구현·통합의 완료 증거로 주장하지 않는다.

## 제외 범위

- ActivityPub tag 인식, Profile 확보와 Mention 관계 저장
- local compose, outbound federation, audience·DIRECT visibility와 Notification/FCM
- remote `Update(Note)`로 Remote Post 내용을 갱신하는 규칙은 [ADR 0034](../domain/decisions/0034-remote-post-content-edit-update-note.md)가 정의한다. 이 문서의 표시 규칙은 갱신된 revision에도 그대로 적용한다.
- 일반 link preview와 OG metadata
