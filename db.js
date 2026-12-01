/**
 * db.js — "Banco de dados" do NutriSanta em formato JSON.
 *
 * Como funciona (resumo didático):
 *
 *  1. Os dados INICIAIS ficam em arquivos .json dentro da pasta /data
 *     (produtos.json, receitas.json, submissoes.json, historico.json).
 *     Eles vão para o GitHub junto com o projeto.
 *
 *  2. Quando alguém usa o sistema, as alterações são gravadas no
 *     localStorage do navegador (um "banco" que fica no computador de quem
 *     está usando). Isso é necessário porque o JavaScript que roda no
 *     navegador NÃO pode gravar direto em arquivos do projeto.
 *
 *  3. Não existe exportação pela tela. Para publicar, edita-se os arquivos
 *     da pasta /data diretamente (commit no GitHub).
 *
 *  4. A página pública (cliente.html) lê SOMENTE os arquivos /data, ou seja,
 *     o cliente só vê o que foi publicado (combina com a regra RN05).
 */
const NutriDB = (() => {
  // Se você mudar a estrutura dos JSONs, aumente este número:
  // todo mundo volta a carregar os arquivos de /data.
  const VERSION = "8";
  const PREFIX = "nutrisanta:";

  // nome interno no código  ->  nome do arquivo em /data
  const COLLECTIONS = {
    products: "produtos",
    recipes: "receitas",
    submissions: "submissoes",
    history: "historico"
  };

  /** Lê um arquivo JSON da pasta /data. */
  async function loadFile(fileName) {
    const response = await fetch(`data/${fileName}.json`, { cache: "no-store" });

    if (!response.ok) {
      throw new Error(`Não foi possível ler data/${fileName}.json`);
    }

    return response.json();
  }

  /** Lê TODAS as coleções direto dos arquivos. */
  async function loadAllFromFiles() {
    const result = {};

    for (const [name, fileName] of Object.entries(COLLECTIONS)) {
      try {
        result[name] = await loadFile(fileName);
      } catch (error) {
        console.warn(error.message);
        result[name] = [];
      }
    }

    return result;
  }

  /** Lê uma coleção do localStorage (ou null se ainda não existir). */
  function readLocal(name) {
    try {
      const text = localStorage.getItem(PREFIX + name);
      return text ? JSON.parse(text) : null;
    } catch (error) {
      return null;
    }
  }

  /** Grava uma coleção no localStorage. Retorna true/false. */
  function writeLocal(name, data) {
    try {
      localStorage.setItem(PREFIX + name, JSON.stringify(data));
      return true;
    } catch (error) {
      // Acontece, por exemplo, quando passa do limite (~5 MB) por causa de fotos.
      console.warn("Falha ao salvar no localStorage:", error);
      return false;
    }
  }

  /**
   * Inicializa o banco.
   * - readOnly = true  -> só lê os arquivos (usado na página pública).
   * - readOnly = false -> usa o localStorage; se estiver vazio, copia os arquivos.
   */
  async function init({ readOnly = false } = {}) {
    if (readOnly) {
      return loadAllFromFiles();
    }

    let versionOk = false;

    try {
      versionOk = localStorage.getItem(PREFIX + "version") === VERSION;
    } catch (error) {
      versionOk = false;
    }

    const local = {};
    let complete = versionOk;

    for (const name of Object.keys(COLLECTIONS)) {
      local[name] = readLocal(name);
      if (!Array.isArray(local[name])) complete = false;
    }

    if (complete) return local;

    // Primeira visita (ou versão nova): copia os arquivos para o localStorage.
    const fromFiles = await loadAllFromFiles();
    saveAll(fromFiles);

    try {
      localStorage.setItem(PREFIX + "version", VERSION);
    } catch (error) {
      /* sem localStorage: o sistema funciona, mas sem persistir */
    }

    return fromFiles;
  }

  /** Salva todas as coleções. Retorna false se alguma falhar. */
  function saveAll(data) {
    let ok = true;

    for (const name of Object.keys(COLLECTIONS)) {
      if (Array.isArray(data[name]) && !writeLocal(name, data[name])) {
        ok = false;
      }
    }

    return ok;
  }

  /** Apaga as alterações locais e volta aos dados dos arquivos /data. */
  async function reset() {
    try {
      Object.keys(COLLECTIONS).forEach((name) => localStorage.removeItem(PREFIX + name));
      localStorage.removeItem(PREFIX + "version");
    } catch (error) {
      /* ignora */
    }

    return init();
  }

  return { init, saveAll, reset };
})();
