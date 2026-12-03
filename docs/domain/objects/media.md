# Media 객체

## 정의

Media는 Post Content와 Profile 표현에 사용되는 Kosmo의 논리적 이미지다. Local upload와 Remote 원본,
state, Media와 연결된 Profile, Local Upload Account, Alt Text와 접근 결과를 소유한다. Kosmo는 Local upload byte를
private staging에 임시 저장해 Media Storage Service로 전달하며, 최종 이미지 검증·저장·변환과 제공은 Media Storage
Service가 소유한다. 새 Local upload는 실제 수신 byte를 기준으로 파일당 16 MiB를 넘기지 않으며, 완료 전에는 공개되지
않는다.

## 상태

### Media Source

| 값     | 의미                   |
| ------ | ---------------------- |
| Local  | Kosmo에서 시작한 Media |
| Remote | 원격 Instance의 Media  |

### Media State

| 값        | 의미                                                                 |
| --------- | -------------------------------------------------------------------- |
| Uploading | Local Media의 제한된 업로드 권한은 발급됐지만 저장 성공은 미확인이다 |
| Ready     | 이미지 저장 성공이 확인되어 제품 관계에 사용할 수 있다               |

Remote Media는 등록 시 Ready다.

## 속성

| 속성                       | 타입/nullability            | 검증 정책                                                                                                  | 존재 조건                                  | 조회 조건                    | 조회 권한             |
| -------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------- | --------------------- |
| Upload Expires At          | 시각, 필수                  | 제한된 업로드 권한의 만료 시각                                                                             | Source가 Local                             | Upload Account 조회          | `Media.UploadAccount` |
| Ready At                   | 시각, 필수                  | 저장 성공을 확인한 시각                                                                                    | State가 Ready인 Local                      | Media 조회 정책 통과         | 없음                  |
| URL                        | URL, 필수                   | 저장 서비스가 확정한 공개 표현                                                                             | State가 Ready인 Local                      | Media 조회 정책 통과         | 없음                  |
| Media Type                 | 문자열, 필수                | 저장 서비스가 확정한 표현 형식                                                                             | State가 Ready인 Local                      | Media 조회 정책 통과         | 없음                  |
| Alt Text                   | 문자열, nullable            | 사람이 읽을 수 있는 이미지 이름                                                                            | 항상                                       | Media 조회 정책 통과         | 없음                  |
| Publication Metadata       | nullable immutable snapshot | Post 작성 Profile의 전체 핸들(`@username@instance.domain`)과 공개 Profile URL, 선택적 self-declared rights | Local Media의 첫 Post 준비                 | Media 조회 정책 통과         | 없음                  |
| AI Prohibit Filter Applied | Boolean, nullable           | 성공적으로 완료된 선택적 픽셀 필터가 적용되었는지 나타냄                                                   | 새 Local upload의 완료가 확인된 경우       | Media Upload Account 조회    | `Media.UploadAccount` |
| ThumbHash                  | Base64 문자열, nullable     | 이미지 placeholder metadata                                                                                | Media Storage Service가 생성한 Local Media | 권한이 있는 Media projection | 없음                  |
| Remote URL                 | URL, 필수                   | 원격 Media 원본 위치                                                                                       | Source가 Remote                            | Media 조회 정책 통과         | 없음                  |
| Remote Fetched At          | 시각, nullable              | 마지막 성공 fetch 결과로 갱신                                                                              | Source가 Remote                            | 운영 조회                    | `Account.Operator`    |

