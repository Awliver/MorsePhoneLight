import type { MorsePulse } from './encoder.js';
import { clampUnitMs, DEFAULT_UNIT_MS, LOOP_GAP_UNITS } from './morseTable.js';

/** 平台无关时钟与定时器适配器，便于跨端迁移和确定性单元测试 */
export interface ClockAdapter {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(timerId: number): void;
}

/** 播放信号输出端（如手电筒、屏幕灯圈、音频、震动等组合） */
export interface SignalSink {
  /**
   * 每个脉冲边缘触发一次。
   * 返回 false 表示硬件输出失败，将立即安全中止播放。
   */
  onSignal(on: boolean, pulse: MorsePulse, durationMs: number): boolean | void;
  /** 停止或完成播放时调用，用于强制关闭硬件设备。 */
  onForceOff(): void;
}

/** 播放器状态快照 */
export interface PlaybackState {
  readonly isPlaying: boolean;
  readonly lightOn: boolean;
  readonly activeTokenIndex: number;
  readonly cycleCount: number;
  readonly isLoopGap: boolean;
}

/** 启动播放时的选项 */
export interface PlaybackStartOptions {
  readonly pulses: readonly MorsePulse[];
  readonly unitMs: number;
  readonly loop?: boolean;
}

/** 播放器生命周期回调 */
export interface PlaybackListeners {
  onStateChange?(state: PlaybackState): void;
  onComplete?(): void;
  onStop?(byUser: boolean): void;
  onSignalError?(): void;
}

const LOOP_GAP_PULSE: MorsePulse = {
  on: false,
  units: LOOP_GAP_UNITS,
  tokenIndex: -1,
  isLoopGap: true,
};

/** 创建浏览器 / Node / Capacitor 通用默认时钟适配器 */
export function createDefaultClockAdapter(): ClockAdapter {
  return {
    now(): number {
      if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        return performance.now();
      }
      return Date.now();
    },
    setTimeout(callback: () => void, delayMs: number): number {
      return globalThis.setTimeout(callback, delayMs) as unknown as number;
    },
    clearTimeout(timerId: number): void {
      globalThis.clearTimeout(timerId as unknown as ReturnType<typeof globalThis.setTimeout>);
    },
  };
}

/**
 * 平台无关的摩斯电码播放调度引擎。
 *
 * 特性：
 * - 单调时钟节拍累加，消除 setTimeout 漂移累积；
 * - 遇到主线程或硬件调用卡顿导致严重滞后时自动重新对齐，避免后续脉冲 0ms 连发失真；
 * - generation 代际防护，彻底避免快速停止/重开触发旧定时器回调；
 * - 原生支持单次播放与循环发送（每轮间隔 7 单位灭灯）。
 */
export class MorsePlayer {
  private readonly clock: ClockAdapter;
  private readonly sink: SignalSink;
  private readonly listeners: PlaybackListeners;

  private timerId: number | null = null;
  private generation = 0;
  private activePulses: MorsePulse[] = [];
  private activeUnitMs = DEFAULT_UNIT_MS;
  private loopEnabled = false;
  private nextStepTargetMs = 0;

  private state: PlaybackState = {
    isPlaying: false,
    lightOn: false,
    activeTokenIndex: -1,
    cycleCount: 0,
    isLoopGap: false,
  };

  constructor(
    sink: SignalSink,
    listeners: PlaybackListeners = {},
    clock: ClockAdapter = createDefaultClockAdapter()
  ) {
    this.sink = sink;
    this.listeners = listeners;
    this.clock = clock;
  }

  public getState(): PlaybackState {
    return this.state;
  }

  public isPlaying(): boolean {
    return this.state.isPlaying;
  }

  public setLoop(enabled: boolean): void {
    this.loopEnabled = enabled;
  }

  public start(options: PlaybackStartOptions): boolean {
    if (options.pulses.length === 0) {
      return false;
    }

    this.cancelPendingTimer();
    this.activePulses = options.pulses.slice();
    this.activeUnitMs = clampUnitMs(options.unitMs);
    this.loopEnabled = options.loop ?? false;
    this.nextStepTargetMs = this.clock.now();

    this.updateState({
      isPlaying: true,
      lightOn: false,
      activeTokenIndex: -1,
      cycleCount: 1,
      isLoopGap: false,
    });

    const currentGen = this.generation;
    this.tick(0, currentGen, false);
    return true;
  }

