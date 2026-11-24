// statement-pdf.js — text extraction from text-based PDFs using vendored pdf.js (Phase 2).
(function () {
  'use strict';

  let loading = null;

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = (window.VM_BASE || '') + 'assets/vendor/pdfjs/pdf.min.js';
      script.onload = () => {
        if (window.pdfjsLib) {
          try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = (window.VM_BASE || '') + 'assets/vendor/pdfjs/pdf.worker.min.js'; } catch (e) {}
          resolve(window.pdfjsLib);
        } else reject(new Error('pdf.js failed to load'));
      };
      script.onerror = () => reject(new Error('Failed to load pdf.js'));
      document.head.appendChild(script);
    });
    return loading;
  }

  async function extractText(file) {
    const lib = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const doc = await lib.getDocument({ data: buf }).promise;
    if (doc.numPages > 20) {
      try { await doc.destroy(); } catch (e) {}
      throw new Error('PDF has too many pages (max 20).');
    }
    let full = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      // pdf.js returns positioned fragments, not whole lines. Rebuild each
      // line from its y coordinate and x gaps so CSV commas survive intact.
      const lines = [];
      let line = '';
      let lastY = null;
      let lastRight = null;
      for (const item of (content.items || [])) {
        const y = item.transform && item.transform[5];
        const x = item.transform && item.transform[4];
        if (lastY != null && y != null && Math.abs(y - lastY) > 2) {
          lines.push(line.trim());
          line = '';
          lastRight = null;
        }
        if (lastRight != null && x != null && x - lastRight > 1.5) line += ' ';
        line += item.str || '';
        lastY = y;
        lastRight = x != null && item.width ? x + item.width : null;
        if (item.hasEOL) {
          lines.push(line.trim());
          line = '';
          lastY = null;
          lastRight = null;
        }
      }
      if (line.trim()) lines.push(line.trim());
      full += lines.join('\n') + '\n';
    }
    try { await doc.destroy(); } catch (e) {}
    if (full.replace(/\s/g, '').length < 20) {
      throw new Error('This appears to be a scanned/image-only PDF. OCR is not supported. Please export a CSV or text-based PDF.');
    }
    return full;
  }

  window.VMStatementPdf = { extractText, loadPdfJs };
})();