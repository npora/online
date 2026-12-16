FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit
COPY src ./src
USER node
CMD ["node","src/server.mjs"]
