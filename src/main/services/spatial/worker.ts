import { parentPort, workerData } from 'node:worker_threads';
import { readBattleMap } from './read';

let failure = 'wasm-invalid';
try {
  const wasm = new WebAssembly.Module(workerData.reader);
  failure = 'analysis-failed';
  parentPort!.postMessage({ map: readBattleMap(workerData.request, wasm) });
} catch {
  parentPort!.postMessage({ map: { status: 'unavailable' }, failure });
}
