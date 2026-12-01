const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

const roleLabels = {
  student: "Aluno",
  teacher: "Professor",
  sonda: "Responsável Sonda"
};

const viewTitles = {
  dashboardView: "Dashboard",
  productFormView: "Novo Produto",
  recipeFormView: "Nova Receita",
  reviewView: "Revisão",
  recipeCatalogView: "Catálogo de Receitas",
  traceabilityView: "Rastreabilidade"
};

const state = {
  role: "student",
  selectedLoginRole: "student",
  clientProductId: null,
  clientTab: "info",
  clientCategory: "Frutas",
  clientReturnTarget: "login",
  traceabilityMode: "add",
  editingSubmissionId: null,

  // Preenchidos a partir do banco JSON (db.js) quando a página abre
  products: [],
  recipes: [],
  submissions: [],
  history: []
};

document.addEventListener("DOMContentLoaded", initNutriSanta);

/* =========================
   BANCO DE DADOS (JSON)
========================= */

/** Copia os dados que vieram do banco para o state da tela. */
function applyDatabase(data) {
  state.products = data.products || [];
  state.recipes = data.recipes || [];
  state.submissions = data.submissions || [];
  state.history = data.history || [];
}

/** Grava o state atual no banco. Deve ser chamada depois de toda alteração. */
function persist() {
  const saved = NutriDB.saveAll({
    products: state.products,
    recipes: state.recipes,
    submissions: state.submissions,
    history: state.history
  });

  if (!saved) {
    showToast("Não foi possível salvar: o armazenamento do navegador está cheio (fotos grandes?).");
  }
}

/** Registra no histórico quem fez o quê (regras RN04 e RN07 da documentação). */
function logHistory(action, targetType, title, details = "") {
  state.history.unshift({
    id: Date.now(),
    action,
    targetType,
    title,
    details,
    author: authorName(),
    date: new Date().toISOString()
  });
}

function bindDatabaseTools() {
  const resetButton = $("#resetDbButton");

  if (resetButton) {
    resetButton.addEventListener("click", async () => {
      const confirmed = window.confirm(
        "Isso apaga as alterações feitas neste navegador e volta aos dados dos arquivos da pasta data. Continuar?"
      );

      if (!confirmed) return;

      applyDatabase(await NutriDB.reset());
      renderAll();
      showToast("Banco restaurado para os dados originais.");
    });
  }
}

async function initNutriSanta() {
  // A página pública só lê os arquivos /data (conteúdo publicado).
  // A área interna usa o banco no navegador, que começa copiando esses arquivos.
  applyDatabase(await NutriDB.init({ readOnly: isClientPublicPage() }));

  bindDatabaseTools();
  bindImageFolderButton();
  bindLogin();
  bindNavigation();
  bindForms();
  bindClientTabs();
  bindClientCategoryTabs();
  bindModal();
  bindFilters();
  bindTraceability();
  bindImageInputs(document);

  if (isClientPublicPage()) {
    initClientPublicPage();
    return;
  }

  showScreen("loginView");
  renderAll();
}

function isClientPublicPage() {
  const pageType = document.body ? document.body.dataset.page : "";
  const path = window.location.pathname.toLowerCase();

  return pageType === "client" || path.includes("cliente.html");
}

function initClientPublicPage() {
  renderAll();

  const params = new URLSearchParams(window.location.search);
  const productId = Number(params.get("produto") || params.get("product") || params.get("id"));
  const category = normalizeClientCategory(params.get("categoria") || params.get("category"));

  state.clientReturnTarget = "public";

  if (category) {
    state.clientCategory = category;
  }

  if (productId && getProduct(productId)) {
    openClientView(productId, "public");
    return;
  }

  openClientList("public");
}

function normalizeClientCategory(category) {
  if (!category) return "";

  const normalized = category
    .toString()
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (["fruta", "frutas"].includes(normalized)) return "Frutas";
  if (["raiz", "raizes", "raízes"].includes(normalized)) return "Raízes";
  if (["hortalica", "hortalicas", "hortaliças"].includes(normalized)) return "Hortaliças";

  return "";
}

function normalizeClientReturnTarget(returnTarget) {
  if (returnTarget === "app") return "app";
  if (returnTarget === "public") return "public";

  return "login";
}

function bindLogin() {
  $$("[data-login-role]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedLoginRole = button.dataset.loginRole;

      $$("[data-login-role]").forEach((item) => {
        item.classList.remove("selected");
      });

      button.classList.add("selected");
    });
  });

  const loginForm = $("#loginForm");

  if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const error = $("#loginError");
      const user = await authenticate($("#loginEmail").value, $("#loginPassword").value);

      if (!user) {
        if (error) error.textContent = "E-mail ou senha incorretos.";
        return;
      }

      if (error) error.textContent = "";
      $("#loginPassword").value = "";
      login(user.role, user);
    });
  }

  const openClientFromLogin = $("#openClientFromLogin");

  if (openClientFromLogin) {
    openClientFromLogin.addEventListener("click", () => openClientList("login"));
  }
}

function login(role, user) {
  state.role = role;
  state.userName = user ? user.name : "";

  showScreen("appView");
  applyRBAC();
  updateUserBadge();

  if (isAdmin()) {
    const waiting = state.submissions.filter((item) => item.status === "Pendente de Aprovação").length;
    if (waiting) showToast(`Você tem ${waiting} envio(s) aguardando revisão.`);
    showView("reviewView");
  } else {
    showView("dashboardView");
  }

  renderAll();
  showToast(`Login realizado como ${roleLabels[role]}.`);
}

function logout() {
  state.userName = "";
  state.role = "student";
  state.selectedLoginRole = "student";

  showScreen("loginView");
  showToast("Sessão encerrada.");
}

function showScreen(screenId) {
  $$(".screen").forEach((screen) => {
    screen.classList.remove("active");
  });

  const screen = $(`#${screenId}`);

  if (screen) {
    screen.classList.add("active");
  }
}

function isStudent() {
  return state.role === "student";
}

function isAdmin() {
  return state.role === "teacher" || state.role === "sonda";
}

function isSonda() {
  return state.role === "sonda";
}

function applyRBAC() {
  $$("[data-only='student']").forEach((element) => {
    element.classList.toggle("hidden", !isStudent());
  });

  $$("[data-only='admin']").forEach((element) => {
    element.classList.toggle("hidden", !isAdmin());
  });

  $$("[data-only='sonda']").forEach((element) => {
    element.classList.toggle("hidden", !isSonda());
  });
}

function updateUserBadge() {
  const label = roleLabels[state.role] || "Aluno";

  if ($("#sidebarAvatar")) $("#sidebarAvatar").textContent = label.charAt(0);
  if ($("#sidebarUserName")) $("#sidebarUserName").textContent = state.userName || label;
  if ($("#sidebarUserRole")) $("#sidebarUserRole").textContent = label;
}

function bindNavigation() {
  $$("[data-route]").forEach((button) => {
    button.addEventListener("click", () => {
      showView(button.dataset.route);
    });
  });

  $$("[data-back-dashboard]").forEach((button) => {
    button.addEventListener("click", () => {
      showView("dashboardView");
    });
  });

  const logoutButton = $("#logoutButton");
  if (logoutButton) logoutButton.addEventListener("click", logout);

  const openQrDemo = $("#openQrDemo");
  if (openQrDemo) openQrDemo.addEventListener("click", () => openClientList("app"));

  const backToAppFromClient = $("#backToAppFromClient");

  if (backToAppFromClient) {
    backToAppFromClient.addEventListener("click", () => {
      if (state.clientReturnTarget === "app") {
        showScreen("appView");
        showView("dashboardView");
        return;
      }

      if (state.clientReturnTarget === "public") {
        openClientList("public");
        return;
      }

      showScreen("loginView");
    });
  }

  const backToClientList = $("#backToClientList");
  if (backToClientList) {
    backToClientList.addEventListener("click", () => openClientList(state.clientReturnTarget));
  }
}

