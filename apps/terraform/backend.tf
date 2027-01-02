terraform {
  backend "s3" {
    key          = "kosmo/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}
