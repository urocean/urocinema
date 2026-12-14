// Прямая ссылка на опубликованный CSV твоей Google Таблицы
const GOOGLE_SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQG5sQ2ljAXrnlqIfzhZa_9Vfepw7F0vPYOvJ1-W2ZueVDzHKhi6h1MBZGaLnQmth7BH8IejbnCRM6Q/pub?gid=1053196235&single=true&output=csv";

const STORAGE_KEYS = {
  DATA: "urocinema_items_cache_v3",
  POSTERS: "urocinema_posters_cache_v5"
};

let allItems = [];
let posterCache = {};
let posterQueue = new Set();
const ITEMS_PER_PAGE = 25; // Сколько карточек показывать на одной странице
let currentCatalogPage = 1;


document.addEventListener("DOMContentLoaded", () => {
  loadPosterCache();
  initInitialData();
  bindEvents();
  renderAll();

  if (GOOGLE_SHEET_CSV_URL && GOOGLE_SHEET_CSV_URL.trim() !== "") {
    syncFromGoogleSheet(false);
  } else {
    updateSyncStatus("local", `Локальная база (${allItems.length})`);
  }
});

function loadPosterCache() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.POSTERS);
    if (raw) posterCache = JSON.parse(raw);
  } catch (e) {
    posterCache = {};
  }
}

function savePosterCache() {
  try {
    localStorage.setItem(STORAGE_KEYS.POSTERS, JSON.stringify(posterCache));
  } catch (e) {}
}

function clearPosterCache() {
  posterCache = {};
  posterQueue.clear();
  try {
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith("urocinema_posters_cache_")) {
        localStorage.removeItem(k);
      }
    });
  } catch (e) {}

  const btn = document.getElementById("clearPostersBtn");
  if (btn) {
    btn.classList.add("spinning");
    setTimeout(() => btn.classList.remove("spinning"), 600);
  }

  renderAll();
}


function initInitialData() {
  try {
    const cached = localStorage.getItem(STORAGE_KEYS.DATA);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        allItems = parsed.map(normalizeItem);
        updateSyncStatus("cache", `Кэш (${allItems.length})`);
        return;
      }
    }
  } catch (e) {}

  if (typeof INITIAL_DATA !== "undefined" && Array.isArray(INITIAL_DATA)) {
    allItems = INITIAL_DATA.map(normalizeItem);
  } else {
    allItems = [];
  }
}

function normalizeItem(raw, idx) {
  const getVal = (keys) => {
    for (const k of keys) {
      if (raw[k] !== undefined && raw[k] !== null) return String(raw[k]).trim();
    }
    return "";
  };

  const parseScore = (str) => {
    if (!str) return null;
    const cleaned = str.replace(",", ".").replace(/[^0-9.-]/g, "");
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : null;
  };

  const title = getVal(["Название", "title"]);
  const yearStr = getVal(["Год", "year"]);
  const yearNum = parseInt(yearStr, 10);
  const type = getVal(["Тип", "type"]) || "Фильм";
  const watchedRaw = getVal(["Просмотрено", "watched"]);
  const watched = watchedRaw.toLowerCase() === "да" ? "Да" : "Нет";

  const finalScore = parseScore(getVal(["Оценка", "finalScore"]));


  return {
    id: idx,
    title,
    year: Number.isFinite(yearNum) ? yearNum : null,
    yearStr,
    type,
    watched,
    finalScore,
    tgDate: getVal(["Дата просмотра", "tgDate"]),
    kpUrl: getVal(["Ссылка КП", "kpUrl"]),
    review: getVal(["Отзыв", "review"])
  };
}