Media Storage Service의 opaque 저장 참조는 Local Media를 외부 저장 결과와 연결하는 persistence 정보다. 저장
참조 형식은 Media 속성이나 공개 identity가 아니며 Kosmo API consumer에게 노출하지 않는다.
URL과 Media Type column은 Uploading Local Media에는 아직 값이 없으며, Ready 전환 시 두 값을 함께
기록한다.
Local Media의 URL은 저장 서비스가 확정한 공개 표현이고 Remote Media의 Remote URL은 원격 원본 위치다.
Media Source가 각 URL 속성의 의미와 생명주기를 구분한다.
Kosmo는 저장 서비스에 전달할 staged source의 존재와 입력 metadata를 확인하지만, 이 검사는 handoff 조건이다.
Media Storage Service의 완료 응답은 공개 URL과 최종 Media Type의 권위다. Kosmo는 응답 필드의 존재와 transport type만
확인하고, 반환된 Media Type의 MIME 문법·지원 목록이나 URL이 가리키는 byte와의 일치 여부를 다시 검증하지 않는다.
저장 서비스가 반환한 Media Type 문자열은 의미를 해석하거나 정규화하지 않고 저장한다.
Media Storage Service는 private staging `PUT`에서 받은 이미지로 ThumbHash를 생성한다. 기존 인증 staging `HEAD`가 이를
제공하며, Kosmo는 이미지 처리 준비 단계에서 이를 읽어 같은 Local Media 행에 저장한다. 값은 Media의
metadata로 유지하고 `createPost` 입력이나 PostRequest snapshot에는 넣지 않는다. 기존 Media나 ThumbHash가 생성되지 않은
upload에는 값이 없을 수 있다.

Post를 위해 처음 준비하는 UPLOADING Local Media에는 해당 Post를 작성하는 Profile의 전체 핸들(`@username@instance.domain`)과
공개 Profile URL, 선택한 Use Rights를 `publicationMetadata`로 한 번 snapshot 한다. 업로드를 시작한 Profile과 Post 작성 Profile은 다를 수 있다.
이 metadata에는 Post ID나 Post URL을 저장하지 않으며, Post ID는 모든 대상 Media가 Ready가 된 뒤 기존 Post 생성
시점에 할당한다. Use Rights는 선택적인 self-declaration이며, 생략은 권한 부여로 간주하지 않는다. 기존 READY Media에
출처나 권리를 소급해 만들지 않고, snapshot을 공개 뒤 수정하지 않는다. READY Media를 다른 Post에 재사용해도 snapshot은
유지되며 새 rights 입력은 무시된다. UPLOADING retry는 이미 frozen된 rights 값과 입력 여부가 같아야 하고, attribution은
기존 snapshot을 유지한다.

Use Rights는 개인적이고 비상업적인 용도, 개인적 이용 범위를 넘어서는 비상업 활동, 사업상 이익 또는 수익 창출 목적의
이용에 각각 적용된다. 값은 사용 금지, 무수정 사용, 수정 가능 중 하나이며 허용 수준은 개인적 이용 ≥ 비상업적 이용 ≥
상업적 이용으로 제한한다. 무수정 사용은 이미지 내용의 변경 없이 전체 크기 조정, 형식 변경과
압축을 허용한다. 자르기나 이미지 내용 변경은 수정 가능 허용을 요구한다. 허용된 재사용에는 snapshot의 공개 Profile
링크를 표시해야 한다. 권한이 없는 Media 조회에는 Publication Metadata를 노출하지 않는다.

Post를 위해 새로 처리되는 모든 Local Media에는 Use Rights와 AI 학습 방지 필터 선택 여부와 무관하게 AI 학습 거부를
파일 metadata로 기록한다. 이 metadata는 별도의 `applyAiProhibitFilter` 이미지 처리를 켜지 않는다. Provider가 적용한
metadata receipt가 없거나 frozen snapshot과 일치하지 않으면 Media `READY` 전환과 Post 생성을 차단한다.

`AI Prohibit Filter Applied`는 새 선택적 필터 경로로 성공 완료한 Local upload에서만 기록한다. `true`는 픽셀 필터를
요청해 적용한 경우, `false`는 필터 없이 해당 경로의 완료가 확인된 경우를 뜻한다. 기존 Media, 필터 요청을 알 수 없는
legacy 완료, Remote Media는 `null`로 남는다. 이 값은 파일 metadata의 AI 학습 거부 표시와 별개다. Post나 Profile을 통해
Media를 조회할 수 있는 다른 viewer에게는 값이 보이지 않고, Media의 Upload Account만 조회할 수 있다.

## 관계

