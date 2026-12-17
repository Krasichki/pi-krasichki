# Переименование: `pi-llama-cpp` → `pi-krasichki`

Документ фиксирует, что именно переименовано в форке относительно
оригинала [`pi-llama-cpp`](https://github.com/gsanhueza/pi-llama-cpp)
0.25.0, а что намеренно оставлено. Скрипты, которыми переименование
выполнено, лежат в `scripts/` и идемпотентны.

## 1. Зачем

Требование владельца: расширение должно называться и вести себя как
клиент Красичек, а не как клиент llama.cpp. При этом оно остаётся
совместимым с обычными llama.cpp-серверами — они понадобятся как
`extraServers` после интеграции с площадкой.

## 2. Пакет и публичные имена

| Было | Стало |
| --- | --- |
| пакет `pi-llama-cpp` | `@krasichka/pi-krasichki` |
| ключ настроек `llamaSettings` | `krasichkiSettings` |
| legacy-ключ `llamaServerUrl` | `krasichkiServerUrl` |
| префикс провайдера Pi `llama-server` | `krasichki` |
| ID провайдера `llama-server=<url>` | `krasichki=<url>` |
| отображаемое имя `Llama.cpp` | `Krasichki` |
| команда `/models` | `/krasichki` |
| префикс предупреждений `[pi-llama-cpp]` | `[pi-krasichki]` |
| `LLAMA_SERVER_URL` | `KRASICHKI_SERVER_URL` |
| `LLAMA_SERVER_API_KEY` | `KRASICHKI_SERVER_API_KEY` |
| константа `LLAMA_SERVER_URL` (адрес по умолчанию) | `DEFAULT_SERVER_URL` |

### Имена `KRASICHKI_URL` и `KRASICHKI_KEY` — свободны

По требованию владельца это должны быть **один адрес площадки и один ключ
площадки**. В оригинале эти имена (с префиксом `LLAMA_`) означали адреса
llama.cpp-серверов и их ключ, поэтому они переехали на
`KRASICHKI_SERVER_URL` и `KRASICHKI_SERVER_API_KEY`, а константа адреса по
умолчанию — на `DEFAULT_SERVER_URL`.

Сейчас `KRASICHKI_URL` и `KRASICHKI_KEY` в коде не встречаются вовсе —
они зарезервированы под интеграцию с `krasichki.ru`.

## 3. Типы, модули, файлы

| Было | Стало | Почему так |
| --- | --- | --- |
| `LlamaSettings` | `KrasichkiSettings` | наш тип настроек |
| `LlamaServer` (запись в `servers[]`) | `KrasichkiServer` | наш тип конфигурации |
| `LlamaServerChannel` | `ServerChannel` | SSE-канал к серверу |
| `LlamaServerBuilder` | `ServerBuilder` | билдер записи сервера |
| `LlamaCppServer` | `PropsServer` | базовый класс режимов, отдающих `/props`; имя описывает признак, а не продукт |
| `getLlamaSettings` / `setLlamaSettings` / `deleteLlamaSetting` / `getLlamaServers` | `getKrasichkiSettings` / `setKrasichkiSettings` / `deleteKrasichkiSetting` / `getKrasichkiServers` | методы настроек |
| `src/servers/llamaCppServer.ts` | `src/servers/propsServer.ts` | см. выше |
| `src/sse/llamaServerChannel.ts` | `src/sse/serverChannel.ts` | |
| `tests/servers/llamaCppServer.test.ts` | `tests/servers/propsServer.test.ts` | |
| `tests/sse/llamaServerChannel.test.ts` | `tests/sse/serverChannel.test.ts` | |

Переименованы также локальные переменные и тестовые хелперы:
`savedLlamaServerUrl` → `savedKrasichkiServerUrl`,
`createMockLlamaServerChannel` → `createMockServerChannel`,
`createNonLlamaPayload` → `createNonKrasichkiPayload`,
`TestLlamaCppServer` → `TestPropsServer`,
`llamaCppServer` → `propsServer`.

## 4. Что намеренно НЕ переименовано

### 4.1. Поля и значения, приходящие с сервера по сети

Это часть протокола. Переименование сломало бы определение режима и
метаданные моделей.

| Не тронуто | Где |
| --- | --- |
| `src: "llama-swap"` в `/props` | признак режима llama-swap (`utils/detectMode.ts`) |
| `meta.llamaswap.*` в `/v1/models` | расширение протокола llama-swap |
| `Mode.LLAMASWAP`, `LlamaSwapServer`, `LlamaSwapPropsError` | режим и его типы |
| `build_info`, `model_path` | признаки llama.cpp в `detectMode` |
| `chat_template_caps.*`, `reasoning_effort_levels` | поля llama.cpp |
| `architecture.input_modalities`, `meta.n_ctx`, `max_model_len` | поля `/v1/models` |
| `--ctx-size`, `--fit-ctx`, `--n-gpu-layers` | флаги `llama-server` в `status.args` |
| `/v1/chat/completions/control`, `reasoning_end` | эндпоинт и действие для `/krasichki rush` |
| `/v1/models`, `/models/sse`, `/models/load`, `/models/unload` | wire-пути |
| `ModelsEndpoint`, `ModelsMenu`, `modelsFilterController`, `modelsView` | внутренние идентификаторы без «llama» |

### 4.2. Имена сторонних продуктов в комментариях

`llama.cpp`, `llama-swap`, `ik_llama.cpp` в комментариях и документации
остались: они называют реальный upstream, и подмена их на «krasichki»
сделала бы комментарии ложными.

### 4.3. Примеры идентификаторов моделей

`llama-3-8b`, `llama`, `"Llama 3 8B"` в примерах конфигурации, плейсхолдерах
и тестах — это примеры реальных ID моделей, а не наши идентификаторы.

## 5. Скрипты

| Скрипт | Что делает |
| --- | --- |
| `scripts/rename-to-krasichki.sh` | идентификаторы, типы, строки, префиксы, переименование файлов; печатает контроль стоп-листа |
| `scripts/rename-command.sh` | команда `/models` → `/krasichki`; не трогает wire-пути |
| `scripts/reserve-platform-names.sh` | освобождает `KRASICHKI_URL` / `KRASICHKI_KEY` под площадку |

Все три идемпотентны: повторный запуск ничего не меняет и печатает
`(0, пропуск)`.

## 6. Проверка

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest run — 53 файла, 872 теста
```

Оба гейта зелёные после переименования. Тесты оригинала — лучший страж
стоп-листа: они проверяют, что wire-поля не поехали.

Контроль стоп-листа (количество вхождений должно совпадать с оригиналом):

```bash
grep -roF --include='*.ts' -e 'src: "llama-swap"' -e 'meta.llamaswap' \
  -e 'build_info' -e 'chat_template_caps' -e 'reasoning_effort_levels' \
  -e 'input_modalities' -e 'max_model_len' -e '--ctx-size' -e '--fit-ctx' \
  -e 'completions/control' -e 'reasoning_end' src tests | sort | uniq -c
```

## 7. Что дальше

Интеграция с площадкой сделана: один адрес и один ключ
(`krasichkiSettings.url` / `.key`), модели и их состояние, провайдер на
каждую онлайн-ноду. Как это устроено —
[`platform.md`](platform.md).

Не сделано (и не может быть сделано на стороне расширения, пока у
площадки нет соответствующих маршрутов): выгрузка модели через площадку,
прогресс загрузки в процентах, `/krasichki rush`. Подробнее —
[`platform.md`](platform.md) §6.
