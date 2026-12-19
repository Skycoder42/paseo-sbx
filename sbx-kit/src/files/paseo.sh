#!/bin/sh
# Tools the daemon calls that the workload image may lack (bzip2 for the voice
# models). Appended, so the image's own tools take precedence
case ":${PATH:-}:" in
  *:/opt/paseo/tools/bin:*) ;;
  *) PATH="${PATH:+$PATH:}/opt/paseo/tools/bin" && export PATH ;;
esac
exec /opt/paseo/node/bin/node /opt/paseo/lib/node_modules/@getpaseo/cli/bin/paseo "$@"
