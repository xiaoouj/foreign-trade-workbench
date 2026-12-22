FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY client-identity.js freight.js server.js chat-sync.js ai-agent.js sales-records.js doc-parser.js doc-parser-worker.js release-notice.js catalog-routes.js catalog-store.js catalog-upload.js inquiry-intake.js inquiry-link.js product-catalog.js quote-version-merge.js audit-summary.js catalog-exchange.js order-exchange.js CHANGELOG.md ./
COPY db ./db
COPY public ./public
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
ENV NODE_ENV=production PORT=4173 FTW_DATA_DIR=/app/data
EXPOSE 4173
CMD ["node", "server.js"]
