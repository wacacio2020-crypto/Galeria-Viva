(() => {
  "use strict";

  const T = window.__TAURI__;
  const win = T.window.getCurrentWindow();
  const invoke = T.core.invoke;
  const paraUrl = (p) => T.core.convertFileSrc(p);
  const $ = (s) => document.querySelector(s);

  const el = {
    barra: $("#barra"), viewer: $("#viewer"), img: $("#img"), toast: $("#toast"),
    thumbs: $("#thumbs"), info: $("#info"), zoom: $("#zoomlbl"), nome: $("#nome"),
  };

  const EXTENSOES = ["jpg", "jpeg", "jfif", "png", "bmp", "gif", "webp", "ico", "svg"];

  let arquivos = [];
  let idx = -1;
  let imersivo = false;
  let estavaMaximizada = false;
  let fichaCarga = 0;
  let acumulado = 0;
  let toastTimer = null;
  let ultimoNoCanto = 0;
  let timerBarra = null;

  // estado do zoom/arrasto
  const v = { fit: true, s: 1, x: 0, y: 0, nw: 0, nh: 0 };
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  // ------------------------------------------------------------------ zoom / render
  function tamViewer() {
    const r = el.viewer.getBoundingClientRect();
    return { w: r.width, h: r.height, r };
  }

  function escalaAjuste() {
    const { w, h } = tamViewer();
    const margem = imersivo ? 0 : 36;
    return clamp(Math.min((w - margem) / v.nw, (h - margem) / v.nh), 0.01, 2);
  }

  const escala = () => (v.fit ? escalaAjuste() : v.s);

  function podeArrastar() {
    if (!v.nw) return false;
    const { w, h } = tamViewer();
    const s = escala();
    return v.nw * s > w + 1 || v.nh * s > h + 1;
  }

  function limitar() {
    const { w, h } = tamViewer();
    const s = escala();
    const lx = Math.max(0, (v.nw * s - w) / 2);
    const ly = Math.max(0, (v.nh * s - h) / 2);
    v.x = clamp(v.x, -lx, lx);
    v.y = clamp(v.y, -ly, ly);
  }

  function render() {
    if (!v.nw) { el.zoom.textContent = ""; return; }
    if (v.fit) { v.x = 0; v.y = 0; }
    limitar();
    const s = escala();
    el.img.style.width = v.nw * s + "px";
    el.img.style.height = v.nh * s + "px";
    el.img.style.transform = `translate(-50%, -50%) translate(${v.x}px, ${v.y}px)`;
    el.img.style.imageRendering = s >= 4 ? "pixelated" : "auto";
    el.zoom.textContent = Math.round(s * 100) + " %";
    const arrasta = podeArrastar();
    el.viewer.classList.toggle("arrastavel", arrasta);
    el.viewer.classList.toggle("setas", !arrasta && arquivos.length > 1);
  }

  function zoomPor(fator, cx, cy) {
    if (!v.nw) return;
    const { w, h, r } = tamViewer();
    const ax = (cx ?? r.left + w / 2) - (r.left + w / 2);
    const ay = (cy ?? r.top + h / 2) - (r.top + h / 2);
    const s0 = escala();
    const s1 = clamp(s0 * fator, 0.02, 32);
    const vx = (ax - v.x) / s0;
    const vy = (ay - v.y) / s0;
    v.fit = false;
    v.s = s1;
    v.x = ax - vx * s1;
    v.y = ay - vy * s1;
    render();
    aviso(Math.round(s1 * 100) + " %", 1100);
  }

  function ajustar() {
    v.fit = true; v.x = v.y = 0;
    render();
  }

  function tamanhoReal() {
    if (!v.nw) return;
    zoomPor(1 / escala());
  }

  function aviso(texto, ms = 1600) {
    el.toast.textContent = texto;
    el.toast.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("on"), ms);
  }

  // ---------------------------------------------------------------------- imagens
  const nomeDe = (p) => p.split(/[\\/]/).pop();

  function tamanhoLegivel(n) {
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return Math.round(n / 1024) + " KB";
    return (n / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
  }

  const cache = new Map();
  function precarregar(caminho) {
    if (cache.has(caminho)) return cache.get(caminho);
    const im = new Image();
    im.src = paraUrl(caminho);
    const p = im.decode().then(() => im).catch(() => null);
    cache.set(caminho, p);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
    return p;
  }

  async function mostrar(i) {
    const n = arquivos.length;
    if (!n) return;
    idx = ((i % n) + n) % n;
    const caminho = arquivos[idx];
    const ficha = ++fichaCarga;

    document.querySelectorAll(".thumb.sel").forEach((t) => t.classList.remove("sel"));
    const t = el.thumbs.children[idx];
    if (t) {
      t.classList.add("sel");
      t.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }
    el.info.textContent = `${idx + 1} de ${n}   •   ${nomeDe(caminho)}   •   carregando…`;

    const im = await precarregar(caminho);
    if (ficha !== fichaCarga) return;
    if (!im) {
      cache.delete(caminho);
      aviso("Não foi possível abrir esta imagem", 2400);
      el.info.textContent = `${idx + 1} de ${n}   •   ${nomeDe(caminho)}   •   erro ao abrir`;
      return;
    }

    el.img.src = im.src;
    v.nw = im.naturalWidth || 1;
    v.nh = im.naturalHeight || 1;
    v.fit = true; v.x = v.y = 0;
    el.viewer.classList.add("tem-imagem");
    el.img.classList.remove("entra");
    void el.img.offsetWidth;
    el.img.classList.add("entra");
    render();

    const nome = nomeDe(caminho);
    el.nome.textContent = nome;
    document.title = nome + " — Visualizador Pro";
    invoke("tamanho_arquivo", { caminho }).then((b) => {
      if (ficha === fichaCarga) {
        el.info.textContent = `${idx + 1} de ${n}   •   ${nome}   •   ${v.nw} × ${v.nh} px   •   ${tamanhoLegivel(b)}`;
      }
    });
    if (imersivo) aviso(`${nome}   •   ${idx + 1} / ${n}`, 1800);

    precarregar(arquivos[(idx + 1) % n]);
    precarregar(arquivos[(idx - 1 + n) % n]);
  }

  const passar = (d) => arquivos.length && mostrar(idx + d);

  function montarMiniaturas() {
    el.thumbs.textContent = "";
    const frag = document.createDocumentFragment();
    arquivos.forEach((caminho, i) => {
      const d = document.createElement("div");
      d.className = "thumb";
      d.title = nomeDe(caminho);
      const im = document.createElement("img");
      im.loading = "lazy";
      im.decoding = "async";
      im.draggable = false;
      im.src = paraUrl(caminho);
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = i + 1;
      d.append(im, num);
      d.addEventListener("click", () => mostrar(i));
      frag.appendChild(d);
    });
    el.thumbs.appendChild(frag);
  }

  async function abrirCaminho(caminho) {
    try {
      const r = await invoke("listar_imagens", { caminho });
      if (!r.arquivos.length) {
        aviso("Nenhuma imagem encontrada nessa pasta", 2400);
        return;
      }
      arquivos = r.arquivos;
      cache.clear();
      montarMiniaturas();
      el.viewer.classList.add("tem-imagem");
      await mostrar(r.indice);
    } catch (e) {
      aviso(String(e), 2600);
    }
  }

  async function abrirArquivo() {
    const sel = await T.dialog.open({
      multiple: false,
      filters: [{ name: "Imagens", extensions: EXTENSOES }],
    });
    if (sel) abrirCaminho(sel);
  }

  async function abrirPasta() {
    const sel = await T.dialog.open({ directory: true, multiple: false });
    if (sel) abrirCaminho(sel);
  }

  // ---------------------------------------------------------- janela / tela cheia
  async function entrarImersivo() {
    if (imersivo) return;
    estavaMaximizada = await win.isMaximized();
    imersivo = true;
    document.body.classList.add("imersivo");
    await win.setFullscreen(true);
    render();
    aviso("Duplo clique ou Esc para sair  •  mova o mouse para a parte de cima para os menus", 3200);
  }

  async function sairImersivo() {
    if (!imersivo) return;
    imersivo = false;
    el.barra.classList.remove("mostrar");
    document.body.classList.remove("imersivo");
    await win.setFullscreen(false);
    if (estavaMaximizada) await win.maximize();
    render();
  }

  const alternarImersivo = () => (imersivo ? sairImersivo() : entrarImersivo());

  async function maximizar() {
    if (imersivo) await sairImersivo();
    win.maximize();
  }

  async function restaurar() {
    if (imersivo) { estavaMaximizada = false; await sairImersivo(); }
    else await win.unmaximize();
  }

  // parte superior (qualquer lugar): os menus voltam
  function checarCanto(e) {
    if (!imersivo) return;
    const noCanto = e.clientY < 56; // qualquer ponto da parte superior
    const naBarra = e.clientY < 54 + 10;
    if (el.barra.classList.contains("mostrar")) {
      if (naBarra) ultimoNoCanto = performance.now();
    } else if (noCanto) {
      ultimoNoCanto = performance.now();
      el.barra.classList.add("mostrar");
      clearInterval(timerBarra);
      timerBarra = setInterval(() => {
        if (performance.now() - ultimoNoCanto > 900) {
          el.barra.classList.remove("mostrar");
          clearInterval(timerBarra);
        }
      }, 150);
    }
  }
  document.addEventListener("mousemove", checarCanto);

  // ------------------------------------------------------------------------ eventos
  $("#w-min").onclick = () => win.minimize();
  $("#w-rest").onclick = restaurar;
  $("#w-full").onclick = alternarImersivo;
  $("#w-max").onclick = maximizar;
  $("#w-fechar").onclick = () => win.close();
  $("#b-abrir").onclick = abrirArquivo;
  $("#b-pasta").onclick = abrirPasta;
  $("#b-ajustar").onclick = ajustar;
  $("#b-real").onclick = tamanhoReal;
  $("#seta-ant").onclick = (e) => { e.stopPropagation(); passar(-1); };
  $("#seta-prox").onclick = (e) => { e.stopPropagation(); passar(1); };
  $("#seta-ant").ondblclick = $("#seta-prox").ondblclick = (e) => e.stopPropagation();
  $("#vazio").onclick = abrirArquivo;

  el.viewer.addEventListener("dblclick", (e) => {
    if (!v.nw || e.target.closest(".seta")) return;
    alternarImersivo();
  });

  // roda do mouse: avança / volta (Ctrl + roda = zoom)
  function aoRolar(e) {
    e.preventDefault();
    if (e.ctrlKey && v.nw && e.currentTarget === el.viewer) {
      zoomPor(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX, e.clientY);
      return;
    }
    acumulado += e.deltaY;
    if (Math.abs(acumulado) >= 60) {
      passar(acumulado > 0 ? 1 : -1);
      acumulado = 0;
    }
  }
  el.viewer.addEventListener("wheel", aoRolar, { passive: false });
  $("#painel").addEventListener("wheel", aoRolar, { passive: false });

  // arrastar para mover a imagem ampliada
  let arrasto = null;
  el.viewer.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !podeArrastar() || e.target.closest(".seta")) return;
    arrasto = { px: e.clientX, py: e.clientY, x: v.x, y: v.y };
    el.viewer.setPointerCapture(e.pointerId);
    el.viewer.classList.add("arrastando");
  });
  el.viewer.addEventListener("pointermove", (e) => {
    if (!arrasto) return;
    v.x = arrasto.x + e.clientX - arrasto.px;
    v.y = arrasto.y + e.clientY - arrasto.py;
    render();
  });
  const fimArrasto = () => { arrasto = null; el.viewer.classList.remove("arrastando"); };
  el.viewer.addEventListener("pointerup", fimArrasto);
  el.viewer.addEventListener("pointercancel", fimArrasto);

  window.addEventListener("resize", render);
  document.addEventListener("contextmenu", (e) => e.preventDefault());

  document.addEventListener("keydown", (e) => {
    const k = e.key;
    if (e.ctrlKey && k.toLowerCase() === "o") { e.preventDefault(); e.shiftKey ? abrirPasta() : abrirArquivo(); return; }
    if (e.ctrlKey || e.altKey) return;
    switch (k) {
      case "ArrowRight": case "ArrowDown": case " ": case "PageDown": e.preventDefault(); passar(1); break;
      case "ArrowLeft": case "ArrowUp": case "Backspace": case "PageUp": e.preventDefault(); passar(-1); break;
      case "Home": mostrar(0); break;
      case "End": mostrar(arquivos.length - 1); break;
      case "F11": case "Enter": e.preventDefault(); alternarImersivo(); break;
      case "Escape": sairImersivo(); break;
      case "+": case "=": zoomPor(1.25); break;
      case "-": zoomPor(1 / 1.25); break;
      case "0": ajustar(); break;
      case "1": tamanhoReal(); break;
    }
  });

  // arrastar e soltar arquivo/pasta na janela
  T.event.listen("tauri://drag-enter", () => document.body.classList.add("arrastando-arquivo"));
  T.event.listen("tauri://drag-leave", () => document.body.classList.remove("arrastando-arquivo"));
  T.event.listen("tauri://drag-drop", (e) => {
    document.body.classList.remove("arrastando-arquivo");
    const p = e.payload && e.payload.paths && e.payload.paths[0];
    if (p) abrirCaminho(p);
  });

  // "Abrir com..." do Windows
  invoke("caminho_inicial").then((p) => { if (p) abrirCaminho(p); });
})();
