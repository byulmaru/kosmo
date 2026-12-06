# Production release 운영

이 문서는 `main`에 저장된 production release workflow의 운영 절차를 정의한다.

별도 production branch나 Git tag는 production source, approval, rollback selector가 아니다. Workflow definition ref(`main`)와 release target SHA를 항상 구분해 기록한다.

`prod` Environment 승인은 해당 release를 시작하도록 허가하는 유일한 production 상태 변경 승인이다. 별도의 migration approval, dispatch 승인 또는 직접 Argo sync로 우회하지 않는다. `Prune=confirm` 리소스의 삭제 대상 확인은 이 release 승인을 대체하거나 새로운 release 권한을 부여하는 두 번째 승인이 아니라, 이미 승인된 release 안에서 보호 리소스의 정확한 삭제 범위를 확인하는 scoped confirmation이다. GitHub Environment, OIDC trust와 branch 폐기는 저장소 문서나 green CI가 아니라 live GitHub/Vault/API 결과로 확인한다.

## 첫 전환 준비

1. 현재 `main`, 기존 `production` 계보, 마지막 성공 production Argo source·digest와 migration 상태를 read-only로 대조한다. production에만 존재하는 hotfix가 있으면 먼저 `main`에 수렴시킨다.
2. Main에 workflow, Terraform, OpenSpec과 운영 문서 변경을 PR로 전달하고 repository checks를 통과시킨다.
3. Vault OIDC trust에 exact `repo:byulmaru/kosmo:environment:prod` identity만 적용한다. `production` branch와 tag identity는 유효한 release 경로가 준비된 뒤 제거한다.
4. `prod` Environment에 required reviewer와 main workflow의 deployment policy를 설정한다. `target_sha` 입력이 없는 dispatch와 명시적 SHA dispatch가 같은 production concurrency 경계를 사용하도록 확인한다.
5. 첫 dispatch release에서 canonical main build·dev SHA tag digest 배포와 production approval을 분리하고, 승인 전 prod checkout·credential·build 부재와 승인 후 preflight 고정 SHA/digest·migration barrier를 확인한다.
6. 첫 production release와 rollback path가 검증된 뒤, production branch ruleset/branch 폐기는 별도 명시적 운영 승인을 받아 수행한다. branch 삭제와 OpenSpec archive를 CI 통과만으로 완료 처리하지 않는다.

설정 뒤 GitHub Environment protection rules·deployment policy, OIDC subject, Vault login과 Argo Application 상태를 실제 API/workflow 출력으로 기록한다. live 전환 evidence는 저장소 문서나 local validation으로 대신 증명하지 않는다.

## Release 계약

- SHA tag가 재빌드되면 Dev가 조회한 digest와 Production digest가 달라질 수 있으며 이를 허용한다.
- Worker-first 순서는 새 API가 markerless Redis key를 쓰기 전에 새 Worker가 준비되게 한다. 상세 경계는 [Production migration 실행 경계](./production-migrations.md)를 따른다.
- Production migration preflight·postflight는 backup/WAL, active principal, CNPG/catalog와 workload readiness를 확인하는 별도 evidence gate다. 둘 중 어느 것도 `prod` Environment required reviewer의 별도 승인을 대체하지 않는다.
- Git tag push, `production` branch push와 일반 branch push는 production release·승인·배포를 시작하지 않는다. Git tag나 mutable image tag를 source selector 또는 workload identity로 사용하지 않는다.
- Workflow_dispatch production release는 공용 concurrency group을 사용한다. 실행 중인 release는 취소하지 않으며, 여러 pending release는 최신 pending release로 대체할 수 있다. 대체된 SHA·trigger는 Actions 취소 기록으로 식별하고 필요한 경우 다시 승인한다.

## Main dev build and workflow_dispatch production release

1. Production release는 `main`에 저장된 release workflow를 `main` ref에서 `workflow_dispatch`로 실행할 때만 시작한다.
2. Reviewer는 workflow summary와 Environment 화면에서 workflow definition ref, preflight가 확정한 release full SHA·canonical build run·digest·chart diff·migration compatibility를 확인한 뒤 한 번 승인한다. 승인 전 preflight failure이면 production credential 접근·배포를 시작하지 않는다.
3. Argo source revision, preflight 고정 GHCR digest, migration Job과 모든 활성화 workload가 일치하고 Healthy인지 확인한다.
4. [Production migration 실행 경계](./production-migrations.md)의 migration postflight와 [Sentry 오류 수집 운영](./sentry.md)의 배포 후 검증과 public smoke를 실행한다.

## 배포한 서버 이미지의 SBOM 조회

`main`의 Docker Build는 최종 서버 이미지의 패키지 목록을 SPDX JSON으로 생성해 GHCR 이미지 인덱스에 함께 게시한다. 배포한 버전을 조사할 때는 해당 **Production Release → Validate SHA Tag Release → Canonical production preflight** 요약에서 `Runtime image` 값 전체를 복사한다. 동일 커밋을 재빌드해도 이 인덱스 digest로 당시 SBOM을 다시 조회할 수 있다.

GHCR 읽기 권한으로 Docker에 로그인한 환경에서 Buildx와 jq로 다음 명령을 실행한다. 스크립트는 인덱스에서 `linux/arm64` 이미지 매니페스트를 찾고 attestation이 그 digest를 참조하는지 확인한다. 플랫폼 digest는 표준 오류에, 해당 플랫폼의 SPDX는 표준 출력에 쓴다. SBOM 도입 전 릴리스처럼 빌드 출처 기록만 있는 경우 조회가 실패한다.