function showView(viewId) {
  if (["productFormView", "recipeFormView"].includes(viewId) && !isStudent()) {
    showToast("Apenas alunos podem cadastrar produtos e receitas.");
    return;
  }

  if (viewId === "reviewView" && !isAdmin()) {
    showToast("Apenas Professor e Responsável Sonda podem revisar conteúdos.");
    return;
  }

  if (viewId === "traceabilityView" && !isSonda()) {
    showToast("Apenas o Responsável Sonda acessa a rastreabilidade.");
    return;
  }

  $$(".view").forEach((view) => {
    view.classList.remove("active");
  });

  const target = $(`#${viewId}`);

  if (target) {
    target.classList.add("active");
  }

  $$("[data-route]").forEach((button) => {
    button.classList.toggle("active", button.dataset.route === viewId);
  });

  if ($("#topbarTitle")) {
    $("#topbarTitle").textContent = viewTitles[viewId] || "Painel";
  }

  if (viewId === "dashboardView") renderDashboard();
  if (viewId === "recipeFormView") renderRecipeFoodOptions();
  if (viewId === "reviewView") renderReviewList();
  if (viewId === "recipeCatalogView") renderRecipeCatalog();
  if (viewId === "traceabilityView") renderTraceabilityView();
}

function bindFilters() {
  const searchInput = $("#searchInput");
  if (searchInput) searchInput.addEventListener("input", renderDashboard);

  const categoryFilter = $("#categoryFilter");
  if (categoryFilter) categoryFilter.addEventListener("change", renderDashboard);

  const globalSearch = $("#globalSearch");

  if (globalSearch) {
    globalSearch.addEventListener("input", (event) => {
      if ($("#searchInput")) $("#searchInput").value = event.target.value;

      showView("dashboardView");
      renderDashboard();
    });
  }

  const recipeCatalogFilter = $("#recipeCatalogFilter");

  if (recipeCatalogFilter) {
    recipeCatalogFilter.addEventListener("change", renderRecipeCatalog);
  }
}

function renderAll() {
  renderReturned();
  renderHistory();
  renderDashboard();
  renderReviewList();
  renderRecipeFoodOptions();
  renderRecipeCatalogFilter();
  renderRecipeCatalog();
  renderTraceabilityView();
}

function renderDashboard() {
  const pending = state.submissions.filter((item) => item.status === "Pendente de Aprovação");
  const completedTraceability = state.products.filter((product) => hasTraceability(product));

  if ($("#approvedCount")) $("#approvedCount").textContent = state.products.length;
  if ($("#pendingCount")) $("#pendingCount").textContent = pending.length;
  if ($("#recipeCount")) $("#recipeCount").textContent = state.recipes.length;
  if ($("#traceabilityCount")) $("#traceabilityCount").textContent = completedTraceability.length;
  if ($("#pendingNavBadge")) $("#pendingNavBadge").textContent = pending.length;

  renderItemsGrid();
}

function renderItemsGrid() {
  const grid = $("#itemsGrid");

  if (!grid) return;

  const search = $("#searchInput") ? $("#searchInput").value.trim().toLowerCase() : "";
  const category = $("#categoryFilter") ? $("#categoryFilter").value : "all";

  let products = [...state.products];

  if (search) {
    products = products.filter((item) => {
      return [item.name, item.category, item.description]
        .join(" ")
        .toLowerCase()
        .includes(search);
    });
  }

  if (category !== "all") {
    products = products.filter((item) => item.category === category);
  }

  if (!products.length) {
    grid.innerHTML = `
      <div class="empty-state">
        Nenhum alimento encontrado com os filtros selecionados.
      </div>
    `;
    return;
  }

  grid.innerHTML = products.map((product) => `
    <article class="item-card ${originClass(product)}">
      ${renderProductMedia(product, "item-photo")}

      <div class="item-body">
        <span class="badge">${escapeHTML(product.category || "Categoria")}</span>
        <h3>${escapeHTML(product.name || "Alimento sem nome")}</h3>
        <p>${escapeHTML(product.description || "Descrição ainda não informada.")}</p>

        <div class="nutrition-row">
          ${nutritionChip("Calorias", product.calories)}
          ${nutritionChip("Proteínas", product.protein)}
          ${nutritionChip("Carboidratos", product.carbs)}
          ${nutritionChip("Fibras", product.fiber)}
        </div>
      </div>

      <div class="item-actions">
        <button class="btn btn-secondary btn-sm" type="button" data-open-client="${product.id}">
          <svg><use href="#i-qr"></use></svg>
          Ver QR
        </button>

        <button class="btn btn-secondary btn-sm" type="button" data-download-table="${product.id}">
          <svg><use href="#i-image"></use></svg>
          Baixar tabela
        </button>
      </div>
    </article>
  `).join("");

  $$("[data-open-client]").forEach((button) => {
    button.addEventListener("click", () => {
      openClientView(Number(button.dataset.openClient), "app");
    });
  });

  $$("[data-download-table]").forEach((button) => {
    button.addEventListener("click", () => {
      downloadProductTable(getProduct(Number(button.dataset.downloadTable)));
    });
  });
}

function nutritionChip(label, value) {
  return `
    <div class="nutrition-chip">
      <strong>${escapeHTML(value || "—")}</strong>
      <span>${escapeHTML(label)}</span>
    </div>
  `;
}

function renderProductMedia(product, className = "item-photo") {
  if (product.photo) {
    return `
      <img
        class="${className}"
        src="${escapeAttr(NutriImages.url(product.photo))}"
        alt="Foto de ${escapeAttr(product.name || "alimento")}"
      />
    `;
  }

  return `
    <div class="product-placeholder ${className}">
      <svg><use href="#i-image"></use></svg>
    </div>
  `;
}

function bindForms() {
  const productForm = $("#productForm");

  if (productForm) {
    productForm.addEventListener("submit", (event) => {
      event.preventDefault();

      const payload = readForm(event.currentTarget);

      createSubmission("product", payload.name || "Produto sem título", payload);

      event.currentTarget.reset();
      clearFormImages(event.currentTarget);

      showView("dashboardView");
      showToast("Produto enviado para revisão.");
    });

    productForm.addEventListener("reset", (event) => {
      const form = event.currentTarget;
      window.setTimeout(() => clearFormImages(form), 0);
    });
  }

  const recipeForm = $("#recipeForm");

  if (recipeForm) {
    recipeForm.addEventListener("submit", (event) => {
      event.preventDefault();

      const payload = readForm(event.currentTarget);
      payload.foodId = Number(payload.foodId) || "";

      createSubmission("recipe", payload.title || "Receita sem título", payload);

      event.currentTarget.reset();
      clearFormImages(event.currentTarget);

      showView("dashboardView");
      showToast("Receita enviada para revisão.");
    });

    recipeForm.addEventListener("reset", (event) => {
      const form = event.currentTarget;
      window.setTimeout(() => clearFormImages(form), 0);
    });
  }
}

function readForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function createSubmission(type, title, payload) {
  state.submissions.unshift({
    id: Date.now(),
    type,
    status: "Pendente de Aprovação",
    author: authorName(),
    createdAt: getToday(),
    title,
    payload
  });

  logHistory("Envio criado", type === "product" ? "Produto" : "Receita", title);
  persist();

  renderAll();
}

function bindImageInputs(scope = document) {
  $$("[data-image-input]", scope).forEach((input) => {
    input.addEventListener("change", handleImageInput);
  });
}

async function handleImageInput(event) {
  const input = event.currentTarget;
  const file = input.files && input.files[0];

  const targetId = input.dataset.target;
  const previewId = input.dataset.preview;

  const hiddenInput = targetId ? $(`#${targetId}`) : null;
  const preview = previewId ? $(`#${previewId}`) : null;

  if (!file) return;

  try {
    // Salva a foto como arquivo em images/uploads/ e guarda só o caminho no banco.
    const saved = await NutriImages.save(file);

    if (hiddenInput) {
      hiddenInput.value = saved.path;
    }

    if (preview) {
      preview.innerHTML = `
        <img src="${escapeAttr(saved.url)}" alt="Prévia da imagem selecionada" />
      `;

      preview.classList.remove("hidden");
    }

    showToast(
      saved.mode === "folder"
        ? "Foto salva em images/uploads/."
        : "Foto baixada: coloque o arquivo na pasta images/uploads/ do projeto antes do commit."
    );
  } catch (error) {
    console.warn(error);
    input.value = "";
    showToast("Não foi possível processar essa imagem. Tente outro arquivo.");
  }
}

