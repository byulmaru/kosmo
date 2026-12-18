# Post Content 객체

## 정의

Post Content는 Post의 작성 내용을 한 시점에 보존하는 immutable revision이다. Content Warning, 본문과 그 안의 Mention
identity, Sensitive Media, 순서가 있는 Media 참조와 Hashtag 관계를 소유한다. 현재 Mentioned Profile 집합은 Post가
소유하며 [ADR 0032](../decisions/0032-current-post-mentions-from-body-nodes.md)를 따른다. Post는 현재 Post Content를
가리키며, 작성 내용을 수정하면 기존 revision을 바꾸지 않고 새 Post Content를 만든다.

Link Preview는 작성 내용이 아닌 현재 Post Content의 표시용 derived metadata다. 현재 revision의 본문에서 파생하지만
immutable content document와 분리해 저장·갱신하며, metadata를 갱신해도 revision이나 원문 본문을 바꾸지 않는다.

## 속성

| 속성             | 타입/nullability | 검증 정책                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 존재 조건 | 조회 조건           | 조회 권한 |
| ---------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------- | --------- |
| Content Document | Versioned JSON   | Schema Version, summary, body로 이루어진다. Schema Version은 호환되지 않는 schema 변경의 버전이며 revision 번호가 아니다. V1 summary는 nullable Plain Text Content Warning이고 body는 ProseMirror document다. V1은 기존 paragraph/text/hard-break/link와 additive한 Media·Hashtag node를 지원하며, 저장된 Profile과 일치하는 typed·selected Local Mention과 검증된 inbound typed Mention을 additive node로 보존한다. Local Post의 summary와 authored body Plain Text 합계는 500자 이하이며 Media가 없으면 body가 비어 있을 수 없다 | 항상      | Post 조회 정책 통과 | 없음      |
| 생성 시각        | 시각, 필수       | revision 생성 결과로 기록하며 변경 불가                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 항상      | Post 조회 정책 통과 | 없음      |

V1 Media node는 참조 Media 하나를 가리키며 body 안의 위치가 표시 순서를 결정한다. 하나의
document는 Media node를 최대 4개 가질 수 있다. V1 document 전체에 하나인 Sensitive Media 표시는 모든 Media node의
가림 표시에 함께 적용하며 값이 없으면 가리지 않는다. Media node, document의 Sensitive Media 표시와 같은 이전 document의 의미를
바꾸지 않는 확장은 V1에 additive하게 추가할 수 있다. 기존 필드나 node의 의미 변경, 제거, 이름 변경, Media 참조
형식 변경 또는 호환되지 않는 canonicalization 변경에만 새 schema version을 사용한다.
Media 첨부 기능이 아직 배포되지 않은 출시 전 단계에서 제거한 V1 초안의 Media node Alt Text 값은 외부 호환
계약으로 보지 않으며, Media 소유로 바로잡기 위해 V2를 만들지 않는다.

Plain Text는 body에서 결정적으로 파생되는 읽기·검색·접근성용 파생값이며 별도 canonical 저장값이 아니다.

### 원격 본문 커스텀 이모지

새로 수집하는 Remote Note의 본문 커스텀 이모지는 해당 Note에 포함된 이모지 정보와 본문 표현을 연결해 보존한다.
이름이 같아도 다른 서버 또는 다른 Note의 이모지로 대체하지 않으며, 해당 Note가 제공한 원격 이미지 URL을 직접 사용한다.
자격 증명이 없는 절대 HTTPS URL만 이미지 대상으로 사용한다. 같은 Note에서 하나의 이름에 서로 다른 이미지 URL이
연결되거나 필요한 정보가 없으면 임의의 이미지를 고르지 않고 원래 shortcode 또는 사용 가능한 대체 텍스트를 유지한다.

V1 본문에는 shortcode를 일반 text로 유지하고, 해당 Note의 매칭된 `{ shortcode, url }` 목록을
`body.attrs.customEmojis`에 보존한다. 새 node나 mark를 추가하지 않아 구 reader에서도 본문·CW·Media와
`sensitiveMedia` 가림 상태를 유지한다. 읽을 수 없는 이모지 부가 정보는 무시하고 나머지 본문을 보존한다.

이미지가 로딩 중이거나 실패하면 텍스트를 표시하고, 로드에 성공하면 같은 본문 위치에 이모지 이미지를 표시한다.
이모지만 있는 본문도 읽을 수 있어야 하며 Plain Text 표현에는 shortcode를 보존한다. Content Warning으로 가려진
본문의 이모지는 공개 전까지 이미지를 요청하지 않는다. 이모지의 유효성이나 이미지 서버의 실패가 본문 전체의
표시 또는 다른 정상 콘텐츠의 수집을 실패시키지 않아야 한다.

