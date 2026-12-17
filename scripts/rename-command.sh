#!/usr/bin/env bash
# Переименование команды Pi: /models -> /krasichki.
# НЕ трогает wire-пути: /v1/models, /models/sse, /models/load, /models/unload,
# импорты вида "../interfaces/endpoints/models", "./menus/models",
# "${ENDPOINT_PREFIX}/models", а также идентификаторы ModelsEndpoint,
# ModelsMenu, /modelsFilterController, /modelsView.
set -euo pipefail
cd "$(dirname "$0")/.."

FILES=$(grep -rl . src tests --include='*.ts')

apply() {
  local from="$1" to="$2" n
  n=$( { grep -roF -- "$from" $FILES || true; } | wc -l )
  if [ "$n" -eq 0 ]; then printf '  %-40s (0, пропуск)\n' "$from"; return; fi
  printf '  %-40s -> %-32s (%s)\n' "$from" "$to" "$n"
  # shellcheck disable=SC2086
  grep -rlF --include='*.ts' -- "$from" $FILES | xargs sed -i "s|$from|$to|g"
}

echo "== регистрация команды =="
apply 'pi.registerCommand("models"' 'pi.registerCommand("krasichki"'

echo "== составные ссылки на команду =="
apply '/models subcommand menus'   '/krasichki subcommand menus'
apply '/models interactive menu'   '/krasichki interactive menu'
apply '/models model list'         '/krasichki model list'
apply '/models ${label}'           '/krasichki ${label}'
apply '/models (next open)'        '/krasichki (next open)'
apply '/models servers'            '/krasichki servers'
apply '/models settings'           '/krasichki settings'
apply '/models overrides'          '/krasichki overrides'
apply '/models reload'             '/krasichki reload'
apply '/models unload'             '/krasichki unload'
apply '/models rush'               '/krasichki rush'
apply '/models scan'               '/krasichki scan'
apply '/models command'            '/krasichki command'
apply '/models listing'            '/krasichki listing'

echo "== одиночные ссылки в известных файлах =="
# notifyMessages.ts: «Run '/models' to retry without timeout and see all models.»
sed -i "s|Run '/models' to retry|Run '/krasichki' to retry|" src/ui/notifyMessages.ts
# command.ts: «`/models` subcommand completions» и т.п.
sed -i 's|`/models`|`/krasichki`|g' src/managers/command.ts
# menus/models.ts: «for the `/models` command»
sed -i 's|`/models`|`/krasichki`|g' src/managers/menus/models.ts
# index.ts: «Single global /models command» — уже покрыто выше, на всякий случай
sed -i 's|// Single global /models command|// Single global /krasichki command|' src/index.ts
# server.ts: «re-scans from `/models` intentionally run»
sed -i 's|re-scans from `/models`|re-scans from `/krasichki`|' src/managers/server.ts
# tests: описания и «then register it on /models»
sed -i 's|completions for /models|completions for /krasichki|; s|retry via /models|retry via /krasichki|; s|on /models"|on /krasichki"|; s|Phase 2: /models without|Phase 2: /krasichki without|' \
  tests/command/commandManager.test.ts tests/managers/server.test.ts

echo
echo "== контроль: wire-пути целы =="
for t in '/v1/models' '/models/sse' '/models/load' '/models/unload' \
         'endpoints/models' 'menus/models' 'ENDPOINT_PREFIX}/models' \
         'ModelsEndpoint' 'ModelsMenu' '/modelsFilterController' '/modelsView'; do
  printf '  %-28s %s\n' "$t" "$( { grep -roF --include='*.ts' -- "$t" src tests || true; } | wc -l )"
done

echo
echo "== осталось /models (должны быть только wire и импорты) =="
grep -rn '/models' src tests --include='*.ts' \
  | grep -v '/v1/models' | grep -v '/models/' | grep -v '/modelsFilter' | grep -v '/modelsView' \
  | sed 's/^\(.\{150\}\).*/\1…/' || echo '  (пусто)'
