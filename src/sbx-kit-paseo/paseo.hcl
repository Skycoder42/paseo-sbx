# Paseo release to install, required by paseo-layer and paseo-daemon-check.
# Has no default: the only default lives in paseo.yaml (args.paseoVersion)
variable "PASEO_VERSION" {}

variable "SBX_SHELL_IMAGE" {
  default = "docker.io/sbx/shell:latest"
}

variable "PASEO_CHECK_IMAGE" {
  default = "paseo-sbx-daemon-check:local"
}

target "paseo-kit" {
  context    = "src/sbx-kit-paseo"
  dockerfile = "paseo.yaml"
}

target "paseo-test-layer" {
  context    = "src/sbx-kit-paseo"
  dockerfile = "paseo.dockerfile"
  args = {
    PASEO_VERSION = PASEO_VERSION
  }
}

target "paseo-daemon-check" {
  contexts = {
    layer = "target:paseo-test-layer"
  }
  dockerfile-inline = <<EOT
FROM ${SBX_SHELL_IMAGE}
COPY --from=layer / /
EOT
  tags = [PASEO_CHECK_IMAGE]
}
