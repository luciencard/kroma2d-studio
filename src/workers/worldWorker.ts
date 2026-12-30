import { Grid, wfc, WfcOptions } from '../engine/wfcGenerator';
export interface WorldMsg { sample: Grid; o: WfcOptions }
self.onmessage = ({ data }: MessageEvent<WorldMsg>) => { try { let last = 0; self.postMessage({ result: wfc(data.sample, data.o, (p) => { const t = performance.now(); if (t - last > 60) { last = t; self.postMessage({ p }); } }) }); } catch (e) { self.postMessage({ error: (e as Error).message }); } };
