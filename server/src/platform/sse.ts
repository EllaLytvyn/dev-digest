import { EventEmitter } from 'node:events';
import type { RunEvent, RunEventKind } from '@devdigest/shared';

/**
 * SSE / run-log bus.
 *
 * During a run, events are pushed to an in-memory buffer and emitted live to
 * any SSE subscriber on `/runs/:id/events`. On completion the full log is
 * persisted as ONE document in `run_traces` (done by the service layer, not here).
 *
 * Event shape on the wire (SSE `data`): RunEvent (see @devdigest/shared).
 */

/** Wall-clock time-of-day (HH:MM:SS, local) stamped on each log line. */
function clockTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

/** How long a completed run's event buffer stays replayable for late SSE
 *  subscribers. The trace is already persisted in `run_traces` by then. */
export const COMPLETED_RUN_RETENTION_MS = 10 * 60_000;

export class RunBus {
  constructor(private opts: { retentionMs?: number } = {}) {}

  private emitters = new Map<string, EventEmitter>();
  private buffers = new Map<string, RunEvent[]>();
  private seq = new Map<string, number>();
  private completed = new Set<string>();
  private cancelled = new Set<string>();
  /** Last publish time per run — eviction waits until a run has been quiet. */
  private lastActivity = new Map<string, number>();
  private evictTimers = new Map<string, NodeJS.Timeout>();

  /** Request cancellation of an in-flight run. The runner checks `isCancelled`
   *  at its next checkpoint (between map-reduce files) and stops. */
  cancel(runId: string): void {
    this.cancelled.add(runId);
  }

  /** Whether cancellation has been requested for a run. */
  isCancelled(runId: string): boolean {
    return this.cancelled.has(runId);
  }

  private emitterFor(runId: string): EventEmitter {
    let e = this.emitters.get(runId);
    if (!e) {
      e = new EventEmitter();
      e.setMaxListeners(50);
      this.emitters.set(runId, e);
      // Preserve any existing buffer/seq (e.g. a late subscriber after the run
      // completed must still be able to replay the buffered events).
      if (!this.buffers.has(runId)) this.buffers.set(runId, []);
      if (!this.seq.has(runId)) this.seq.set(runId, 0);
    }
    return e;
  }

  /** Publish a live event for a run. Returns the constructed RunEvent. */
  publish(runId: string, kind: RunEventKind, msg: string, data?: unknown): RunEvent {
    // After completion nobody can be listening live (subscribe() only replays), so don't
    // create an emitter that nothing would ever release — just buffer the event.
    const e = this.completed.has(runId) ? this.emitters.get(runId) : this.emitterFor(runId);
    const next = (this.seq.get(runId) ?? 0) + 1;
    this.seq.set(runId, next);
    const event: RunEvent = { runId, seq: next, kind, msg, t: clockTime(), data };
    let buf = this.buffers.get(runId);
    if (!buf) this.buffers.set(runId, (buf = []));
    buf.push(event);
    this.lastActivity.set(runId, Date.now());
    e?.emit('event', event);
    return event;
  }

  /** Subscribe to live events. Replays any buffered events first. */
  subscribe(runId: string, listener: (e: RunEvent) => void): () => void {
    if (this.completed.has(runId)) {
      // Nothing more will be published: replay only, without creating an
      // emitter that nobody would ever release.
      for (const buffered of this.buffers.get(runId) ?? []) listener(buffered);
      return () => undefined;
    }
    const e = this.emitterFor(runId);
    for (const buffered of this.buffers.get(runId) ?? []) listener(buffered);
    e.on('event', listener);
    return () => e.off('event', listener);
  }

  /** The full buffered log for a run (used to persist the trace on completion). */
  buffer(runId: string): RunEvent[] {
    return this.buffers.get(runId) ?? [];
  }

  /**
   * Signal completion. The emitter is released now; the event buffer stays
   * replayable until the run has been quiet for `retentionMs`, then it is
   * dropped so a long-running server does not keep every run's full log in
   * memory. The run id stays in `completed` (a few bytes) so a late subscriber
   * still gets an immediate "done".
   *
   * complete() may run early: cancelRun() completes the bus at once (so orphaned
   * runs end too) while a live runner is still reaching its next checkpoint, or
   * before a queued run has even started. So the cancel flag is never cleared —
   * neither here nor on eviction (a few bytes per cancel, like `completed`) — and
   * a run that keeps publishing after completion postpones its eviction.
   */
  complete(runId: string): void {
    const e = this.emitters.get(runId);
    this.completed.add(runId);
    e?.emit('done');
    this.emitters.delete(runId);
    this.lastActivity.set(runId, Date.now());
    this.scheduleEviction(runId, this.opts.retentionMs ?? COMPLETED_RUN_RETENTION_MS);
  }

  private scheduleEviction(runId: string, delayMs: number): void {
    clearTimeout(this.evictTimers.get(runId));
    const timer = setTimeout(() => {
      const retention = this.opts.retentionMs ?? COMPLETED_RUN_RETENTION_MS;
      const quietFor = Date.now() - (this.lastActivity.get(runId) ?? 0);
      if (quietFor < retention) {
        this.scheduleEviction(runId, retention - quietFor); // still active: wait
        return;
      }
      this.buffers.delete(runId);
      this.seq.delete(runId);
      this.emitters.delete(runId);
      this.lastActivity.delete(runId);
      this.evictTimers.delete(runId);
    }, delayMs);
    timer.unref?.(); // never keep the process alive just to evict a buffer
    this.evictTimers.set(runId, timer);
  }

  /** Whether a run has already completed (for replay-then-end late subscribers). */
  isComplete(runId: string): boolean {
    return this.completed.has(runId);
  }

  onDone(runId: string, listener: () => void): () => void {
    // A run that already completed fires immediately so late SSE subscribers,
    // after replaying the buffer, end the stream instead of hanging forever.
    if (this.completed.has(runId)) {
      queueMicrotask(listener);
      return () => undefined;
    }
    const e = this.emitterFor(runId);
    e.once('done', listener);
    return () => e.off('done', listener);
  }
}

export const runBus = new RunBus();
