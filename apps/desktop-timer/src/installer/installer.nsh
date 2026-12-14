; GARD: Timer GARD installs for the person who runs the installer (in %LOCALAPPDATA%\Programs), never for
; the whole computer. A per-user install needs no administrator password, and neither does any later
; update: the updater runs the new installer as the same person. Without this macro the assisted
; installer (oneClick: false) would ask "only for me / for everyone", and "for everyone" brings the
; administrator prompt back for the install and for every update after it.
;
; electron-builder calls customInstallMode before it shows that question (templates/nsis/multiUserUi.nsh).
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
