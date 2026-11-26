@echo off
chcp 65001 >nul
echo ========================================================
echo   快手极速版助手 - 本地 Gradle + Android SDK 一键编译 APK
echo ========================================================
echo.
cd /d "%~dp0"

echo [1/3] 编译 Vue 3 + Vite 前端静态资源...
call npm run build:h5
if errorlevel 1 goto :err

echo [2/3] 同步静态资源至 Android Studio 工程 assets/www...
xcopy /E /Y /I "dist\build\h5\*" "android-studio\app\src\main\assets\www\" >nul

echo [3/3] 调用 Gradle 编译正式签名 Release APK...
cd /d "%~dp0android-studio"
set "JAVA_HOME=C:\Program Files\Microsoft\jdk-21.0.12.101-hotspot"
set "ANDROID_HOME=C:\Users\Administrator\AppData\Local\Android\Sdk"
call gradlew.bat assembleRelease --no-daemon --max-workers=2
if errorlevel 1 goto :err

copy /Y "app\build\outputs\apk\release\app-release.apk" "%~dp0快手极速版助手_v1.0.0_release.apk" >nul
echo.
echo ✅ 编译成功！正式签名安装包已输出至：
echo %~dp0快手极速版助手_v1.0.0_release.apk
pause
exit /b 0

:err
echo.
echo ❌ 编译过程中发生错误，请检查上方日志。
pause
exit /b 1
