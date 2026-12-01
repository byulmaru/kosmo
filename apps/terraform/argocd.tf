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
            syncAutomated = "true"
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
    template_patch = <<-EOT
      {{- if eq .syncAutomated "true" }}
      spec:
        syncPolicy:
          automated:
            prune: true
            selfHeal: true
      {{- end }}
    EOT
  }

  lifecycle {
    # Destroying an ApplicationSet deletes the Applications it generated.
    prevent_destroy = true
    # Adopted from the infrastructure Helm release; the Argo CD API merges annotations on upsert and cannot remove them.
    ignore_changes = [metadata[0].annotations]
  }
}

import {
  to = argocd_application_set.kosmo
  id = "kosmo:argocd"
}

# These per-environment ApplicationSets are retired by orphan deletion so their Applications survive.
removed {
  from = argocd_application_set.kosmo_dev

  lifecycle {
    destroy = false
  }
}

removed {
  from = argocd_application_set.kosmo_prod

  lifecycle {
    destroy = false
  }
}
