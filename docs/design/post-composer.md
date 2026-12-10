# Post Composer

Post Composer는 일반 Post, Reply와 Quote가 공유하는 Local Post 작성 UI다. 세 mode는 같은
입력·검증·제출·Media·오류·draft lifecycle을 사용하며, surface는 mode에 맞는 관계 맥락 표시와
open/close lifecycle만 추가한다. Reply 또는 Quote 전용 Composer를 별도 계약이나 구현으로 만들지 않는다.

## 기준 source와 범위

- Web modal의 시각적 출발점은 Figma `KOSMO` 파일의
  [`ComposeModal (ComposeWidget 600w)` node 993:4057](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=993-4057)다.
- 좁은 화면은 별도 Mobile ReplyComposer를 조립하지 않고
  [`__MobileFullscreenComposerShell` node 5284:38074](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=5284-38074)을
  재사용한다. Figma Target은 [`Focused · Keyboard 6665:56053`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6665-56053),
  [`Context · Initial anchor 6665:56250`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6665-56250)와
  [`Parent revealed on upward scroll 7392:27994`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=7392-27994)이다.
  Dark inheritance는 같은 reveal 조립을 재사용한 [`5884:14891`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=5884-14891)로 확인한다.
- 일반 Post Composer가 지원하는 Plain Text 본문, Content Warning, Visibility, 글자 수, Media
  선택·업로드·미리보기·제거·재시도, Alt Text, Sensitive Media와 이미지별 AI 학습 방지 선택, validation,
  pending과 오류 상태를 그대로 재사용한다.
- Local Post·Reply·Quote의 Hashtag는 기존 본문에 직접 입력한다. 별도 Hashtag 입력·선택·자동완성 UI를 두지 않는다.
  Hashtag marker와 이름은 기존 본문 글자 수에 포함하며, 인식되지 않는 긴 text도 잘라내거나 게시를 막지 않는다.
- 일반 Post, Reply와 Quote는 같은 Plain Text editor에서 token boundary의 `@` 뒤에 한 글자 이상 입력했을
  때 Profile 제안을 표시한다. `@`만 입력하면 검색어를 입력하라는 짧은 안내를 표시하고 Profile 전체 목록은 열지
  않는다. 제안은 현재 작성 Profile을 기준으로 검색하며, 제안 조회 중에는 원격 Profile을 새로 조회하지
  않는다. 조회 중·실패·결과 없음은 같은 제안 영역에서 안내하고, 조회 중·실패 문구는 보조 기술에 공손한 live
  update로 전달한다. 실패 시 다시 시도할 수 있다. 제안을 선택하면 해당 입력을 Profile의 표시 handle과 공백으로
  바꾸고, 선택한 Profile과의 연결을 해당 mention occurrence에 보존한다.
- 직접 입력한 `@handle`과 `@handle@domain`도 게시할 때 저장된 적격 Profile과 일치하면 Mention으로 저장한다.
  Bare handle과 configured Local domain은 configured Local Instance에서, qualified remote handle은 이미 저장된
  ActivityPub Profile에서 확인한다. 새 remote Profile을 조회 중 만들지 않는다. 알 수 없거나 차단·비활성 등
  이용할 수 없는 대상의 token은 일반 본문 text로 남는다.
- mention token을 편집하면 그 occurrence의 선택 연결은 해제하지만, 게시할 때 현재 본문을 다시 확인하므로
  편집된 token이 다른 적격 Profile과 일치하면 Mention으로 저장한다. 앞뒤 문장만 편집하면 해당 선택 연결은
  유지한다. 같은 Profile을 여러 번 선택한 경우 각 occurrence를 독립적으로 편집할 수 있다. 선택한 Profile을
  게시 시 이용할 수 없거나 본문 handle과 선택한 Profile이 일치하지 않으면 게시 전체가 실패한다. Mention은
  본문에 실제 작성한 문자열을 Unicode code point 기준으로 세는 기존 500자 합산에 별도 길이를 더하지 않는다.
- 새 Reply 본문에는 direct Parent 작성자와 원글에서 멘션한 사람들을 미리 적는다. 현재 작성 Profile은
  제외하고 같은 Profile은 한 번만 넣는다. 사용자는 문구를 수정하거나 지울 수 있고, 이 기본 문구는 Mention 검색 UI가
  꺼져 있어도 제공하며 Profile을 새로 조회하지 않는다. 일반 Post와 Quote 본문은 기존처럼 비어 있다.
- Parent가 일반 Post, Reply 또는 Quote이면 화면에 표시되는 direct Parent의 자체 Content와 Source preview를
  보여준다. Action Bar와 Post menu는 Parent 맥락 안에 중복 표시하지 않는다.

## surface별 진입

다음은 Figma Target의 surface 계약이며 현재 runtime 완료 상태를 뜻하지 않는다.

- Web `≥ compact` 목록 surface에서는 Reply action이 중앙 modal dialog를 연다.
- Compact Web Post 상세와 PostMediaViewer thread rail은 Composer를 인라인으로 펼치지 않고 같은 Reply modal을
  연다. Viewer rail의 현재 Post Reply는 Viewer를 먼저 닫은 뒤 다음 frame에 배경 Post surface의 modal을 열며
  현재 Viewer 위에 modal을 중첩하지 않는다. 기본 route frame과 Viewer frame은 closed thread만 표시하고
  Composer-open을 별도 frame으로 중복 만들지 않는다.
- Web `≥ compact`의 Post 상세도 목록과 같은 Reply modal을 연다. 일반 Post Composer의 Full Web right rail은
  유지하며, Reply/Quote surface만 modal로 분리한다.
- Web `< compact`와 Android/iOS의 목록·상세 surface는 같은 공용 전체 화면 작성기를 사용한다.
  Reply Parent는 공개 범위 행 위에, Quote Source는 본문 아래에 표시한다.
- 전체 화면 작성기에서 첨부 이미지는 본문 바로 아래에 이어지고, 본문과 이미지가 하나의 중앙 영역에서
  함께 스크롤한다. 짧은 본문과 이미지 사이를 남는 화면 높이로 늘리지 않으며 작성 도구 footer는 고정한다.