이미지 자산을 서버에서 복제하거나 proxy하지 않으므로 독자의 네트워크 정보가 원격 이미지 제공 서버에 전달될 수 있다.
저장된 본문 참조는 revision에 남지만 원격 이미지 자체는 이후 변경되거나 삭제될 수 있다. 조회 시 원격 Note를
fetch하거나 refresh하지 않으며, 기존 게시물의 재수집·backfill, inbound Update, 닉네임 이모지, 로컬 이모지 등록·관리와
EmojiReact/Like 반응 프로토콜은 이 범위에 포함하지 않는다. 기존 CW·공개 범위·Mention·Hashtag·Media 정책을 유지한다.

로컬 Post 본문에서 Hashtag는 본문 text를 보존한 채 해당 occurrence와 공통 Hashtag identity를 연결한다. Post·Reply·Quote 작성은
바깥 공백 제거 → 선택적 앞 `#` 하나 제거 → Unicode NFKC → locale 비종속 소문자화한 이름이 Unicode Letter (`L`)·Number (`N`)
또는 `_`로만 이루어지고 Unicode code point 기준 1–64자일 때 Hashtag로 인식한다. `#`는 이 이름 길이에 포함하지 않으며 숫자만 있는
이름도 허용한다. 괄호 안의 `(#tag)`는 인식하지만 단어 중간의 `abc#tag`와 URL fragment는 인식하지 않는다. 64자를
초과하거나 문법에 맞지 않는 occurrence는 잘라내거나 작성 전체를 거부하지 않고 원래 본문 text 그대로 남긴다.
같은 identity가 본문에 반복되면 각 occurrence의 표기와 위치를 보존하고, revision에는 해당 identity와의 관계를 한 번만 둔다.

기존 활성 Local Post 콘텐츠 재처리는 현재 Post Content revision의 저장 document에 현재 콘텐츠 처리 규칙을 적용한다.
현재 처리 규칙은 본문 Hashtag를 발견하고 Hashtag 관계를 맞춘다. 원문 입력은 따로 저장하지 않으므로 재처리는 작성
시점의 전체 본문 해석을 다시 적용하지 않으며 Mention을 다시 찾거나 확인하지 않고 원격 원본을 가져오지 않는다.

재처리 대상은 운영자가 지정한 Post로 한정하며 Post Content를 직접 지정받지 않는다. 각 처리 시도는 그 시점의
해당 활성 Local Post의 Current Post Content를 읽어 원자적으로 처리한다. 시도 사이에 Current Content가 바뀌면 다음 시도는
새 Current Content를 처리하고, 이미 같은 content와 관계가 반영된 상태면 새 revision을 만들지 않는다.

원본 revision은 바꾸거나 삭제하지 않는다. 새 revision은 처리한 document나 관계가 달라질 때만 만들며, 원래 body
text와 처리 대상이 아닌 document node, 기존 Mention node, Post의 현재 Mentioned Profile 집합, Content Warning, Sensitive Media와 Media 참조를
보존한다. Hashtag 관계는 결과 document의 기존·신규 Hashtag node에서 계산하고 document에 없는 기존 관계는 새
revision에 복사하지 않는다. revision 생성 시각은 재처리 시각으로 기록한다. 새 revision, 보존할 관계와 Post의
Current Content 교체는 원자적으로 함께 반영한다. Current Content가 처리 중 바뀌면 전체를 되돌려
부분 변경이나 오래된 revision 덮어쓰기를 막는다. 처리 결과와 현재 값이 같으면 새 revision을 만들지 않는다.
Post identity, Post 생성 시각, Author, Visibility와 그 밖의 관계는 바뀌지 않는다. 이 내부 재처리는 본문에서 Mention 대상을 다시
계산하지 않으며 현재 Mentioned Profile 집합을 저장된 그대로 보존한다. 새 revision을 만들더라도 새 작성물 규칙을
과거 내용에 소급 적용하지 않는다. 재처리로 만든 revision도 수정 이력에 별도 항목으로 나타난다([ADR 0036](../decisions/0036-post-content-revision-history.md)).

Remote Note 수신은 embedded typed ActivityPub `Hashtag`의 이름과 변환한 본문의 `#` token이 공통
Hashtag 정규화 identity로 일치하는 occurrence만 Hashtag node와 관계로 저장한다. 본문 표기만으로는 연결하지 않으며,
typed `Hashtag`가 가리키는 URL은 identity 입력으로 사용하거나 가져오지 않는다. 원격 이름에는 Local 작성의 64 code point와 문자
문법 제한을 적용하지 않고, 연결한 node는 본문 occurrence의 정확한 token을 보존한다. 같은 identity가 반복되면 각
occurrence를 보존하고 관계는 한 번만 저장한다. 같은 원격 Note identity로 중복 수신한 ActivityPub `Create`는 처음 저장한 Content와
관계를 유지하고 새 revision을 만들지 않는다. 이 동작은 새 Remote Note revision 생성에만 적용한다. 같은 원격 Note identity의 `Update(Note)`는 저장된 Remote Post에 대해
[ADR 0034](../decisions/0034-remote-post-content-edit-update-note.md)의 규칙으로 새 revision을 만들 수 있으며, Remote
revision backfill은 포함하지 않는다.

