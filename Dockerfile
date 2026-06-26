FROM node:22-slim

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY tsconfig.json ./
COPY src ./src
RUN npm install --save-dev typescript @types/node && npx tsc && npm prune --omit=dev

CMD ["node", "dist/index.js"]
