provider "argocd" {
  grpc_web = true
}

locals {
  kosmo_worker_fcm_values = {
    projectId                = local.firebase_project_id
    workloadIdentityProvider = google_iam_workload_identity_pool_provider.oke_kosmo_worker.name
    serviceAccountEmail      = google_service_account.firebase_fcm_sender.email
  }
}

removed {
  from = argocd_application_set.kosmo

  lifecycle {
    destroy = false
  }
}

resource "argocd_application_set" "kosmo_seoul" {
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
            syncAutomated = "false"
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
          managedNamespaceMetadata:
            labels:
              byulmaru.co/cnpg-backup: enabled
          {{- end }}
    EOT
  }

  lifecycle {
    prevent_destroy = true
  }
}
