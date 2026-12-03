# 跨平台可迁移架构说明

本文档说明 **摩斯手电筒（Morse Light）** 如何通过分层与依赖倒置，将业务核心与操作系统解耦，实现向 Android、Web/PWA、iOS、桌面端与 HarmonyOS NEXT 的低成本迁移。

---

## 1. 三层解耦架构

1. **纯业务核心层（`packages/morse-core`）**
   - 零外部依赖、零 DOM / 平台 API 引用。
   - 包含 ITU 码表（`morseTable.ts`）、文本规范化与时间线编码器（`encoder.ts`）以及防漂移播放状态机（`scheduler.ts`）。
   - 所有依赖时间的行为均通过 `ClockAdapter`（`now` / `setTimeout` / `clearTimeout`）注入，所有硬件信号输出均通过 `SignalSink` 回调解耦。
   - 好处：无需模拟器即可在 Node.js 中用伪时钟做 100% 确定性毫秒级单元测试。

2. **跨平台表现与硬件适配层（`apps/mobile/src`）**
   - UI 采用零框架负担的 Vite + TypeScript + CSS 变量主题，打包后体积不足 15 KB（gzip），冷启动快、几乎不引入框架升级债务。
   - `HardwareBridge.ts` 屏蔽底层差异：
     - 在原生 Capacitor 容器中调用自定义原生插件 `MorseHardware`；
     - 在普通浏览器 / PWA 中自动降级为屏幕灯圈 + Screen Wake Lock API + `navigator.vibrate`。
   - `AudioBeeper.ts` 基于标准 Web Audio API 生成 650 Hz 柔和包络正弦波，Android / iOS / 桌面浏览器开箱即用。

3. **极薄原生外壳（`apps/mobile/android` & `HelloHarmony`）**
   - **Android 原生外壳**：仅维护一个 200 余行的 `MorseHardwarePlugin.java` 与 `MainActivity.java`，负责 Camera2 闪光灯控制、屏幕常亮标志位、系统震动器与 `handleOnPause` 熄灯兜底。
   - **HarmonyOS NEXT 客户端（`HelloHarmony`）**：与 `morse-core` 共享同一套状态机算法和编码契约（`MorseCode.ets` + `MorsePlayer.ets`），由 ArkUI 原生渲染并调用 `@kit.CameraKit` 与 `@kit.SensorServiceKit`。

---

## 2. 为什么 Android 端无需相机权限

在 Android 6.0（API 23）之前，控制手电筒需要打开旧版 `Camera` 对象并申请敏感的 `CAMERA` 权限。自 Android 6.0 起，系统提供 `CameraManager.setTorchMode(cameraId, enabled)`，可在不打开相机会话、不申请运行时 `CAMERA` 权限的前提下直接切换闪光灯。

`MorseHardwarePlugin.java` 中的处理要点：
- 将 `minSdkVersion` 设为 `23`，覆盖绝大部分在用安卓机型；
- 在 `AndroidManifest.xml` 中将 `android.hardware.camera.flash` 声明为 `android:required="false"`，保证无闪光灯平板也能正常安装并自动进入屏幕灯圈演示模式；
- 串行化 JS → 原生手电筒指令队列，防止高速点划期间并发乱序；
- 在 `handleOnPause()` / `handleOnDestroy()` 与 JS `visibilitychange` / `appStateChange` 双层强制关灯，杜绝闪光灯常亮泄漏。

---

## 3. 未来迁移到其他平台的方式

### 迁移至 iOS
1. 在 macOS 环境下安装 `@capacitor/ios` 并执行 `npx cap add ios`；
2. 编写一个约 80 行的 Swift `MorseHardwarePlugin.swift`，使用 `AVCaptureDevice.default(for: .video)` 的 `torchMode`、`UIApplication.shared.isIdleTimerDisabled` 与 `UIImpactFeedbackGenerator` 实现与 Android 完全相同的 `MorseHardwarePlugin` 契约；
3. 前端 UI 与 `@morse-light/core` 无需修改一行代码。

### 迁移至桌面端（Tauri / Electron）或小程序
- 直接复用 `@morse-light/core` 作为 npm 依赖；
- 按需替换 `HardwareBridge` 即可快速适配桌面屏幕演示、串口/蓝牙外设灯控或小程序手电筒 API。
