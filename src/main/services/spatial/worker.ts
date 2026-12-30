import { parentPort, workerData } from 'node:worker_threads';
import { readBattleMap } from './read';

let failure = 'wasm-invalid';
try {
  const wasm = new WebAssembly.Module(workerData.reader);
  failure = 'analysis-failed';
  const map = readBattleMap(workerData.request, wasm);
  const pixels = map.status === 'ready' ? [map.background?.buffer, map.zoomBackground?.buffer] : [];
  parentPort!.postMessage({ map }, pixels.filter(buffer => buffer instanceof ArrayBuffer));
} catch {
  parentPort!.postMessage({ map: { status: 'unavailable' }, failure });
}