function bindImageFolderButton() {
  const button = $("#connectImagesButton");

  if (!button) return;

  const label = $("span", button);

  const refresh = () => {
    if (!NutriImages.folderSupported()) {
      button.title = "Seu navegador não permite gravar na pasta: as fotos serão baixadas.";
      if (label) label.textContent = "Fotos: modo download";
      return;
    }

    const connected = NutriImages.isConnected();
    button.classList.toggle("active", connected);
    if (label) label.textContent = connected ? "Pasta de imagens conectada" : "Conectar pasta de imagens";
  };

  button.addEventListener("click", async () => {
    if (!NutriImages.folderSupported()) {
      showToast("Use Chrome ou Edge para gravar direto na pasta. Neste navegador, as fotos serão baixadas.");
      return;
    }

    try {
      await NutriImages.connectFolder();
      showToast("Pasta conectada. As próximas fotos serão salvas em images/uploads/.");
    } catch (error) {
      if (error && error.name === "AbortError") return;
      showToast(
        error && error.message === "not-project"
          ? "Escolha a pasta raiz do projeto (a que contém o index.html)."
          : "Não foi possível conectar a pasta."
      );
    }

    refresh();
  });

  NutriImages.restore().then(refresh);
  refresh();
}

function clearFormImages(form) {
  $$("input[type='hidden'][name='photo']", form).forEach((input) => {
    input.value = "";
  });

  $$(".image-preview", form).forEach((preview) => {
    preview.innerHTML = "";
    preview.classList.add("hidden");
  });
}

function renderRecipeFoodOptions() {
  const select = $("#recipeFoodSelect");

  if (!select) return;

  const current = select.value;

  select.innerHTML = `
    <option value="">Selecione um alimento aprovado</option>
    ${state.products.map((item) => `
      <option value="${item.id}">${escapeHTML(item.name)}</option>
    `).join("")}
  `;

  select.value = current;
}

function renderReviewList() {
  const list = $("#reviewList");

  if (!list) return;

  const pending = state.submissions.filter((item) => item.status === "Pendente de Aprovação");

  if ($("#pendingNavBadge")) $("#pendingNavBadge").textContent = pending.length;

  if (!pending.length) {
    list.innerHTML = `
      <div class="empty-state">
        Não há conteúdos pendentes no momento.
      </div>
    `;
    return;
  }

  list.innerHTML = pending.map((submission) => {
    const flags = getSubmissionFlags(submission);
    const typeLabel = submission.type === "product" ? "Produto" : "Receita";

    return `
      <article class="review-card">
        <div class="review-body">
          <div class="item-meta">
            <span class="badge pending">Pendente</span>
            <span class="badge">${typeLabel}</span>
          </div>

          <h3>${escapeHTML(submission.title)}</h3>
          <p>Enviado por ${escapeHTML(submission.author)} em ${escapeHTML(submission.createdAt)}.</p>

          ${flags.length ? renderFlagList(flags) : ""}
        </div>

        <div class="review-actions">
          <button class="btn btn-ghost btn-sm" type="button" data-view-submission="${submission.id}">
            Ver detalhes
          </button>

          <button class="btn btn-secondary btn-sm" type="button" data-edit-submission="${submission.id}">
            <svg><use href="#i-edit"></use></svg>
            Editar
          </button>

          <button class="btn btn-primary btn-sm" type="button" data-approve-submission="${submission.id}">
            <svg><use href="#i-check"></use></svg>
            Aprovar
          </button>

          <button class="btn btn-warning btn-sm" type="button" data-return-submission="${submission.id}">
            Devolver
          </button>
        </div>
      </article>
    `;
  }).join("");

  $$("[data-edit-submission]").forEach((button) => {
    button.addEventListener("click", () => {
      openEditModal(Number(button.dataset.editSubmission));
    });
  });

  $$("[data-view-submission]").forEach((button) => {
    button.addEventListener("click", () => openViewModal(Number(button.dataset.viewSubmission)));
  });

  $$("[data-return-submission]").forEach((button) => {
    button.addEventListener("click", () => returnSubmission(Number(button.dataset.returnSubmission)));
  });

  $$("[data-approve-submission]").forEach((button) => {
    button.addEventListener("click", () => {
      approveSubmission(Number(button.dataset.approveSubmission));
    });
  });
}

function getSubmissionFlags(submission) {
  if (submission.type !== "recipe") return [];

  const text = `${submission.payload.ingredients || ""} ${submission.payload.preparation || ""}`.toLowerCase();
  const flags = [];

  if (/\bqnd\b/.test(text)) flags.push("Abreviação informal: qnd");
  if (/\bate\b/.test(text)) flags.push("Possível ausência de acento: até");
  if (/batata doce/.test(text)) flags.push("Padronizar grafia: batata-doce");

  if (text.length > 0 && !/[.!?]$/.test(text.trim())) {
    flags.push("Texto pode precisar de pontuação final");
  }

  return flags;
}

function renderFlagList(flags) {
  return `
    <div class="flag-list">
      ${flags.map((flag) => `
        <span class="badge flag">${escapeHTML(flag)}</span>
      `).join("")}
    </div>

    <div class="flag-note">
      As flags aparecem apenas na revisão e simulam alertas de ortografia/padronização.
    </div>
  `;
}

function openEditModal(id) {
  const submission = state.submissions.find((item) => item.id === id);

  if (!submission) return;

  state.editingSubmissionId = id;

  if ($("#editModalTitle")) {
    $("#editModalTitle").textContent = submission.type === "product"
      ? "Editar produto"
      : "Editar receita";
  }

  const editForm = $("#editForm");

  if (!editForm) return;

  editForm.innerHTML = submission.type === "product"
    ? productEditForm(submission.payload)
    : recipeEditForm(submission.payload, getSubmissionFlags(submission));

  editForm.onsubmit = (event) => {
    event.preventDefault();
    saveModalEdition();
  };

  bindImageInputs(editForm);

  const modal = $("#editModal");

  if (modal) {
    modal.classList.remove("hidden");
  }
}

function productEditForm(data) {
  return `
    <div class="panel-form">
      <div class="form-section">
        <span>01</span>
        <h3>Informações gerais</h3>
      </div>

      <div class="form-grid two">
        ${inputField("Nome do alimento", "name", data.name, "Ex: Batata-doce roxa")}
        ${selectField("Categoria", "category", data.category, ["", "Frutas", "Raízes", "Hortaliças"])}
        ${selectField("Origem visual", "origin", data.origin, ["", "tree", "earth", "leaf"], {
          tree: "Árvore",
          earth: "Terra / raiz",
          leaf: "Folhagem"
        })}
        ${inputField("Peso médio", "weight", data.weight, "Ex: 100g")}
        ${fileField("Foto do alimento", "photo", data.photo, "editProductPhotoData", "editProductPhotoPreview")}
        ${textareaField("Descrição", "description", data.description, "Descrição do alimento", "span-2")}
        ${textareaField("Fonte dos dados nutricionais", "source", data.source, "Ex: TACO, 4ª edição", "span-2")}
        ${textareaField("Alérgenos / avisos", "allergens", data.allergens, "Ex: Não contém alérgenos conhecidos", "span-2")}
      </div>

      <div class="form-section">
        <span>02</span>
        <h3>Tabela nutricional básica</h3>
      </div>

      <div class="form-grid three">
        ${inputField("Valor energético", "calories", data.calories, "Ex: 86 kcal")}
        ${inputField("Carboidratos", "carbs", data.carbs, "Ex: 20,1g")}
        ${inputField("Proteínas", "protein", data.protein, "Ex: 1,6g")}
        ${inputField("Gorduras", "fat", data.fat, "Ex: 0,1g")}
        ${inputField("Fibras", "fiber", data.fiber, "Ex: 3,0g")}
        ${inputField("Potássio", "potassium", data.potassium, "Ex: 337mg")}
        ${inputField("Ferro", "iron", data.iron, "Ex: 0,6mg")}
        ${inputField("Água", "water", data.water, "Ex: 77%")}
        ${inputField("Sódio", "sodium", data.sodium, "Ex: 55mg")}
        ${inputField("Vitamina A", "vitaminA", data.vitaminA, "Ex: 709mcg")}
        ${inputField("Vitamina C", "vitaminC", data.vitaminC, "Ex: 2,4mg")}
      </div>

      <div class="form-actions">
        <button type="button" class="btn btn-secondary" data-close-modal>
          Cancelar
        </button>

        <button type="submit" class="btn btn-primary">
          Salvar alterações
        </button>
      </div>
    </div>
  `;
}