async function syncFromGoogleSheet(isManual = false) {
  const url = (GOOGLE_SHEET_CSV_URL || "").trim();
  if (!url) {
    updateSyncStatus("local", `Локальная база (${allItems.length})`);
    return;
  }

  const refreshBtn = document.getElementById("syncRefreshBtn");
  if (refreshBtn) refreshBtn.classList.add("spinning");
  updateSyncStatus("loading", "Синхронизация...");

  try {
    const fetchUrl = url + (url.includes("?") ? "&" : "?") + "_t=" + Date.now();
    const response = await fetch(fetchUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const csvText = await response.text();
    const rows = parseCSV(csvText);
    if (rows.length < 2) throw new Error("Пустой CSV");

    const headers = rows[0].map((h) => h.trim());
    const parsedObjects = [];

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.every((cell) => !cell || !cell.trim())) continue;

      const obj = {};
      headers.forEach((header, colIdx) => {
        if (header) obj[header] = row[colIdx] !== undefined ? row[colIdx] : "";
      });

      if ((obj["Название"] || "").trim()) parsedObjects.push(obj);
    }

    if (parsedObjects.length > 0) {
      allItems = parsedObjects.map(normalizeItem);
      try {
        localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(parsedObjects));
      } catch (e) {}
      renderAll();
      updateSyncStatus("online", `Google Таблица (${allItems.length})`);
    }
  } catch (err) {
    console.warn("Ошибка загрузки Google Sheet CSV:", err);
    updateSyncStatus("cache", isManual ? "Ошибка сети (кэш)" : `Локально (${allItems.length})`);
  } finally {
    if (refreshBtn) refreshBtn.classList.remove("spinning");
  }
}

function parseCSV(text) {
  const rows = [];
  let currentRow = [];
  let currentField = "";
  let inQuotes = false;
  const cleanText = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ",") {
        currentRow.push(currentField);
        currentField = "";
      } else if (char === "\r" && nextChar === "\n") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
        i++;
      } else if (char === "\n" || char === "\r") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }
  return rows;
}

function updateSyncStatus(state, label) {
  const statusEl = document.getElementById("syncStatus");
  const textEl = document.getElementById("syncStatusText");
  if (statusEl) statusEl.setAttribute("data-state", state);
  if (textEl) textEl.textContent = label;
}

function bindEvents() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-tab");
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      const panel = document.getElementById(`tab-${target}`);
      if (panel) panel.classList.add("active");
    });
  });

  const refreshBtn = document.getElementById("syncRefreshBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", () => syncFromGoogleSheet(true));

  const clearPostersBtn = document.getElementById("clearPostersBtn");
  if (clearPostersBtn) clearPostersBtn.addEventListener("click", clearPosterCache);


  ["searchInput", "typeFilter", "statusFilter", "sortSelect", "onlyReviewCheckbox"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener(id === "searchInput" ? "input" : "change", () => {
        currentCatalogPage = 1;
        renderCatalog();
      });
    }
  });


  const randomBtn = document.getElementById("pickRandomBtn");
  if (randomBtn) randomBtn.addEventListener("click", pickRandomToWatch);

  const modalOverlay = document.getElementById("reviewModal");
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeModal);
  if (modalOverlay) modalOverlay.addEventListener("click", (e) => { if (e.target === modalOverlay) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
}

function renderAll() {
  const unwatched = allItems.filter((item) => item.watched === "Нет");
  const c1 = document.getElementById("count-catalog");
  const c2 = document.getElementById("count-towatch");
  if (c1) c1.textContent = allItems.length;
  if (c2) c2.textContent = unwatched.length;

  renderCatalog();
  renderToWatch();
  renderAnalytics();
}

function renderCatalog() {
  const grid = document.getElementById("catalogGrid");
  const metaEl = document.getElementById("catalogResultsMeta");
  const paginationEl = document.getElementById("catalogPagination");
  if (!grid) return;

  const query = (document.getElementById("searchInput")?.value || "").trim().toLowerCase();
  const typeVal = document.getElementById("typeFilter")?.value || "all";
  const statusVal = document.getElementById("statusFilter")?.value || "all";
  const sortVal = document.getElementById("sortSelect")?.value || "default";
  const onlyReview = document.getElementById("onlyReviewCheckbox")?.checked || false;

  let filtered = allItems.filter((item) => {
    if (query && !item.title.toLowerCase().includes(query)) return false;
    if (typeVal !== "all" && item.type.toLowerCase() !== typeVal.toLowerCase()) return false;
    if (statusVal === "watched" && item.watched !== "Да") return false;
    if (statusVal === "planned" && item.watched !== "Нет") return false;
    if (onlyReview && (!item.review || item.review.trim() === "")) return false;
    return true;
  });

  if (sortVal === "rating-desc") filtered.sort((a, b) => (b.finalScore ?? -1) - (a.finalScore ?? -1));
  else if (sortVal === "rating-asc") filtered.sort((a, b) => (a.finalScore ?? 99) - (b.finalScore ?? 99));
  else if (sortVal === "year-desc") filtered.sort((a, b) => (b.year ?? -1) - (a.year ?? -1));
  else if (sortVal === "year-asc") filtered.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
  else if (sortVal === "title-asc") filtered.sort((a, b) => a.title.localeCompare(b.title, "ru"));

  if (metaEl) metaEl.textContent = `Найдено: ${filtered.length} из ${allItems.length}`;

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">По выбранным фильтрам ничего не найдено.</div>`;
    if (paginationEl) paginationEl.innerHTML = "";
    return;
  }

  // Расчёт текущей страницы
  const totalPages = Math.ceil(filtered.length / ITEMS_PER_PAGE);
  if (currentCatalogPage > totalPages) currentCatalogPage = totalPages;
  if (currentCatalogPage < 1) currentCatalogPage = 1;

  const startIdx = (currentCatalogPage - 1) * ITEMS_PER_PAGE;
  const pageItems = filtered.slice(startIdx, startIdx + ITEMS_PER_PAGE);

  grid.innerHTML = "";
  const fragment = document.createDocumentFragment();
  pageItems.forEach((item) => fragment.appendChild(createMediaCard(item)));
  grid.appendChild(fragment);

  if (paginationEl) {
    renderPagination(paginationEl, totalPages);
  }
}

