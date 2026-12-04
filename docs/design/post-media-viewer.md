# Post Media Viewer

일반 Post의 공개된 이미지 tile을 선택하면 그 Post를 볼 권한이 있는 범위에서 현재 Post가 가진 이미지를 document 순서대로 살펴보는 modal viewer를 연다. Viewer는 이미지만 고립시키지 않고 Post 맥락과 기존 interaction을 함께 제공한다. Compact Web과 Native는 작성자, 원문 text와 기존 Post Action Bar를 보여주고, Wide Web은 기존 Post 상세의 원문·reply thread를 사용할 수 있는 surface를 보여준다. Viewer의 현재 Post Reply는 Web 폭과 관계없이 Viewer를 닫은 뒤 배경 Post surface의 공용 modal로 연다.

## Current와 Target 및 전달 lifecycle

### Current runtime (PROD-650 historical)

- PROD-650의 Compact 작성자·원문·detail panel, Post Action Bar와 Wide thread surface는 이관 전 Production의 historical evidence다.
- 이 Current 동작을 DSN-63 Target 완료 증거로 승격하지 않는다. Figma와 문서만으로 focus·dismiss·keyboard·보조 기술 runtime을 증명하지 않는다.

### DSN-63 Target

- 2026-09-06 사용자 확정: Compact는 작성자·원문·기존 Post Action Bar를 유지하고, Sensitive는 Gallery에서 공개한 뒤 Viewer에 진입하는 경계로 둔다. 2026-08-27 DSN-63의 Compact action-tray-only·Viewer 내부 Sensitive 방향은 이 결정으로 대체한다. 아래 Mobile Target과 같은 계약이며, 기존 구현을 근거로 승인 여부를 추론하지 않는다.
- Overlay: black 70% `color/overlay/media-viewer`
- Compact: `390×844` 대표 canvas에서 상단 `654px` image stage와 그 아래 semantic canvas Post detail panel을 세로로 배치한다. Figma의 좌우 16px·상단 80px·하단 16px Media frame은 DSN-63 disconnected Target의 historical reference이며, 실제 화면은 detail을 제외한 전체 image stage를 사용한다.
- Wide: `560×420` Media frame을 image stage 가운데 배치한 값은 DSN-63 disconnected Target의 historical reference다. 실제 화면은 오른쪽 `346px` full-height context rail을 제외한 나머지 image stage를 사용하며, Production responsive clamp는 PROD-849가 별도로 검증한다.
- Controls: 48×48 interaction target, 30px icon, 2.5 stroke, fixed white, 공용 inverse 원형 Hover·Pressed state layer, 2px inside FocusVisible ring과 공통 Disabled opacity
- 닫기 버튼의 dark halo는 Web에서만 유지한다. iOS·Android의 idle X는 상시 원형 surface나 그림자 없이 표시한다.
- Ready: Media, 다중 navigation·상단 counter와 presentation별 secondary surface
- Loading: 상태 설명과 일반 motion의 spinner 또는 reduced-motion의 정적 `···`를 표시하고 navigation·counter를 숨긴다. Compact detail과 Wide rail은 유지한다.
- Error: 상태 설명·`다시 시도` action을 표시하고 navigation·counter를 숨긴다. Compact detail과 Wide rail은 유지한다.
- Unavailable: 상태 설명만 표시하고 navigation·counter를 숨긴다. Compact detail과 Wide rail은 유지한다.
- Navigation: 첫·마지막 경계에서 비활성화하고 끝에서 반대편으로 순환하지 않는다.

### Delivery

- PROD-853: disconnected 공용 UI, component test와 Storybook
- PROD-849: 현재 Production 화면 교체와 Web/iOS/Android runtime QA

## 디자인 권위와 적용 범위

- Mobile 시각 기준은 [`compact lifecycle section`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6571-7605)의
  [`Open`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6316-8103), Loading, Error,
  Unavailable Target consumer와 Dark Open [`6851:12238`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6851-12238)이다.
  각 FRAME은 검은 image stage와 semantic canvas detail panel을 세로 Auto Layout으로 조립해 서로 겹치지 않는다.
  Figma metadata가 직접 증명하는 Android-baseline `390×844` 비키보드 canvas에서는 Media 비율과 관계없이
  `654px` stage와 `y=654` detail anchor를 사용한다. 현재 HUG detail panel은 `182px`라 두 surface의 합은
  `836px`이고 canvas 아래에 `8px`이 남는다. 이 Figma FRAME에는 Native safe-area inset metadata가 없으므로
  `654px`은 다른 inset·keyboard·viewport에도 강제하는 runtime 상수가 아니다. landscape `16:9`·portrait `3:4`
  이미지는 stage 안에서 원본 비율을 보존해 가로·세로 중앙 정렬한 `contain`으로 표시한다. Loading·Error·Unavailable과
  child overlay consumer도 같은 Android-baseline anchor와 HUG detail panel을 사용한다. Dark lifecycle 상태를 중복
  생성하지 않고 panel은 화면의 Light/Dark mode를 상속한다. shared source 승격과 runtime 반영은 이 Figma evidence와
  별도로 검증한다.
