/**
 * 三文一蓝文 · 0117 浏览器端实时解密保险库（PBKDF2-SHA256 + AES-256-GCM）
 * 公开仓库仅存密文，输入正确口令后在访客浏览器内存中按需解密并生成临时 Blob URL。
 */
(function () {
  const PASS_KEY = "se711_vpass_v2";
  let cachedKey = null;
  let cachedManifest = null;
  let cachedWork = null;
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

  async function decryptBin(url, key) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("vault fetch failed: " + res.status);
    const buf = new Uint8Array(await res.arrayBuffer());
    const iv = buf.slice(0, 12);
    const data = buf.slice(12);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  }

  async function decryptEntry(entry) {
    if (blobMap.has(entry.path)) return blobMap.get(entry.path);
    const plain = await decryptBin("assets/vault/" + entry.id + ".bin", cachedKey);
    const blob = new Blob([plain], { type: entry.mime });
    const url = URL.createObjectURL(blob);
    blobMap.set(entry.path, url);
    return url;
  }

  function mapWorkUrls(work) {
    const resolve = (p) => blobMap.get(p) || p;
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
      if (w.video.poster) w.video.poster = resolve(w.video.poster);
    }
    return w;
  }

  async function unlockWithPass(pass, fullMedia) {
    const cleanPass = String(pass || "").trim();
    if (!cleanPass) return false;
    try {
      const metaRes = await fetch("assets/vault/meta.json");
      if (!metaRes.ok) return false;
      const meta = await metaRes.json();
      const key = await deriveAesKey(cleanPass, meta);
      const mPlain = await decryptBin("assets/vault/m.bin", key);
      const manifest = JSON.parse(new TextDecoder().decode(mPlain));

      cachedKey = key;
      cachedManifest = manifest;
      try { sessionStorage.setItem(PASS_KEY, cleanPass); } catch (_) {}

      if (fullMedia) {
        // 先并发解密全部静态图，保证首屏秒开；视频同样解密后挂载
        const imgEntries = manifest.files.filter(f => !f.mime.startsWith("video/"));
        const vidEntries = manifest.files.filter(f => f.mime.startsWith("video/"));
        await Promise.all(imgEntries.map(e => decryptEntry(e)));
        await Promise.all(vidEntries.map(e => decryptEntry(e)));
      } else {
        // 列表页仅先解密封面图（~1MB，瞬间出图）
        const coverEntry = manifest.files.find(f => f.path === manifest.work.cover) || manifest.files[0];
        if (coverEntry) await decryptEntry(coverEntry);
      }

      cachedWork = mapWorkUrls(manifest.work);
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
