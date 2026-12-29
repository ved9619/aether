import { createWorker } from "tesseract.js";
export async function recognize(doc, pages, notify) {
  const path = new URL("./ocr/", location.href).href;
  const worker = await createWorker("eng", 1, {
    workerPath: path + "worker.min.js",
    corePath: path + "tesseract-core-lstm.wasm.js",
    langPath: path,
  });
  try {
    for (let i = 0; i < pages.length; i++) {
      if (pages[i]) continue;
      notify("Recognizing page " + (i + 1) + " of " + pages.length);
      const pg = await doc.getPage(i + 1);
      const canvas = document.createElement("canvas");
      const v = pg.getViewport({ scale: 1 });
      const viewport = pg.getViewport({
        scale: Math.min(2.5, 2200 / Math.max(v.width, v.height)),
      });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await pg.render({ canvasContext: canvas.getContext("2d"), viewport })
        .promise;
      const { data } = await worker.recognize(canvas);
      pages[i] = data.text.trim();
      pg.cleanup();
    }
  } finally {
    await worker.terminate();
  }
}