function recipeEditForm(data, flags) {
  return `
    <div class="panel-form">
      <div class="form-section">
        <span>01</span>
        <h3>Dados da receita</h3>
      </div>

      ${flags.length ? renderFlagList(flags) : ""}

      <div class="form-grid two">
        ${inputField("Título", "title", data.title, "Ex: Purê assado de batata-doce")}
        ${foodSelectField(data.foodId)}
        ${selectField("Dificuldade", "difficulty", data.difficulty, ["", "Fácil", "Médio", "Difícil"])}
        ${selectField("Tempo", "prepTime", data.prepTime, ["", "10 min", "20 min", "30 min", "1 hora ou mais"])}
        ${selectField("Porções", "portions", data.portions, ["", "10", "15", "20 ou mais"])}
        ${fileField("Foto da receita", "photo", data.photo, "editRecipePhotoData", "editRecipePhotoPreview", "")}
        ${textareaField("Ingredientes", "ingredients", data.ingredients, "Liste os ingredientes", "span-2")}
        ${textareaField("Modo de preparo", "preparation", data.preparation, "Descreva o preparo", "span-2")}
        ${textareaField("Alérgenos / avisos", "allergens", data.allergens, "Ex: Contém ovos e glúten", "span-2")}
      </div>

      <div class="form-actions">
        <button type="button" class="btn btn-secondary" data-close-modal>
          Cancelar
        </button>

        <button type="submit" class="btn btn-primary">
          Salvar alterações
        </button>
      </div>
    </div>
  `;
}

function inputField(label, name, value = "", placeholder = "", type = "text", extraClass = "") {
  return `
    <label class="field ${extraClass}">
      <span>${escapeHTML(label)}</span>

      <input
        name="${escapeAttr(name)}"
        type="${escapeAttr(type)}"
        value="${escapeAttr(value || "")}"
        placeholder="${escapeAttr(placeholder)}"
      />
    </label>
  `;
}

function textareaField(label, name, value = "", placeholder = "", extraClass = "") {
  return `
    <label class="field ${extraClass}">
      <span>${escapeHTML(label)}</span>

      <textarea
        name="${escapeAttr(name)}"
        placeholder="${escapeAttr(placeholder)}"
      >${escapeHTML(value || "")}</textarea>
    </label>
  `;
}

function selectField(label, name, value = "", options = [], labels = {}) {
  return `
    <label class="field">
      <span>${escapeHTML(label)}</span>

      <select name="${escapeAttr(name)}">
        ${options.map((option) => {
          const text = option === "" ? "Selecione" : (labels[option] || option);

          return `
            <option value="${escapeAttr(option)}" ${String(value) === String(option) ? "selected" : ""}>
              ${escapeHTML(text)}
            </option>
          `;
        }).join("")}
      </select>
    </label>
  `;
}

function fileField(label, name, value, targetId, previewId, extraClass = "span-2") {
  return `
    <div class="field ${extraClass} file-field">
      <span>${escapeHTML(label)}</span>

      <label class="file-upload compact-upload">
        <input
          type="file"
          accept="image/*"
          data-image-input
          data-target="${escapeAttr(targetId)}"
          data-preview="${escapeAttr(previewId)}"
        />

        <span class="file-upload-icon">
          <svg><use href="#i-upload"></use></svg>
        </span>

        <strong>Selecionar imagem do dispositivo</strong>
        <small>Troque a foto buscando no computador ou celular.</small>
      </label>

      <input
        id="${escapeAttr(targetId)}"
        name="${escapeAttr(name)}"
        type="hidden"
        value="${escapeAttr(value || "")}"
      />

      <div id="${escapeAttr(previewId)}" class="image-preview ${value ? "" : "hidden"}">
        ${value ? `<img src="${escapeAttr(NutriImages.url(value))}" alt="Prévia da imagem atual" />` : ""}
      </div>
    </div>
  `;
}

function foodSelectField(selectedId) {
  return `
    <label class="field">
      <span>Ingrediente principal</span>

      <select name="foodId">
        <option value="">Selecione um alimento aprovado</option>

        ${state.products.map((product) => `
          <option value="${product.id}" ${Number(selectedId) === product.id ? "selected" : ""}>
            ${escapeHTML(product.name)}
          </option>
        `).join("")}
      </select>
    </label>
  `;
}

function saveModalEdition() {
  const submission = state.submissions.find((item) => item.id === state.editingSubmissionId);

  if (!submission || !$("#editForm")) return;

  const payload = readForm($("#editForm"));

  if (submission.type === "recipe") {
    payload.foodId = Number(payload.foodId) || "";
  }

  submission.payload = payload;

  if (submission.status === "Devolvido") {
    submission.status = "Pendente de Aprovação";
    submission.reason = "";
  }

  submission.title = submission.type === "product"
    ? (payload.name || "Produto sem título")
    : (payload.title || "Receita sem título");

  logHistory(
    "Editado na revisão",
    submission.type === "product" ? "Produto" : "Receita",
    submission.title
  );
  persist();

  closeModal();
  renderAll();

  showToast("Alterações salvas na revisão.");
}

function approveSubmission(id) {
  const index = state.submissions.findIndex((item) => item.id === id);

  if (index === -1) return;

  const submission = state.submissions[index];

  if (submission.type === "product") {
    state.products.push({
      id: Date.now(),
      ...submission.payload,
      batch: "",
      supplier: "",
      validity: "",
      marketOrigin: "",
      traceCode: "",
      receivedAt: "",
      mapsQuery: "",
      mapsUrl: ""
    });
  }

  if (submission.type === "recipe") {
    state.recipes.push({
      id: Date.now(),
      ...submission.payload,
      foodId: Number(submission.payload.foodId) || null
    });
  }

  state.submissions.splice(index, 1);

  logHistory(
    "Aprovado",
    submission.type === "product" ? "Produto" : "Receita",
    submission.title
  );
  persist();

  renderAll();
  showToast("Conteúdo aprovado e publicado.");
}

function bindModal() {
  document.addEventListener("click", (event) => {
    const closeTarget = event.target.closest
      ? event.target.closest("[data-close-modal]")
      : null;

    if (closeTarget) {
      closeModal();
    }

    if (event.target.closest && event.target.closest("[data-confirm-return]")) {
      confirmReturn();
    }

    const viewAction = event.target.closest ? event.target.closest("[data-view-action]") : null;
    if (viewAction) {
      const id = state.viewingSubmissionId;
      closeModal();
      if (viewAction.dataset.viewAction === "approve") approveSubmission(id);
      if (viewAction.dataset.viewAction === "return") returnSubmission(id);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeModal();
    }
  });
}

function closeModal() {
  const modal = $("#editModal");

  if (modal) {
    modal.classList.add("hidden");
  }

  const returnModal = $("#returnModal");
  if (returnModal) returnModal.classList.add("hidden");

  const viewModal = $("#viewModal");
  if (viewModal) viewModal.classList.add("hidden");

  state.editingSubmissionId = null;
  state.returningSubmissionId = null;
}