- Compact Web 대표 consumer는 [`Compact Web 1024 · PostMediaViewer · Open · Target`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6316-25262)이며,
  기존 DSN-63 Wide source의 image surface와 Post thread rail을 그대로 상속한다. Full Web은 같은 Wide source가
  확장 규칙을 소유하므로 별도 중복 screen FRAME을 만들지 않는다.
- Figma의 어두운 fullscreen image surface, 상단 close affordance와 Web split structure를 시각 기준으로
  사용한다. compact 원문 접기·펼치기, Action Bar와 wide Post 상세 thread의 현재 동작은 PROD-650과 runtime
  검증이 소유한다. 이 Target의 공용 UI·component test·Storybook은 PROD-853에서 먼저 제공하고,
  PostMediaViewer Production 반영은 PROD-849의 범위를 먼저 동기화한 뒤 별도 Product PR에서 수행한다.
  DSN-63과 이 문서 변경은 Production 화면·runtime을 수정하지 않는다.
- Figma 하단의 Media 파일 저장 action은 이 viewer에 포함하지 않는다. 현재 기존 Post Action Bar만 제공한다.
- Viewer는 일반 목록과 Post 상세의 interactive gallery에 적용한다. Reply Composer의 비대화형 Parent preview는 viewer를 열지 않는다.

## 소유권과 데이터 경계

`PostMediaViewerSurface`는 Production Viewer와 Storybook이 공유하는 공용 Post surface다. 이미지 표시·탐색·재시도와 Compact detail·Wide rail 배치를 담당하며, 별도 route screen은 만들지 않는다. `PostLayout`·`PostListItem`·`PostThreadLayout`·`PostActionBar`는 기존 표현과 interaction을 그대로 재사용한다. Storybook도 같은 surface를 쓰고 표본 데이터만 따로 공급한다.

Viewer session, Post 조회·재시도와 기존 `PostActionSurface`·Reply 연결은 공용 surface가 아니라 Viewer를 여는 쪽이 담당한다. PROD-849는 기존 Viewer session·조회·action 경계를 유지하면서 실제 화면을 이 공용 surface에 연결한다. 자동화 결과와 실제 플랫폼 runtime 결과는 구분한다.

Viewer 진입점은 목록과 상세의 안정된 화면 경계에 둔다. Gallery는 공개된 정상 tile을 선택했을 때 어떤 Post 화면인지, 어떤 Post가 Media의 주인인지, 선택한 이미지의 document 순번과 돌아갈 tile만 넘기고 modal lifecycle이나 Post 데이터는 가지지 않는다. 돌아갈 tile은 Web 포커스 복귀에 쓴다. Viewer는 기존 Post 조회 경계와 현재 선택한 Profile로 화면의 Post를 조회하고, Media의 주인이 그 화면의 Post이거나 그 Post가 직접 Repost한 Source인지 확인한다. 일반·Quote는 화면의 Post와 Media 주인이 같고, 순수 Repost는 바깥 contentless Repost가 화면의 Post, 직접 Source가 Media·본문·Profile과 Repost·Reaction·Bookmark·More의 대상이다. Reply는 화면의 Post를 대상으로 유지하므로 순수 Repost에서는 disabled다. Content를 일시적으로 볼 수 없다고 Media 주인을 다시 추론하지 않으므로, Quote Content가 일시적으로 unavailable이어도 Source로 바꾸지 않는다. 기존 Post visibility·authorization을 그대로 적용하며 별도 Media 조회나 Media 단독 권한 확인은 추가하지 않는다.

