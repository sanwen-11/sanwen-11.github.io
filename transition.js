/**
 * 三文一蓝文 · SEVEN ELEVEN (711)
 * 全站双向无痕过场引擎（离场扫幕 + 新页首帧零闪烁揭幕 + bfcache 后退保护）
 * 须放置于各页面 <head> 中同步加载，确保首帧渲染前即严丝合缝盖住同色幕布。
 */
(function () {
  const KEY = "se711_page_tr";
  const EASE = "cubic-bezier(0.76, 0, 0.24, 1)";

  // 注入全站统一过场样式与原生 View Transitions 支持
  const style = document.createElement("style");
  style.id = "se711TrStyle";
  style.textContent = `
    @view-transition { navigation: auto; }
    #se711Curtain {
      position: fixed;
      inset: 0;
      z-index: 99999;
      pointer-events: none;
      transform: translate3d(0, 100%, 0);
      will-change: transform;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    #se711Curtain .tr-edge {
      position: absolute;
      left: 0; right: 0;
      height: 4px;
      top: 0;
      background: linear-gradient(90deg, #022CFD 0%, #FF4F12 55%, #FC2B17 100%);
    }
    #se711Curtain.dir-down .tr-edge {
      top: auto;
      bottom: 0;
    }
    #se711Curtain .tr-mark {
      width: 44px;
      height: auto;
      opacity: 0;
      transform: scale(0.92);
      transition: opacity 0.22s ease, transform 0.35s ${EASE};
    }
    #se711Curtain.show-mark .tr-mark {
      opacity: 0.92;
      transform: scale(1);
    }
    html.tr-entering body {
      animation: se711PageIn 0.62s cubic-bezier(0.16, 1, 0.3, 1) both;
    }
    @keyframes se711PageIn {
      from { opacity: 0.72; transform: translate3d(0, 14px, 0); }
      to   { opacity: 1;    transform: translate3d(0, 0, 0); }
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  function readPayload() {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || Date.now() - (obj.ts || 0) > 4500) {
        sessionStorage.removeItem(KEY);
        return null;
      }
      return obj;
    } catch (_) {
      return null;
    }
  }

  function clearPayload() {
    try { sessionStorage.removeItem(KEY); } catch (_) {}
  }

  function pickTheme(targetHref) {
    const h = String(targetHref || "").toLowerCase();
    if (h.includes("profile.html")) {
      return { bg: "#FF4F12", dir: "up", edge: "#FFFFFF", mark: true };
    }
    if (h.includes("works.html")) {
      return { bg: "#022CFD", dir: "up", edge: "#FF4F12", mark: true };
    }
    if (h.includes("works-index.html")) {
      // 从单项目返回目录用深暗曜色；从互动页进入目录用克莱因蓝
      const fromWork = window.location.pathname.toLowerCase().includes("work.html");
      return fromWork
        ? { bg: "#08080A", dir: "down", edge: "linear-gradient(90deg,#022CFD,#FF4F12)", mark: false }
        : { bg: "#022CFD", dir: "up",   edge: "#FF4F12", mark: true };
    }
    if (h.includes("work.html")) {
      return { bg: "#08080A", dir: "up", edge: "linear-gradient(90deg,#FF4F12,#022CFD,#FC2B17)", mark: true };
    }
    if (h.includes("cover.html") || h.includes("index.html") || /\/#choose$/.test(h) || /\/$/.test(h)) {
      return { bg: "#08080A", dir: "down", edge: "linear-gradient(90deg,#FC2B17,#FF4F12,#022CFD)", mark: false };
    }
    return { bg: "#08080A", dir: "up", edge: "#FF4F12", mark: false };
  }

  let curtainEl = null;
  function ensureCurtain(bg, edge, dir) {
    if (!curtainEl) {
      curtainEl = document.getElementById("se711Curtain");
    }
    if (!curtainEl) {
      curtainEl = document.createElement("div");
      curtainEl.id = "se711Curtain";
      curtainEl.innerHTML = `<span class="tr-edge"></span><img class="tr-mark" src="assets/logo_711.png" alt="" />`;
      (document.body || document.documentElement).appendChild(curtainEl);
    }
    curtainEl.style.background = bg || "#08080A";
    const edgeEl = curtainEl.querySelector(".tr-edge");
    if (edgeEl && edge) edgeEl.style.background = edge;
    curtainEl.classList.toggle("dir-down", dir === "down");
    return curtainEl;
  }

  // ==================== 1. 新页首帧同步盖幕 + 就绪后丝滑揭幕 ====================
  const incoming = readPayload();
  if (incoming) {
    clearPayload();
    const c = ensureCurtain(incoming.bg, incoming.edge, incoming.dir);
    c.style.transition = "none";
    c.style.transform = "translate3d(0, 0, 0)";
    if (incoming.mark) c.classList.add("show-mark");

    const revealOut = () => {
      document.documentElement.classList.add("tr-entering");
      // 挪入 body 确保层级稳定
      if (document.body && c.parentNode !== document.body) {
        document.body.appendChild(c);
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          c.classList.remove("show-mark");
          c.style.transition = `transform 0.56s ${EASE}`;
          c.style.transform = incoming.dir === "down"
            ? "translate3d(0, 100%, 0)"
            : "translate3d(0, -100%, 0)";
          setTimeout(() => {
            document.documentElement.classList.remove("tr-entering");
          }, 640);
        });
      });
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => setTimeout(revealOut, 55), { once: true });
    } else {
      setTimeout(revealOut, 55);
    }
  }

  // ==================== 2. 统一离场推幕跳转方法 ====================
  let busy = false;
  function go(url, customOpts) {
    if (!url || busy) return;
    busy = true;
    const theme = Object.assign(pickTheme(url), customOpts || {});
    const c = ensureCurtain(theme.bg, theme.edge, theme.dir);
    if (document.body && c.parentNode !== document.body) {
      document.body.appendChild(c);
    }
    c.style.pointerEvents = "auto";
    c.style.transition = "none";
    c.style.transform = theme.dir === "down"
      ? "translate3d(0, -100%, 0)"
      : "translate3d(0, 100%, 0)";

    try {
      sessionStorage.setItem(KEY, JSON.stringify({
        bg: theme.bg,
        edge: theme.edge,
        dir: theme.dir,
        mark: !!theme.mark,
        ts: Date.now()
      }));
    } catch (_) {}

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        c.style.transition = `transform 0.42s ${EASE}`;
        c.style.transform = "translate3d(0, 0, 0)";
        if (theme.mark) setTimeout(() => c.classList.add("show-mark"), 120);
      });
    });

    setTimeout(() => {
      window.location.href = url;
    }, 430);
  }

  // ==================== 3. 拦截全站内部链接点击 ====================
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    if (a.target === "_blank" || a.hasAttribute("download") || a.dataset.noTransition === "1") return;
    const rawHref = a.getAttribute("href");
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref.startsWith("javascript:")) return;

    let dest;
    try { dest = new URL(rawHref, window.location.href); } catch (_) { return; }
    if (dest.origin !== window.location.origin) return;
    // 同页仅改 hash 的不触发整页幕布
    if (dest.pathname === window.location.pathname && dest.search === window.location.search) return;

    e.preventDefault();
    go(dest.href);
  });

  // ==================== 4. 浏览器前进/后退 bfcache 防卡幕保护 ====================
  window.addEventListener("pageshow", (e) => {
    busy = false;
    if (e.persisted && curtainEl) {
      curtainEl.style.pointerEvents = "none";
      curtainEl.style.transition = `transform 0.42s ${EASE}`;
      curtainEl.style.transform = "translate3d(0, -100%, 0)";
    }
  });

  window.SE711_TRANSITION = { go, pickTheme };
})();
