import type { SolveMessage, SolveRequest } from './protocol';

export type SolveJob = Omit<SolveRequest, 'id'>;

export interface SolveResult {
  seq: number[];
  /** True when the solver stopped before `lines` because no string improved the image. */
  exhausted: boolean;
  ms: number;
}

export class Cancelled extends Error {
  constructor() { super('cancelled'); }
}

/**
 * Runs one solve at a time in a worker. Starting a new solve, or calling
 * cancel(), kills the running one: the solver loop is synchronous, so
 * terminating the worker is the only way to stop it promptly.
 */
export class SolverClient {
  private worker?: Worker;
  private busy = false;
  private nextId = 1;
  private reject?: (e: Error) => void;

  private spawn() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  }

  cancel() {
    if (this.busy) {
      this.worker?.terminate();
      this.worker = undefined;
      this.busy = false;
      this.reject?.(new Cancelled());
    }
  }

  run(job: SolveJob, onProgress: (seq: number[]) => void): Promise<SolveResult> {
    this.cancel();
    if (!this.worker) this.spawn();
    const worker = this.worker!;
    const id = this.nextId++;
    const seq = Array.from(job.prefix);
    this.busy = true;
    return new Promise<SolveResult>((resolve, reject) => {
      this.reject = reject;
      worker.onmessage = ({ data }: MessageEvent<SolveMessage>) => {
        if (data.id !== id) return;
        if (data.type === 'progress') {
          for (const n of data.added) seq.push(n);
          onProgress(seq);
        } else {
          this.busy = false;
          this.reject = undefined;
          if (data.type === 'done') resolve({ seq, exhausted: data.exhausted, ms: data.ms });
          else reject(new Error(data.message));
        }
      };
      worker.onerror = (e) => {
        this.busy = false;
        reject(new Error(e.message || 'Solver failed to start.'));
      };
      worker.postMessage({ ...job, id } satisfies SolveRequest);
    });
  }
}
