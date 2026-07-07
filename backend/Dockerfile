# === STAGE 1: Компіляція бінарного файлу ===
FROM rust:slim AS builder
WORKDIR /app

# Встановлюємо необхідні системні бібліотеки для збірки
RUN apt-get update && apt-get install -y \
    pkg-config \
    libssl-dev \
    git \
    && rm -rf /var/lib/apt/lists/*

# Копіюємо вихідний код проекту
COPY Cargo.toml ./
# Створюємо фіктивний src/main.rs для кешування залежностей Cargo
RUN mkdir src && echo "fn main() {}" > src/main.rs
RUN cargo build --release
RUN rm -rf src

# Тепер копіюємо справжні файли коду та міграцій і збираємо реліз
COPY src ./src
COPY migrations ./migrations
# Оновлюємо мітку зміни файлів, щоб змусити Cargo перезібрати проект
RUN touch src/main.rs
RUN cargo build --release

# === STAGE 2: Рантайм образ з мінімальним розміром ===
FROM debian:trixie-slim
WORKDIR /app

# Встановлюємо системні утиліти для роботи Git та GPG (без логування IP)
RUN apt-get update && apt-get install -y \
    git \
    ca-certificates \
    libssl3 \
    gpg \
    && rm -rf /var/lib/apt/lists/*

# Копіюємо скомпільований бінарник з першої стадії
COPY --from=builder /app/target/release/githome-backend /app/githome-backend

# Експонуємо порти: 8080 для HTTP API, 2222 для кастомного SSH Git-сервера
EXPOSE 8080 2222

CMD ["/app/githome-backend"]
