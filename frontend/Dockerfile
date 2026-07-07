# === STAGE 1: Збірка фронтенду ===
FROM node:20-alpine AS builder
WORKDIR /app

# Копіюємо конфігурації
COPY package*.json ./
# Встановлюємо залежності під архітектуру хоста
RUN npm install

# Копіюємо вихідний код та збираємо статичні файли
COPY . .
RUN npm run build

# === STAGE 2: Роздача файлів через Nginx ===
FROM nginx:alpine
# Копіюємо збірку з першої стадії
COPY --from=builder /app/dist /usr/share/nginx/html

# Копіюємо кастомний файл конфігурації Nginx (з вимкненим логуванням IP та захистом від ботів)
COPY nginx.conf /etc/nginx/nginx.conf

EXPOSE 80 443
CMD ["nginx", "-g", "daemon off;"]
