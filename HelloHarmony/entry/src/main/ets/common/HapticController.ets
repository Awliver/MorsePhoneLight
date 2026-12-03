import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { vibrator } from '@kit.SensorServiceKit';

const DOMAIN: number = 0x0000;
const TAG: string = 'MorseHaptic';
const ERR_CAPABILITY_NOT_SUPPORTED: number = 801;

/**
 * 震动反馈封装。
 * 使用 @kit.SensorServiceKit 的 vibrator 模块，在模拟器或无马达设备上自动降级静默处理。
 */
export class HapticController {
  private supported: boolean = true;

  public vibrate(durationMs: number): void {
    if (!this.supported) {
      return;
    }
    const safeMs: number = Math.max(20, Math.round(durationMs));
    try {
      vibrator.startVibration(
        {
          type: 'time',
          duration: safeMs
        },
        {
          id: 0,
          usage: 'alarm'
        },
        (error: BusinessError) => {
          if (error) {
            if (error.code === ERR_CAPABILITY_NOT_SUPPORTED) {
              this.supported = false;
            } else {
              hilog.warn(DOMAIN, TAG, 'startVibration failed, code=%{public}d', error.code);
            }
          }
        }
      );
    } catch (error) {
      const err = error as BusinessError;
      if (err.code === ERR_CAPABILITY_NOT_SUPPORTED) {
        this.supported = false;
      } else {
        hilog.warn(DOMAIN, TAG, 'startVibration threw, code=%{public}d', err.code);
      }
    }
  }

  public stop(): void {
    if (!this.supported) {
      return;
    }
    try {
      vibrator.stopVibration(vibrator.VibratorStopMode.VIBRATOR_STOP_MODE_TIME, (error: BusinessError) => {
        if (error && error.code !== ERR_CAPABILITY_NOT_SUPPORTED) {
          hilog.warn(DOMAIN, TAG, 'stopVibration failed, code=%{public}d', error.code);
        }
      });
    } catch (error) {
      const err = error as BusinessError;
      if (err.code === ERR_CAPABILITY_NOT_SUPPORTED) {
        this.supported = false;
      }
    }
  }
}
