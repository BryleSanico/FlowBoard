FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY worker/package*.json ./
RUN npm ci
COPY api/prisma ./prisma
COPY worker/src ./src
COPY worker/tsconfig.json ./
RUN npx prisma generate
RUN npx tsc

FROM node:22-alpine AS production
WORKDIR /app
RUN apk add --no-cache openssl
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package*.json ./
RUN chown -R appuser:appgroup /app
USER appuser
CMD ["node", "dist/index.js"]