조회가 느리거나 실패해도 modal shell과 close control과 Web 포커스 복귀 대상은 유지하고, 조회 결과에 따라 바뀌는 것은 Content·Media·Profile과 detail 표시뿐이다. 목록·Quote·Repost·상세 중 어느 표시로 바뀌어도 열린 Viewer는 그대로 둔다. Wide thread 안의 다른 Post Media는 기존 화면대로 별도 Viewer를 열 수 있으며, 겹친 Viewer의 dismiss·focus 순서를 유지한다.

직전에 본 결과를 다시 쓰는 중이거나, 조회 중·실패·재시도 중이거나, Post·Content·Media가 비어 있거나, 현재 순번을 표시할 수 없어도 modal chrome과 명시적인 close control을 유지한다. 지금 표시할 수 있는 Content만 쓰고, 이전 이미지를 따로 보관하거나 다른 Post의 Media를 섞지 않는다. 같은 Content revision이 일시적으로 unavailable이었다 복구되면 탐색 순번과 원문 펼침 상태를 유지하고 이미지는 새로 로드한다. 다른 Content revision으로 바뀌면 원문·Media 상태를 초기화하고 처음 선택한 document 순번을 다시 쓰며, 그 순번이 새 revision에 없으면 다른 Media로 이동하지 않고 unavailable을 표시한다. 선택한 Profile이나 로그인 session이 바뀌거나 앱이 현재 Profile의 데이터를 처음부터 다시 불러오면 Viewer를 닫고 진행 중인 조회를 버린다. 명시적 dismiss, Viewer 안의 삭제 action, 선택 Profile·세션 전환과 Viewer를 연 화면을 떠나는 것이 Viewer session을 종료한다.

## 반응형 layout

| 환경          | Viewer layout                                                               |
| ------------- | --------------------------------------------------------------------------- |
| Web `<768px`  | image surface 위, compact Post detail panel 아래의 세로 layout              |
| Web `>=768px` | 선택 image surface 왼쪽, 기존 Post 상세 thread surface 오른쪽의 분할 layout |
| iOS·Android   | viewport 폭과 관계없이 compact 세로 layout                                  |

이미지는 배정된 image stage 안에서 원본 비율을 유지한 채 가로·세로 중앙에 표시한다. 작은 이미지도 stage를 최대한 채우며, 가로 또는 세로가 먼저 stage에 닿는 순간을 기준으로 확대한다. Web·Native Viewer shell은 viewport 전체를 사용하며 외곽 backdrop inset과 radius를 두지 않는다. Compact·Wide Web과 Native 모두 검정 70% overlay를 사용하며, Native 안전 영역을 포함해 배경이 중복으로 어두워지지 않게 한다. Native의 notch·home indicator safe area는 shell 내부 interactive content에만 적용한다. 오른쪽 Post 상세 thread rail은 `clamp(320px, 25vw, 350px)`로 제한하고 나머지 폭을 왼쪽 image surface에 배정한다. 320px 최소폭은 current row의 좌우 padding 24px을 제외하고도 274px bounded Action Bar footprint가 가로 overflow 없이 유지되는 폭이다. 따라서 `768px` 경계에서는 thread interaction에 필요한 최소 폭을 보존하고, 큰 viewport에서는 image가 전체 modal의 대부분을 차지한다. Web에서는 실제 이미지 바깥의 빈 공간을 클릭하면 Viewer가 닫히고, 이미지 자체를 클릭하면 열린 상태를 유지한다. iOS·Android에서는 image stage 안의 실제 contain 이미지 바깥을 한 번 탭하면 Viewer만 닫는다. 확대하거나 이동한 뒤에도 현재 화면에 보이는 이미지 경계를 기준으로 판정하며, 이미지 탭·더블 탭·핀치·이동·페이지 swipe는 닫기 동작으로 처리하지 않는다.

Compact Web과 Native의 detail panel에는 작성자, 원문 text와 기존 Post Action Bar를 이 순서로 둔다. Panel은 내용 높이를 따르되 `clamp(192px, viewport height의 32%, 240px)`를 최대 높이로 사용한다. Safe Area·keyboard·낮은 viewport로 가용 높이가 줄면 panel과 stage가 겹치지 않도록 detail panel을 확보한 뒤 image stage와 anchor를 줄인다. child overlay를 여는 것만으로 base stage·detail 위치를 바꾸지 않는다. 짧은 원문의 panel은 내용보다 크게 늘어나지 않고 작성자·원문과 Action Bar 사이의 남는 높이를 채우지 않으며, Action Bar는 원문 바로 아래의 고정 영역을 유지한다. 원문은 처음에 3줄로 제한한다. 넘치는 경우에만 `더 보기` control을 제공하고 펼친 뒤에는 `접기`로 바꾼다. 펼친 원문은 detail panel의 text 영역 안에서만 줄어들고 scroll하며, 세로 scrollbar indicator는 숨기되 휠·터치·키보드 스크롤은 유지해 image surface와 고정 Action Bar를 밀어내거나 가리지 않는다. Control은 펼침 상태를 접근성 state로 전달한다.

