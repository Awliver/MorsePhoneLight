import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * 原生手电筒、屏幕常亮与震动插件契约（Android / iOS 共享接口）。
 * 在 Android 上由 MorseHardwarePlugin.java 实现；Web 端自动降级为标准 Web API。
 */
export interface MorseHardwarePlugin {
  isTorchSupported(): Promise<{ supported: boolean; reason?: string }>;
  setTorch(options: { on: boolean }): Promise<{ ok: boolean; error?: string }>;
  setKeepScreenOn(options: { enabled: boolean }): Promise<void>;
  vibrate(options: { durationMs: number }): Promise<void>;
  cancelVibrate(): Promise<void>;
}

const MorseHardware = registerPlugin<MorseHardwarePlugin>('MorseHardware');

export interface HardwareCapabilities {
  readonly platform: string;
  readonly isNative: boolean;
  readonly torchSupported: boolean;
  readonly vibrateSupported: boolean;
}

/**
 * 跨平台硬件抽象层：
 * - Android 原生：通过 Camera2 CameraManager.setTorchMode 控制闪光灯（Android 6.0+ 无需相机权限）、
 *   WindowManager FLAG_KEEP_SCREEN_ON 保持屏幕常亮、系统 Vibrator 提供精准点划震动。
 * - Web / PWA：自动退化为屏幕灯圈演示 + Screen Wake Lock + navigator.vibrate。
 */
export class HardwareBridge {
  private readonly isNative: boolean;
  private readonly platform: string;
  private torchSupported = false;
  private lastTorchError = '';
  private webWakeLock: WakeLockSentinel | null = null;
  private torchQueue: Promise<void> = Promise.resolve();

  constructor() {
    this.isNative = Capacitor.isNativePlatform();
    this.platform = Capacitor.getPlatform();
  }

  public async init(): Promise<HardwareCapabilities> {
    if (this.isNative) {
      try {
        const res = await MorseHardware.isTorchSupported();
        this.torchSupported = res.supported === true;
      } catch {
        this.torchSupported = false;
      }
    } else {
      this.torchSupported = false;
    }

    return this.getCapabilities();
  }

  public getCapabilities(): HardwareCapabilities {
    const vibrateSupported =
      this.isNative || (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function');
    return {
      platform: this.platform,
      isNative: this.isNative,
      torchSupported: this.torchSupported,
      vibrateSupported,
    };
  }

  public getLastTorchError(): string {
    return this.lastTorchError;
  }

  /**
   * 串行下发手电筒状态，避免高频点划并发乱序。
   * 当发生原生异常时通过 onAsyncError 回调通知上层安全停止播放。
   */
  public setTorch(on: boolean, onAsyncError?: (message: string) => void): void {
    if (!this.isNative || !this.torchSupported) {
      return;
    }

    this.torchQueue = this.torchQueue.then(async () => {
      try {
        const res = await MorseHardware.setTorch({ on });
        if (!res.ok) {
          this.lastTorchError = res.error ?? '手电筒调用失败';
          onAsyncError?.(this.lastTorchError);
        } else {
          this.lastTorchError = '';
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '无法控制手电筒，可能被相机应用占用';
        this.lastTorchError = msg;
        onAsyncError?.(msg);
      }
    });
  }

  public forceTorchOff(): void {
    if (!this.isNative || !this.torchSupported) {
      return;
    }
    this.torchQueue = this.torchQueue.then(async () => {
      try {
        await MorseHardware.setTorch({ on: false });
      } catch {
        // 停止时忽略关灯异常
      }
    });
  }

  public async setKeepScreenOn(enabled: boolean): Promise<void> {
    if (this.isNative) {
      try {
        await MorseHardware.setKeepScreenOn({ enabled });
      } catch {
        // 忽略窗口状态异常
      }
      return;
    }

    if (!('wakeLock' in navigator) || !navigator.wakeLock) {
      return;
    }
    try {
      if (enabled) {
        if (!this.webWakeLock) {
          this.webWakeLock = await navigator.wakeLock.request('screen');
        }
      } else if (this.webWakeLock) {
        await this.webWakeLock.release();
        this.webWakeLock = null;
      }
    } catch {
      // 浏览器策略可能拒绝 WakeLock（如低电量或后台标签）
    }
  }

  public vibrate(durationMs: number): void {
    const safeMs = Math.max(20, Math.round(durationMs));
    if (this.isNative) {
      void MorseHardware.vibrate({ durationMs: safeMs }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(safeMs);
      } catch {
        // 忽略受限环境震动异常
      }
    }
  }

  public cancelVibrate(): void {
    if (this.isNative) {
      void MorseHardware.cancelVibrate().catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        // 忽略
      }
    }
  }
}
