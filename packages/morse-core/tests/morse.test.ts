import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clampUnitMs,
  encodeMorse,
  formatDuration,
  formatSpacedMorse,
  MorsePlayer,
  normalizeText,
  unitMsToWpm,
  type ClockAdapter,
  type MorsePulse,
  type SignalSink,
} from '../src/index.js';

interface ScheduledTask {
  id: number;
  runAt: number;
  fn: () => void;
}

class FakeClock implements ClockAdapter {
  public currentMs = 1000;
  private nextId = 1;
  private tasks = new Map<number, ScheduledTask>();

  now(): number {
    return this.currentMs;
  }

  setTimeout(callback: () => void, delayMs: number): number {
    const id = this.nextId++;
    this.tasks.set(id, {
      id,
      runAt: this.currentMs + Math.max(0, delayMs),
      fn: callback,
    });
    return id;
  }

  clearTimeout(timerId: number): void {
    this.tasks.delete(timerId);
  }

  advanceBy(ms: number): void {
    const target = this.currentMs + ms;
    while (true) {
      let nextTask: ScheduledTask | undefined;
      for (const task of this.tasks.values()) {
        if (task.runAt <= target && (!nextTask || task.runAt < nextTask.runAt)) {
          nextTask = task;
        }
      }
      if (!nextTask) {
        break;
      }
      this.tasks.delete(nextTask.id);
      this.currentMs = nextTask.runAt;
      nextTask.fn();
    }
    this.currentMs = target;
  }

  pendingCount(): number {
    return this.tasks.size;
  }
}

describe('normalizeText & encodeMorse', () => {
  it('normalizes mixed case and whitespace including full-width spaces', () => {
    assert.equal(normalizeText('  hello\t\n\u3000world\u00A0  '), 'HELLO WORLD');
    assert.equal(normalizeText('   '), '');
  });

  it('encodes SOS with exact ITU timing (27 total units)', () => {
    const res = encodeMorse('sos');
    assert.equal(res.normalized, 'SOS');
    assert.equal(res.codeTokenCount, 3);
    assert.equal(res.unsupportedCount, 0);
    assert.equal(res.morseString, '... --- ...');
    // S(1+1+1+1+1=5) + gap(3) + O(3+1+3+1+3=11) + gap(3) + S(5) = 27
    assert.equal(res.totalUnits, 27);
    assert.equal(res.tokens.map((t) => t.char).join(''), 'SOS');
    assert.equal(res.pulses.filter((p) => p.on).length, 9);
  });

  it('inserts 7-unit word gaps bound to "/" tokens', () => {
    const res = encodeMorse('HI OK');
    assert.equal(res.morseString, '.... .. / --- -.-');
    assert.equal(res.codeTokenCount, 4);
    assert.equal(res.tokens.length, 5);
    assert.equal(res.tokens[2].isWordGap, true);
    const wordGapPulses = res.pulses.filter((p) => !p.on && p.units === 7);
    assert.equal(wordGapPulses.length, 1);
    assert.equal(wordGapPulses[0].tokenIndex, 2);
  });

  it('counts CJK and emoji surrogate pairs accurately as single unsupported characters', () => {
    const res = encodeMorse('A你好😀 B');
    assert.equal(res.codeTokenCount, 2);
    assert.equal(res.unsupportedCount, 3); // 你, 好, 😀
    assert.equal(res.morseString, '.- / -...');
  });

  it('supports punctuation and helpers', () => {
    const res = encodeMorse('A@1!');
    assert.equal(res.codeTokenCount, 4);
    assert.equal(res.unsupportedCount, 0);
    assert.equal(formatSpacedMorse('.-', true), '• −');
    assert.equal(formatDuration(3240), '3.2 秒');
    assert.equal(formatDuration(65000), '1 分 5 秒');
    assert.equal(unitMsToWpm(120), 10);
    assert.equal(clampUnitMs(10), 60);
    assert.equal(clampUnitMs(999), 300);
  });
});

describe('MorsePlayer', () => {
  it('plays a single sequence with exact timestamps and forces off on completion', () => {
    const clock = new FakeClock();
    const events: Array<{ at: number; on: boolean; units: number }> = [];
    let forceOffCount = 0;
    let completed = false;

    const sink: SignalSink = {
      onSignal(on: boolean, pulse: MorsePulse) {
        events.push({ at: clock.now(), on, units: pulse.units });
        return true;
      },
      onForceOff() {
        forceOffCount++;
      },
    };

    const player = new MorsePlayer(
      sink,
      {
        onComplete() {
          completed = true;
        },
      },
      clock
    );

    const encoded = encodeMorse('ET'); // E(.)=1, gap=3, T(-)=3 => total 7 units
    assert.equal(player.start({ pulses: encoded.pulses, unitMs: 100 }), true);

    clock.advanceBy(1000);
    assert.equal(completed, true);
    assert.equal(forceOffCount, 1);
    assert.equal(player.isPlaying(), false);
    assert.equal(clock.pendingCount(), 0);
    assert.deepEqual(events, [
      { at: 1000, on: true, units: 1 },
      { at: 1100, on: false, units: 3 },
      { at: 1400, on: true, units: 3 },
    ]);
  });

  it('supports loop playback with 7-unit dark pause between cycles and stops cleanly', () => {
    const clock = new FakeClock();
    const onTimes: number[] = [];
    let forceOffCount = 0;
    let stoppedByUser = false;

    const player = new MorsePlayer(
      {
        onSignal(on: boolean) {
          if (on) {
            onTimes.push(clock.now());
          }
          return true;
        },
        onForceOff() {
          forceOffCount++;
        },
      },
      {
        onStop(byUser: boolean) {
          stoppedByUser = byUser;
        },
      },
      clock
    );

    const encoded = encodeMorse('E'); // 1 unit ON + 7 units loop gap = 8 units per cycle (800ms)
    player.start({ pulses: encoded.pulses, unitMs: 100, loop: true });

    clock.advanceBy(1700); // starts at 1000, 1800, 2600 -> 2 cycles started by 2700
    assert.deepEqual(onTimes, [1000, 1800, 2600]);
    assert.equal(player.getState().cycleCount, 3);

    player.stop(true);
    assert.equal(stoppedByUser, true);
    assert.equal(forceOffCount, 1);
    assert.equal(clock.pendingCount(), 0);
  });

  it('aborts safely when hardware signal fails', () => {
    const clock = new FakeClock();
    let errorFired = false;
    let forceOffCount = 0;

    const player = new MorsePlayer(
      {
        onSignal() {
          return false;
        },
        onForceOff() {
          forceOffCount++;
        },
      },
      {
        onSignalError() {
          errorFired = true;
        },
      },
      clock
    );

    const encoded = encodeMorse('S');
    player.start({ pulses: encoded.pulses, unitMs: 100 });
    assert.equal(errorFired, true);
    assert.equal(forceOffCount, 1);
    assert.equal(player.isPlaying(), false);
    assert.equal(clock.pendingCount(), 0);
  });
});