- Reply 연결선은 Parent Avatar 아래에서 `4px` 띄워 시작하고 공개 범위 행의 위 border까지 이어진다.
- Focused/Keyboard는 입력과 keyboard를 우선하고 `@kosmo님에게 답글` 같은 최소 맥락을 표시한다.
- 비키보드 Initial anchor에서도 direct Parent는 작성 영역 아래로 내려오지 않으며 기본
  viewport에 표시하지 않는다.
  사용자가 위로 스크롤했을 때만 공개 범위 행 위에 기존 `PostListItem` 기반의 비대화형 Parent가 나타난다.
  Parent Action Bar와 Post menu는 숨기고, Avatar 아래 thread line을 공개 범위 행의 위 border까지 연결해 답글
  대상임을 표시한다. Figma reveal consumer의 Parent와 line은 각각 [`7392:28076`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=7392-28076),
  [`7392:28091`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=7392-28091)이다.
  Parent의 목록용 하단 divider는 끄고, 공개 범위 행의 위 border만 Parent와 Composer의 경계로 유지한다.
  본문 입력으로 focus를 옮기면 작성 영역으로 돌아오고, 원문 확인은 같은 중앙 영역을 위로 스크롤한다.
  keyboard 전환, safe area와 focus 이동은 각 플랫폼 runtime에서 검증하며 Figma 정적 consumer나 Web
  자동화만으로 Native 검증 완료를 주장하지 않는다.
- 어느 surface에서도 Reply 전용 제출 경로, 별도 입력 상태 또는 Post 종류를 만들지 않는다.

## Local Post 제출과 요청 상태

