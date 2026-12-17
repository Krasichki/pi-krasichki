#!/usr/bin/env bash
# Одноразовый скрипт пакетного переименования pi-llama-cpp -> pi-krasichki.
# Правила упорядочены: длинные/специфичные раньше коротких.
# Стоп-лист (wire-уровень и имена сторонних продуктов) НЕ затрагивается:
#   llama-swap, llamaswap, LlamaSwapServer, LlamaSwapPropsError, Mode.LLAMASWAP,
#   build_info, model_path, chat_template_caps, reasoning_effort_levels,
#   input_modalities, max_model_len, n_ctx, --ctx-size, --fit-ctx,
#   --n-gpu-layers, /v1/chat/completions/control, reasoning_end, ik_llama,
#   "llama.cpp" в комментариях, примеры id моделей (llama-3-8b, "Llama 3 8B").
set -euo pipefail
cd "$(dirname "$0")/.."

FILES=$(grep -rl . src tests --include='*.ts')

apply() {
  local from="$1" to="$2"
  local n
  # grep без совпадений даёт код 1 — при pipefail это убило бы скрипт.
  n=$( { grep -roF --include='*.ts' -- "$from" $FILES || true; } | wc -l )
  if [ "$n" -eq 0 ]; then printf '  %-34s -> %-30s (0, пропуск)\n' "$from" "$to"; return; fi
  printf '  %-34s -> %-30s (%s)\n' "$from" "$to" "$n"
  # shellcheck disable=SC2086
  grep -rlF --include='*.ts' -- "$from" $FILES | xargs sed -i "s|$from|$to|g"
}

echo "== идентификаторы и типы =="
apply pi-llama-cpp                 pi-krasichki
apply LLAMA_SERVER_API_KEY         KRASICHKI_KEY
apply LLAMA_SERVER_URL             KRASICHKI_URL
apply createMockLlamaServerChannel createMockServerChannel
apply LlamaServerChannel           ServerChannel
apply llamaServerChannel           serverChannel
apply LlamaServerBuilder           ServerBuilder
apply TestLlamaCppServer           TestPropsServer
apply LlamaCppServer               PropsServer
apply llamaCppServer               propsServer
apply savedLlamaServerUrl          savedKrasichkiServerUrl
apply getLlamaServers              getKrasichkiServers
apply LlamaServerUrl               KrasichkiServerUrl
apply LlamaServer                  KrasichkiServer
apply llamaServerUrl               krasichkiServerUrl
apply setLlamaSettings             setKrasichkiSettings
apply getLlamaSettings             getKrasichkiSettings
apply deleteLlamaSetting           deleteKrasichkiSetting
apply LlamaSettings                KrasichkiSettings
apply llamaSettings                krasichkiSettings
apply createNonLlamaPayload        createNonKrasichkiPayload

echo "== строки и префиксы =="
apply llama-local                  krasichki-local
apply llama-cpp                    krasichki
apply llama-server                 krasichki
apply Llama.cpp                    Krasichki

echo
echo "== переименование файлов =="
for pair in \
  "src/servers/llamaCppServer.ts:src/servers/propsServer.ts" \
  "src/sse/llamaServerChannel.ts:src/sse/serverChannel.ts" \
  "tests/servers/llamaCppServer.test.ts:tests/servers/propsServer.test.ts" \
  "tests/sse/llamaServerChannel.test.ts:tests/sse/serverChannel.test.ts"; do
  old="${pair%%:*}"; new="${pair##*:}"
  if [ -e "$old" ]; then git mv "$old" "$new"; echo "  $old -> $new"
  elif [ -e "$new" ]; then echo "  $new (уже переименован)"
  else echo "  НЕТ: $old"; fi
done

echo
echo "== стоп-лист цел (должно быть без изменений) =="
for t in 'src: "llama-swap"' 'meta.llamaswap' 'Mode.LLAMASWAP' 'build_info' \
         'chat_template_caps' 'reasoning_effort_levels' 'input_modalities' \
         'max_model_len' '--ctx-size' '--fit-ctx' '--n-gpu-layers' \
         'completions/control' 'reasoning_end' 'ik_llama' 'LlamaSwapServer' \
         'LlamaSwapPropsError'; do
  printf '  %-28s %s\n' "$t" "$( { grep -roF --include='*.ts' -- "$t" src tests || true; } | wc -l )"
done

echo
echo "== осталось (проверить глазами) =="
grep -rnE '[Ll]lama' src tests --include='*.ts' | grep -vE 'llama-swap|llamaswap|LlamaSwap|Mode\.LLAMASWAP|llama\.cpp|llama-3|"Llama 3 8B"|ik_llama' || echo '  (пусто)'
