# Frontend image: build with Node, serve the static files with nginx.

# ---- stage 1: build ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# VITE_API_BASE_URL is deliberately NOT set: the app calls the relative path /api,
# which nginx forwards to the backend (see nginx.conf).
RUN npm run build

# ---- stage 2: serve ----
FROM nginx:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
