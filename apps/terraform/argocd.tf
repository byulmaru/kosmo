provider "argocd" {
  grpc_web = true
}

provider "argocd" {
  alias       = "seoul"
  server_addr = "argocd.tail1fdd55.ts.net:443"
  grpc_web    = true
  auth_token  = var.argocd_seoul_auth_token
}

locals {
  kosmo_worker_fcm_values = {
    projectId                = local.firebase_project_id
    workloadIdentityProvider = google_iam_workload_identity_pool_provider.oke_kosmo_worker.name
    serviceAccountEmail      = google_service_account.firebase_fcm_sender.email
  }
}

resource "argocd_application_set" "kosmo" {
  metadata {
    name      = "kosmo"
    namespace = "argocd"
  }

  spec {
    go_template         = true
    go_template_options = ["missingkey=error"]

    sync_policy {
      preserve_resources_on_deletion = true
    }

    # Deploy Dev and Production Release set these fields on each Application through the Argo CD API.
    ignore_application_differences {
      json_pointers = [
        "/spec/source/targetRevision",
        "/spec/source/helm/parameters",
      ]
    }

    generator {
      list {
        elements = [
          {
            name          = "kosmo-dev"
            namespace     = "kosmo-dev"
            syncAutomated = "false"
            cnpgBackup    = "false"
            values = yamlencode({
              env       = "dev"
              webDomain = "dev.kos.moe"
              apiDomain = "dev-api.kos.moe"
              gateway = {
                name      = "byulmaru"
                namespace = "traefik"
              }
              monitoring = {
                podMonitor = {
                  enabled = false
                }
              }
              postgres = {
                storage = {
                  size         = "50Gi"
                  storageClass = "oci-bv"
                }
              }
              secrets = {
                vaultKubernetesRole      = "kosmo-dev-openbao"
                vaultKubernetesAudiences = ["openbao"]
              }
              worker = {
                fcm = local.kosmo_worker_fcm_values
              }
            })
          },
          {
            name          = "kosmo-prod"
            namespace     = "kosmo-prod"
            syncAutomated = "false"
            cnpgBackup    = "true"
            values = yamlencode({
              env       = "prod"
              webDomain = "kos.moe"
              apiDomain = "api.kos.moe"
              gateway = {
                name             = "byulmaru"
                namespace        = "traefik"
                httpsSectionName = "websecure"
              }
              postgres = {
                existingCluster = "kosmo-postgres"
              }
              secrets = {
                vaultKubernetesRole      = "kosmo-prod-openbao"
                vaultKubernetesAudiences = ["openbao"]
              }
              monitoring = {
                alertEvaluator = "grafana"
                podMonitor = {
                  enabled = true
                }
              }
              worker = {
                fcm = local.kosmo_worker_fcm_values
              }
            })
          },
        ]
      }
    }

    template {
      metadata {
        name = "{{ .name }}"
      }

      spec {
        project                = "kosmo"
        revision_history_limit = 10

        destination {
          server    = "https://kubernetes.default.svc"
          namespace = "{{ .namespace }}"
        }

        source {
          repo_url        = "https://github.com/byulmaru/kosmo.git"
          path            = "apps/helm"
          target_revision = "main"

          helm {
            release_name = "kosmo"
            values       = "{{ .values }}"
          }
        }
      }
    }

    # Production sync stays manual; Production Release syncs after its approval gate.
    # The shared CNPG backup credentials are synced only into namespaces carrying this label.
    template_patch = <<-EOT
      spec:
        syncPolicy:
          {{- if eq .syncAutomated "true" }}
          automated:
            prune: true
            selfHeal: true
          {{- end }}
          {{- if eq .cnpgBackup "true" }}
          syncOptions:
            - CreateNamespace=true
          managedNamespaceMetadata:
            labels:
              byulmaru.co/cnpg-backup: enabled
          {{- end }}
    EOT
  }

  lifecycle {
    # Destroying an ApplicationSet deletes the Applications it generated.
    prevent_destroy = true
  }
}

