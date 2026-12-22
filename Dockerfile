FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY scripts/ scripts/
COPY src/ src/
COPY web/ web/
COPY start.mjs ./
RUN mkdir -p /app/data && chown node:node /app/data
ENV HOST=0.0.0.0 NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
CMD ["node","start.mjs","phone"]