| 관계                     | 대상                              | 방향                  | cardinality | 존재 조건                             | 조회 조건              | 조회 권한             |
| ------------------------ | --------------------------------- | --------------------- | ----------- | ------------------------------------- | ---------------------- | --------------------- |
| Profile                  | [Profile](./profile.md)           | Media -> Profile      | 1 -> 1      | 항상                                  | Media 조회 정책 통과   | `Media.Profile`       |
| Upload Account           | [Account](./account.md)           | Media -> Account      | 1 -> 1      | Source가 Local                        | Media 조회 정책 통과   | `Media.UploadAccount` |
| Referencing Post Content | [Post Content](./post-content.md) | Media <- Post Content | 1 -> 0..N   | State가 Ready이고 document에서 참조됨 | Post 조회 정책 통과    | 없음                  |
| Profile Representation   | [Profile](./profile.md)           | Media <- Profile      | 1 -> 0..N   | State가 Ready이고 연결됨              | Profile 조회 정책 통과 | 없음                  |

Local Media의 Profile은 upload를 시작할 때 선택된 Profile이다. Remote Media의 Profile은 원본 Remote Profile이며,
Instance는 이 Profile에서 파생한다.

Post Content에서 Media를 참조하는 요청은 Source=Local, State=Ready이고 행동을 요청한 Account와 Upload
Account가 같은 Media만 사용할 수 있다. 같은 Upload Account를 가진 Local Media는 Media Profile과 Post Author Profile이 달라도 참조할 수 있다. Post Content 수정에서 현재 revision이 이미 참조하는 Media는 Upload Account가 요청 Account와 달라도 계속 참조할 수 있다.

## 행동

| 행동              | 행동 주체 | 대상 객체 | 입력값                                                                   | 권한                                    | 조건                                                                                                                                         | 결과                                                                                                                                                                       |
| ----------------- | --------- | --------- | ------------------------------------------------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local 업로드 시작 | Profile   | Media     | 없음                                                                     | `Account.Active`, `Profile.Member`      | 행동 주체는 선택된 Active/Normal Profile이며 이 행동은 Session의 active Profile을 변경하지 않는다. Media 서버가 제한된 업로드 URL을 발급한다 | Source=Local, State=Uploading인 Media와 행동 주체 Profile/요청 Account 관계가 생성된다                                                                                     |
| Local 업로드 완료 | Profile   | Media     | Uploading Media                                                          | `Account.Active`, `Media.UploadAccount` | Source가 Local이고 State가 Uploading이며 staged source 입력 metadata가 확인되고 Media Storage Service에서 공개 표현이 확인된다               | 같은 Media의 State가 Ready가 되고 Ready At, URL과 Media Type이 함께 기록된다                                                                                               |
| Remote Media 등록 | 시스템    | Media     | Remote Profile, Remote URL                                               | `System.RemoteMediaSource`              | Remote Profile의 Instance가 새 원격 요청 허용 상태다                                                                                         | Source=Remote, State=Ready인 새 Media와 Remote Profile 관계가 생성된다                                                                                                     |
| Remote Media 갱신 | 시스템    | Media     | Fetch 결과                                                               | `System.RemoteMediaSource`              | Source가 Remote이고 Profile의 Instance가 새 원격 요청 허용 상태다                                                                            | 원격 속성과 Remote Fetched At이 갱신된다                                                                                                                                   |
| Post 첨부         | Profile   | Media     | Uploading 또는 Ready Local Media, nullable Alt Text, optional Use Rights | `Account.Active`, `Media.UploadAccount` | Media가 같은 Upload Account 소유이고 Post Content에 사용되기 전에 Ready가 된다                                                               | Post Content에는 Media ID만 저장되고 같은 transaction에서 Media의 Alt Text가 입력값으로 갱신된다. Post ID는 대상 Media가 모두 Ready가 된 뒤 기존 Post 생성 시점에 할당된다 |

`completeMediaUpload`를 사용하는 흐름에서 Local 업로드 완료는 클라이언트가 명시적으로 보내는 공개 확정 요청이며,
Post나 Profile 표현 저장이 이를 대신하지 않는다. Local 업로드 완료는 Media identity, Profile과 Upload Account를 바꾸지
않는다. 저장 참조를 알고 있다는 사실만으로 Media 완료, 조회 또는 Post 연결 권한을 부여하지 않는다.

