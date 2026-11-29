FROM ghcr.io/anomalyco/opencode:latest

RUN apk add --no-cache \
      ca-certificates \
      curl \
      git \
      neovim \
      nodejs \
      npm \
 && npm install -g pnpm@12.22.0 \
 && pnpm --version \
 && pnx --version \
 && pnpx --version

ENTRYPOINT []
