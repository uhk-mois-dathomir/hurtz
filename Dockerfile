# syntax=docker/dockerfile:1
# Targets:
#   docker build --target backend  -t hurtz-backend .
#   docker build --target frontend -t hurtz-frontend .

ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
# --ignore-scripts skips the root `prepare` (husky), which needs .git.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --ignore-scripts
COPY apps apps
RUN pnpm build

FROM base AS backend-deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
# Every workspace manifest must be present for --frozen-lockfile to match the lockfile.
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts --filter @hurtz/backend

FROM ${NODE_IMAGE} AS backend
ENV NODE_ENV=production
WORKDIR /app/apps/backend
COPY --from=backend-deps /app /app
COPY --from=build /app/apps/backend/dist ./dist
# OAuth HTML serves the same local photographs and fonts as the React app.
COPY --from=build /app/apps/frontend/public /app/apps/frontend/public
USER node
EXPOSE 3000
# Pending migrations run on startup (serialized by a PostgreSQL advisory lock).
# Demo seeds run only with NODE_ENV=development, never in this image.
CMD ["node", "dist/main.js"]

# Static files only. /api and /mcp are routed to the backend by the ingress, keeping a single
# proxy hop in front of the backend (it trusts exactly one hop when TRUST_PROXY=true).
FROM nginxinc/nginx-unprivileged:1.29-alpine AS frontend
COPY --from=build /app/apps/frontend/dist /usr/share/nginx/html
COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
    listen 8080;
    root /usr/share/nginx/html;

    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    location = /index.html {
        add_header Cache-Control "no-cache";
    }

    location / {
        try_files $uri /index.html;
    }
}
EOF
EXPOSE 8080
