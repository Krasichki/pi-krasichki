#!/usr/bin/env bash
# Освобождаем имена KRASICHKI_URL и KRASICHKI_KEY под площадку krasichki.ru
# (один адрес и один ключ — требование владельца). Имена, которые сейчас
# заняты под «адрес(а) llama.cpp-серверов» и «ключ llama.cpp-сервера»,
# переезжают на KRASICHKI_SERVER_URL и KRASICHKI_SERVER_API_KEY.
#
# Порядок важен: сначала самые специфичные вхождения (process.env.*),
# потом константа и её импорты.
set -euo pipefail
cd "$(dirname "$0")/.."

FILES=$(grep -rl . src tests --include='*.ts')

apply() {
  local from="$1" to="$2" n
  n=$( { grep -roF --include='*.ts' -- "$from" $FILES || true; } | wc -l )
  if [ "$n" -eq 0 ]; then printf '  %-42s (0, пропуск)\n' "$from"; return; fi
  printf '  %-42s -> %-32s (%s)\n' "$from" "$to" "$n"
  # shellcheck disable=SC2086
  grep -rlF --include='*.ts' -- "$from" $FILES | xargs sed -i "s|$from|$to|g"
}

echo "== переменные окружения =="
apply 'process.env.KRASICHKI_URL'  'process.env.KRASICHKI_SERVER_URL'
apply 'process.env.KRASICHKI_KEY'  'process.env.KRASICHKI_SERVER_API_KEY'
apply '`KRASICHKI_KEY`'            '`KRASICHKI_SERVER_API_KEY`'
apply '`KRASICHKI_URL`'            '`KRASICHKI_SERVER_URL`'
apply 'KRASICHKI_KEY is set'       'KRASICHKI_SERVER_API_KEY is set'
apply 'KRASICHKI_URL is set'       'KRASICHKI_SERVER_URL is set'

echo "== константа адреса по умолчанию =="
apply 'export const KRASICHKI_URL' 'export const DEFAULT_SERVER_URL'
apply 'KRASICHKI_URL = '           'DEFAULT_SERVER_URL = '
apply '  KRASICHKI_URL,'           '  DEFAULT_SERVER_URL,'
apply '{ KRASICHKI_URL }'          '{ DEFAULT_SERVER_URL }'
apply 'import { KRASICHKI_URL }'   'import { DEFAULT_SERVER_URL }'
apply '.KRASICHKI_URL'             '.DEFAULT_SERVER_URL'

echo
echo "== контроль: KRASICHKI_URL / KRASICHKI_KEY больше не заняты =="
grep -rn 'KRASICHKI_URL\|KRASICHKI_KEY' src tests --include='*.ts' \
  | sed 's/^\(.\{140\}\).*/\1…/' || echo '  (пусто — имена свободны)'

echo
echo "== новые имена на месте =="
for t in DEFAULT_SERVER_URL KRASICHKI_SERVER_URL KRASICHKI_SERVER_API_KEY; do
  printf '  %-30s %s\n' "$t" "$( { grep -roF --include='*.ts' -- "$t" src tests || true; } | wc -l )"
done
