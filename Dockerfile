FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN npm install

COPY packages/ packages/
COPY apps/ apps/

RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV PUBLIC_UI_PORT=3000
ENV FAMILY_OS_DATA_DIR=/app/data

VOLUME ["/app/data"]
EXPOSE 3000

WORKDIR /app/apps/server
CMD ["node", "dist/index.js"]
