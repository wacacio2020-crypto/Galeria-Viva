; Instalador do Visualizador Pro (NSIS) - com escolha de componentes e pasta
Unicode true
!include "MUI2.nsh"

!define NOME "Visualizador Pro"
!define EXE "visualizador-pro.exe"
!define VERSAO "1.0.0"
!define CHAVE_UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\VisualizadorPro"
!define PROGID "VisualizadorPro.Imagem"

Name "${NOME}"
OutFile "VisualizadorPro-Instalador.exe"
InstallDir "$LOCALAPPDATA\Programs\${NOME}"
InstallDirRegKey HKCU "Software\VisualizadorPro" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${NOME} ${VERSAO}"
ShowInstDetails show

!define MUI_ICON "src-tauri\icons\icon.ico"
!define MUI_UNICON "src-tauri\icons\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "src-tauri\installer\sidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "src-tauri\installer\sidebar.bmp"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao ${NOME}"
!define MUI_WELCOMEPAGE_TEXT "Este assistente vai instalar o ${NOME} no seu computador.$\r$\n$\r$\nNas próximas telas você escolhe o que instalar e em qual pasta.$\r$\n$\r$\nClique em Avançar para continuar."
!define MUI_COMPONENTSPAGE_TEXT_TOP "Marque os itens que você quer instalar. Para ter o ícone na área de trabalho, deixe marcado o atalho correspondente."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o ${NOME} agora"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "${NOME} (obrigatório)" SecApp
  SectionIn RO
  SetOutPath "$INSTDIR"
  File "src-tauri\target\release\${EXE}"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"

  WriteRegStr HKCU "Software\VisualizadorPro" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${CHAVE_UNINST}" "DisplayName" "${NOME}"
  WriteRegStr HKCU "${CHAVE_UNINST}" "DisplayVersion" "${VERSAO}"
  WriteRegStr HKCU "${CHAVE_UNINST}" "Publisher" "${NOME}"
  WriteRegStr HKCU "${CHAVE_UNINST}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${CHAVE_UNINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${CHAVE_UNINST}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${CHAVE_UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${CHAVE_UNINST}" "NoRepair" 1
SectionEnd

Section "Atalho na área de trabalho" SecDesktop
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  ; tenta a área de trabalho do Windows e, se falhar, as pastas comuns (inclusive OneDrive)
  StrCpy $0 "$DESKTOP\${NOME}.lnk"
  CreateShortcut "$0" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  IfFileExists "$0" atalho_ok 0
  StrCpy $0 "$PROFILE\Desktop\${NOME}.lnk"
  CreateShortcut "$0" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  IfFileExists "$0" atalho_ok 0
  StrCpy $0 "$PROFILE\OneDrive\Desktop\${NOME}.lnk"
  CreateShortcut "$0" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  IfFileExists "$0" atalho_ok 0
  StrCpy $0 "$PROFILE\OneDrive\Área de Trabalho\${NOME}.lnk"
  CreateShortcut "$0" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  IfFileExists "$0" atalho_ok 0
  StrCpy $0 "$PROFILE\Área de Trabalho\${NOME}.lnk"
  CreateShortcut "$0" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  IfFileExists "$0" atalho_ok 0
  DetailPrint "Não foi possível criar o atalho na área de trabalho."
  MessageBox MB_OK|MB_ICONEXCLAMATION "Não consegui criar o atalho na área de trabalho. O programa foi instalado e está no Menu Iniciar."
  Goto atalho_fim
  atalho_ok:
  DetailPrint "Atalho criado em: $0"
  WriteRegStr HKCU "Software\VisualizadorPro" "AtalhoDesktop" "$0"
  atalho_fim:
SectionEnd

Section "Atalho no Menu Iniciar" SecMenu
  CreateShortcut "$SMPROGRAMS\${NOME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
SectionEnd

Section "Mostrar em 'Abrir com' para imagens" SecAbrirCom
  WriteRegStr HKCU "Software\Classes\${PROGID}" "" "Imagem (${NOME})"
  WriteRegStr HKCU "Software\Classes\${PROGID}\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\${PROGID}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\.jpg\OpenWithProgids" "${PROGID}" ""
  WriteRegStr HKCU "Software\Classes\.jpeg\OpenWithProgids" "${PROGID}" ""
  WriteRegStr HKCU "Software\Classes\.png\OpenWithProgids" "${PROGID}" ""
  WriteRegStr HKCU "Software\Classes\.bmp\OpenWithProgids" "${PROGID}" ""
  WriteRegStr HKCU "Software\Classes\.gif\OpenWithProgids" "${PROGID}" ""
  WriteRegStr HKCU "Software\Classes\.webp\OpenWithProgids" "${PROGID}" ""
SectionEnd

Section "Uninstall"
  ReadRegStr $0 HKCU "Software\VisualizadorPro" "AtalhoDesktop"
  StrCmp $0 "" +2 0
  Delete "$0"
  Delete "$DESKTOP\${NOME}.lnk"
  Delete "$SMPROGRAMS\${NOME}.lnk"
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\Desinstalar.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${CHAVE_UNINST}"
  DeleteRegKey HKCU "Software\VisualizadorPro"
  DeleteRegKey HKCU "Software\Classes\${PROGID}"
  DeleteRegValue HKCU "Software\Classes\.jpg\OpenWithProgids" "${PROGID}"
  DeleteRegValue HKCU "Software\Classes\.jpeg\OpenWithProgids" "${PROGID}"
  DeleteRegValue HKCU "Software\Classes\.png\OpenWithProgids" "${PROGID}"
  DeleteRegValue HKCU "Software\Classes\.bmp\OpenWithProgids" "${PROGID}"
  DeleteRegValue HKCU "Software\Classes\.gif\OpenWithProgids" "${PROGID}"
  DeleteRegValue HKCU "Software\Classes\.webp\OpenWithProgids" "${PROGID}"
SectionEnd
