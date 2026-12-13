#!/usr/bin/env bash
# Установка из исходников: зависимости, сборка, служба и окно приложения.
# Консоль нужна только на время установки; дальше приложение работает как служба.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node launcher/orichalc.mjs --install
