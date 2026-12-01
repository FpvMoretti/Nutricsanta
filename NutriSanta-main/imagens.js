/**
 * imagens.js — Salva as fotos enviadas (alimentos e receitas) como ARQUIVOS
 * dentro de images/uploads/, em vez de guardá-las como texto gigante no
 * localStorage.
 *
 * Como funciona (resumo didático):
 *
 *  1. A foto escolhida é redimensionada (máx. 1200 px) e comprimida (JPEG).
 *  2. O arquivo é gravado em  images/uploads/<nome>.jpg  de um destes jeitos:
 *       a) PASTA CONECTADA (Chrome/Edge): o usuário clica uma vez em
 *          "Conectar pasta de imagens", escolhe a pasta do projeto, e a partir
 *          daí o sistema grava o arquivo direto em images/uploads/.
 *       b) DOWNLOAD (qualquer navegador): o arquivo é baixado e deve ser
 *          colocado manualmente em images/uploads/ antes do commit.
 *  3. No banco (produtos.json / receitas.json / submissões) fica só o
 *     CAMINHO, por exemplo "images/uploads/banana-lx3k9.jpg" — poucos bytes.
 *  4. Para a prévia funcionar mesmo antes do arquivo estar na pasta, guardamos
 *     um endereço temporário (blob:) durante a sessão.
 *
 * Fotos antigas (data:... ou http...) continuam funcionando normalmente.
 */
