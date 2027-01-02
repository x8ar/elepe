; Read by the installer that Tauri generates. ASCII only: makensis would read
; any other letter in the machine's own code page. The name of the app comes
; from ${PRODUCTNAME}.

; The answer when nobody can be asked. Only hooks-test.nsi sets another one.
!define /ifndef ELEPE_SILENT_ANSWER IDNO

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 \
      "Delete your shelf, listening history, settings and Spotify login from this computer?$\r$\n$\r$\nThis cannot be undone. Your library in Spotify does not change.$\r$\n$\r$\nChoose No to uninstall ${PRODUCTNAME} and keep them." \
      /SD ${ELEPE_SILENT_ANSWER} IDYES elepe_delete_confirmed
    ; No: untick the box, so that the template itself keeps everything.
    StrCpy $DeleteAppDataCheckboxState 0
    elepe_delete_confirmed:
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    ; The key of the database, unless a file that it opens could not be
    ; deleted. Without a word if it stays.
    ${IfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\elepe.db"
    ${AndIfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\elepe.db-wal"
    ${AndIfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\backups\*.*"
      System::Call 'advapi32::CredDeleteW(w "database-key.elepe", i 1, i 0)'
    ${EndIf}
    ; The released app's entry, a generic credential (1).
    System::Call 'advapi32::CredDeleteW(w "spotify-refresh-token.elepe", i 1, i 0) i .r0 ?e'
    Pop $1
    ; 1168: there was no login. That is fine.
    ${If} $0 = 0
    ${AndIf} $1 <> 1168
      MessageBox MB_OK|MB_ICONEXCLAMATION \
        "${PRODUCTNAME} was uninstalled, but Windows did not let it delete your Spotify login.$\r$\n$\r$\nTo delete it yourself, open Credential Manager in Windows and remove spotify-refresh-token.elepe." \
        /SD IDOK
    ${EndIf}
  ${EndIf}
!macroend