function bindTraceability() {
  const form = $("#traceabilityForm");
  const select = $("#traceabilityProductSelect");
  const previewButton = $("#previewMapButton");

  if (!form || !select) return;

  $$('[data-traceability-mode]').forEach((button) => {
    button.addEventListener("click", () => {
      state.traceabilityMode = button.dataset.traceabilityMode === "edit" ? "edit" : "add";
      renderTraceabilityView();
    });
  });

  select.addEventListener("change", renderTraceabilityFormForSelectedProduct);

  if (previewButton) {
    previewButton.addEventListener("click", previewTraceabilityMap);
  }

  ["supplier", "marketOrigin"].forEach((name) => {
    if (form.elements[name]) {
      form.elements[name].addEventListener("input", debounce(previewTraceabilityMap, 800));
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    saveTraceability();
  });
}

function renderTraceabilityView() {
  const select = $("#traceabilityProductSelect");

  if (!select) return;

  updateTraceabilityModeUI();

  const current = select.value;
  const filteredProducts = getTraceabilityProductsByMode();

  select.innerHTML = `
    <option value="">${state.traceabilityMode === "add" ? "Selecione um produto pendente" : "Selecione um produto com rastreabilidade"}</option>

    ${filteredProducts.map((product) => `
      <option value="${product.id}">
        ${escapeHTML(product.name)}
      </option>
    `).join("")}
  `;

  if (filteredProducts.some((product) => String(product.id) === String(current))) {
    select.value = current;
  } else {
    select.value = "";
  }

  renderTraceabilityFormForSelectedProduct();
}

function getTraceabilityProductsByMode() {
  return state.products.filter((product) => {
    return state.traceabilityMode === "add"
      ? !hasTraceability(product)
      : hasTraceability(product);
  });
}

function updateTraceabilityModeUI() {
  const isAddMode = state.traceabilityMode !== "edit";

  $$('[data-traceability-mode]').forEach((button) => {
    button.classList.toggle("active", button.dataset.traceabilityMode === (isAddMode ? "add" : "edit"));
  });

  if ($("#traceabilityTitle")) {
    $("#traceabilityTitle").textContent = isAddMode
      ? "Adicionar rastreabilidade"
      : "Editar rastreabilidade";
  }

  if ($("#traceabilityDescription")) {
    $("#traceabilityDescription").textContent = isAddMode
      ? "Use esta área para completar lote, validade, fornecedor, origem, código interno e localização dos produtos aprovados que ainda estão pendentes."
      : "Use esta área para corrigir ou atualizar dados de rastreabilidade que já foram cadastrados pelo Responsável Sonda.";
  }

  if ($("#traceabilityProductSectionTitle")) {
    $("#traceabilityProductSectionTitle").textContent = isAddMode
      ? "Produto sem rastreabilidade"
      : "Produto com rastreabilidade";
  }

  if ($("#traceabilityProductLabel")) {
    $("#traceabilityProductLabel").textContent = isAddMode
      ? "Produto pendente"
      : "Produto já rastreado";
  }

  if ($("#traceabilitySubmitButton")) {
    $("#traceabilitySubmitButton").innerHTML = `
      <svg><use href="#i-save"></use></svg>
      ${isAddMode ? "Adicionar rastreabilidade" : "Salvar edição da rastreabilidade"}
    `;
  }
}

function renderTraceabilityFormForSelectedProduct() {
  const select = $("#traceabilityProductSelect");
  const form = $("#traceabilityForm");
  const summary = $("#traceabilityProductSummary");

  if (!select || !form || !summary) return;

  const product = getProduct(select.value);
  const modeProducts = getTraceabilityProductsByMode();

  if (!product) {
    const emptyMessage = !modeProducts.length
      ? state.traceabilityMode === "add"
        ? "Todos os produtos aprovados já possuem rastreabilidade. Vá em Editar rastreabilidade para alterar algum dado."
        : "Nenhum produto possui rastreabilidade completa ainda. Vá em Adicionar rastreabilidade para cadastrar os dados."
      : state.traceabilityMode === "add"
        ? "Selecione um produto pendente para adicionar lote, validade, fornecedor e origem."
        : "Selecione um produto rastreado para editar seus dados.";

    summary.innerHTML = `
      <div class="empty-state">
        ${emptyMessage}
      </div>
    `;

    clearTraceabilityForm(form);
    renderMapPreview("");
    return;
  }

  if (form.elements.batch) form.elements.batch.value = product.batch || "";
  if (form.elements.supplier) form.elements.supplier.value = product.supplier || "";
  if (form.elements.validity) form.elements.validity.value = product.validity || "";
  if (form.elements.marketOrigin) form.elements.marketOrigin.value = product.marketOrigin || "";
  if (form.elements.traceCode) form.elements.traceCode.value = product.traceCode || "";
  if (form.elements.receivedAt) form.elements.receivedAt.value = product.receivedAt || "";

  if ($("#traceabilityMapsUrl")) $("#traceabilityMapsUrl").value = product.mapsUrl || "";
  if ($("#traceabilityMapsQuery")) $("#traceabilityMapsQuery").value = product.mapsQuery || "";

  summary.innerHTML = `
    <div class="summary-grid">
      <article>
        <strong>${escapeHTML(product.name)}</strong>
        <span>${escapeHTML(product.category || "Categoria não informada")}</span>
      </article>

      <article>
        <strong>${escapeHTML(product.batch || "Lote pendente")}</strong>
        <span>Lote atual do mercado</span>
      </article>

      <article>
        <strong>${escapeHTML(formatDate(product.validity) || "Validade pendente")}</strong>
        <span>Validade cadastrada</span>
      </article>

      <article>
        <strong>
          <span class="trace-status ${hasTraceability(product) ? "complete" : ""}">
            ${hasTraceability(product) ? "Completa" : "Pendente"}
          </span>
        </strong>
        <span>Status de rastreabilidade</span>
      </article>
    </div>
  `;

  renderMapPreview(product.mapsQuery || "");
}

function clearTraceabilityForm(form) {
  ["batch", "supplier", "validity", "marketOrigin", "traceCode", "receivedAt"].forEach((name) => {
    if (form.elements[name]) {
      form.elements[name].value = "";
    }
  });

  if ($("#traceabilityMapsUrl")) $("#traceabilityMapsUrl").value = "";
  if ($("#traceabilityMapsQuery")) $("#traceabilityMapsQuery").value = "";
}

function previewTraceabilityMap() {
  const form = $("#traceabilityForm");

  if (!form) return;

  const supplier = form.elements.supplier ? form.elements.supplier.value.trim() : "";
  const origin = form.elements.marketOrigin ? form.elements.marketOrigin.value.trim() : "";

  const query = [supplier, origin].filter(Boolean).join(" ");

  if (!query) {
    renderMapPreview("");
    return;
  }

  const mapsUrl = buildMapsUrl(query);

  if ($("#traceabilityMapsUrl")) $("#traceabilityMapsUrl").value = mapsUrl;
  if ($("#traceabilityMapsQuery")) $("#traceabilityMapsQuery").value = query;

  renderMapPreview(query);
}

function renderMapPreview(query) {
  const preview = $("#mapPreview");

  if (!preview) return;

  if (!query) {
    preview.classList.add("empty");

    preview.innerHTML = `
      <span>
        Digite o local ou fazenda e clique em “Pré-visualizar mapa”.
      </span>
    `;

    return;
  }

  preview.classList.remove("empty");

  preview.innerHTML = `
    <iframe
      title="Mapa da origem"
      loading="lazy"
      src="${escapeAttr(buildMapsEmbedUrl(query))}"
    ></iframe>
  `;
}

function saveTraceability() {
  const form = $("#traceabilityForm");

  if (!form) return;

  const product = getProduct(form.elements.productId ? form.elements.productId.value : "");

  if (!product) {
    showToast("Selecione um produto aprovado antes de salvar.");
    return;
  }

  previewTraceabilityMap();

  product.batch = form.elements.batch ? form.elements.batch.value.trim() : "";
  product.supplier = form.elements.supplier ? form.elements.supplier.value.trim() : "";
  product.validity = form.elements.validity ? form.elements.validity.value : "";
  product.marketOrigin = form.elements.marketOrigin ? form.elements.marketOrigin.value.trim() : "";
  product.traceCode = form.elements.traceCode ? form.elements.traceCode.value.trim() : "";
  product.receivedAt = form.elements.receivedAt ? form.elements.receivedAt.value : "";
  product.mapsQuery = $("#traceabilityMapsQuery") ? $("#traceabilityMapsQuery").value : "";
  product.mapsUrl = $("#traceabilityMapsUrl") ? $("#traceabilityMapsUrl").value : "";

  const mode = state.traceabilityMode;

  logHistory(
    mode === "add" ? "Rastreabilidade adicionada" : "Rastreabilidade editada",
    "Produto",
    product.name,
    `Lote ${product.batch || "—"} · ${product.supplier || "—"}`
  );
  persist();

  renderAll();

  if (mode === "add") {
    state.traceabilityMode = "edit";
    renderTraceabilityView();
  }

  showToast(mode === "add" ? "Rastreabilidade adicionada com sucesso." : "Rastreabilidade editada com sucesso.");
}

function renderRecipeCatalogFilter() {
  const select = $("#recipeCatalogFilter");

  if (!select) return;

  const current = select.value;

  select.innerHTML = `
    <option value="all">Todos os ingredientes</option>

    ${state.products.map((product) => `
      <option value="${product.id}">
        ${escapeHTML(product.name)}
      </option>
    `).join("")}
  `;

  select.value = current || "all";
}

function renderRecipeCatalog() {
  renderRecipeCatalogFilter();

  const grid = $("#recipeCatalogGrid");

  if (!grid) return;

  const filter = $("#recipeCatalogFilter") ? $("#recipeCatalogFilter").value : "all";

  let recipes = [...state.recipes];

  if (filter !== "all") {
    recipes = recipes.filter((recipe) => Number(recipe.foodId) === Number(filter));
  }

  if (!recipes.length) {
    grid.innerHTML = `
      <div class="empty-state">
        Nenhuma receita aprovada para o ingrediente selecionado.
      </div>
    `;

    return;
  }

  grid.innerHTML = recipes.map((recipe) => renderRecipeCard(recipe)).join("");
}

function renderRecipeCard(recipe) {
  const food = getProduct(recipe.foodId);
  const origin = originClass(food || {});

  return `
    <article class="recipe-card ${origin}">
      <div class="recipe-photo">
        ${
          recipe.photo
            ? `<img src="${escapeAttr(NutriImages.url(recipe.photo))}" alt="Foto de ${escapeAttr(recipe.title)}" />`
            : `<svg><use href="#i-book"></use></svg>`
        }
      </div>

      <div class="recipe-body">
        <div class="recipe-meta">
          <span class="badge">${escapeHTML(food ? food.name : "Ingrediente")}</span>
          <span class="badge">${escapeHTML(recipe.difficulty || "Dificuldade")}</span>
          <span class="badge">${escapeHTML(recipe.prepTime || "Tempo")}</span>
          <span class="badge">${escapeHTML(recipe.portions || "Porções")} porções</span>
        </div>

        <h3>${escapeHTML(recipe.title || "Receita sem título")}</h3>

        <details>
          <summary>Ver ingredientes e preparo</summary>

          <p><strong>Ingredientes</strong></p>
          <pre>${escapeHTML(recipe.ingredients || "Não informado.")}</pre>

          <p><strong>Preparo</strong></p>
          <pre>${escapeHTML(recipe.preparation || "Não informado.")}</pre>
          <p><strong>Alérgenos:</strong> ${escapeHTML(recipe.allergens || "Não informado.")}</p>
        </details>
      </div>
    </article>
  `;
}

function openClientList(returnTarget = "login") {
  state.clientReturnTarget = normalizeClientReturnTarget(returnTarget);

  showScreen("clientView");

  if ($("#clientListPanel")) $("#clientListPanel").classList.remove("hidden");
  if ($("#clientDetailPanel")) $("#clientDetailPanel").classList.add("hidden");
  if ($("#backToClientList")) $("#backToClientList").classList.add("hidden");

  updateClientPublicUrl();
  updateClientReturnButton();
  setClientOriginClass(categoryOrigin(state.clientCategory));
  renderClientProductList();
}

function renderClientProductList() {
  const list = $("#clientProductList");

  if (!list) return;

  const categories = ["Frutas", "Raízes", "Hortaliças"];

  if (!categories.includes(state.clientCategory)) {
    state.clientCategory = "Frutas";
  }

  updateClientCategoryTabs();
  setupClientFilters();

  const products = state.products.filter((product) => {
    return product.category === state.clientCategory && clientFilterMatch(product);
  });

  if (!products.length) {
    list.innerHTML = `
      <div class="empty-state">
        Nenhum alimento cadastrado em ${escapeHTML(state.clientCategory)} no momento.
      </div>
    `;
    return;
  }

  list.innerHTML = products.map((product) => `
    <article class="qr-card ${originClass(product)}" data-client-detail="${product.id}">
      <div class="qr-card-main">
        <div class="qr-visual" aria-hidden="true">
          ${qrSvg(publicUrl(product.id))}
        </div>

        <div>
          <span class="badge">${escapeHTML(product.category || "Categoria")}</span>
          ${expiryBadge(product)}
          <button class="fav-btn" type="button" data-fav="${product.id}" aria-label="Favoritar ${escapeAttr(product.name)}" aria-pressed="${isFavorite(product.id)}">${isFavorite(product.id) ? "♥" : "♡"}</button>
          <h3>${escapeHTML(product.name)}</h3>
          <p>Toque para abrir as informações do QR Code deste alimento.</p>
        </div>
      </div>

      <div class="qr-card-footer">
        <span>${hasTraceability(product) ? "Rastreabilidade completa" : "Rastreabilidade em validação"}</span>
        <button type="button" class="btn btn-primary btn-sm">
          Ver QR
        </button>
      </div>

      <small class="qr-public-link">cliente.html?produto=${product.id}</small>
    </article>
  `).join("");
  bindFavoriteButtons(list);

  $$("[data-client-detail]").forEach((card) => {
    card.addEventListener("click", () => {
      openClientView(Number(card.dataset.clientDetail), state.clientReturnTarget);
    });
  });
}

function openClientView(productId, returnTarget = "app") {
  state.clientProductId = productId;
  state.clientTab = "info";

  if (returnTarget) {
    state.clientReturnTarget = normalizeClientReturnTarget(returnTarget);
  }

  showScreen("clientView");

  if ($("#clientListPanel")) $("#clientListPanel").classList.add("hidden");
  if ($("#clientDetailPanel")) $("#clientDetailPanel").classList.remove("hidden");
  if ($("#backToClientList")) $("#backToClientList").classList.remove("hidden");

  updateClientPublicUrl(productId);
  updateClientReturnButton();
  renderClientView();
}

function bindClientTabs() {
  $$("[data-client-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.clientTab = button.dataset.clientTab;
      renderClientTabs();
    });
  });
}