function renderPagination(container, totalPages) {
  container.innerHTML = "";
  if (totalPages <= 1) return;

  const goToPage = (page) => {
    currentCatalogPage = page;
    renderCatalog();
    document.getElementById("catalogGrid")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const createBtn = (label, page, disabled = false, active = false) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "page-btn" + (active ? " active" : "");
    btn.textContent = label;
    btn.disabled = disabled;
    if (!disabled && !active) {
      btn.addEventListener("click", () => goToPage(page));
    }
    return btn;
  };

  // Кнопка «Назад»
  container.appendChild(createBtn("←", currentCatalogPage - 1, currentCatalogPage === 1));

  // Номера страниц с многоточием
  const pages = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= currentCatalogPage - 1 && i <= currentCatalogPage + 1)) {
      pages.push(i);
    } else if (pages[pages.length - 1] !== "...") {
      pages.push("...");
    }
  }

  pages.forEach((p) => {
    if (p === "...") {
      const span = document.createElement("span");
      span.className = "page-dots";
      span.textContent = "…";
      container.appendChild(span);
    } else {
      container.appendChild(createBtn(String(p), p, false, p === currentCatalogPage));
    }
  });

  // Кнопка «Вперёд»
  container.appendChild(createBtn("→", currentCatalogPage + 1, currentCatalogPage === totalPages));
}


function renderToWatch() {
  const grid = document.getElementById("toWatchGrid");
  const metaEl = document.getElementById("toWatchResultsMeta");
  if (!grid) return;

  const plannedItems = allItems.filter((item) => item.watched === "Нет");
  if (metaEl) metaEl.textContent = `В планах: ${plannedItems.length}`;

  if (plannedItems.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">Список «К просмотру» пока пуст.</div>`;
    return;
  }

  grid.innerHTML = "";
  const fragment = document.createDocumentFragment();
  plannedItems.forEach((item) => fragment.appendChild(createMediaCard(item)));
  grid.appendChild(fragment);
}

function pickRandomToWatch() {
  const typeSelect = document.getElementById("randomTypeSelect");
  const resultBox = document.getElementById("randomizerResult");
  if (!resultBox) return;

  const selectedType = typeSelect ? typeSelect.value : "all";
  const pool = allItems.filter((item) => {
    if (item.watched !== "Нет") return false;
    if (selectedType !== "all" && item.type.toLowerCase() !== selectedType.toLowerCase()) return false;
    return true;
  });

  if (pool.length === 0) {
    resultBox.innerHTML = `<div class="randomizer-result-meta">Нет тайтлов выбранного типа в списке «К просмотру».</div>`;
    resultBox.classList.add("visible");
    return;
  }

  const chosen = pool[Math.floor(Math.random() * pool.length)];
  const cacheKey = getPosterCacheKey(chosen);
  const posterUrl = posterCache[cacheKey] && posterCache[cacheKey] !== "NOT_FOUND" ? posterCache[cacheKey] : "";

  resultBox.innerHTML = `
    <div class="randomizer-result-info">
      ${posterUrl ? `<img class="randomizer-thumb" src="${escapeHtml(posterUrl)}" alt="">` : ""}
      <div>
        <div class="randomizer-result-title">${escapeHtml(chosen.title)}</div>
        <div class="randomizer-result-meta">
          ${escapeHtml(chosen.type)}${chosen.yearStr ? ` • ${escapeHtml(chosen.yearStr)}` : ""}
        </div>
      </div>
    </div>
    <button type="button" class="btn-primary" id="openRandomModalBtn">Подробнее</button>
  `;
  resultBox.classList.add("visible");

  const openBtn = document.getElementById("openRandomModalBtn");
  if (openBtn) openBtn.addEventListener("click", () => openModal(chosen));
}

