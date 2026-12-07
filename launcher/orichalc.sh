#!/usr/bin/env sh
# Тонкая обёртка: найти node и передать аргументы оркестратору.
# Вся логика (Node, pnpm, порты, сборка, автозапуск, коды возврата) — в
# orichalc.mjs: две обёртки с собственной логикой разошлись бы на первой правке.
set -eu

# Корень — по пути скрипта: двойной клик из файлового менеджера запускает его
# не из каталога проекта.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

if ! command -v node >/dev/null 2>&1; then
  echo "Node не найден: поставьте LTS с https://nodejs.org и повторите запуск." >&2
  exit 1
fi

exec node "$SCRIPT_DIR/orichalc.mjs" "$@"
