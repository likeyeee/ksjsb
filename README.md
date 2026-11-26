# 快手极速版助手 (Uni-app Vue 3 + Android Studio 原生容器工程)

本项目将基于青龙面板（Node.js 环境）的 `ksjsb.js` 自动化脚本重构为**可独立运行的 Android App 完整工程**（Uni-app Vue 3 + Vite 前端 + Android 原生 OkHttp3/ForegroundService/WebView 容器）。

## 核心特性
- **纯本地引擎重构**：剥离 Node.js 依赖，使用 `crypto-js` 与纯 JS 本地签名模块（`getSig56`、`getSig56_2`、`getSig68`），结合原生 `OkHttp3` 桥接完成 HTTP 请求（支持完整自定义请求头与代理配置）。
- **多账号与 Cookie 管理**：本地持久化存储多账号配置，支持手动编辑、批量导入 `ck#salt#proxy` 或抓包请求头原文、一键补全设备指纹参数、自动提取/生成 32 位 Salt，以及内置小黄鸟/Reqable 抓包工具下载指引。
- **内置网页登录提取**：原生 Android `CookieCaptureActivity` 支持快手网页登录与全域名 `HttpOnly Cookie` 嗅探提取。
- **前台保活与定时任务**：内置 Android `ForegroundService`（`PARTIAL_WAKE_LOCK` + `WIFI_MODE_FULL_HIGH_PERF`）、防后台节流 `KeepAliveWebView`、电池优化白名单引导、每日定时执行与实时滚动日志控制台。

## 目录结构

```text
ksjsb/
├── src/                        # Uni-app (Vue 3 + Vite) 前端与核心任务引擎
│   ├── engine/ksEngine.js      # 核心任务执行引擎
│   ├── pages/
│   │   ├── accounts/index.vue  # 账号管理、批量导入与抓包工具指引页
│   │   ├── webview/index.vue   # 内置登录提取入口页
│   │   ├── console/index.vue   # 任务运行看板与实时日志控制台
│   │   └── settings/index.vue  # 任务参数、定时配置与保活引导页
│   └── utils/                  # crypto / ksSig / saltHelper / http / storage / logger / scheduler / keepAlive
├── android-studio/             # Android Studio 原生工程（Gradle + OkHttp3）
│   └── app/src/main/java/com/ksjsb/localhelper/
│       ├── MainActivity.java           # 本地资产托管主容器
│       ├── KeepAliveWebView.java       # 防息屏节流 WebView
│       ├── KeepAliveService.java       # Android 前台保活服务
│       ├── KsNativeBridge.java         # JSBridge（OkHttp3、保活、抓包与外部应用唤起）
│       └── CookieCaptureActivity.java  # 原生登录与 Cookie 嗅探 Activity
├── scripts/verify-engine.mjs   # 加密签名与核心引擎单元测试
└── 一键本地编译APK.bat          # Windows 一键构建前端并编译签名 APK 脚本
```

## 本地构建与编译 APK

### 1. 安装依赖与运行校验
```bash
npm install
npm run test:verify
```

### 2. 编译前端静态资源并同步到 Android 工程
```bash
npm run build:h5
# 将 dist/build/h5/* 复制到 android-studio/app/src/main/assets/www/
```

### 3. 编译 Android APK
1. 在 `android-studio/app/` 目录下生成本地签名密钥 `ksjsb-release.jks`（或在 `android-studio/app/build.gradle` 中配置您自己的签名信息）：
   ```bash
   keytool -genkeypair -v -keystore android-studio/app/ksjsb-release.jks -alias ksjsb -keyalg RSA -keysize 2048 -validity 10000 -storepass ksjsb123456 -keypass ksjsb123456 -dname "CN=KSJSB, OU=Dev, O=Local, L=Beijing, ST=Beijing, C=CN"
   ```
2. 使用 Android Studio 打开 `android-studio` 目录，或在命令行执行：
   ```bash
   cd android-studio
   ./gradlew assembleRelease --no-daemon --max-workers=2
   ```
   Windows 环境也可直接双击根目录下的 `一键本地编译APK.bat`。
