# Backend: Express + SQLite (node:sqlite är inbyggt i Node 22.13+/24)
FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY shared ./shared

ENV PORT=3001
EXPOSE 3001

CMD ["node", "server/index.js"]
