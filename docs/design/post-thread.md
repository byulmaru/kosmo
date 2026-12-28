# Post Detail Thread

Post 상세 thread는 API가 제공한 조상·현재·하위 Post 순서와 직접 관계만 표시하고, 현재 Post를 상세 앵커로 유지한다. 이 문서는 Reply thread의 현재 presentation과 row boundary 소유권을 정의한다.

## Authority

- `PROD-422`: production Reply thread data·route integration
- `PROD-593`: thread row 구분선 정리
- `PROD-866`: canonical PostLayout·connector geometry 정렬
- `PROD-936`: Web 액션바 주변 여백 확대와 실제 consumer 검증
- `docs/design/colors.md`: 저강도 콘텐츠 행 경계의 `border/subtle` semantic token

## 렌더링과 소유권

- 조상과 하위 Reply는 기존 목록 Post와 같은 정보 밀도의 `PostListItem`으로 표시하고, 현재 Post는 기존 상세 `PostLayout`으로 앵커를 만든다.
- `PostThreadLayout`은 전달받은 행, 각 행의 역할, 순서, 직접 관계 connector와 thread row 경계 표현을 소유한다.
- 조회 결과, 관계 정보, 다음 페이지, loading과 오류 상태는 thread를 띄운 화면이 소유한다. `PostThreadLayout`은 전달받지 않은 관계를 추론하거나 숨겨진 Post가 있다고 암시하지 않는다.
- 각 행은 자신의 Profile·Post 이동과 직접 Repost Source 표시를 소유하며, Source가 없으면 표시하지 않는다. thread layout은 Source를 따로 골라 다시 표시하지 않는다.
- 상세 thread는 조상·현재·하위 Reply의 관계를 이미 connector와 행 순서로 제공하므로, 일반 목록용
  `{displayName}님에게 답글` attribution을 어느 행에도 중복 표시하지 않는다. 조상과 하위가 공용
  `PostListItem`을 사용하더라도 상세 thread에서는 이 목록 전용 표시를 명시적으로 끈다.

## 본문과 대화의 로딩 및 재시도

- 상세 화면에 진입하면 현재 Post와 작성 Profile을 함께 조회하고, 조상과 하위 Reply는 별도 요청으로 동시에 조회한다.
  현재 Profile의 캐시에 본문을 표시할 데이터가 있으면 서버 응답을 기다리지 않고 먼저 보여 준다.
- 현재 Post의 존재·접근 권한·삭제 여부와 순수 Repost 이동, 작성자 handle 교정은 본문 조회 결과로 판단한다.
  대화가 늦거나 실패해도 헤더, 현재 Post와 작성 중인 초안을 유지한다. 대화 영역의 다시 시도는 대화만 갱신한다.
- 답글을 작성하면 새 응답이 올 때까지 기존 답글을 계속 보여 준다. 미디어 뷰어에서 작성한 답글도 같은 Post의
  상세 대화에 반영한다. 다음 페이지 조회가 실패해도 이미 표시한 행을 유지하고 이어서 다시 시도한다.
- 재시도는 같은 Profile의 Relay Store를 사용한다. Profile을 전환하면 이전 Profile의 조회 결과와 초안을 재사용하지 않는다.

## 상세 초기 표시 위치 · PROD-1033

- 상세 화면은 알림·목록·직접 URL 등 진입 경로와 관계없이 URL이 지정한 현재 Post를 헤더 아래부터 표시한다. 하위 답글이 없거나 본문이 접혀 타래가 짧아도 같은 위치를 유지한다.
- 조상 Post는 기존 순서로 유지하며 위로 스크롤해 확인할 수 있다. 최신 작성자 handle로 주소를 교정해도 대상 Post의 초기 위치를 유지한다.
- 초기 이미지·레이아웃 변화 후에도 대상 Post가 헤더에 가려지지 않도록 위치를 보정한다. 사용자가 직접 스크롤한 뒤에는 자동 보정을 중단하고, 이후 답글 pagination이 대상 Post로 되돌리지 않는다.
- 조상이 뒤늦게 추가되어도 화면에 보이는 현재 Post의 위치를 유지한다. 입력창에서 공백을 입력하는 동작은 스크롤로 취급하지 않는다.
- 미디어 뷰어의 별도 scroller와 뒤로가기의 기존 위치 복원 계약은 유지한다.

## Row boundary

- current row와 마지막 row 뒤에는 generic thread 구분선을 표시하지 않는다. 그 외 row는 다음 row와의 경계에 구분선을 표시한다.
- 구분선은 semantic `borderSubtle` 색상의 1px 선이며 왼쪽 64px, 오른쪽 8px inset을 사용한다.
- 왼쪽 64px은 connector와 겹치지 않는 thread row boundary inset이다. 현재 `PostLayout`의 Body·Engagement는
  48px Avatar가 있는 Header와 달리 current row의 왼쪽 8px에서 full width로 시작하므로 divider와 본문 시작선을
  일치시키지 않는다.