500자 작성 제한은 Local Post의 작성 내용에만 적용하며, Content Warning summary와 body Plain Text의 합계를
Unicode code point 기준으로 계산한다. Remote Post는 정규화한 summary와 body Plain Text의
UTF-16 code unit 길이 합계가 10,000자 이하일 때 수신할 수 있다. 정확히 10,000자는 허용하며 초과하면
원문을 자르지 않고 해당 Note 전체를 무시한다. 기존에 저장된 Post와 revision은 변경하지 않는다.
길이는 기존 canonical Plain Text 변환이 만드는 줄바꿈을 포함하며 HTML markup, Media와 표시용 구분자는
포함하지 않는다. Quote의 원문인 Remote Post에도 같은 원격 기준을 적용한다. Local Quote 자체의 작성 내용은
로컬 제한을 따르고 참조하는 원격 원문의 길이는 합산하지 않는다.
원격 수신의 입력 byte, HTML 구조, 저장 document와 hydration 응답 크기를 보호하는 자원 한도는
이 문자 수 정책과 구분한다. 문자 수 검사만으로 파싱이나 네트워크 자원 소비가 제한되지는 않는다.

새 Local Post·Reply·Quote와 수신하는 Remote Note는 Content Document body에 새 Mention node를 최대 16개까지 저장할
수 있다. 같은 Profile의 반복 출현도 각각 세며 중복을 제거한 관계 수는 한도 계산에 사용하지 않는다. 각 node의
handle snapshot은 검증된 Profile의 `relativeHandle`에서만 가져오고 username 부분은 최대 64자다. 선행 `@`와
qualified handle의 `@domain` 부분은 이 64자 username 상한에 포함하지 않는다.
새 Local Content가 17번째 matched Mention node를 만들거나 snapshot username이 64자를 넘으면 작성 요청 전체를
검증 오류로 거부한다. Inbound Note가 17번째 matched Mention node를 만들거나 snapshot username이 64자를
넘으면 부분 저장이나 자르기 없이 Note 전체를 거부한다. 일치하지 않은 authored token이나 inbound anchor는 기존처럼
일반 text 또는 link로 남고 한도에 세지 않는다. Inbound typed Mention identity만으로는 현재 Mentioned Profile 집합을
만들지 않으며, body node가 실제로 검증되어 저장될 때만 그 identity가 집합에 포함된다. 이 한도는 새로 저장하는 body node에만 적용한다.

ActivityPub 표현은 Content Document의 저장 구조를 그대로 직렬화하지 않는다. paragraph, text, hard break와
link는 Media node를 제외한 안전한 HTML로 ActivityPub Note 본문에 투영하고, Media node는 document 순서대로
Note 첨부의 `Image`로 투영한다. Media identity는 외부에 노출하지 않고 조회 시점에 접근 가능한 Media URL과
MIME type으로 바꾸며 Media의 nullable Alt Text는 Image의 사람이 읽을 수 있는 이름으로 제공한다. document의
Sensitive Media 표시는 지원하는 ActivityPub sensitive 속성으로 투영한다. 내부 document의 정확한 Media 삽입
위치는 첨부만 해석하는 ActivityPub 수신자에게 보존되지 않는다.

Local ActivityPub Note의 Hashtag occurrence는 authored token을 보존한 링크로 공개 Hashtag 게시글 목록을 가리킨다.
각 고유 Hashtag identity는 같은 URL을 가리키는 typed ActivityPub `Hashtag` metadata로도 제공하며, metadata name은
`#`와 저장된 Display Hashtag Name을 결합한다. 본문에 같은 identity가 반복되면 각 링크를 유지하고 metadata는 한 번만 제공한다.

ActivityPub 원격 Note 수신은 지원 가능한 embedded typed Image attachment 중 원래 순서의 앞 4개를 Remote
Media와 같은 순서의 Media node로 투영하고 초과분은 무시한다. Image name은 해당 Media의 nullable Alt Text로
보존한다.
본문이 없어도 하나 이상의 유효한 Image가 있으면 빈 paragraph와 Media node를 가진 contentful revision으로
저장할 수 있다.

## 관계

| 관계             | 대상                    | 방향                    | cardinality | 존재 조건                                                                                     | 조회 조건           | 조회 권한 |
| ---------------- | ----------------------- | ----------------------- | ----------- | --------------------------------------------------------------------------------------------- | ------------------- | --------- |
| Post             | [Post](./post.md)       | Post Content -> Post    | 1 -> 1      | 항상                                                                                          | Post 조회 정책 통과 | 없음      |
| Referenced Media | [Media](./media.md)     | Post Content -> Media   | 1 -> 0..4   | document에 Media node가 있을 때                                                               | Post 조회 정책 통과 | 없음      |
| Hashtag          | [Hashtag](./hashtag.md) | Post Content -> Hashtag | 1 -> 0..N   | Local 본문 규칙으로 인식되거나 Remote Note의 typed Hashtag name과 본문 occurrence가 일치할 때 | Post 조회 정책 통과 | 없음      |