resource "argocd_application_set" "kosmo_seoul" {
  provider = argocd.seoul

  metadata {
    name      = "kosmo"
    namespace = "argocd"
  }

  spec {
    go_template         = true
    go_template_options = ["missingkey=error"]

    sync_policy {
      preserve_resources_on_deletion = true
    }

    ignore_application_differences {
      json_pointers = [
        "/spec/source/targetRevision",
        "/spec/source/helm/parameters",
      ]
    }

    generator {
      list {
        elements = [
          {
            name          = "kosmo-dev"
            namespace     = "kosmo-dev"
            syncAutomated = "true"
            cnpgBackup    = "false"
            values = yamlencode({
              env       = "dev"
              webDomain = "dev.kos.moe"
              apiDomain = "dev-api.kos.moe"
              gateway = {
                name      = "byulmaru"
                namespace = "traefik"
              }
              monitoring = {
                podMonitor = {
                  enabled = false
                }
              }
              postgres = {
                storage = {
                  size         = "50Gi"
                  storageClass = "oci-bv"
                }
              }
              secrets = {
                vaultKubernetesRole      = "kosmo-dev-openbao"
                vaultKubernetesAudiences = ["openbao"]
              }
              worker = {
                fcm = local.kosmo_worker_fcm_values
              }
            })
          },
          {
            name          = "kosmo-prod"
            namespace     = "kosmo-prod"
            syncAutomated = "true"
            cnpgBackup    = "true"
            values = yamlencode({
              env       = "prod"
              webDomain = "kos.moe"
              apiDomain = "api.kos.moe"
              gateway = {
                name             = "byulmaru"
                namespace        = "traefik"
                httpsSectionName = "websecure-kosmo-prod-flags"
              }
              postgres = {
                existingCluster = "kosmo-postgres"
                backup = {
                  destinationPath = "s3://byulmaru-seoul-cnpg-backup/kosmo-prod/"
                  endpointURL     = "https://ax1l6f331yog.compat.objectstorage.ap-seoul-1.oci.customer-oci.com"
                  region          = "ap-seoul-1"
                  cpuLimit        = ""
                }
                replicaSource = {
                  destinationPath = "s3://byulmaru-cnpg-backup/kosmo-prod/"
                  endpointURL     = "https://ax1l6f331yog.compat.objectstorage.ap-chuncheon-1.oci.customer-oci.com"
                  region          = "ap-chuncheon-1"
                  direct          = true
                }
              }
              secrets = {
                vaultKubernetesRole      = "kosmo-prod-openbao"
                vaultKubernetesAudiences = ["openbao"]
              }
              monitoring = {
                alertEvaluator = "grafana"
                podMonitor = {
                  enabled = true
                }
              }
              worker = {
                fcm = local.kosmo_worker_fcm_values
              }
            })
          },
        ]
      }
    }

    template {
      metadata {
        name = "{{ .name }}"
      }

      spec {
        project                = "kosmo"
        revision_history_limit = 10

        destination {
          server    = "https://kubernetes.default.svc"
          namespace = "{{ .namespace }}"
        }

        source {
          repo_url        = "https://github.com/byulmaru/kosmo.git"
          path            = "apps/helm"
          target_revision = "main"

          helm {
            release_name = "kosmo"
            values       = "{{ .values }}"
          }
        }
      }
    }

    template_patch = <<-EOT
      spec:
        syncPolicy:
          {{- if eq .syncAutomated "true" }}
          automated:
            prune: true
            selfHeal: true
          {{- end }}
          syncOptions:
            - CreateNamespace=true
          {{- if eq .cnpgBackup "true" }}
            - RespectIgnoreDifferences=true
          managedNamespaceMetadata:
            labels:
              byulmaru.co/cnpg-backup: enabled
        ignoreDifferences:
          - group: postgresql.cnpg.io
            kind: Cluster
            name: kosmo-postgres
            jsonPointers:
              - /spec/replica
          - group: apps
            kind: Deployment
            name: kosmo-worker
            jsonPointers:
              - /spec/replicas
          - group: apps
            kind: Deployment
            name: kosmo-fedify-consumer
            jsonPointers:
              - /spec/replicas
          - kind: ConfigMap
            name: kosmo-postgres-switch
            jsonPointers:
              - /data/target.ini
          {{- end }}
    EOT
  }

  lifecycle {
    prevent_destroy = true
  }
}
