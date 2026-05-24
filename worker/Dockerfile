FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY package*.json ./
COPY worker/package.json ./worker/
RUN npm ci --workspace=worker
COPY api/prisma ./prisma
COPY worker/src ./worker/src
COPY worker/tsconfig.json ./worker/
RUN npx prisma generate
WORKDIR /app/worker
RUN npx tsc

FROM node:22-alpine AS production
WORKDIR /app
RUN apk add --no-cache openssl
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/worker/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/worker/package*.json ./
RUN chown -R appuser:appgroup /app
USER appuser
CMD ["node", "dist/index.js"]
