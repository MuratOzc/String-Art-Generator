/// <reference lib="webworker" />
import wasmUrl from './solver.wasm?url';
import type { SolveMessage, SolveRequest } from './protocol';

interface SolverExports {
  memory: WebAssembly.Memory;
  sa_alloc(len: number): number;
  sa_free(ptr: number, len: number): void;
  sa_new(res: number, target: number, importance: number, nails: number, edges: number, n: number, minSkip: number, weight: number, over: number, start: number): number;
  sa_replay(s: number, seq: number, len: number): void;
  sa_step(s: number, max: number, out: number): number;
  sa_drop(s: number): void;
}

let wasm: Promise<SolverExports> | undefined;
const load = () =>
  (wasm ??= WebAssembly.instantiateStreaming(fetch(wasmUrl), {}).then(
    (r) => r.instance.exports as unknown as SolverExports,
  ));

const post = (m: SolveMessage) => (self as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = async ({ data: job }: MessageEvent<SolveRequest>) => {
  try {
    const x = await load();
    const t0 = performance.now();
    const copy = (src: Float32Array | Uint8Array | Uint16Array) => {
      const ptr = x.sa_alloc(src.byteLength);
      new Uint8Array(x.memory.buffer, ptr, src.byteLength).set(new Uint8Array(src.buffer, src.byteOffset, src.byteLength));
      return { ptr, len: src.byteLength };
    };
    const n = job.edges.length;
    const target = copy(job.target);
    const nails = copy(job.nails);
    const edges = copy(job.edges);
    const prefix = copy(job.prefix);
    const importance = job.importance ? copy(job.importance) : null;
    const s = x.sa_new(job.res, target.ptr, importance?.ptr ?? 0, nails.ptr, edges.ptr, n, job.minSkip, job.weight, job.over, job.prefix[0] ?? 0);
    x.sa_replay(s, prefix.ptr, job.prefix.length);
    for (const b of [target, nails, edges, prefix, importance]) if (b) x.sa_free(b.ptr, b.len);

    const CHUNK = 16;
    const out = x.sa_alloc(CHUNK * 2);
    let remaining = job.lines - (job.prefix.length - 1);
    let pending: number[] = [];
    let lastPost = performance.now();
    let exhausted = false;
    while (remaining > 0) {
      const want = Math.min(CHUNK, remaining);
      const got = x.sa_step(s, want, out);
      pending.push(...new Uint16Array(x.memory.buffer, out, got));
      remaining -= got;
      if (got < want) { exhausted = true; break; }
      if (performance.now() - lastPost > 60) {
        post({ id: job.id, type: 'progress', added: Uint16Array.from(pending) });
        pending = [];
        lastPost = performance.now();
      }
    }
    if (pending.length) post({ id: job.id, type: 'progress', added: Uint16Array.from(pending) });
    x.sa_free(out, CHUNK * 2);
    x.sa_drop(s);
    post({ id: job.id, type: 'done', exhausted, ms: performance.now() - t0 });
  } catch (e) {
    post({ id: job.id, type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