function bindClientCategoryTabs() {
  $$("[data-client-category]").forEach((button) => {
    button.addEventListener("click", () => {
      state.clientCategory = button.dataset.clientCategory;
      setClientOriginClass(categoryOrigin(state.clientCategory));
      renderClientProductList();
    });
  });
}

function updateClientCategoryTabs() {
  $$("[data-client-category]").forEach((button) => {
    const category = button.dataset.clientCategory;
    const count = state.products.filter((product) => product.category === category).length;
    const countElement = $("[data-client-category-count]", button);

    button.classList.toggle("active", category === state.clientCategory);

    if (countElement) {
      countElement.textContent = `${count} ${count === 1 ? "item" : "itens"}`;
    }
  });
}

function updateClientPublicUrl(productId = null) {
  if (!isClientPublicPage() || !window.history || !window.history.replaceState) return;

  const basePath = window.location.pathname.split("/").pop() || "cliente.html";
  const nextUrl = productId ? `${basePath}?produto=${productId}` : basePath;

  window.history.replaceState({}, "", nextUrl);
}

function updateClientReturnButton() {
  const button = $("#backToAppFromClient");
  const isListVisible = $("#clientListPanel") && !$("#clientListPanel").classList.contains("hidden");

  if (!button) return;

  if (state.clientReturnTarget === "public") {
    button.classList.toggle("hidden", Boolean(isListVisible));
    button.innerHTML = `
      <svg><use href="#i-arrow-left"></use></svg>
      Ver todos os QR Codes
    `;
    return;
  }

  button.classList.remove("hidden");
  button.innerHTML = `
    <svg><use href="#i-arrow-left"></use></svg>
    ${state.clientReturnTarget === "app" ? "Voltar ao painel" : "Voltar ao login"}
  `;
}

/** Linhas da tabela nutricional (usadas na tela e na imagem PNG). */
function nutritionRows(product) {
  return [
    ["Valor energético", product.calories],
    ["Carboidratos", product.carbs],
    ["Proteínas", product.protein],
    ["Gorduras", product.fat],
    ["Fibras", product.fiber],
    ["Potássio", product.potassium],
    ["Ferro", product.iron],
    ["Água", product.water],
    ["Sódio", product.sodium],
    ["Vitamina A", product.vitaminA],
    ["Vitamina C", product.vitaminC]
  ];
}

/** Baixa a tabela nutricional do alimento como imagem PNG. */
async function downloadProductTable(product) {
  if (!product) return;

  const footerLines = [];
  if (product.source) footerLines.push(`Fonte dos dados: ${product.source}`);
  if (product.batch || product.validity) {
    footerLines.push(
      [
        product.batch ? `Lote: ${product.batch}` : "",
        product.validity ? `Validade: ${formatDate(product.validity)}` : ""
      ].filter(Boolean).join("  ·  ")
    );
  }

  try {
    await NutriImages.downloadNutritionTable({
      title: product.name,
      category: product.category,
      portion: product.weight,
      rows: nutritionRows(product),
      photo: product.photo,
      footerLines
    });
    showToast("Tabela nutricional baixada como imagem (PNG).");
  } catch (error) {
    console.warn(error);
    showToast("Não foi possível gerar a imagem da tabela.");
  }
}