Referenced Media는 Content Document의 Media node가 소유하는 revision 관계다. 같은 관계를 별도 목록으로
두 번째 원천처럼 저장하지 않는다. Post Content를 만들 때 서버는 각 Media 참조의 존재,
Source=Local, State=Ready와 Upload Account 조건을 검증한다. Media의 물리 삭제는 과거 revision 참조를
깨뜨리지 않는 별도 lifecycle 계약이 생기기 전까지 제공하지 않는다.

새 Local 작성물(새 Post·Reply·Quote와 작성자 Post Content 수정) 및 새 Remote Note 수신의 현재 Mentioned Profile 집합은 실제 검증된 body Mention node가
가리키는 Profile만으로 정한다. 각 revision은 해당 identity node를 보존하며, 현재 Post 관계는 Profile당 한 번만 포함한다. Local 작성은
bare handle과 configured Local domain을 configured Local Instance에서만 찾고, qualified remote handle은 이미 저장된 ActivityPub Profile에서만 찾는다. 작성 중 원격 Profile을 확인하거나 가져오지 않는다. Unknown, malformed, ineligible token은 일반 text로 남는다. 실제 작성 Profile 기준으로 typed·selected target의 visibility를 검증하며 Block 관계는 Mention 생성 조건이 아니고, 명시적으로 선택한 범위가 본문과 일치하지 않거나 selected target을 이용할 수 없으면 Post 전체를 거부한다. 같은 Profile이 여러 번 나타나면 각 Mention node는 남는다. Local authored body text는 문서 검증과 Content Warning summary에 더할 Unicode code point 길이 계산에 사용하고 저장하지 않는다. Authored token과 선택 Mention
range는 기존대로 본문 기준 검증을 통과해야 하며, token 원문은 snapshot 출처가 아니다. inbound typed Mention identity는 기존 대응 규칙으로 검증하되, 실제 body node가 만들어지지 않으면 현재 Post 집합에 포함하지 않는다. 두 작성 경계 모두 canonical Mention node에 가리키는 Profile identity와
optional handle snapshot을 둔다. handle snapshot은 검증된 Profile의 `relativeHandle`에서만 가져오는 node 생성 시점의 값이며,
identity나 관계 입력으로 사용하지 않는다. Inbound anchor label과 ActivityPub `Mention` tag의 이름은 이 값을 채우지 않는다. 원문 anchor의 표시
문자열은 수신 중 느슨한 자원·길이 한도를 계산하는 동안만 사용할 수 있고 canonical document, 관계, API 응답 또는
표시 입력으로 저장하지 않는다. 본문 text 표현은 현재 변환에 사용할 수 있는 Profile `relativeHandle`을 우선하고, 없으면
node의 handle snapshot, 둘 다 없으면 기존 `@알 수 없는 사용자`를 사용한다. Mention 전용 표시는 표시 대상 revision의 body node가
가리키는 Profile을 조회하고 기존 Profile visibility 조건을 적용한다. Profile을 조회 정책상 반환할 수 없으면 node의
handle snapshot을 사용하지 않고 Profile 이동 없는 `@알 수 없는 사용자`를 표시한다. 표시 identity의 원천은 revision document이며, Post의
현재 Mentioned Profile 집합은 접근 정책에 사용한다.
HTML 표현이 node의 handle snapshot을 사용할 때는 HTML escape 처리한 plain text로 내보내며, link URL이나 ActivityPub `Mention` tag를 만들지 않는다.

Hashtag 관계는 각 Post Content revision에 속한다. 새 Local 작성에서는 본문의 인식된 occurrence에 해당하는 canonical identity만
연결하며, Remote Note 수신에서는 typed Hashtag metadata와 일치하는 본문 occurrence의 identity만 연결한다. 본문에 반복된
occurrence는 표시 시 각각 유지한다. Hashtag 관계와 node는 Content와 함께 생성되고 Current Content 교체와 같은
원자적 저장 결과에 포함된다. 일부 관계나 본문만 남는 작성은 허용하지 않는다.

