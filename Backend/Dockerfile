FROM node:24-bookworm-slim AS base

WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS development
ENV NODE_ENV=development
RUN npm ci && npm cache clean --force
COPY --chown=node:node src ./src
USER node
EXPOSE 3000
CMD ["npm", "run", "dev", "--", "--watch", "src", "--legacy-watch", "--delay", "1"]

FROM base AS production
ENV NODE_ENV=production
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node src ./src

USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