function renderClientView() {
  const product = getProduct(state.clientProductId) || state.products[0];

  setClientOriginClass(product.origin || "tree");

  if ($("#clientPhoto")) {
    $("#clientPhoto").innerHTML = product.photo
      ? `<img src="${escapeAttr(NutriImages.url(product.photo))}" alt="Foto de ${escapeAttr(product.name)}" />`
      : `<svg><use href="#i-image"></use></svg>`;
  }

  if ($("#clientCategory")) $("#clientCategory").textContent = product.category || "Categoria";
  if ($("#clientTitle")) $("#clientTitle").textContent = product.name || "Alimento";
  if ($("#clientDescription")) $("#clientDescription").textContent = product.description || "Descrição ainda não informada.";
  renderClientExtra(product);

  const nutrition = nutritionRows(product);

  if ($("#clientNutrition")) {
    $("#clientNutrition").innerHTML = nutrition.map(([label, value]) => `
      <div class="nutrition-item">
        <strong>${escapeHTML(value || "—")}</strong>
        <span>${escapeHTML(label)}</span>
      </div>
    `).join("");
  }

  if ($("#clientTraceability")) {
    $("#clientTraceability").innerHTML = `
      <h3>Origem e rastreabilidade</h3>

      <p><strong>Fornecedor/Fazenda:</strong> ${escapeHTML(product.supplier || "Informação em validação pelo Sonda.")}</p>
      <p><strong>Lote:</strong> ${escapeHTML(product.batch || "Não informado.")}</p>
      <p><strong>Código interno:</strong> ${escapeHTML(product.traceCode || "Não informado.")}</p>
      <p><strong>Recebimento:</strong> ${escapeHTML(formatDate(product.receivedAt) || "Não informado.")}</p>
      <p><strong>Validade:</strong> ${escapeHTML(formatDate(product.validity) || "Não informada.")}</p>
      <p><strong>Origem:</strong> ${escapeHTML(product.marketOrigin || "Não informada.")}</p>

      ${
        product.mapsUrl
          ? `
            <a class="map-cta" href="${escapeAttr(product.mapsUrl)}" target="_blank" rel="noopener">
              <svg><use href="#i-map"></use></svg>

              <span>
                <strong>Veja a localização da fazenda</strong>
                <small>Toque para abrir no Google Maps</small>
              </span>
            </a>
          `
          : `
            <div class="flag-note">
              A localização da fazenda ainda será adicionada pelo responsável Sonda.
            </div>
          `
      }
    `;
  }

  const recipes = state.recipes.filter((recipe) => {
    return Number(recipe.foodId) === Number(product.id);
  });

  if ($("#clientRecipes")) {
    $("#clientRecipes").innerHTML = recipes.length
      ? recipes.map((recipe) => renderRecipeCard(recipe)).join("")
      : `
        <div class="empty-state">
          Ainda não há receitas aprovadas para este alimento.
        </div>
      `;
  }

  renderClientTabs();
}

function renderClientTabs() {
  $$("[data-client-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.clientTab === state.clientTab);
  });

  if ($("#clientInfoPanel")) {
    $("#clientInfoPanel").classList.toggle("active", state.clientTab === "info");
  }

  if ($("#clientRecipesPanel")) {
    $("#clientRecipesPanel").classList.toggle("active", state.clientTab === "recipes");
  }
}

function setClientOriginClass(origin) {
  const client = $("#clientView");

  if (!client) return;

  client.classList.remove("origin-tree", "origin-earth", "origin-leaf");
  client.classList.add(originClass({ origin }));
}

function hasTraceability(product) {
  return Boolean(
    product.batch &&
    product.supplier &&
    product.validity &&
    product.marketOrigin &&
    product.mapsUrl
  );
}

function getProduct(id) {
  return state.products.find((product) => Number(product.id) === Number(id));
}

function originClass(product) {
  if (product.origin === "earth") return "origin-earth";
  if (product.origin === "leaf") return "origin-leaf";

  return "origin-tree";
}

function categoryOrigin(category) {
  if (category === "Raízes") return "earth";
  if (category === "Hortaliças") return "leaf";

  return "tree";
}

function originLabel(origin) {
  if (origin === "earth") return "Terra / raiz";
  if (origin === "leaf") return "Folhagem";

  return "Árvore";
}

function buildMapsUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function buildMapsEmbedUrl(query) {
  return `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed`;
}

function getToday() {
  return new Date().toLocaleDateString("pt-BR");
}

function formatDate(value) {
  if (!value) return "";

  const [year, month, day] = String(value).split("-");

  if (!year || !month || !day) return value;

  return `${day}/${month}/${year}`;
}

function debounce(fn, delay = 400) {
  let timer;

  return (...args) => {
    window.clearTimeout(timer);

    timer = window.setTimeout(() => {
      fn(...args);
    }, delay);
  };
}

