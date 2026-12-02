/**
 * RunBus memory: a completed run's buffer stays replayable for the retention
 * window, then is released; late subscribers still end immediately.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { RunBus } from '../src/platform/sse.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('RunBus', () => {
  it('replays a completed run to a late subscriber, then evicts the buffer after retention', async () => {
    vi.useFakeTimers();
    const bus = new RunBus({ retentionMs: 1000 });
    bus.publish('r1', 'info', 'one');
    bus.publish('r1', 'info', 'two');
    bus.complete('r1');

    const replayed: string[] = [];
    bus.subscribe('r1', (e) => replayed.push(e.msg));
    expect(replayed).toEqual(['one', 'two']);

    const done = vi.fn();
    bus.onDone('r1', done);
    await vi.runAllTicks();
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    expect(bus.buffer('r1')).toEqual([]);
    expect(bus.isComplete('r1')).toBe(true);
  });

  it('subscribing to a completed run does not create a new emitter', () => {
    const bus = new RunBus({ retentionMs: 1000 });
    bus.publish('r2', 'info', 'x');
    bus.complete('r2');
    const unsubscribe = bus.subscribe('r2', () => {});
    unsubscribe();
    const emitters = (bus as unknown as { emitters: Map<string, unknown> }).emitters;
    expect(emitters.has('r2')).toBe(false);
  });

  it('live subscribers still receive events published before completion', () => {
    const bus = new RunBus();
    const seen: number[] = [];
    bus.subscribe('r3', (e) => seen.push(e.seq));
    bus.publish('r3', 'info', 'a');
    bus.publish('r3', 'info', 'b');
    bus.complete('r3');
    expect(seen).toEqual([1, 2]);
  });
});
