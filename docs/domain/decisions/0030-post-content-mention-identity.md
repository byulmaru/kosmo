# ADR 0030: Post Content Mention Identity and Body Conversion Boundary

## 상태

Accepted

## 후속 결정

[ADR 0032](./0032-current-post-mentions-from-body-nodes.md)는 inbound typed identity만으로 Mention 대상 집합을 만들던 규칙과 revision 관계를 renderer의 identity source로 삼던 부분만 대체한다. 이 ADR의 나머지 identity 확인, body conversion, 제한과 federation 정책은 유지한다.

## 날짜

2026-09-14

## 근거

- [PROD-340](https://linear.app/byulmaru/issue/PROD-340)의 2026-09-14 계약 정정.
- [PROD-652](https://linear.app/byulmaru/issue/PROD-652)의 2026-10-06 Local Mention 작성 계약 확장.
- [PROD-1102](https://linear.app/byulmaru/issue/PROD-1102)의 Local Note ActivityPub Mention projection 계약.
- [PROD-462](https://linear.app/byulmaru/issue/PROD-462)의 Local Post·Reply·Quote Mentioned Profiles 작성 범위.
- [Post](../objects/post.md)와 [Post Content](../objects/post-content.md)의 Mentioned Profile 소유권과
  canonical document 규칙.
- 기존 ActivityPub actor materialization·refresh가 보유한 Profile URL metadata 경계.

## 결정

- Local Post, Reply, Quote 작성은 본문에 입력된 bare `@handle` 또는 qualified `@handle@domain`이 이미 저장된 eligible Local/Remote Profile과 정확히 일치할 때 Mention relation을 만든다. Bare handle과 configured Local domain은 configured Local Instance의 Profile만 찾고, qualified remote handle은 저장된 ActivityPub Profile만 찾으며 작성 중 remote actor를 resolve하지 않는다. Unknown, malformed, ineligible token은 일반 text로 남는다. 작성자가 명시적으로 선택한 Mention range는 같은 typed token보다 우선하고 기존의 strict target·range 검증을 유지한다. 서버는 실제 작성 Profile 기준으로 typed/selected Profile의 visibility를 검증한다. 명시적으로 선택했으나 본문과 일치하지 않거나 이용할 수 없는 Profile은 전체 작성 요청을 거부한다. Block 관계는 이 검증의 조건이 아니다(아래 2026-12-04 결정). 같은 Profile의 여러 occurrence는 각 canonical Mention node로 남고 relation은 중복 저장하지 않는다. Local authored body는 document 및 길이 검증에 사용하고 저장하지 않는다. Canonical Mention node는 inbound와 동일하게 `profileId`와 optional `handle`을 저장하며, `handle`은 확인된 Profile의 `relativeHandle`에서만 가져오는 node 생성 시점의 snapshot이다. 작성된 token과 range는 별도로 검증하며, 작성된 token 원문은 snapshot 출처로 사용하지 않는다.
- 새 Local Post·Reply·Quote와 수신하는 Remote Note는 Content Document body에 새 Mention node를 최대 16개까지 저장할 수 있으며 같은 Profile의 반복 node도 각각 센다. 각 node의 `handle` snapshot은 검증된 Profile의 `relativeHandle`에서만 가져오고 username 부분은 최대 64자다. 선행 `@`와 qualified handle의 `@domain` 부분은 이 64자 username 상한에 포함하지 않는다. 17번째 matched node 또는 username 상한을 넘는 snapshot이 생기면 Local 작성 요청은 validation error로 전체 거부하고, inbound Note는 일부 저장이나 자르기 없이 전체 거부한다. 일치하지 않은 token·anchor는 기존처럼 일반 text·link로 남고 한도에 세지 않는다. Inbound typed identity만으로는 Post의 현재 Mentioned Profile 집합에 추가하지 않으며, 집합은 검증된 body Mention node에서만 파생한다([ADR 0032](./0032-current-post-mentions-from-body-nodes.md)). 기존 32개 actor lookup 경계는 바꾸지 않는다. 기존 저장 revision 조회 결과를 바꾸거나 기존 Mention을 backfill하지 않는다.
- Local Mention identity 자체는 Post Visibility를 선택하지 않는다. Public·Unlisted는 기존 조회 범위를 유지하고,
  Followers Only는 기존 Mentioned Profile 조회 권한을 유지한다. Post Visibility가 `Mentioned Profiles`(`DIRECT`)이면
  작성자와 Post의 현재 Mentioned Profile 관계에 포함된 Profile이 읽을 수 있다. Author Profile과 Mentioned
  Profile의 `Origin`은 조회 조건이 아니다. Local Post·Reply·Quote 작성에서 이 Visibility를 명시적으로 선택할 때
  Mentioned Profile 관계는 선택 사항이며, 관계가 없으면 작성자만 읽을 수 있다. 미확인·malformed·ineligible handle text는
  수신자가 아니다. Inbound `Create(Note)`와 원격 출처에서 가져와 같은 Note 저장 경로로 처리하는 Note는 `to` Public,
  `cc` Public, author canonical followers URI 순으로 기존 visibility를 분류하며, 모두 없으면 DIRECT 후보가 된다. DIRECT 저장에는
  확인된 typed Mention identity와 일치하는 실제 검증된 body Mention node가 ACTIVE Local Profile과 ACTIVE Local Instance를 하나 이상 가리켜야 한다. 이 조건은 inbox 종류와 delivery가
  지정한 recipient에 관계없이 적용한다. Follow를 요구하지 않으며, 다른 typed Mention identity는 body node가 없는 한 현재
  Post 집합에 포함하지 않는다. `to`/`cc`는 기존 visibility marker 분류에만 사용하고 `to`/`cc`/`bto`/`bcc` 주소만으로 relation이나
  DIRECT 권한을 만들지 않는다. audience 주소가 없거나 Mention과 달라도 검증된 Mention 수신은 허용하지만, Mention되지 않은 inbox
  recipient에는 접근 권한을 주지 않는다. Note Update와 과거 Note 복구는 이 범위에 포함하지 않는다.
- [PROD-1102](https://linear.app/byulmaru/issue/PROD-1102)의 Local Note Mention body/tag projection은 표현을 제공한다.
  별도로, Mentioned Profiles Post의 outbound `Create(Note)`는 Post의 현재 Mentioned Profile 관계 중 eligible remote ActivityPub actor URI만
  `to`에 사용하고 `cc`를 생략한다. 해당 Post의 outbound `Delete`도 같은 remote Mentioned Profiles에게만 전달한다. eligible
  remote actor URI가 없으면 두 Activity 모두 delivery recipient가 없다. 이는 Public·Unlisted·Followers Only Post의 recipient
  routing, signed-fetch 권한이나 Notification 정책을 바꾸지 않는다. DIRECT/limited audience의 inbound Note materialization은 별도
  [PROD-359](https://linear.app/byulmaru/issue/PROD-359) 계약을 따른다.
- inbound typed `Mention.href`는 먼저 기존 ActivityPub actor/Profile mapping을 확인한다. 이미 알려진 Local/Remote Profile은
  현재 mapping을 그대로 사용한다. 알려지지 않은 remote actor target은 Note당 최대 32개의 고유 remote actor URI까지 typed href를 통해
  resolve하고 materialize할 수 있다. 한도 내 target의 remote actor 조회는 모두 동시에 시작하며, 각 조회는 기존 actor URI 기반 원격 actor 조회
  처리를 사용한다. Note 수신 처리는 각 조회 결과를 공용 기본 대기 한도인 최대 30초 동안 기다린다. 30초 안에
  결과를 받지 못하거나 조회가 실패하면 그 Mention만 건너뛴다. 이 30초는 수신 처리의 대기 한도이며 진행 중인 조회를 명시적으로 취소하지 않고,
  별도로 유지 신호를 보내지도 않는다. 대기를 멈춘 뒤 조회가 계속 실행되거나 완료되는지는 보장하지 않는다. 다른 Mention의 확인 결과와
  Note 전체는 유지한다. 한도를 넘은 target도 건너뛴다. 본문 anchor나
  `Mention.name`은 actor를 찾거나 fetch하는 입력으로 사용하지 않는다. 본문 anchor href가 확인된 Profile의 actor URI, 저장된 Profile
  URL alias 또는 기존 trusted local human URL과 정확히 일치할 때만 `profileId` Mention node로 표현할 수 있다. 알 수 없거나 일치하지
  않는 anchor는 `tag.name`, handle 또는 표시 문자열과 관계없이 안전한 일반 link 또는 표시 text로 보존한다.
- typed identity 확인과 본문 HTML 변환은 별도 검증 경계다. 하지만 typed identity만으로 현재 집합을 만들지 않는다. body anchor가
  기존 exact-match 검증을 통과해 실제 Mention node가 될 때만 그 identity를 Post의 현재 집합에 포함한다. 일반 link, `to`/`cc` audience와
  제한된 resolve 후에도 확인되지 않은 typed target은 집합에 추가하지 않는다. 서로 다른 Profile이 같은 Profile URL alias를 공유하면
  해당 body anchor는 first match 없이 일반 link/text로 낮추고, 그 anchor로는 Mention node나 집합을 만들지 않는다.
- canonical Mention node에는 identity인 `profileId`와 optional display-only `handle`을 저장한다. `handle`은
  local/inbound parser가 이미 확인한 Profile의 `relativeHandle`에서만 가져오며, raw anchor label이나 `Mention.name`에서
  채우지 않는다. 기존 `profileId`-only node도 유효하게 유지하며 이 attr 추가로 schema version을 올리거나 backfill하지 않는다.
  원문 anchor의 표시 문자열은 수신 중 loose resource/length budget 계산에 필요한 동안만 사용하고
  canonical document, 관계, API 응답 또는 renderer 입력으로 저장하지 않는다. Text projection은 현재 변환에 사용할 수
  있는 Profile `relativeHandle`을 우선하고, 없으면 node의 `handle` attr, 둘 다 없으면 기존 `@알 수 없는 사용자`를 사용한다. Dedicated
  Mention renderer는 표시 대상 revision의 body node `profileId`에서 Profile identity를 읽고 기존 Profile visibility 조건을 적용한다.
  같은 revision의 relation을 identity source로 요구하지 않으며, Profile을 조회할 수 없으면 node의 `handle` attr를 사용하지 않고
  Profile 이동 없는 `@알 수 없는 사용자`를 표시한다. 접근은 Post의 현재 정책을 따른다.
- 이미 알려진 Remote Profile의 URL alias가 비어 있거나 malformed이면 Mention receipt가 그 actor를 다시 fetch하거나 refresh하지 않으며,
  저장된 Profile URL alias를 채우지 않는다. 별도의 기존 actor materialization·refresh 경로는 alias를 갱신할 수 있다. typed `Mention.href`로
  제한적으로 resolve한 미확인 remote actor target만 새로 materialize할 수 있고, body anchor href나 `Mention.name` fetch, 기존 글의 자동
  수정, 운영자 또는 일괄 backfill은 수행하지 않는다. 새 저장 구조 변경이나 운영 데이터 변경을 이 계약에 추가하지 않는다.
- 2026-12-04 결정(GitHub issue byulmaru/kosmo#1566): Block 관계는 Mention 생성을 막지 않는다. Local Post, Reply, Quote 작성과 글 수정은 Block 관계(어느 방향이든)만을 이유로 Mention을 거부하거나 일반 text로 낮추지 않으며 같은 규칙을 따른다. Block 관계인 Mention 대상에게는 Mention 알림과 push를 보내지 않는다. 열람은 Mention이 권한을 새로 만들거나 없애지 않고 기존 Profile Block 조회 규칙을 그대로 따른다. 작성자가 Block한 대상은 DIRECT Post를 볼 수 없고, 대상이 작성자를 Block한 경우에는 볼 수 있다. 원격 전달은 Mastodon 방식을 따른다. 작성자가 대상을 Block한 경우 그 대상의 서버로 Note를 전달하지 않고, 대상이 작성자를 Block한 경우에는 전달하며 알림은 받는 쪽에서 막는다. 본문 표시는 새 규칙을 두지 않고 기존 Mention 렌더러의 Profile 조회 조건을 따르므로, 조회할 수 있는 Profile은 Block 관계여도 `@이름`으로 표시하고 조회할 수 없을 때만 `@알 수 없는 사용자`를 표시한다.

## 결과와 후속 범위

- 새 Local 작성과 새 Remote Note 수신은 Post의 현재 Mentioned Profile 집합을 실제 검증된 body node에서 정한다. 기존 집합은 그대로
  유지하며, 내부 콘텐츠 유지 작업은 이를 본문에서 다시 계산하지 않는다. 자세한 경계는 [ADR 0032](./0032-current-post-mentions-from-body-nodes.md)를 따른다.
- `PROD-910` renderer는 표시 대상 revision의 body node에서 identity를 읽고 기존 Profile visibility 정책을 적용한다.
- Local Note의 ActivityPub Mention content/tag projection은 [PROD-1102](https://linear.app/byulmaru/issue/PROD-1102)와 [Post](../objects/post.md)의 Local Note 표현 계약을 따른다. 일반 link projection, remote Update(Note), custom emoji, Notification/FCM은 각 후속 계약의 책임으로 남긴다. Mentioned Profiles inbound audience는 [PROD-359](https://linear.app/byulmaru/issue/PROD-359)의 remote Note materialization 계약을 따른다.

## 참고

- [Post Content](../objects/post-content.md)
- [PROD-340](https://linear.app/byulmaru/issue/PROD-340)
- [PROD-652](https://linear.app/byulmaru/issue/PROD-652)
