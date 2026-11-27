export interface SolveRequest {
  id: number;
  /** Side of the square target grid in pixels. */
  res: number;
  /** res*res values 0..1: how much thread each pixel still wants. */
  target: Float32Array;
  /** Nail positions in pixel space, x0 y0 x1 y1 … */
  nails: Float32Array;
  /** Square-board edge mask per nail (0 on round boards). */
  edges: Uint8Array;
  minSkip: number;
  /** Share of a pixel one string covers when it passes fully through it. */
  weight: number;
  /** Error weight where the thread is already darker than the target (< 1). */
  over: number;
  /** Optional res*res per-pixel importance (faces); null = all 1. */
  importance: Float32Array | null;
  /** Total strings wanted, including those in `prefix`. */
  lines: number;
  /** Sequence to keep and continue from (at least the start nail). */
  prefix: Uint16Array;
}

export type SolveMessage =
  | { id: number; type: 'progress'; added: Uint16Array }
  | { id: number; type: 'done'; exhausted: boolean; ms: number }
  | { id: number; type: 'error'; message: string };
