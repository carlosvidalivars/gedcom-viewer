import { getDocument, PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

const assets = new URL(import.meta.env.DEV ? './node_modules/pdfjs-dist/' : './pdfjs/', document.baseURI);

export function openPdf(data: ArrayBuffer, onerror: () => void) {
  // Avoid PDF.js wrapping the URL in a blob worker on Tauri's custom protocol.
  const port = new Worker(workerUrl, { type: 'module' });
  port.onerror = onerror;
  const worker = PDFWorker.create({ port });
  const task = getDocument({
    data, worker, isEvalSupported: false,
    cMapUrl: new URL('cmaps/', assets).href,
    iccUrl: new URL('iccs/', assets).href,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
    wasmUrl: new URL('wasm/', assets).href,
  });
  return {
    promise: task.promise.then(pdf => ({
      numPages: pdf.numPages,
      render: (number: number, canvas: HTMLCanvasElement, signal: AbortSignal) => renderPage(pdf, number, canvas, signal),
    })),
    async destroy() {
      port.onerror = null;
      try { await task.destroy(); }
      finally { worker.destroy(); port.terminate(); }
    },
  };
}

export type PdfTask = ReturnType<typeof openPdf>;

async function renderPage(pdf: PDFDocumentProxy, number: number, canvas: HTMLCanvasElement, signal: AbortSignal) {
  const page = await pdf.getPage(number);
  signal.throwIfAborted();
  const { width, height } = page.getViewport({ scale: 1 });
  // Keep the scan sharp while zooming without allocating an unbounded mobile canvas.
  const scale = Math.min(3200 / Math.max(width, height), Math.sqrt(5_000_000 / (width * height)));
  const viewport = page.getViewport({ scale });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const task = page.render({ canvas, viewport });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
    return width / height;
  } finally {
    signal.removeEventListener('abort', cancel);
    page.cleanup();
  }
}
