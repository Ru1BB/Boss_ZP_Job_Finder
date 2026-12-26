// createLocalReader is the self-contained factory emitted by scripts/build.cjs.
// Run PDF.js away from page scripts that change built-ins such as Array.prototype.
(function () {
  let localReader;

  function startWorker(createReader) {
    self.onmessage = async ({ data: file }) => {
      try {
        const text = await createReader().extract(file, progress => self.postMessage({ progress }));
        self.postMessage({ text });
      } catch (error) {
        self.postMessage({ error: error.message });
      }
    };
  }

  async function tryPdfWorker(file, progress) {
    let url, worker, timer;
    try {
      try {
        const source = new Blob(['(', startWorker.toString(), ')(', createLocalReader.toString(), ');'],
          { type: 'text/javascript' });
        url = URL.createObjectURL(source);
        worker = new Worker(url);
      } catch { return null; } // The page may disallow blob workers.
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('PDF解析超过45秒，请转换为TXT或DOCX重试')), 45000);
        worker.onerror = worker.onmessageerror = () => resolve(null);
        worker.onmessage = ({ data }) => {
          if (Object.hasOwn(data, 'progress')) progress(data.progress);
          else if (Object.hasOwn(data, 'error')) reject(new Error(data.error));
          else if (Object.hasOwn(data, 'text')) resolve(data.text);
        };
        try { worker.postMessage(file); } catch { resolve(null); }
      });
    } finally {
      clearTimeout(timer);
      worker?.terminate();
      if (url) URL.revokeObjectURL(url);
    }
  }

  globalThis.BossResumeReader = {
    async extract(file, progress = () => {}) {
      if (/\.pdf$/i.test(file?.name) && typeof Worker === 'function') {
        const result = await tryPdfWorker(file, progress);
        if (result !== null) return result;
      }
      localReader ??= createLocalReader();
      return localReader.extract(file, progress);
    }
  };
})();
