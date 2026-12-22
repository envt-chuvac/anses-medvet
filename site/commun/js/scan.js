/* ==========================================================================
 * Lecture d'un code-barres (GTIN) avec l'appareil photo : EAN-13, EAN-8, UPC,
 * GS1 DataMatrix, GS1-128, QR code.
 *
 * Scan.open({ onCode(gtin, texte), onError(message) }) ouvre un écran de lecture :
 * - vidéo en direct si le navigateur et Grist autorisent la caméra dans le widget ;
 * - sinon, bouton « Prendre une photo » (appareil photo du téléphone), qui marche aussi
 *   quand la caméra en direct est refusée dans l'iframe du widget.
 * Décodage : BarcodeDetector du navigateur (Chrome Android) ou, à défaut, ZXing (chargé à la demande).
 * Scan.gtinFromText(texte) extrait un GTIN (sans zéros en tête) du texte lu : chiffres seuls
 * ou chaîne GS1 avec l'identifiant d'application (01).
 * ========================================================================== */
const Scan = (() => {
  'use strict';
  const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
  const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'data_matrix', 'code_128', 'qr_code'];

  // ---------- Texte lu -> GTIN ----------
  function gtinFromText(text) {
    let t = String(text ?? '').trim().replace(/^\][A-Za-z]\d/, ''); // préfixe de symbologie (]d2, ]C1, ]Q3…)
    let m = t.match(/\(01\)\s*(\d{14})/);                          // forme lisible : (01)03605870001453(17)…
    if (!m && /^\d{8,14}$/.test(t)) m = [null, t];                  // EAN / UPC : chiffres seuls
    if (!m) m = t.replace(/\u001d/g, '').match(/^01(\d{14})/);      // GS1 brut : 01 + GTIN-14 + …
    if (!m) m = t.match(/(?:^|\D)(\d{13,14})(?:\D|$)/);             // à défaut : premier nombre de 13-14 chiffres
    return m ? m[1].replace(/^0+(?=\d{8})/, '') : '';
  }

  // ---------- Décodage ----------
  let detector; let zxing;
  async function getDetector() {
    if (detector !== undefined) return detector;
    detector = null;
    try {
      if ('BarcodeDetector' in window) {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const formats = FORMATS.filter((f) => supported.includes(f));
        if (formats.length) detector = new window.BarcodeDetector({ formats });
      }
    } catch (e) { detector = null; }
    return detector;
  }
  function loadZxing() {
    if (window.ZXing) return Promise.resolve(window.ZXing);
    if (!zxing) {
      zxing = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = ZXING_URL; s.onload = () => resolve(window.ZXing); s.onerror = () => reject(new Error('bibliothèque de lecture indisponible'));
        document.head.appendChild(s);
      });
    }
    return zxing;
  }
  let reader = null;
  async function decodeCanvas(canvas) {
    const Z = await loadZxing();
    if (!reader) {
      reader = new Z.MultiFormatReader();
      const hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A,
        Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.DATA_MATRIX, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.QR_CODE]);
      hints.set(Z.DecodeHintType.TRY_HARDER, true);
      reader.setHints(hints);
    }
    try {
      const bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
      return reader.decode(bitmap).getText();
    } catch (e) { return null; } // aucun code trouvé dans l'image
  }
  // Source (vidéo, image) -> texte du code, ou null
  async function decode(source, canvas) {
    const d = await getDetector();
    if (d) {
      try { const codes = await d.detect(source); if (codes.length) return codes[0].rawValue; } catch (e) { /* on essaie ZXing */ }
      if (source instanceof HTMLVideoElement) return null; // en direct : image suivante
    }
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    if (!w || !h) return null;
    const scale = Math.min(1, 1600 / Math.max(w, h));
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, canvas.width, canvas.height);
    return decodeCanvas(canvas);
  }

  // ---------- Écran de lecture ----------
  function overlay() {
    const el = document.createElement('div');
    el.className = 'scan-overlay';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Scanner un code-barres');
    el.innerHTML = `
      <div class="scan-box">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="fw-semibold"><i class="bi bi-upc-scan me-2"></i>Scanner le code-barres</span>
          <button type="button" class="btn-close btn-close-white" data-act="close" aria-label="Fermer"></button>
        </div>
        <div class="scan-video d-none"><video playsinline muted></video><div class="scan-target"></div></div>
        <p class="scan-msg small mb-2">Ouverture de la caméra…</p>
        <div class="d-flex flex-wrap gap-2">
          <label class="btn btn-light flex-fill mb-0"><i class="bi bi-camera me-1"></i>Prendre une photo
            <input type="file" accept="image/*" capture="environment" class="d-none"></label>
          <button type="button" class="btn btn-outline-light" data-act="close">Annuler</button>
        </div>
        <canvas class="d-none"></canvas>
      </div>`;
    document.body.appendChild(el);
    return el;
  }

  function open({ onCode, onError } = {}) {
    const el = overlay();
    const video = el.querySelector('video'); const canvas = el.querySelector('canvas');
    const msg = (t) => { el.querySelector('.scan-msg').textContent = t; };
    let stream = null; let stopped = false; let timer = null;

    function close() {
      stopped = true; clearTimeout(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      el.remove(); document.removeEventListener('keydown', onKey);
    }
    function found(text) {
      const gtin = gtinFromText(text);
      if (!gtin) { msg(`Code lu (« ${String(text).slice(0, 40)} ») mais aucun GTIN reconnu. Réessayez.`); return false; }
      close(); if (onCode) onCode(gtin, text);
      return true;
    }
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    el.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', close));

    // Photo : fonctionne même si la caméra en direct est refusée dans l'iframe du widget
    el.querySelector('input[type=file]').addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      msg('Lecture de la photo…');
      try {
        const img = new Image(); const url = URL.createObjectURL(file);
        await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('image illisible')); img.src = url; });
        const text = await decode(img, canvas);
        URL.revokeObjectURL(url);
        if (!text) msg('Aucun code-barres trouvé sur la photo. Cadrez le code de plus près, bien net et éclairé.');
        else found(text);
      } catch (err) { msg('Lecture impossible : ' + (err.message || err)); if (onError) onError(err.message || String(err)); }
    });

    // Vidéo en direct
    (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg('Caméra en direct indisponible : utilisez « Prendre une photo ».'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      } catch (err) {
        msg('La caméra en direct n\'est pas autorisée ici : utilisez « Prendre une photo ».');
        return;
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      el.querySelector('.scan-video').classList.remove('d-none');
      try { await video.play(); } catch (e) { /* lecture automatique refusée : l'image reste fixe */ }
      msg('Placez le code-barres dans le cadre.');
      const loop = async () => {
        if (stopped) return;
        try { const text = await decode(video, canvas); if (text && found(text)) return; } catch (e) { /* image suivante */ }
        timer = setTimeout(loop, 250);
      };
      loop();
    })();
  }

  return { open, gtinFromText };
})();
if (typeof module !== 'undefined') module.exports = Scan;
