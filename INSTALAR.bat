@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Instalador do Visualizador Pro
echo ==================================================
echo   VISUALIZADOR PRO - instalacao automatica
echo ==================================================
echo.
echo Este processo instala o que faltar (Node.js, Rust e as
echo Ferramentas de Build do Visual Studio), compila o programa
echo e abre o instalador. Na primeira vez leva de 10 a 30 minutos.
echo Se o Windows pedir permissao, clique em Sim.
echo.
pause

where winget >nul 2>nul
if errorlevel 1 (
  echo.
  echo O winget nao foi encontrado. Abra a Microsoft Store, atualize o
  echo "Instalador de Aplicativo" e rode este arquivo de novo.
  pause
  exit /b 1
)

set "PATH=%PATH%;%ProgramFiles%\nodejs;%USERPROFILE%\.cargo\bin"

where node >nul 2>nul
if errorlevel 1 (
  echo [1/4] Instalando Node.js...
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
) else (
  echo [1/4] Node.js ja instalado.
)

where cargo >nul 2>nul
if errorlevel 1 (
  echo [2/4] Instalando Rust...
  winget install -e --id Rustlang.Rustup --accept-package-agreements --accept-source-agreements
) else (
  echo [2/4] Rust ja instalado.
)

set "VSW=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
set "TEMVS="
if exist "%VSW%" (
  for /f "usebackq delims=" %%i in (`"%VSW%" -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "TEMVS=%%i"
)
if not defined TEMVS (
  echo [3/4] Instalando Ferramentas de Build do Visual Studio - download grande, aguarde...
  winget install -e --id Microsoft.VisualStudio.2022.BuildTools --accept-package-agreements --accept-source-agreements --override "--wait --passive --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
) else (
  echo [3/4] Ferramentas de Build ja instaladas.
)

set "PATH=%PATH%;%ProgramFiles%\nodejs;%USERPROFILE%\.cargo\bin"
where node >nul 2>nul
if errorlevel 1 goto reabrir
where cargo >nul 2>nul
if errorlevel 1 goto reabrir

echo [4/4] Compilando o Visualizador Pro... aguarde.
call npm install
if errorlevel 1 goto erro
call npm run build
if errorlevel 1 goto erro

echo.
echo Pronto! Abrindo o instalador...
for %%f in ("src-tauri\target\release\bundle\nsis\*.exe") do start "" "%%f"
echo.
echo O programa tambem esta em: src-tauri\target\release\visualizador-pro.exe
pause
exit /b 0

:reabrir
echo.
echo Instalacao dos componentes concluida. Feche esta janela e de dois
echo cliques em INSTALAR.bat novamente para continuar.
pause
exit /b 0

:erro
echo.
echo Ocorreu um erro na compilacao. Tire uma foto desta tela e me envie.
pause
exit /b 1