Post Composer 첨부는 파일 선택 시 `issueMediaUploadUrl`로 제한된 권한을 발급하고 Media `PUT`으로 private staging까지만
진행한다. 제출 시 클라이언트는 현재 첨부 Media를 포함해 `createPost`로 요청을 접수한다. 서버의 PostRequest 흐름은
참조 Media의 저장과 처리를 완료하고 모든 Media가 Ready가 된 뒤 기존 Post 생성 시점에 Post ID를 할당하고 Post를
저장한다. 제거했거나 제출하지 않은 첨부는 처리하지 않으며, Profile avatar/header 업로드의 기존 명시적
`completeMediaUpload` 시점은 유지한다.

Post Composer에서 새 Local Media마다 optional `applyAiProhibitFilter`/Glaze 이미지 처리 여부를 사용자가 선택하며 기본값은
off다. AI 학습 거부 file metadata와는 별도 선택이다. 선택한 이미지는 Media Storage Service가 긴 변 최대 1024px로 처리한
뒤 Ready가 된다. 이 선택은 기존 Ready Media를 바꾸지 않는다.
처리가 실패하면 해당 Media는 Ready가 되지 않고 해당 PostRequest는 `FAILED`가 되며 Post를 만들지 않는다. 선택한 처리가
실패한 이미지를 처리 전 원본으로 대신 공개하지 않는다.

새 Local Media는 같은 `issueMediaUploadUrl`과 업로드 `PUT` 경로를 사용하며 파일 크기를 별도로 제출하지 않는다. 서버는
실제 수신 byte를 기준으로 파일당 16 MiB 제한을 적용한 뒤 private staging에 저장하고, staging byte는 공개하지 않는다.
다른 소비자의 명시적 `completeMediaUpload` 호출은 그대로 유지하며, 이 요청은 Media Storage Service의 최종 저장 결과가
확인된 뒤 완료된다. 전환 전에 발급돼 아직 Ready가 되지 않은 업로드는 새로 첨부해야 한다.

이미 Ready인 Local Media의 반복 완료 요청은 외부 저장 확인이나 persistence write를 반복하지 않고 같은 Media
identity와 최초 Ready At을 반환한다.

같은 Media를 다시 첨부하면서 다른 Alt Text를 입력하는 것은 정상적인 작성 흐름은 아니지만 별도 귀속이나 재사용
제약으로 금지하지 않는다. 이 경우 Media의 최신 Alt Text가 모든 참조 Post에 보인다.

원격 Note의 embedded `Image`와 Media Type이 `image/*`인 embedded `Document` attachment를 Post Content로
투영한다. 다른 attachment type과 IRI-only attachment를 제외한 원래 순서의 앞 4개 이미지 attachment만 Remote
Media 등록 대상으로 사용하고 초과분은 무시한다. `Image`는 Media Type을 생략할 수 있으며, `Document`는 Media
Type의 MIME essence가 `image/*`일 때만 이미지로 분류한다. 선택한 attachment의 canonical HTTP(S) URL은 Remote
URL로 저장하고 원본 nullable Media Type 문자열은 정규화하지 않고 보존한다. 선택한 attachment 중 URL이 없거나
여러 개 또는 HTTP(S)가 아니면 일부만 등록하지 않고 해당 Note의 Media/Post materialization 전체를
남기지 않는다. nullable name은 Media의 Alt Text로 보존한다. attachment metadata와 이미지 byte를 위한 추가
원격 fetch는 수행하지 않는다.

Remote URL은 원본 위치일 뿐 Media identity나 재사용 key가 아니다. 서로 다른 Note attachment는 같은 작성자와
URL을 사용해도 각각 새 Media를 만들며, 한 Note 안에서 URL이 반복되어도 별도 Media와 PostContent Media node로
보존한다. URL index나 URL 검색으로 Media를 합치지 않는다.

원격 ActivityPub actor의 embedded `icon`은 Profile avatar로, embedded `image`는 Profile header로 투영한다.
각 표현은 정확히 하나의 canonical HTTP(S) URL을 가진 경우 원본 Remote Profile 소유의 Ready Remote Media로
등록하고 nullable Media Type과 사람이 읽을 수 있는 이름을 보존한다. IRI-only 표현이나 부적합한 embedded
표현을 위해 추가 원격 fetch를 수행하지 않으며, 해당 표현만 없는 것으로 처리해 기본 Remote Profile
materialization을 막지 않는다. avatar와 header는 URL이 같아도 kind별 별도 Media와 metadata를 가진다. 같은
kind의 refresh에서 URL이 그대로면 현재 관계의 Media를 갱신할 수 있지만 URL로 다른 Media를 검색하거나 합치지
않는다. URL이 바뀌면 새 Media를 만들고 현재 관계를 교체한다.