```sh
image='ghcr.io/byulmaru/kosmo@sha256:<릴리스에 기록된 인덱스 digest 64자리>'
bash scripts/read-image-sbom.sh "$image" > kosmo.spdx.json
jq -r '.packages[] | select(.name == "libc6" or .name == "hono") | [.name, .versionInfo] | @tsv' kosmo.spdx.json
```

설치 버전을 대조하려면 ARM64 컨테이너를 실행할 수 있는 환경에서 같은 digest의 Debian 패키지 DB와 API의 실제 설치 경로를 읽는다.

```sh
docker run --rm --platform linux/arm64 --network none --entrypoint dpkg-query "$image" -W libc6
docker run --rm --platform linux/arm64 --network none --entrypoint node "$image" \
  -p "require('/app/apps/api/node_modules/hono/package.json').version"
```

PR의 `Verify image SBOM by digest` 실행 요약에 두 패키지의 대조 결과가 남는다. 같은 검사에서 Admin의 `devDependencies`에 선언된 `vitest`가 최종 이미지의 `apps/admin/node_modules`에 설치됐는지도 확인한다. 전체 `pnpm-lock.yaml`이 이미지에 복사되므로 lockfile에 이름이 있으면 실제 설치 경로까지 확인한다.

서버 이미지에는 Debian·Node와 서버 운영 의존성, Web·Admin 빌드 산출물이 들어간다. 번들에 합쳐진 JS와 폰트는 개별 패키지 이름과 버전을 모두 식별하기 어렵다. 빌드·테스트 도구와 Actions는 [GitHub Dependency Graph](https://github.com/byulmaru/kosmo/network/dependencies)에서 조사한다. iOS·Android 앱, Expo OTA, 별도로 배포한 PostgreSQL·Redis는 각각의 배포물을 기준으로 조사한다.

## Production-first 변경

Production branch 대상 PR을 별도 release 경로로 만들지 않는다. Main에 아직 반영되지 않은 긴급 수정은 이 workflow로 직접 build·배포할 수 없다. 먼저 변경을 `main`에 반영해 성공한 canonical Docker Build run과 `sha-<full SHA>` tag를 확보한 뒤, 그 full SHA를 `workflow_dispatch`의 `target_sha`로 선택해 preflight·승인을 거친다. Main merge 뒤에는 dev 자동 배포가 진행되고, production 반영이 필요할 때 `main` ref에서 workflow_dispatch를 실행한다. 직접 push, history rewrite, tag release와 직접 Argo sync는 허용하지 않는다.

## Rollback

Rollback은 과거 tag나 production branch를 다시 배포하거나 branch history를 되돌리는 작업이 아니다.

1. 장애 원인과 현재 production migration 상태를 확인하고, application 변경이 현재 DB schema와 호환되는지 판단한다.
2. 가장 일반적인 경로는 DB-compatible revert를 `main`에 merge하는 것이다. 새 main SHA가 canonical build와 dev에 자동 배포되고, production 반영이 필요하면 `main` ref에서 workflow_dispatch를 실행해 `target_sha`를 비워 최신 main을 선택한 뒤 preflight가 성공한 build run과 SHA tag digest를 확인하고 `prod` Environment 승인 후 고정한 digest를 배포한다.
3. Main revert를 기다릴 수 없는 경우에도 production release는 main 밖의 commit을 직접 build하지 않는다. 호환 가능한 immutable commit을 먼저 `main`에 push해 성공한 canonical Docker Build run과 `sha-<full SHA>` tag를 확보한 뒤, 그 full SHA를 workflow_dispatch의 `target_sha`로 선택해 GHCR tag digest를 preflight에서 고정하고 `prod` 승인 뒤 해당 digest를 재빌드·재조회 없이 배포한다.
4. 어느 경로도 database state나 migration history를 down migration으로 되돌리지 않는다. Destructive migration 또는 schema 비호환이 관련되면 [Production PostgreSQL backup과 복구](./postgres-backup.md) 및 해당 schema migration runbook의 forward migration·restore 판단을 따른다.

replicas=0인 controller-retained historical owner ReplicaSet은 수동 삭제하거나 revision history를 축소하지 않는다. 해당 revision은 지원되는 rollback 대상이 아니며, 재활성화하면 owner credential을 다시 소비할 수 있다는 잔여 위험을 기록한다.

## 완료·실패 판단

Release는 다음을 모두 확인해야 완료로 기록한다.

- Trigger 종류, 요청자, workflow definition ref와 target full SHA가 확인된다.
- Workflow_dispatch release에서는 canonical main build, triggering run의 Dev SHA tag digest 조회, preflight, approval과 승인 후 digest-only production deploy 결과가 구분된다.
- Argo source revision이 target full SHA이고, migration과 모든 활성화 production workload가 preflight가 고정한 canonical immutable digest를 사용한다. Dev가 다른 시점에 조회한 SHA tag digest와의 일치는 요구하지 않는다.
- Migration Job이 성공하고 API·Web Rollout·HPA와 background Deployment가 Healthy다.
- Migration preflight와 postflight가 각각 backup/WAL, owner 직접 연결, obsolete migration identity 부재와 active runtime principal을 확인한다.
- Production smoke와 Sentry 배포 후 검증 결과가 기록된다.
- Git tag와 production branch가 source·approval·rollback 경계로 사용되지 않는다.

Preflight 또는 승인 후 migration·sync가 실패하면 production 상태를 변경하지 않거나 기존 workload를 유지한다. 원인을 수정한 main PR, DB-compatible revert PR 또는 승인된 workflow_dispatch SHA release로 canonical build 뒤 새 forward release를 실행한다. Production에서 image를 재빌드·재-push하지 않으며, tag push, 임의 branch dispatch, 직접 Argo sync와 DB rollback으로 우회하지 않는다.
