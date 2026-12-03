# 摩斯手电筒 — HarmonyOS NEXT 客户端

本目录是跨平台项目 [摩斯手电筒（Morse Light）](../README.md) 的 **HarmonyOS NEXT（API 12 / 5.0.0）** 原生客户端，基于 ArkTS + ArkUI Stage 模型开发。

## 功能

- 支持英文字母、数字与常用标点，自动转大写、合并空白，安全处理中文及 Emoji 代理对
- 实时显示每个字符对应的点划码组，播放时高亮当前字符
- 可调发送速度（每单位 60–300 ms，默认 120 ms，同步显示 PARIS WPM）
- 点、划、字母间隔、单词间隔与循环间隔严格按 ITU 标准时序执行，采用单调时钟防漂移
- 支持 **循环发送**（如连续 SOS）与 **震动反馈**（无马达设备自动降级）
- 发送时保持屏幕常亮；停止、切后台或退出页面自动关闭手电筒与震动
- 预设 `SOS`、`HELLO`、`HELP`、`I LOVE YOU` 快捷输入
- 无手电筒的设备/模拟器自动退化为屏幕灯圈演示

## 运行

1. 用 DevEco Studio 5.0 及以上打开本目录（`HelloHarmony`）。
2. 等待 Sync 完成，选择 `entry` 模块和真机/模拟器运行。
3. 首次点「开始发送」时，按系统弹窗授予相机权限（用于控制闪光灯）。
4. 真机效果最佳；模拟器通常没有闪光灯，会用屏幕上的灯圈演示节奏。

> 工程不显式指定 `compileSdkVersion`，默认使用当前 DevEco Studio 内置 SDK 编译；`compatibleSdkVersion` / `targetSdkVersion` 保持 `5.0.0(12)`，兼容 HarmonyOS 5.0（API 12）及以上设备。

## 关键文件

| 文件 | 作用 |
| --- | --- |
| `entry/src/main/ets/common/MorseCode.ets` | ITU 摩斯码表、文本编码、亮灭时间线生成与 WPM 计算 |
| `entry/src/main/ets/common/MorsePlayer.ets` | 单调时钟防漂移播放引擎、generation 防护与循环调度 |
| `entry/src/main/ets/common/TorchController.ets` | 相机权限申请（含设置半模态回退）、`setTorchMode` 手电筒控制 |
| `entry/src/main/ets/common/HapticController.ets` | `@kit.SensorServiceKit` 震动反馈封装与无硬件降级 |
| `entry/src/main/ets/pages/Index.ets` | ArkUI 页面、状态联动与窗口生命周期清理 |
| `entry/src/main/module.json5` | `ohos.permission.CAMERA` 与 `ohos.permission.VIBRATE` 权限声明 |

## 权限说明

- `ohos.permission.CAMERA`：仅用于切换手电筒模式，不会打开相机预览、拍照或读取图像；在首次发送时动态申请，被拒后可通过页内提示重新拉起系统授权设置。
- `ohos.permission.VIBRATE`：系统自动授予的普通权限，仅在开启「震动反馈」时提供同步点划触觉提示。
