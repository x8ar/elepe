; Runs the two hooks of hooks.nsh the way the uninstaller does, without it.
; check-installer.ps1 builds it on a CI runner, once as shipped and once with
; -DELEPE_SILENT_ANSWER=IDYES, and runs it with /TICKED and /UPDATE.
;
; It deletes the released app's login. Never run it on a real machine.

Unicode true
Name "Elepe hook check"
OutFile "${OUT}"
RequestExecutionLevel user
SilentInstall silent
!include LogicLib.nsh
!include FileFunc.nsh
!define PRODUCTNAME "the hook check"
; A folder that is not there: the data is gone when the hook runs.
!define BUNDLEID "x8ar.elepe.hook-check"
!include "hooks.nsh"
Var UpdateMode
Var DeleteAppDataCheckboxState

Section
  ; It deletes the released app's login: never outside a CI runner.
  ReadEnvStr $0 GITHUB_ACTIONS
  ${If} $0 != "true"
    SetErrorLevel 3
    Quit
  ${EndIf}
  StrCpy $DeleteAppDataCheckboxState 0
  ${GetOptions} $CMDLINE "/TICKED" $0
  ${IfNot} ${Errors}
    StrCpy $DeleteAppDataCheckboxState 1
  ${EndIf}
  ${GetOptions} $CMDLINE "/UPDATE" $0
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}
  StrCpy $0 ""
  StrCpy $1 ""
  !insertmacro NSIS_HOOK_PREUNINSTALL
  !insertmacro NSIS_HOOK_POSTUNINSTALL
  FileOpen $2 "$EXEDIR\result.txt" w
  FileWrite $2 "state=$DeleteAppDataCheckboxState deleted=$0 error=$1"
  FileClose $2
SectionEnd
