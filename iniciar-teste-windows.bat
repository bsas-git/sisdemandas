@echo off
chcp 65001 >nul
title SisDemandas - TESTE
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao esta instalado neste computador.
  echo Instale a versao LTS em https://nodejs.org e abra este arquivo de novo.
  pause
  exit /b 1
)
set TESTE=1
set PORTA=8081
set DADOS=dados-teste
node server.js
pause