수신한 typed ActivityPub `Mention`이 가리키는 URI는 저장된 ActivityPub identity와 Profile의 대응으로 안정적인 Profile identity를 먼저 확인하며, identity
검증은 본문 HTML 변환과 독립적으로 수행한다. 이 검증 결과만으로 현재 Mentioned Profile 집합을 만들지는 않는다. 이미 알려진 Local/Remote Profile은 기존 대응을 그대로 사용한다. 알려지지 않은 원격
대상은 Note당 최대 32개의 고유 ActivityPub URI까지 typed `Mention`이 가리키는 URI로 확인해 Remote Profile로 등록할 수 있다. 한도 내 대상의 원격 조회는
모두 동시에 시작하며, 각 조회는 Note별 하나의 공통 30초 제한을 공유한다. 제한시간이 끝나면 진행 중인 원격 조회를 중단한다.
이미 시작한 Remote Profile 저장은 제한시간 뒤에도 완료될 수 있다. Note 수신의 기존 결과와 제한은 유지하되, 현재 Mentioned Profile 집합에는 실제 검증된 body node의 identity만 포함한다. 한도를 넘거나
개별 확인이 실패한 대상도 건너뛴다. body anchor href와 ActivityPub `Mention` tag의 이름은 Profile identity 조회나 원격 조회 입력으로 사용하지 않는다. Local
Profile은 Active Local Instance의 신뢰된 canonical origin과 기존 `/@{encodedHandle}` 규칙으로 만든 human Profile URL을 사용할 수 있다. Remote Profile은 기존 원격
Profile 등록·갱신이 같은 원격 Profile 문서의 Profile URL에서 저장한, host가 있는 HTTP(S) Profile URL alias가 있을 때만 그 alias를 추가 허용 URI로 사용한다. 본문 anchor
href가 확인된 Profile의 ActivityPub URI 또는 이 허용 URL과 정확히 일치할 때만 그 Profile을 가리키는 Mention node로 표현할 수 있다. 알 수 없거나
불일치한 anchor는 ActivityPub `Mention` tag의 이름, handle 또는 표시 문자열과 관계없이 안전한 일반 link 또는 표시 text로 보존한다. 서로 다른 Profile이 같은
허용 URL을 공유하면 해당 anchor는 일반 link/text로 남긴다.

이미 알려진 Remote Profile의 alias가 없거나 형식이 잘못되었으면 본문 일치 확인은 ActivityPub URI만 사용하며, Mention 수신이 해당 Remote Profile을 다시
가져오거나 갱신해 저장된 Profile URL alias를 채우지 않는다. 별도의 기존 원격 Profile 등록·갱신은 alias를 갱신하거나 제거할 수
있다. 제한적으로 확인한 미확인 원격 대상의 개별 실패나 한도 초과는 그 대상만 건너뛴다. typed `Mention`이 가리키는 URI로 확인한 identity는
본문 anchor가 기존 정확 일치 검증을 통과해 body node로 표현될 때만 현재 Post 집합에 포함한다. ActivityPub URI·저장된 alias와 원문 표시 문자열은 Content Document에 저장하지 않는다.
새 Local 작성 Content와 새 Remote Note 수신의 현재 집합은 body node identity에서 정하고, 기존 Post 집합은 본문에서 다시 계산하지 않는다. Note 수신은 이미 저장된 Post Content나 현재 집합을 소급 변경하거나 운영자·일괄 backfill을 수행하지 않는다.
document, Post의 현재 집합 또는 Current Content 교체 중 하나라도 저장되지 않으면 전체를
되돌려 일부 관계만 남기지 않는다.

## 행동

| 행동              | 행동 주체 Profile | 대상 객체 | 입력값                                                                             | 권한                            | 조건                                                                                                                                                                                                                                                              | 결과                                                                                                                                                |
| ----------------- | ----------------- | --------- | ---------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Post Content 작성 | Profile           | Post      | Content Warning, 본문, typed handle·선택 Mention 대상, Sensitive Media, Media 목록 | `Account.Active`, `Post.Author` | Post가 Active이고 Content를 가지며 입력 document가 현재 schema와 길이·Media·typed/selected Mention 검증을 통과한다. 로컬 본문 Hashtag는 위 로컬 작성 규칙을 따른다. 참조한 Local Media의 Upload Account가 요청 Account와 같다                                     | 기존 revision은 유지되고 새 immutable Post Content, Hashtag 관계와 body node identity에서 파생한 Post의 현재 Mentioned Profile 집합이 함께 반영된다 |
| Remote Note 수신  | Remote Profile    | Post      | ActivityPub Note, embedded typed Hashtag metadata                                  | 기존 Remote Note 수신 정책      | typed Hashtag name과 공통 정규화 identity가 일치하는 body occurrence가 있을 때만 Hashtag를 연결한다. inbound `Update(Note)`는 저장된 Remote Post에 대해서만 [ADR 0034](../decisions/0034-remote-post-content-edit-update-note.md)의 규칙으로 새 revision을 만든다 | 새 immutable Post Content, 일치하는 Hashtag 관계와 실제 검증된 body node에서 파생한 Post의 현재 Mentioned Profile 집합이 함께 반영된다              |

본문, Content Warning, Sensitive Media, Media의 추가·제거·순서 또는 Media 자체 교체 중 하나라도
바뀌면 새 Post Content를 만든다. 이미지 교체는 먼저 새 Local Media를 Ready로 만든 다음 그 Media를 참조하는 새
revision을 만드는 행동이다. 이전 revision은 이전 Media 참조를 그대로 보존한다.

AI 학습 방지 필터 선택은 Content Document의 속성이 아니며 새 Local Media에 적용된다. 처리 정책은 [Media 객체](./media.md)에
두며, Post Content는 처리 결과가 반영된 Media만 참조한다.

