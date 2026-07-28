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

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" &> /dev/null && pwd)"
P2SER_DIR="${P2SER_DIR:-$SCRIPT_DIR/../../P2SER/backend}"

if [ ! -d "$P2SER_DIR" ]; then
    echo "❌ Помилка: Не знайдено директорію P2SER ($P2SER_DIR). Встановіть змінну середовища P2SER_DIR."
    exit 1
fi

cd "$P2SER_DIR"
./build/p2ser-amd64 deploy -f "$SCRIPT_DIR/docker-compose.yml"

echo "✅ Готово! Кластер прийняв конфігурацію і запустить контейнери."
