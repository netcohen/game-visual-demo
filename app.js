// Player quarters display: the room with one style per furniture slot.
// Hover over a piece shows a hand; a click opens the other styles of that piece.
// Everything comes from catalog.json (built by tools/build_catalog.py).
(() => {
  "use strict";

  const canvas = document.getElementById("room");
  const ctx = canvas.getContext("2d");
  const loading = document.getElementById("loading");
  const caption = document.getElementById("caption");
  const menu = document.getElementById("menu");
  const menuTitle = document.getElementById("menu-title");
  const menuBody = document.getElementById("menu-body");
  const scroller = document.getElementById("scroller");
  const portrait = window.matchMedia("(orientation: portrait) and (max-width: 900px)");

  const ALPHA_HIT = 40; // a pixel counts as part of a piece above this opacity

  let catalog, room, W, H;
  const current = {};      // category id -> style id
  const styleCache = {};   // "cat/style" -> Promise<{layer, shadow, light, alpha}>
  let hovered = null;      // category id under the mouse
  let menuCat = null;

  const loadImage = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("missing " + src));
    img.src = src;
  });

  const styleOf = (cat, id) => cat.styles.find((s) => s.id === id);
  const label = (s) => s.lookName ? `${s.modelName} · ${s.lookName}` : s.modelName;

  function loadStyle(cat, style) {
    const key = cat.id + "/" + style.id;
    if (!styleCache[key]) {
      styleCache[key] = Promise.all([
        loadImage(style.layer),
        loadImage(style.shadow),
        style.light ? loadImage(style.light) : null,
      ]).then(([layer, shadow, light]) => {
        // keep the layer's alpha for hit testing
        const off = document.createElement("canvas");
        off.width = W; off.height = H;
        const octx = off.getContext("2d", { willReadFrequently: true });
        octx.drawImage(layer, 0, 0);
        const rgba = octx.getImageData(0, 0, W, H).data;
        const alpha = new Uint8Array(W * H);
        for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
        return { layer, shadow, light, alpha };
      });
    }
    return styleCache[key];
  }

  // categories in draw order (later = on top)
  const cats = () => catalog.categories;

  async function draw() {
    const parts = await Promise.all(cats().map((c) => loadStyle(c, styleOf(c, current[c.id]))));
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(room, 0, 0);
    const floor = (c) => !!c.floor;
    const layer = (c, i) => {
      if (c.id === hovered) {
        ctx.save();
        ctx.shadowColor = "rgba(255, 214, 140, 0.95)";
        ctx.shadowBlur = 14;
        ctx.drawImage(parts[i].layer, 0, 0);
        ctx.restore();
      }
      ctx.drawImage(parts[i].layer, 0, 0);
    };
    // floor pieces (rugs) first: shadow, piece, its own light (so furniture standing on it covers the glow)
    cats().forEach((c, i) => {
      if (!floor(c)) return;
      ctx.drawImage(parts[i].shadow, 0, 0);
      layer(c, i);
      if (parts[i].light) {
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(parts[i].light, 0, 0);
        ctx.globalCompositeOperation = "source-over";
      }
    });
    // then the other shadows, then the other pieces, then their lights
    cats().forEach((c, i) => { if (!floor(c)) ctx.drawImage(parts[i].shadow, 0, 0); });
    cats().forEach((c, i) => { if (!floor(c)) layer(c, i); });
    ctx.globalCompositeOperation = "lighter";
    cats().forEach((c, i) => { if (!floor(c) && parts[i].light) ctx.drawImage(parts[i].light, 0, 0); });
    ctx.globalCompositeOperation = "source-over";
    loading.hidden = true;
    updateCaption();
  }

  function updateCaption() {
    caption.innerHTML = cats()
      .map((c) => `${c.name}: <b>${label(styleOf(c, current[c.id]))}</b>`)
      .join(" &nbsp;·&nbsp; ");
  }

  async function hitTest(evt) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((evt.clientX - r.left) * W / r.width);
    const y = Math.floor((evt.clientY - r.top) * H / r.height);
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    const list = cats();
    for (let i = list.length - 1; i >= 0; i--) { // topmost first
      const c = list[i];
      const p = await loadStyle(c, styleOf(c, current[c.id]));
      if (p.alpha[y * W + x] > ALPHA_HIT) return c.id;
    }
    return null;
  }

  // ---- hash: #desks=basic&beds=tier3_captain-F, so a reviewer can send a link to what they saw
  function readHash() {
    const params = new URLSearchParams(location.hash.slice(1));
    for (const c of cats()) {
      const v = params.get(c.id);
      current[c.id] = v && styleOf(c, v) ? v : c.default;
    }
  }
  function writeHash() {
    const params = new URLSearchParams();
    for (const c of cats()) if (current[c.id] !== c.default) params.set(c.id, current[c.id]);
    const h = params.toString();
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }

  // ---- menu
  function openMenu(catId, evt) {
    const c = cats().find((x) => x.id === catId);
    menuCat = catId;
    menuTitle.textContent = `${c.name}: ` + (c.styles.length === 1 ? "סגנון אחד" : `${c.styles.length} סגנונות`);
    menuBody.innerHTML = "";
    const groups = [];
    for (const s of c.styles) {
      const key = s.tier + "/" + s.model;
      let g = groups.find((x) => x.key === key);
      if (!g) groups.push(g = { key, s, items: [] });
      g.items.push(s);
    }
    for (const g of groups) {
      const sec = document.createElement("section");
      sec.className = "group";
      const h = document.createElement("h3");
      h.innerHTML = `<span>${g.s.modelName}</span>` + (g.s.tierName ? ` · ${g.s.tierName}` : "");
      sec.appendChild(h);
      const grid = document.createElement("div");
      grid.className = "grid";
      for (const s of g.items) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "style" + (s.id === current[catId] ? " current" : "");
        b.dataset.id = s.id;
        b.title = label(s);
        b.innerHTML = `<img src="${s.thumb}" alt="" loading="lazy"><span>${s.lookName || s.modelName}</span>`;
        b.addEventListener("click", () => choose(catId, s.id));
        grid.appendChild(b);
      }
      sec.appendChild(grid);
      menuBody.appendChild(sec);
    }
    menu.hidden = false;
    document.body.classList.add("sheet-open");
    placeMenu(evt);
    const b = styleOf(c, current[catId]).bbox;
    requestAnimationFrame(() => centreOn(b[0], b[2], false));
    menuBody.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  }

  function placeMenu(evt) {
    if (portrait.matches) return; // bottom sheet, placed by CSS
    const m = menu.getBoundingClientRect();
    const pad = 16;
    // open at the far side of the screen from the piece, so the piece stays in view
    let left = evt.clientX > window.innerWidth / 2 ? pad : window.innerWidth - m.width - pad;
    let top = (window.innerHeight - m.height) / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - m.width - pad));
    top = Math.max(pad, Math.min(top, window.innerHeight - m.height - pad));
    menu.style.left = left + "px";
    menu.style.top = top + "px";
  }

  // portrait: scroll sideways so the given room x range is centred
  function centreOn(x0, x1, smooth) {
    if (!portrait.matches) return;
    const scale = canvas.clientWidth / W;
    const target = ((x0 + x1) / 2) * scale - scroller.clientWidth / 2;
    scroller.scrollTo({ left: target, behavior: smooth ? "smooth" : "auto" });
  }
  function centreOnFurniture(smooth) {
    const boxes = cats().map((c) => styleOf(c, current[c.id]).bbox);
    centreOn(Math.min(...boxes.map((b) => b[0])), Math.max(...boxes.map((b) => b[2])), smooth);
  }

  function closeMenu() {
    menu.hidden = true;
    menuCat = null;
    if (document.body.classList.contains("sheet-open")) {
      document.body.classList.remove("sheet-open");
      requestAnimationFrame(() => centreOnFurniture(false));
    }
  }

  async function choose(catId, styleId) {
    current[catId] = styleId;
    menuBody.querySelectorAll(".style").forEach((b) => b.classList.toggle("current", b.dataset.id === styleId));
    writeHash();
    await draw();
    const b = styleOf(cats().find((c) => c.id === catId), styleId).bbox;
    centreOn(b[0], b[2], true);
  }

  // ---- events
  let hoverSeq = 0;
  canvas.addEventListener("mousemove", async (evt) => {
    const seq = ++hoverSeq;
    const hit = await hitTest(evt);
    if (seq !== hoverSeq) return;
    canvas.classList.toggle("hot", !!hit);
    if (hit !== hovered) { hovered = hit; draw(); }
  });
  canvas.addEventListener("mouseleave", () => {
    hoverSeq++;
    canvas.classList.remove("hot");
    if (hovered) { hovered = null; draw(); }
  });
  canvas.addEventListener("click", async (evt) => {
    const hit = await hitTest(evt);
    if (hit) openMenu(hit, evt); else closeMenu();
  });
  document.getElementById("menu-close").addEventListener("click", closeMenu);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
  document.addEventListener("mousedown", (e) => {
    if (!menu.hidden && !menu.contains(e.target) && e.target !== canvas) closeMenu();
  });
  window.addEventListener("hashchange", () => { readHash(); draw(); });

  // ---- start
  (async () => {
    try {
      catalog = await (await fetch("catalog.json", { cache: "no-cache" })).json();
      W = catalog.width; H = catalog.height;
      canvas.width = W; canvas.height = H;
      room = await loadImage(catalog.room);
      readHash();
      await draw();
      centreOnFurniture(false);
      portrait.addEventListener("change", () => centreOnFurniture(false));
      // warm the cache for the rest in the background, so switching feels instant
      for (const c of cats()) for (const s of c.styles) await loadStyle(c, s).catch(() => {});
    } catch (e) {
      loading.textContent = "שגיאה בטעינה: " + e.message;
      console.error(e);
    }
  })();
})();