ActivityPub `tag`의 typed `Mention`은 앞서 정의한 identity 확인으로 알려진 Local/Remote Profile을 검증하는 데 사용한다.
확인된 identity만으로는 Post의 현재 Mentioned Profile 집합을 만들지 않으며, 실제 body Mention node로 표현되어야 한다. body node는 anchor href가 확인된 ActivityPub URI,
기존 원격 Profile 등록·갱신으로 저장한 Profile URL alias 또는
Local Profile의 신뢰된 공개 Profile URL과 정확히 일치할 때만 만든다. 이 URL들이 일치하지 않으면 anchor는 안전한 일반 link 또는 표시
text로 보존한다. `Mention` tag의 이름, handle, 본문 표시 문자열은 Profile identity 조회·원격 조회나 body Mention identity 확인에 사용하지 않는다.
일반 link/text와 ActivityPub 수신 주소(`to`/`cc`)는 Mention 관계 입력이 아니다. body anchor가 일치하지 않으면 typed identity에서 확인한 Profile은 Post의
현재 집합에 포함하지 않는다. Remote Profile alias는 기존 원격 Profile 등록·갱신이 원격 Profile 문서에 직접 광고된, host가 있는 HTTP(S) URL을 저장한 경우에만 사용하며,
알려진 Remote Profile의 alias가 없으면 본문 일치 확인은 ActivityPub URI만 사용한다. Mention 수신은 알려진 Remote Profile을 다시 가져오거나 갱신하거나 저장된
Profile URL alias를 채우지 않는다. 서로 다른 Profile이 같은 허용 URL을 공유하면 해당 body anchor는 첫 일치를 고르지 않고 안전한 일반 link/text로
낮춘다. 수신한 URI, Profile URL alias와 원문 표시 문자열은 저장 전에만 사용하고 canonical
document에는 보존하지 않는다. 제한된 확인 뒤에도 확인되지 않거나 형식이 잘못된 typed Mention은 관계를 만들지 않으며, 본문 URL 불일치만으로
이미 확인된 typed identity를 미확인으로 낮추지 않는다. Mention 수신은 이미 저장된 기존 글을 수정하거나 운영자·일괄 backfill을
수행하지 않는다. body Mention node의 optional handle snapshot은 일치가 확인된 Profile의 `relativeHandle`에서만 파생하며,
anchor label이나 `Mention` tag의 이름은 사용하지 않는다. Mention 전용 표시의 문자열은 같은 revision의 Profile `relativeHandle`에서 파생하며,
Profile을 조회할 수 없으면 비링크 `@알 수 없는 사용자`를 표시한다.

Alt Text 변경은 Media metadata 갱신이며 새 Post Content revision을 만들지 않는다. 같은 Media를 여러 Post
Content가 참조한 상태에서 Alt Text를 다시 입력하는 것은 정상적인 작성 흐름은 아니지만 금지하지 않는다. 발생하면
Media의 최신 Alt Text가 그 Media를 참조하는 모든 Post에서 보인다.

이 수정 행동은 revision 모델이 보존하는 별도 제품 capability이며 현재 Post Composer 이미지 업로드 계약이
제공하지 않는다. 작성자 수정, 동시 수정 정책과 ActivityPub `Update(Note)` 전달은 [ADR 0033](../decisions/0033-author-post-content-edit-update-note.md)가 정의한다. 수신한 `Update(Note)`로 저장된 Remote Post를 갱신하는 규칙은 [ADR 0034](../decisions/0034-remote-post-content-edit-update-note.md)가 정의한다. 구 reader의 본문 text 보존은 기존 본문 text 대체 표시를 재사용해 검증하며, link 클릭
동작과 문단 구조의 일시적 저하를 허용하고 Media와 Content Warning은 유지한다. 서버의 본문 파생값부터 구 reader
표시까지 글자·Media·Content Warning 보존을 검증한 뒤, 현재 Post Content V1에 additive한 Mention node 저장을
활성화한다. 이 change에서는 document schema version을 올리거나 V1/V2 동시 읽기 또는 document version 변환을 도입하지 않으며,
handle snapshot 없이 Profile만 가리키는 기존 Mention node는 유효하게 유지하고 별도 backfill을 하지 않는다. Mention node는 가리키는 Profile identity와 optional
handle snapshot만 저장한다. handle snapshot은 본문 해석 시점에 확인된 Profile `relativeHandle`의 값이며 수신한 대상·anchor URI는
저장 전 검증에, 원문 표시 문자열은 느슨한 자원·길이 한도 계산에만 사용한다.

## 조회 정책

