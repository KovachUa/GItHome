#!/bin/bash
set -e

echo "🚀 Починаємо CI/CD процес розгортання GItHome в P2SER..."

# 1. Збірка образів
echo "📦 Збираємо Docker-образи з вихідного коду..."
docker compose build

# 2. Тегування для P2SER
echo "🏷️ Тегуємо образи..."
docker tag githome-backend:latest docker.io/library/githome-backend:latest
docker tag githome-frontend:latest docker.io/library/githome-frontend:latest

# 3. Передача в кластер
echo "🚚 Передаємо образи безпосередньо в сховище кластера (containerd)..."
docker save docker.io/library/githome-backend:latest | sudo ctr -n p2ser images import -
docker save docker.io/library/githome-frontend:latest | sudo ctr -n p2ser images import -

# 4. Відправка маніфесту в кластер
echo "📄 Відправляємо конфігурацію (API P2SER)..."
# Викликаємо CLI команду вашого нового кластера з папки бекенду (щоб він знайшов config.yaml і токен)
cd /home/kovach/DOC/IOT/P2SER/backend
./build/p2ser-amd64 deploy -f /home/kovach/DOC/IOT/ГотовіГіт/GItHome/docker-compose.yml

echo "✅ Готово! Кластер прийняв конфігурацію і запустить контейнери."
