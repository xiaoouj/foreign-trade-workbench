// doc-parser-worker.js —— 在独立工作线程中解析 PDF / Word / Excel，避免阻塞主事件循环
import { parentPort, workerData } from 'node:worker_threads';
import { parseDocument } from './doc-parser.js';

try {
  const buf = Buffer.from(workerData.data);
  const text = await parseDocument(workerData.ext, buf);
  parentPort.postMessage({ ok: true, text });
} catch (e) {
  parentPort.postMessage({ ok: false, error: e && e.message ? e.message : String(e) });
}