- Post의 일반 조회와 배포는 현재 Post Content만 사용한다.
- V1 읽기에서는 알 수 없는 block·inline node와 그 자손을 생략하고, 아는 형제 node의 순서와 내용을 유지한다. 알 수 없는 node 내용은 표시하지 않는다. 이 읽기 결과에서도 Content Warning, 알려진 순서의 Media 참조와 Sensitive Media 표시는 유지한다.
- Post의 Hashtag 집합은 Current Post Content의 revision-owned 관계에서만 투영한다.
- 현재 Post Content의 Referenced Media는 body의 Media node 순서로 제공한다.
- 현재 발행 Post Content는 nullable Link Preview metadata를 함께 제공할 수 있다. Link Preview는 소유 Post의 조회 정책과
  Content Warning 경계를 따르며, 값이 없거나 조회에 실패해도 Post Content·본문·Referenced Media의 조회를 실패시키지 않는다.
- Post의 현재 Mentioned Profile 집합은 Post가 소유한다. 새 Local 작성 또는 새 Remote Note 수신에서는 실제 검증된 body node의 Profile identity만 집합에 포함하고, 기존 집합은 저장된 그대로 유지한다. 내부 Hashtag 재처리는 새 revision을 만들더라도 이 집합을 보존한다. 구 reader가 지원하지
  않는 Mention을 받아도 본문 text를 보존해 읽을 수 있는 호환 경계를 먼저 검증하며, Mention 저장 활성화는 그
  검증 뒤에 수행한다. 구 reader에서는 일시적으로 link 클릭 동작과 문단 구조가 저하된 plain text 표시를 허용하고,
  Media와 Content Warning은 유지한다. 이 경계는 기존 본문 text 대체 표시를 재사용하며, 서버의 본문 파생값부터
  구 reader 표시까지 글자·Media·Content Warning 보존을 검증한 뒤, 현재 Post Content V1에 additive한 Mention node
  저장을 활성화한다. 이 change에서는 document schema version을 올리거나 V1/V2 동시 읽기 또는 document version 변환을 도입하지 않는다.
  Mention의 전용 표시·Profile 이동은 [Post Content Mention renderer](../../design/post-content-mentions.md) 계약에 둔다.
  Mention 전용 표시는 표시 대상 revision의 document에서 Mention node identity를 읽고 기존 Profile visibility 조건을 적용한다. 같은 revision의
  Mentioned Profile 관계를 표시 원천으로 요구하지 않으며, 조회 가능한 Profile은 기존 KOSMO Profile 화면으로 이동시킨다.
  저장 후 Profile을 조회할 수 없거나 Profile이 삭제되면 `@알 수 없는 사용자`를 표시하고 link 없이 유지하며,
  Mention 관계가 Post Visibility·Post Eligibility를 넓히지 않는다. Post의 Mentioned Profile 조회는 기존 Profile visibility
  조건(Profile이 `ACTIVE`이고 소속 Instance가 `SUSPENDED`가 아님)을 사용하며, viewer별 Profile Domain Block 정책을
  이 관계에서 새로 조합하지 않는다. 본문 누름 동작과 부모 Post 이동은 유지하되, 활성
  Mention link를 누르면 본문 누름 동작과 부모 Post 이동이 함께 실행되지 않는다.
  Post 접근과 현재 대상 집합은 Post의 현재 정책을 따르며 revision identity로 권한을 부여하지 않는다. 과거 revision 조회는 [ADR 0036](../decisions/0036-post-content-revision-history.md)에 따라 Post를 볼 수 있는 요청자에게만 제공하며, 복원 UI는 추가하지 않는다.
  구 reader 2.x 호환성 증거는 별도의 보류된 확인 조건으로 기록하고 Mention 전용 표시 완료를 막는 조건으로 사용하지 않는다.
- Post Content의 Referenced Media 조회는 소유 Post의 조회 정책을 통과한 경로에서 실제 Media를 반환하며 Media 표시 값 조회
  권한을 함께 준다. Media의 URL, Media Type과 Alt Text는 이 권한이 있을 때 노출한다.
- Post Content를 거치지 않고 ID로 직접 조회한 Media가 Referencing Post를 역추적해 권한을 얻는 정책은 후속
  계약으로 보류하며, 현재 Upload Account 직접 조회 정책은 유지한다.
- Referenced Media 목록은 non-null이며 빈 값이나 일부 목록으로 대체하지 않는다. 참조 Media가 없거나, Ready가
  아니거나, URL이 없으면 해당 Post Content 조회를 오류로 처리하고 그 Post의 content만 비운다. 목록 전체나 다른
  Post의 조회는 실패시키지 않으며, Post 자체의 조회 가능 여부는 이 규칙으로 바뀌지 않는다.
- 과거 revision 조회는 [ADR 0036](../decisions/0036-post-content-revision-history.md)에서 정의하며 Post의 `contentRevisions` 연결 필드로 제공한다. 원격 revision의 시각은 수신 시각이다. 과거 revision으로 복원하는 UI는 현재 범위에서 제공하지 않는다.
- Local ActivityPub Note 역참조는 현재 Post Content를 사용한다. Post Content 수정 후 `Update(Note)` 전달은 [ADR 0033](../decisions/0033-author-post-content-edit-update-note.md)를 따른다.

## Link Preview

