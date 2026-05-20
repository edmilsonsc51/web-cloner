/**
 * Content script for Web Cloner.
 *
 * Runs in the page context when the extension popup requests a clone.
 * Inventories all HTML, CSS, JS and (optionally) image resources on the
 * page and returns a structured manifest. The popup is responsible for
 * fetching external URLs (CORS-permitting) and assembling the final ZIP.
 */

(() => {
  if (window.__webClonerInjected) {
    return;
  }
  window.__webClonerInjected = true;

  /**
   * Convert a possibly-relative URL to an absolute URL based on the page.
   * Returns null when the URL cannot be resolved (e.g. data: URIs we want
   * to keep inline).
   */
  const toAbsolute = (url) => {
    if (!url) return null;
    try {
      return new URL(url, document.baseURI).href;
    } catch (_e) {
      return null;
    }
  };

  /**
   * Build a unique, filesystem-safe local file name for a given URL.
   * Keeps the original extension when possible.
   */
  const makeLocalName = (absUrl, fallbackExt, usedNames) => {
    let base = "asset";
    let ext = fallbackExt || "";
    try {
      const u = new URL(absUrl);
      const pathName = decodeURIComponent(u.pathname).replace(/\/+$/, "");
      const lastSegment = pathName.split("/").pop() || "";
      if (lastSegment) {
        const dot = lastSegment.lastIndexOf(".");
        if (dot > 0) {
          base = lastSegment.slice(0, dot);
          ext = lastSegment.slice(dot);
        } else {
          base = lastSegment;
        }
      } else if (u.hostname) {
        base = u.hostname.replace(/[^a-z0-9.-]/gi, "_");
      }
    } catch (_e) {
      // keep defaults
    }

    base = base.replace(/[^a-z0-9._-]+/gi, "_").slice(0, 64) || "asset";
    if (!ext && fallbackExt) ext = fallbackExt;

    let candidate = `${base}${ext}`;
    let i = 1;
    while (usedNames.has(candidate)) {
      candidate = `${base}_${i}${ext}`;
      i += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  /**
   * Collect every CSS resource on the page. Returns external entries
   * (with absoluteUrl) and inline entries (with content).
   */
  const collectCss = (usedCssNames) => {
    const external = [];
    const inline = [];

    document.querySelectorAll('link[rel~="stylesheet"]').forEach((el) => {
      const abs = toAbsolute(el.getAttribute("href"));
      if (!abs) return;
      external.push({
        absoluteUrl: abs,
        localPath: `css/${makeLocalName(abs, ".css", usedCssNames)}`,
        media: el.getAttribute("media") || "",
        elementIndex: external.length,
      });
    });

    document.querySelectorAll("style").forEach((el, idx) => {
      const content = el.textContent || "";
      if (!content.trim()) return;
      const name = `inline-${idx + 1}.css`;
      usedCssNames.add(name);
      inline.push({
        localPath: `css/${name}`,
        content,
        media: el.getAttribute("media") || "",
        elementIndex: idx,
      });
    });

    return { external, inline };
  };

  /**
   * Collect every JS resource on the page. Returns external (src) and
   * inline (textContent) entries. Modules and async/defer flags are
   * preserved so the rewritten HTML can re-execute them similarly.
   */
  const collectJs = (usedJsNames) => {
    const external = [];
    const inline = [];

    document.querySelectorAll("script").forEach((el, idx) => {
      const src = el.getAttribute("src");
      const type = el.getAttribute("type") || "";
      if (src) {
        const abs = toAbsolute(src);
        if (!abs) return;
        external.push({
          absoluteUrl: abs,
          localPath: `js/${makeLocalName(abs, ".js", usedJsNames)}`,
          type,
          async: el.hasAttribute("async"),
          defer: el.hasAttribute("defer"),
          elementIndex: idx,
        });
      } else {
        const content = el.textContent || "";
        if (!content.trim()) return;
        const name = `inline-${idx + 1}.js`;
        usedJsNames.add(name);
        inline.push({
          localPath: `js/${name}`,
          content,
          type,
          elementIndex: idx,
        });
      }
    });

    return { external, inline };
  };

  /**
   * Collect <img> sources. Optional — only invoked when the user opts in.
   */
  const collectImages = (usedImageNames) => {
    const images = [];
    document.querySelectorAll("img").forEach((el) => {
      const src = el.getAttribute("src");
      if (!src || src.startsWith("data:")) return;
      const abs = toAbsolute(src);
      if (!abs) return;
      images.push({
        absoluteUrl: abs,
        localPath: `images/${makeLocalName(abs, "", usedImageNames)}`,
      });
    });
    return images;
  };

  /**
   * Build a string version of the current document with link/script/img
   * references rewritten to point at the local copies that will appear
   * inside the ZIP. Inline <style>/<script> tags are kept untouched.
   */
  const rewriteHtml = ({ cssExternal, jsExternal, images, includeHtml }) => {
    if (!includeHtml) return null;

    const cssMap = new Map(cssExternal.map((entry) => [entry.elementIndex, entry.localPath]));
    const jsMap = new Map(jsExternal.map((entry) => [entry.elementIndex, entry.localPath]));
    const imgMap = new Map(images.map((entry) => [entry.absoluteUrl, entry.localPath]));

    const clone = document.documentElement.cloneNode(true);

    let cssIdx = 0;
    clone.querySelectorAll('link[rel~="stylesheet"]').forEach((el) => {
      const local = cssMap.get(cssIdx);
      cssIdx += 1;
      if (local) el.setAttribute("href", local);
    });

    let scriptIdx = 0;
    clone.querySelectorAll("script").forEach((el) => {
      const src = el.getAttribute("src");
      if (src) {
        const local = jsMap.get(scriptIdx);
        if (local) el.setAttribute("src", local);
      }
      scriptIdx += 1;
    });

    if (imgMap.size > 0) {
      clone.querySelectorAll("img").forEach((el) => {
        const src = el.getAttribute("src");
        if (!src) return;
        const abs = toAbsolute(src);
        if (abs && imgMap.has(abs)) {
          el.setAttribute("src", imgMap.get(abs));
        }
      });
    }

    return `<!DOCTYPE html>\n${clone.outerHTML}`;
  };

  /**
   * Listen for collect requests from the popup.
   */
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "WEB_CLONER_COLLECT") {
      return false;
    }

    try {
      const includeHtml = message.includeHtml !== false;
      const includeCss = message.includeCss !== false;
      const includeJs = message.includeJs !== false;
      const includeImages = message.includeImages === true;

      const usedCss = new Set();
      const usedJs = new Set();
      const usedImages = new Set();

      const css = includeCss ? collectCss(usedCss) : { external: [], inline: [] };
      const js = includeJs ? collectJs(usedJs) : { external: [], inline: [] };
      const images = includeImages ? collectImages(usedImages) : [];

      const html = rewriteHtml({
        cssExternal: css.external,
        jsExternal: js.external,
        images,
        includeHtml,
      });

      const pageUrl = location.href;
      const title = document.title || "page";

      sendResponse({
        ok: true,
        manifest: {
          pageUrl,
          title,
          capturedAt: new Date().toISOString(),
          html,
          css,
          js,
          images,
        },
      });
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }

    return true;
  });
})();
