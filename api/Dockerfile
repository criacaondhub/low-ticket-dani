# Build a partir da raiz do repositório (docker build -f api/Dockerfile .):
# a API precisa do check-in/perguntas.json, o mesmo arquivo da página.
FROM node:24-alpine AS build
WORKDIR /app
COPY api/package*.json ./
RUN npm ci
COPY api/tsconfig.json ./
COPY api/src ./src
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY api/package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY check-in/perguntas.json ./perguntas.json
# Sem root: a imagem oficial já traz o usuário "node".
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