- 모든 Local Post·Reply·Quote 제출은 같은 게시 경로를 쓰고, 클라이언트가 요청 ID를 만들지 않는다. 수정 mode 제출은 `editPost` mutation을 사용하며 [수정 Composer](#수정-composer) 규칙을 따른다. 서버는 바로 게시가 끝나면 실제 Post를, Media 처리가 더 필요하면 접수된 게시 요청을 결과로 준다. 어느 쪽인지는 서버가 정하며 클라이언트의 Media 상태 판단으로 바꾸지 않는다. 실제 Post와 접수된 요청 중 하나가 확인되면 Composer를 닫고 초안을 비운다. 둘 다 없으면 초안을 보존하고 일반 오류를 표시한다. 오류 뒤 수동 재제출은 이전 요청을 재생하지 않는 새 제출이며, 응답이 유실돼도 기존 요청을 확인하거나 재생하지 않는다. 바로 게시된 Post를 `PUBLISHED` 게시 요청처럼 꾸며 보이지 않는다. 실제 Post 구조와 권한은 [Post 객체](../domain/objects/post.md)를 따른다.
- Native 원글·답글·인용은 실제 게시 성공 후 Composer가 완전히 닫히면 시스템 평점 요청을 시도한다. 요청 간격은 기기별 최소 120일이며 표시 여부는 OS가 결정한다. 게시 요청 접수, 취소와 Web 게시에서는 요청하지 않는다.
- 접수된 요청의 제출 내용은 UI에 공개하지 않고 Composer에 복구하지 않는다. 서버 요청 상태는 `QUEUED`, `PROCESSING`, `PUBLISHING`, `CONFIRMING`, `FAILED`, `CANCELLED`, `PUBLISHED` 중 하나이며, 상태 백분율이나 남은 시간은 계산하지 않는다.
- 제출 초안을 로컬에 영구 저장하거나 새 전역 게시글 이력을 만들지 않는다.
- Home에는 현재 선택한 작성 Profile의 실제 표시 조건을 충족하는 게시 요청 중 처리 중이거나 실패한 카드만 표시하며, 카드 배치는 [Local Timeline](./local-timeline.md)을 따른다. `QUEUED`·`PROCESSING`·`PUBLISHING`·`CONFIRMING`·`FAILED`를 표시한다. 게시 완료(`PUBLISHED`)·취소(`CANCELLED`)된 요청은 Home 카드에서 사라지고, 실제 Post 표시는 기존 권한·목록 정책을 따른다. 표시할 카드가 없으면 영역을 표시하지 않는다. 빈 상태·로딩·오류 안내, 영역 제목, 테두리, 이력·전체 보기 링크, 전용 게시 요청 화면·사이드바 메뉴·대체 경로는 두지 않는다. 요청 카드는 실제 Post나 Post Action Bar처럼 보이거나 동작하지 않는다. 요청 카드는 작성자 본인 전용 요약이므로 Content Warning이 있어도 본문 발췌와 민감하지 않은 Media 썸네일을 표시한다. Sensitive Media 썸네일은 생략한다. 게시된 Post의 Content Warning 가림과 공용 reveal 동작은 그대로 유지한다.
- 처리 중 Media에 사용할 URL이 없으면 해당 Media metadata의 ThumbHash를 작은 미리보기로 사용한다. URL이 있으면 이를 우선하며, Sensitive Media 썸네일은 생략한다.
- `QUEUED`·`PROCESSING` 요청의 `취소`는 먼저 확인 알림을 표시한다. `게시 취소`로 확정한 경우에만 취소를 요청하며, `계속 기다리기`를 선택하거나 알림을 닫으면 요청을 유지하고 상태 조회를 계속한다. 서버가 `CANCELLED`로 확인한 뒤 취소 완료로 처리한다. `PUBLISHING`과 `CONFIRMING`은 취소할 수 없다. `CANCELLED` 요청은 Account 소유 데이터에 기존 보존 정책으로 남지만 Home에는 표시하지 않는다. `FAILED`는 Post나 Tombstone이 아닌 종료된 요청 상태로 게시 요청 보존 기간에만 남는다. `FAILED` 카드의 `새 글 작성`은 현재 선택한 Profile의 일반 Post Composer를 연다. 요청의 본문·Content Warning·Media·Mention·Reply·Quote 관계·작성 Profile·기본값은 복사하지 않는다. 기존 일반 Composer draft는 기존 정책을 따르며, 로컬 draft가 없을 때만 새 입력이 비어 있다.
- `PUBLISHED`는 Post가 저장됐음을 뜻한다. 후속 게시 작업의 완료를 뜻하지 않으며, 이 상태가 되어도 Post 상세로 자동 이동하지 않는다. 실제 publish 시점에 작성 Profile 권한을 다시 확인한다.

## Web 관계형 Composer modal

### geometry와 scroll

- modal 너비는 `600px`이고 높이는 Parent, editor, Content Warning, media 내용에 맞춰
  자동으로 늘고 줄어든다.
- Web `≥ compact` modal의 최대 높이는 일반 Post Overlay와 동일하게 viewport 상·하 `48px` 여백을
  제외한 `calc(100dvh - 96px)`이다. Android/iOS modal은 기존 `min(720px, 85dvh)`를 유지한다.
- Web `≥ compact` Reply·Quote modal은 일반 Post Overlay와 같은 viewport 상단 `48px`에서 시작해 아래로
  확장한다. Web `< compact` fullscreen과 Android/iOS modal의 기존 정렬은 유지한다.
- header·공개 범위 행·footer는 modal 안에 고정하고, 제한 높이를 넘는 Parent와 editor만 하나의 중앙 scroll
  영역에서 함께 스크롤한다. Parent만 별도 스크롤하는 nested scroll은 만들지 않는다.
- card surface, semantic `border`, `radius/lg` 16px과 기존 modal backdrop을 사용한다. 배경 document는 modal이
  열린 동안 스크롤되지 않는다.

### header

- 일반·Reply·Quote 구분 없이 중앙에 `글쓰기` 제목을 표시한다.
- 우측에는 텍스트가 아닌 `X` 아이콘 닫기 버튼을 둔다. accessible name은 `닫기`다.
- 닫기 버튼의 visual box와 interactive target은 과거의 고정 44x44 가정을 복사하지 않는다. Web·Native별
  최신 승인 접근성 지침을 확인한 뒤 해당 surface의 target을 정한다.

### Parent와 thread 맥락

- Reply Parent 영역은 작성자 Avatar, 표시 이름, handle, 작성 시각과 전체 본문을
  editor 앞에 보여준다.
- Quote Source preview는 본문 아래, Media 앞에 표시한다. 일반 본문과 같은 background를
  사용하고 semantic border만으로 경계를 구분한다. 구분용 별도 tonal surface는 사용하지 않는다.
- Reply Parent는 화면에 표시되는 direct Parent만 표시하고, 조상 thread 전체를 modal 안에서 다시 펼치지
  않는다.
- Parent 본문은 줄 수로 생략하지 않는다. 제한 높이를 넘을 때 중앙 영역의 단일 scroll로 접근한다.
- Parent에 Content Warning이 있으면 warning과 공용 reveal control을 표시한다. Parent 본문과 Media는 해당
  Post identity의 공용 reveal 상태를 따르며, 이 control은 작성 상태나 route를 변경하지 않는다.
- Parent Avatar 아래의 thread connector는 양쪽 Avatar에서 각각 `4px` 띄워 기존 Reply 표시 구조와 같은
  대화 관계를 표현한다.
- Parent 영역은 작성 맥락 확인을 위한 비대화형 presentation이다. 작성자·Source·본문을 활성화해 modal 작성
  상태를 잃는 route 이동을 만들지 않는다.
- 일반 첨부 이미지는 Parent 맥락에 표시하되, Sensitive Media는 Content Warning reveal과 독립된 가림
  placeholder를 유지한다. Sensitive 공개와 이미지 오류 재시도처럼 상태를 바꾸는 Media control은 Parent
  영역에 노출하지 않는다.

### editor와 고정 footer

- 중앙 작성 영역의 첫 행에는 원본 작성 Profile 정보만 표시한다. Profile 정보는
  정적 표시이며 switcher나 action이 아니다. Web TextArea의
  브라우저 기본 사각 outline과 중첩 editor border는 표시하지 않는다. modal/card surface의 semantic border는
  유지하고 입력 위치는 caret·selection으로 표시한다. placeholder는 일반 Post, Reply, Quote 모두 `무슨 일이 일어나고 있나요?`를
  사용한다.
- editor는 기존 Composer의 nullable Plain Text Content Warning 입력을 함께 제공한다. surface가 새 Parent
  문맥으로 초기화될 때 direct Parent에 Content Warning이 있으면 그 값을 Reply Content Warning의 초기값으로
  한 번 복사하고, 없으면 빈 초기값을 사용한다. 복사 뒤에는 Parent와 연결된 값으로 취급하지 않으며 사용자는
  자유롭게 수정하거나 완전히 제거할 수 있다.
- 제목·control label·button에는 공용 UI typography를, Parent·입력 본문에는 공용 body typography를 사용한다.
  modal 전용 raw font size나 font family를 만들지 않는다.
- 기존 Composer의 본문 아래 content 위치를 Quote Source preview와 Media가 공유한다. 순서는
  `본문 → Quote Source → Media`다. 선택한 이미지의 미리보기, 업로드 상태,
  제거·재시도, nullable Alt Text, Sensitive Media와 이미지별 AI 학습 방지 control이 늘어나면 Parent와 editor가
  공유하는 중앙 영역에서 함께 스크롤하고 고정 footer를 밀어내지 않는다.
- 기존 `post-composer-nightshade` feature flag는 모든 사용자에게 기본 활성화한다. flag가 켜진 경우 Web에서
  `AI 학습 방지 필터(베타)` tool tab, 모바일에서 같은 이름의 tool button과 tool content를 제공하며, flag가 꺼져 있거나
  평가되지 않았으면 이를 숨긴다. 수정 Composer에서는 flag와 관계없이 필터 control을 숨기며, 새로 추가한 이미지에도 필터를 적용하지 않는다. 선택한 이미지마다 `AI 학습 방지 필터 적용` Switch를 따로 두고 기본값은 off다. Switch label 아래에는
  `실험적인 기능이며 예고 없이 변경될 수 있습니다. 이미지 처리는 10~30분이 소요되며 작업 대기열 상황에 따라 더 오래 지연될 수 있습니다.`를 표시하고 첫 문장 뒤에 줄바꿈을 둔다. 선택 상태는 이미지 선택, editor 닫기와 Composer-local 작성
  Profile 전환을 거쳐 draft에 유지한다. Switch의 accessible name은 `첨부 이미지 N AI 학습 방지 필터 적용`이다.
  처리 결과 미리보기는 제공하지 않는다. 처리 동작과 결과 보장은
  [Media 객체](../domain/objects/media.md)를 따른다.
- 선택한 새 이미지의 `이용조건` tool에는 접근성 이름이 `라이센스 설정`인 Switch를 기본 off로 표시한다. 켜면 처음에는 모든 항목이
  `사용 금지`인 이용조건을 적용하고, 시각 label이 `개인`, `비상업`, `상업`인 행과
  `사용 금지`, `무수정 사용`, `수정 가능` 열로 된 compact matrix를 표시한다. 열 제목은 한 번씩만 표시하며 각 셀은
  icon-only control이고 최소 48px 입력 target을 제공한다. 각 행은 canonical RadioGroup이며 시각 label과 구분해 accessible name은
  각각 `개인적 이용`, `비상업적 이용`, `상업적 이용`으로 유지한다. 각 그룹은 직접 세 개의 RadioOption을 가진다. 허용 범위는
  `개인적 이용 ≥ 비상업적 이용 ≥ 상업적 이용`으로 유지하고,
  이 조건을 깨는 선택지는 disabled 상태로 표시한다. Switch 아래 info 영역에 info icon과 함께
  `저작권을 보유한 이미지에만 설정하세요.`를 표시한다. Switch를 끄면 matrix와 현재 선택에 해당하는 v1
  `이용조건 보기` link를 숨기고 제출 rights를 비운다. 다시 켜면 모두 `사용 금지`로 초기화한다. 선택은 이미지별로
  독립적이며 ALT·AI 학습 방지 선택과 함께 이미지 전환·업로드 재시도 뒤에도 유지한다. 이용조건은 Media의 최초 공개 처리에서
  확정하며, 이후 재사용해도 바꾸지 않는다. 각 Media의 출처 표시는 표시명과 공개 Profile URL로 고정하며, 별도 입력 dialog와
  필수 원본 Post link는 두지 않는다. 기존 READY Media의 이용조건은 수정하지 않는다.
- Visibility control은 중앙 scroll 영역과 footer 사이의 고정된 전체 폭 행에 둔다. 모바일과 같이
  `공개 범위` label은 좌측, 현재 값과 펼침 아이콘은 우측에 표시하며 행의 위·아래 경계로 구분한다.
- footer는 modal 바닥에 고정한다. 좌측에는 기존 작성 도구를, 우측에는 남은 글자 수와 공용 `게시` primary
  button을 이 순서로 둔다.
- 남은 글자 수는 trim·normalize한 Content Warning과 본문 Plain Text의 Unicode code point 수 합계를 500에서 차감해 항상 표시하며
  초과 시 semantic danger 상태로 표시한다.
- trim한 본문과 업로드를 완료한 Media가 모두 없거나, Content Warning과 본문 Plain Text의 Unicode code point 합계가 500자를
  초과하거나, Media가 업로드 중·실패 상태이거나, Reply 제출 중이면 `게시`를 disabled로 표시한다.
  Content Warning만으로는 contentful Reply가 되지 않지만, 본문이 없어도 Ready Media가 하나 이상 있으면
  Media-only Reply를 제출할 수 있다.
- 접수 전 raw Media 업로드 실패는 공용 Danger Toast로 상세 원인을 한 번 알리고, 현재 preview와 Parent 맥락을 유지한 채
  같은 위치에 `업로드 실패` 상태와 재시도·제거 action을 남긴다. 상세 문구를 inline으로 중복하지 않는다.
- Media의 AI 학습 방지 선택은 raw-byte 업로드가 끝난 뒤에도 접수 전까지 바꿀 수 있으며, 최종 선택을 제출 내용에
  담는다. 접수 뒤에는 제출 내용을 바꿀 수 없다. 처리 상태와 오류는 게시 요청 상태로 표시하며, 이를 Composer 안의 업로드
  재시도나 제거 상태로 되돌리지 않는다. 처리 정책은 [Media 객체](../domain/objects/media.md)를 따른다.
- 접수 대기 중에는 button에 spinner와 `게시 중` 상태를 표시하고 본문·Content Warning·Visibility와 닫기를 잠근다.
- 서버 오류와 통신 오류는 기존 일반 오류 표현을 사용하고, 작성 내용을 보존한 채 Composer 입력을 다시 활성화한다. 사용자가 수동 재제출하면 서버가 새로 접수하는 별도 요청이 된다. 접수 뒤 실패한 요청은 `Local Post 제출과 요청 상태`의 `새 글 작성` 정책을 따른다.
- Quote는 같은 작성 시도로 재시도하며, 비동기 미디어 처리 중에도 기존 요청에 합류한다. 다른 입력은 거절하고 최초 접수된 시도는 긴 미디어 처리 중에도 유지한다. 결과 미확인 시 draft와 identity를 유지하며, 성공·접수 확인 또는 명시적 폐기 뒤에만 다음 draft가 새 identity를 만든다. 시도 만료·입력 불일치는 새 Quote 작성이 필요함을 안내한다.

## 수정 Composer

- 수정 mode는 Post More menu의 `수정`에서 연다. `수정` 항목은 모든 작성자에게 표시한다. 제목은 `게시글 수정`이며 Web modal과 fullscreen이 같은 규칙을 따른다.
- 본문, Content Warning, Sensitive Media 표시와 기존 Media를 기존 Post 값으로 미리 채운다. 본문은 저장된 텍스트를 그대로 채우며, 본문에 입력된 Mention handle도 그대로 둔다. 저장할 때 서버가 입력된 handle을 다시 해석한다.
- 공개 범위 선택과 Profile switcher는 표시하지 않는다.
- 수정 Composer에서 기존 Post의 Media는 썸네일로 보여 주며 개별 제거할 수 있다. 기존 Media의 편집 진입은 민감도 편집을 연다.
  Sensitive Media는 게시물 전체에 적용되는 값이므로 민감도 편집에서 바꾼다. 기존 Media의 Alt Text와 이용조건은 저장된 값을
  읽기 전용으로만 보여 주며, 두 값을 바꾸는 control은 제공하지 않는다. 이용조건을 설정하지 않은 이미지는 `이용조건을 설정하지 않았어요.`를 보여 준다. 각 tool에는 `이미 올린 이미지의 대체 텍스트 수정은 곧 지원할 예정이에요.`와 `이미 올린 이미지의 이용조건 수정은 곧 지원할 예정이에요.` 안내를 함께 보여 주며, 이 안내는 후속 #1656에서 수정 기능이 생기면 바뀐다. Media 순서는 썸네일을 길게 누른 뒤 가로로 끌어서 바꾼다(네이티브는 터치, 웹은 마우스). 끌기 없이도 바꿀 수 있도록 미디어 편집기에 `이미지 순서` 설명 아래 선택한 이미지를 옮기는 `앞으로 이동`과 `뒤로 이동` 텍스트 버튼을 둔다. 화살표 아이콘만 두지 않는다. 갤러리 스크롤 버튼으로 오해하기 쉽기 때문이다. 스크린리더와 웹 터치 입력은 모든 플랫폼에서 이 버튼을 쓴다. 일반 Composer와 수정 Composer에서 같다. 끌기는 제출 중에는 비활성화한다. 기존 Media와 새 Media를 구분하지 않고 같은 순서 규칙을 따른다. 감소된 동작 설정에서는 슬라이드 애니메이션 없이 즉시 자리를 옮긴다.
- 수정 Composer에서도 추가 버튼, 파일 선택, drop과 paste로 새 이미지를 추가할 수 있다. 전체 Media 개수 제한은 기존 Media를 포함해 일반 Composer와 같다.
  새 이미지는 AI 학습 방지 필터를 적용하지 않으며, 필터 control을 보여 주지 않고 제출 입력에도 필터 값을 넣지 않는다.
  새 이미지의 Alt Text와 이용조건은 일반 Composer와 같은 control로 편집한다. 저장을 시도했다가 실패한 새 이미지의 이용조건은 실패 원인과 관계없이 더 바꿀 수 없고 이용조건 tool은 `이미 올린 이미지의 이용조건 수정은 곧 지원할 예정이에요.` 안내를 보여 준다. Use Rights는 최초 게시 처리에서 확정되므로 재시도에서 바꾼 값이 조용히 무시되지 않게 하기 위해서다. 저장이 진행 중일 때는 미디어 편집기에서 Alt Text, 이용조건, 민감도를 바꿀 수 없다. 제출한 값과 Composer 값이 어긋나면 서버가 확정한 이용조건과 화면 값이 달라지기 때문이다.
- 제출하면 `media`에 글쓰기와 같은 Media 입력을 최종 순서대로 모두 보낸다. 기존 이미지는 저장된 Alt Text를 그대로 보내고 이용조건은 보내지 않는다.
  새 이미지는 Alt Text와 이용조건(설정된 경우만)을 보낸다. 필터 값은 어떤 이미지에도 보내지 않는다. 기존 이미지의 Alt Text와 이용조건을 바꾸는 기능은 후속 #1656에서 다룬다.
  Sensitive Media 값은 편집한 값을 보낸다.
- Media 처리가 끝나지 않은 새 이미지가 있으면 저장을 막는다. 서버가 Media 처리 중임을 알리면 toast
  `이미지를 준비하고 있어요. 잠시 뒤 다시 수정해 주세요.`를 danger로 표시하고, Composer를 닫지 않으며 입력한 본문, 경고, 민감도와 Media 목록을 모두 보존한다.
- 제출 버튼 label은 `수정`이다. 시작 값과 같은지 비교하지 않고 항상 활성화하며, 바뀐 내용이 없으면 서버가 수정 없이 그대로 처리한다. 본문 길이 제한과 Media 업로드 중 차단 등 기존 제출 차단 조건은 그대로 적용한다.
- 제출은 `editPost` mutation을 사용한다. 성공하면 Composer를 닫고 toast `게시글을 수정했어요`를 표시한다. 실패하면 Composer를 유지하고 입력값과 Media 목록을 보존하며 `게시글을 수정하지 못했어요. 내용을 확인하고 다시 시도해 주세요.`를 표시한다.
- 수정 mode에서는 `X`, backdrop, `Escape`와 platform back에서 항상 기존 폐기 확인을 표시한다.
- 게시글 내용이나 기존 Media 목록을 불러오지 못하면 수정 Composer를 열지 않고 닫은 뒤 danger toast `게시글을 불러오지 못했어요`를 표시한다. 빈 값으로 시작해 기존 본문이나 Media를 지우지 않는다.

## 공통 Visibility

- 사용자가 직접 선택한 Visibility는 Reply Parent 또는 Quote Source Visibility와 독립적이다. 일반 Post와 Quote의
  기본값은 선택한 Local Profile의 기본 Post Visibility이며, 새 Reply는 이 값과 direct Parent Visibility 중 더
  좁은 값으로 시작한다. 범위 순서는 `PUBLIC > UNLISTED > FOLLOWERS > DIRECT`다.
- 선택한 Local Profile의 기본값이 없거나, unavailable이거나, 지원되지 않으면 `UNLISTED`를 먼저 적용해 Reply
  기본값을 정한다. 다른 Profile의 값을 재사용하지 않는다.
- Composer는 `PUBLIC`, `UNLISTED`, `FOLLOWERS`, `DIRECT`를 제공한다. Profile 기본 Visibility 설정의 기존
  선택지 세 개는 유지하며, `DIRECT`는 Post별 선택이다.
- direct Parent가 `DIRECT`면 Reply도 `DIRECT`로 시작하며, 기존 Reply 본문 prefill이 direct Parent 작성자와 원글의
  Mention을 수신자 입력으로 제공한다.
- `DIRECT` Post는 작성자와 현재 Content의 canonical Mentioned Profile 관계에 포함된 Profile만 읽을 수 있으며,
  Author Profile과 Mentioned Profile의 `Origin`은 조회 조건이 아니다. Post·Reply·Quote 작성 시 Mentioned Profile 관계는
  선택 사항이며, 관계가 없으면 작성자만 읽을 수 있다. 기존 Mention 제안 또는 유효한 handle 입력으로 대상을 지정하며,
  미확인·malformed·이용할 수 없는 handle text는 수신자가 아니다. 별도 수신자 선택 UI는 없다.
- 이 local 작성 선택은 ActivityPub DIRECT 수신 audience나 outbound delivery를 지원하지 않는다.

## Content Warning과 reveal 상태

- 일반 Post와 Reply의 Content Warning은 별도 모델이 아니라 본문과 같은 Post Content에 nullable Plain
  Text로 저장하며, Composer가 본문과 함께 제출한다.
- Content Warning이 있는 Post는 warning을 표시하고, reveal 전에는 본문과 Media를 가린다. Content Warning이
  없는 Post에는 reveal 상태를 적용하지 않는다.
- reveal 상태는 화면, route, surface, 선택한 Profile이나 Post Content revision이 아니라 canonical `Post.id`
  하나를 기준으로 공유한다. Home, Profile, Thread와 Post Composer Reply mode의 Parent preview를 포함해 같은 Post를 표시하는
  모든 surface는 하나의 공용 상태를 관찰한다.
- 이 공용 상태의 수명은 하나의 selected Profile·session lifecycle 안으로 한정한다. 같은 lifecycle에서는
  canonical `Post.id`만으로 surface 이동과 다시 그리기 사이의 상태를 공유하지만, 선택한 Profile 또는 session이 바뀌면
  모든 reveal 상태를 안전하게 초기화한다. 이 lifecycle reset은 다른 Post·Profile·session으로
  상태가 전파되지 않게 하는 예외이며, 같은 Post의 surface 이동이나 다시 그리기로는 초기화하지 않는 규칙과 구분한다.
- 한 surface에서 같은 Post를 reveal하거나 다시 가리면 이미 mounted된 다른 surface와 이후 표시되는 surface도
  같은 상태를 사용한다. 화면을 다시 그리거나 surface 사이를 이동하는 것만으로 같은 Post의 상태를 초기화하지
  않는다.
- reveal 상태는 화면 표시용이며 Post Content나 서버에 저장하지 않는다.
  Sensitive Media 가림 상태는 별도 정책이므로 Content Warning을 reveal해도 자동으로 공개하지 않는다.

## lifecycle

- modal을 열면 Reply action은 expanded 상태를 노출하고 본문 editor로 focus를 이동한다.
- Web modal은 `X`·backdrop·`Escape`로 닫기를 요청하고, 닫힌 뒤 원래 Reply action으로 focus를 복원한다.
  fullscreen은 보이는 header close, Web `Escape`, Native platform back과 iOS VoiceOver의
  `onAccessibilityEscape`를 사용하고 backdrop dismiss를 제공하지 않는다. Native에서 닫을 때는 접근성 포커스를
  수동으로 옮기거나 특정 요소로의 포커스 복귀를 요구하지 않는다. 폐기 확인은 두 surface가 공유한다.
- Navigation API를 지원하는 Web 브라우저의 취소 가능한 동일 문서 뒤로가기·앞으로가기는 Reply/Quote의
  같은 폐기 확인을 거친다. `계속 작성`은 현재 URL·surface·초안을 유지하고, `작성 취소`는 요청했던 기존
  history 항목으로 이동한다. Composer를 열거나 이 이동을 보호하기 위해 히스토리 항목을 추가하지 않는다.
- Navigation API 미지원 브라우저와 브라우저가 취소를 허용하지 않는 이동에는 이 보호를 보장하지 않는다.
  이 경우 페이지 전환으로 Reply/Quote 초안이 유실될 수 있다. 저장되지 않은 작성 내용이 있을 때
  새로고침·탭 닫기에 사용하는 기존 브라우저 이탈 경고는 유지한다.
- Reply/Quote surface는 Web `≥ compact`에서 backdrop modal이므로 위 dismiss 계약을 상속한다. 일반 Post
  Composer에만 남는 Full Web right rail은 이 Reply lifecycle의 대상이 아니다.
- modal Reply surface를 여는 순간 direct Parent 맥락 자체를 dirty로 취급하므로, 본문·Content Warning·Visibility와
  Media가 초기값이어도 `X`, backdrop 또는 `Escape`로 닫을 때 확인을 표시한다. fullscreen도 같은 dirty
  판정을 사용하되 header close, Web `Escape`, Native platform back 또는 iOS VoiceOver Escape에서 확인한다.
- Reply 보호 정책은 Parent와 close lifecycle을 아는 surface가 직접 소유한다. modal·fullscreen surface는 입력별 dirty를
  다시 계산하지 않고 열린 동안 항상 폐기 확인 대상으로 취급하며, 공용 Post Composer에서는 제출 중 여부만
  전달받아 접수 대기 중 close 차단에 사용한다. 오류 뒤에는 이 surface의 일반 draft 폐기 확인만 적용한다.
  따라서 Parent에서 복사된 Content Warning을 그대로 두거나 수정·제거해도
  `답글 작성을 취소할까요?` 확인에서 사용자가 `계속 작성` 또는 `작성 취소`를 선택하게 한다.
- Media 업로드 중에도 확인 뒤 작성 전체를 폐기할 수 있으며, 늦은 업로드 완료는 닫힌 surface를 다시 열거나 상태를 변경하지
  않는다.
- Profile 기본값이 저장되거나 바뀌어도 이미 열린 Composer의 Visibility를 덮어쓰지 않는다. 직접 선택한 값은
  draft에 유지하고, 다음 Composer는 `공통 Visibility`의 최신 기본값 규칙을 따른다.
- 열린 modal surface에서 현재 Reply action을 다시 활성화하거나 다른 Parent의 Reply action을 선택하는 동작도
  같은 close 요청으로 처리한다. dirty 상태에서는 확인 뒤 닫거나 Parent를 전환하고, Reply 제출 pending
  상태에서는 현재 작성과 active Parent를 유지한다.
- 접수 전 제출 실패 시 열린 modal·fullscreen surface, direct Parent 맥락, 본문, Content Warning, Visibility와 Media 작성 상태를 유지한다.
  Quote의 결과 미확인 상태에서는 같은 작성 시도로 재시도할 수 있으며, 확인된 성공 뒤에만 다음 draft가 새
  작성 시도를 만든다. 서버가 시도 만료나 제출 내용 불일치를 명시적으로 거부한 경우에는 현재 draft와 작성
  시도를 보존한 채 새 Quote 작성이 필요하다고 안내한다.
- 선택한 Profile, direct Parent 또는 로그인 session이 바뀌거나 앱이 현재 Profile의 데이터를 처음부터 다시 불러오면 새 문맥의 첫 표시부터 본문,
  Content Warning, Visibility, Media, 오류와 진행 표시를 초기 상태로 시작한다. Content
  Warning은 새 direct Parent 값에서 다시 한 번 초기화하며, 이전 Parent에서 수정한 값을 이어받지 않는다. 이전
  문맥에서 늦게 끝난 업로드와 제출은 새 문맥의 상태나 성공 처리를 바꾸지 않는다.
- 새 Post Rail·Overlay Composer에 한해 Composer-local 작성 Profile을 전환할 수 있다. 이 전환은 앱 전체의
  session과 선택 Profile을 바꾸지 않으며, 본문·선택된 Mention·Content Warning·Media·ALT·Sensitive Media·이미지별
  AI 학습 방지 선택·현재 Visibility를 보존한 채 다음 제출과 새 Media 업로드에 선택한 Profile을 사용한다.
  Reply·Quote Composer에는 이 local 전환을 제공하지 않는다.
- local Profile 선택이 성공하면 본문 editor로 focus를 옮겨 Native에서는 키보드를 이어서 입력할 수 있게 한다. Profile
  picker의 Escape·취소는 작성 Profile을 바꾸지 않고 trigger로 focus를 복원한다.
- 접수 전 Media raw-byte 업로드와 게시 요청 접수 중에는 작성 Profile 전환을 잠근다. 접수 전 Media 업로드 실패는 첨부와 draft를 유지하며, 접수 뒤 `FAILED` 요청은 `Local Post 제출과 요청 상태`의 `새 글 작성`을 따른다.
- 선택한 작성 Profile은 접수된 요청에 그대로 남으며, 접수만으로 Post 목록이나 Post 상세를 갱신하지 않는다.
  실제 Post가 저장된 뒤 현재 Profile의 Home 목록 반영은 기존 Home 목록 갱신 정책을 따른다. 접수 완료 후 Composer는 닫히며,
  다음 Composer는 기존 기본 작성 Profile을 사용한다.

## 접근성·입력

- Profile 멘션 자동완성 검색 UI는 feature flag가 활성화된 경우에만 제공한다. 비활성화 중에도 직접 입력한
  멘션 텍스트는 기존 게시 시 파싱 흐름을 유지한다.

- Web modal은 공용 `글쓰기` heading과 관계 맥락을 포함한 modal dialog semantics, focus trap을
  제공한다.
- Web modal은 닫힌 뒤 원래 Reply action으로 포커스를 복원하고, fullscreen은 editor에 포커스를 둔 채 열린다.
  iOS VoiceOver Escape로 닫을 수 있다. 취소 확인과 성공 종료는 각 surface의 기존 lifecycle을 검증하며,
  Native에서는 닫은 뒤 접근성 포커스를 수동으로 옮기거나 특정 요소로의 포커스 복귀는 요구하지 않는다.
- 오류는 alert semantics, Content Warning 입력·reveal control·Visibility와 Reply action은 name/state, 남은
  글자 수는 두 Plain Text 입력과 연관된 설명을 제공한다.
- Media 추가·제거·재시도, 업로드 상태, Alt Text, Sensitive Media와 이미지별 AI 학습 방지 control은 기존 일반
  Composer와 같은 accessible name·state·live feedback을 제공한다. AI 학습 방지 Switch의 이름은
  `첨부 이미지 N AI 학습 방지 필터 적용`이다.
- interactive target 수치는 이 문서에서 고정하지 않는다. Web·Android·iOS의 최신 승인 접근성 지침과 runtime
  관찰을 source of truth로 삼고, 이전 target-size 수치를 자동으로 이식하지 않는다.
- 중앙 scroll은 keyboard focus가 Parent 또는 editor의 현재 위치를 가리지 않게 유지한다. Parent 전용 nested
  scroll과 배경 document scroll은 만들지 않는다.

## 제외 범위

- 별도 수신자 선택 UI
- Poll을 포함한 Reply 작성
- Post Content 구조 변경, Content Warning 전용 모델 또는 서버에 저장하는 reveal 설정
- 새 Media 형식·제한, Reply 전용 Media 모델·저장·업로드 경로 또는 일반 Composer Media UI 재설계
- Reply+Quote 동시 작성
- ActivityPub Reply와 Notification inbox
- modal 안의 전체 조상 thread, Parent Action Bar와 Post menu
- 일반 Post Composer 전체를 재설계하거나 mode별 Composer state를 만드는 작업
- 게시 요청의 신규 App notification·Native Push, Profile 기본값 재구성, 게시 요청 보존·정리 정책 변경

## 구현 정렬 gate

- 이 디자인의 Web modal과 좁은 화면 전체 작성기는 PROD-425의 기본 Reply 작성 계약과 PROD-640의 기존 Media
  계약 복구를 함께 적용한다. 전체 통합 검증은 PROD-423이 소유한다.
- Reply/Quote는 목록과 상세에서 Web `≥ compact`는 modal, Web `< compact`와 Android/iOS는 fullscreen을 사용한다.
  상세 inline Composer는 이 계약에서 제외하고 재도입은 별도 Product 범위로 남긴다. 일반 Full Web right rail은
  유지한다.
- Content Warning 계약은 Local 입력·저장(PROD-460)과 공통 Post Composer 및 공용 reveal UI(PROD-642)가
  함께 소유한다. Android/iOS와 원격 federation runtime 검증은 별도 gate로 남는다.
- Figma component와 screen state를 먼저 검토한 뒤 구현 계획을 확정한다. 디자인 문서나 Figma 완료만으로
  Reply 작성 통합 또는 runtime 검증 완료를 주장하지 않는다.

## Product 후속 검증 기준

아래 항목은 관련 Product 구현 이슈의 완료 기준이며 DSN-50 PR의 현재 runtime 검증 목록이 아니다.

- Web 목록과 Compact Post 상세 Reply가 Parent 전체 맥락과 기존 Composer control을 가진 600px 너비의
  modal을 여는지 자동화로 확인한다. modal이 내용에 맞춰 늘고 줄어들며 `720px`과 `85dvh`
  중 작은 값에서 제한되는지 Web runtime에서 확인한다.
- content가 중앙 영역을 넘을 때 header/footer는 유지되고 중앙 영역 하나만 스크롤되는지 확인한다.
- 일반 Post, Reply, Quote Parent의 Content/Source 표시와 Action Bar/menu 제외, thread connector를 확인한다.
- 일반 Post와 Quote의 Profile 기본값, 새 Reply의 Profile 기본값과 direct Parent Visibility 중 더 좁은 기본값
  (`PUBLIC > UNLISTED > FOLLOWERS > DIRECT`), 기본값이 없거나 unavailable·지원되지 않을 때 `UNLISTED`로 먼저
  처리하는지 확인한다. `DIRECT` Parent는 `DIRECT` Reply 기본값과 기존 Mention prefill 수신자를 제공하고,
  사용자가 고른 Visibility와 열린 draft가 자동 변경되지 않는지 확인한다. `DIRECT` Post의 현재 Content canonical
  Mentioned Profile 조회 범위(Author/Mentioned Profile Origin 무관), 멘션이 없는 작성자의 조회 권한, 미확인·malformed
  handle text가 `DIRECT` 수신자로 계산되지 않는지 확인한다.
  `PUBLIC`·`UNLISTED`·`FOLLOWERS`의 기존 Mention 조회 범위는 유지되는지 확인한다. Unicode code point 기준 합산 500자 count와
  disabled/pending/error 상태도 확인한다.
- Reply 본문 초기값의 direct Parent 작성자와 저장된 Mention 포함, 현재 작성 Profile 제외, 중복 제거,
  편집·삭제·제출과 일반 Post·Quote 빈 초기값을 확인한다.
- 일반 Post와 Reply의 Content Warning 입력·제출, Parent Content Warning 초기값, 수정·제거, Unicode code point 기준 합산 500자 검증과
  Reply-open discard/reset/error 유지 상태를 확인한다.
- Quote 첫 제출이 하나의 작성 시도를 만들고, 결과 미확인 뒤 재시도에서 같은 시도를 유지하는지, 성공 뒤
  다음 draft가 새 시도를 시작하는지 실행으로 확인한다. 일반 Post/Reply의 기존 제출 동작도 유지해야 한다.
  Quote network·timeout·미생성 응답은 결과 미확인 문구를 표시하고 draft를 유지하며, 서버가 시도 만료나
  제출 내용 불일치를 명시적으로 거부하면 명확한 재작성 안내를 표시해야 한다.
- Home, Profile, Thread와 Reply Parent preview에서 같은 `Post.id`의 reveal·다시 가리기 상태가 공유되고 surface
  화면을 다시 그려도 초기화되지 않으며, 서로 다른 Post와 Sensitive Media 상태는 독립적인지 확인한다.
- 모든 지원 Reply surface에서 이미지 선택·업로드·미리보기·제거·재시도, Alt Text, Sensitive Media, 이미지별 AI
  학습 방지 선택과 Media만 있는 Reply 제출을 확인한다. 업로드 중·실패 상태는 제출을 차단하고 재시도 또는 제거 뒤
  유효성을 다시 계산해야 한다. AI 학습 방지 선택은 다른 이미지·editor close·local Profile 전환에 걸쳐 보존한다.
- Web modal Reply-open dirty/pristine Post/pending/success close, 취소 확인, editor focus open·Reply action focus
  restore, 접수 뒤 draft reset과 자동 route 이동 없음, Media upload 중 dirty close를 확인한다. fullscreen은 backdrop 없이 header
  close, Web `Escape`, Native platform back과 iOS VoiceOver Escape에서 같은 dirty·pending 보호를 제공하는지
  확인한다.
  Web 390px에서는 지원 브라우저의 Back·Forward, 계속 작성의 초안·URL 유지, 폐기 후 원래 목적지 이동과
  history 항목 추가·반복 이동이 없음을 확인한다. 두 surface 모두 선택한 Profile·Parent 또는 로그인 session이 바뀌거나 앱이 현재 Profile의 데이터를 처음부터 다시 불러온 직후의 첫 작성 상태와, 늦게 끝난 설정 조회·업로드·제출의 격리를 확인한다.
- Post·Reply·Quote 제출은 서버가 준 결과를 따른다. 바로 게시가 끝나면 실제 Post를, Media 처리가 계속되면 접수된 게시 요청을 결과로 주는지 확인한다. 클라이언트의 Media 상태가 결과를 바꾸지 않는지 확인한다. 실제 Post와 접수된 요청 중 하나가 있으면 Composer가 성공으로 처리되어 초안을 한 번 비우고, 둘 다 없으면 초안과 오류 상태를 유지하는지 확인한다. 바로 게시된 Post와 이전 서버가 보낸 `PUBLISHED` 요청 응답 모두 Home 목록에 직접 끼워 넣지 않고, Home이 실시간으로 전달받은 실제 Post가 목록에 반영되는지 확인한다. 요청 접수는 가짜 Post를 만들지 않고 기존 요청 카드 경로를 따르고, 요청이 `PUBLISHED`가 되면 Home 목록에 직접 끼워 넣지 않고 기존 요청 카드가 사라지는지 확인한다. 처리 중이거나 실패한 `QUEUED`·`PROCESSING`·`PUBLISHING`·`CONFIRMING`·`FAILED` 카드만 보이는지, 게시 완료(`PUBLISHED`)·취소(`CANCELLED`)된 요청이 카드에서 사라지는지 확인한다. 실제 Post 표시는 기존 권한·목록 정책을 따른다. 표시할 카드가 없으면 영역과 빈 상태·로딩·오류 안내, 제목, 테두리, 이력·전체 보기 링크가 나타나지 않고 전용 게시 요청 화면이나 사이드바 메뉴가 없는지 확인한다. Content Warning이 있어도 본문 발췌와 민감하지 않은 Media 썸네일이 표시되고, Sensitive Media 썸네일은 생략되는지 확인한다. 접수 실패 시 Composer draft를 유지하는지 확인한다. 백분율·ETA 부재, `PROCESSING` 취소 확인, `PUBLISHING`·`CONFIRMING` 취소 불가도 확인한다. `PROCESSING` 취소는 서버가
  `CANCELLED`를 확인하기 전에 Composer를 열지 않고, `FAILED` 카드의 `새 글 작성`은 현재 Profile의 일반 Post Composer를
  열면서 요청 내용을 복사하지 않는지 확인한다. 기존 일반 draft는 일반 Composer 정책을 유지하고,
  로컬 draft가 없을 때만 새 입력이 비어 있는지 확인한다. 오류 뒤 초안이 편집 가능하고 수동 재제출에
  클라이언트가 만든 요청 ID가 붙지 않으며, 성공 응답에서 Composer가 닫히고 초안이 비워지는지 확인한다.
  `PUBLISHED`가 저장 성공만 나타내고 자동 이동하지 않는지도 확인한다.
- Web `≥ compact` 목록·상세 modal과 Web `< compact` 전체 화면의 Parent·Composer 계약을 Storybook에서
  확인한다. 일반 Post Composer의 Full Web right rail은 유지하되 Reply/Quote에는 inline Composer가
  남지 않아야 한다. Web 짧은-height layout은 통합 runtime 검증으로 분리한다.
- Native 전체 화면 구현은 같은 Parent·Composer 계약을 공유하지만, Android·iOS의 scroll, keyboard, safe area,
  platform back과 접근성 runtime은 이번 Web 우선 PR의 Ready 근거로 사용하지 않고 Native 출시 gate에서 별도로
  확인한다.
