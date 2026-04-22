# Stage 1 — install deps at monorepo root
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/lambdas/pipeline/intelligence/account-plan-analysis/package.json \
     ./packages/lambdas/pipeline/intelligence/account-plan-analysis/
COPY packages/lambdas/pipeline/intelligence/web-research/package.json \
     ./packages/lambdas/pipeline/intelligence/web-research/
COPY packages/lambdas/pipeline/intelligence/company-report/package.json \
     ./packages/lambdas/pipeline/intelligence/company-report/
COPY packages/lambdas/pipeline/asset-resolution/hero-image/package.json \
     ./packages/lambdas/pipeline/asset-resolution/hero-image/
COPY packages/lambdas/pipeline/asset-resolution/executive-quote/package.json \
     ./packages/lambdas/pipeline/asset-resolution/executive-quote/
COPY packages/lambdas/pipeline/asset-resolution/customer-quote/package.json \
     ./packages/lambdas/pipeline/asset-resolution/customer-quote/
COPY packages/lambdas/pipeline/asset-resolution/case-studies/package.json \
     ./packages/lambdas/pipeline/asset-resolution/case-studies/
COPY packages/lambdas/pipeline/asset-resolution/logo-compositing/package.json \
     ./packages/lambdas/pipeline/asset-resolution/logo-compositing/
COPY packages/lambdas/pipeline/copy-generation/package.json \
     ./packages/lambdas/pipeline/copy-generation/
COPY packages/lambdas/pipeline/image-selection/package.json \
     ./packages/lambdas/pipeline/image-selection/
COPY packages/lambdas/pipeline/build-trigger/package.json \
     ./packages/lambdas/pipeline/build-trigger/
COPY vibes/microsite-pipeline/package.json ./vibes/microsite-pipeline/
RUN npm ci

# Stage 2 — build React client
FROM deps AS build
WORKDIR /app
COPY packages/shared/src ./packages/shared/src
COPY vibes/microsite-pipeline/src ./vibes/microsite-pipeline/src
COPY vibes/microsite-pipeline/vite.config.ts \
     vibes/microsite-pipeline/tsconfig.json \
     ./vibes/microsite-pipeline/
WORKDIR /app/vibes/microsite-pipeline
RUN npm run build:client

# Stage 3 — production image
FROM node:20-alpine AS production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY packages/shared/src ./packages/shared/src
COPY packages/shared/package.json ./packages/shared/
COPY packages/lambdas/pipeline ./packages/lambdas/pipeline
COPY vibes/microsite-pipeline/src ./vibes/microsite-pipeline/src
COPY vibes/microsite-pipeline/package.json \
     vibes/microsite-pipeline/tsconfig.json \
     ./vibes/microsite-pipeline/
COPY --from=build /app/vibes/microsite-pipeline/dist ./vibes/microsite-pipeline/dist
WORKDIR /app/vibes/microsite-pipeline
EXPOSE 3000
CMD ["node_modules/.bin/ts-node", "-r", "tsconfig-paths/register", "src/server/index.ts"]
