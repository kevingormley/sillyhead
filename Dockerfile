# Two stages: the first installs everything and builds the web client; the
# second keeps only what the server needs to run, so the image stays small
# and has no build tools in it.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY --from=build /app/dist ./dist
# The official Node image has an unprivileged "node" user: don't run as root.
USER node
EXPOSE 8080
CMD ["node", "src/server/main.ts"]
