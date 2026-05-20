/**
 * Popup script for Web Cloner.
 *
 * Coordinates the cloning flow:
 *   1. Inject the content script into the active tab.
 *   2. Ask it for a manifest of the page's HTML / CSS / JS / image assets.
 *   3. Fetch external assets from this extension context (host_permissions
 *      grant cross-origin access in most cases).
 *   4. Assemble a ZIP using JSZip and trigger a download via chrome.downloads.
 */

const els = {
  optHtml: document.getElementById("opt-html"),
  optCss: document.getElementById("opt-css"),
  optJs: document.getElementById("opt-js"),
  optImages: document.getElementById("opt-images"),
  button: document.getElementById("clone-btn"),
  status: document.getElementById("status"),
  progressWrap: document.getElementById("progress-wrap"),
  progressBar: document.getElementById("progress-bar"),
};

/**
 * Replace any character that isn't safe across common filesystems with "_".
 */
const sanitizeForFilename = (input) => {
  return String(input || "")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
};

const setStatus = (msg, kind = "") => {
  els.status.textContent = msg;
  els.status.className = `status${kind ? ` ${kind}` : ""}`;
};

const setProgress = (ratio) => {
  if (ratio == null) {
    els.progressWrap.hidden = true;
    els.progressBar.style.width = "0%";
    return;
  }
  els.progressWrap.hidden = false;
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  els.progressBar.style.width = `${pct.toFixed(1)}%`;
};

/**
 * Ensure the content script is loaded in the target tab, then send a
 * collect message and return the manifest payload. Tabs whose URL is
 * chrome://, edge://, the Chrome Web Store, etc. cannot be scripted.
 */
const collectFromTab = async (tabId, options) => {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });

  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(
      tabId,
      { type: "WEB_CLONER_COLLECT", ...options },
      (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message || "Falha ao comunicar com a página."));
          return;
        }
        if (!response || !response.ok) {
          reject(new Error((response && response.error) || "Resposta inválida do content script."));
          return;
        }
        resolve(response.manifest);
      },
    );
  });
};

/**
 * Fetch an external asset as an ArrayBuffer. Returns null on failure
 * so the caller can record the error in the manifest without aborting
 * the whole download.
 */
const fetchAsset = async (url) => {
  try {
    const resp = await fetch(url, { credentials: "omit", mode: "cors" });
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}` };
    }
    const buffer = await resp.arrayBuffer();
    return { ok: true, buffer };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
};

/**
 * Build the ZIP from the collected manifest. Returns a Blob and a
 * report describing any assets that failed to download.
 */
const buildZip = async (manifest, onProgress) => {
  const zip = new JSZip();
  const failures = [];

  if (manifest.html) {
    zip.file("index.html", manifest.html);
  }

  for (const entry of manifest.css.inline) {
    zip.file(entry.localPath, entry.content);
  }
  for (const entry of manifest.js.inline) {
    zip.file(entry.localPath, entry.content);
  }

  const externalAssets = [
    ...manifest.css.external.map((e) => ({ ...e, kind: "css" })),
    ...manifest.js.external.map((e) => ({ ...e, kind: "js" })),
    ...manifest.images.map((e) => ({ ...e, kind: "image" })),
  ];

  let done = 0;
  for (const asset of externalAssets) {
    const result = await fetchAsset(asset.absoluteUrl);
    if (result.ok) {
      zip.file(asset.localPath, result.buffer);
    } else {
      failures.push({
        url: asset.absoluteUrl,
        kind: asset.kind,
        error: result.error,
        localPath: asset.localPath,
      });
    }
    done += 1;
    onProgress(done / Math.max(externalAssets.length, 1));
  }

  const report = {
    pageUrl: manifest.pageUrl,
    title: manifest.title,
    capturedAt: manifest.capturedAt,
    counts: {
      cssExternal: manifest.css.external.length,
      cssInline: manifest.css.inline.length,
      jsExternal: manifest.js.external.length,
      jsInline: manifest.js.inline.length,
      images: manifest.images.length,
    },
    failures,
  };
  zip.file("web-cloner-report.json", JSON.stringify(report, null, 2));

  const blob = await zip.generateAsync({ type: "blob" });
  return { blob, report };
};

/**
 * Trigger a download for the given Blob using chrome.downloads, which
 * survives the popup closing. Falls back to a hidden <a> click if the
 * downloads API isn't available.
 */
const downloadBlob = async (blob, filename) => {
  const url = URL.createObjectURL(blob);
  try {
    if (chrome.downloads && chrome.downloads.download) {
      await new Promise((resolve, reject) => {
        chrome.downloads.download(
          { url, filename, saveAs: true },
          (downloadId) => {
            const err = chrome.runtime.lastError;
            if (err) reject(new Error(err.message));
            else resolve(downloadId);
          },
        );
      });
    } else {
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
};

const handleClone = async () => {
  els.button.disabled = true;
  setProgress(null);
  setStatus("Lendo a página atual...");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error("Não foi possível localizar a aba ativa.");
    if (!tab.url || /^(chrome|edge|about|chrome-extension|view-source):/i.test(tab.url)) {
      throw new Error("Esta página não pode ser clonada (URL interna do navegador).");
    }

    const manifest = await collectFromTab(tab.id, {
      includeHtml: els.optHtml.checked,
      includeCss: els.optCss.checked,
      includeJs: els.optJs.checked,
      includeImages: els.optImages.checked,
    });

    const totalExternal =
      manifest.css.external.length +
      manifest.js.external.length +
      manifest.images.length;

    setStatus(
      totalExternal > 0
        ? `Baixando ${totalExternal} recurso(s) externo(s)...`
        : "Empacotando arquivos...",
    );
    setProgress(0);

    const { blob, report } = await buildZip(manifest, (ratio) => {
      setProgress(ratio);
      setStatus(`Baixando recursos... ${(ratio * 100).toFixed(0)}%`);
    });

    const hostPart = sanitizeForFilename(new URL(manifest.pageUrl).hostname) || "page";
    const titlePart = sanitizeForFilename(manifest.title) || "clone";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `web-cloner_${hostPart}_${titlePart}_${stamp}.zip`;

    await downloadBlob(blob, filename);

    const failed = report.failures.length;
    setProgress(1);
    if (failed > 0) {
      setStatus(
        `Concluído com ${failed} recurso(s) que não puderam ser baixados (veja web-cloner-report.json no ZIP).`,
        "success",
      );
    } else {
      setStatus("Concluído! Verifique seus downloads.", "success");
    }
  } catch (err) {
    setProgress(null);
    setStatus(`Erro: ${(err && err.message) || err}`, "error");
  } finally {
    els.button.disabled = false;
  }
};

els.button.addEventListener("click", handleClone);
