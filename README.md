# ProjectBaseAI

База знаний команды разработки с AI-нормализацией фактов и семантическим поиском. Внешние облачные API не используются: Supabase-совместимый стек и Ollama поднимаются в Docker.

## Запуск

```bash
npm install
npm run dev
```

Для `npm run dev` на машине разработчика нужны переменные `NEXT_PUBLIC_SUPABASE_*` (URL и ключ вашего локального Kong, как в Docker) и при необходимости `LLM_BASE_URL` (по умолчанию `http://127.0.0.1:11434` для Ollama на хосте).

## Локальный Docker-стек (Next + Supabase + Ollama)

1. Проверь файл `.env.docker` (локальные ключи для Supabase в стеке).
2. Подними стек:

```bash
docker compose --env-file .env.docker up -d --build
```

Клиентский код собирается с `NEXT_PUBLIC_SUPABASE_*` из **build-args** образа (в compose они берутся из того же `.env.docker`, что и переменные запуска). После смены URL или anon-ключа пересобери образ: `docker compose --env-file .env.docker build --no-cache app`.

3. Примени миграцию в локальную БД (таблица `public.facts`):

   - **Новый стек** (пустой том БД): SQL из `supabase/migrations/…` подключается как `docker-entrypoint-initdb.d/zz99_init_facts.sql` и выполнится сам при первом `up`.
   - **Уже был поднят контейнер `db` раньше** (том не пустой): initdb не повторится — один раз выполни:

```bash
docker exec -i projectbaseai-db psql -U postgres -d postgres < supabase/migrations/20260412162000_init_facts.sql
docker exec -i projectbaseai-db psql -U postgres -d postgres < supabase/migrations/20260514120000_background_jobs.sql
```

4. Таблица `public.background_jobs` (очередь фоновых задач фактов/поиска): для **нового** тома применится скрипт `zz100_background_jobs.sql` из compose; для существующей БД выполни вторую команду `psql` выше (после миграции `facts`).

### Локальные адреса

- Next.js: `http://localhost:3000`
- Supabase Gateway (Kong): `http://localhost:8000`
- Ollama (с хоста): `http://localhost:11434`
- Mailpit (ловушка для писем GoTrue, опционально смотреть): `http://localhost:8025`

Сервис `app` внутри Docker ходит в Kong по `SUPABASE_SERVER_URL` и в Ollama по `http://ollama:11434` (см. `docker-compose.yaml`). Браузер по-прежнему использует `NEXT_PUBLIC_SUPABASE_URL=http://localhost:8000`.

Опционально в UI можно передать другой `llmBaseUrl` в запросах API (например свой Ollama на хосте при отладке); иначе используется `LLM_BASE_URL` из окружения сервера.

## Переменные окружения

Обязательные:

- `NEXT_PUBLIC_SUPABASE_URL` — URL Kong для браузера (в Docker: `http://localhost:8000`)
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — anon key

Для процесса Next **внутри Docker** (чтобы серверные маршруты достучались до Kong):

- `SUPABASE_SERVER_URL` — например `http://kong:8000` (уже задано в `docker-compose.yaml`)

LLM (локальный OpenAI-совместимый API, по умолчанию Ollama):

- `LLM_BASE_URL` (по умолчанию `http://127.0.0.1:11434`)
- `LLM_MODEL` (по умолчанию `gemma3:4b`)
- `LLM_EMBEDDING_MODEL` — если не задан, векторный поиск отключён и используется keyword fallback (в Docker по умолчанию: `nomic-embed-text`)

Прочее:

- `LLM_ENABLED` — выключить LLM: `false`
- `FACT_DUPLICATE_THRESHOLD` (по умолчанию `0.92`)
- `FACT_SEARCH_MATCH_THRESHOLD` (по умолчанию `0.75`)

## Supabase

Примени SQL-миграции:

- `supabase/migrations/20260412162000_init_facts.sql` — таблица `facts`, индексы, RLS, `match_facts`.
- `supabase/migrations/20260514120000_background_jobs.sql` — таблица `background_jobs` для асинхронной обработки фактов и поиска (RLS по `user_id`).

## Полезные команды

```bash
npm run lint
npm run test
npm run build
```

## CI

GitHub Actions workflow: `.github/workflows/ci.yml`.

На каждый push и pull request выполняются:

1. `npm run lint`
2. `npm run test`
3. `npm run build`
