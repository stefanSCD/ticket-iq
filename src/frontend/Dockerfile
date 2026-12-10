# Build from the repository root so the contract schemas are in the build context:
#   docker build -f src/frontend/Dockerfile -t ticketiq-frontend .
FROM node:22-alpine AS build
WORKDIR /repo/src/frontend
COPY src/frontend/package.json src/frontend/package-lock.json ./
RUN npm ci
COPY src/contracts /repo/src/contracts
COPY src/frontend/ ./
# Live mode: no fixtures and no credentials in the bundle. Build args are baked in, so
# only non-secret values belong here.
ARG VITE_API_MODE=live
ARG VITE_API_BASE=/api/v1
ENV VITE_API_MODE=$VITE_API_MODE VITE_API_BASE=$VITE_API_BASE
RUN npm run build && if [ "$VITE_API_MODE" = "live" ]; then npm run check:bundle; fi

FROM nginxinc/nginx-unprivileged:1.27-alpine
# nginx renders templates/*.template with environment variables at container start.
ENV AGENT_UPSTREAM=http://agent:8000 DNS_RESOLVER=127.0.0.11
COPY src/frontend/docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/src/frontend/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
