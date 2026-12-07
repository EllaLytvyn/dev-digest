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
    await Promise.resolve(); // onDone of a completed run fires on a real microtask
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

  // cancelRun() cancels AND completes the bus right away (so orphaned runs end too) while a
  // live runner may still be working. The flag must survive that early complete().
  it('a cancelled run stays cancelled after the bus is completed', () => {
    const bus = new RunBus();
    bus.cancel('r4');
    bus.complete('r4');
    expect(bus.isCancelled('r4')).toBe(true);
  });

  it('a runner still publishing after an early complete() is not evicted mid-run and never crashes', () => {
    vi.useFakeTimers();
    const bus = new RunBus({ retentionMs: 1000 });
    bus.publish('r5', 'info', 'start');
    bus.cancel('r5');
    bus.complete('r5'); // cancelRun's early complete
    vi.advanceTimersByTime(500);
    bus.publish('r5', 'error', 'Run cancelled by user'); // the runner reaches its catch block
    vi.advanceTimersByTime(600); // the first eviction timer is due now
    expect(bus.buffer('r5').map((e) => e.msg)).toEqual(['start', 'Run cancelled by user']);
    expect(() => bus.publish('r5', 'info', 'trace persisted')).not.toThrow();
    bus.complete('r5'); // the runner's own final complete

    vi.advanceTimersByTime(1000); // quiet for a full retention window
    expect(bus.buffer('r5')).toEqual([]);
    expect(bus.isCancelled('r5')).toBe(true); // never evicted: the runner may still check it
    expect(bus.isComplete('r5')).toBe(true);
  });

  it('publishing after completion buffers without a new emitter and survives eviction', () => {
    vi.useFakeTimers();
    const bus = new RunBus({ retentionMs: 1000 });
    const emitters = (bus as unknown as { emitters: Map<string, unknown> }).emitters;
    bus.publish('r6', 'info', 'a');
    bus.complete('r6');
    bus.publish('r6', 'info', 'late');
    expect(emitters.has('r6')).toBe(false); // nothing listens live after completion
    expect(bus.buffer('r6').map((e) => e.seq)).toEqual([1, 2]);
    vi.advanceTimersByTime(1000); // quiet for a full window → evicted
    expect(bus.buffer('r6')).toEqual([]);
    expect(() => bus.publish('r6', 'info', 'later')).not.toThrow(); // old code: TypeError
    expect(emitters.has('r6')).toBe(false);
  });

  // A queued agent cancelled while an earlier agent runs gets no events; its flag must still be
  // set when the executor reaches it, however long that takes.
  it('a cancelled run that never published stays cancelled past retention', () => {
    vi.useFakeTimers();
    const bus = new RunBus({ retentionMs: 1000 });
    bus.cancel('r7');
    bus.complete('r7');
    vi.advanceTimersByTime(5000);
    expect(bus.isCancelled('r7')).toBe(true);
  });
});