## 권한

| 권한                       | 종류      | 성립 조건                                         |
| -------------------------- | --------- | ------------------------------------------------- |
| `Media.Profile`            | 객체 종속 | 행동/요청 Profile이 Media의 Profile이다           |
| `Media.UploadAccount`      | 객체 종속 | 요청 Account가 Local Media의 Upload Account다     |
| `System.RemoteMediaSource` | 독립      | 시스템이 Remote Media 원본 정보를 반영하는 주체다 |

## 조회 정책

- Uploading Local Media는 Upload Account만 업로드 상태 확인과 완료 요청을 위해 조회할 수 있다.
- Ready Media만 Post Content에서 참조하거나 Profile Representation으로 연결할 수 있다.
- 현재 Post Content에서 참조하는 Ready Media는 해당 Post 조회 정책을 통과한 viewer만 조회할 수 있다.
- GraphQL `PostContent.media`는 이 권한을 Media 표시 필드에 scope로 grant한다. standalone Media Node가 참조
  Post를 역추적하는 조회 권한은 후속 계약으로 보류한다.
- Profile avatar/header로 연결된 Ready Media는 해당 Profile 조회 정책을 통과한 viewer만 조회할 수 있다.
- 아직 Post나 Profile에 연결되지 않은 Ready Local Media는 요청 Account가 Media의 Upload Account일 때 조회할 수
  있다.
- Remote Media는 Profile의 Instance Safety State가 Domain Block이 아니어야 한다.
- viewer의 Profile Domain Block 대상 Instance에서 온 Remote Media는 viewer에게 없는 것처럼 취급한다.
- Profile의 Instance Reachability State가 Unreachable이거나 Service State가 Suspended이면 새 fetch와 원본
  재검증을 보내지 않지만 기존에 허용된 표현의 공개 범위를 자동으로 바꾸지 않는다.
- 현재 Post Content의 Sensitive Media가 true면 그 revision이 참조하는 모든 Media 표시를 가린다.
- avatar 표현은 400x400 crop, header 표현은 1500x500 crop을 기준으로 한다.
- URL은 Ready 전환 때 저장한 persistence metadata다. 이를 API나 protocol에 노출하는 것은 위 조회 정책을
  통과한 projection의 책임이다. ActivityPub attachment로 전달된 공개 URL은 URL을 받은 주체가 Kosmo viewer
  인가를 다시 거치지 않고 조회·전달할 수 있으며 URL 자체를 Post Visibility를 강제하는 인증 경계로 사용하지
  않는다. `FOLLOWERS`는 Note의 delivery와 역참조를 제한하지만 전달 뒤 이미지 byte의 재공유를 막지 않는다.

## 확정 용어

- 미디어: Media
- Media Source: Media Source
- Media State: Media State
- 업로드 중: Uploading
- 사용 가능: Ready
- 원격 미디어: Remote Media

## 제외/보류

- 업로드 만료 뒤 상태 전이, 완료 전 업로드 취소, 삭제와 orphan Media 정리는 현재 행동에서 제외한다.
- Media Proxy 조회는 Mutation이 아니므로 행동에서 제외한다.
- Media Storage Service의 endpoint, 저장 참조 형식, URL 조립 규칙, staging 입력의 구체 MIME type 목록, 저장 위치와
  cache 정책은 도메인 계약으로 고정하지 않는다.
- 최종 표현의 구체 MIME type 목록·문법과 byte 일치, Hash, EXIF, dedupe, 이미지 변환 실패 삭제 정책, 바이러스 스캔과
  성인물 탐지는 Media Storage Service가 소유한다. Kosmo의 staged source metadata 확인은 handoff 조건이며 이를 대체하지 않는다.
- Remote Media의 Media Storage Service 복제, proxy/cache와 파생 표현은 별도 구현에서 정밀화한다.
- IRI-only attachment hydration과 추가 원격 metadata fetch는 별도 resource budget·retry 계약에서 정밀화한다.