Wide Web의 오른쪽은 별도의 축약 panel이 아니라 기존 Post 상세와 같은 표현·interaction을 제공하는 thread surface다. 폭은 일반 Post 상세 route의 `600px` column을 복제하지 않고 위의 Viewer 전용 bounded rail 규칙을 따른다. 기존 Post 상세와 같이 reply ancestors, 선택한 현재 Post, reply descendants를 연결 순서대로 표시한다. 현재 Post는 작성자·원문 전체·기존 Post Action Bar를 제공하고 Reply Composer는 처음부터 열지 않는다. 현재 Post의 Reply action은 Web 폭과 관계없이 현재 Viewer를 먼저 닫고 다음 frame에 배경 Post surface의 공용 `600×720` Reply modal을 연다. 현재 Viewer 위에 Reply modal을 중첩하거나 rail 안에 Composer를 펼치지 않는다. 원본 Post의 Media는 왼쪽 image surface가 대표하므로 오른쪽 원본 Post에서 중복 표시하지 않되, ancestors·descendants와 Quote·Repost 등 thread 안의 Media 표현과 viewer interaction은 기존 Post surface 계약을 유지한다. 오른쪽 surface 전체가 왼쪽 image surface와 독립적으로 scroll하고, 끝에 가까워지면 기존 reply pagination을 이어서 수행한다. Post 상세 route와 Viewer의 thread는 각자 끝 근접 추가 조회, 같은 화면의 연속 요청 방지와 loading·error·retry 표시를 독립적으로 가진다. 두 화면은 추가 조회 요청 상태를 공유하지 않는다. Viewer가 열렸다는 이유만으로 배경 화면의 추가 조회를 멈추지 않으며, 미리 불러온 답글은 Viewer를 닫은 뒤 그대로 쓸 수 있다. Action Bar와 reply interaction 및 그 child overlay는 기존 Post 상세 계약을 그대로 유지한다.

Wide Web의 오른쪽 thread rail은 fullscreen modal 안의 별도 elevation surface가 아니므로 mode별 `color/background/canvas`를 사용한다. 왼쪽 image surface는 [`colors.md`](./colors.md)의 PostMediaViewer fixed black/white와 fullscreen media overlay 예외를 유지하며 별도 semantic token을 만들지 않는다.

## 선택과 탐색

