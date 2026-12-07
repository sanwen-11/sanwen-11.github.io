/**
 * 三文一蓝文 · 0117 浏览器端实时解密保险库（PBKDF2-SHA256 + AES-256-GCM）
 * 公开仓库仅存密文，输入正确口令后在访客浏览器内存中按需解密并生成临时 Blob URL。
 */
(function () {
  const PASS_KEY = "se711_vpass_v2";
  let cachedKey = null;
  let cachedManifest = null;
  let cachedWork = null;
  let videoDecrypting = null;
  const blobMap = new Map();

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function deriveAesKey(pass, meta) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      "raw", enc.encode(pass), { name: "PBKDF2" }, false, ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64ToBytes(meta.salt), iterations: meta.iters, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
  }

  async function decryptArrayBuffer(bufBytes, key) {
    const buf = new Uint8Array(bufBytes);
    const iv = buf.slice(0, 12);
    const data = buf.slice(12);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  }

  async function decryptBin(url, key, highPriority) {
    const opts = highPriority ? { priority: "high" } : undefined;
    const res = await fetch(url, opts);
    if (!res.ok) throw new Error("vault fetch failed: " + res.status);
    return decryptArrayBuffer(await res.arrayBuffer(), key);
  }

  async function decryptEntry(entry, highPriority) {
    if (blobMap.has(entry.path)) return blobMap.get(entry.path);
    const plain = await decryptBin("assets/vault/" + entry.id + ".bin", cachedKey, highPriority);
    const blob = new Blob([plain], { type: entry.mime });
    const url = URL.createObjectURL(blob);
    blobMap.set(entry.path, url);
    return url;
  }

  async function runPool(items, concurrency, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (i < items.length) {
        const cur = items[i++];
        await fn(cur);
      }
    });
    await Promise.all(workers);
  }

  function mapWorkUrls(work) {
    const resolve = (p) => blobMap.get(p) || "";
    const w = JSON.parse(JSON.stringify(work));
    w.cover = resolve(w.cover);
    w.hero = resolve(w.hero);
    if (w.concepts) w.concepts.forEach(c => { c.image = resolve(c.image); });
    if (w.materialBoard) w.materialBoard.image = resolve(w.materialBoard.image);
    if (w.items) w.items.forEach(it => {
      if (it.src) it.src = resolve(it.src);
      if (it.before) it.before = resolve(it.before);
      if (it.after) it.after = resolve(it.after);
    });
    if (w.video) {
      w.video.src = resolve(w.video.src);
      w.video._pending = !w.video.src;
      if (w.video.poster) w.video.poster = resolve(w.video.poster) || w.hero;
    }
    return w;
  }

  function startBackgroundVideoDecrypt(vidEntries) {
    if (!vidEntries.length || videoDecrypting) return;
    videoDecrypting = (async () => {
      try {
        for (const e of vidEntries) {
          if (!cachedKey) return;
          await decryptEntry(e, false);
        }
        if (cachedManifest && cachedKey) {
          cachedWork = mapWorkUrls(cachedManifest.work);
          if (cachedWork && cachedWork.video && cachedWork.video.src) {
            window.dispatchEvent(new CustomEvent("se711:vault-video-ready", { detail: cachedWork.video.src }));
          }
        }
      } catch (_) {
        // 视频下载或解密异常时不破坏图文阅读体验
      } finally {
        videoDecrypting = null;
      }
    })();
  }

  async function unlockWithPass(pass, fullMedia) {
    const cleanPass = String(pass || "").trim();
    if (!cleanPass) return false;
    try {
      const [metaRes, mRes] = await Promise.all([
        fetch("assets/vault/meta.json", { priority: "high" }),
        fetch("assets/vault/m.bin", { priority: "high" })
      ]);
      if (!metaRes.ok || !mRes.ok) return false;
      const [meta, mBytes] = await Promise.all([metaRes.json(), mRes.arrayBuffer()]);
      const key = await deriveAesKey(cleanPass, meta);
      const mPlain = await decryptArrayBuffer(mBytes, key);
      const manifest = JSON.parse(new TextDecoder().decode(mPlain));

      cachedKey = key;
      cachedManifest = manifest;
      try { sessionStorage.setItem(PASS_KEY, cleanPass); } catch (_) {}

      if (fullMedia) {
        const imgEntries = manifest.files.filter(f => !f.mime.startsWith("video/") && f.id !== "f000");
        const vidEntries = manifest.files.filter(f => f.mime.startsWith("video/"));
        // 优先解开首屏 Hero 图，再以 4 路并发拉其余轻量化 WebP 静态图
        const heroEntry = imgEntries.find(e => e.isHero);
        const restImgs = imgEntries.filter(e => e !== heroEntry);
        if (heroEntry) await decryptEntry(heroEntry, true);
        await runPool(restImgs, 4, e => decryptEntry(e, true));

        cachedWork = mapWorkUrls(manifest.work);
        // 第 4 幕 49MB 视频后台异步解密，绝不阻塞首屏打开
        startBackgroundVideoDecrypt(vidEntries);
      } else {
        const coverEntry = manifest.files.find(f => f.path === manifest.work.cover) || manifest.files[0];
        if (coverEntry) await decryptEntry(coverEntry, true);
        cachedWork = mapWorkUrls(manifest.work);
      }

      return true;
    } catch (_) {
      return false;
    }
  }

  async function restore(fullMedia) {
    let saved = "";
    try { saved = sessionStorage.getItem(PASS_KEY) || ""; } catch (_) {}
    if (!saved) return false;
    if (cachedWork && !fullMedia) return true;
    return unlockWithPass(saved, fullMedia);
  }

  function lock() {
    try { sessionStorage.removeItem(PASS_KEY); } catch (_) {}
    for (const u of blobMap.values()) {
      try { URL.revokeObjectURL(u); } catch (_) {}
    }
    blobMap.clear();
    cachedKey = null;
    cachedManifest = null;
    cachedWork = null;
    videoDecrypting = null;
  }

  window.SE711_VAULT = {
    hasStoredKey() {
      try { return !!sessionStorage.getItem(PASS_KEY); } catch (_) { return false; }
    },
    getCachedWork() { return cachedWork; },
    unlock: unlockWithPass,
    restore,
    lock
  };
})();