function renderAnalytics() {
  const totalEl = document.getElementById("analyticsTotalWatched");
  const chartEl = document.getElementById("analyticsRatingChart");
  if (!totalEl || !chartEl) return;

  const watchedItems = allItems.filter((item) => item.watched === "Да");
  totalEl.textContent = watchedItems.length;

  const counts = {};
  for (let s = 10; s >= 1; s--) counts[s] = 0;

  watchedItems.forEach((item) => {
    if (item.finalScore !== null) {
      const rounded = Math.max(1, Math.min(10, Math.round(item.finalScore)));
      counts[rounded] = (counts[rounded] || 0) + 1;
    }
  });

  const maxCount = Math.max(1, ...Object.values(counts));
  let html = "";

  for (let score = 10; score >= 1; score--) {
    const count = counts[score] || 0;
    const pct = Math.round((count / maxCount) * 100);
    html += `
      <div class="rating-row">
        <div class="rating-score-label">${score}</div>
        <div class="rating-bar-track">
          <div class="rating-bar-fill" style="width: ${pct}%;"></div>
        </div>
        <div class="rating-count-label">${count}</div>
      </div>
    `;
  }
  chartEl.innerHTML = html;
}

function createMediaCard(item) {
  const card = document.createElement("article");
  card.className = "media-card";
  card.addEventListener("click", () => openModal(item));

  const hasReview = Boolean(item.review && item.review.trim() !== "");
  const ratingClass = getRatingClass(item.finalScore);
  const ratingBadgeHtml = item.finalScore !== null ? `<div class="card-rating-badge ${ratingClass}">${formatScore(item.finalScore)}</div>` : "";
  const reviewBadgeHtml = hasReview ? `<div class="card-review-indicator">Есть отзыв</div>` : "";


  card.innerHTML = `
    <div class="card-poster-wrap">
      ${getPosterPlaceholderHtml(item.title)}
      ${ratingBadgeHtml}
      ${reviewBadgeHtml}
    </div>
    <div class="card-body">
      <div class="card-badges-row">
        <span class="type-badge">${escapeHtml(item.type)}</span>
        <span class="card-year">${escapeHtml(item.yearStr || "—")}</span>
      </div>
      <h3 class="card-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h3>
      <div class="card-footer">
        <span class="status-pill ${item.watched === "Да" ? "watched" : ""}">
          ${item.watched === "Да" ? "Просмотрено" : "В планах"}
        </span>
      </div>
    </div>
  `;

  attachPoster(item, card.querySelector(".card-poster-wrap"));
  return card;
}

function getPosterPlaceholderHtml(title) {
  return `
    <div class="poster-placeholder">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.5">
        <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
        <line x1="7" y1="2" x2="7" y2="22"></line>
        <line x1="17" y1="2" x2="17" y2="22"></line>
        <line x1="2" y1="12" x2="22" y2="12"></line>
      </svg>
      <span>${escapeHtml(title)}</span>
    </div>
  `;
}

function getPosterCacheKey(item) {
  return `${item.title.toLowerCase()}__${item.yearStr || ""}`;
}

function attachPoster(item, containerEl) {
  if (!containerEl || !item.title) return;
  const key = getPosterCacheKey(item);

  if (posterCache[key]) {
    if (posterCache[key] !== "NOT_FOUND") renderPosterImg(containerEl, posterCache[key], item.title, key);
    return;
  }
  fetchPosterForItem(item, key, containerEl);
}

function renderPosterImg(containerEl, url, altText, cacheKey) {
  const placeholder = containerEl.querySelector(".poster-placeholder");
  if (!placeholder) return;

  const img = document.createElement("img");
  img.className = "card-poster";
  img.loading = "lazy";
  img.alt = altText;
  img.src = url;

  img.onload = () => { if (placeholder.parentNode) placeholder.replaceWith(img); };
  img.onerror = () => {
    if (cacheKey) {
      posterCache[cacheKey] = "NOT_FOUND";
      savePosterCache();
    }
  };
}


