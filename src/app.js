(() => {
  "use strict";

  const T = window.__TAURI__;
  const win = T.window.getCurrentWindow();
  const invoke = T.core.invoke;
  const paraUrl = (p) => T.core.convertFileSrc(p);
  const $ = (s) => document.querySelector(s);

  const el = {
    barra: $("#barra"), viewer: $("#viewer"), img: $("#img"), toast: $("#toast"),
    thumbs: $("#thumbs"), zoom: $("#zoomlbl"), nome: $("#nome"), posicao: $("#posicao"),
    chip: $("#chip-nome"), slider: $("#z-slider"),
    iPos: $("#i-pos"), iNome: $("#i-nome"), iDim: $("#i-dim"), iTam: $("#i-tam"),
  };

  // barra de informações (esquerda do rodapé)
  function definirInfo({ pos = "", nome = "", dim = "", tam = "" } = {}) {
    el.iPos.textContent = pos;
    el.iNome.textContent = nome;
    el.iDim.textContent = dim;
    el.iTam.textContent = tam;
  }

  // ------------------------------------------------------------------- formatos
  // Abertos direto pelo WebView2
  const NATIVAS = ["jpg", "jpeg", "jfif", "jpe", "png", "apng", "bmp", "gif", "webp", "ico", "cur", "svg", "avif"];
  // Convertidos para PNG pelo Rust (TIFF, TGA, PSD, RAW...)
  const CONVERTIDAS = ["tif", "tiff", "tga", "pbm", "pgm", "ppm", "pnm", "pam", "qoi", "hdr", "dds", "psd",
    "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "dng", "orf", "rw2", "raf", "pef", "srw",
    "3fr", "erf", "kdc", "mrw", "rwl", "raw"];
  const EXTRAS = ["pdf", "heic", "heif"];
  const TODAS = [...NATIVAS, ...CONVERTIDAS, ...EXTRAS];

  const nomeDe = (p) => p.split(/[\\/]/).pop();
  const extDe = (p) => (nomeDe(p).split(".").pop() || "").toLowerCase();
  function tipoDe(p) {
    const e = extDe(p);
    if (e === "pdf") return "pdf";
    if (e === "heic" || e === "heif") return "heic";
    if (CONVERTIDAS.includes(e)) return "rust";
    return "nativo";
  }

  // itens da lista: cada arquivo, e cada página de PDF
  let arquivos = [];
  let idx = -1;
  let imersivo = false;
  let estavaMaximizada = false;
  let fichaCarga = 0;
  let geracao = 0;
  let acumulado = 0;
  let toastTimer = null;
  let ultimoNoCanto = 0;
  let timerBarra = null;

  const novoItem = (caminho, pagina = null) => ({
    caminho, tipo: tipoDe(caminho), pagina, total: null,
    chave: pagina ? `${caminho}#${pagina}` : caminho,
  });

  function rotulo(it) {
    let r = nomeDe(it.caminho);
    if (it.tipo === "pdf") r += `  —  pág. ${it.pagina}${it.total ? "/" + it.total : ""}`;
    return r;
  }

  // estado do zoom/arrasto
  const v = { fit: true, s: 1, x: 0, y: 0, nw: 0, nh: 0 };
  const ZMIN = 0.02, ZMAX = 32;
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
    el.zoom.textContent = Math.round(s * 100) + "%";
    el.slider.value = Math.round((Math.log(s / ZMIN) / Math.log(ZMAX / ZMIN)) * 1000);
    const arrasta = podeArrastar();
    el.viewer.classList.toggle("arrastavel", arrasta);
    el.viewer.classList.toggle("setas", !arrasta && arquivos.length > 1);
  }

  function zoomPor(fator, cx, cy, silencioso = false) {
    if (!v.nw) return;
    const { w, h, r } = tamViewer();
    const ax = (cx ?? r.left + w / 2) - (r.left + w / 2);
    const ay = (cy ?? r.top + h / 2) - (r.top + h / 2);
    const s0 = escala();
    const s1 = clamp(s0 * fator, ZMIN, ZMAX);
    const vx = (ax - v.x) / s0;
    const vy = (ay - v.y) / s0;
    v.fit = false;
    v.s = s1;
    v.x = ax - vx * s1;
    v.y = ay - vy * s1;
    render();
    if (!silencioso) aviso(Math.round(s1 * 100) + "%", 1100);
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

  function tamanhoLegivel(n) {
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return Math.round(n / 1024) + " KB";
    return (n / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
  }

  // ------------------------------------------------------------------ decodificadores
  const blobDe = (canvas, tipo = "image/png", q) =>
    new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Falha ao gerar imagem"))), tipo, q));

  const bytesPng = (buf) => new Blob([buf], { type: "image/png" });

  // PDF (pdf.js)
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  const pdfDocs = new Map();
  function abrirPdf(caminho) {
    if (!pdfDocs.has(caminho)) {
      const p = invoke("ler_arquivo", { caminho }).then((buf) =>
        pdfjsLib.getDocument({
          data: new Uint8Array(buf),
          cMapUrl: "vendor/cmaps/", cMapPacked: true,
          standardFontDataUrl: "vendor/standard_fonts/",
        }).promise);
      p.catch(() => pdfDocs.delete(caminho));
      pdfDocs.set(caminho, p);
      if (pdfDocs.size > 6) {
        const k = pdfDocs.keys().next().value;
        pdfDocs.get(k).then((d) => d.destroy()).catch(() => {});
        pdfDocs.delete(k);
      }
    }
    return pdfDocs.get(caminho);
  }

  async function renderizarPdf(caminho, pagina, ladoMax) {
    const pdf = await abrirPdf(caminho);
    const page = await pdf.getPage(pagina);
    const v1 = page.getViewport({ scale: 1 });
    const esc = Math.min(4, ladoMax / Math.max(v1.width, v1.height));
    const vp = page.getViewport({ scale: esc });
    const c = document.createElement("canvas");
    c.width = Math.ceil(vp.width);
    c.height = Math.ceil(vp.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp, background: "#ffffff" }).promise;
    return c;
  }

  // HEIC / HEIF (libheif em WebAssembly)
  let libheifP = null;
  const libheif = () => (libheifP ??= import("./vendor/libheif-esm.js").then((m) => m.default()));

  async function renderizarHeic(caminho) {
    const lib = await libheif();
    const buf = await invoke("ler_arquivo", { caminho });
    const imagens = new lib.HeifDecoder().decode(new Uint8Array(buf));
    if (!imagens || !imagens.length) throw new Error("Arquivo HEIC inválido");
    const im = imagens[0];
    const w = im.get_width(), h = im.get_height();
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    const dados = ctx.createImageData(w, h);
    await new Promise((res, rej) => im.display(dados, (d) => (d ? res() : rej(new Error("Falha ao decodificar HEIC")))));
    ctx.putImageData(dados, 0, 0);
    return c;
  }

  function reduzir(canvas, lado) {
    const k = Math.min(1, lado / Math.max(canvas.width, canvas.height));
    if (k >= 1) return canvas;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(canvas.width * k));
    c.height = Math.max(1, Math.round(canvas.height * k));
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, c.width, c.height);
    return c;
  }

  // ---------------------------------------------------------------------- imagens
  const cache = new Map(); // chave -> Promise<HTMLImageElement>

  async function criarImagem(it) {
    const im = new Image();
    if (it.tipo === "nativo") {
      im.src = paraUrl(it.caminho);
    } else {
      let blob;
      if (it.tipo === "rust") {
        blob = bytesPng(await invoke("converter_imagem", { caminho: it.caminho, maxLado: null }));
      } else if (it.tipo === "pdf") {
        blob = await blobDe(await renderizarPdf(it.caminho, it.pagina, 3200));
      } else {
        blob = await blobDe(await renderizarHeic(it.caminho));
      }
      im.src = URL.createObjectURL(blob);
      im._blob = true;
    }
    try { await im.decode(); } catch (e) { if (im._blob) URL.revokeObjectURL(im.src); throw new Error("Não foi possível abrir este arquivo"); }
    return im;
  }

  function obterImagem(it) {
    if (cache.has(it.chave)) {
      const p = cache.get(it.chave);
      cache.delete(it.chave); cache.set(it.chave, p); // mais recente
      return p;
    }
    const p = criarImagem(it);
    cache.set(it.chave, p);
    p.catch(() => cache.delete(it.chave));
    while (cache.size > 8) {
      const k = cache.keys().next().value;
      cache.get(k).then((im) => { if (im._blob) URL.revokeObjectURL(im.src); }).catch(() => {});
      cache.delete(k);
    }
    return p;
  }

  async function mostrar(i) {
    const n = arquivos.length;
    if (!n) return;
    idx = ((i % n) + n) % n;
    const it = arquivos[idx];
    const ficha = ++fichaCarga;

    marcarMiniatura();
    definirInfo({ pos: `${idx + 1} / ${n}`, nome: rotulo(it), dim: "carregando…" });

    let im;
    try {
      im = await obterImagem(it);
    } catch (e) {
      if (ficha !== fichaCarga) return;
      aviso("Não foi possível abrir este arquivo", 2600);
      definirInfo({ pos: `${idx + 1} / ${n}`, nome: rotulo(it), dim: "erro ao abrir" });
      return;
    }
    if (ficha !== fichaCarga) return;

    el.img.src = im.src;
    v.nw = im.naturalWidth || 1;
    v.nh = im.naturalHeight || 1;
    v.fit = true; v.x = v.y = 0;
    el.viewer.classList.add("tem-imagem");
    el.img.classList.remove("entra");
    void el.img.offsetWidth;
    el.img.classList.add("entra");
    render();

    const r = rotulo(it);
    el.nome.textContent = nomeDe(it.caminho);
    el.posicao.textContent = it.tipo === "pdf" ? `pág. ${it.pagina}${it.total ? "/" + it.total : ""}` : `${idx + 1}/${n}`;
    el.chip.classList.remove("vazio");
    document.title = nomeDe(it.caminho) + " — Visualizador Pro";
    invoke("tamanho_arquivo", { caminho: it.caminho }).then((b) => {
      if (ficha === fichaCarga) {
        const dim = it.tipo === "pdf" ? "PDF" : `${v.nw} × ${v.nh} px`;
        definirInfo({ pos: `${idx + 1} / ${arquivos.length}`, nome: r, dim, tam: tamanhoLegivel(b) });
      }
    });
    if (imersivo) aviso(`${r}   •   ${idx + 1} / ${arquivos.length}`, 1800);

    // pré-carrega os vizinhos (menos HEIC, que decodifica na thread principal)
    for (const d of [1, -1]) {
      const viz = arquivos[(idx + d + arquivos.length) % arquivos.length];
      if (viz && viz.tipo !== "heic") obterImagem(viz).catch(() => {});
    }
  }

  const passar = (d) => arquivos.length && mostrar(idx + d);

  // ------------------------------------------------------------------ miniaturas
  const urlsMiniaturas = [];
  const fila = [];
  let ativos = 0;

  const observador = new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      if (!e.isIntersecting) continue;
      observador.unobserve(e.target);
      fila.push(e.target);
    }
    processarFila();
  }, { root: el.thumbs, rootMargin: "0px 500px" });

  async function gerarMiniatura(it) {
    let blob;
    if (it.tipo === "rust") {
      blob = bytesPng(await invoke("converter_imagem", { caminho: it.caminho, maxLado: 360 }));
    } else if (it.tipo === "pdf") {
      blob = await blobDe(await renderizarPdf(it.caminho, it.pagina, 360), "image/jpeg", 0.85);
    } else {
      blob = await blobDe(reduzir(await renderizarHeic(it.caminho), 360), "image/jpeg", 0.85);
    }
    const url = URL.createObjectURL(blob);
    urlsMiniaturas.push(url);
    return url;
  }

  function processarFila() {
    while (ativos < 3 && fila.length) {
      const d = fila.shift();
      if (!d.isConnected) continue;
      ativos++;
      gerarMiniatura(d._item)
        .then((url) => { d._img.src = url; d.classList.remove("carregando"); })
        .catch(() => { d.classList.remove("carregando"); d.classList.add("erro"); })
        .finally(() => { ativos--; processarFila(); });
    }
  }

  function textoEtiqueta(it) {
    if (it.tipo === "nativo") return "";
    if (it.tipo === "pdf") return "PDF";
    if (it.tipo === "heic") return "HEIC";
    return extDe(it.caminho).toUpperCase();
  }

  function criarMiniatura(it) {
    const d = document.createElement("div");
    d.className = "thumb";
    d.title = rotulo(it);
    d._item = it;
    const im = document.createElement("img");
    im.decoding = "async";
    im.draggable = false;
    d._img = im;
    const cartao = document.createElement("div");
    cartao.className = "cartao";
    if (it.tipo === "nativo") {
      im.loading = "lazy";
      im.src = paraUrl(it.caminho);
    } else {
      d.classList.add("carregando");
      observador.observe(d);
    }
    cartao.append(im);
    d.append(cartao);
    const et = textoEtiqueta(it);
    if (et) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = it.tipo === "pdf" && it.pagina > 1 ? `PDF · ${it.pagina}` : et;
      cartao.append(tag);
    }
    const num = document.createElement("span");
    num.className = "num";
    cartao.append(num);
    const rot = document.createElement("div");
    rot.className = "rot";
    rot.textContent = it.tipo === "pdf" && it.pagina > 1 ? `${nomeDe(it.caminho)} · p.${it.pagina}` : nomeDe(it.caminho);
    d.append(rot);
    d.addEventListener("click", () => mostrar(arquivos.indexOf(it)));
    return d;
  }

  function numerar() {
    [...el.thumbs.children].forEach((d, i) => { d.querySelector(".num").textContent = i + 1; });
  }

  function marcarMiniatura() {
    el.thumbs.querySelectorAll(".thumb.sel").forEach((t) => t.classList.remove("sel"));
    const t = el.thumbs.children[idx];
    if (t) {
      t.classList.add("sel");
      t.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }
  }

  function montarMiniaturas() {
    observador.disconnect();
    fila.length = 0;
    el.thumbs.textContent = "";
    urlsMiniaturas.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const frag = document.createDocumentFragment();
    arquivos.forEach((it) => frag.appendChild(criarMiniatura(it)));
    el.thumbs.appendChild(frag);
    numerar();
  }

  // PDFs: cada página vira um item da lista
  async function expandirPdfs(minhaGeracao) {
    const pdfs = arquivos.filter((it) => it.tipo === "pdf" && it.pagina === 1);
    let proximo = 0;
    const trabalhador = async () => {
      while (proximo < pdfs.length) {
        const primeiro = pdfs[proximo++];
        try {
          const doc = await abrirPdf(primeiro.caminho);
          if (minhaGeracao !== geracao) return;
          const total = doc.numPages;
          primeiro.total = total;
          const pos = arquivos.indexOf(primeiro);
          if (pos < 0) continue;
          const atual = arquivos[idx];
          const novos = [];
          for (let p = 2; p <= total; p++) { const it = novoItem(primeiro.caminho, p); it.total = total; novos.push(it); }
          arquivos.splice(pos + 1, 0, ...novos);
          const ref = el.thumbs.children[pos];
          const frag = document.createDocumentFragment();
          novos.forEach((it) => frag.appendChild(criarMiniatura(it)));
          if (ref) ref.after(frag); else el.thumbs.appendChild(frag);
          if (ref) ref.title = rotulo(primeiro);
          idx = arquivos.indexOf(atual);
          numerar();
          if (arquivos[idx] === primeiro) {
            el.posicao.textContent = `pág. 1/${total}`;
            el.iNome.textContent = rotulo(primeiro);
          }
          if (arquivos[idx]) el.iPos.textContent = `${idx + 1} / ${arquivos.length}`;
          el.viewer.classList.toggle("setas", arquivos.length > 1 && !podeArrastar());
        } catch (e) { /* PDF protegido ou inválido: fica só a primeira página com erro */ }
      }
    };
    await Promise.all([trabalhador(), trabalhador()]);
  }

  async function abrirCaminho(caminho) {
    try {
      const r = await invoke("listar_imagens", { caminho });
      if (!r.arquivos.length) {
        aviso("Nenhuma imagem encontrada nessa pasta", 2400);
        return;
      }
      const minhaGeracao = ++geracao;
      arquivos = r.arquivos.map((p) => novoItem(p, extDe(p) === "pdf" ? 1 : null));
      cache.forEach((p) => p.then((im) => { if (im._blob) URL.revokeObjectURL(im.src); }).catch(() => {}));
      cache.clear();
      montarMiniaturas();
      el.viewer.classList.add("tem-imagem");
      await mostrar(r.indice);
      expandirPdfs(minhaGeracao);
    } catch (e) {
      aviso(String(e), 2600);
    }
  }

  async function abrirArquivo() {
    const sel = await T.dialog.open({
      multiple: false,
      filters: [
        { name: "Imagens e PDF", extensions: TODAS },
        { name: "Todos os arquivos", extensions: ["*"] },
      ],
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
    const noCanto = e.clientY < 56;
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
  $("#v-abrir").onclick = abrirArquivo;
  $("#v-pasta").onclick = abrirPasta;
  $("#z-ajustar").onclick = ajustar;
  $("#z-menos").onclick = () => zoomPor(1 / 1.25, undefined, undefined, true);
  $("#z-mais").onclick = () => zoomPor(1.25, undefined, undefined, true);
  el.zoom.onclick = tamanhoReal;
  el.slider.addEventListener("input", () => {
    if (!v.nw) return;
    const alvo = ZMIN * Math.pow(ZMAX / ZMIN, el.slider.value / 1000);
    zoomPor(alvo / escala(), undefined, undefined, true);
  });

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