- `PostLayout` Engagement는 metadata 아래 8px의 Reaction Summary와 그 아래 4px의 bordered Action Bar frame을
  소유한다. Reaction Summary는 border 밖에 두고 Action Bar만 full-width 상·하 1px `borderSubtle`과 Web 상하 12px
  padding 사이에 둔다. Native 기존 8px은 유지한다. Summary가 없으면 metadata 하단부터 Action Bar frame 상단 border까지 8px을 둔다.
  이 border는 current row의 presentation 경계이며 thread connector나 generic row divider를 위한 빈 gutter가 아니다.
- thread 안의 `PostListItem`은 자체 row divider를 끄고 `PostThreadLayout`의 구분선만 사용한다. Home·Profile·Bookmark 등 thread 밖 목록의 기본 divider는 유지한다.
- Home timeline과는 `border/subtle` token과 1px 시각 무게만 공유하며 geometry는 thread 관계 표현에 맞게 독립적으로 유지한다.

## Action Bar 여백 이동 · PROD-1168

- 조상·하위 행의 Action Bar 비버튼 여백은 해당 행의 기존 상세로, 현재 행은 현재 Post의 canonical 상세로 한 번 이동한다. 현재 행의 대상 ID를 다른 행의 액션에 적용하지 않는다.
- 아이콘 사이·slot 비버튼 영역·Action Bar 위쪽 내부 여백을 포함하며, 버튼의 확장 target·숫자·disabled/pending 영역과 메뉴 입력은 제외한다. 기존 행 geometry와 구분선·connector·CW·미디어·본문 링크의 입력은 유지한다.
- Web pointer와 드래그·영역 이탈·스크롤 취소 및 Native 입력 경계는 [Post Action Bar](./post-action-bar.md#action-bar-여백-이동--prod-1168)를 따른다.

## Connector

- connector 표시 범위는 thread를 띄운 화면이 정하되, canonical Center thread는 조상 구간과 마지막 조상→현재
  경계만 표시한다. 현재→첫 하위 Reply와 하위 Reply 사이에는 connector를 그리지 않는다.
- current row는 shell `mobile` presentation에서 왼쪽 16px·오른쪽 12px, `compact`·`full` presentation에서 왼쪽 8px·오른쪽 12px, 상하 16px/4px padding을 사용한다.
  current Before connector는 공용 Post list inset과 48px Avatar 반지름에서 파생한 `mobile` x=40, `compact`·`full` x=32 중심선에 맞추고 전달된 표시 범위의 경계에서 끝난다.
- 조상·하위 목록 row의 connector도 같은 공용 metric을 사용한다. 따라서 Web 390/767과 Native phone·tablet은 list/current 모두 x=40, Web 768 이상은 list/current 모두 x=32를 사용한다.
- 가로 구분선은 connector 오른쪽에서 시작하며 connector와 교차하지 않는다. current row에는 이 generic 구분선을
  추가하지 않고 Action Bar frame의 자체 border와 row 하단 4px padding을 유지한다.

## 검증과 rollout

- Storybook에서 current·마지막 row 뒤 구분선 생략, 나머지 1px `borderSubtle` 구분선과 64px/8px inset, current row의
  `mobile` 16px/12px·`compact`·`full` 8px/12px 좌우 padding, 48px Avatar와 full-width Body·Engagement, metadata→Reaction Summary 8px,
  Reaction Summary→Action Bar frame border 4px, Summary가 없을 때 metadata→border 8px, Action Bar만 감싸는
  상·하 border·Web 12px(Native 기존8px) padding, 조상→현재 connector, descendant connector
  생략, connector 비중첩, thread 내부 중복 border 제거와 thread 밖 기본 divider 유지를 검증한다.
- Reply 대상 attribution이 일반 목록에서는 유지되지만 상세 thread의 조상·현재·하위 모든 행에서는
  표시되지 않는지 검증한다.
- Web Light·Dark 대표 Storybook에서 구분선 x=64, mobile 목록·current connector x=40~42와 compact·full x=32~34를 확인한다.
- Native 표시에서 목록·current connector x=40~42를 확인한다. 실기기 표시와 입력 동작 확인은
  출시 gate에 남긴다.
- 목록 48px Avatar와 기존 Mobile `PostLayout`의 40px Avatar 중심을 모두 x=40에 두고 connector를 같은 축에 맞춘다.
  production Native는 16px+48px/2로 같은 중심축을 만든다.
