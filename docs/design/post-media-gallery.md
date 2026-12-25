# Post Media Gallery

Post 목록과 상세는 Media가 본문 안에 놓인 순서를 그대로 따르는 공용 Media renderer를 사용한다. Gallery는 최대 4장을 Post 본문의 사용 가능한 폭 안에 배치하며 Home·Profile·상세나 Web·Android·iOS별로 다른 배치와 breakpoint를 두지 않는다. 예외는 상세 화면의 기준 게시물이며 [상세 기준 게시물](#상세-기준-게시물) 규칙을 따른다.

## 이미지 개수별 geometry

| 개수 | Gallery surface                                    | Tile 배치                                                                                            |
| ---- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1장  | 가로·정사각 원본은 원본 비율, 세로 원본은 최대 1:1 | 한 장을 surface 전체에 표시하고 세로 이미지는 중앙 `cover` crop                                      |
| 2장  | tile 사이 gap을 제외한 이미지 영역 2:1             | 같은 크기의 1:1 tile 두 개. 외곽 높이는 tile 한 변에서 파생하므로 최종 외곽 비율은 2:1보다 조금 넓음 |
| 3장  | 외곽 16:9                                          | 첫 이미지는 왼쪽 전체 높이, 두·세 번째는 같은 폭의 오른쪽 열 위·아래                                 |
| 4장  | 외곽 1:1                                           | 같은 크기의 2×2 tile                                                                                 |

다중 tile은 `spacing.sm` gap과 `radii.md` gallery radius를 사용하되 gallery 외곽 border는 사용하지 않는다. 이미지·loading·error fallback은 같은 tile 경계를 채우고 원본을 늘이거나 찌그러뜨리지 않은 채 `cover`로 crop한다. 한 tile의 상태가 바뀌어도 인접 tile의 순서와 gallery surface를 밀지 않는다.

## Filtered Media

- AI 학습방지 필터가 적용된 것으로 확인된 이미지에는 `Shield` passive badge를 tile의 오른쪽 위 `spacing.sm` inset에 표시한다. 기존 media overlay scrim, 고정 흰색 glyph, 16px icon과 rounded pill을 사용한다. 필터가 적용되지 않았거나 적용 여부를 알 수 없는 이미지에는 badge를 표시하지 않는다.
- Badge는 모든 플랫폼의 accessibility tree에서 장식으로 숨기며 별도 focus stop이나 활성화 동작을 만들지 않는다. Web에서는 hover하면 공용 [Tooltip](./tooltips.md)이 `AI 학습방지 필터가 적용되었어요. 이 표시는 나에게만 보여요.`를 별도의 정보 surface로 표시한다. 이 문구는 accessibility-hidden badge의 시각적 내용이 아니다. Native에서는 badge가 pointer 입력을 가로막지 않는다. 기존 Alt Text 또는 본문 안에 놓인 순서 fallback과 accessible image name의 `학습방지 필터 적용됨`은 유지하고, tile 활성화와 navigation은 기존 이미지 tile이 소유한다.
- Sensitive Media가 가려져 gallery tile을 표시하지 않는 동안에는 badge도 표시하지 않는다. Gallery에서 공개한 뒤 실제 이미지와 함께 표시한다.

## Sensitive Media

- 가림 상태에서는 이미지를 표시하거나 내려받지 않는다.
- 1장의 가림 surface는 1:1이고, 공개 뒤에는 위의 단일 이미지 비율을 사용한다.
- 2장은 정사각 tile에서 계산한 높이, 3장은 16:9, 4장은 1:1 surface를 공개 전후에 같게 사용한다.
- 가림 상태는 개별 gallery tile이나 내부 gap 없이 단일 placeholder로 같은 surface 높이만 예약하고, 공개 뒤에만 개수별 분할 gallery를 표시한다.
- 일반 목록·상세에서는 공개·다시 가리기 control을 같은 위치의 안정된 형제로 유지해 Web focus와 `expanded` 상태를 보존한다.
- 비대화형 Reply Composer 부모 preview는 같은 gallery geometry를 사용하지만 Sensitive 이미지를 가린 채 공개 control을 표시하지 않는다.

## 상호작과 접근성

일반 목록·상세의 공개된 정상 이미지 tile은 [Post Media Viewer](./post-media-viewer.md)를 여는 독립된 control이다. 선택한 tile이 본문 안에 놓인 순서가 viewer의 최초 위치가 되며, tile은 이미지 맥락과 viewer가 열린다는 목적을 함께 전달한다. Alt Text가 없으면 본문 안에 놓인 순서 기반의 `N번째 첨부 이미지`를 사용한다. 비대화형 Reply Composer 부모 preview는 같은 geometry만 사용하고 viewer를 열지 않는다.

일반 목록·상세의 Sensitive 공개·다시 가리기와 실패 이미지 재시도는 독립된 control이다. 기존 role, accessible name, state, keyboard·touch 입력을 유지하고 실행할 때 주변 Post navigation을 함께 실행하지 않는다. 비대화형 부모 preview의 error fallback은 같은 tile에 남지만 재시도 control을 제공하지 않는다.

현재 표시 URL이 있고 interactive여서 재시도할 수 있는 오류 fallback은 단일·다중 이미지 모두 시각 오류 설명을 생략하고, 영향받은 이미지 맥락이 포함된 accessible name과 재시도 control만 표시한다. 재시도 control은 48 logical unit 높이를 사용하며 분할 tile에서는 전체 높이가 tile 안에 남아야 한다. URL이 없거나 비대화형 부모 preview여서 재시도할 수 없는 fallback은 기존 오류 설명을 계속 표시한다.
동일한 이미지 URL의 재시도는 이미 확인한 비율을 유지하며, 아직 비율을 확인하지 못한 단일 이미지는 1:1로 표시한다.

## 상세 기준 게시물

상세 화면의 기준 게시물은 이미지 개수와 관계없이 본문 순서대로 세로 한 줄에 쌓는다. 조상 게시물, 답글, 목록 행, Profile 목록, Quote와 Repost 원본 미리보기는 위의 grid를 유지한다.

- 폭과 비율: 본문의 사용 가능한 폭 전체를 쓰고 각 이미지를 원본 비율로 표시한다. 세로 원본도 1:1로 제한하지 않고 crop하지 않으며 높이 상한을 두지 않는다.
- 간격과 모양: 이미지 사이 간격은 `spacing.sm`, 각 이미지의 radius는 12다. 전체 gallery 외곽 border는 없다.
- 비율 확인 전: thumbhash가 있으면 근사 비율로, 없으면 1:1로 자리를 잡고 load가 끝나면 실제 원본 비율로 보정한다. 이때 높이가 바뀔 수 있다.
- Sensitive Media: 가림 상태에서는 개수와 관계없이 1:1 placeholder 하나만 두고 이미지를 내려받지 않는다. 공개하면 세로 배치로 바뀌며 높이가 달라진다.

## 검증 경계

- 자동 검증은 1·2·3·4장의 구조·순서·surface·tile geometry, 단일 이미지 비율, 필터 적용이 확인된 이미지의 badge 표시와 미적용·확인 불가 이미지의 badge 생략, 기존 viewer 열기 동작, Sensitive 이미지의 미표시와 공개 전후 surface, error·retry 격리와 비대화형 예외를 확인한다. 상세 기준 게시물의 세로 배치와 load 뒤 비율 보정도 같은 방식으로 확인한다.
- Storybook은 일반 Post 폭과 compact viewport에서 1·2·3·4장, 필터 적용·미적용·unknown Media, Sensitive, 부분 로딩 실패와 Reply 부모 preview를 확인한다. 현재 a11y 실행은 `color-contrast`를 제외하므로 전체 WCAG 적합성 증거가 아니다.
- Web runtime의 keyboard·focus·pointer 관찰은 iOS VoiceOver·touch와 Android TalkBack·touch 결과를 대체하지 않는다. 자동화와 플랫폼별 runtime 증거를 PR에 구분해 기록한다.

## 제외 범위

Viewer 내부 탐색·원문 panel·Action Bar·modal lifecycle은 [Post Media Viewer](./post-media-viewer.md)가 소유한다. zoom·pan, Media 파일 다운로드·공유, Composer 업로드·선택, Reply·Quote 전용 layout, Media URL·권한·metadata와 서버 쪽 계약은 gallery의 소유가 아니다.