function showToast(message) {
  const toast = $("#toast");

  if (!toast) return;

  toast.textContent = message;
  toast.classList.remove("hidden");

  window.clearTimeout(showToast.timeout);

  showToast.timeout = window.setTimeout(() => {
    toast.classList.add("hidden");
  }, 2800);
}

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttr(value) {
  return escapeHTML(value).replace(/`/g, "&#096;");
}


/* =========================
   LOGIN, QR CODE E VALIDADE
========================= */

function authorName() {
  return `${state.userName || "Usuário"} (${roleLabels[state.role] || "-"})`;
}

async function sha256(text) {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Confere e-mail e senha (hash SHA-256) contra data/usuarios.json. */
async function authenticate(email, password) {
  try {
    const response = await fetch("data/usuarios.json", { cache: "no-store" });
    const users = await response.json();
    const hash = await sha256(password);
    const mail = email.trim().toLowerCase();
    return users.find((u) => u.email.toLowerCase() === mail && u.passwordHash === hash) || null;
  } catch (error) {
    return null;
  }
}

function publicUrl(id) {
  const url = new URL(window.location.href);
  url.pathname = url.pathname.replace(/[^/]*$/, "cliente.html");
  url.search = `?produto=${id}`;
  url.hash = "";
  return url.href;
}

function qrSvg(text) {
  if (typeof qrcode !== "function") return "";
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

function validityStatus(date) {
  if (!date) return "";
  const days = Math.ceil((new Date(`${date}T23:59:59`) - new Date()) / 86400000);
  if (days < 0) return "Vencido";
  if (days <= 3) return `Vence em ${days} dia(s)`;
  return "Dentro da validade";
}

function renderClientExtra(product) {
  const box = $("#clientExtra");
  if (!box) return;
  const url = publicUrl(product.id);
  const status = validityStatus(product.validity);
  let seals = $("#clientBadges");
  if (!seals && $("#clientTitle")) {
    seals = document.createElement("div");
    seals.id = "clientBadges";
    $("#clientTitle").before(seals);
  }
  if (seals) {
    const tone = status === "Vencido" ? "danger" : status.startsWith("Vence") ? "warn" : "";
    seals.innerHTML = `<span class="badge">Origem: ${escapeHTML(product.marketOrigin || "não informada")}</span>
      <span class="badge ${tone}">Validade: ${escapeHTML(status || "não informada")}</span>`;
  }
  box.innerHTML = `
    <div class="trace-card">
      <p><strong>Fonte dos dados:</strong> ${escapeHTML(product.source || "Não informada.")}</p>
      <p><strong>Alérgenos:</strong> ${escapeHTML(product.allergens || "Não informado.")}</p>
      ${status ? `<p><strong>Situação da validade:</strong> ${escapeHTML(status)}</p>` : ""}
      <div class="qr-real">${qrSvg(url)}</div>
      <a class="btn btn-ghost" download="qr-${product.id}.svg" href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(url))}">Baixar QR Code (SVG)</a>
      <button class="btn btn-ghost" type="button" id="downloadTableButton">Baixar tabela nutricional (PNG)</button>
      <small class="qr-public-link">${escapeHTML(url)}</small>
    </div>`;

  const tableButton = $("#downloadTableButton");
  if (tableButton) tableButton.addEventListener("click", () => downloadProductTable(product));
}


/* =========================
   DEVOLUÇÃO E HISTÓRICO
========================= */

/** Professor/Sonda devolve o envio ao aluno: abre o painel para escrever o motivo. */
function returnSubmission(id) {
  const submission = state.submissions.find((item) => item.id === id);
  const modal = $("#returnModal");
  if (!submission || !modal) return;

  state.returningSubmissionId = id;
  $("#returnModalTitle").textContent = `Devolver: ${submission.title}`;
  $("#returnReason").value = "";
  $("#returnError").textContent = "";
  modal.classList.remove("hidden");
  $("#returnReason").focus();
}

function confirmReturn() {
  const submission = state.submissions.find((item) => item.id === state.returningSubmissionId);
  const reason = ($("#returnReason").value || "").trim();

  if (!submission) return;

  if (!reason) {
    $("#returnError").textContent = "Escreva o motivo para devolver ao aluno.";
    $("#returnReason").focus();
    return;
  }

  submission.status = "Devolvido";
  submission.reason = reason;
  logHistory("Devolvido", submission.type === "product" ? "Produto" : "Receita", submission.title, reason);
  persist();
  closeModal();
  renderAll();
  showToast("Envio devolvido ao aluno.");
}

/** Painel do aluno: passo a passo + status dos seus envios (Pendente / Devolvido). */
function renderReturned() {
  const dash = $("#dashboardView");
  if (!dash) return;

  let panel = $("#returnedPanel");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "returnedPanel";
    const heading = $(".page-heading", dash);
    if (heading) heading.after(panel); else dash.prepend(panel);
  }

  if (!isStudent()) {
    panel.innerHTML = "";
    return;
  }

  const mine = state.submissions.filter((item) => (item.author || "").includes(state.userName || "\u0000"));
  const rows = mine.map((item) => {
    const returned = item.status === "Devolvido";
    return `<p><span class="badge ${returned ? "warn" : "pending"}">${returned ? "Devolvido" : "Pendente"}</span>
      <strong>${escapeHTML(item.title)}</strong>
      ${returned ? `— ${escapeHTML(item.reason || "Sem motivo informado.")}
        <button class="btn btn-secondary btn-sm" type="button" data-fix-submission="${item.id}">Corrigir e reenviar</button>` : "— aguardando o professor"}</p>`;
  }).join("");

  panel.innerHTML = `
    <div class="trace-card">
      <h3>Como enviar um conteúdo</h3>
      <p><strong>1.</strong> Cadastre o alimento ou a receita &nbsp; <strong>2.</strong> Aguarde a revisão do professor &nbsp; <strong>3.</strong> Se for devolvido, corrija e reenvie.</p>
      <h3>Meus envios</h3>
      ${rows || "<p>Você ainda não tem envios em andamento. Os aprovados aparecem no catálogo.</p>"}
    </div>`;

  $$("[data-fix-submission]", panel).forEach((button) => {
    button.addEventListener("click", () => openEditModal(Number(button.dataset.fixSubmission)));
  });
}

/** Lista do histórico de ações para Professor e Sonda (fim da tela de Revisão). */
function renderHistory() {
  const view = $("#reviewView");
  if (!view) return;

  let panel = $("#historyPanel");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "historyPanel";
    view.appendChild(panel);
  }

  const rows = state.history.slice(0, 30).map((item) => `
    <p><small>${escapeHTML(new Date(item.date).toLocaleString("pt-BR"))}</small> —
      <strong>${escapeHTML(item.action)}</strong>: ${escapeHTML(item.title)}
      <small>(${escapeHTML(item.author)})</small>${item.details ? ` <small>— ${escapeHTML(item.details)}</small>` : ""}</p>`).join("");

  panel.innerHTML = `<div class="trace-card"><h3>Histórico de ações</h3>${rows || "<p>Nenhuma ação registrada ainda.</p>"}</div>`;
}


/** Se uma foto não carregar, troca por uma imagem padrão (evita o ícone de imagem quebrada). */
document.addEventListener("error", (event) => {
  const img = event.target;
  if (!img || img.tagName !== "IMG" || img.dataset.fallback) return;
  img.dataset.fallback = "1";
  img.src = "images/sem-foto.svg";
}, true);


/* =========================
   FILTROS E FAVORITOS (CLIENTE)
========================= */

function getFavorites() {
  try { return JSON.parse(localStorage.getItem("nutrisanta:favorites")) || []; } catch (error) { return []; }
}

function isFavorite(id) {
  return getFavorites().includes(Number(id));
}

function toggleFavorite(id) {
  const favs = getFavorites();
  const n = Number(id);
  const next = favs.includes(n) ? favs.filter((x) => x !== n) : [...favs, n];
  try { localStorage.setItem("nutrisanta:favorites", JSON.stringify(next)); } catch (error) { /* sem armazenamento */ }
}

function bindFavoriteButtons(list) {
  $$("[data-fav]", list).forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleFavorite(button.dataset.fav);
      renderClientProductList();
    });
  });
}

function expiryBadge(product) {
  const status = validityStatus(product.validity);
  if (status === "Vencido") return '<span class="badge danger">Vencido</span>';
  if (status.startsWith("Vence")) return `<span class="badge warn">${escapeHTML(status)}</span>`;
  return "";
}

function clientFilterMatch(product) {
  const origin = $("#clientOriginFilter") ? $("#clientOriginFilter").value : "all";
  const onlyFavs = $("#clientFavOnly") ? $("#clientFavOnly").checked : false;
  if (origin !== "all" && (product.marketOrigin || "") !== origin) return false;
  if (onlyFavs && !isFavorite(product.id)) return false;
  return true;
}

function setupClientFilters() {
  const select = $("#clientOriginFilter");
  if (!select) return;

  const current = select.value || "all";
  const origins = [...new Set(state.products.map((p) => p.marketOrigin).filter(Boolean))].sort();
  select.innerHTML = `<option value="all">Todas as origens</option>` +
    origins.map((o) => `<option value="${escapeAttr(o)}">${escapeHTML(o)}</option>`).join("");
  select.value = origins.includes(current) ? current : "all";

  if (!select.dataset.bound) {
    select.dataset.bound = "1";
    select.addEventListener("change", renderClientProductList);
    $("#clientFavOnly").addEventListener("change", renderClientProductList);
  }
}


/* =========================
   VER DETALHES DO ENVIO (SOMENTE LEITURA)
========================= */

const SUBMISSION_LABELS = {
  name: "Nome", title: "Título", category: "Categoria", origin: "Tipo de origem", weight: "Porção",
  description: "Descrição", source: "Fonte dos dados nutricionais", allergens: "Alérgenos / avisos",
  calories: "Calorias", carbs: "Carboidratos", protein: "Proteínas", fat: "Gorduras", fiber: "Fibras",
  potassium: "Potássio", iron: "Ferro", water: "Água", sodium: "Sódio", vitaminA: "Vitamina A", vitaminC: "Vitamina C",
  foodId: "Alimento relacionado", difficulty: "Dificuldade", prepTime: "Tempo de preparo", portions: "Porções",
  ingredients: "Ingredientes", preparation: "Modo de preparo"
};

function openViewModal(id) {
  const submission = state.submissions.find((item) => item.id === id);
  const modal = $("#viewModal");
  if (!submission || !modal) return;

  const payload = submission.payload || {};
  const rows = Object.keys(SUBMISSION_LABELS).filter((key) => key in payload || key === "allergens" || key === "source").map((key) => {
    let value = payload[key];
    if (key === "foodId") {
      const food = getProduct(Number(value));
      value = food ? food.name : value;
    }
    if (submission.type === "recipe" && ["name", "category", "origin", "weight", "source", "calories", "carbs", "protein", "fat", "fiber", "potassium", "iron", "water", "sodium", "vitaminA", "vitaminC", "description"].includes(key)) return "";
    if (submission.type === "product" && ["title", "foodId", "difficulty", "prepTime", "portions", "ingredients", "preparation"].includes(key)) return "";
    return `<p><strong>${escapeHTML(SUBMISSION_LABELS[key])}:</strong> ${escapeHTML(value ? String(value) : "Não informado")}</p>`;
  }).join("");

  const photo = payload.photo && !String(payload.photo).startsWith("javascript:")
    ? `<img src="${escapeAttr(NutriImages.url(payload.photo))}" alt="Foto enviada pelo aluno" style="max-width:100%;border-radius:12px;margin-bottom:12px" />`
    : "<p><em>Sem foto enviada.</em></p>";

  state.viewingSubmissionId = id;
  $("#viewModalTitle").textContent = submission.title || "Envio";
  $("#viewModalBody").innerHTML = `
    <p><small>Enviado por ${escapeHTML(submission.author)} em ${escapeHTML(submission.createdAt)}.</small></p>
    ${photo}${rows}`;
  modal.classList.remove("hidden");
}
