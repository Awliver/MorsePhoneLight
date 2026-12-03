import { systemDateTime } from '@kit.BasicServicesKit';
import { DEFAULT_UNIT_MS, LOOP_GAP_UNITS, MAX_UNIT_MS, MIN_UNIT_MS, MorsePulse } from './MorseCode';

/** 播放器状态快照（对应 packages/morse-core 的 PlaybackState 契约） */
export class PlaybackState {
  public isPlaying: boolean;
  public lightOn: boolean;
  public activeToken: number;
  public cycleCount: number;
  public isLoopGap: boolean;

  constructor(
    isPlaying: boolean = false,
    lightOn: boolean = false,
    activeToken: number = -1,
    cycleCount: number = 0,
    isLoopGap: boolean = false
  ) {
    this.isPlaying = isPlaying;
    this.lightOn = lightOn;
    this.activeToken = activeToken;
    this.cycleCount = cycleCount;
    this.isLoopGap = isLoopGap;
  }
}

/** 播放引擎外部回调接口 */
export interface PlaybackDelegate {
  onStateChange: (state: PlaybackState) => void;
  /** 返回 false 表示底层硬件（如手电筒）控制失败，引擎将立即安全中止 */
  onSignal: (on: boolean, pulse: MorsePulse, durationMs: number) => boolean;
  onForceOff: () => void;
  onComplete: () => void;
  onStop: (announce: boolean) => void;
  onSignalError: () => void;
}

const LOOP_GAP_PULSE: MorsePulse = new MorsePulse(false, LOOP_GAP_UNITS, -1, true);

/**
 * 摩斯电码播放调度引擎（ArkTS 版）。
 * 采用单调时钟节拍累加防漂移、长卡顿自动重对齐与 generation 代际防护，
 * 支持单次发送与 7 单位间隔循环发送。
 */
export class MorsePlayer {
  private delegate: PlaybackDelegate;
  private timerId: number = -1;
  private playGeneration: number = 0;
  private activePulses: MorsePulse[] = [];
  private activeUnitMs: number = DEFAULT_UNIT_MS;
  private loopEnabled: boolean = false;
  private nextStepTargetMs: number = 0;
  private playing: boolean = false;
  private cycleCount: number = 0;

  constructor(delegate: PlaybackDelegate) {
    this.delegate = delegate;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public setLoop(enabled: boolean): void {
    this.loopEnabled = enabled;
  }

  public start(pulses: MorsePulse[], unitMs: number, loop: boolean): boolean {
    if (pulses.length === 0) {
      return false;
    }

    this.cancelPendingPlayback();
    this.activePulses = pulses.slice();
    this.activeUnitMs = Math.max(MIN_UNIT_MS, Math.min(MAX_UNIT_MS, Math.round(unitMs)));
    this.loopEnabled = loop;
    this.playing = true;
    this.cycleCount = 1;
    this.nextStepTargetMs = this.monotonicNowMs();

    this.delegate.onStateChange(new PlaybackState(true, false, -1, this.cycleCount, false));

    const generation: number = this.playGeneration;
    this.tick(0, generation, false);
    return true;
  }

  public stop(announce: boolean): void {
    const wasPlaying: boolean = this.playing;
    this.cancelPendingPlayback();
    this.playing = false;
    this.cycleCount = 0;
    this.activePulses = [];

    this.delegate.onStateChange(new PlaybackState(false, false, -1, 0, false));

    if (wasPlaying) {
      this.delegate.onForceOff();
      this.delegate.onStop(announce);
    }
  }

  private tick(index: number, generation: number, inLoopGap: boolean): void {
    if (generation !== this.playGeneration || !this.playing) {
      return;
    }

    const waitMs: number = this.nextStepTargetMs - this.monotonicNowMs();
    if (waitMs > 0) {
      this.timerId = setTimeout(() => {
        this.tick(index, generation, inLoopGap);
      }, waitMs);
      return;
    }

    if (inLoopGap) {
      if (!this.loopEnabled) {
        this.finishPlayback(generation);
        return;
      }
      this.cycleCount++;
      this.executePulse(0, generation, this.activePulses[0], false);
      return;
    }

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
    const pulseDurationMs: number = pulse.units * this.activeUnitMs;
    this.delegate.onStateChange(
      new PlaybackState(true, pulse.on, pulse.tokenIndex, this.cycleCount, isLoopGapStep)
    );

    if (!this.delegate.onSignal(pulse.on, pulse, pulseDurationMs)) {
      this.cancelPendingPlayback();
      this.playing = false;
      this.cycleCount = 0;
      this.activePulses = [];
      this.delegate.onStateChange(new PlaybackState(false, false, -1, 0, false));
      this.delegate.onForceOff();
      this.delegate.onSignalError();
      return;
    }

    if (generation !== this.playGeneration || !this.playing) {
      return;
    }

    const nowAfterTorchMs: number = this.monotonicNowMs();
    // 正常情况下按单调节拍累加，避免 setTimeout 抖动累积；
    // 若底层调用或主线程卡顿导致已滞后过多，则按当前时刻重新对齐，防止后续脉冲 0ms 连发失真
    const scheduledNextMs: number = this.nextStepTargetMs + pulseDurationMs;
    if (scheduledNextMs - nowAfterTorchMs < Math.floor(pulseDurationMs / 2)) {
      this.nextStepTargetMs = nowAfterTorchMs + pulseDurationMs;
    } else {
      this.nextStepTargetMs = scheduledNextMs;
    }
    const delayMs: number = Math.max(0, this.nextStepTargetMs - nowAfterTorchMs);
    const nextIndex: number = isLoopGapStep ? 0 : index + 1;
    this.timerId = setTimeout(() => {
      this.tick(nextIndex, generation, isLoopGapStep);
    }, delayMs);
  }

  private finishPlayback(generation: number): void {
    if (generation !== this.playGeneration) {
      return;
    }
    this.cancelPendingPlayback();
    this.playing = false;
    this.cycleCount = 0;
    this.activePulses = [];
    this.delegate.onStateChange(new PlaybackState(false, false, -1, 0, false));
    this.delegate.onForceOff();
    this.delegate.onComplete();
  }

  private cancelPendingPlayback(): void {
    this.playGeneration++;
    if (this.timerId !== -1) {
      clearTimeout(this.timerId);
      this.timerId = -1;
    }
  }

  private monotonicNowMs(): number {
    try {
      return systemDateTime.getUptime(systemDateTime.TimeType.ACTIVE, false);
    } catch (error) {
      return Date.now();
    }
  }
}
