# Fedify 큐와 전달 모니터링

## 수집 경로

앱 Service나 HTTPRoute에는 metrics 포트를 추가하지 않습니다.

운영 sidecar가 모든 namespace의 Grafana dashboard ConfigMap을 검색하므로 대시보드는 `prod` Helm release에서만 생성합니다.

## 지표 해석

- `fedify_queue_depth`: Web과 각 Fedify instance가 같은 공유 큐를 관측하므로 복제본 수를 더하지 않습니다. `queued` 상태를 ready와 delayed의 합으로 다시 합산하지 않습니다.
- `activitypub_inbox_processing_duration`: p95는 handler 처리만 보며 큐 대기 시간은 포함하지 않습니다.
- `activitypub_delivery_sent_total`: Queue task 완료는 원격 delivery 성공을 뜻하지 않습니다.
- `kosmo_fedify_queue_parked`: 처리 함수가 반복 실패해 재시도를 멈춘 작업 수입니다. `fedify_queue_depth`에는 포함되지 않습니다. 정상값은 0이고, 같은 공유 큐를 세므로 복제본 수를 더하지 않습니다.

Metrics에 remote host나 Activity type URI를 label로 남기지 않습니다. 이 exporter는 metrics만 노출하며 trace 전송을 켜지 않습니다.

## 멈춘 작업 처리

상대 서버 전송 실패나 inbox 처리 실패는 Fedify가 따로 재시도하고 포기하므로 보통 여기에 남지 않습니다. 멈춘 작업은 자동으로 지워지지 않습니다.

1. `fedify-consumer` pod 로그나 Sentry Logs의 `fedify.postgres.mq` 경고에서 작업 id(`jobId`)를 찾습니다. 실패 원인은 그 앞의 오류 기록이나 Sentry Issue에 있습니다. 오류 기록에는 작업 id가 없으므로 시각으로 맞춥니다.
2. `kosmo_fedify_queue` 데이터베이스에서 목록을 확인합니다. `message`에는 활동 본문과 서명 키가 있으므로 통째로 조회하지 않습니다.

```sql
SELECT id, message->>'type' AS type, message->>'activityType' AS activity_type, created, lease_until FROM fedify_message_v2 WHERE failed_attempts >= 10;
```

3. 원인을 고친 뒤 하나씩 재처리하거나 폐기합니다. 둘 다 운영 쓰기이므로 소유자 승인을 받습니다. 바뀐 행이 1개인지 확인합니다. 0개면 `lease_until`이 지났는지 봅니다.

```sql
UPDATE fedify_message_v2
SET failed_attempts = NULL, lease_until = NULL
WHERE id = '<job id>'
  AND failed_attempts >= 10
  AND lease_token IS NULL
  AND lease_until <= statement_timestamp();
```

```sql
DELETE FROM fedify_message_v2
WHERE id = '<job id>'
  AND failed_attempts >= 10
  AND lease_token IS NULL
  AND lease_until <= statement_timestamp();
```

재처리하면 이미 끝난 일부 동작이 반복될 수 있고, 같은 ordering key의 뒤 작업보다 늦게 실행될 수 있습니다. 오래된 활동은 폐기가 나은지 먼저 판단합니다.

## 배포 후 검증

Production release가 공유 dashboard를 설치하고 각 환경 release가 해당 namespace의 PodMonitor를 설치한 뒤 확인합니다.

```sh
kubectl get podmonitor kosmo-fedify-metrics -n kosmo-dev
kubectl get podmonitor kosmo-fedify-metrics -n kosmo-prod
kubectl get pods -n kosmo-dev -l app.kubernetes.io/name=fedify-consumer
```

Prometheus Targets에서 `web`, `worker`, `fedify-consumer` scrape가 모두 `UP`인지 확인하고, Prometheus query에서 `fedify_queue_depth`, `fedify_queue_task_in_flight`, `activitypub_inbox_processing_duration_bucket`, `activitypub_delivery_sent_total`, `activitypub_delivery_permanent_failure_total`을 조회합니다. Grafana에서 Environment를 `Development`와 `Production`으로 바꿔 각 namespace의 값만 표시되는지 확인합니다. HTTP attempt가 하나도 없으면 실패 비율은 빈 시계열이고, 성공 attempt만 있으면 실패 비율은 0%입니다.

이 문서 작성 시점에는 Kubernetes 배포, 실제 Prometheus scrape 및 Grafana 표시를 확인하지 않았습니다.
