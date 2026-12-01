# TGGarage 🚗

Личный Telegram-бот для учёта состояния автомобилей. Работает на [Cloudflare Workers](https://workers.cloudflare.com/) + [grammY](https://grammy.dev/) + [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite).

## Возможности

- 🚗 **Несколько автомобилей** — добавляй и переключайся
- 📍 **История пробега** — каждое обновление сохраняется
- 🔧 **Регламент обслуживания** — задаёшь интервалы (км и/или месяцы), бот подсвечивает что пора менять при вводе пробега
- ✅ **Журнал ТО** — отмечаешь выполненное со стоимостью
- 📦 **Запчасти** — ставишь и снимаешь, бот считает сколько прослужила деталь (в км)
- ⛽ **Топливный журнал** — записываешь заправки, бот считает средний расход л/100 км и расходы

## Стек

| Технология | Роль |
|---|---|
| Cloudflare Workers | Serverless runtime |
| grammY | Telegram Bot framework |
| Cloudflare D1 | SQLite-совместимая база данных |
| TypeScript | Типизация |
| Wrangler | CLI для деплоя |

## Быстрый старт

### 1. Предварительные требования

- Node.js 18+
- Аккаунт Cloudflare (бесплатный)
- Telegram-бот от [@BotFather](https://t.me/BotFather)

### 2. Клонируй репозиторий

```bash
git clone https://github.com/EdMuller1986/TGGarage.git
cd TGGarage
npm install
```

### 3. Создай D1 базу данных

```bash
npx wrangler d1 create tggarage-db
```

Скопируй `database_id` из вывода и вставь в `wrangler.jsonc`:

```jsonc
"d1_databases": [{
  "binding": "DB",
  "database_name": "tggarage-db",
  "database_id": "СЮДА_ВСТАВЬ_ID"
}]
```

Примень схему:

```bash
npx wrangler d1 execute tggarage-db --file=schema.sql
```

### 4. Настрой секреты

```bash
npx wrangler secret put BOT_TOKEN
# вводишь токен от BotFather

npx wrangler secret put BOT_INFO
# вводишь JSON из https://api.telegram.org/bot<TOKEN>/getMe → поле "result"
```

В `wrangler.jsonc` замени `REPLACE_WITH_YOUR_TELEGRAM_USER_ID` на свой Telegram user_id (узнать: [@userinfobot](https://t.me/userinfobot)).

### 5. Локальная разработка

Создай `.dev.vars` (не коммитится):

```env
BOT_TOKEN=твой_токен
BOT_INFO={"id":123,"is_bot":true,"first_name":"TGGarage","username":"твой_бот","can_join_groups":false,"can_read_all_group_messages":false,"supports_inline_queries":false}
ALLOWED_USER_ID=твой_telegram_user_id
```

Примень схему локально:

```bash
npx wrangler d1 execute tggarage-db --local --file=schema.sql
```

Запусти:

```bash
npm run dev
```

### 6. Деплой

```bash
npm run deploy
```

После деплоя установи webhook:

```
https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://tggarage.<твой-subdomain>.workers.dev
```

## Структура проекта

```
src/
  index.ts          — точка входа Worker, роутинг команд и колбэков
  types.ts          — типы (Env, MyContext, модели БД)
  db.ts             — все запросы к D1
  keyboards.ts      — InlineKeyboard-шаблоны
  handlers/
    cars.ts         — добавление авто, обновление пробега
    maintenance.ts  — регламент, журнал ТО
    fuel.ts         — заправки, расчёт расхода
    parts.ts        — учёт запчастей
schema.sql          — DDL для D1
wrangler.jsonc      — конфигурация Worker
```

## Лицензия

MIT
