# The image of one Almash app (spec 1.4, D1, 8.2 step 1). Each repository's infra/Dockerfile starts from a copy.
# Built on GitHub's runner from the check job's `next build` (output: 'standalone'); nothing is built here but the
# final layer, and nothing is ever built on the server.
#
#   docker build -f infra/Dockerfile -t almash/<slug>-web:<commit> --build-arg VERSION=<commit> .
#
# The app answers GET /healthz (container health) and GET /api/health ({ok, biz, version, schema, db_schema}).
FROM node:22-bookworm-slim
ARG VERSION=dev
ENV NODE_ENV=production APP_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1 APP_VERSION=${VERSION}
WORKDIR /app
# the standalone server, its static files and public/ (the Node entry, if any, is part of the standalone folder)
COPY --chown=node:node .next/standalone ./
COPY --chown=node:node .next/static ./.next/static
COPY --chown=node:node public ./public
RUN install -d -o node -g node /data/copies
USER node
EXPOSE 3000
CMD ["node", "server.js"]
