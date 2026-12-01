provider "argocd" {
  grpc_web = true
}

locals {
  kosmo_argocd_repo_url = "https://github.com/byulmaru/kosmo.git"

  kosmo_worker_fcm_values = {
    projectId                = local.firebase_project_id
    workloadIdentityProvider = google_iam_workload_identity_pool_provider.oke_kosmo_worker.name
    serviceAccountEmail      = google_service_account.firebase_fcm_sender.email
  }

  # Deploy Dev and Production Release update these fields on the generated Application through the Argo CD API.
  kosmo_ci_owned_json_pointers = [
    "/spec/source/targetRevision",
    "/spec/source/helm/parameters",
  ]
}

resource "argocd_application_set" "kosmo_dev" {
  metadata {
    name      = "kosmo-dev"
    namespace = "argocd"
  }

  spec {
    sync_policy {
      preserve_resources_on_deletion = true
    }

    ignore_application_differences {
      name          = "kosmo-dev"
      json_pointers = local.kosmo_ci_owned_json_pointers
    }

    generator {
      list {
        elements = [{ name = "kosmo-dev" }]
      }
    }

    template {
      metadata {
        name = "kosmo-dev"
      }

      spec {
        project                = "kosmo-dev"
        revision_history_limit = 10

        destination {
          server    = "https://kubernetes.default.svc"
          namespace = "kosmo-dev"
        }

        source {
          repo_url        = local.kosmo_argocd_repo_url
          path            = "apps/helm"
          target_revision = "c1afe3f6bae85eb24027d16fbae8a25aa07b1235"

          helm {
            release_name = "kosmo"

            parameter {
              name  = "version"
              value = "c1afe3f6bae85eb24027d16fbae8a25aa07b1235"
            }

            parameter {
              name  = "imageDigest"
              value = "sha256:f8e35376fa3a7debfd8221508060c5e6a8bca82cf95527f11439232fd2008c7f"
            }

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
          }
        }

        sync_policy {
          automated {
            prune     = true
            self_heal = true
          }
        }
      }
    }
  }

  lifecycle {
    # Destroying an ApplicationSet deletes the Applications it generated.
    prevent_destroy = true
  }
}

resource "argocd_application_set" "kosmo_prod" {
  metadata {
    name      = "kosmo-prod"
    namespace = "argocd"
  }

  spec {
    sync_policy {
      preserve_resources_on_deletion = true
    }

    ignore_application_differences {
      name          = "kosmo-prod"
      json_pointers = local.kosmo_ci_owned_json_pointers
    }

    generator {
      list {
        elements = [{ name = "kosmo-prod" }]
      }
    }

    template {
      metadata {
        name = "kosmo-prod"
      }

      # Production sync stays manual; Production Release syncs after its approval gate.
      spec {
        project                = "kosmo-prod"
        revision_history_limit = 10

        destination {
          server    = "https://kubernetes.default.svc"
          namespace = "kosmo-prod"
        }

        source {
          repo_url        = local.kosmo_argocd_repo_url
          path            = "apps/helm"
          target_revision = "b8366d12580dbeca4f19b6ac9d4a42f7704f660e"

          helm {
            release_name = "kosmo"

            parameter {
              name  = "version"
              value = "b8366d12580dbeca4f19b6ac9d4a42f7704f660e"
            }

            parameter {
              name  = "imageDigest"
              value = "sha256:688d72f5601f8e82458e34d2c167b4c726668f1aac253d275f7a5e15e6e31574"
            }

            parameter {
              name  = "migration.enabled"
              value = "false"
            }

            parameter {
              name  = "workloads.enabled"
              value = "true"
            }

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
          }
        }
      }
    }
  }

  lifecycle {
    # Destroying an ApplicationSet deletes the Applications it generated.
    prevent_destroy = true

    # Adopted from the infrastructure Helm release; the Argo CD API merges annotations on upsert and cannot remove them.
    ignore_changes = [metadata[0].annotations]
  }
}

import {
  to = argocd_application_set.kosmo_prod
  id = "kosmo-prod:argocd"
}
