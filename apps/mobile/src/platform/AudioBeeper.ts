/**
 * 基于 Web Audio API 的 CW 摩斯蜂鸣器（默认 650 Hz 正弦波）。
 * 使用短时间斜坡包络消除按键前沿/后沿的爆音（click/pop）。
 */
export class AudioBeeper {
  private ctx: AudioContext | null = null;
  private oscillator: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private isSounding = false;
  private readonly frequencyHz: number;
  private readonly peakGain: number;

  constructor(frequencyHz = 650, peakGain = 0.22) {
    this.frequencyHz = frequencyHz;
    this.peakGain = peakGain;
  }

  /** 在用户手势事件内预热并解锁 AudioContext */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // 忽略受限环境的音频解锁错误
      });
    }
  }

  public setTone(on: boolean): void {
    if (on === this.isSounding) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.gain) {
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const rampSec = 0.005;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.gain.gain.value, now);
    this.gain.gain.linearRampToValueAtTime(on ? this.peakGain : 0, now + rampSec);
    this.isSounding = on;
  }

  public stop(): void {
    this.setTone(false);
  }

  public dispose(): void {
    this.stop();
    if (this.oscillator) {
      try {
        this.oscillator.stop();
        this.oscillator.disconnect();
      } catch {
        // 忽略已停止异常
      }
      this.oscillator = null;
    }
    if (this.gain) {
      this.gain.disconnect();
      this.gain = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) {
      return null;
    }

    try {
      const ctx = new AudioCtxCtor();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.connect(ctx.destination);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(this.frequencyHz, ctx.currentTime);
      osc.connect(gain);
      osc.start();

      this.ctx = ctx;
      this.gain = gain;
      this.oscillator = osc;
      return ctx;
    } catch {
      return null;
    }
  }
}