- 선택한 gallery tile의 document index에서 viewer를 시작한다.
- 현재 선택한 Media가 탐색 가능한 `Ready` 상태이고 이용조건 link가 있으면 image chrome의 닫기 control 반대편에 `이용 조건` 48×48 icon link를 표시한다. 이용조건 link가 없으면 생략한다.
- 현재 이미지에 AI 학습 방지 필터가 적용됐다고 확인된 경우에만 실제 이미지 frame의 오른쪽 아래에 passive `Shield` badge를 표시한다. 상단 close/counter와 분리하고, Gallery와 같은 overlay pill·16px white glyph를 사용한다. 적용되지 않았거나 적용 여부를 알 수 없으면 표시하지 않는다.
- Viewer badge는 모든 플랫폼의 accessibility tree에서 장식으로 숨기며 별도 focus stop이나 활성화 동작을 만들지 않는다. Web에서는 hover하면 공용 [Tooltip](./tooltips.md)이 `AI 학습방지 필터가 적용되었어요. 이 표시는 나에게만 보여요.`를 별도의 정보 surface로 표시한다. 이 문구는 accessibility-hidden badge의 시각적 내용이 아니다. Native에서는 badge가 pointer 입력을 가로막지 않는다. 기존 Alt Text 또는 document 순서 fallback과 accessible image name의 `학습방지 필터 적용됨`은 유지하며, 탐색·zoom·close·focus 동작은 바뀌지 않는다.
- 2장 이상이면 시각적 `현재 위치/전체`를 표시하고, 1장이면 시각 counter를 생략한다. Screen Reader에는 장수와 관계없이 현재 위치와 전체 개수를 알린다.
- 현재 이미지의 nullable Alt Text를 accessible name으로 사용하고, 없으면 document 순서 기반의 `N번째 첨부 이미지`를 사용한다. 현재 위치 안내는 이미지 이름과 별도로 전달해 내용을 위치 정보로 대체하거나 중복 낭독하지 않는다.
- 이전·다음 control은 document 순서를 따르며 첫 장의 이전과 마지막 장의 다음은 비활성화한다. 끝에서 반대편으로 순환하지 않는다.
- Web·iOS·Android는 키보드로 기존 이전·다음 control을 실행할 수 있다. Web은 `ArrowLeft`·`ArrowRight`로도 탐색하며 이미지 클릭 뒤에도 이어갈 수 있다. Native image stage는 포커스를 받을 수 있고 플랫폼의 기본 키보드 스크롤을 차단하지 않는다.
- iOS·Android는 이전·다음 control과 수평 swipe를 제공한다. Gesture가 성립하지 않으면 현재 이미지에 머문다.
- Native image stage는 플랫폼의 수평 paging을 사용한다. 이미지는 손가락을 따라 움직이고 손을 놓으면 페이지에 안착하며 첫·마지막에서 순환하지 않는다. 이전·다음 버튼도 같은 페이지 이동을 사용하고, reduced motion에서는 버튼 이동 애니메이션을 생략한다. 최초 선택 위치와 화면 폭 변경은 애니메이션 없이 정렬한다. 수평 paging은 image stage에만 적용해 원문의 세로 스크롤을 유지한다.
- 이전·다음 control은 48×48 hit target과 keyboard focus ring을 유지하며, 공용 inverse 원형 surface로 hover·pressed 상태를 표시한다. 화살표 glyph는 idle·hover·pressed에서 opacity `1`을 유지하고, disabled에서는 공통 disabled opacity를 사용한다. 기존 control의 shadow와 focus 표시를 유지한다.
- 현재 이미지가 바뀌어도 작성자·원문과 Action Bar의 surface routing은 바뀌지 않는다. Pure Repost에서는 Reply만 바깥 contentless Repost identity를 유지하고 나머지 표시·social action은 direct Source를 대상으로 한다.
- Viewer open과 Media 탐색은 route나 browser history를 변경하지 않는다.

## Native 확대·이동 (PROD-1004)

- iOS는 화면 맞춤 1배에서 4배까지 기본 이미지 핀치 확대를 제공하고, 이미지에서 더블 탭하면 누른 지점을 중심으로 1→2→4→1배를 순환한다. 별도 확대·축소 버튼은 제공하지 않으며 기본 이미지 Alt Text와 close·이전·다음 접근성은 유지한다.
- iOS·Android 확대 중에는 외부 수평 paging을 잠그고 1배에서 다시 연다. 이미지·Content revision 변경, 이미지 재시도, 닫기·재진입에서는 zoom을 1배로 초기화하고 기존 오류·재시도 동작을 유지한다.
- Android도 1~4배 핀치 확대와 확대 중 한 손 드래그 이동을 제공하고, 이미지에서 더블 탭하면 누른 지점을 중심으로 1→2→4→1배를 순환한다. 임의 핀치 배율에서는 다음 단계를 2배 미만이면 2배, 4배 미만이면 4배로 정한다. iOS·Android 모두 별도 확대·축소 버튼은 제공하지 않으며 기본 이미지 Alt Text와 close·이전·다음 접근성은 유지한다. Web 확대와 더블 탭은 이 범위에 포함하지 않는다.
- Native ready 이미지의 기존 Alt Text focus는 현재 배율(1~4배)을 accessibility value로 알리고, 확대·축소·화면 맞춤과 확대 중 방향 영역 보기 action을 제공한다. Loading·error 상태와 현재 이미지가 아닌 preview에는 zoom action을 노출하지 않는다.

## Post Action Bar

Viewer는 [기존 Post Action Bar](./post-action-bar.md)가 현재 제공하는 Reply, Repost, Reaction, Bookmark, More와 각 count·상태·target 계약을 그대로 재사용한다. 일반·Repost·Quote Post surface에서 기존 target routing을 유지하되 Quote를 새 Action Bar action으로 추가하지 않는다. Pure Repost의 Reply는 바깥 contentless Repost 기준으로 disabled이고, Repost·Reaction·Bookmark·More는 direct Source를 대상으로 한다. 현재 Post의 Reply는 Web 폭과 관계없이 Viewer를 닫은 뒤 배경 surface의 공용 modal을 연다. 같은 Reply availability를 사용하므로 pure Repost에는 Source Composer를 열지 않는다. Viewer 전용 action row를 만들거나 Media를 action 대상으로 바꾸지 않는다. 기존 Post 링크 복사는 유지하지만 Media 파일 URL 복사·공유·다운로드·기기 저장은 제공하지 않는다.

