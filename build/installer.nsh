; 安装前准备：结束旧进程 + 阻止旧卸载器删掉整个安装目录
;
; 背景：旧版本装在桌面 mini-erp，目录里同时有源码和安装包。
; 旧版卸载器编译时写死了 RMDir /r $INSTDIR，升级时会把整个目录删掉。
; 这里在安装开始前删掉旧版的卸载注册表项，新安装器读不到 UninstallString
; 就会跳过卸载旧版，直接覆盖写入 $INSTDIR，目录里的其他内容不受影响。
!macro customInit
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "化工贸易应收管理系统.exe"'
  Pop $0
  Sleep 800

  DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
!macroend

; 供以后版本使用：升级时只删本程序自己的文件，不删整个目录
!macro customRemoveFiles
  Delete "$INSTDIR\化工贸易应收管理系统.exe"
  Delete "$INSTDIR\Uninstall 化工贸易应收管理系统.exe"

  Delete "$INSTDIR\chrome_100_percent.pak"
  Delete "$INSTDIR\chrome_200_percent.pak"
  Delete "$INSTDIR\resources.pak"

  Delete "$INSTDIR\d3dcompiler_47.dll"
  Delete "$INSTDIR\ffmpeg.dll"
  Delete "$INSTDIR\libEGL.dll"
  Delete "$INSTDIR\libGLESv2.dll"
  Delete "$INSTDIR\vk_swiftshader.dll"
  Delete "$INSTDIR\vulkan-1.dll"

  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\snapshot_blob.bin"
  Delete "$INSTDIR\v8_context_snapshot.bin"
  Delete "$INSTDIR\vk_swiftshader_icd.json"

  Delete "$INSTDIR\LICENSE.electron.txt"
  Delete "$INSTDIR\LICENSES.chromium.html"

  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"
!macroend
