@echo off
rem Тонкая обёртка: найти node и передать аргументы оркестратору.
rem Вся логика (Node, pnpm, порты, сборка, автозапуск, коды возврата) — в
rem orichalc.mjs: две обёртки с собственной логикой разошлись бы на первой правке.
chcp 65001 >nul
setlocal

where node >nul 2>nul
if errorlevel 1 (
  echo Node не найден: поставьте LTS с https://nodejs.org и повторите запуск.
  pause
  exit /b 1
)

node "%~dp0orichalc.mjs" %*
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" (
  echo.
  echo Запуск завершился с кодом %CODE%. Подробности выше и в launcher\.state\launcher.log.
  pause
)
exit /b %CODE%
