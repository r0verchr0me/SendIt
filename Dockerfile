# Self-hosted SendIt image (Postgres + local disk storage + Resend).
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# NEXT_PUBLIC_* values are baked into the browser bundle at build time.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_AUTH_REDIRECT=/upload
ARG NEXT_PUBLIC_MAX_FILE_SIZE_MB=128
ARG NEXT_PUBLIC_SOCIAL_LOGIN=false
ARG NEXT_PUBLIC_ALLOW_SIGNUP=false
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_EMAIL_VERIFICATION_REDIRECT=$NEXT_PUBLIC_SITE_URL/upload \
    NEXT_PUBLIC_PASSWORD_RESET_REDIRECT=$NEXT_PUBLIC_SITE_URL/login \
    NEXT_PUBLIC_AUTH_REDIRECT=$NEXT_PUBLIC_AUTH_REDIRECT \
    NEXT_PUBLIC_MAX_FILE_SIZE_MB=$NEXT_PUBLIC_MAX_FILE_SIZE_MB \
    NEXT_PUBLIC_SOCIAL_LOGIN=$NEXT_PUBLIC_SOCIAL_LOGIN \
    NEXT_PUBLIC_ALLOW_SIGNUP=$NEXT_PUBLIC_ALLOW_SIGNUP
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 STORAGE_DIR=/app/data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build /app/.next ./.next
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/src/drizzle/migrations ./src/drizzle/migrations
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node_modules/.bin/next start -H 0.0.0.0 -p 3000"]
