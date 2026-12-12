# Node 24 chạy thẳng file .ts, không cần bước build.
FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
ENV PORT=3000
EXPOSE 3000
# Chạy bằng user thường thay vì root; rooms/ và img/ cần ghi được.
RUN mkdir -p rooms && chown -R node:node rooms img
USER node
CMD ["node", "server.ts"]
