# Уведомление о происхождении

`@krasichka/pi-krasichki` — форк проекта
[`pi-llama-cpp`](https://github.com/gsanhueza/pi-llama-cpp)
версии 0.25.0, автор оригинала — **Gabriel Sanhueza**
(<https://github.com/gsanhueza>).

Оригинал распространяется по лицензии MIT (см. `LICENSE.md`). Настоящий
форк сохраняет эту лицензию и указание на авторство оригинала, как
требует её текст.

## Что изменено относительно оригинала

- Пакет переименован: `pi-llama-cpp` → `@krasichka/pi-krasichki`.
- Ключ настроек: `llamaSettings` → `krasichkiSettings`.
- Префикс провайдера Pi: `llama-server` → `krasichki`.
- Отображаемое имя провайдера: `Llama.cpp` → `Krasichki`.
- Команда: `/models` → `/krasichki`.
- Переменные окружения: `LLAMA_SERVER_URL` → `KRASICHKI_URL`,
  `LLAMA_SERVER_API_KEY` → `KRASICHKI_KEY`.
- Переименованы типы и модули (см. `docs/rename.md`).

## Что сохранено без изменений

Имена, приходящие с сервера по сети или уходящие на него, — они являются
частью протокола и сторонних продуктов, а не нашими идентификаторами:

- `src: "llama-swap"` в `/props` — признак режима llama-swap;
- `meta.llamaswap.*` в `/v1/models` — расширение протокола llama-swap;
- `Mode.LLAMASWAP`, `LlamaSwapServer`, `LlamaSwapPropsError`;
- поля llama.cpp: `build_info`, `model_path`, `chat_template_caps`,
  `reasoning_effort_levels`, `input_modalities`, `max_model_len`, `n_ctx`;
- флаги `llama-server`: `--ctx-size`, `--fit-ctx`, `--n-gpu-layers`;
- эндпоинт `/v1/chat/completions/control` и действие `reasoning_end`.

Полный список — `docs/rename.md`.
