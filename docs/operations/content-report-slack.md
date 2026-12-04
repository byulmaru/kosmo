# 게시물·프로필 신고 Slack Webhook 운영

PROD-915의 게시물·프로필 신고는 API 서버가 제출 시점에 다시 확인한 대상 정보를 Slack Incoming Webhook으로 전달한다. Web·Android·iOS 번들, Relay 변수, 브라우저 쿠키, API 로그에는 Webhook URL이나 신고자 식별 정보를 포함하지 않는다.

## Secret 구성

Feedback과 같은 Slack 봇·채널과 기존 공용 `env` Secret의 Webhook 변수를 재사용하며 신고 전용 변수나 Secret은 추가하지 않는다. 공용 Secret은 API·Web 서버에 전달될 수 있지만 신고 전송은 API만 수행하며 Web application과 클라이언트 번들에는 credential을 노출하지 않는다.

Slack payload에는 서버가 확인한 대상 종류·ID, Kosmo 링크, 원본 ActivityPub URI(있는 경우), 신고 사유, 상세 내용만 포함한다. 신고자의 Account/Profile ID·이름·세션·IP·OIDC 정보, 원문·미디어·미리보기, 자격 증명은 포함하지 않는다.

## 결과와 재시도

- API는 자동 재시도하지 않는다. `UNKNOWN`은 중복 가능성을 안내하고, 사용자가 입력을 확인한 뒤 새 시도로만 재전송한다.
- 신고 결과나 draft를 durable state로 저장하지 않으며 exactly-once 전달을 주장하지 않는다.

## 배포 전 확인

- 기존 공용 `env` Secret의 `SLACK_FEEDBACK_WEBHOOK_URL`을 API가 읽는지 확인한다. Web 서버도 같은 Secret을 받지만 Web application·Web/Expo bundle에서 값을 소비하거나 노출하지 않는지 확인한다.
- 운영 smoke는 Web·Android·iOS에서 성공, 명시적 실패, 결과 불명확 후 수동 재시도와 입력 보존을 각각 확인한다.