- Mobile Figma의 [`Post action overlays and picker`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6772-10989)는
  PostMediaViewer Open을 유지한 child overlay evidence다. Quick Reaction은 기존 adaptive placement를 사용하고,
  현재 390×844 consumer에서는 가용 공간이 충분하므로 reaction trigger 바로 위에 열린다. Viewer 전용 강제 위치
  설정은 추가하지 않는다. Android-baseline `390×844` 비키보드 Figma consumer는 base stage `654px`와 detail
  `y=654`를 사용하며, 현재 Quick selector는 detail 안의 trigger를 따라 `y=726`에 놓인다. child overlay는 base
  Media·Post의 flow나 stage·detail 위치를 다시 배치하지 않는다.
- Quick에서 Full Picker로 확장하면 Quick을 닫고 기존 Viewer 위에 Mobile sheet를 한 단계 더 올린다. Repost·More도
  기존 ActionMenu를 같은 방식으로 올리며 Media·원문·Action Bar 상태를 바꾸지 않는다. dismiss 뒤에는 같은 Viewer와
  원래 trigger로 돌아간다. 실제 nested modal back·focus·safe-area 동작은 Product runtime gate다.

## Sensitive, loading과 오류

- Sensitive Media가 가려진 동안에는 viewer 진입을 제공하지 않는다. Gallery에서 공개한 뒤에만 정상 tile이 viewer trigger가 된다.
- [`Sensitive gating reference 6701:9407`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6701-9407)은
  이 pre-viewer 경계의 Excluded reference이며 action-bar-only Viewer variant가 아니다. 공개 뒤 열린 Viewer는 민감
  여부와 무관하게 작성자·원문·기존 Post Action Bar를 표시한다.
