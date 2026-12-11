# syntax=docker/dockerfile:1
FROM oven/bun:1.4.2 AS build
RUN apt-get update && apt-get install -y --no-install-recommends git
WORKDIR /build
COPY package.json bun.lock LICENSE ./
COPY apps/cli/package.json apps/cli/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/definitions/package.json packages/definitions/package.json
COPY packages/extension-docs/package.json packages/extension-docs/package.json
COPY packages/extension-scripts/package.json packages/extension-scripts/package.json
COPY packages/docs/package.json packages/docs/package.json
COPY packages/test-kit/package.json packages/test-kit/package.json
COPY scripts/package.json scripts/package.json
RUN bun install --frozen-lockfile
COPY apps/cli/src apps/cli/src
COPY packages/core/src packages/core/src
COPY packages/definitions/src packages/definitions/src
COPY packages/extension-docs/builtin packages/extension-docs/builtin
COPY packages/extension-docs/src packages/extension-docs/src
COPY packages/extension-scripts/builtin packages/extension-scripts/builtin
COPY packages/extension-scripts/src packages/extension-scripts/src
COPY packages/docs/src packages/docs/src
COPY apps/cli/npm-readme.md apps/cli/npm-readme.md
COPY packages/docs/npm-readme.md packages/docs/npm-readme.md
COPY scripts/package scripts/package
COPY scripts/shared scripts/shared
COPY scripts/version scripts/version
ARG TACK_COMMIT
RUN TACK_BUILD_COMMIT=$TACK_COMMIT bun scripts/package/build.command.ts /packages && \
    for name in cli docs; do (cd /packages/$name && bun pm pack --destination /tarballs); done

FROM node:24-bookworm-slim AS registry
COPY --from=build /tarballs /tarballs
COPY evals/container/npm-registry-build.mjs /npm-registry-build.mjs
# The lockfile names every package both Tack packages install, with its dependencies.
WORKDIR /lock
RUN printf '{"private":true}' > package.json && \
    npm install --package-lock-only --no-audit --no-fund /tarballs/*.tgz && \
    node /npm-registry-build.mjs /lock/package-lock.json /registry

FROM node:24-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates ripgrep curl && apt-get clean
COPY --from=build /usr/local/bin/bun /usr/local/bin/bun
RUN npm install --global @openai/codex@0.167.1 @anthropic-ai/claude-code@2.1.322 @github/copilot@1.0.124
# Copilot CLI unpacks its runtime into its cache folder on first start: unpack it here, as the root
# filesystem is read-only in a trial.
ENV COPILOT_CACHE_HOME=/opt/copilot-cache
RUN HOME=/tmp/home copilot --version && rm -rf /tmp/home
COPY --from=registry /registry /opt/evals/npm-registry
COPY evals/container/npm-registry.mjs /opt/evals/npm-registry.mjs
# From here on, npm installs from the stand-in, and global packages go to the task's home.
ENV npm_config_registry=http://127.0.0.1:4873 npm_config_prefix=/world/home/.npm-global npm_config_cache=/tmp/npm-cache
# The image's own Tack comes from the stand-in too, without network: a package it lacks fails the build.
RUN --network=none node /opt/evals/npm-registry.mjs /opt/evals/npm-registry & \
    npm install --global --prefix /opt/tack --no-audit --no-fund @tackup/cli @tackup/docs && rm -rf /tmp/npm-cache
# The package's versioned copy of its built-ins, in the folder TACK_BUILTINS_DIR names below.
RUN TACK_BUILTINS_DIR=/opt/tack/builtins HOME=/tmp/home /opt/tack/bin/tack guide && rm -rf /tmp/home
COPY evals/container/mcp-client.mjs /opt/evals/mcp-client.mjs
COPY evals/container/tack-trace.mjs /opt/evals/tack-trace.mjs
COPY evals/container/gitconfig /opt/evals/gitconfig
COPY evals/container/eval-account.mjs /opt/evals/eval-account.mjs
COPY evals/container/copilot-turns.mjs /opt/evals/copilot-turns.mjs
# `tack` on PATH records each process. A fresh machine hides /opt/tack/bin and finds the launcher in
# /opt/evals/installed, a link that passes through the installed package's folder: it resolves, so a
# shell finds `tack`, only while `npm install --global @tackup/cli` has put the package there.
RUN mv /opt/tack/bin/tack /opt/tack/bin/tack-real && \
    printf '#!/bin/sh\nexec node /opt/evals/tack-trace.mjs /opt/tack/bin/tack-real "$@"\n' > /opt/tack/bin/tack && \
    mkdir /opt/evals/installed && \
    printf '#!/bin/sh\nexec node /opt/evals/tack-trace.mjs %s/bin/tack "$@"\n' "$npm_config_prefix" > /opt/evals/installed-tack && \
    ln -s "$npm_config_prefix/lib/node_modules/@tackup/cli/../../../../../../../opt/evals/installed-tack" /opt/evals/installed/tack && \
    chmod 755 /opt/tack/bin/tack /opt/evals/installed-tack
ENV PATH="/opt/tack/bin:/opt/evals/installed:${PATH}"
# Login shells reset PATH; keep the image's.
RUN printf 'export PATH="%s"\n' "$PATH" > /etc/profile.d/tack.sh
RUN mkdir -p /auth/codex /auth/claude /auth/copilot /session /world /instructions /builtins && chown -R node:node /auth /session /world && chmod 700 /auth
ENV HOME=/session CODEX_HOME=/auth/codex CLAUDE_CONFIG_DIR=/auth/claude COPILOT_HOME=/auth/copilot COPILOT_AUTO_UPDATE=false \
    TACK_BUILTINS_DIR=/opt/tack/builtins XDG_CONFIG_HOME=/world/home/.config XDG_CACHE_HOME=/tmp/cache \
    GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/opt/evals/gitconfig GIT_TERMINAL_PROMPT=0 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1
WORKDIR /session
USER node
# The task container runs the npm stand-in on its loopback, the only network it has.
CMD ["sh", "-c", "node /opt/evals/npm-registry.mjs /opt/evals/npm-registry & exec sleep infinity"]
