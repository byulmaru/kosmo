{{- define "kosmo.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "kosmo.postgresName" -}}
{{- $defaultName := printf "%s-postgres" .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- .Values.postgres.existingCluster | default $defaultName -}}
{{- end -}}

{{- define "kosmo.redisName" -}}
{{- printf "%s-redis" .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "kosmo.postgresPoolerName" -}}
{{- printf "%s-pooler-rw" (include "kosmo.postgresName" . | trunc 53 | trimSuffix "-") -}}
{{- end -}}

{{- define "kosmo.postgresReadPoolerName" -}}
{{- printf "%s-pooler-ro" (include "kosmo.postgresName" . | trunc 53 | trimSuffix "-") -}}
{{- end -}}

{{- define "kosmo.postgresTailscaleName" -}}
{{- printf "%s-postgres-ts" .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "kosmo.postgresTailscaleHostname" -}}
{{- printf "%s-%s-postgres" .Release.Name .Values.env | lower | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "kosmo.fedifyQueueResourceName" -}}
{{- printf "%s-postgres-fedify-queue" (.Release.Name | trunc 41 | trimSuffix "-") -}}
{{- end -}}

{{- define "kosmo.workerDatabasePasswordSecretName" -}}
{{- printf "%s-postgres-worker" (.Release.Name | trunc 47 | trimSuffix "-") -}}
{{- end -}}

{{- define "kosmo.runtimeDatabasePasswordSecretName" -}}
{{- printf "%s-postgres-runtime" (.Release.Name | trunc 46 | trimSuffix "-") -}}
{{- end -}}

{{- define "kosmo.ownerDatabaseRoleName" -}}
{{- printf "%s-postgres-owner" (.Release.Name | trunc 48 | trimSuffix "-") -}}
{{- end -}}

{{- define "kosmo.postgresPoolerServerNames" -}}
- {{ include "kosmo.postgresPoolerName" . | quote }}
{{- if eq .Values.env "prod" }}
- {{ include "kosmo.postgresReadPoolerName" . | quote }}
{{- end }}
{{- end -}}

{{- define "kosmo.postgresClientTls" -}}
{{- if and (eq (get .Values.postgres.clientTls .Values.env | toString) "true") (empty .Values.postgres.replicaSource) -}}
true
{{- end -}}
{{- end -}}

{{- define "kosmo.postgresCertOnlyRules" -}}
pg_ident:
  - pooler cnpg_pooler_pgbouncer kosmo_runtime
pg_hba:
  - hostssl kosmo kosmo_runtime all cert map=pooler
  - hostssl all all all cert
  - host all all all reject
{{- end -}}

{{- define "kosmo.postgresAuthEnv" -}}
{{- $clientTls := include "kosmo.postgresClientTls" .root -}}
{{- $passwordSecrets := dict "runtime" (include "kosmo.runtimeDatabasePasswordSecretName" .root) "fedify-queue" (include "kosmo.fedifyQueueResourceName" .root) "owner" (printf "%s-app" (include "kosmo.postgresName" .root)) -}}
{{- range $i, $role := .roles -}}
{{- if $i -}}
{{ "\n" }}
{{- end -}}
{{- if $clientTls -}}
- name: {{ if eq $role "fedify-queue" }}FEDIFY_QUEUE_DATABASE_TLS_DIR{{ else }}PG_TLS_DIR{{ end }}
  value: /etc/kosmo/postgres-{{ $role }}
{{- else -}}
- name: {{ if eq $role "fedify-queue" }}FEDIFY_QUEUE_DATABASE_PASSWORD{{ else }}PGPASSWORD{{ end }}
  valueFrom:
    secretKeyRef:
      name: {{ get $passwordSecrets $role | quote }}
      key: password
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "kosmo.postgresTlsMounts" -}}
{{- range $i, $role := .roles -}}
{{- if $i -}}
{{ "\n" }}
{{- end -}}
- name: postgres-{{ $role }}-tls
  mountPath: /etc/kosmo/postgres-{{ $role }}
  readOnly: true
{{- end -}}
{{- end -}}

{{- define "kosmo.postgresTlsVolumes" -}}
{{- $names := dict "runtime" (include "kosmo.runtimeDatabasePasswordSecretName" .root) "fedify-queue" (include "kosmo.fedifyQueueResourceName" .root) "owner" (include "kosmo.ownerDatabaseRoleName" .root) -}}
{{- range $i, $role := .roles -}}
{{- if $i -}}
{{ "\n" }}
{{- end -}}
- name: postgres-{{ $role }}-tls
  projected:
    defaultMode: 0440
    sources:
      - secret:
          name: {{ printf "%s-client-cert" (get $names $role) }}
          items:
            - key: tls.crt
              path: tls.crt
            - key: tls.key
              path: tls.key
      - secret:
          name: {{ printf "%s-ca" (include "kosmo.postgresName" $.root) }}
          items:
            - key: ca.crt
              path: ca.crt
{{- end -}}
{{- end -}}

{{- define "kosmo.imageRef" -}}
{{- if eq .Values.env "prod" -}}
{{- if not (regexMatch "^sha256:[0-9a-f]{64}$" .Values.imageDigest) -}}
{{- fail "imageDigest must be a sha256 digest when env=prod" -}}
{{- end -}}
{{- end -}}
{{- if .Values.imageDigest -}}
{{- printf "%s@%s" .Values.image .Values.imageDigest -}}
{{- else -}}
{{- printf "%s:%s" .Values.image .Values.version -}}
{{- end -}}
{{- end -}}

{{- define "kosmo.temporalAdminToolsImageRef" -}}
{{- if not (regexMatch "^sha256:[0-9a-f]{64}$" .Values.temporal.adminTools.digest) -}}
{{- fail "temporal.adminTools.digest must be a sha256 digest" -}}
{{- end -}}
{{- printf "%s@%s" .Values.temporal.adminTools.image .Values.temporal.adminTools.digest -}}
{{- end -}}

{{- define "kosmo.temporalNamespaceName" -}}
{{- $name := get .Values.temporal.namespace.names .Values.env | default "" -}}
{{- if not $name -}}
{{- fail (printf "temporal.namespace.names.%s is required" .Values.env) -}}
{{- end -}}
{{- $name -}}
{{- end -}}

{{- define "kosmo.temporalNamespaceRetention" -}}
{{- $retention := get .Values.temporal.namespace.retentions .Values.env | default "" -}}
{{- if not $retention -}}
{{- fail (printf "temporal.namespace.retentions.%s is required" .Values.env) -}}
{{- end -}}
{{- $retention -}}
{{- end -}}
