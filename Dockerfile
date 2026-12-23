# Husbyggare: bygger appen och kör servern som sparar husen.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server ./server
ENV PORT=3002 VISA_PORT=3004 HUSBYGGARE_DATA=/data NODE_ENV=production
VOLUME /data
EXPOSE 3002 3004
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://localhost:3002/api/health || exit 1
CMD ["node", "server/server.mjs"]
