@echo off
rem Установка из исходников: зависимости, сборка, служба и окно приложения.
rem Консоль нужна только на время установки; дальше приложение работает как служба.
setlocal
cd /d "%~dp0.."
node "launcher\orichalc.mjs" --install
if errorlevel 1 pause
