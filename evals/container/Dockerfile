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
COPY packages/reader/package.json packages/reader/package.json
COPY scripts/package.json scripts/package.json
RUN bun install --frozen-lockfile
COPY apps/cli/src apps/cli/src
COPY packages/core/src packages/core/src
COPY packages/definitions/src packages/definitions/src
COPY packages/extension-docs/builtin packages/extension-docs/builtin
COPY packages/extension-docs/src packages/extension-docs/src
COPY packages/extension-scripts/builtin packages/extension-scripts/builtin
COPY packages/extension-scripts/src packages/extension-scripts/src
COPY packages/reader/src packages/reader/src
COPY apps/cli/npm-readme.md apps/cli/npm-readme.md
COPY packages/reader/npm-readme.md packages/reader/npm-readme.md
COPY scripts/package scripts/package
COPY scripts/shared scripts/shared
COPY scripts/version scripts/version
ARG TACK_COMMIT
RUN TACK_BUILD_COMMIT=$TACK_COMMIT bun scripts/package/build.command.ts /packages && \
    for name in cli docs; do (cd /packages/$name && bun pm pack --destination /tarballs); done

FROM node:24-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates ripgrep curl && apt-get clean
COPY --from=build /usr/local/bin/bun /usr/local/bin/bun
COPY --from=build /tarballs /tmp/tarballs
RUN npm install --global --prefix /opt/tack --no-audit --no-fund /tmp/tarballs/*.tgz && rm -rf /tmp/tarballs
# The package's versioned copy of its built-ins, at a fixed path that each trial's copy mounts over.
RUN TACK_BUILTINS_DIR=/opt/tack/built-in-copies HOME=/tmp/home /opt/tack/bin/tack --version && \
    copy=$(ls /opt/tack/built-in-copies) && \
    mv "/opt/tack/built-in-copies/$copy" /opt/tack/builtins && \
    ln -s ../builtins "/opt/tack/built-in-copies/$copy" && rm -rf /tmp/home
RUN npm install --global @openai/codex@0.167.1 @anthropic-ai/claude-code@2.1.322
COPY evals/container/mcp-client.mjs /opt/evals/mcp-client.mjs
COPY evals/container/tack-trace.mjs /opt/evals/tack-trace.mjs
RUN mv /opt/tack/bin/tack /opt/tack/bin/tack-real && \
    printf '#!/bin/sh\nexec node /opt/evals/tack-trace.mjs /opt/tack/bin/tack-real "$@"\n' > /opt/tack/bin/tack && \
    chmod 755 /opt/tack/bin/tack && \
    printf 'export PATH="/opt/tack/bin:$PATH"\n' > /etc/profile.d/tack.sh
RUN mkdir -p /auth/codex /auth/claude /session /world /instructions && chown -R node:node /auth /session /world && chmod 700 /auth
ENV PATH="/opt/tack/bin:${PATH}" HOME=/session CODEX_HOME=/auth/codex CLAUDE_CONFIG_DIR=/auth/claude \
    TACK_STATE_DIR=/world/state TACK_BUILTINS_DIR=/opt/tack/built-in-copies XDG_CONFIG_HOME=/world/home/.config XDG_CACHE_HOME=/tmp/cache \
    GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1
WORKDIR /session
USER node
CMD ["sleep", "infinity"]