const NutriImages = (() => {
  const FOLDER = "images";
  const SUBFOLDER = "uploads";
  const MAX_SIZE = 1200; // lado maior, em pixels
  const QUALITY = 0.82; // qualidade do JPEG
  const FALLBACK = "images/sem-foto.svg";

  const DB_NAME = "nutrisanta-images";
  const STORE = "handles";

  /** caminho salvo -> endereço blob: (vale só enquanto a página está aberta) */
  const session = new Map();
  let dirHandle = null; // pasta images/uploads, quando conectada

  /* ---------- guarda a pasta escolhida (IndexedDB) ---------- */

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function idbGet(key) {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const request = db.transaction(STORE).objectStore(STORE).get(key);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
      });
    } catch (error) {
      return null;
    }
  }

  async function idbSet(key, value) {
    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (error) {
      /* sem IndexedDB: o usuário só precisará conectar de novo */
    }
  }

  /* ---------- pasta do projeto ---------- */

  function folderSupported() {
    return typeof window.showDirectoryPicker === "function";
  }

  /** Confere (e pede, se der) permissão de escrita na pasta. */
  async function hasPermission(handle, ask) {
    const options = { mode: "readwrite" };
    if ((await handle.queryPermission(options)) === "granted") return true;
    if (!ask) return false;
    return (await handle.requestPermission(options)) === "granted";
  }

  /** Reabre a pasta conectada em visitas anteriores (sem abrir janelas). */
  async function restore() {
    if (!folderSupported()) return false;

    const saved = await idbGet("uploads");
    if (!saved) return false;

    try {
      if (await hasPermission(saved, false)) {
        dirHandle = saved;
        return true;
      }
      dirHandle = null;
      return false;
    } catch (error) {
      return false;
    }
  }

  /** Pede ao usuário a pasta raiz do projeto (precisa de um clique). */
  async function connectFolder() {
    if (!folderSupported()) {
      throw new Error("unsupported");
    }

    const root = await window.showDirectoryPicker({ mode: "readwrite", id: "nutrisanta" });

    // Confere se é mesmo a pasta do projeto, para não gravar no lugar errado.
    try {
      await root.getFileHandle("index.html");
    } catch (error) {
      throw new Error("not-project");
    }

    const images = await root.getDirectoryHandle(FOLDER, { create: true });
    dirHandle = await images.getDirectoryHandle(SUBFOLDER, { create: true });
    await idbSet("uploads", dirHandle);

    return true;
  }

  function isConnected() {
    return Boolean(dirHandle);
  }

  /* ---------- tratamento da imagem ---------- */

  function slug(text) {
    return String(text || "foto")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\.[^.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "foto";
  }

  function loadBitmap(file) {
    if (typeof createImageBitmap === "function") {
      return createImageBitmap(file).catch(() => loadWithImage(file));
    }
    return loadWithImage(file);
  }

  function loadWithImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("invalid-image"));
      };
      img.src = url;
    });
  }

  /** Redimensiona e converte para JPEG. Devolve um Blob. */
  async function compress(file) {
    const bitmap = await loadBitmap(file);
    const width = bitmap.width || bitmap.naturalWidth;
    const height = bitmap.height || bitmap.naturalHeight;
    const scale = Math.min(1, MAX_SIZE / Math.max(width, height));

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));

    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff"; // fundo branco (PNG transparente vira JPEG)
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    if (bitmap.close) bitmap.close();

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("invalid-image"))),
        "image/jpeg",
        QUALITY
      );
    });
  }

  /* ---------- gravação ---------- */

  async function writeToFolder(fileName, blob) {
    if (!dirHandle) return false;

    try {
      // Se a permissão expirou, tenta pedir de novo (o upload é um gesto do usuário).
      if (!(await hasPermission(dirHandle, true))) return false;

      const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (error) {
      console.warn("Falha ao gravar na pasta do projeto:", error);
      return false;
    }
  }

  function downloadBlob(fileName, blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /**
   * Processa e salva a foto.
   * Retorna { path, url, mode }:
   *   path -> o que vai para o banco (ex.: "images/uploads/banana-lx3k9.jpg")
   *   url  -> endereço para mostrar a prévia agora
   *   mode -> "folder" (gravado na pasta) ou "download" (baixado)
   */
  async function save(file) {
    const blob = await compress(file);
    const fileName = `${slug(file.name)}-${Date.now().toString(36)}.jpg`;
    const path = `${FOLDER}/${SUBFOLDER}/${fileName}`;

    const url = URL.createObjectURL(blob);
    session.set(path, url);

    if (await writeToFolder(fileName, blob)) {
      return { path, url, mode: "folder" };
    }

    downloadBlob(fileName, blob);
    return { path, url, mode: "download" };
  }

  /** Endereço que o <img> deve usar para um caminho salvo no banco. */
  function url(path) {
    if (!path) return "";
    return session.get(path) || path;
  }


  /* ---------- tabela nutricional como imagem (PNG) ---------- */

  const TABLE_COLORS = {
    header: "#3f6b3a",
    headerText: "#ffffff",
    badge: "#dfe9d6",
    badgeText: "#2f4f2b",
    rowA: "#ffffff",
    rowB: "#f2f6ee",
    line: "#d5dfcc",
    label: "#3b4236",
    value: "#1f2a1c",
    footer: "#565b4e"
  };

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** Reduz a fonte até o texto caber na largura. */
  function fitText(ctx, text, maxWidth, size, weight, family) {
    let current = size;
    ctx.font = `${weight} ${current}px ${family}`;
    while (ctx.measureText(text).width > maxWidth && current > 14) {
      current -= 1;
      ctx.font = `${weight} ${current}px ${family}`;
    }
  }

  /** Carrega a foto para o desenho. Se não der (bloqueio/CORS), segue sem foto. */
  function loadPhoto(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      if (/^https?:/i.test(src)) img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), 4000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });
  }

  /**
   * Desenha a tabela nutricional de um alimento e devolve um Blob PNG.
   *   info = { title, category, portion, rows: [[rótulo, valor], ...],
   *            photo, footerLines: [texto, ...] }
   */
  async function nutritionTableBlob(info) {
    const FAMILY = '"Outfit", "Segoe UI", Arial, sans-serif';
    const SCALE = 2; // 2x = imagem nítida
    const W = 900;
    const PAD = 48;
    const ROW_H = 56;
    const rows = info.rows || [];
    const footerLines = (info.footerLines || []).filter(Boolean);

    try {
      await Promise.all([
        document.fonts.load(`700 40px ${FAMILY}`),
        document.fonts.load(`400 24px ${FAMILY}`)
      ]);
    } catch (error) {
      /* sem fontes web: usa as do sistema */
    }

    const photo = await loadPhoto(info.photo ? url(info.photo) : "");

    const HEADER_H = 190;
    const TABLE_TOP = HEADER_H + 40;
    const FOOTER_TOP = TABLE_TOP + 64 + rows.length * ROW_H + 28;
    const H = FOOTER_TOP + 34 + footerLines.length * 30 + 40;

    const canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;

    const ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = "middle";

    // fundo
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);

    // cabeçalho
    ctx.fillStyle = TABLE_COLORS.header;
    ctx.fillRect(0, 0, W, HEADER_H);

    const PHOTO = 120;
    const textMax = photo ? W - PAD * 2 - PHOTO - 24 : W - PAD * 2;

    // selo da categoria
    const category = info.category || "Alimento";
    ctx.font = `600 20px ${FAMILY}`;
    const badgeW = ctx.measureText(category).width + 36;
    ctx.fillStyle = TABLE_COLORS.badge;
    roundRectPath(ctx, PAD, 44, badgeW, 36, 18);
    ctx.fill();
    ctx.fillStyle = TABLE_COLORS.badgeText;
    ctx.textAlign = "left";
    ctx.fillText(category, PAD + 18, 63);

    // nome
    ctx.fillStyle = TABLE_COLORS.headerText;
    fitText(ctx, info.title || "Alimento", textMax, 48, 700, FAMILY);
    ctx.fillText(info.title || "Alimento", PAD, 112);

    ctx.font = `400 22px ${FAMILY}`;
    ctx.globalAlpha = 0.9;
    ctx.fillText("Tabela nutricional" + (info.portion ? ` · porção de ${info.portion}` : ""), PAD, 152);
    ctx.globalAlpha = 1;

    // foto
    if (photo) {
      const px = W - PAD - PHOTO;
      const py = (HEADER_H - PHOTO) / 2;
      ctx.save();
      roundRectPath(ctx, px, py, PHOTO, PHOTO, 20);
      ctx.clip();
      const iw = photo.naturalWidth || photo.width;
      const ih = photo.naturalHeight || photo.height;
      const cover = Math.max(PHOTO / iw, PHOTO / ih);
      const dw = iw * cover;
      const dh = ih * cover;
      ctx.drawImage(photo, px + (PHOTO - dw) / 2, py + (PHOTO - dh) / 2, dw, dh);
      ctx.restore();
    }

    // tabela
    const tableW = W - PAD * 2;
    ctx.fillStyle = TABLE_COLORS.value;
    ctx.font = `700 26px ${FAMILY}`;
    ctx.textAlign = "left";
    ctx.fillText("Informação nutricional", PAD, TABLE_TOP + 16);

    const rowsTop = TABLE_TOP + 48;
    ctx.save();
    roundRectPath(ctx, PAD, rowsTop, tableW, rows.length * ROW_H, 16);
    ctx.clip();
    rows.forEach(([label, value], index) => {
      const y = rowsTop + index * ROW_H;
      ctx.fillStyle = index % 2 ? TABLE_COLORS.rowB : TABLE_COLORS.rowA;
      ctx.fillRect(PAD, y, tableW, ROW_H);

      ctx.fillStyle = TABLE_COLORS.label;
      ctx.font = `500 24px ${FAMILY}`;
      ctx.textAlign = "left";
      ctx.fillText(label, PAD + 24, y + ROW_H / 2);

      ctx.fillStyle = TABLE_COLORS.value;
      ctx.font = `700 24px ${FAMILY}`;
      ctx.textAlign = "right";
      ctx.fillText(value || "—", PAD + tableW - 24, y + ROW_H / 2);
    });
    ctx.restore();

    ctx.strokeStyle = TABLE_COLORS.line;
    ctx.lineWidth = 2;
    roundRectPath(ctx, PAD, rowsTop, tableW, rows.length * ROW_H, 16);
    ctx.stroke();

    // rodapé
    ctx.textAlign = "left";
    ctx.fillStyle = TABLE_COLORS.footer;
    ctx.font = `400 20px ${FAMILY}`;
    footerLines.forEach((line, index) => {
      fitText(ctx, line, tableW, 20, 400, FAMILY);
      ctx.fillText(line, PAD, FOOTER_TOP + 8 + index * 30);
    });

    ctx.font = `600 20px ${FAMILY}`;
    ctx.fillStyle = TABLE_COLORS.header;
    ctx.fillText("NutriSanta", PAD, H - 32);

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("canvas-blocked"))),
        "image/png"
      );
    });
  }

  /** Gera a imagem da tabela e baixa o arquivo .png. */
  async function downloadNutritionTable(info) {
    let blob;

    try {
      blob = await nutritionTableBlob(info);
    } catch (error) {
      // Se a foto bloqueou o desenho (CORS), tenta de novo sem a foto.
      blob = await nutritionTableBlob({ ...info, photo: "" });
    }

    downloadBlob(`tabela-nutricional-${slug(info.title)}.png`, blob);
  }

  /* ---------- foto que não carrega -> imagem padrão ---------- */

  document.addEventListener(
    "error",
    (event) => {
      const img = event.target;
      if (!img || img.tagName !== "IMG" || img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = "1";
      img.src = FALLBACK;
    },
    true
  );

  return { save, url, connectFolder, restore, isConnected, folderSupported, downloadNutritionTable };
})();
