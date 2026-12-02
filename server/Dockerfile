FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 3000
# 啟動前自動執行 migration
CMD ["sh", "-c", "node src/migrate.js && node src/index.js"]
