# ProjectBaseAI

База знаний команды разработки с AI-нормализацией фактов и семантическим поиском.

## Запуск

```bash
npm install
npm run dev
```

## Локальный Docker-стек (Next + Supabase + LM Studio)

1. Проверь файл `.env.docker` (там уже есть локальные ключи для Supabase).
2. Подними стек:

```bash
docker compose --env-file .env.docker up -d --build
```

3. Примени миграцию в локальную БД:

```bash
docker exec -i projectbaseai-db psql -U postgres -d postgres < supabase/migrations/20260412162000_init_facts.sql
```

Локальные адреса:

- Next.js: `http://localhost:3000`
- Supabase Gateway (Kong): `http://localhost:8000`

LLM запускается отдельно в LM Studio. В UI на главной странице укажи адрес локального сервера (например `http://127.0.0.1:1234`).

## Переменные окружения

Скопируй `.env.example` в `.env` и заполни значения:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `GEMINI_API_KEY`
- `LLM_PROVIDER` (`gemini` или `local`)
- `LLM_BASE_URL` (для локальной модели)
- `LLM_MODEL` (например `google/gemma-4-e4b`)
- `LLM_EMBEDDING_MODEL` (опционально; если не указан, векторизация отключается и используется keyword fallback)

Опциональные настройки:

- `FACT_DUPLICATE_THRESHOLD` (по умолчанию `0.92`)
- `FACT_SEARCH_MATCH_THRESHOLD` (по умолчанию `0.75`)

## Supabase

Примени SQL-миграцию:

- `supabase/migrations/20260412162000_init_facts.sql`

Она создает таблицу `facts`, индексы, RLS-политики и RPC-функцию `match_facts` для vector search.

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
