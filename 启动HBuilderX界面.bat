@echo off
chcp 65001 >nul
echo 正在启动 HBuilderX 可视化界面并加载项目...
start "" "%~dp0tools\HBuilderX\HBuilderX.exe" "%~dp0hbuilderx-pack"