  public stop(byUser = true): void {
    const wasPlaying = this.state.isPlaying;
    this.cancelPendingTimer();
    this.activePulses = [];

    this.updateState({
      isPlaying: false,
      lightOn: false,
      activeTokenIndex: -1,
      cycleCount: 0,
      isLoopGap: false,
    });

    if (wasPlaying) {
      this.sink.onForceOff();
      this.listeners.onStop?.(byUser);
    }
  }

  private tick(index: number, generation: number, inLoopGap: boolean): void {
    if (generation !== this.generation || !this.state.isPlaying) {
      return;
    }

    const waitMs = this.nextStepTargetMs - this.clock.now();
    if (waitMs > 0) {
      this.timerId = this.clock.setTimeout(() => {
        this.tick(index, generation, inLoopGap);
      }, waitMs);
      return;
    }

    // 刚完成一轮循环间隔，进入下一轮脉冲 0
    if (inLoopGap) {
      if (!this.loopEnabled) {
        this.finishPlayback(generation);
        return;
      }
      this.updateState({
        ...this.state,
        cycleCount: this.state.cycleCount + 1,
        isLoopGap: false,
      });
      this.executePulse(0, generation, this.activePulses[0], false);
      return;
    }

    // 当前轮脉冲全部播完
    if (index >= this.activePulses.length) {
      if (this.loopEnabled) {
        this.executePulse(0, generation, LOOP_GAP_PULSE, true);
      } else {
        this.finishPlayback(generation);
      }
      return;
    }

    this.executePulse(index, generation, this.activePulses[index], false);
  }

  private executePulse(
    index: number,
    generation: number,
    pulse: MorsePulse,
    isLoopGapStep: boolean
  ): void {
    const pulseDurationMs = pulse.units * this.activeUnitMs;

    this.updateState({
      ...this.state,
      lightOn: pulse.on,
      activeTokenIndex: pulse.tokenIndex,
      isLoopGap: isLoopGapStep,
    });

    const ok = this.sink.onSignal(pulse.on, pulse, pulseDurationMs);
    if (ok === false) {
      this.cancelPendingTimer();
      this.activePulses = [];
      this.updateState({
        isPlaying: false,
        lightOn: false,
        activeTokenIndex: -1,
        cycleCount: 0,
        isLoopGap: false,
      });
      this.sink.onForceOff();
      this.listeners.onSignalError?.();
      return;
    }

    // 检查回调中是否同步触发了 stop()
    if (generation !== this.generation || !this.state.isPlaying) {
      return;
    }

    const nowAfterSignalMs = this.clock.now();
    const scheduledNextMs = this.nextStepTargetMs + pulseDurationMs;
    if (scheduledNextMs - nowAfterSignalMs < Math.floor(pulseDurationMs / 2)) {
      this.nextStepTargetMs = nowAfterSignalMs + pulseDurationMs;
    } else {
      this.nextStepTargetMs = scheduledNextMs;
    }

    const delayMs = Math.max(0, this.nextStepTargetMs - nowAfterSignalMs);
    const nextIndex = isLoopGapStep ? 0 : index + 1;
    this.timerId = this.clock.setTimeout(() => {
      this.tick(nextIndex, generation, isLoopGapStep);
    }, delayMs);
  }

  private finishPlayback(generation: number): void {
    if (generation !== this.generation) {
      return;
    }
    this.cancelPendingTimer();
    this.activePulses = [];
    this.updateState({
      isPlaying: false,
      lightOn: false,
      activeTokenIndex: -1,
      cycleCount: 0,
      isLoopGap: false,
    });
    this.sink.onForceOff();
    this.listeners.onComplete?.();
  }

  private cancelPendingTimer(): void {
    this.generation++;
    if (this.timerId !== null) {
      this.clock.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private updateState(next: PlaybackState): void {
    this.state = next;
    this.listeners.onStateChange?.(next);
  }
}
