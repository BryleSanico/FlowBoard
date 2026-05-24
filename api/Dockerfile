FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY package*.json ./
COPY api/package.json ./api/
RUN npm ci --workspace=api
COPY api/ ./api/
WORKDIR /app/api
RUN npx prisma generate
RUN npx tsc

FROM node:22-alpine AS production
WORKDIR /app
RUN apk add --no-cache openssl
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/api/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/api/package*.json ./
COPY --from=builder /app/api/prisma ./prisma
RUN chown -R appuser:appgroup /app
USER appuser
CMD ["node", "dist/app.js"]