- Viewer는 원래 Post surface에서 Content Warning을 공개한 뒤에만 열 수 있다. 열린 Viewer의 현재 Post는 원문을 공개 상태로 유지하고 Content Warning 안내와 다시 가리기 control을 표시하지 않는다. 이 Viewer 전용 표현은 다른 Post surface의 reveal 저장 상태를 변경하지 않는다.
- Viewer가 열린 뒤 background Gallery의 Sensitive 표시 상태가 바뀌어도 Viewer session을 자동 종료하지 않는다. 현재 Post에서 선택한 Media가 사라지거나 표시할 수 없게 되면 이전 이미지를 그대로 남기지 않고 modal 안에 안전한 unavailable 상태를 표시한다.
- PROD-650 Current의 Post 조회가 직전 결과를 다시 쓰거나, 조회 중·실패·재시도 중이거나, Post·Content·Media를 비워 돌려줘도 modal shell과 close control은 유지한다. 그 대체 표시는 안전한 한국어 상태 문구와 재시도만 제공하고 원문 오류나 권한 세부 정보를 노출하지 않는다.
- Target의 `Loading`·`Error`·`Unavailable`은 Post 조회가 막혔거나 선택한 Media를 표시할 수 없는 상태에 각각 canonical 상태 설명을 사용한다. `Error`만 조회 `다시 시도` action을 제공하며, 세 상태 모두 navigation·counter는 렌더링하지 않는다. Compact presentation은 현재 Post detail panel을, Wide presentation은 346px context rail을 세 상태에서도 유지한다. 일반 motion의 Loading spinner와 reduced-motion의 정적 `···`는 접근성 트리에서 숨기고 상태 제목을 한 번만 보조 기술에 전달한다.
- DSN-51 Mobile Figma에서 `Ready` surface 안의 개별 Media load 실패는 top-level `Error`가 아니다. 중앙 blocking state 대신 기존 공용 Danger Action Toast를 stage 하단에 지속 표시한다. Mobile Error consumer [`6665:55675`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=6665-55675)는 [`Toast 7380:55058`](https://www.figma.com/design/Erj975S6vVP8PlHQius801/KOSMO?node-id=7380-55058)의 `미디어를 불러오지 못했어요`와 `다시 시도`를 사용하며 modal chrome, 현재 index와 Post detail surface를 유지한다.
- PROD-650의 stage 중앙 inline fallback은 historical 표현이다. PROD-849의 Production 화면은 공용 surface의 지속 Danger Action Toast와 이미지별 재시도를 사용한다.
- 실패한 Media는 같은 위치에서 다시 시도할 수 있고, retry는 현재 index를 바꾸지 않는다.
- Viewer는 현재 선택 이미지의 로딩·오류·재시도 상태만 관리한다. 다른 이미지로 이동했다 돌아오거나 막혔던 조회가 복구되면 이미지를 새로 로드한다. 재방문과 조회 복구를 새 로드 기회로 취급하므로 세션 전체의 이미지별 오류 이력은 보존하지 않는다. 현재 이미지에 머무는 동안 실패 토스트는 image stage 하단에 지속 표시하며 명시적인 `다시 시도`를 제공한다. 전역 Toast slot과 분리해 다른 액션 알림이 retry를 덮어쓰지 않는다. 재시도·선택 Media 변경·차단 상태 전환과 Viewer를 떠날 때 토스트를 해제하고 기존 Toast motion을 재사용한다. 이전 요청의 늦은 완료·실패 응답은 현재 이미지를 변경하지 않는다. Post 조회 재시도와 이미지 재시도는 별개다.
- Content나 선택한 Media가 바뀌거나 일시적으로 비었다가 복구되면 이미지 요청·오류 상태를 초기화한다. 이때도 Viewer는 닫히지 않고 close control과 포커스를 유지한다.
- Compact 원문의 `더 보기` 필요 여부는 Content revision과 본문이 바뀔 때마다 다시 판정한다. 높이가 같은 다른 본문으로 바뀌어도 다시 판정하며, 이전 본문의 판정 결과가 새 판정을 덮지 않는다.
- Wide Web의 답글 조회가 loading 또는 실패해도 왼쪽의 선택 이미지와 modal chrome을 제거하지 않는다. 오른쪽 thread surface에서 기존 loading·error·retry 표현을 사용한다.
- 사용자에게 raw storage URL, 내부 오류 또는 authorization 세부 정보를 노출하지 않는다.

## Modal과 접근성

Viewer open 시 modal임을 전달하고 배경 Post surface를 focus와 interaction 대상에서 제외한다. Web에서는 초기 focus를 명시적인 close control로 이동한다. `Escape`, close control, Native back, iOS VoiceOver의 `onAccessibilityEscape`와 iOS·Android image stage의 빈 영역 단일 탭으로 Viewer를 닫을 수 있다. Web backdrop press도 Viewer를 닫되 image·detail panel과 modal 내부 control의 press는 backdrop dismiss로 전파하지 않는다. Backdrop press를 유일한 dismiss 수단으로 사용하지 않는다. Web에서는 닫힌 뒤 원래 선택한 gallery tile로 포커스를 돌려보낸다. tile이 사라졌다면 Viewer를 연 목록 또는 상세 화면의 안전한 포커스 대상으로 복귀한다. Native에서는 닫은 뒤 접근성 포커스를 수동으로 옮기거나 특정 요소로의 포커스 복귀를 요구하지 않는다. 닫을 때 route·browser history를 변경하지 않는다. 조회 중이거나 실패했거나 표시할 수 없어 Content 표시가 바뀌어도 modal shell·close control·Web 포커스 복귀 대상은 유지한다.

Close, 이전·다음, Error `다시 시도`, 더 보기·접기는 keyboard·touch·Screen Reader에서 같은 기능을 제공하고 role, accessible name, disabled·expanded 상태를 전달한다. 현재 위치 변경은 이미지의 accessible name과 별도로 인지 가능하게 알린다.

## PROD-853 공용 UI·Storybook 검증

아래 정적 component·Storybook 검증은 canonical Target의 disconnected shared surface만 증명한다.
black 70% overlay, canonical Media frame, 48×48 interaction target, 30px icon, 2.5 stroke,
Compact Post detail, Wide 346px full-height rail, 상태별 visibility와 비순환 boundary를 확인하지만 Gallery·permission·
Production 화면·데이터·route 연결이나 runtime 완료를 증명하지 않는다.
DSN-50·DSN-51의 Figma·문서 완료도 Production runtime이나 component 반영 증거로 사용하지 않는다.

- Component test는 Compact·Wide와 Ready·Loading·Error·Unavailable 상태, canonical frame·control geometry, 적용이 확인된 Media의 badge와 미적용·확인 불가에서의 생략, 상태별 navigation·counter·detail·rail visibility, Loading 단일 announcement·reduced-motion 정적 표시·Error retry, 1장·다중 위치와 비순환 경계를 확인한다.
- Storybook은 실제 `PostLayout` detail과 thread 맥락 표본, Controls/Actions, 390 Compact·1024/1440 Wide와 theme 상태, 적용·미적용·확인 불가 Media, 1장·다중 이미지, 첫·중간·마지막 위치와 Error 재시도를 확인한다. Sensitive 공개는 Gallery 진입 경계가 소유하며 Viewer 상태나 story로 복제하지 않는다. Media 저장·공유처럼 계약에 없는 action은 넣지 않는다.

## PROD-849 Production 후속 검증 경계

아래 자동화·runtime 항목은 PROD-849가 DSN-63 Target을 Production 화면에 이관하는 완료 기준이다.
Figma·Storybook 정적 완료를 현재 runtime 검증이나 component 반영 증거로 사용하지 않는다.

- Component·integration test는 Viewer session이 받는 화면의 Post와 Media 주인 Post와 선택 순번, 기존 Post 조회의 visibility 경계와 Media 주인 검증, Gallery에서 Viewer로의 교체와 Sensitive 권한 연결, 직전 결과 재사용·조회 중·실패·재시도와 Post·Content·Media가 비었을 때도 modal shell·close 유지, 같은 Content revision 복구 시 순번·원문 상태 유지와 이미지 새 로드, 다른 revision으로 바뀔 때 초기화와 원래 document 순번 unavailable, 이미지 주소가 바뀌면 이전 이미지를 남기지 않음, 선택 Profile·세션 전환 시 close와 진행 중 조회 폐기, 명시적 dismiss·Viewer 삭제 action·화면 이탈 종료를 확인한다. Web에서는 닫은 뒤 원래 선택 tile로 포커스를 돌려보내고 tile이 사라졌다면 Viewer를 연 목록 또는 상세 화면의 안전한 포커스 대상으로 복귀하는지 확인한다. Pure Repost Viewer의 Reply가 바깥 contentless Repost 기준으로 disabled이고 Repost·Reaction·Bookmark·More와 Media는 Source를 대상으로 하는지 검증한다. 목록·Quote·Repost·상세 표시 전환과 nested Viewer stack, Viewer 현재 Post의 Content Warning 공개 표현, 비순환 이전·다음, Alt Text·fallback과 counter, compact 원문 접기·펼치기·내용 높이 panel과 fixed Action Bar, 현재 Post Reply의 Viewer close→공용 modal 순서, Full wide bounded rail·원문 전체, route와 Viewer가 각자 가지는 추가 조회 상태·loading·error·retry와 Viewer 조회가 끝난 뒤의 끝 근접 재평가를 함께 확인한다.
- Web runtime은 full-viewport backdrop·modal 내부 pointer 격리, 외곽 inset/radius 없음, keyboard arrow, Escape, 배경 surface 비활성화, focus trap·복귀, route·history 유지와 `<768px`·`>=768px` layout을 관찰한다. Compact에서는 짧은 원문의 content-height panel과 `clamp(192px, 32vh, 240px)` 최대 높이·낮은 viewport에서의 고정 chrome 보존·text-only scroll·Action Bar 인접 배치를 확인한다. Wide에서는 full-viewport shell·`clamp(320px, 25vw, 350px)` rail과 남은 image 폭, Action Bar의 가로 overflow 방지, 오른쪽 독립 scroll, 현재 Post Reply의 Viewer close 뒤 공용 modal open과 focus 이동·복귀, reply pagination, Action Bar·reply interaction과 child overlay layering을 함께 확인한다.
- iOS runtime은 touch, swipe, close·back과 VoiceOver를, Android runtime은 touch, swipe, close·back과 TalkBack을 각각 확인한다.
- 자동화·Storybook·Web 관찰은 iOS·Android runtime 접근성 증거를 대체하지 않으며 결과를 PR에 구분해 기록한다.

## 제외 범위

Web Zoom·pan, Media 편집·crop·caption, 이용 조건 link 외 metadata 표시, gallery layout 변경, viewer route·deep link, Media 전용 action bar와 파일 공유·다운로드·기기 저장은 제외한다. 기기 저장은 플랫폼별 permission, 파일 전달 방식과 실패·재시도 UX가 별도 제품·기술 계약을 필요로 하므로 후속 범위에서 다룬다.
