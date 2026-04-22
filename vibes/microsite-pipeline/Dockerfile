# Stage 1 — install all deps (including devDeps for build)
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Stage 2 — build React client
FROM deps AS build
COPY . .
RUN npm run build:client

# Stage 3 — production image
FROM node:20-alpine AS production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY tsconfig.json ./
COPY assets ./assets
COPY --from=build /app/dist ./dist
EXPOSE 3000
CMD ["node_modules/.bin/ts-node", "-r", "tsconfig-paths/register", "src/server/index.ts"]
