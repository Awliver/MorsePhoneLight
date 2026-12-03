# 摩斯手电筒（Morse Light）

跨平台、强可迁移架构的国际摩斯电码声光手电筒应用，现已同时覆盖 **Android（Capacitor 原生封装）**、**Web / PWA** 与 **HarmonyOS NEXT（ArkTS + ArkUI）**。

将输入的英文、数字与常用标点转换为严格遵循 ITU-R 标准的国际摩斯电码，按单调时钟防漂移节拍驱动手机闪光灯、屏幕灯圈、650 Hz CW 蜂鸣音与触觉震动。

---

## 核心特性

- **平台无关核心库（`@morse-light/core`）**：纯 TypeScript 实现的 ITU 摩斯编码器与单调时钟防漂移播放引擎，零第三方依赖，配有完整自动化单元测试。
- **Android 零相机权限闪光灯控制**：原生插件基于 Android Camera2 `CameraManager.setTorchMode`（Android 6.0 / API 23+ 无需弹出相机权限请求），无闪光灯设备自动降级为屏幕灯圈演示。
- **多通道同步输出**：支持闪光灯、屏幕灯圈高亮、Web Audio 650 Hz 柔和包络 CW 蜂鸣音、触觉震动，以及单次 / **循环发送**（如连续 SOS 求救信号）。
- **播放安全保护**：发送期间保持屏幕常亮；点击停止、切换后台或关闭页面时，JS 层与原生生命周期双重兜底立即熄灯并释放常亮。
- **多端同仓（Monorepo）+ 云端自动打 APK**：推送到 GitHub 后自动执行核心单测、类型校验，并通过 GitHub Actions 自动编译可下载安装的 Android `.apk`。

## 平台能力对照

| 能力 | Android（Capacitor） | Web / PWA | HarmonyOS NEXT（ArkUI） |
| --- | :---: | :---: | :---: |
| ITU 国际摩斯编码（字母/数字/标点） | ✅ | ✅ | ✅ |
| 单调时钟防漂移调度与实时高亮 | ✅ | ✅ | ✅ |
| 循环发送（7 单位轮次间隔） | ✅ | ✅ | ✅ |
| 速度调节（60–300 ms / 单位 & WPM） | ✅ | ✅ | ✅ |
| 硬件闪光灯控制 | ✅（无需相机权限） | 降级为屏幕灯圈 | ✅（需 `CAMERA` 权限） |
| 650 Hz CW 蜂鸣提示音 | ✅ | ✅ | — |
| 触觉震动同步 | ✅（原生 Vibrator） | ✅（支持设备） | ✅（SensorServiceKit） |
| 发送时屏幕常亮 & 切后台自动熄灯 | ✅ | ✅（Wake Lock） | ✅ |
| 一键复制电码 & 偏好持久化 | ✅ | ✅ | — |

## 架构概览

```mermaid
flowchart TB
    Core["packages/morse-core\n(纯 TypeScript: ITU 编码器 + MorsePlayer 防漂移引擎)"]
    WebUI["apps/mobile/src\n(Vite + TypeScript 响应式暗色 UI + AudioBeeper)"]
    Bridge["HardwareBridge 抽象层"]
    Android["apps/mobile/android\n(Capacitor + MorseHardwarePlugin.java\nCamera2 Torch / WakeLock / Vibrator)"]
    PWA["Web / PWA\n(屏幕灯圈 / Wake Lock / Web Vibrate)"]
    IOS["iOS (可选扩展)\n(npx cap add ios + Swift Plugin)"]
    Harmony["HelloHarmony\n(HarmonyOS NEXT ArkTS + ArkUI\n同构 MorseCode / MorsePlayer / Torch / Haptic)"]

    Core --> WebUI
    WebUI --> Bridge
    Bridge --> Android
    Bridge --> PWA
    Bridge -.-> IOS
    Core -. "同构契约" .-> Harmony
```

详细的可迁移性设计与跨端扩展指南见 [docs/architecture.md](docs/architecture.md)。

## 仓库目录结构

```text
.
├── packages/
│   └── morse-core/            # 平台无关纯 TypeScript 核心库与单元测试
├── apps/
│   └── mobile/                # Web/PWA 前端与 Capacitor Android 原生工程
│       ├── src/               # UI、AudioBeeper、HardwareBridge、本地偏好
│       └── android/           # Android Gradle 工程与 MorseHardwarePlugin.java
├── HelloHarmony/              # HarmonyOS NEXT（API 12）ArkTS + ArkUI 工程
├── docs/
│   ├── architecture.md        # 跨平台可迁移架构与扩展指南
│   └── 鸿蒙开发入门指南.md     # HarmonyOS NEXT 开发速查指南
├── .github/workflows/
│   ├── ci.yml                 # 核心单测、TypeScript 类型检查与构建
│   └── android-apk.yml        # 自动编译并产出可下载的 Android APK
├── package.json               # npm workspaces 根脚本
└── LICENSE                    # Apache-2.0
```

## 快速开始

### 1. 安装依赖并运行测试（Node.js >= 20）

```bash
npm install
npm test          # 运行 @morse-light/core 全部单元测试
npm run typecheck # 校验 core 与 mobile 严格 TypeScript 类型
npm run build     # 构建核心库与 Web/PWA 生产包
```

### 2. 本地启动 Web / PWA 预览

```bash
npm run dev:mobile
```

启动后可在电脑或同一局域网下的手机浏览器中访问预览。

### 3. 获取或本地构建 Android APK

#### 方式 A：通过 GitHub Actions 云端自动构建（无需本地安装 Android Studio）

1. 将代码推送到 GitHub 的 `main` 分支（或手动在 **Actions → Build Android APK** 点击 `Run workflow`）。
2. 等待构建完成，在运行详情页底部的 **Artifacts** 中下载 `MorseLight-android-debug-apk` 解压即可获得 `MorseLight-android-debug.apk`。
3. 推送 `v*` 标签（如 `git tag v1.0.0 && git push origin v1.0.0`）时，工作流会自动创建 GitHub Release 并附带 APK。

#### 方式 B：本地 Android Studio / Gradle 构建

前提：本地已安装 JDK 17 与 Android SDK（Android Studio）。

```bash
npm run build
npm run cap:sync
```

然后用 Android Studio 打开 `apps/mobile/android` 目录运行，或直接命令行打包：

```bash
cd apps/mobile/android
./gradlew assembleDebug
# 产物位置：apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

### 4. 运行 HarmonyOS NEXT 客户端

1. 用 DevEco Studio 5.0 及以上打开 `HelloHarmony/` 目录。
2. 等待 Sync 完成，选择 `entry` 模块并在 HarmonyOS NEXT 真机或模拟器上运行。
3. 详见 [HelloHarmony/README.md](HelloHarmony/README.md) 与 [docs/鸿蒙开发入门指南.md](docs/鸿蒙开发入门指南.md)。

## 摩斯时序标准（ITU-R）

以 1 个「点」为 1 单位（默认 `120 ms`，约 `10 WPM`，支持 `60–300 ms` 连续调节）：

| 元素 | 时长 |
| --- | --- |
| 点（`.`） | 1 单位亮 |
| 划（`-`） | 3 单位亮 |
| 码元间隔 | 1 单位灭 |
| 字母间隔 | 3 单位灭 |
| 单词间隔（`/`） | 7 单位灭 |
| 循环轮次间隔 | 7 单位灭 |

## 许可证

本项目基于 [Apache License 2.0](LICENSE) 开源。
