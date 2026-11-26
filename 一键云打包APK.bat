@echo off
chcp 65001 >nul
echo ========================================================
echo   快手极速版助手 - HBuilderX 一键云端打包 APK 工具
echo ========================================================
echo.
set "CLI=%~dp0tools\HBuilderX\cli.exe"
set "PROJ=%~dp0hbuilderx-pack"

"%CLI%" open
timeout /t 3 /nobreak >nul
"%CLI%" project open --path "%PROJ%"
echo 正在提交云端打包任务（Android 公共测试证书）...
"%CLI%" pack --project "%PROJ%" --platform android --android.packagename com.ksjsb.localhelper --android.androidpacktype 1 --ignoreWarnings true
echo.
echo 若打包完成，APK 输出路径位于：
echo %PROJ%\unpackage\release\apk\
pause
