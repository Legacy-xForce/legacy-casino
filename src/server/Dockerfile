# Build from the repository root: docker build -f src/server/Dockerfile .
FROM node:26-alpine AS deps
WORKDIR /app/server
COPY src/server/package.json src/server/package-lock.json ./
RUN npm ci

FROM deps AS build
COPY src/server ./
COPY src/client/src/shared /app/client/src/shared
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app/server
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/server/prisma ./prisma
COPY src/server/package.json src/server/prisma.config.ts ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# Migrations first: the server never runs against a schema it does not know.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node dist/index.js"]