async function fetchPosterForItem(item, key, containerEl) {
  if (posterQueue.has(key)) {
    const waitTimer = setInterval(() => {
      if (!posterQueue.has(key)) {
        clearInterval(waitTimer);
        if (posterCache[key] && posterCache[key] !== "NOT_FOUND") {
          renderPosterImg(containerEl, posterCache[key], item.title, key);
        }
      }
    }, 150);
    return;
  }

  posterQueue.add(key);

  const applyToAllMatchingCards = (url) => {
    document.querySelectorAll(".media-card").forEach((card) => {
      const titleEl = card.querySelector(".card-title");
      const wrapEl = card.querySelector(".card-poster-wrap");
      if (titleEl && wrapEl && titleEl.textContent.trim().toLowerCase() === item.title.trim().toLowerCase()) {
        renderPosterImg(wrapEl, url, item.title, key);
      }
    });
  };

  try {
    const kpMatch = (item.kpUrl || "").match(/kinopoisk\.ru\/(?:film|series)\/(\d+)/i);
    if (kpMatch && kpMatch[1]) {
      const kpPosterUrl = "https://" + "st.kp." + "yandex.net" + "/images/film_big/" + kpMatch[1] + ".jpg";
      if (await checkImageLoads(kpPosterUrl)) {
        posterCache[key] = kpPosterUrl;
        savePosterCache();
        applyToAllMatchingCards(kpPosterUrl);
        return;
      }
    }

    posterCache[key] = "NOT_FOUND";
    savePosterCache();
  } catch (e) {} finally {
    posterQueue.delete(key);
  }
}



function checkImageLoads(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 50);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

function openModal(item) {
  const modal = document.getElementById("reviewModal");
  if (!modal) return;

  const posterBox = document.getElementById("modalPosterBox");
  const kpLink = document.getElementById("modalKpLink");
  const metaTop = document.getElementById("modalMetaTop");
  const titleEl = document.getElementById("modalTitle");
  const scoreFinalEl = document.getElementById("modalScoreFinal");
  const reviewDateEl = document.getElementById("modalReviewDate");
  const reviewBodyEl = document.getElementById("modalReviewBody");

  const key = getPosterCacheKey(item);
  const cachedPoster = posterCache[key];
  if (posterBox) {
    posterBox.innerHTML = (cachedPoster && cachedPoster !== "NOT_FOUND")
      ? `<img src="${escapeHtml(cachedPoster)}" alt="${escapeHtml(item.title)}">`
      : getPosterPlaceholderHtml(item.title);
  }

  if (kpLink) {
    if (item.kpUrl && item.kpUrl.startsWith("http")) {
      kpLink.href = item.kpUrl;
      kpLink.style.display = "inline-flex";
    } else {
      kpLink.style.display = "none";
    }
  }

  if (metaTop) {
    metaTop.innerHTML = `
      <span class="type-badge">${escapeHtml(item.type)}</span>
      <span>${escapeHtml(item.yearStr || "Год не указан")}</span>
      <span>•</span>
      <span>${item.watched === "Да" ? "Просмотрено" : "В планах"}</span>
    `;
  }
  if (titleEl) titleEl.textContent = item.title;
  if (reviewDateEl) reviewDateEl.textContent = item.tgDate ? `Дата: ${item.tgDate}` : "";

  if (reviewBodyEl) {
    if (item.review && item.review.trim() !== "") {
      reviewBodyEl.className = "modal-review-text";
      reviewBodyEl.textContent = item.review;
    } else {
      reviewBodyEl.className = "modal-no-review";
      reviewBodyEl.textContent = "Отзыва пока что нет.";
    }
  }

  modal.classList.add("open");
  document.body.style.overflow = "hidden";
}

function closeModal() {
  const modal = document.getElementById("reviewModal");
  if (!modal) return;
  modal.classList.remove("open");
  document.body.style.overflow = "";
}

function getRatingClass(score) {
  if (score === null) return "rating-low";
  if (score >= 8) return "rating-high";
  if (score >= 5) return "rating-mid";
  return "rating-low";
}

function formatScore(num) {
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, "");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