발행된 Local·Remote Post 본문의 첫 HTTP(S) 링크를 Link Preview 후보로 사용한다. 뒤의 링크로 fallback하지 않는다. 표시 가능한 metadata가 있으면 본문 뒤에 카드 하나를 표시한다. Open Graph title을
우선 사용하고 없으면 HTML `<title>`을 사용하며, 어느 쪽에서도 제목을 얻지 못하면 카드를 표시하지 않는다. Description과
HTTP(S) image는 선택 값이며 원문 body와 링크는 유지한다.

Local 게시물 생성, Federated Post 수신, 게시물 가져오기는 모두 Post 생성 완료 뒤 공통 비동기 처리로 metadata를 가져온다.
Post Content 조회는 해당 URL에 이미 저장된 metadata만 읽으며 새 조회나 갱신을 시작하지 않는다. 이전 게시물을 대상으로 일괄
backfill하지 않는다. 따라서 기존 게시물도 같은 정규화 URL의 metadata가 이미 저장되어 있거나, 다른 게시물의 정상적인 생성 후 처리로 그 URL의 metadata가
저장되면 카드를 표시할 수 있다.

KOSMO는 인증된 Embed metadata service에 후보 URL의 metadata를 요청한다. 원문 페이지의 HTML을 KOSMO에서 직접
가져오지 않으며, metadata를 가져오지 못하거나 응답을 사용할 수 없으면 기존 Post 조회·표시를 유지한다.

Post에 Media가 하나라도 있으면 Link Preview 카드를 표시하지 않는다. Content Warning으로 본문이 숨겨진 동안 카드도
함께 숨겨 기존 reveal 경계를 따른다. Metadata를 읽거나 갱신하지 못해도 원문 Post와 본문은 계속 조회·표시할 수 있고,
첫 조회에 성공 값이 없으면 카드만 생략한다. 이 규칙은 Local·Remote Post에 동일하게 적용한다.

성공한 metadata는 정규화 URL을 기준으로 KOSMO에 보관한다. 생성 후 metadata 처리에서 성공 값은 7일 동안
fresh로 보며, 이후 갱신 대상이 될 수 있다. 최근 실패 뒤에는 10분 동안 재조회를 억제한다. 기존 성공 값은 freshness 만료나
갱신 실패만으로 삭제하지 않으며, 다음 성공한 갱신으로 대체될 때까지 표시할 수 있다.

Metadata 대상은 공개 HTTP(S) URL이다. 인증정보(user:password)가 포함된 URL, 비기본 포트와 사설·예약·loopback
주소는 허용하지 않으며, redirect를 따라갈 때도 같은 제한을 적용한다. 이 검증과 DNS rebinding 방지는 Embed service가
보장해야 하며, DNS·redirect 및 처리 자원·응답 크기 경계가 검증되기 전에는 운영 요청을 연결하지 않는다. KOSMO는
Embed service가 반환한 metadata를 사용하며, iframe이나 embed 문서를 렌더링하지 않는다.

## 확정 용어

- 게시 내용: Post Content
- 게시 내용 리비전: Post Content Revision
- 현재 게시 내용: Current Post Content
- Content Document Schema Version: Content Document Schema Version
- 참조 미디어: Referenced Media

## 제외/보류

- Post Visibility 수정은 Post Content 수정에 포함하지 않는다.
- 현재 Post Composer 이미지 업로드는 새 Post의 첫 Post Content만 만들며 기존 Post 수정은 포함하지 않는다.
- 미발행 Composer draft의 Link Preview와 사용자가 Link Preview 표시를 숨기는 설정은 현재 범위에 포함하지 않는다.
- Hashtag 본문 작성·보존은 새 Local Post·Reply·Quote 및 새 Remote Note 수신에 적용한다. 기존 Local Post 콘텐츠는
  위의 저장 document 처리 규칙으로 재처리할 수 있다. 이 재처리는 작성자용 Post 수정, Remote revision backfill 또는
  inbound `Update(Note)`를 포함하지 않는다.
- 기존 Media의 crop, filter 등 이미지 byte나 파생 표현을 편집하는 기능은 포함하지 않는다. 새 Post에 첨부할
  이미지의 선택적 AI 학습 방지 필터 처리는 새 Local Media 업로드에만 적용한다. 작성자 수정에서 새 이미지를 참조하는 규칙은 [ADR 0035](../decisions/0035-post-edit-new-media.md)를 따르며 필터를 적용하지 않는다.
- revision 번호, 과거 revision 복원과 Media 물리 삭제 정책은 후속 계약에서 정한다. 과거 revision 목록은 [ADR 0036](../decisions/0036-post-content-revision-history.md)에서 정의했다. 동시 수정은 [ADR 0033](../decisions/0033-author-post-content-edit-update-note.md)에 따라 나중에 저장한 수정이 현재 Post Content가 된다.
- 기존 Post 수정 중 새 Media 첨부는 [ADR 0035](../decisions/0035-post-edit-new-media.md)에서 정의한다. Alt Text 수정은 현재 전달 범위에 포함하지 않는다.
