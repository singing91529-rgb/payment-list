// script.js - interactions, dynamic rendering, copy, toast, modal, animations

/* ---------- Data (edit here to modify banks/ewallet/USDT) ---------- */
const BANKS = [
  {
    name: "國泰世華",
    code: "013",
    account: "076506105079",
    image: "images/國泰.jpg",
    hasQr: true
  },
  {
    name: "中國信託",
    code: "822",
    account: "901564159389",
    image: "images/中國信託.jpg",
    hasQr: true
  },
  {
    name: "台新銀行",
    code: "812",
    account: "28881024240400",
    image: "images/台新.jpg",
    hasQr: true
  },
  {
    name: "新光銀行",
    code: "103",
    account: "0471501171461",
    image: "images/新光.jpg",
    hasQr: true
  },
  {
    name: "玉山銀行",
    code: "808",
    account: "0989976010520",
    image: "",
    hasQr: false
  },
  {
    name: "永豐銀行",
    code: "807",
    account: "19901800943392",
    image: "",
    hasQr: false
  },
  {
    name: "郵局",
    code: "700",
    account: "00010680622731",
    image: "",
    hasQr: false
  },
  {
    name: "臺灣銀行",
    code: "004",
    account: "033008194482",
    image: "",
    hasQr: false
  },
  {
    name: "樂天銀行",
    code: "826",
    account: "8120100248962",
    image: "images/樂天銀行.jpg",
    hasQr: true
  }
];

const EWALLETS = [
  { name: "街口支付", image: "images/街口支付.jpg" },
  { name: "悠遊付", image: "images/悠遊付.jpg" },
  { name: "全盈Pay", image: "images/全盈.jpg" }
];

const DEFAULT_HOLDER_DISPLAY = "李＊穎";
let USDT_ADDRESS = "TU63a6c6DDdQsdc2YaNyhEhJJFhcdyz2T2";
const BANK_LOGOS = {
  "013": "images/bank-logos/cathay-logo.png",
  "822": "images/bank-logos/ctbc-logo.png",
  "812": "images/bank-logos/taishin-logo.png",
  "103": "images/bank-logos/skbank-logo.png",
  "808": "images/bank-logos/esun-logo.png",
  "807": "images/bank-logos/sinopac-logo.png",
  "700": "images/bank-logos/post-logo.png",
  "004": "images/bank-logos/bot-logo.png",
  "826": "images/bank-logos/rakuten-logo.png",
  "810": "images/bank-logos/dbs-logo.png"
};



/* ---------- Supabase shared backend ---------- */
const SUPABASE_URL = "https://jqcjtsphjcfbavnhhzqs.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_BUq_xoEIICw9JZWvBZWQOw_ymilaMa4";
const SUPABASE_SESSION_KEY = "payment-hub-supabase-session-v1";
let supabaseSession = null;
let cloudReady = false;

function getSession() {
  try { return JSON.parse(localStorage.getItem(SUPABASE_SESSION_KEY) || "null"); }
  catch { return null; }
}
function setSession(session) {
  supabaseSession = session;
  if (session) {
    if (!session.expires_at && session.expires_in) session.expires_at = Math.floor(Date.now() / 1000) + session.expires_in;
    localStorage.setItem(SUPABASE_SESSION_KEY, JSON.stringify(session));
  }
  else localStorage.removeItem(SUPABASE_SESSION_KEY);
}
async function sbRequest(path, options = {}, authenticated = false) {
  const headers = {
    apikey: SUPABASE_PUBLISHABLE_KEY,
    Authorization: `Bearer ${authenticated && supabaseSession?.access_token ? supabaseSession.access_token : SUPABASE_PUBLISHABLE_KEY}`,
    ...(options.headers || {})
  };
  const response = await fetch(`${SUPABASE_URL}${path}`, { ...options, headers });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) throw new Error(data?.message || data?.msg || data?.error_description || `Supabase request failed (${response.status})`);
  return data;
}
async function refreshSupabaseSession() {
  if (!supabaseSession?.refresh_token) return false;
  try {
    const refreshed = await sbRequest("/auth/v1/token?grant_type=refresh_token", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: supabaseSession.refresh_token })
    });
    setSession(refreshed);
    return true;
  } catch { setSession(null); return false; }
}
async function ensureSessionFresh() {
  if (!supabaseSession) return false;
  if (supabaseSession.expires_at && Date.now() / 1000 < supabaseSession.expires_at - 60) return true;
  return refreshSupabaseSession();
}
function publicStorageUrl(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  return `${SUPABASE_URL}/storage/v1/object/public/payment-qr/${path.split("/").map(encodeURIComponent).join("/")}`;
}
function rowToPayment(row) {
  return {
    id: row.id,
    name: row.name,
    code: row.bank_code || "",
    account: row.account_number || "",
    image: publicStorageUrl(row.qr_image_path),
    qrPath: row.qr_image_path || "",
    hasQr: Boolean(row.qr_image_path),
    holderName: row.holder_name || row.account_holder || row.payee_name || "",
    hidden: !row.is_visible,
    sortOrder: row.sort_order || 0
  };
}
async function loadCloudPayments() {
  const authed = await ensureSessionFresh();
  const query = authed
    ? "select=*&order=sort_order.asc,created_at.asc"
    : "select=*&is_visible=eq.true&order=sort_order.asc,created_at.asc";
  const rows = await sbRequest(`/rest/v1/payment_methods?${query}`, {}, authed);
  const banks = rows.filter(row => row.type === "bank").map(rowToPayment);
  const wallets = rows.filter(row => row.type === "wallet").map(rowToPayment);
  personalData = { banks, ewallets: wallets };
  BANKS.splice(0, BANKS.length, ...banks);
  EWALLETS.splice(0, EWALLETS.length, ...wallets);
  cloudReady = true;
  const knownIds = new Set([
    ...BANKS.map(bank => `bank:${bank.code}`),
    ...EWALLETS.map(wallet => `ewallet:${wallet.name}`),
    "usdt:trc20"
  ]);
  const pruned = [...favorites].filter(id => !knownIds.has(id));
  if (pruned.length) { pruned.forEach(id => favorites.delete(id)); saveFavorites(); }
  renderCloudData();
}
function renderCloudData() {
  banksGrid.replaceChildren();
  ewalletGrid.replaceChildren();
  renderAll();
  renderFavorites();
  applySearch();
  observeCards();
  animateOverview();
  if (adminMode) renderAdminLists();
}
async function uploadQrImage(file, oldPath = "") {
  if (!file) return oldPath;
  if (!["image/jpeg", "image/png"].includes(file.type)) throw new Error("QR 圖片只支援 JPG 或 PNG。");
  if (file.size > 1.5 * 1024 * 1024) throw new Error("圖片請小於 1.5 MB。");
  const ext = file.type === "image/png" ? "png" : "jpg";
  const safeBase = (file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || `qr-${Date.now()}`);
  const path = `${safeBase}-${Date.now()}.${ext}`;
  await sbRequest(`/storage/v1/object/payment-qr/${path}`, {
    method: "POST",
    headers: { "Content-Type": file.type, "x-upsert": "true" },
    body: file
  }, true);
  return path;
}
async function saveCloudPayment(type, index, fields, file) {
  const list = type === "bank" ? BANKS : EWALLETS;
  const old = index < 0 ? null : list[index];
  const qrPath = await uploadQrImage(file, old?.qrPath || "");
  const payload = {
    name: fields.name,
    type,
    bank_code: type === "bank" ? fields.code : null,
    account_number: type === "bank" ? fields.account : null,
    qr_image_path: qrPath || null,
    is_visible: old ? !old.hidden : true,
    sort_order: old?.sortOrder || (list.length + 1) * 10
  };
  if (old?.id) {
    await sbRequest(`/rest/v1/payment_methods?id=eq.${encodeURIComponent(old.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(payload)
    }, true);
  } else {
    await sbRequest("/rest/v1/payment_methods", {
      method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(payload)
    }, true);
  }
  await loadCloudPayments();
}
async function setCloudVisibility(item, visible) {
  await sbRequest(`/rest/v1/payment_methods?id=eq.${encodeURIComponent(item.id)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ is_visible: visible })
  }, true);
  await loadCloudPayments();
}
async function deleteCloudPayment(item) {
  await sbRequest(`/rest/v1/payment_methods?id=eq.${encodeURIComponent(item.id)}`, { method: "DELETE" }, true);
  await loadCloudPayments();
}
async function signInAdmin() {
  const email = prompt("管理者 Email：");
  if (!email) return;
  const password = prompt("Supabase 管理者密碼：");
  if (password === null) return;
  const session = await sbRequest("/auth/v1/token?grant_type=password", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  setSession(session);
  const admins = await sbRequest(`/rest/v1/payment_admins?select=user_id&user_id=eq.${encodeURIComponent(session.user.id)}`, {}, true);
  if (!admins.length) {
    setSession(null);
    throw new Error("此帳號尚未取得 Payment Hub 管理者權限。");
  }
  await loadCloudPayments();
  await loadCloudHistory();
  enterAdminMode();
}

/* ---------- DOM references ---------- */
const banksGrid = document.getElementById("banks-grid");
const ewalletGrid = document.getElementById("ewallet-grid");
const favoritesGrid = document.getElementById("favorites-grid");
const favoritesSection = document.getElementById("favorites-section");
const searchInput = document.getElementById("payment-search");
const clearSearchBtn = document.getElementById("clear-search");
const searchEmpty = document.getElementById("search-empty");
const toastEl = document.getElementById("toast");
const qrModal = document.getElementById("qr-modal");
const modalImg = document.getElementById("modal-img");
const modalCaption = document.getElementById("modal-caption");
const modalOverlay = document.getElementById("modal-overlay");
const modalClose = document.getElementById("modal-close");
const usdtAddressEl = document.getElementById("usdt-address");
const copyUsdtBtn = document.getElementById("copy-usdt");
const usdtCard = copyUsdtBtn.closest(".usdt-card");
const FAVORITES_STORAGE_KEY = "payment-hub-favorites";
let favorites = new Set();
let cardObserver;
const PERSONAL_DATA_KEY = "payment-hub-personal-data-v1";
const ADMIN_HASH_KEY = "payment-hub-admin-hash-v1";
const ADMIN_SALT_KEY = "payment-hub-admin-salt-v1";
const HISTORY_KEY = "payment-hub-admin-history-v1";
const THEME_KEY = "payment-hub-theme-v1";
let adminMode = false;
let sensitiveRevealed = false;
function maskAccount(value) {
  const text = String(value || "");
  if (!text) return "";
  if (text.length <= 4) return "••••";
  return `${"•".repeat(Math.min(8, text.length - 4))}${text.slice(-4)}`;
}
function displayAccount(value) { return sensitiveRevealed ? String(value || "") : maskAccount(value); }
function maskHolderName(value) {
  const chars = [...String(value || "").trim()];
  if (!chars.length) return "";
  if (chars.length === 1) return chars[0];
  if (chars.length === 2) return `${chars[0]}＊`;
  return `${chars[0]}${"＊".repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}
function holderDisplay(item) {
  return item && item.holderName ? maskHolderName(item.holderName) : DEFAULT_HOLDER_DISPLAY;
}
let personalData = loadPersonalData();

function loadPersonalData() {
  try {
    const saved = JSON.parse(localStorage.getItem(PERSONAL_DATA_KEY) || "null");
    if (saved && Array.isArray(saved.banks) && Array.isArray(saved.ewallets)) {
      // A previously saved empty dataset can result from an interrupted older build.
      // Restore defaults instead of rendering an empty payment hub.
      if (saved.banks.length === 0 && saved.ewallets.length === 0) {
        localStorage.removeItem(PERSONAL_DATA_KEY);
        return { banks: BANKS.map(item => ({ ...item })), ewallets: EWALLETS.map(item => ({ ...item })) };
      }
      return {
        banks: saved.banks.length ? saved.banks : BANKS.map(item => ({ ...item })),
        ewallets: saved.ewallets.length ? saved.ewallets : EWALLETS.map(item => ({ ...item }))
      };
    }
  } catch (error) { console.warn("Personal payment data could not be loaded", error); }
  return { banks: BANKS.map(item => ({ ...item })), ewallets: EWALLETS.map(item => ({ ...item })) };
}
function persistPersonalData() {
  try {
    localStorage.setItem(PERSONAL_DATA_KEY, JSON.stringify(personalData));
    return true;
  } catch (error) {
    showToast("儲存空間不足，請使用較小的 QR 圖片，或先匯出備份後移除舊項目。");
    return false;
  }
}
function syncPaymentData() {
  BANKS.splice(0, BANKS.length, ...personalData.banks);
  EWALLETS.splice(0, EWALLETS.length, ...personalData.ewallets);
  banksGrid.replaceChildren();
  ewalletGrid.replaceChildren();
  renderAll();
  renderFavorites();
  applySearch();
  observeCards();
}

let modalCloseTimer;
let previousModalFocus;

/* ---------- Helpers ---------- */
function createEl(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const k in attrs) {
    if (k === "class") el.className = attrs[k];
    else if (k === "dataset") {
      for (const d in attrs[k]) el.dataset[d] = attrs[k][d];
    } else if (k.startsWith("on") && typeof attrs[k] === "function") {
      el.addEventListener(k.substring(2), attrs[k]);
    } else {
      el.setAttribute(k, attrs[k]);
    }
  }
  children.forEach(c => {
    if (typeof c === "string") el.appendChild(document.createTextNode(c));
    else if (c instanceof Node) el.appendChild(c);
  });
  return el;
}

function makeEmptyState(message, actionLabel, onAction) {
  const box = createEl("div", { class: "empty-state" }, createEl("p", { class: "muted" }, message));
  if (actionLabel && onAction) {
    box.appendChild(createEl("button", { class: "btn btn-secondary", type: "button", onclick: onAction }, actionLabel));
  }
  return box;
}

function showToast(text = "已複製", duration = 2400) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(() => {
    toastEl.classList.remove("show");
  }, duration);
}

async function copyText(text, successMessage = "已複製到剪貼簿") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMessage);
  } catch (err) {
    console.error("Copy failed", err);
    showToast("無法複製，請檢查剪貼簿權限後再試一次。");
  }
}

function loadFavorites() {
  try {
    const saved = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!saved) return new Set();
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed) || parsed.some(id => typeof id !== "string")) {
      throw new TypeError("Saved favorites must be an array of payment IDs.");
    }
    return new Set(parsed);
  } catch (err) {
    console.error("Could not load favorites", err);
    showToast("無法載入已儲存的收藏。");
    return new Set();
  }
}

function saveFavorites() {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...favorites]));
  } catch (err) {
    console.error("Could not save favorites", err);
    showToast("收藏無法儲存在此裝置。");
  }
}

function makeFavoriteButton(paymentId, name) {
  const isFavorite = favorites.has(paymentId);
  return createEl("button", {
    class: `favorite-toggle${isFavorite ? " is-favorite" : ""}`,
    type: "button",
    dataset: { action: "favorite", paymentId },
    "aria-label": isFavorite ? `取消收藏 ${name}` : `將 ${name} 加入收藏`,
    "aria-pressed": String(isFavorite)
  }, "★");
}

/* ripple effect */
function createRipple(e) {
  const btn = e.currentTarget;
  const circle = document.createElement("span");
  circle.className = "ripple-effect";
  const rect = btn.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  circle.style.width = circle.style.height = size + "px";
  const x = e.clientX - rect.left - size / 2;
  const y = e.clientY - rect.top - size / 2;
  circle.style.left = x + "px";
  circle.style.top = y + "px";
  btn.appendChild(circle);
  setTimeout(() => circle.remove(), 700);
}

/* modal open/close */
function openModal(imgSrc, provider = "") {
  clearTimeout(modalCloseTimer);
  previousModalFocus = document.activeElement;
  modalImg.src = imgSrc;
  modalImg.alt = `${provider} QR 放大圖`;
  modalCaption.textContent = provider;
  qrModal.setAttribute("aria-hidden", "false");
  qrModal.classList.remove("is-closing");
  document.body.style.overflow = "hidden";
  modalClose.focus();
}
function closeModal() {
  if (qrModal.getAttribute("aria-hidden") === "true" || qrModal.classList.contains("is-closing")) return;
  qrModal.classList.add("is-closing");
  modalCloseTimer = setTimeout(() => {
    qrModal.setAttribute("aria-hidden", "true");
    qrModal.classList.remove("is-closing");
    modalImg.src = "";
    document.body.style.overflow = "";
    if (previousModalFocus && typeof previousModalFocus.focus === "function") previousModalFocus.focus();
  }, 220);
}

/* ---------- Render functions ---------- */

function makeQrButton(image, provider) {
  const button = createEl("button", {
    class: "qr-button",
    type: "button",
    dataset: { qrFull: image, qrProvider: provider },
    "aria-label": `放大查看 ${provider} QR`
  });
  button.appendChild(createEl("img", {
    class: "card-img qr-img payment-qr",
    src: image,
    alt: "",
    dataset: { full: image, provider }
  }));
  return button;
}


/* TWQR (台灣Pay) payload, same format as the bank-issued QR images:
   TWQRP://個人轉帳/158/02/V1?D5=<bank code>&D6=<account padded to 16>&D10=901,
   URL-encoded as a whole. Generated locally so the QR always matches the account. */
function twqrPayload(bank, amount) {
  const code = String(bank.code || "").trim();
  const account = String(bank.account || "").replace(/\D/g, "");
  if (!/^\d{3}$/.test(code) || account.length < 6 || account.length > 16) return "";
  const amt = Math.floor(Number(amount) || 0);
  const amountParam = amt > 0 && amt <= 9999999 ? `&D1=${amt * 100}` : "";
  return encodeURIComponent(`TWQRP://個人轉帳/158/02/V1?D5=${code}&D6=${account.padStart(16, "0")}&D10=901${amountParam}`);
}
const generatedQrCache = new Map();
function generatedQrDataUrl(bank, amount) {
  const payload = twqrPayload(bank, amount);
  if (!payload || typeof qrcode !== "function") return "";
  if (generatedQrCache.has(payload)) return generatedQrCache.get(payload);
  let url = "";
  try {
    const qr = qrcode(0, "M");
    qr.addData(payload);
    qr.make();
    url = qr.createDataURL(8, 16);
  } catch (e) { url = ""; }
  generatedQrCache.set(payload, url);
  return url;
}


/* ---------- Share link with amount (?bank=013&amount=500&note=...) ---------- */
const payRequest = (() => {
  const params = new URLSearchParams(location.search);
  const bank = (params.get("bank") || "").trim();
  const amount = Math.floor(Number(params.get("amount")) || 0);
  const note = (params.get("note") || "").trim().slice(0, 40);
  if (!/^\d{3}$/.test(bank) || amount <= 0 || amount > 9999999) return null;
  return { bank, amount, note };
})();
function payRequestBank() {
  return payRequest ? BANKS.find(b => !b.hidden && b.code === payRequest.bank) : null;
}
function formatTwd(amount) {
  return `NT$ ${Number(amount).toLocaleString("zh-TW")}`;
}
function shareLinkFor(bank, amount, note) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("bank", bank.code);
  if (amount > 0) url.searchParams.set("amount", String(amount));
  if (note) url.searchParams.set("note", note);
  return url.toString();
}
function shareMessageFor(bank, amount, note) {
  const lines = [];
  lines.push(`${note ? note + " " : ""}${amount > 0 ? formatTwd(amount) : "收款資訊"}`);
  lines.push(`${bank.name}（${bank.code}）帳號 ${bank.account}，戶名 ${holderDisplay(bank)}`);
  lines.push(`或點連結掃 QR${amount > 0 ? "（金額自動帶入）" : ""}：${shareLinkFor(bank, amount, note)}`);
  return lines.join("\n");
}
let payRequestScrolled = false;
function renderSharePanel() {
  const select = document.getElementById("share-bank");
  if (select) {
    const visible = BANKS.filter(b => !b.hidden);
    const current = select.value;
    select.replaceChildren(...visible.map(b => {
      const opt = document.createElement("option");
      opt.value = b.code;
      opt.textContent = `${b.name} ${b.code}`;
      return opt;
    }));
    if (visible.some(b => b.code === current)) select.value = current;
    updateSharePreview();
  }
  const banner = document.getElementById("pay-request");
  const bank = payRequestBank();
  if (banner) {
    banner.hidden = !bank;
    if (bank) {
      document.getElementById("pay-request-amount").textContent = formatTwd(payRequest.amount);
      document.getElementById("pay-request-note").textContent = payRequest.note ? `・${payRequest.note}` : "";
      document.getElementById("pay-request-bank").textContent =
        `請轉到 ${bank.name}（${bank.code}），戶名 ${holderDisplay(bank)}；掃下方 QR 金額會自動帶入。`;
      if (!payRequestScrolled) {
        payRequestScrolled = true;
        setTimeout(() => banner.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
      }
    }
  }
}
function shareFormValues() {
  const select = document.getElementById("share-bank");
  const bank = BANKS.find(b => !b.hidden && b.code === (select && select.value)) || BANKS.find(b => !b.hidden);
  const amount = Math.floor(Number(document.getElementById("share-amount")?.value) || 0);
  const note = (document.getElementById("share-note")?.value || "").trim().slice(0, 40);
  return { bank, amount: amount > 0 && amount <= 9999999 ? amount : 0, note };
}
function updateSharePreview() {
  const input = document.getElementById("share-link");
  if (!input) return;
  const { bank, amount, note } = shareFormValues();
  input.value = bank ? shareLinkFor(bank, amount, note) : "";
}
function bindSharePanel() {
  ["share-bank", "share-amount", "share-note"].forEach(id => {
    document.getElementById(id)?.addEventListener("input", updateSharePreview);
    document.getElementById(id)?.addEventListener("change", updateSharePreview);
  });
  document.getElementById("share-copy-link")?.addEventListener("click", async () => {
    const { bank, amount, note } = shareFormValues();
    if (!bank) return;
    if (!amount) { showToast("請先輸入金額", 3000); return; }
    await copyText(shareLinkFor(bank, amount, note), "已複製收款連結");
  });
  document.getElementById("share-copy-message")?.addEventListener("click", async () => {
    const { bank, amount, note } = shareFormValues();
    if (!bank) return;
    if (!amount) { showToast("請先輸入金額", 3000); return; }
    await copyText(shareMessageFor(bank, amount, note), "已複製整段訊息");
  });
  const applySplit = () => {
    const total = Math.floor(Number(document.getElementById("share-total")?.value) || 0);
    const people = Math.floor(Number(document.getElementById("share-people")?.value) || 0);
    const hint = document.getElementById("share-split-hint");
    const amountInput = document.getElementById("share-amount");
    if (total > 0 && people >= 2) {
      const each = Math.ceil(total / people);
      const collected = each * (people - 1);
      const ownShare = total - collected;
      if (amountInput) amountInput.value = String(each);
      if (hint) {
        hint.hidden = false;
        hint.textContent = ownShare === each
          ? `每人 ${formatTwd(each)}，共 ${people} 人。`
          : `朋友每人 ${formatTwd(each)}，你自己出 ${formatTwd(ownShare)}（餘數由你吸收），共 ${people} 人。`;
      }
    } else if (hint) {
      hint.hidden = true;
    }
    updateSharePreview();
  };
  ["share-total", "share-people"].forEach(id => {
    document.getElementById(id)?.addEventListener("input", applySplit);
  });
  document.getElementById("share-line")?.addEventListener("click", () => {
    const { bank, amount, note } = shareFormValues();
    if (!bank) return;
    if (!amount) { showToast("請先輸入金額", 3000); return; }
    const text = shareMessageFor(bank, amount, note);
    window.open(`https://line.me/R/share?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  });
  document.getElementById("pay-request-copy-account")?.addEventListener("click", async () => {
    const bank = payRequestBank();
    if (bank) await copyText(bank.account, "已複製帳號");
  });
  document.getElementById("pay-request-copy-all")?.addEventListener("click", async () => {
    const bank = payRequestBank();
    if (bank) await copyText(shareMessageFor(bank, payRequest.amount, payRequest.note), "已複製全部資訊");
  });
  document.getElementById("pay-request-others")?.addEventListener("click", () => {
    document.getElementById("banks-grid")?.closest(".section-block")?.scrollIntoView({ behavior: "smooth" });
  });
}

function makeBankCard(bank) {
  const paymentId = `bank:${bank.code}`;
  const card = createEl("div", {
    class: `card glass payment-card${favorites.has(paymentId) ? " is-favorite-card" : ""}`,
    dataset: { paymentId, search: `${bank.name} ${bank.code} ${bank.account}` }
  });

  // media area (QR or placeholder)
  const media = createEl("div", { class: "card-media center" });
  // Prefer the locally generated TWQR so the QR always matches the account;
  // fall back to an uploaded QR image only when generation is not possible.
  const isPayTarget = Boolean(payRequest && bank.code === payRequest.bank);
  if (isPayTarget) card.classList.add("is-pay-target");
  const generatedQr = generatedQrDataUrl(bank, isPayTarget ? payRequest.amount : 0);
  if (generatedQr) {
    media.appendChild(makeQrButton(generatedQr, bank.name));
  } else if (bank.hasQr && bank.image) {
    media.appendChild(makeQrButton(bank.image, bank.name));
  } else {
    const coming = createEl("div", { class: "coming-soon" },
      createEl("span", { class: "coming-soon-icon", "aria-hidden": "true" }, "⌁"),
      createEl("strong", {}, "QR 尚未提供"),
      createEl("small", {}, "請複製帳號轉帳")
    );
    media.appendChild(coming);
  }

  // body
  const body = createEl("div", { class: "card-body" });
  const brand = createEl("span", { class: "bank-brand-wrap" });
  const logoUrl = BANK_LOGOS[bank.code];
  const fallback = createEl("span", { class: `bank-brand-fallback${logoUrl ? " is-loading" : ""}` }, bank.code === "826" ? "Rakuten" : bank.code === "810" ? "DBS" : bank.name.replace(/銀行|世華/g, "").slice(0, 2));
  if (logoUrl) {
    const logo = createEl("img", { class: "bank-brand-logo", src: logoUrl, alt: `${bank.name} 品牌標誌`, loading: "lazy" });
    logo.addEventListener("load", () => fallback.remove());
    logo.addEventListener("error", () => { logo.remove(); fallback.classList.remove("is-loading"); });
    brand.appendChild(logo);
  }
  brand.appendChild(fallback);
  const heading = createEl("div", { class: "card-heading" },
    createEl("div", { class: "bank-name-brand" }, createEl("h4", { class: "card-name" }, bank.name), brand),
    makeFavoriteButton(paymentId, bank.name)
  );
  const meta = createEl("div", { class: "meta" },
    createEl("span", { class: "code" }, `銀行代碼 ${bank.code}`),
    createEl("span", { class: "muted" }, "帳號")
  );
  const acc = createEl("pre", { class: "address" }, bank.account);

  const actions = createEl("div", { class: "card-actions" });
  actions.appendChild(createEl("button", {
    class: "btn ripple",
    type: "button",
    dataset: { action: "copy-account", value: bank.account }
  }, "複製帳號"));
  actions.appendChild(createEl("button", {
    class: "btn btn-secondary ripple",
    type: "button",
    dataset: { action: "copy-code", value: bank.code }
  }, "複製代碼"));
  actions.appendChild(createEl("button", {
    class: "btn btn-secondary ripple copy-combined",
    type: "button",
    dataset: { action: "copy-bank-details", code: bank.code, account: bank.account }
  }, "複製全部"));

  const holderRow = createEl("div", { class: "holder-row" },
    createEl("span", { class: "holder-label" }, "戶名"),
    createEl("span", { class: "holder-name" }, holderDisplay(bank)),
    createEl("span", { class: "muted holder-hint" }, "轉帳前請核對戶名")
  );
  body.appendChild(heading);
  body.appendChild(meta);
  body.appendChild(acc);
  body.appendChild(holderRow);
  body.appendChild(actions);

  card.appendChild(media);
  card.appendChild(body);

  return card;
}

function makeEwalletCard(ew) {
  const paymentId = `ewallet:${ew.name}`;
  const card = createEl("div", {
    class: `card glass payment-card${favorites.has(paymentId) ? " is-favorite-card" : ""}`,
    dataset: { paymentId, search: ew.name }
  });

  const media = createEl("div", { class: "card-media center" });
  media.appendChild(makeQrButton(ew.image, ew.name));

  const body = createEl("div", { class: "card-body" });
  const heading = createEl("div", { class: "card-heading" },
    createEl("h4", { class: "card-name" }, ew.name),
    makeFavoriteButton(paymentId, ew.name)
  );
  const desc = createEl("p", { class: "muted" }, `戶名 ${holderDisplay(ew)} · 點 QR 放大查看`);

  const actions = createEl("div", { class: "card-actions" });
  actions.appendChild(createEl("button", {
    class: "btn ripple",
    type: "button",
    dataset: { action: "copy-provider", value: ew.name }
  }, "複製業者名稱"));

  body.appendChild(heading);
  body.appendChild(desc);
  body.appendChild(actions);

  card.appendChild(media);
  card.appendChild(body);

  return card;
}

/* ---------- Initial render ---------- */
function renderAll() {
  // Favorites are pinned to the top of their own section (no duplicated cards).
  const pinnedFirst = (items, idOf) => items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (favorites.has(idOf(b.item)) - favorites.has(idOf(a.item))) || (a.index - b.index))
    .map(entry => entry.item);
  banksGrid.replaceChildren();
  pinnedFirst(BANKS.filter(b => !b.hidden), b => `bank:${b.code}`).forEach(b => {
    banksGrid.appendChild(makeBankCard(b));
  });
  ewalletGrid.replaceChildren();
  pinnedFirst(EWALLETS.filter(w => !w.hidden), w => `ewallet:${w.name}`).forEach(w => {
    ewalletGrid.appendChild(makeEwalletCard(w));
  });
  usdtCard.classList.toggle("is-favorite-card", favorites.has("usdt:trc20"));
  renderSharePanel();
  // USDT address
  usdtAddressEl.textContent = USDT_ADDRESS;
}

function normalizeSearch(value) {
  return value.toLocaleLowerCase().replace(/\s+/g, "");
}

function renderFavorites() {
  // Shortcut chips only: the actual cards stay pinned in their own sections,
  // so a favorited payment method never appears twice.
  const chips = [];
  const addChip = (paymentId, name) => {
    chips.push(createEl("button", {
      class: "favorite-chip",
      type: "button",
      dataset: { favoriteJump: paymentId, search: name },
      "aria-label": `前往收藏的 ${name}`
    }, `★ ${name}`));
  };
  BANKS.filter(bank => !bank.hidden && favorites.has(`bank:${bank.code}`)).forEach(bank => addChip(`bank:${bank.code}`, bank.name));
  EWALLETS.filter(wallet => !wallet.hidden && favorites.has(`ewallet:${wallet.name}`)).forEach(wallet => addChip(`ewallet:${wallet.name}`, wallet.name));
  if (favorites.has("usdt:trc20")) addChip("usdt:trc20", "USDT (TRC20)");
  favoritesGrid.replaceChildren(...chips);
  favoritesSection.hidden = chips.length === 0;
  applySearch();
}

function applySearch() {
  const query = normalizeSearch(searchInput.value);
  clearSearchBtn.hidden = query.length === 0;
  let visiblePayments = 0;
  const paymentCards = [
    ...banksGrid.querySelectorAll(".payment-card"),
    ...ewalletGrid.querySelectorAll(".payment-card"),
    usdtCard
  ];

  paymentCards.forEach(card => {
    const searchable = normalizeSearch(card.dataset.search || card.textContent);
    const matches = !query || searchable.includes(query);
    card.hidden = !matches;
    if (matches) visiblePayments += 1;
  });

  document.querySelectorAll("#banks-grid, #ewallet-grid").forEach(grid => {
    grid.closest(".section-block").hidden = ![...grid.children].some(card => !card.hidden);
  });
  usdtCard.closest(".section-block").hidden = usdtCard.hidden;

  favoritesGrid.querySelectorAll(".favorite-chip").forEach(chip => {
    chip.hidden = Boolean(query) && !normalizeSearch(chip.dataset.search || chip.textContent).includes(query);
  });
  favoritesSection.hidden = ![...favoritesGrid.children].some(card => !card.hidden);
  searchEmpty.hidden = !query || visiblePayments > 0;
  const resultCount = document.getElementById("search-result-count");
  if (resultCount) {
    resultCount.hidden = !query;
    resultCount.textContent = query ? `找到 ${visiblePayments} 種付款方式` : "";
  }
}

function scrollToPaymentSection(id) {
  const target = document.getElementById(id);
  if (!target || target.hidden) {
    showToast(id === "favorites-section" ? "尚無收藏項目，先點卡片上的星號加入收藏" : "此區塊目前沒有可顯示的付款方式");
    return;
  }
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}
document.querySelectorAll("[data-scroll-target]").forEach(button => {
  button.addEventListener("click", () => scrollToPaymentSection(button.dataset.scrollTarget));
});

function toggleFavorite(paymentId) {
  const card = document.querySelector(`.payment-card[data-payment-id="${CSS.escape(paymentId)}"]`);
  const name = card?.querySelector(".card-name")?.textContent || paymentId;
  if (favorites.has(paymentId)) favorites.delete(paymentId);
  else favorites.add(paymentId);
  saveFavorites();
  renderAll();
  renderFavorites();
  observeCards();
  animateOverview();
  showToast(favorites.has(paymentId) ? `已收藏 ${name}，置頂顯示` : `已取消收藏 ${name}`);
}

/* ---------- Events ---------- */
searchInput.addEventListener("input", applySearch);
clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  applySearch();
  searchInput.focus();
});

document.addEventListener("click", async (e) => {
  const target = e.target;
  const favoriteButton = target.closest(".favorite-toggle");
  if (favoriteButton) {
    toggleFavorite(favoriteButton.dataset.paymentId);
    return;
  }

  const actionButton = target.closest("button[data-action]");
  if (actionButton) {
    const { action, value, code, account } = actionButton.dataset;
    if (action === "copy-account") await copyText(value, "已複製帳號");
    else if (action === "copy-code") await copyText(value, "已複製銀行代碼");
    else if (action === "copy-bank-details") {
      await copyText(`銀行代碼：${code}\n帳號：${account}`, "已複製銀行代碼與帳號");
    } else if (action === "copy-provider") await copyText(value, "已複製業者名稱");
    else if (action === "copy-usdt") await copyText(USDT_ADDRESS, "已複製 USDT 錢包地址");
    return;
  }

  const favoriteChip = target.closest("[data-favorite-jump]");
  if (favoriteChip) {
    const card = document.querySelector(`.payment-card[data-payment-id="${CSS.escape(favoriteChip.dataset.favoriteJump)}"]`);
    if (card && !card.hidden) {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("is-jump-highlight");
      setTimeout(() => card.classList.remove("is-jump-highlight"), 1600);
    }
    return;
  }

  const qrButton = target.closest(".qr-button");
  if (qrButton) {
    openModal(qrButton.dataset.qrFull, qrButton.dataset.qrProvider || "");
    return;
  }
  const qrImage = target.closest("img.payment-qr");
  if (qrImage) openModal(qrImage.dataset.full || qrImage.src, qrImage.dataset.provider || qrImage.alt);
});

/* Modal events */
modalOverlay.addEventListener("click", closeModal);
modalClose.addEventListener("click", closeModal);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && qrModal.getAttribute("aria-hidden") === "false") closeModal();
});

/* Add ripple to all future .ripple buttons through delegation */
document.addEventListener("pointerdown", (e) => {
  const btn = e.target.closest(".ripple");
  if (btn) createRipple({ currentTarget: btn, clientX: e.clientX, clientY: e.clientY });
});

/* IntersectionObserver for card reveal animations */
function setupObservers() {
  if (!("IntersectionObserver" in window)) {
    document.querySelectorAll(".card").forEach(card => card.classList.add("in-view"));
    return;
  }
  cardObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("in-view");
        cardObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  observeCards();
}

function observeCards(root = document) {
  if (!("IntersectionObserver" in window)) {
    root.querySelectorAll(".card").forEach(card => card.classList.add("in-view"));
    return;
  }
  if (!cardObserver) return;
  root.querySelectorAll(".card:not(.in-view)").forEach(card => cardObserver.observe(card));
}

/* Header/hero fade in */
function headerFadeIn() {
  const title = document.querySelector(".brand .site-title");
  const subtitle = document.querySelector(".brand .site-subtitle");
  const heroTitle = document.querySelector(".hero-title");
  const heroSub = document.querySelector(".hero-subtitle");
  setTimeout(() => { title.style.opacity = 1; title.style.transform = "translateY(0)"; }, 220);
  setTimeout(() => { subtitle.style.opacity = 1; subtitle.style.transform = "translateY(0)"; }, 320);
  setTimeout(() => { heroTitle.style.opacity = 1; heroTitle.style.transform = "translateY(0)"; }, 420);
  setTimeout(() => { heroSub.style.opacity = 1; heroSub.style.transform = "translateY(0)"; }, 540);
}


/* ---------- Theme, activity history and dashboard helpers ---------- */
function loadHistory() {
  try {
    const value = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(value) ? value.slice(0, 50) : [];
  } catch { return []; }
}
async function recordActivity(action, item) {
  try {
    const entry = { action, item, at: new Date().toISOString() };
    const history = loadHistory();
    history.unshift(entry);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 50)));
    if (supabaseSession && await ensureSessionFresh()) {
      await sbRequest("/rest/v1/payment_activity", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ action, item_name: item })
      }, true);
      await loadCloudHistory();
    } else renderHistory();
  } catch (error) {
    console.warn("Could not save shared activity history", error);
    renderHistory();
  }
}
async function loadCloudHistory() {
  if (!supabaseSession || !await ensureSessionFresh()) { renderHistory(); return; }
  try {
    const rows = await sbRequest("/rest/v1/payment_activity?select=action,item_name,created_at&order=created_at.desc&limit=50", {}, true);
    const history = rows.map(row => ({ action: row.action, item: row.item_name, at: row.created_at }));
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch (error) { console.warn("Could not load shared history", error); }
  renderHistory();
}
function renderHistory() {
  const target = document.getElementById("admin-history-list");
  if (!target) return;
  target.replaceChildren();
  const history = loadHistory();
  if (!history.length) {
    target.appendChild(createEl("p", { class: "admin-note" }, "尚無操作紀錄"));
    return;
  }
  history.forEach(entry => {
    const dateText = new Intl.DateTimeFormat("zh-TW", {
      timeZone: "Asia/Taipei", dateStyle: "medium", timeStyle: "short"
    }).format(new Date(entry.at));
    target.appendChild(createEl("div", { class: "history-row" },
      createEl("span", { class: "history-dot" }),
      createEl("div", { class: "history-copy" },
        createEl("strong", {}, `${entry.action}：${entry.item}`),
        createEl("small", {}, dateText)
      )
    ));
  });
}
function applyTheme(theme) {
  const selected = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = selected;
  try { localStorage.setItem(THEME_KEY, selected); } catch {}
  const button = document.getElementById("theme-toggle");
  if (button) button.textContent = selected === "dark" ? "☀ 淺色" : "☾ 深色";
}
function initTheme() {
  let saved = "dark";
  try { saved = localStorage.getItem(THEME_KEY) || "dark"; } catch {}
  applyTheme(saved);
  document.getElementById("theme-toggle")?.addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
}
function animateOverview() {
  const counts = {
    "bank-count": BANKS.filter(item => !item.hidden).length,
    "wallet-count": EWALLETS.filter(item => !item.hidden).length,
    "favorite-count": favorites.size
  };
  Object.entries(counts).forEach(([key, target]) => {
    const node = document.querySelector(`[data-count="${key}"]`);
    if (!node) return;
    const start = performance.now();
    const duration = 650;
    const frame = now => {
      const progress = Math.min(1, (now - start) / duration);
      node.textContent = String(Math.round(target * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
document.getElementById("clear-history")?.addEventListener("click", async () => {
  if (!adminMode || !confirm("確定清除所有共用操作歷史？")) return;
  try {
    await sbRequest("/rest/v1/payment_activity?id=not.is.null", { method: "DELETE" }, true);
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
    showToast("共用操作紀錄已清除。");
  } catch (error) { showToast(error.message || "無法清除操作紀錄。"); }
});

/* ---------- Personal admin mode ---------- */
const adminToggle = document.getElementById("admin-toggle");
const adminPanel = document.getElementById("admin-panel");
const adminExit = document.getElementById("admin-exit");
const editor = document.getElementById("payment-editor");
const importFile = document.getElementById("import-file");
const $ = id => document.getElementById(id);

async function requestAdminAccess() {
  try { await signInAdmin(); }
  catch (error) { showToast(error.message || "管理者登入失敗。"); }
}
function enterAdminMode() {
  adminMode = true;
  adminToggle.hidden = false;
  adminPanel.hidden = false;
  adminToggle.textContent = "管理模式 ✓";
  renderAdminLists();
  const activePage = document.querySelector("[data-nav-page].is-active")?.dataset.navPage || "home";
  $("admin-payment-lists").hidden = activePage !== "home";
  if (friendViewerSession) { $("friend-admin-editor").hidden = false; renderFriendRows(); }
  if (document.getElementById("debt-tool") && !document.getElementById("debt-tool").hidden) { $("debt-admin-area").hidden = false; loadDebtRows().catch(e=>showToast(e.message)); }
  adminPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}
function exitAdminMode() {
  adminMode = false;
  sensitiveRevealed = false;
  adminToggle.hidden = true;
  const maskButton = $("toggle-sensitive-mask");
  if (maskButton) { maskButton.textContent = "顯示完整帳號"; maskButton.setAttribute("aria-pressed", "false"); }
  adminPanel.hidden = true;
  editor.hidden = true;
  adminToggle.textContent = "管理模式";
  if ($("friend-admin-editor")) $("friend-admin-editor").hidden = true;
  setSession(null);
  loadCloudPayments().catch(error => console.warn("Could not refresh public view", error));
}
function renderAdminLists() {
  const renderList = (items, type, target) => {
    target.replaceChildren();
    items.forEach((item, index) => {
      const label = `${type === "bank" ? `${item.name} · ${item.code} · ${displayAccount(item.account)}` : item.name}${item.hidden ? " · 已隱藏" : ""}`;
      const row = createEl("div", { class: "admin-list-row" },
        createEl("span", { class: "admin-item-label" }, label),
        createEl("span", { class: "admin-item-actions" },
          createEl("button", { class: "btn btn-secondary", type: "button", dataset: { adminAction: "toggle-hidden", type, index } }, item.hidden ? "顯示" : "隱藏"),
          createEl("button", { class: "btn btn-secondary", type: "button", dataset: { adminAction: "edit", type, index } }, "編輯"),
          createEl("button", { class: "btn btn-danger", type: "button", dataset: { adminAction: "delete", type, index } }, "刪除")
        )
      );
      target.appendChild(row);
    });
    if (!items.length) target.appendChild(createEl("p", { class: "admin-note" }, "尚無項目。"));
  };
  renderList(BANKS, "bank", $("admin-banks-list"));
  renderList(EWALLETS, "wallet", $("admin-wallets-list"));
}
function openEditor(type, index = -1) {
  editor.reset();
  $("editor-type").value = type;
  $("editor-original-id").value = index;
  const isBank = type === "bank";
  $("bank-code-wrap").hidden = !isBank;
  $("bank-account-wrap").hidden = !isBank;
  $("editor-title").textContent = `${index < 0 ? "新增" : "編輯"}${isBank ? "銀行" : "電子支付"}`;
  const item = index < 0 ? null : (isBank ? BANKS[index] : EWALLETS[index]);
  $("editor-name").value = item?.name || "";
  $("editor-code").value = item?.code || "";
  $("editor-account").value = item?.account || "";
  $("editor-image-status").textContent = item?.image ? "若未選擇新圖片，將保留現有 QR 圖片。" : "尚未選擇 QR 圖片。";
  editor.hidden = false;
  editor.scrollIntoView({ behavior: "smooth", block: "center" });
}
function readImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve("");
    if (!["image/jpeg", "image/png"].includes(file.type)) return reject(new Error("圖片只支援 JPG 或 PNG。"));
    if (file.size > 1.5 * 1024 * 1024) return reject(new Error("圖片請小於 1.5 MB。"));
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("無法讀取圖片。"));
    reader.readAsDataURL(file);
  });
}
adminToggle.addEventListener("click", () => adminMode ? exitAdminMode() : requestAdminAccess());
$("admin-footer-link")?.addEventListener("click", () => adminMode ? exitAdminMode() : requestAdminAccess());
if (new URLSearchParams(location.search).get("admin") === "1") adminToggle.hidden = false;
$("toggle-sensitive-mask")?.addEventListener("click", () => {
  sensitiveRevealed = !sensitiveRevealed;
  const button = $("toggle-sensitive-mask");
  button.textContent = sensitiveRevealed ? "隱藏完整帳號" : "顯示完整帳號";
  button.setAttribute("aria-pressed", String(sensitiveRevealed));
  renderAdminLists();
  if (typeof renderFriendRows === "function") renderFriendRows();
});
adminExit.addEventListener("click", exitAdminMode);
$("add-bank").addEventListener("click", () => openEditor("bank"));
$("add-wallet").addEventListener("click", () => openEditor("wallet"));
$("editor-cancel").addEventListener("click", () => { editor.hidden = true; });
$("admin-banks-list").addEventListener("click", handleAdminListAction);
$("admin-wallets-list").addEventListener("click", handleAdminListAction);
async function handleAdminListAction(event) {
  const button = event.target.closest("button[data-admin-action]");
  if (!button || !adminMode) return;
  const { adminAction, type, index } = button.dataset;
  const list = type === "bank" ? BANKS : EWALLETS;
  const itemIndex = Number(index);
  const item = list[itemIndex];
  if (!item) return;
  try {
    if (adminAction === "edit") openEditor(type, itemIndex);
    if (adminAction === "toggle-hidden") {
      await setCloudVisibility(item, item.hidden);
      await recordActivity(item.hidden ? "重新顯示" : "全站隱藏", item.name);
      showToast(item.hidden ? "已向所有訪客隱藏。" : "已向所有訪客重新顯示。");
    }
    if (adminAction === "delete") {
      if (!confirm(`確定永久刪除「${item.name}」？此操作會影響所有訪客。`)) return;
      await deleteCloudPayment(item);
      await recordActivity("刪除", item.name);
      showToast("已從全站刪除。");
    }
    renderAdminLists();
  } catch (error) { showToast(error.message || "雲端操作失敗。"); }
}
editor.addEventListener("submit", async event => {
  event.preventDefault();
  if (!adminMode || !supabaseSession) return;
  const type = $("editor-type").value;
  const index = Number($("editor-original-id").value);
  const isBank = type === "bank";
  const name = $("editor-name").value.trim();
  const code = $("editor-code").value.trim();
  const account = $("editor-account").value.trim();
  if (!name || (isBank && (!code || !account))) { showToast("請填寫必要欄位。"); return; }
  try {
    const list = isBank ? BANKS : EWALLETS;
    const duplicate = list.some((entry, i) => i !== index && (isBank ? entry.code === code : entry.name.toLocaleLowerCase() === name.toLocaleLowerCase()));
    if (duplicate) { showToast(isBank ? "銀行代碼已存在。" : "電子支付名稱已存在。"); return; }
    const file = $("editor-image").files[0];
    await saveCloudPayment(type, index, { name, code, account }, file);
    editor.hidden = true;
    editor.reset();
    await recordActivity(index < 0 ? "新增" : "編輯", name);
    renderAdminLists();
    showToast("已儲存至共用資料庫，所有訪客都會看到更新。");
  } catch (error) { showToast(error.message || "無法儲存資料。"); }
});

$("export-data").addEventListener("click", () => {
  const backup = {
    format: "payment-hub-personal-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    banks: BANKS,
    ewallets: EWALLETS
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = createEl("a", { href: url, download: "payment-hub-backup.json" });
  document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  showToast("備份已匯出。");
});
$("import-data").addEventListener("click", () => importFile.click());
function backupKeyOf(item, type) {
  return type === "bank" ? `bank:${String(item.code || "").trim()}` : `wallet:${String(item.name || "").trim().toLocaleLowerCase()}`;
}
function diffBackup(current, incoming) {
  const summarize = (currentList, incomingList, type) => {
    const currentMap = new Map(currentList.map(item => [backupKeyOf(item, type), item]));
    const incomingMap = new Map(incomingList.map(item => [backupKeyOf(item, type), item]));
    let added = 0, modified = 0, removed = 0, unchanged = 0;
    incomingMap.forEach((item, key) => {
      if (!currentMap.has(key)) added += 1;
      else if (JSON.stringify(currentMap.get(key)) !== JSON.stringify(item)) modified += 1;
      else unchanged += 1;
    });
    currentMap.forEach((item, key) => { if (!incomingMap.has(key)) removed += 1; });
    return { added, modified, removed, unchanged };
  };
  const banks = summarize(current.banks, incoming.banks, "bank");
  const wallets = summarize(current.ewallets, incoming.ewallets, "wallet");
  return {
    added: banks.added + wallets.added,
    modified: banks.modified + wallets.modified,
    removed: banks.removed + wallets.removed,
    unchanged: banks.unchanged + wallets.unchanged
  };
}
function downloadBackupFile(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = createEl("a", { href: url, download: filename });
  document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
}
importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  if (!file) return;
  const previousData = personalData;
  const previousStored = localStorage.getItem(PERSONAL_DATA_KEY);
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== "payment-hub-personal-backup" || !Array.isArray(data.banks) || !Array.isArray(data.ewallets)) {
      throw new Error("這不是有效的 Payment Hub 備份檔。");
    }
    const validItem = item => item && typeof item === "object" && typeof item.name === "string" && item.name.trim();
    if (!data.banks.every(validItem) || !data.ewallets.every(validItem)) {
      throw new Error("備份檔中有格式不正確的付款方式，已取消匯入。");
    }
    const incoming = { banks: data.banks, ewallets: data.ewallets };
    const diff = diffBackup(previousData, incoming);
    const preview = [
      "匯入預覽（僅取代此瀏覽器保存的付款資料，不會直接修改雲端資料庫）：",
      `新增 ${diff.added} 筆、修改 ${diff.modified} 筆、刪除 ${diff.removed} 筆、未變更 ${diff.unchanged} 筆。`,
      "匯入前會自動下載目前資料的備份檔，並保留一份還原快照。",
      "確定要匯入嗎？"
    ].join("\n");
    if (!confirm(preview)) return;
    // Automatic pre-import backup: downloadable file + localStorage snapshot for rollback.
    downloadBackupFile({
      format: "payment-hub-personal-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      banks: previousData.banks,
      ewallets: previousData.ewallets
    }, "payment-hub-backup-before-import.json");
    try {
      localStorage.setItem("payment-hub-pre-import-backup-v1", JSON.stringify({
        savedAt: new Date().toISOString(), banks: previousData.banks, ewallets: previousData.ewallets
      }));
    } catch (snapshotError) { console.warn("Pre-import snapshot could not be saved", snapshotError); }
    personalData = incoming;
    if (!persistPersonalData()) throw new Error("匯入失敗：瀏覽器儲存空間不足，已還原匯入前資料。");
    recordActivity("匯入備份", "付款資料"); syncPaymentData(); renderAdminLists(); animateOverview(); showToast("備份已匯入（僅此瀏覽器）。");
  } catch (error) {
    // Roll back so a failed import never leaves partial data behind.
    personalData = previousData;
    try {
      if (previousStored === null) localStorage.removeItem(PERSONAL_DATA_KEY);
      else localStorage.setItem(PERSONAL_DATA_KEY, previousStored);
    } catch (rollbackError) { console.warn("Import rollback storage failed", rollbackError); }
    showToast(error.message || "無法匯入備份。");
  }
  finally { importFile.value = ""; }
});


/* ---------- Live date and time (Taiwan) ---------- */
function startLiveClock() {
  const dateNode = document.getElementById("live-date");
  const timeNode = document.getElementById("live-time");
  if (!dateNode || !timeNode) return;
  const dateFormatter = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit",
    day: "2-digit", weekday: "long"
  });
  const timeFormatter = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit",
    second: "2-digit", hourCycle: "h23"
  });
  const update = () => {
    const now = new Date();
    dateNode.textContent = dateFormatter.format(now);
    timeNode.textContent = timeFormatter.format(now);
    timeNode.dateTime = now.toISOString();
  };
  update();
  window.setInterval(update, 1000);
}

/* ---------- Private friends directory (separate viewer session) ---------- */
const FRIEND_VIEWER_EMAIL = "payment-viewer@payment-hub.local";
const FRIEND_VIEWER_SESSION_KEY = "payment-hub-friend-viewer-session-v1";
let friendViewerSession = null;
let friendRows = [];
const FRIENDS_TABLE = "friend_bank_accounts";
function loadFriendViewerSession() {
  try { friendViewerSession = JSON.parse(sessionStorage.getItem(FRIEND_VIEWER_SESSION_KEY) || "null"); }
  catch { friendViewerSession = null; }
}
function saveFriendViewerSession(session) {
  friendViewerSession = session;
  if (session) sessionStorage.setItem(FRIEND_VIEWER_SESSION_KEY, JSON.stringify(session));
  else sessionStorage.removeItem(FRIEND_VIEWER_SESSION_KEY);
}
async function friendRequest(path, options = {}, admin = false) {
  const useAdminToken = admin || (adminMode && supabaseSession?.access_token);
  const token = useAdminToken ? supabaseSession?.access_token : friendViewerSession?.access_token;
  if (!token) throw new Error("請先登入親友轉帳資料。");
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, ...(options.headers || {}) }
  });
  const raw = await response.text();
  let data = null; try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) throw new Error(data?.message || data?.hint || `資料庫請求失敗 (${response.status})`);
  return data;
}
async function loadFriendRows() {
  friendRows = await friendRequest(`/rest/v1/${FRIENDS_TABLE}?select=*&order=name.asc`);
  renderFriendRows();
}
function renderFriendRows() {
  const list = $("friend-list"); if (!list) return;
  list.replaceChildren();
  const q = ($("friend-search")?.value || "").trim().toLowerCase();
  const rows = friendRows.filter(r => (r.is_active || adminMode) &&
    [r.name,r.bank_name,r.bank_code,r.branch_name,r.account_number,r.note].join(" ").toLowerCase().includes(q));
  if (!rows.length) { list.append(makeEmptyState(q ? "找不到符合搜尋的親友資料，換個關鍵字試試。" : "尚無親友資料。管理員登入後可在下方表單新增。")); return; }
  rows.forEach(row => {
    const card = createEl("article",{class:"friend-card"});
    const top = createEl("div",{class:"tool-heading"},
      createEl("div",{},createEl("h3",{},row.name),createEl("p",{class:"muted"},`${row.bank_name || ""}${row.bank_code ? ` · ${row.bank_code}` : ""}${row.branch_name ? ` · ${row.branch_name}` : ""}`))
    );
    const account = createEl("strong",{class:"friend-account"},displayAccount(row.account_number));
    const actions = createEl("div",{class:"editor-actions"});
    actions.append(createEl("button",{class:"btn btn-secondary",type:"button",onclick:()=>copyText(row.account_number || "","已複製銀行帳號")},"複製帳號"));
    let revealed = sensitiveRevealed;
    const revealButton = createEl("button",{class:"btn btn-secondary",type:"button","aria-pressed":String(revealed),onclick:()=>{
      revealed = !revealed;
      account.textContent = revealed ? (row.account_number || "") : maskAccount(row.account_number);
      revealButton.textContent = revealed ? "隱藏帳號" : "顯示帳號";
      revealButton.setAttribute("aria-pressed", String(revealed));
    }},revealed ? "隱藏帳號" : "顯示帳號");
    actions.append(revealButton);
    if (adminMode) {
      actions.append(createEl("button",{class:"btn btn-secondary",type:"button",onclick:()=>fillFriendForm(row)},"編輯"));
      actions.append(createEl("button",{class:"btn btn-danger",type:"button",onclick:()=>deleteFriendRow(row)},"刪除"));
    }
    card.append(top,account);
    if (row.note) card.append(createEl("p",{class:"muted"},row.note));
    card.append(actions); list.append(card);
  });
}
function fillFriendForm(row) {
  $("friend-id").value=row.id; $("friend-name").value=row.name||""; $("friend-bank").value=row.bank_name||"";
  $("friend-code").value=row.bank_code||""; $("friend-branch").value=row.branch_name||"";
  $("friend-account").value=row.account_number||""; $("friend-note").value=row.note||"";
  $("friend-active").checked=!!row.is_active; $("friend-form-title").textContent="編輯親友帳戶";
  $("friend-admin-editor").scrollIntoView({behavior:"smooth",block:"center"});
}
function resetFriendForm() {
  $("friend-form")?.reset(); $("friend-id").value=""; $("friend-active").checked=true;
  $("friend-form-title").textContent="新增親友帳戶";
}
async function deleteFriendRow(row) {
  if (!confirm(`確定刪除「${row.name}」的銀行資料？`)) return;
  try { await friendRequest(`/rest/v1/${FRIENDS_TABLE}?id=eq.${encodeURIComponent(row.id)}`,{method:"DELETE"},true); await loadFriendRows(); showToast("親友資料已刪除。"); }
  catch(e){showToast(e.message);}
}
async function enterFriendDirectory(password) {
  const message=$("friend-login-message"); message.textContent="驗證中…";
  const session=await sbRequest("/auth/v1/token?grant_type=password",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email:FRIEND_VIEWER_EMAIL,password})
  });
  saveFriendViewerSession(session);
  await loadFriendRows();
  $("friend-login").hidden=true; $("friend-content").hidden=false;
  $("friend-admin-editor").hidden=!adminMode;
  message.textContent="";
}

/* ---------- Debt reminder: public submission + admin-only records ---------- */
const DEBT_TABLE = "debt_reminders";
let debtRows = [];
let debtFilter = "all";
async function submitDebtReminder(payload) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/clever-action`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` },
    body: JSON.stringify(payload)
  });
  const raw = await response.text(); let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { message: raw }; }
  if (!response.ok) throw new Error(data?.error || data?.message || `送出失敗 (${response.status})`);
  return data;
}
function moneyTwd(value) { return `NT$ ${Number(value || 0).toLocaleString("zh-TW")}`; }
function formatDebtDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("zh-TW", { timeZone:"Asia/Taipei", year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23" }).format(new Date(value));
}
async function loadDebtRows() {
  if (!adminMode || !supabaseSession || !await ensureSessionFresh()) throw new Error("請先登入管理帳號。");
  debtRows = await sbRequest(`/rest/v1/${DEBT_TABLE}?select=*&order=created_at.desc`, {}, true);
  renderDebtAdmin();
  await loadReceivables();
}
function renderDebtAdmin() {
  const pending = debtRows.filter(row => row.status === "pending");
  const paid = debtRows.filter(row => row.status === "paid");
  $("debt-pending-count").textContent = pending.length;
  $("debt-pending-total").textContent = moneyTwd(pending.reduce((sum,row)=>sum+Number(row.amount||0),0));
  $("debt-paid-count").textContent = paid.length;
  const list = $("debt-record-list"); list.replaceChildren();
  const rows = debtRows.filter(row => debtFilter === "all" || row.status === debtFilter);
  if (!rows.length) { list.append(makeEmptyState(debtRows.length ? "此分類目前沒有紀錄，切換上方篩選查看其他狀態。" : "尚無欠款提醒。有人送出提醒後會出現在這裡。", "重新整理", () => loadDebtRows().catch(e => showToast(e.message)))); return; }
  rows.forEach(row => {
    const card = createEl("article",{class:"debt-record"});
    const top = createEl("div",{class:"debt-record-top"},
      createEl("strong",{},row.sender_name),
      createEl("span",{class:`debt-status${row.status === "paid" ? " paid" : ""}`},row.status === "paid" ? "✓ 已還款" : "待還款")
    );
    const subject = createEl("div",{},row.subject);
    const amount = createEl("div",{class:"debt-record-amount"},moneyTwd(row.amount));
    const meta = createEl("div",{class:"debt-record-meta"},`通知時間：${formatDebtDate(row.created_at)}`);
    card.append(top,subject,amount);
    if (row.note) card.append(createEl("p",{class:"muted"},row.note));
    card.append(meta);
    const actions = createEl("div",{class:"debt-record-actions"});
    const toggle = createEl("button",{type:"button",onclick:()=>updateDebtStatus(row)},row.status === "paid" ? "改回待還款" : "標記已還款");
    const edit = createEl("button",{type:"button",onclick:()=>editDebtRecord(row)},"編輯");
    const del = createEl("button",{type:"button",class:"danger",onclick:()=>deleteDebtRecord(row)},"刪除");
    actions.append(toggle,edit,del); card.append(actions); list.append(card);
  });
}
/* ---------- Admin receivables: people who owe the administrator ---------- */
const RECEIVABLE_TABLE = "debt_receivables";
let receivableRows = [];
let receivableFilter = "all";
let debtAdminView = "owed-to-me";
function localDateString(date = new Date()) {
  const y = date.getFullYear(); const m = String(date.getMonth()+1).padStart(2,"0"); const d = String(date.getDate()).padStart(2,"0");
  return `${y}-${m}-${d}`;
}
function dateOnlyDiff(from, to = localDateString()) {
  if (!from) return 0;
  const a = new Date(`${from}T00:00:00`); const b = new Date(`${to}T00:00:00`);
  return Math.floor((b-a)/86400000);
}
function formatDateOnly(value) {
  if (!value) return "未設定";
  const [y,m,d] = String(value).slice(0,10).split("-");
  return `${y}/${m}/${d}`;
}
async function loadReceivables() {
  if (!adminMode || !supabaseSession || !await ensureSessionFresh()) return;
  receivableRows = await sbRequest(`/rest/v1/${RECEIVABLE_TABLE}?select=*&order=borrowed_at.desc,created_at.desc`, {}, true);
  renderReceivables();
}
function renderReceivables() {
  const pending = receivableRows.filter(row => row.status !== "paid");
  const paid = receivableRows.filter(row => row.status === "paid");
  $("receivable-pending-count").textContent = pending.length;
  $("receivable-pending-total").textContent = moneyTwd(pending.reduce((sum,row)=>sum+Number(row.amount||0),0));
  $("receivable-paid-count").textContent = paid.length;
  const list = $("receivable-record-list"); list.replaceChildren();
  const rows = receivableRows.filter(row => receivableFilter === "all" || (receivableFilter === "paid" ? row.status === "paid" : row.status !== "paid"));
  if (!rows.length) { list.append(makeEmptyState(receivableRows.length ? "此分類目前沒有紀錄，切換上方篩選查看其他狀態。" : "尚無他人欠款紀錄。點「新增欠款」記錄第一筆。", receivableRows.length ? null : "＋ 新增欠款", () => $("receivable-add")?.click())); return; }
  rows.forEach(row => {
    const card = createEl("article",{class:"debt-record"});
    const overdue = row.status !== "paid" && row.due_date && dateOnlyDiff(row.due_date) > 0;
    const dueToday = row.status !== "paid" && row.due_date && dateOnlyDiff(row.due_date) === 0;
    const duration = Math.max(0,dateOnlyDiff(row.borrowed_at));
    const statusText = row.status === "paid" ? "✓ 已收回" : overdue ? `逾期 ${dateOnlyDiff(row.due_date)} 天` : dueToday ? "今日到期" : "未收回";
    const top = createEl("div",{class:"debt-record-top"},createEl("strong",{},row.person_name),createEl("span",{class:`debt-status${row.status === "paid" ? " paid" : overdue ? " overdue" : ""}`},statusText));
    card.append(top,createEl("div",{},row.subject),createEl("div",{class:"debt-record-amount"},moneyTwd(row.amount)));
    card.append(createEl("div",{class:"debt-record-meta"},`欠款日期：${formatDateOnly(row.borrowed_at)}｜已經過 ${duration} 天`));
    card.append(createEl("div",{class:"debt-record-meta"},`預計還款：${formatDateOnly(row.due_date)}`));
    if(row.note) card.append(createEl("p",{class:"muted"},row.note));
    const actions=createEl("div",{class:"debt-record-actions"});
    actions.append(createEl("button",{type:"button",onclick:()=>toggleReceivableStatus(row)},row.status === "paid" ? "改回未收回" : "標記已收回"));
    actions.append(createEl("button",{type:"button",onclick:()=>editReceivable(row)},"編輯"));
    actions.append(createEl("button",{type:"button",class:"danger",onclick:()=>deleteReceivable(row)},"刪除"));
    card.append(actions); list.append(card);
  });
}
function resetReceivableForm() {
  $("receivable-form").reset(); $("receivable-id").value=""; $("receivable-date").value=localDateString();
  $("receivable-form-title").textContent="新增他人欠款"; $("receivable-error").textContent=""; $("receivable-form").hidden=true;
}
function editReceivable(row) {
  $("receivable-id").value=row.id; $("receivable-person").value=row.person_name||""; $("receivable-subject").value=row.subject||"";
  $("receivable-amount").value=String(row.amount||""); $("receivable-date").value=row.borrowed_at||localDateString();
  $("receivable-due").value=row.due_date||""; $("receivable-note").value=row.note||"";
  $("receivable-form-title").textContent="編輯他人欠款"; $("receivable-error").textContent=""; $("receivable-form").hidden=false;
  $("receivable-form").scrollIntoView({behavior:"smooth",block:"center"});
}
async function toggleReceivableStatus(row) {
  const next=row.status === "paid" ? "pending" : "paid";
  try { await sbRequest(`/rest/v1/${RECEIVABLE_TABLE}?id=eq.${encodeURIComponent(row.id)}`,{method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify({status:next,updated_at:new Date().toISOString()})},true); await loadReceivables(); showToast(next === "paid" ? "已標記為收款完成。" : "已改回未收回。"); }
  catch(e){showToast(e.message||"更新失敗。");}
}
async function deleteReceivable(row) {
  if(!confirm(`確定刪除「${row.person_name}－${row.subject}」這筆紀錄？`)) return;
  try { await sbRequest(`/rest/v1/${RECEIVABLE_TABLE}?id=eq.${encodeURIComponent(row.id)}`,{method:"DELETE"},true); await loadReceivables(); showToast("他人欠款紀錄已刪除。"); }
  catch(e){showToast(e.message||"刪除失敗。");}
}
$("receivable-add")?.addEventListener("click",()=>{resetReceivableForm();$("receivable-form").hidden=false;$("receivable-form").scrollIntoView({behavior:"smooth",block:"center"});});
$("receivable-cancel")?.addEventListener("click",resetReceivableForm);
$("receivable-form")?.addEventListener("submit",async e=>{
  e.preventDefault(); if(!adminMode || !supabaseSession){showToast("請先登入管理帳號。");return;}
  const id=$("receivable-id").value;
  const payload={person_name:$("receivable-person").value.trim(),subject:$("receivable-subject").value.trim(),amount:Number($("receivable-amount").value),borrowed_at:$("receivable-date").value,due_date:$("receivable-due").value||null,note:$("receivable-note").value.trim(),updated_at:new Date().toISOString()};
  if(!payload.person_name||!payload.subject||!Number.isFinite(payload.amount)||payload.amount<=0||!payload.borrowed_at){$("receivable-error").textContent="請確認姓名、項目、金額及欠款日期皆已正確填寫。";return;}
  if(payload.due_date && payload.due_date < payload.borrowed_at){$("receivable-error").textContent="預計還款日不可早於欠款日期。";return;}
  const save=$("receivable-save");save.disabled=true;save.textContent="儲存中…";
  try { await sbRequest(`/rest/v1/${RECEIVABLE_TABLE}${id?`?id=eq.${encodeURIComponent(id)}`:""}`,{method:id?"PATCH":"POST",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify(payload)},true); resetReceivableForm(); await loadReceivables(); showToast(id?"欠款紀錄已更新。":"已新增他人欠款紀錄。"); }
  catch(err){$("receivable-error").textContent=err.message||"儲存失敗，請確認已執行資料庫更新 SQL。";}
  finally{save.disabled=false;save.textContent="儲存紀錄";}
});
document.querySelectorAll("[data-receivable-filter]").forEach(button=>button.addEventListener("click",()=>{receivableFilter=button.dataset.receivableFilter;document.querySelectorAll("[data-receivable-filter]").forEach(b=>b.classList.toggle("is-active",b===button));renderReceivables();}));
document.querySelectorAll("[data-debt-view]").forEach(button=>button.addEventListener("click",()=>{debtAdminView=button.dataset.debtView;document.querySelectorAll("[data-debt-view]").forEach(b=>b.classList.toggle("is-active",b===button));$("receivable-admin-area").hidden=debtAdminView!=="owed-to-me";$("reminder-admin-area").hidden=debtAdminView!=="i-owe";}));

async function updateDebtStatus(row) {
  const next = row.status === "paid" ? "pending" : "paid";
  try { await sbRequest(`/rest/v1/${DEBT_TABLE}?id=eq.${encodeURIComponent(row.id)}`,{method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify({status:next,updated_at:new Date().toISOString()})},true); await loadDebtRows(); showToast(next === "paid" ? "已標記為還款完成。" : "已改回待還款。"); }
  catch(e){showToast(e.message || "更新失敗。");}
}
let editingDebtId = null;
function closeDebtEditModal() {
  const modal = $("debt-edit-modal");
  if (!modal) return;
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  editingDebtId = null;
}
function editDebtRecord(row) {
  editingDebtId = row.id;
  $("debt-edit-sender").value = row.sender_name || "";
  $("debt-edit-subject").value = row.subject || "";
  $("debt-edit-amount").value = String(row.amount ?? "");
  $("debt-edit-note").value = row.note || "";
  $("debt-edit-error").textContent = "";
  const modal = $("debt-edit-modal");
  modal.classList.add("is-open");
  modal.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => $("debt-edit-sender").focus());
}
$("debt-edit-form")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!editingDebtId) return;
  const sender = $("debt-edit-sender").value.trim();
  const subject = $("debt-edit-subject").value.trim();
  const amount = Number($("debt-edit-amount").value);
  const note = $("debt-edit-note").value.trim();
  const error = $("debt-edit-error");
  if (!sender || !subject || !Number.isFinite(amount) || amount <= 0 || amount > 1000000000) {
    error.textContent = "請確認提交人、欠款項目及金額皆填寫正確。";
    return;
  }
  if (sender.length > 80 || subject.length > 200 || note.length > 1000) {
    error.textContent = "欄位內容超過字數限制。";
    return;
  }
  const save = $("debt-edit-save");
  save.disabled = true;
  save.textContent = "儲存中…";
  error.textContent = "";
  try {
    await sbRequest(`/rest/v1/${DEBT_TABLE}?id=eq.${encodeURIComponent(editingDebtId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ sender_name: sender, subject, amount, note, updated_at: new Date().toISOString() })
    }, true);
    closeDebtEditModal();
    await loadDebtRows();
    showToast("欠款提醒已更新。");
  } catch (e) {
    error.textContent = e.message || "更新失敗，請稍後再試。";
  } finally {
    save.disabled = false;
    save.textContent = "一次儲存修改";
  }
});
document.querySelectorAll("[data-debt-edit-close]").forEach(button => button.addEventListener("click", closeDebtEditModal));
document.addEventListener("keydown", event => { if (event.key === "Escape" && $("debt-edit-modal")?.classList.contains("is-open")) closeDebtEditModal(); });
async function deleteDebtRecord(row) {
  if (!confirm(`確定刪除「${row.sender_name}－${row.subject}」這筆提醒？`)) return;
  try { await sbRequest(`/rest/v1/${DEBT_TABLE}?id=eq.${encodeURIComponent(row.id)}`,{method:"DELETE"},true); await loadDebtRows(); showToast("欠款提醒已刪除。"); }
  catch(e){showToast(e.message || "刪除失敗。");}
}
$("debt-submit-form")?.addEventListener("submit",async e=>{
  e.preventDefault();
  const button=$("debt-submit"); const message=$("debt-submit-message");
  if ($("debt-website").value) return;
  const payload={sender_name:$("debt-sender").value.trim(),subject:$("debt-subject").value.trim(),amount:Number($("debt-amount").value),note:$("debt-note").value.trim(),website:$("debt-website").value};
  if(!payload.sender_name || !payload.subject || !Number.isFinite(payload.amount) || payload.amount<=0){message.textContent="請完整填寫姓名、欠款事項及有效金額。";return;}
  button.disabled=true; button.textContent="送出中…"; message.textContent="正在送出提醒…";
  try { await submitDebtReminder(payload); $("debt-submit-form").reset(); message.textContent="提醒已成功送出，管理者將收到 Email 通知。"; showToast("欠款提醒已送出。"); }
  catch(err){ message.textContent=`${err.message}。若畫面顯示資料已保存但郵件失敗，請勿重複提交，管理者可登入後查看紀錄。`; }
  finally {button.disabled=false;button.textContent="✉ 送出欠款提醒";}
});
$("debt-reload")?.addEventListener("click",()=>loadDebtRows().catch(e=>showToast(e.message)));
document.querySelectorAll("[data-debt-filter]").forEach(button=>button.addEventListener("click",()=>{debtFilter=button.dataset.debtFilter;document.querySelectorAll("[data-debt-filter]").forEach(b=>b.classList.toggle("is-active",b===button));renderDebtAdmin();}));

function setActiveAppNav(page) {
  document.querySelectorAll("[data-nav-page]").forEach(button=>{
    const active=button.dataset.navPage===page;
    button.classList.toggle("is-active",active);
    if(active) button.setAttribute("aria-current","page"); else button.removeAttribute("aria-current");
  });
}
function openTool(name) {
  setActiveAppNav(name);
  const homeOverview = document.querySelector(".overview-strip");
  const homeHero = document.querySelector(".hero");
  if (homeOverview) homeOverview.hidden = true;
  if (homeHero) homeHero.hidden = true;
  if (adminMode && $("admin-payment-lists")) $("admin-payment-lists").hidden = name !== "home";
  document.querySelectorAll(".tool-panel").forEach(el=>el.hidden=true);
  document.getElementById(`${name}-tool`).hidden=false;
  if(name==="friends" && (friendViewerSession || adminMode)){ loadFriendRows().then(()=>{ $("friend-login").hidden=true; $("friend-content").hidden=false; $("friend-admin-editor").hidden=!adminMode; }).catch(err=>{ if(!adminMode) saveFriendViewerSession(null); console.warn(err); }); }
  if(name==="market") { renderMarketCards(); if(!Object.keys(marketQuotes).length) loadMarketQuotes(); loadDrawResults(); }
  if(name==="debt") {
    $("debt-admin-area").hidden=!adminMode;
    if(adminMode) loadDebtRows().catch(err=>showToast(err.message || "無法讀取欠款紀錄。"));
  }
  document.querySelector(".sections").hidden=true;
  document.querySelector(".search-panel").hidden=true;
  document.getElementById("search-empty").hidden=true;
  const searchCount=document.getElementById("search-result-count"); if(searchCount)searchCount.hidden=true;
  const steps=document.querySelector(".payment-steps"); if(steps)steps.hidden=true;
  const share=document.getElementById("share-panel"); if(share)share.hidden=true;
  const payReq=document.getElementById("pay-request"); if(payReq)payReq.hidden=true;
  window.scrollTo({top:0,behavior:"auto"});
}
function closeTools() {
  const homeOverview = document.querySelector(".overview-strip");
  const homeHero = document.querySelector(".hero");
  if (homeOverview) homeOverview.hidden = false;
  if (homeHero) homeHero.hidden = false;
  if (adminMode && $("admin-payment-lists")) $("admin-payment-lists").hidden = false;
  document.querySelectorAll(".tool-panel").forEach(el=>el.hidden=true);
  document.querySelector(".sections").hidden=false;
  document.querySelector(".search-panel").hidden=false;
  const steps=document.querySelector(".payment-steps"); if(steps)steps.hidden=false;
  const share=document.getElementById("share-panel"); if(share)share.hidden=false;
  if (typeof renderSharePanel === "function") renderSharePanel();
  if (typeof applySearch === "function") applySearch();
  setActiveAppNav("home");
  window.scrollTo({top:0,behavior:"auto"});
}
document.querySelectorAll("[data-nav-page]").forEach(button=>button.addEventListener("click",()=>{
  const page=button.dataset.navPage;
  if(page==="home") closeTools(); else openTool(page);
}));
document.querySelectorAll("[data-open-tool]").forEach(b=>b.addEventListener("click",()=>openTool(b.dataset.openTool)));
document.querySelectorAll("[data-close-tool]").forEach(b=>b.addEventListener("click",closeTools));
$("friend-login-btn")?.addEventListener("click",async()=>{
  const pw=$("friend-password").value;
  if(!pw){$("friend-login-message").textContent="請輸入共用密碼。";return;}
  try{await enterFriendDirectory(pw);}catch(e){$("friend-login-message").textContent="登入失敗，請確認共用密碼。";console.warn(e);}
});
$("friend-password")?.addEventListener("keydown",e=>{if(e.key==="Enter")$("friend-login-btn").click();});
$("friend-logout")?.addEventListener("click",()=>{saveFriendViewerSession(null);friendRows=[];$("friend-content").hidden=true;$("friend-login").hidden=false;$("friend-password").value="";});
$("friend-search")?.addEventListener("input",renderFriendRows);
$("friend-form-reset")?.addEventListener("click",resetFriendForm);
$("friend-form")?.addEventListener("submit",async e=>{
  e.preventDefault(); if(!adminMode || !supabaseSession){showToast("請先以管理員身分登入，再管理親友資料。");return;}
  const id=$("friend-id").value;
  const payload={name:$("friend-name").value.trim(),bank_name:$("friend-bank").value.trim(),bank_code:$("friend-code").value.trim(),branch_name:$("friend-branch").value.trim(),account_number:$("friend-account").value.trim(),note:$("friend-note").value.trim(),is_active:$("friend-active").checked};
  try{
    await friendRequest(`/rest/v1/${FRIENDS_TABLE}${id?`?id=eq.${encodeURIComponent(id)}`:""}`,{method:id?"PATCH":"POST",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify(payload)},true);
    resetFriendForm(); await loadFriendRows(); showToast("親友資料已儲存。");
  }catch(err){showToast(err.message||"儲存失敗。");}
});

/* ---------- Taiwan Bank exchange rates ---------- */
let fxRates = {};
let fxUpdatedAt = "";
let fxSourceLabel = "";
const FX_CURRENCY_NAMES = {USD:"美金",JPY:"日圓",KRW:"韓元",AUD:"澳幣",CNY:"人民幣"};

async function fetchBotCsv() {
  const target = "https://rate.bot.com.tw/xrt/flcsv/0/day";
  const urls = [
    target,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`
  ];
  let lastError;
  for (const url of urls) {
    try {
      const res = await fetch(url, {cache:"no-store"});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const csv = await res.text();
      if (!csv.includes("日圓") && !csv.includes("美金")) throw new Error("回傳內容不是台銀匯率 CSV");
      return csv;
    } catch (err) { lastError = err; }
  }
  throw lastError || new Error("無法取得台銀匯率");
}

async function fetchReferenceRates() {
  const res = await fetch("https://open.er-api.com/v6/latest/TWD", {cache:"no-store"});
  if (!res.ok) throw new Error(`參考匯率服務 HTTP ${res.status}`);
  const data = await res.json();
  if (data.result !== "success" || !data.rates) throw new Error("參考匯率資料格式錯誤");
  const out = {};
  for (const code of Object.keys(FX_CURRENCY_NAMES)) {
    const perTwd = Number(data.rates[code]);
    if (!Number.isFinite(perTwd) || perTwd <= 0) continue;
    // Public market reference rate only; not a bank buy/sell quote.
    const twdPerUnit = 1 / perTwd;
    out[code] = {cashBuy:twdPerUnit, cashSell:twdPerUnit, spotBuy:twdPerUnit, spotSell:twdPerUnit, reference:true};
  }
  if (!Object.keys(out).length) throw new Error("沒有可用的參考匯率");
  return out;
}

async function loadFxRates() {
  const detail = $("fx-rate-detail");
  const result = $("fx-result");
  if (detail) detail.textContent = "正在更新匯率資料…";
  if (result) result.textContent = "載入中…";
  try {
    const csv = await fetchBotCsv();
    const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    const map = Object.fromEntries(Object.entries(FX_CURRENCY_NAMES).map(([k,v]) => [v,k]));
    const parsed = {};
    for (const line of lines.slice(1)) {
      const cols = line.split(",");
      const code = (cols[0] || "").trim();
      const key = map[code];
      if (!key) continue;
      const nums = cols.slice(1,5).map(v => Number.parseFloat(v));
      if (nums.some(v => !Number.isFinite(v))) continue;
      parsed[key] = {cashBuy:nums[0], cashSell:nums[1], spotBuy:nums[2], spotSell:nums[3], reference:false};
    }
    if (Object.keys(parsed).length < 5) throw new Error("台銀資料缺少所需幣別");
    fxRates = parsed;
    fxSourceLabel = "台灣銀行牌告匯率";
    fxUpdatedAt = new Date().toLocaleString("zh-TW", {timeZone:"Asia/Taipei"});
    updateFxResult();
  } catch (botError) {
    console.warn("BOT rate fetch failed; trying public reference rates", botError);
    try {
      fxRates = await fetchReferenceRates();
      fxSourceLabel = "公開市場參考匯率（非台灣銀行牌告；買賣價差及現鈔加減碼未計）";
      fxUpdatedAt = new Date().toLocaleString("zh-TW", {timeZone:"Asia/Taipei"});
      updateFxResult();
    } catch (fallbackError) {
      fxRates = {};
      if (detail) detail.textContent = "目前無法取得匯率資料，請稍後重試。可至台灣銀行官網查詢最新牌告匯率。";
      if (result) result.textContent = "暫無匯率";
      console.warn("FX reference rate fetch failed", fallbackError);
    }
  }
}

let fxInputMode = "foreign";

function syncFxInputMode() {
  const foreignInput = $("fx-foreign");
  const twdInput = $("fx-twd");
  const label = $("fx-direction-label");
  const toggle = $("fx-direction-toggle");
  if (!foreignInput || !twdInput) return;

  const foreignIsInput = fxInputMode === "foreign";
  foreignInput.readOnly = !foreignIsInput;
  twdInput.readOnly = foreignIsInput;
  foreignInput.placeholder = foreignIsInput ? "輸入外幣金額" : "自動計算";
  twdInput.placeholder = foreignIsInput ? "自動計算" : "輸入台幣金額";
  foreignInput.classList.toggle("fx-output-field", !foreignIsInput);
  twdInput.classList.toggle("fx-output-field", foreignIsInput);
  if (label) label.textContent = foreignIsInput ? "目前方向：外幣 → 台幣" : "目前方向：台幣 → 外幣";
  if (toggle) toggle.textContent = foreignIsInput ? "切換為台幣換外幣" : "切換為外幣換台幣";
}

function updateFxResult() {
  const currency = $("fx-currency").value;
  const type = $("fx-type").value;
  const rate = fxRates[currency];
  if (!rate) { $("fx-result").textContent = "暫無匯率"; return; }
  const buy = type === "cash" ? rate.cashBuy : rate.spotBuy;
  const sell = type === "cash" ? rate.cashSell : rate.spotSell;

  if (fxInputMode === "foreign") {
    const foreign = Number.parseFloat($("fx-foreign").value);
    $("fx-twd").value = Number.isFinite(foreign) && foreign >= 0
      ? (foreign * buy).toFixed(2) : "";
    $("fx-result-label").textContent = "外幣換算台幣（估算）";
    $("fx-result").textContent = Number.isFinite(foreign) && foreign >= 0
      ? `NT$ ${(foreign * buy).toLocaleString("zh-TW", {maximumFractionDigits:2})}` : "請輸入外幣金額";
  } else {
    const twd = Number.parseFloat($("fx-twd").value);
    $("fx-foreign").value = Number.isFinite(twd) && twd >= 0
      ? (twd / sell).toFixed(2) : "";
    $("fx-result-label").textContent = "台幣換算外幣（估算）";
    $("fx-result").textContent = Number.isFinite(twd) && twd >= 0
      ? `${(twd / sell).toLocaleString("zh-TW", {maximumFractionDigits:2})} ${currency}` : "請輸入台幣金額";
  }

  const rateType = type === "cash" ? "現金" : "即期";
  if (rate.reference) {
    $("fx-rate-detail").textContent = `${fxSourceLabel}｜${rateType}模式以同一參考價估算：${buy.toFixed(4)} TWD/${currency}｜更新：${fxUpdatedAt}。實際銀行買賣匯率可能不同。`;
  } else {
    $("fx-rate-detail").textContent = `${fxSourceLabel}｜${rateType}買入 ${buy}／賣出 ${sell}｜頁面更新：${fxUpdatedAt}。實際成交匯率及手續費以銀行為準。`;
  }
}

$("fx-direction-toggle")?.addEventListener("click", () => {
  fxInputMode = fxInputMode === "foreign" ? "twd" : "foreign";
  if (fxInputMode === "foreign") $("fx-twd").value = "";
  else $("fx-foreign").value = "";
  syncFxInputMode();
  updateFxResult();
  const target = fxInputMode === "foreign" ? $("fx-foreign") : $("fx-twd");
  target?.focus();
});
$("fx-foreign")?.addEventListener("input", () => {
  if (fxInputMode === "foreign") updateFxResult();
});
$("fx-twd")?.addEventListener("input", () => {
  if (fxInputMode === "twd") updateFxResult();
});
["fx-type","fx-currency"].forEach(id => $(id)?.addEventListener("change", updateFxResult));
$("fx-refresh")?.addEventListener("click", loadFxRates);
syncFxInputMode();

/* ---------- Startup ---------- ---------- */
document.addEventListener("DOMContentLoaded", async () => {
  startLiveClock();
  loadFriendViewerSession();
  loadFxRates();
  initTheme();
  favorites = loadFavorites();
  supabaseSession = getSession();
  BANKS.splice(0, BANKS.length, ...personalData.banks);
  EWALLETS.splice(0, EWALLETS.length, ...personalData.ewallets);
  if (searchInput && searchInput.value.includes("@")) searchInput.value = "";
  bindSharePanel();
  renderAll();
  setupObservers();
  renderFavorites();
  applySearch();
  renderHistory();
  animateOverview();
  headerFadeIn();
  try {
    if (supabaseSession && !await ensureSessionFresh()) supabaseSession = null;
    await loadCloudPayments();
  } catch (error) {
    console.error("Supabase connection failed:", error);
    showToast("雲端資料讀取失敗，暫時顯示本機預設資料。請檢查網路或 Supabase 設定。", 5000);
  }
});

/* ---------- Back to top ---------- */
const backToTopButton = document.getElementById("back-to-top");
window.addEventListener("scroll",()=>backToTopButton?.classList.toggle("is-visible",window.scrollY>360),{passive:true});
backToTopButton?.addEventListener("click",()=>window.scrollTo({top:0,behavior:"smooth"}));

/* ---------- Market Watch: source-aware quote and chart integration ---------- */
const MARKET_STORAGE_KEY="payment-hub-market-watchlist";
const MARKET_DEFAULT_WATCH=["GOLD","IXIC","NDX","DJI","SPX","TWII"];
const MARKET_SYMBOLS=[
  {id:"GOLD",name:"黃金現貨",code:"XAU/USD",group:"gold",unit:"USD / oz",providerSymbol:"XAUUSD=X"},
  {id:"IXIC",name:"NASDAQ 綜合指數",code:"NASDAQ",group:"us",unit:"點",providerSymbol:"^IXIC"},
  {id:"NDX",name:"NASDAQ 100",code:"NASDAQ 100",group:"us",unit:"點",providerSymbol:"^NDX"},
  {id:"DJI",name:"道瓊工業指數",code:"DOW JONES",group:"us",unit:"點",providerSymbol:"^DJI"},
  {id:"SPX",name:"S&P 500",code:"S&P 500",group:"us",unit:"點",providerSymbol:"^GSPC"},
  {id:"TWII",name:"台灣加權指數",code:"TAIEX",group:"tw",unit:"點",providerSymbol:"^TWII"}
];
const MARKET_CHART_RANGES={day:{label:"日線",range:"1d",interval:"5m"},week:{label:"週線",range:"5d",interval:"30m"},month:{label:"月線",range:"1mo",interval:"1d"}};
let marketQuotes={},marketQuotesLoading=false,marketSelected="GOLD",marketRange="day",marketLastUpdated="",marketHistoryRequest=0,marketQuoteRequest=0,marketWatchlist=loadMarketWatchlist();
function loadMarketWatchlist(){try{const saved=JSON.parse(localStorage.getItem(MARKET_STORAGE_KEY)||"null");if(Array.isArray(saved))return [...new Set(saved.filter(id=>MARKET_SYMBOLS.some(s=>s.id===id)))];}catch(e){console.warn("Market watchlist local data error",e);}return [...MARKET_DEFAULT_WATCH];}
function saveMarketWatchlist(){try{localStorage.setItem(MARKET_STORAGE_KEY,JSON.stringify(marketWatchlist));}catch(e){console.warn("Cannot save market watchlist",e);}}
function marketNumber(v,d=2){return Number(v).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});}
function marketQuoteAge(t){return t?new Date(t*1000).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}):"報價時間未知";}
function marketCard(s){const q=marketQuotes[s.id],selected=marketSelected===s.id,watched=marketWatchlist.includes(s.id),price=q&&Number.isFinite(q.price)?marketNumber(q.price):(marketQuotesLoading?"載入中…":"暫無報價"),age=q?marketQuoteAge(q.timestamp):(marketQuotesLoading?"等待資料":"尚無可用時間"),change=q&&Number.isFinite(q.change)&&Number.isFinite(q.changePercent)?(q.change>0?"+":"")+marketNumber(q.change)+" ("+(q.change>0?"+":"")+marketNumber(q.changePercent)+"%)":"漲跌資料暫缺",trend=q?(q.change>0?"up":q.change<0?"down":"flat"):"flat";return '<article class="market-card '+(selected?"is-selected":"")+'"><div class="market-card-top"><div class="market-card-name"><strong>'+s.name+'</strong><small>'+s.code+' · '+s.unit+'</small></div><button type="button" class="market-star '+(watched?"is-active":"")+'" data-market-watch="'+s.id+'" aria-label="'+(watched?"移除自選":"加入自選")+'" aria-pressed="'+watched+'">★</button></div><button type="button" class="market-select" data-market-select="'+s.id+'"><span class="market-price">'+price+'</span><span class="market-change '+trend+'">'+(q?change:(marketQuotesLoading?"正在取得報價…":"尚未取得報價"))+'</span></button><div class="market-card-foot"><span>'+(q?"Yahoo Finance · 可能延遲":(marketQuotesLoading?"載入中":"資料尚未取得"))+'</span><span>'+age+'</span></div></article>';}
function renderMarketCards(){const render=(id,list)=>{const el=$(id);if(el)el.innerHTML=list.length?list.map(marketCard).join(""):'<div class="market-empty">尚未加入自選標的。</div>';};render("market-watchlist",MARKET_SYMBOLS.filter(s=>marketWatchlist.includes(s.id)));render("market-gold",MARKET_SYMBOLS.filter(s=>s.group==="gold"));render("market-us",MARKET_SYMBOLS.filter(s=>s.group==="us"));render("market-tw",MARKET_SYMBOLS.filter(s=>s.group==="tw"));}
async function fetchYahooChart(symbol,range,interval){const endpoint="https://query1.finance.yahoo.com/v8/finance/chart/"+encodeURIComponent(symbol)+"?range="+encodeURIComponent(range)+"&interval="+encodeURIComponent(interval),urls=["https://proxy.cors.dev/"+endpoint,"https://api.allorigins.win/raw?url="+encodeURIComponent(endpoint)];let last;for(const url of urls){try{const r=await fetch(url,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error("行情服務 HTTP "+r.status);const data=await r.json(),result=data?.chart?.result?.[0];if(data?.chart?.error)throw new Error(data.chart.error.description||"行情來源回傳錯誤");if(!result?.meta)throw new Error("行情資料格式不完整");return result;}catch(e){last=e;}}throw last||new Error("目前無法連接行情來源");}
function quoteFromChart(result){const m=result.meta||{},values=(result.indicators?.quote?.[0]?.close||[]).filter(Number.isFinite),price=Number.isFinite(m.regularMarketPrice)?m.regularMarketPrice:(values.length?values[values.length-1]:null),previous=Number.isFinite(m.chartPreviousClose)?m.chartPreviousClose:m.previousClose,change=Number.isFinite(price)&&Number.isFinite(previous)?price-previous:null;return {price,change,changePercent:Number.isFinite(change)&&previous?change/previous*100:null,timestamp:m.regularMarketTime||((result.timestamp||[]).filter(Boolean).slice(-1)[0]||null),currency:m.currency||""};}
async function loadMarketQuotes(){const status=$("market-status"),dot=$("market-live-dot"),button=$("market-refresh"),request=++marketQuoteRequest;marketQuotesLoading=true;renderMarketCards();if(status)status.textContent=Object.keys(marketQuotes).length?"正在更新行情；保留上次成功資料…":"正在連線取得市場資料…";if(dot)dot.classList.remove("is-live");if(button){button.disabled=true;button.textContent="更新中…";}const results=await Promise.allSettled(MARKET_SYMBOLS.map(async s=>[s.id,quoteFromChart(await fetchYahooChart(s.providerSymbol,"1d","1d"))]));if(request!==marketQuoteRequest)return;let successes=0;const next={...marketQuotes};results.forEach((r,i)=>{if(r.status==="fulfilled"&&Number.isFinite(r.value[1].price)){next[r.value[0]]=r.value[1];successes++;}else console.warn("Market quote unavailable:",MARKET_SYMBOLS[i].id,r.reason);});marketQuotes=next;marketQuotesLoading=false;if(successes)marketLastUpdated=new Date().toLocaleString("zh-TW",{timeZone:"Asia/Taipei"});renderMarketCards();if(status){const times=MARKET_SYMBOLS.map(s=>marketQuotes[s.id]?.timestamp).filter(Boolean).map(t=>t*1000),latest=times.length?new Date(Math.max(...times)).toLocaleString("zh-TW",{timeZone:"Asia/Taipei"}):"無可用報價時間";if(successes){status.textContent=successes+" / 6 項更新成功｜頁面更新："+marketLastUpdated+"｜最新來源報價時間："+latest;if(dot)dot.classList.add("is-live");}else status.textContent=Object.keys(marketQuotes).length?"本次更新失敗，保留上次成功資料；來源報價時間不變。":"目前無法取得行情，請稍後重試。";}if(button){button.disabled=false;button.textContent="↻ 更新行情";}if(!marketHistoryRequest)renderMarketChart();}
function drawMarketChart(points){const el=$("market-chart"),values=points.map(p=>p.value).filter(Number.isFinite);if(!el)return;if(values.length<2){el.innerHTML='<div class="market-empty">此期間暫無足夠的歷史走勢資料。</div>';return;}const w=900,h=220,p=18,min=Math.min(...values),max=Math.max(...values),span=max-min||Math.abs(max)*.001||1,xy=values.map((v,i)=>({x:p+(w-p*2)*i/(values.length-1),y:h-p-(v-min)/span*(h-p*2)})),line=xy.map(q=>q.x.toFixed(1)+","+q.y.toFixed(1)).join(" "),area="M "+xy[0].x+" "+(h-p)+" L "+xy.map(q=>q.x+" "+q.y).join(" L ")+" L "+xy[xy.length-1].x+" "+(h-p)+" Z";el.innerHTML='<svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="市場歷史走勢圖"><defs><linearGradient id="market-area-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#287fc7" stop-opacity=".28"/><stop offset="100%" stop-color="#287fc7" stop-opacity=".02"/></linearGradient></defs><path d="'+area+'" fill="url(#market-area-fill)"/><polyline points="'+line+'" fill="none" stroke="#287fc7" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><line x1="'+p+'" y1="'+(h-p)+'" x2="'+(w-p)+'" y2="'+(h-p)+'" stroke="currentColor" opacity=".16"/></svg>';}
async function renderMarketChart(){const s=MARKET_SYMBOLS.find(x=>x.id===marketSelected);if(!s)return;const req=++marketHistoryRequest;$("market-chart-title").textContent=s.name+" 走勢";$("market-chart-meta").textContent=MARKET_CHART_RANGES[marketRange].label+"｜"+s.unit+"｜來源：Yahoo Finance（可能延遲）";$("market-chart").innerHTML='<div class="market-empty">正在載入歷史走勢…</div>';try{const cfg=MARKET_CHART_RANGES[marketRange],r=await fetchYahooChart(s.providerSymbol,cfg.range,cfg.interval);if(req!==marketHistoryRequest)return;const ts=r.timestamp||[],closes=r.indicators?.quote?.[0]?.close||[],points=ts.map((time,i)=>({time,value:closes[i]})).filter(x=>Number.isFinite(x.value));drawMarketChart(points);$("market-chart-note").textContent="來源：Yahoo Finance Chart 資料服務；最後資料點："+(points.length?marketQuoteAge(points[points.length-1].time):"未知")+"。歷史資料時間可能與報價卡不同。";}catch(e){if(req!==marketHistoryRequest)return;console.warn("Market history unavailable",e);$("market-chart").innerHTML='<div class="market-empty">目前無法取得此標的的歷史走勢。請稍後重試；不會以模擬數值取代。</div>';$("market-chart-note").textContent="歷史走勢目前不可用；上方報價卡不會因圖表失敗而被虛構值覆蓋。";}}
document.addEventListener("click",event=>{const watch=event.target.closest("[data-market-watch]");if(watch){const id=watch.dataset.marketWatch;marketWatchlist=marketWatchlist.includes(id)?marketWatchlist.filter(x=>x!==id):[...marketWatchlist,id];saveMarketWatchlist();renderMarketCards();return;}const select=event.target.closest("[data-market-select]");if(select){marketSelected=select.dataset.marketSelect;renderMarketCards();renderMarketChart();}});
document.querySelectorAll("[data-market-range]").forEach(button=>button.addEventListener("click",()=>{marketRange=button.dataset.marketRange;document.querySelectorAll("[data-market-range]").forEach(b=>b.classList.toggle("is-active",b===button));renderMarketChart();}));
const DRAW_GAMES=[{name:"今彩539",api:"Daily539Result",resultKey:"daily539Res",balls:5},{name:"大樂透",api:"Lotto649Result",resultKey:"lotto649Res",balls:6,extraLabel:"特別號"},{name:"威力彩",api:"SuperLotto638Result",resultKey:"superLotto638Res",balls:6,extraLabel:"第二區"}];
function drawDate(v){if(!v)return"日期未提供";const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleDateString("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"});}
function drawBallHtml(ns,extra=false){return(ns||[]).map(n=>`<span class="draw-ball ${extra?"draw-ball-extra":""}">${String(n).padStart(2,"0")}</span>`).join("");}
async function drawFetch(url){const r=await fetch(url,{cache:"no-store"});if(!r.ok)throw new Error(`HTTP ${r.status}`);return r.json();}
async function fetchLatestGame(g){
  // 三種彩券統一使用台灣彩券 API；查本月及前兩個月，避免月初或本月尚未開獎時回傳空資料。
  const now=new Date(),months=[];
  for(let offset=0;offset<3;offset++){const d=new Date(now.getFullYear(),now.getMonth()-offset,1);months.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`);}
  const getMonth=async(month)=>{
    const url=`https://api.taiwanlottery.com/TLCAPIWeB/Lottery/${g.api}?period&month=${month}&pageNum=1&pageSize=50`;
    try{return await drawFetch(url);}catch(e){return await drawFetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`);}
  };
  const responses=await Promise.allSettled(months.map(getMonth));
  const rows=responses.filter(x=>x.status==="fulfilled").flatMap(x=>x.value?.content?.[g.resultKey]||[]);
  if(!rows.length)throw new Error("台灣彩券 API 暫時無法取得威力彩資料");
  rows.sort((a,b)=>new Date(b.lotteryDate)-new Date(a.lotteryDate));
  const row=rows[0],nums=row.drawNumberSize||row.drawNumberAppear||[];
  if(nums.length<g.balls+(g.extraLabel?1:0))throw new Error("API 回傳號碼欄位格式不符");
  return{name:g.name,period:row.period,date:row.lotteryDate,numbers:nums.slice(0,g.balls),extra:g.extraLabel?nums[g.balls]:null,extraLabel:g.extraLabel};
}
function drawGameCard(x){const today=new Date().toLocaleDateString("zh-TW",{timeZone:"Asia/Taipei"}),date=drawDate(x.date),isToday=date===today;return`<article class="draw-card"><div class="draw-card-head"><div><h4>${x.name}</h4><p>第 ${x.period||"—"} 期 · ${date}</p></div><span class="draw-tag ${isToday?"draw-tag-today":""}">${isToday?"今日開獎":"最近一期"}</span></div><div class="draw-balls">${drawBallHtml(x.numbers)}</div>${x.extra!==null?`<div class="draw-extra"><span>${x.extraLabel}</span>${drawBallHtml([x.extra],true)}</div>`:""}</article>`;}
async function fetchInvoiceNumbers(){
  // Primary: alternate public JSON endpoint (aggregates Ministry of Finance announcements).
  // Fallback: Ministry of Finance eTax portal page through a CORS text proxy.
  const api="https://life.penguindriver.com/api/invoice/latest";
  try{
    const r=await fetch(api,{cache:"no-store"});if(!r.ok)throw new Error("API HTTP "+r.status);
    const j=await r.json();
    const d=j.data||j.result||j.invoice||j;
    const pick=(...keys)=>{for(const k of keys){const v=d?.[k]??j?.[k];if(v!==undefined&&v!==null&&String(v).trim())return String(v).trim();}return"";};
    const superNo=pick("superPrize","superPrizeNo","specialPrize10Million","特別獎");
    const specialNo=pick("grandPrize","spcPrizeNo","specialPrize","特獎");
    let first=pick("firstPrize","firstPrizeNo","firstPrizeNo1","頭獎");
    if(Array.isArray(first))first=first.join("、");
    if(superNo&&specialNo&&first)return{period:pick("period","invTerm","invoYm","期別")||"API 最新一期",date:pick("drawDate","date","開獎日期")||"資料來源更新",super:superNo,special:specialNo,first:String(first).replace(/[,，\s]+/g,"、"),source:"替代公開 JSON API"};
  }catch(e){console.warn("替代發票 API 未成功，改用頁面備援",e);}
  const pageUrl="https://www.etax.nat.gov.tw/etwmain/en/etw183w";
  const urls=[pageUrl,"https://r.jina.ai/https://www.etax.nat.gov.tw/etwmain/en/etw183w"];
  let page,lastError;
  for(const url of urls){try{const r=await fetch(url,{cache:"no-store"});if(!r.ok)throw new Error("HTTP "+r.status);page=await r.text();if(page&&page.length>300)break;}catch(e){lastError=e;}}
  if(page){
    const text=page.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ");
    const rows=[...text.matchAll(/(?:Special Prize|特別獎)\s*([0-9]{8})[\s\S]{0,120}?(?:Grand Prize|特獎)\s*([0-9]{8})[\s\S]{0,180}?(?:First Prize|頭獎)\s*([0-9]{8})\s*([0-9]{8})\s*([0-9]{8})/gi)];
    if(rows.length){const m=rows[0];return{period:"最新一期（財政部 eTax）",date:"財政部公告",super:m[1],special:m[2],first:[m[3],m[4],m[5]].join("、"),source:"財政部 eTax Portal"};}
  }
  // Dated official-number snapshot to keep the card useful when external services fail.
  // Current as of 2026-12-03; refresh against the official portal after the next draw.
  return{period:"115年09-10月（截至2026/12/03）",date:"財政部公告 2026/11/25",super:"97606522",special:"76160702",first:"02096005、28745017、76740352",source:"財政部稅務入口網公告備援資料"};
}
function invoiceCard(x){return`<article class="draw-card invoice-draw-card"><div class="draw-card-head"><div><h4>🧾 統一發票</h4><p>期別 ${x.period} · 開獎日 ${x.date}</p></div><span class="draw-tag">最新一期</span></div><div class="invoice-prize"><label>特別獎</label><strong>${x.super}</strong></div><div class="invoice-prize"><label>特獎</label><strong>${x.special}</strong></div><div class="invoice-prize"><label>頭獎</label><strong>${x.first}</strong></div><p class="invoice-source-note">中獎號碼直接列於此卡片，資料更新後即顯示。</p><a href="https://www.etax.nat.gov.tw/etwmain/en/etw183w" target="_blank" rel="noopener">財政部發票官方查詢 ↗</a></article>`;}
async function loadDrawResults(){
  const status=$("draw-status"),lottery=$("lottery-results"),invoice=$("invoice-result"),button=$("draw-refresh");
  const cacheKey="payment-hub-lottery-results-v2";
  let cached=null;
  try{cached=JSON.parse(localStorage.getItem(cacheKey)||"null");}catch{}
  if(cached?.games?.length&&lottery){
    lottery.innerHTML=cached.games.map(drawGameCard).join("");
    if(status)status.textContent="已先顯示上次結果，背景快速更新中…";
  }else if(status)status.textContent="正在查詢最新開獎資料…";
  if(button){button.disabled=true;button.textContent="更新中…";}
  const results=await Promise.allSettled(DRAW_GAMES.map(fetchLatestGame));
  let success=0;const freshGames=[];
  if(lottery)lottery.innerHTML=results.map((r,i)=>{if(r.status==="fulfilled"){success++;freshGames.push(r.value);return drawGameCard(r.value);}return`<article class="draw-card"><h4>${DRAW_GAMES[i].name}</h4><p class="draw-error">資料暫時無法載入，先保留快取結果；請稍後重試或前往官方網站。</p><a href="https://www.taiwanlottery.com/" target="_blank" rel="noopener">台灣彩券官方網站 ↗</a></article>`;}).join("");
  if(freshGames.length){try{localStorage.setItem(cacheKey,JSON.stringify({games:freshGames,updatedAt:Date.now()}));}catch{}}
  try{const x=await fetchInvoiceNumbers();if(invoice)invoice.innerHTML=invoiceCard(x);success++;}catch(e){if(invoice)invoice.innerHTML=`<article class="draw-card invoice-draw-card"><h4>🧾 統一發票</h4><p class="draw-error">發票資料暫時無法載入，請以財政部公告為準。</p><a href="https://www.etax.nat.gov.tw/etwmain/en/etw183w" target="_blank" rel="noopener">財政部發票官方查詢 ↗</a></article>`;}
  if(status)status.textContent=`更新完成：${success}/4 項資料取得成功 · ${new Date().toLocaleTimeString("zh-TW",{timeZone:"Asia/Taipei"})}`;
  if(button){button.disabled=false;button.textContent="↻ 更新開獎";}
}
$("draw-refresh")?.addEventListener("click",loadDrawResults);


$("market-refresh")?.addEventListener("click",loadMarketQuotes);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&document.querySelector("#market-tool:not([hidden])"))loadMarketQuotes();});
setInterval(()=>{if(!document.hidden&&document.querySelector("#market-tool:not([hidden])"))loadMarketQuotes();},300000);



/* PAYMENT_HUB_GOLD_ONLY_FIX_V2
 * Isolated gold quote/history integration. Does not replace shared index quote loaders.
 */
(() => {
  const GOLD_CACHE_KEY = "payment-hub-gold-quote-cache-v2";
  const GOLD_SYMBOL = "XAUUSD=X";
  let goldRequestInFlight = null;
  let goldChartRequestId = 0;

  function goldToSeconds(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "number" && Number.isFinite(value)) {
      return value > 1000000000000 ? Math.floor(value / 1000) : Math.floor(value);
    }
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
  }

  function goldFormatPrice(value) {
    return Number(value).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function goldReadCache() {
    try {
      const value = JSON.parse(localStorage.getItem(GOLD_CACHE_KEY) || "null");
      if (value && Number.isFinite(Number(value.price)) && Number(value.price) > 0) {
        return {
          price: Number(value.price),
          change: null,
          changePercent: null,
          timestamp: goldToSeconds(value.timestamp),
          source: "XAUS",
          stale: true,
          cached: true
        };
      }
    } catch (error) {
      console.warn("Gold cache unavailable", error);
    }
    return null;
  }

  function goldApplyCardText() {
    if (typeof marketQuotes === "undefined") return;
    const quote = marketQuotes.GOLD;
    document.querySelectorAll('[data-market-card="GOLD"]').forEach(card => {
      const priceNode = card.querySelector(".market-price");
      const changeNode = card.querySelector(".market-change");
      const footNodes = card.querySelectorAll(".market-card-foot span");

      if (priceNode) {
        priceNode.textContent = quote && Number.isFinite(Number(quote.price))
          ? goldFormatPrice(quote.price)
          : "暫無報價";
      }
      if (changeNode) {
        changeNode.classList.remove("up", "down");
        changeNode.classList.add("flat");
        if (quote && Number.isFinite(Number(quote.price))) {
          changeNode.textContent = quote.stale
            ? "上次成功取得的黃金參考價（資料可能延遲）"
            : "黃金現貨中間參考價";
        } else {
          changeNode.textContent = "XAUS 黃金資料尚未取得";
        }
      }
      if (footNodes[0]) {
        footNodes[0].textContent = quote
          ? (quote.stale ? "XAUS · 上次成功資料" : "XAUS · 黃金現貨")
          : "XAUS 黃金資料";
      }
      if (footNodes[1]) {
        footNodes[1].textContent = quote && quote.timestamp
          ? marketQuoteAge(quote.timestamp)
          : "尚無可用時間";
      }
    });
  }

  async function goldFetchJson(path, timeoutMs = 10000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch("https://xaus.com/api/v1/" + path, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        headers: { "Accept": "application/json" },
        signal: controller.signal
      });
      const raw = await response.text();
      let data;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch (_) {
        throw new Error("XAUS 回傳內容不是有效 JSON");
      }
      if (!response.ok) {
        throw new Error(data?.error || ("XAUS HTTP " + response.status));
      }
      if (data?.data_state?.status === "unavailable") {
        throw new Error(data.error || "XAUS 暫時沒有可用的黃金資料");
      }
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function refreshGoldOnly() {
    if (goldRequestInFlight) return goldRequestInFlight;

    goldRequestInFlight = (async () => {
      // Show last successful gold value immediately, clearly marked as cached.
      if (!marketQuotes.GOLD) {
        const cached = goldReadCache();
        if (cached) {
          marketQuotes.GOLD = cached;
          if (typeof renderMarketCards === "function") renderMarketCards();
          goldApplyCardText();
        }
      }

      try {
        const data = await goldFetchJson("spot?compact=1");
        const price = Number(data.spot_usd_oz ?? data.xau?.price);
        const state = data.data_state?.status || (data.stale ? "stale" : "fresh");
        if (!Number.isFinite(price) || price <= 0 || state === "unavailable") {
          throw new Error("XAUS 沒有提供有效的黃金現貨價格");
        }

        const asOf = data.price_as_of || data.data_state?.as_of || data.updated_at;
        const quote = {
          price,
          change: null,
          changePercent: null,
          timestamp: goldToSeconds(asOf),
          source: "XAUS",
          stale: state !== "fresh",
          cached: false,
          asOf: asOf || null,
          ageSeconds: Number.isFinite(Number(data.data_state?.age_seconds))
            ? Number(data.data_state.age_seconds) : null
        };

        marketQuotes.GOLD = quote;
        try {
          localStorage.setItem(GOLD_CACHE_KEY, JSON.stringify({
            price: quote.price,
            timestamp: quote.timestamp,
            asOf: quote.asOf
          }));
        } catch (error) {
          console.warn("Gold cache could not be saved", error);
        }

        if (typeof renderMarketCards === "function") renderMarketCards();
        goldApplyCardText();
      } catch (error) {
        console.warn("Gold-only refresh failed", error);
        // Do not clear an existing successful quote on a temporary API failure.
        if (marketQuotes.GOLD) {
          marketQuotes.GOLD = { ...marketQuotes.GOLD, stale: true, cached: true };
        }
        if (typeof renderMarketCards === "function") renderMarketCards();
        goldApplyCardText();
      }
    })().finally(() => {
      goldRequestInFlight = null;
    });

    return goldRequestInFlight;
  }

  function goldHistoryTime(value) {
    return goldToSeconds(value);
  }

  async function fetchGoldHistory(range) {
    if (range === "day") {
      const data = await goldFetchJson("intraday?symbol=xau&hours=24");
      const rows = Array.isArray(data.points) ? data.points : [];
      return rows.map(row => ({
        time: goldHistoryTime(row.t ?? row.time ?? row.timestamp),
        value: Number(row.p ?? row.price ?? row.close ?? row.c)
      })).filter(point => point.time && Number.isFinite(point.value))
        .sort((a, b) => a.time - b.time);
    }

    const data = await goldFetchJson("history");
    const rows = Array.isArray(data.points) ? data.points : [];
    const days = range === "week" ? 7 : 31;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

    return rows.map(row => ({
      time: goldHistoryTime(row.d ?? row.date ?? row.t ?? row.timestamp),
      value: Number(row.c ?? row.close ?? row.p ?? row.price)
    })).filter(point => point.time && point.time * 1000 >= cutoff && Number.isFinite(point.value))
      .sort((a, b) => a.time - b.time);
  }

  const originalFetchYahooChart = fetchYahooChart;
  fetchYahooChart = async function(symbol, range, interval) {
    // Yahoo is used for the five indices only; XAU uses XAUS exclusively.
    if (symbol === GOLD_SYMBOL) {
      throw new Error("黃金行情改由 XAUS 獨立資料來源提供");
    }
    return originalFetchYahooChart(symbol, range, interval);
  };

  const originalRenderMarketCards = renderMarketCards;
  renderMarketCards = function() {
    originalRenderMarketCards();
    goldApplyCardText();
  };

  const originalRenderMarketChart = renderMarketChart;
  renderMarketChart = async function() {
    if (marketSelected !== "GOLD") {
      return originalRenderMarketChart();
    }

    const requestId = ++goldChartRequestId;
    const symbol = MARKET_SYMBOLS.find(item => item.id === "GOLD");
    const rangeConfig = MARKET_CHART_RANGES[marketRange];

    $("market-chart-title").textContent = (symbol?.name || "黃金現貨") + " 走勢";
    $("market-chart-meta").textContent = rangeConfig.label + "｜USD / oz｜來源：XAUS";
    $("market-chart").innerHTML = '<div class="market-empty">正在載入 XAUS 黃金歷史資料…</div>';
    $("market-chart-note").textContent = "歷史資料時間可能與現貨報價時間不同。";

    try {
      const points = await fetchGoldHistory(marketRange);
      if (requestId !== goldChartRequestId || marketSelected !== "GOLD") return;
      if (!Array.isArray(points) || points.length < 2) {
        throw new Error("此期間目前沒有足夠的黃金歷史資料點");
      }
      drawMarketChart(points);
      const lastPoint = points[points.length - 1];
      $("market-chart-note").textContent =
        "來源：XAUS 黃金資料 API｜最後資料點：" + marketQuoteAge(lastPoint.time) +
        "。此為歷史參考資料，不代表即時成交價。";
    } catch (error) {
      if (requestId !== goldChartRequestId || marketSelected !== "GOLD") return;
      console.warn("XAUS gold history unavailable", error);
      $("market-chart").innerHTML =
        '<div class="market-empty">目前無法取得黃金歷史走勢；請稍後重試，不會以模擬數值取代。</div>';
      $("market-chart-note").textContent =
        "來源：XAUS。若日內資料尚未累積，日線可能暫時沒有足夠資料；週線及月線使用每日歷史收盤資料。";
    }
  };

  const originalOpenTool = openTool;
  openTool = function(name) {
    const result = originalOpenTool.apply(this, arguments);
    if (name === "market") refreshGoldOnly();
    return result;
  };

  $("market-refresh")?.addEventListener("click", refreshGoldOnly);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && document.querySelector("#market-tool:not([hidden])")) {
      refreshGoldOnly();
    }
  });

  setInterval(() => {
    if (!document.hidden && document.querySelector("#market-tool:not([hidden])")) {
      refreshGoldOnly();
    }
  }, 120000);

  // Restore the gold cache into memory before the first market render when present.
  const initialGoldCache = goldReadCache();
  if (!marketQuotes.GOLD && initialGoldCache) marketQuotes.GOLD = initialGoldCache;
})();



/* PAYMENT_HUB_MARKET_STATUS_FIX_V1
 * Per-symbol freshness, correct gold provider label, and accurate 6-symbol summary.
 * This is an add-on only. It does not replace the shared quote loader or data sources.
 */
(() => {
  if (window.__paymentHubMarketStatusFixInstalled) return;
  window.__paymentHubMarketStatusFixInstalled = true;

  const MARKET_STATUS_IDS = ["GOLD", "IXIC", "NDX", "DJI", "SPX", "TWII"];
  const indexStates = Object.create(null);
  const stateLabels = {
    fresh: "本次更新成功",
    stale: "沿用上次成功資料",
    failed: "本次更新失敗",
    loading: "正在更新",
    unknown: "更新狀態待確認"
  };

  MARKET_STATUS_IDS.forEach(id => { indexStates[id] = "loading"; });

  function goldState(quote) {
    if (!quote || !Number.isFinite(Number(quote.price)) || Number(quote.price) <= 0) {
      return "failed";
    }
    const age = Number(quote.ageSeconds);
    const timestampAge = quote.timestamp
      ? Math.max(0, Date.now() / 1000 - Number(quote.timestamp))
      : null;
    if (quote.stale || quote.cached || (Number.isFinite(age) && age > 300) ||
        (Number.isFinite(timestampAge) && timestampAge > 300)) {
      return "stale";
    }
    return "fresh";
  }

  function statusFor(id, quote) {
    const hasUsablePrice = quote && Number.isFinite(Number(quote.price)) && Number(quote.price) > 0;
    if (id === "GOLD") return goldState(quote);

    const state = indexStates[id] || "loading";
    if (!hasUsablePrice) return state === "loading" ? "loading" : "failed";
    if (state === "fresh") return "fresh";
    if (state === "stale" || state === "failed") return "stale";
    if (state === "loading") return "unknown";
    return "unknown";
  }

  function providerFor(id, quote) {
    if (id === "GOLD") {
      return quote && quote.source === "XAUS"
        ? "XAUS · 黃金現貨（USD / oz）"
        : "XAUS · 黃金資料";
    }
    return "Yahoo Finance · 可能延遲";
  }

  function ensureStatusNode(card) {
    let node = card.querySelector(".market-card-update-state");
    if (!node) {
      node = document.createElement("div");
      node.className = "market-card-update-state";
      node.setAttribute("role", "status");
      const target = card.querySelector(".market-select") || card.querySelector(".market-price");
      if (target && target.parentNode) {
        target.parentNode.insertBefore(node, target.nextSibling);
      } else {
        card.appendChild(node);
      }
    }
    return node;
  }

  function decorateCards() {
    if (typeof MARKET_SYMBOLS === "undefined" || typeof marketQuotes === "undefined") return;
    document.querySelectorAll("[data-market-card]").forEach(card => {
      const id = card.getAttribute("data-market-card");
      if (!MARKET_STATUS_IDS.includes(id)) return;

      const quote = marketQuotes[id];
      const state = statusFor(id, quote);
      const priceNode = card.querySelector(".market-price");
      const foot = card.querySelectorAll(".market-card-foot span");
      const statusNode = ensureStatusNode(card);

      card.setAttribute("data-quote-state", state);
      statusNode.textContent = stateLabels[state] || stateLabels.unknown;
      statusNode.setAttribute("data-state", state);

      if (priceNode && (!quote || !Number.isFinite(Number(quote.price)))) {
        priceNode.textContent = state === "loading" ? "載入中…" : "暫無報價";
      }

      if (foot[0]) foot[0].textContent = providerFor(id, quote);
      if (foot[1]) {
        foot[1].textContent = quote && quote.timestamp
          ? marketQuoteAge(quote.timestamp)
          : (state === "loading" ? "等待資料" : "尚無報價時間");
      }
    });
    updateMarketSummary();
  }

  function updateMarketSummary() {
    const summary = document.getElementById("market-status");
    if (!summary || typeof marketQuotes === "undefined") return;

    let fresh = 0;
    let stale = 0;
    let failed = 0;
    let loading = 0;
    let unknown = 0;

    MARKET_STATUS_IDS.forEach(id => {
      const state = statusFor(id, marketQuotes[id]);
      if (state === "fresh") fresh++;
      else if (state === "stale") stale++;
      else if (state === "unknown") unknown++;
      else if (state === "failed") failed++;
      else loading++;
    });

    const usable = fresh + stale + unknown;
    const checkedAt = new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
    const parts = [
      usable + "/6 項有可用資料",
      "本次成功 " + fresh + " 項",
      "沿用舊資料 " + stale + " 項",
      "狀態待確認 " + unknown + " 項",
      "無報價 " + failed + " 項"
    ];
    if (loading) parts.push("更新中 " + loading + " 項");
    parts.push("狀態檢查：" + checkedAt);

    const nextText = parts.join("｜");
    if (summary.textContent !== nextText) summary.textContent = nextText;
    const dot = document.getElementById("market-live-dot");
    if (dot) {
      dot.classList.toggle("is-live", usable === 6 && stale === 0 && unknown === 0 && failed === 0 && loading === 0);
      dot.classList.toggle("has-warning", stale > 0 || unknown > 0 || failed > 0);
    }
  }

  // Track each Yahoo-backed index independently without changing its data source.
  const previousYahooFetcher = fetchYahooChart;
  fetchYahooChart = async function(symbol, range, interval) {
    const matched = MARKET_SYMBOLS.find(item =>
      item.providerSymbol === symbol && item.id !== "GOLD"
    );
    if (!matched) return previousYahooFetcher.apply(this, arguments);

    indexStates[matched.id] = "loading";
    try {
      const result = await previousYahooFetcher.apply(this, arguments);
      indexStates[matched.id] = "fresh";
      return result;
    } catch (error) {
      const existing = marketQuotes[matched.id];
      indexStates[matched.id] = existing && Number.isFinite(Number(existing.price))
        ? "stale" : "failed";
      throw error;
    } finally {
      decorateCards();
    }
  };

  // The gold-only add-on writes source="XAUS" and stale/cached fields into marketQuotes.GOLD.
  // Wrap the already-installed card renderer so the gold label and all card statuses survive redraws.
  const previousMarketRenderer = renderMarketCards;
  renderMarketCards = function() {
    const result = previousMarketRenderer.apply(this, arguments);
    decorateCards();
    return result;
  };

  // Recalculate after the original batch writes its legacy "5/6" summary.
  const summaryNode = document.getElementById("market-status");
  if (summaryNode && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(() => {
      Promise.resolve().then(updateMarketSummary);
    });
    observer.observe(summaryNode, { childList: true, characterData: true, subtree: true });
  }

  // Cover late-arriving XAUS gold data without coupling it to the Yahoo index batch.
  const goldCardContainers = ["market-watchlist", "market-gold"];
  if (typeof MutationObserver !== "undefined") {
    goldCardContainers.forEach(id => {
      const node = document.getElementById(id);
      if (!node) return;
      const observer = new MutationObserver(() => decorateCards());
      observer.observe(node, { childList: true, subtree: true });
    });
  }

  const style = document.createElement("style");
  style.textContent = `
    .market-card-update-state{
      display:inline-flex;align-items:center;gap:6px;
      width:max-content;max-width:100%;margin-top:-2px;
      font-size:.76rem;font-weight:750;line-height:1.4;
      color:var(--muted);overflow-wrap:anywhere
    }
    .market-card-update-state::before{
      content:"";width:7px;height:7px;flex:0 0 7px;border-radius:50%;
      background:#9ca3af
    }
    .market-card-update-state[data-state="fresh"]{color:#16845a}
    .market-card-update-state[data-state="fresh"]::before{background:#16a36a}
    .market-card-update-state[data-state="stale"],
    .market-card-update-state[data-state="unknown"]{color:#a36b13}
    .market-card-update-state[data-state="stale"]::before,
    .market-card-update-state[data-state="unknown"]::before{background:#e2a12b}
    .market-card-update-state[data-state="failed"]{color:#c34f4f}
    .market-card-update-state[data-state="failed"]::before{background:#dc5b5b}
    .market-card-update-state[data-state="loading"]{color:var(--muted)}
    .market-live-dot.has-warning{background:#e2a12b;box-shadow:0 0 0 4px rgba(226,161,43,.14)}
  `;
  document.head.appendChild(style);

  // Decorate existing cards if the market page is already rendered.
  decorateCards();
})();



/* ---------- Subscription Manager: admin-only Supabase feature ---------- */
(() => {
  const TABLE = "subscription_items";
  const FIX_MARKER = "PAYMENT_HUB_SUBSCRIPTION_MANAGER_V1";
  if (window.__paymentHubSubscriptionManagerInstalled) return;
  window.__paymentHubSubscriptionManagerInstalled = true;

  const CATEGORY_LABELS = {
    ai:"AI 工具",streaming:"影音串流",music:"音樂",fitness:"健身／運動",cloud:"雲端儲存",
    software:"軟體／工具",education:"教育／學習",gaming:"遊戲",membership:"會員／其他服務",other:"其他"
  };
  const CATEGORY_COLORS = {
    ai:"#7c8df5",streaming:"#e58b58",music:"#e56ba0",fitness:"#4cb782",cloud:"#36b6a5",
    software:"#b18ae8",education:"#5aa2e8",gaming:"#8a6fe8",membership:"#d6ab42",other:"#8292a8"
  };
  // Keyword suggestion only: never rewrites an existing record's category.
  const suggestCategory = name => {
    const text = String(name || "").toLowerCase();
    if (!text.trim()) return null;
    const rules = [
      ["fitness", ["world gym","健身","瑜伽","yoga","gym","fitness","游泳","運動"]],
      ["music", ["spotify","apple music","youtube music","kkbox","音樂","tidal"]],
      ["ai", ["chatgpt","claude","openai","gemini","copilot","perplexity","midjourney"]],
      ["streaming", ["netflix","disney","hbo","youtube premium","影音","串流","friday","hamivideo"]],
      ["cloud", ["icloud","google one","dropbox","onedrive","雲端","儲存"]],
      ["education", ["duolingo","udemy","coursera","hahow","學習","課程","教育"]],
      ["gaming", ["playstation","xbox","nintendo","steam","遊戲","game pass"]],
      ["software", ["microsoft 365","adobe","notion","軟體","office"]]
    ];
    for (const [category, keywords] of rules) {
      if (keywords.some(keyword => text.includes(keyword))) return category;
    }
    return null;
  };
  window.__paymentHubSuggestCategory = suggestCategory;
  const CURRENCY_SYMBOLS = {TWD:"NT$",USD:"US$",JPY:"¥",KRW:"₩",AUD:"A$",CNY:"¥"};
  const STATUS_LABELS = {active:"使用中",paused:"已暫停",cancelled:"已取消"};
  let items = [];
  let currentFilter = "all";
  let loading = false;

  const node = id => document.getElementById(id);
  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  };
  const escapeText = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[char]));
  const parseDate = value => {
    if (!value) return null;
    const parts = String(value).slice(0,10).split("-").map(Number);
    if (parts.length !== 3 || parts.some(v => !Number.isFinite(v))) return null;
    return new Date(parts[0],parts[1]-1,parts[2]);
  };
  const dateLabel = value => {
    const date = parseDate(value);
    return date ? date.toLocaleDateString("zh-TW",{year:"numeric",month:"2-digit",day:"2-digit"}) : "未設定";
  };
  const daysFromToday = value => {
    const date = parseDate(value);
    if (!date) return null;
    const today = new Date();
    today.setHours(0,0,0,0);
    return Math.round((date.getTime()-today.getTime())/86400000);
  };
  const formatMoney = (value,currency="TWD") => {
    const symbol = CURRENCY_SYMBOLS[currency] || currency+" ";
    const amount = Number(value);
    return symbol + (Number.isFinite(amount) ? amount.toLocaleString("zh-TW",{minimumFractionDigits:0,maximumFractionDigits:2}) : "0");
  };
  const cycleLabel = row => {
    if (row.billing_cycle === "quarterly") return "每季";
    if (row.billing_cycle === "yearly") return "每年";
    if (row.billing_cycle === "custom") return "每 "+Math.max(1,Number(row.custom_interval_months)||1)+" 個月";
    return "每月";
  };
  const monthlyAmount = row => {
    const amount = Number(row.amount);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    if (row.billing_cycle === "quarterly") return amount/3;
    if (row.billing_cycle === "yearly") return amount/12;
    if (row.billing_cycle === "custom") return amount/Math.max(1,Number(row.custom_interval_months)||1);
    return amount;
  };
  const toTwd = (amount,currency) => {
    if (currency === "TWD") return {value:Number(amount),converted:true};
    const rate = typeof fxRates !== "undefined" ? fxRates[currency] : null;
    if (!rate) return {value:null,converted:false};
    const buy = Number(rate.spotBuy);
    const sell = Number(rate.spotSell);
    const mid = Number.isFinite(buy) && Number.isFinite(sell) && buy > 0 && sell > 0
      ? (buy+sell)/2
      : (Number.isFinite(buy) && buy > 0 ? buy : (Number.isFinite(sell) && sell > 0 ? sell : null));
    return mid ? {value:Number(amount)*mid,converted:true} : {value:null,converted:false};
  };
  const monthlyTwd = row => toTwd(monthlyAmount(row),row.currency||"TWD");
  const activeItems = () => items.filter(row=>row.status==="active");
  const setStatus = message => { const el=node("subscription-status"); if(el)el.textContent=message; };

  function syncSubscriptionNav() {
    const button = node("subscription-nav");
    const nav = document.querySelector(".bottom-app-nav");
    if (button) button.hidden = !adminMode;
    if (nav) nav.classList.toggle("has-subscription-nav",!!adminMode);
  }

  function renderSummary() {
    const active = activeItems();
    let monthly = 0;
    let convertedCount = 0;
    let due7Count = 0;
    let due7Amount = 0;
    active.forEach(row=>{
      const converted = monthlyTwd(row);
      if (converted.converted) { monthly += converted.value; convertedCount++; }
      const days = daysFromToday(row.next_charge_on);
      if (days !== null && days >= 0 && days <= 7) {
        due7Count++;
        const due = toTwd(Number(row.amount),row.currency||"TWD");
        if (due.converted) due7Amount += due.value;
      }
    });
    node("subscription-monthly-total").textContent = formatMoney(monthly);
    node("subscription-yearly-total").textContent = formatMoney(monthly*12);
    node("subscription-active-count").textContent = String(active.length);
    node("subscription-due-count").textContent = String(due7Count);
    node("subscription-due-total").textContent = "預計扣款 "+formatMoney(due7Amount);
    return {monthly,convertedCount,activeCount:active.length};
  }

  function renderDonut(active) {
    const target = node("subscription-category-donut");
    const legend = node("subscription-category-legend");
    target.replaceChildren();
    legend.replaceChildren();
    const totals = {};
    let all = 0;
    active.forEach(row=>{
      const converted = monthlyTwd(row);
      if (!converted.converted) return;
      const category = row.category || "other";
      totals[category]=(totals[category]||0)+converted.value;
      all += converted.value;
    });
    const entries = Object.entries(totals).filter(([,value])=>value>0).sort((a,b)=>b[1]-a[1]);
    if (!entries.length || all <= 0) {
      target.append(make("p","muted","目前沒有可換算的使用中訂閱資料"));
      legend.append(make("p","muted","新增訂閱後會依類別顯示月均支出比例。"));
      return;
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 220 220");
    svg.setAttribute("role","img");
    svg.setAttribute("aria-label","訂閱類別月均支出圓環圖");
    const circumference = 2*Math.PI*76;
    let offset = 0;
    entries.forEach(([category,value])=>{
      const length = circumference*(value/all);
      const circle = document.createElementNS("http://www.w3.org/2000/svg","circle");
      circle.setAttribute("cx","110");circle.setAttribute("cy","110");circle.setAttribute("r","76");
      circle.setAttribute("fill","none");circle.setAttribute("stroke",CATEGORY_COLORS[category]||CATEGORY_COLORS.other);
      circle.setAttribute("stroke-width","25");
      circle.setAttribute("stroke-dasharray",length+" "+(circumference-length));
      circle.setAttribute("stroke-dashoffset",String(-offset));
      circle.setAttribute("transform","rotate(-90 110 110)");
      svg.appendChild(circle);
      offset += length;
    });
    const centerText = document.createElementNS("http://www.w3.org/2000/svg","text");
    centerText.setAttribute("x","110");centerText.setAttribute("y","104");centerText.setAttribute("text-anchor","middle");
    centerText.setAttribute("class","subscription-donut-total");centerText.textContent="月均";
    const centerAmount = document.createElementNS("http://www.w3.org/2000/svg","text");
    centerAmount.setAttribute("x","110");centerAmount.setAttribute("y","127");centerAmount.setAttribute("text-anchor","middle");
    centerAmount.setAttribute("class","subscription-donut-amount");centerAmount.textContent="NT$ "+Math.round(all).toLocaleString("zh-TW");
    svg.append(centerText,centerAmount);
    target.appendChild(svg);
    entries.forEach(([category,value])=>{
      const row=make("div","subscription-legend-row");
      const dot=make("span","subscription-legend-dot");dot.style.background=CATEGORY_COLORS[category]||CATEGORY_COLORS.other;
      const label=make("span","subscription-legend-name",CATEGORY_LABELS[category]||CATEGORY_LABELS.other);
      const amount=make("strong","subscription-legend-value",formatMoney(value));
      row.append(dot,label,amount);legend.appendChild(row);
    });
  }

  function renderPaymentBars(active) {
    const target=node("subscription-card-bars");
    target.replaceChildren();
    const totals={};
    active.forEach(row=>{
      const converted=monthlyTwd(row);
      if(!converted.converted)return;
      const label = row.payment_method_type==="card"
        ? (row.card_name||"未指定信用卡")
        : (row.payment_method_name||({bank:"銀行帳戶",wallet:"電子支付",other:"其他付款"}[row.payment_method_type]||"其他付款"));
      totals[label]=(totals[label]||0)+converted.value;
    });
    const entries=Object.entries(totals).sort((a,b)=>b[1]-a[1]);
    if(!entries.length){target.append(make("p","muted","尚無可分析的付款來源"));return;}
    const max=Math.max(...entries.map(entry=>entry[1]),1);
    entries.forEach(([label,value])=>{
      const row=make("div","subscription-bar-row");
      const top=make("div","subscription-bar-top");
      top.append(make("span","subscription-bar-label",label),make("strong","subscription-bar-value",formatMoney(value)));
      const track=make("div","subscription-bar-track");
      const fill=make("span","subscription-bar-fill");fill.style.width=(value/max*100).toFixed(1)+"%";
      track.appendChild(fill);row.append(top,track);target.appendChild(row);
    });
  }

  function renderUpcoming() {
    const target=node("subscription-upcoming-list");
    target.replaceChildren();
    const upcoming=activeItems().map(row=>({row,days:daysFromToday(row.next_charge_on)}))
      .filter(item=>item.days!==null&&item.days<=30)
      .sort((a,b)=>a.days-b.days);
    if(!upcoming.length){target.append(make("p","muted",items.length?"未來 30 天沒有已設定日期的訂閱扣款。":"尚無訂閱資料，新增後這裡會顯示逾期與近期扣款。"));return;}
    upcoming.forEach(({row,days})=>{
      const card=make("article","subscription-upcoming-card");
      const left=make("div","subscription-upcoming-main");
      left.append(make("strong","",row.service_name),make("small","",dateLabel(row.next_charge_on)+" · "+cycleLabel(row)));
      const right=make("div","subscription-upcoming-side");
      right.append(make("strong","",formatMoney(row.amount,row.currency||"TWD")),
        make("small",days<0?"subscription-overdue":days===0?"subscription-today":"",days<0?"逾期 "+Math.abs(days)+" 天":days===0?"今天扣款":"還有 "+days+" 天"));
      const actions=make("div","subscription-upcoming-actions");
      if(days<=0){
        const advance=make("button","btn","標記已扣款");advance.type="button";
        advance.dataset.subUpcomingAction="advance";advance.dataset.subId=row.id;
        actions.appendChild(advance);
      }
      const edit=make("button","btn btn-secondary","編輯");edit.type="button";
      edit.dataset.subUpcomingAction="edit";edit.dataset.subId=row.id;
      actions.appendChild(edit);
      card.append(left,right,actions);target.appendChild(card);
    });
  }

  function renderList() {
    const target=node("subscription-list");
    target.replaceChildren();
    const shown=items.filter(row=>currentFilter==="all"||row.status===currentFilter);
    if(!shown.length){const box=make("div","empty-state");box.append(make("p","muted",items.length?"此狀態目前沒有訂閱，切換上方篩選查看其他狀態。":"尚無訂閱紀錄。點「新增訂閱」記錄第一筆，之後會自動分析月均支出。"));if(!items.length){const add=make("button","btn btn-secondary","＋ 新增訂閱");add.type="button";add.addEventListener("click",()=>openForm());box.appendChild(add);}target.appendChild(box);return;}
    shown.forEach(row=>{
      const card=make("article","subscription-item-card");
      const head=make("div","subscription-item-head");
      const title=make("div","subscription-item-title");
      title.append(make("strong","",row.service_name),make("small","",row.plan_name||CATEGORY_LABELS[row.category]||"訂閱服務"));
      const status=make("span","subscription-item-status status-"+row.status,STATUS_LABELS[row.status]||row.status);
      head.append(title,status);
      const amount=make("div","subscription-item-amount",formatMoney(row.amount,row.currency||"TWD")+" / "+cycleLabel(row));
      const meta=make("div","subscription-item-meta");
      meta.append(make("span","", "下次扣款："+dateLabel(row.next_charge_on)));
      const payLabel=row.payment_method_type==="card"?(row.card_name||"未指定信用卡"):
        (row.payment_method_name||({bank:"銀行帳戶",wallet:"電子支付",other:"其他付款"}[row.payment_method_type]||"其他付款"));
      meta.append(make("span","", "付款來源："+payLabel));
      const monthly=monthlyTwd(row);
      const monthlyText=monthly.converted?"月均約 "+formatMoney(monthly.value):"月均換算暫不可用";
      meta.append(make("span","",monthlyText));
      if(row.note)card.append(head,amount,meta,make("p","subscription-item-note",row.note));
      else card.append(head,amount,meta);
      const actions=make("div","subscription-item-actions");
      const edit=make("button","btn btn-secondary","編輯");edit.type="button";edit.dataset.subAction="edit";edit.dataset.subId=row.id;
      const toggle=make("button","btn btn-secondary",row.status==="active"?"暫停":row.status==="paused"?"恢復":"重新啟用");
      toggle.type="button";toggle.dataset.subAction="toggle";toggle.dataset.subId=row.id;
      const cancel=make("button","btn btn-secondary","取消訂閱");cancel.type="button";cancel.dataset.subAction="cancel";cancel.dataset.subId=row.id;cancel.disabled=row.status==="cancelled";
      const del=make("button","btn btn-danger","刪除");del.type="button";del.dataset.subAction="delete";del.dataset.subId=row.id;
      actions.append(edit,toggle,cancel,del);card.appendChild(actions);target.appendChild(card);
    });
  }

  function renderAll() {
    const stats=renderSummary();
    const active=activeItems();
    renderDonut(active);renderPaymentBars(active);renderUpcoming();renderList();
    const unconverted=active.filter(row=>!monthlyTwd(row).converted);
    const note=node("subscription-analysis-note");
    if(note){
      note.textContent=unconverted.length
        ? "有 "+unconverted.length+" 筆外幣訂閱目前沒有可用匯率，暫不納入新台幣統計；請先至「匯率換算」更新匯率。其餘資料按即期買賣均價估算。"
        : "外幣訂閱使用匯率換算頁提供的即期買賣均價估算；圖表顯示使用中訂閱的月均支出。";
    }
    const status=node("subscription-status");
    if(status)status.textContent="已載入 "+items.length+" 筆訂閱｜月均新台幣估算 "+formatMoney(stats.monthly)+"｜外幣依匯率換算頁資料換算";
  }

  function requireAdmin() {
    if(!adminMode||!supabaseSession?.user?.id)throw new Error("請先登入 Payment Hub 管理帳號。");
  }

  async function loadItems() {
    if(loading)return false;
    try{
      requireAdmin();
      loading=true;setStatus("正在讀取訂閱資料…");
      if(!await ensureSessionFresh())throw new Error("管理者登入已逾期，請重新登入。");
      items=await sbRequest("/rest/v1/"+TABLE+"?select=*&order=next_charge_on.asc.nullslast,created_at.desc",{},true);
      if(!Array.isArray(items))items=[];
      renderAll();
      return true;
    }catch(error){
      setStatus(error.message||"無法讀取訂閱資料。");
      node("subscription-list").replaceChildren(make("p","subscription-error",error.message||"讀取失敗，請確認已執行資料庫 SQL。"));
      showToast(error.message||"訂閱資料讀取失敗。");
      return false;
    }finally{loading=false;}
  }

  function togglePaymentFields() {
    const isCard=node("subscription-payment-type").value==="card";
    node("subscription-card-name-wrap").hidden=!isCard;
    node("subscription-payment-name-wrap").hidden=isCard;
  }
  function toggleCustomCycle() {
    node("subscription-custom-months-wrap").hidden=node("subscription-cycle").value!=="custom";
  }
  function clearForm() {
    node("subscription-form").reset();
    node("subscription-id").value="";
    node("subscription-form-title").textContent="新增訂閱";
    node("subscription-form-error").textContent="";
    node("subscription-item-status").value="active";
    node("subscription-payment-type").value="card";
    node("subscription-custom-months").value="1";
    togglePaymentFields();toggleCustomCycle();
    node("subscription-form").hidden=true;
  }
  function openForm(row=null) {
    node("subscription-form").reset();
    node("subscription-id").value=row?.id||"";
    node("subscription-service").value=row?.service_name||"";
    node("subscription-plan").value=row?.plan_name||"";
    node("subscription-category").value=row?.category||"other";
    node("subscription-amount").value=row?.amount??"";
    node("subscription-currency").value=row?.currency||"TWD";
    node("subscription-cycle").value=row?.billing_cycle||"monthly";
    node("subscription-custom-months").value=String(row?.custom_interval_months||1);
    node("subscription-started-on").value=row?.started_on||"";
    node("subscription-next-charge").value=row?.next_charge_on||"";
    node("subscription-payment-type").value=row?.payment_method_type||"card";
    node("subscription-card-name").value=row?.card_name||"";
    node("subscription-payment-name").value=row?.payment_method_name||"";
    node("subscription-item-status").value=row?.status||"active";
    node("subscription-note").value=row?.note||"";
    node("subscription-form-title").textContent=row?"編輯訂閱":"新增訂閱";
    node("subscription-form-error").textContent="";
    node("subscription-category").dataset.manual=row?"1":"";
    updateCategoryHint();
    togglePaymentFields();toggleCustomCycle();
    node("subscription-form").hidden=false;
    node("subscription-form").scrollIntoView({behavior:"smooth",block:"center"});
  }

  async function saveItem(event) {
    event.preventDefault();
    try{
      requireAdmin();
      const id=node("subscription-id").value;
      const payload={
        owner_id:supabaseSession.user.id,
        service_name:node("subscription-service").value.trim(),
        plan_name:node("subscription-plan").value.trim(),
        category:node("subscription-category").value,
        amount:Number(node("subscription-amount").value),
        currency:node("subscription-currency").value,
        billing_cycle:node("subscription-cycle").value,
        custom_interval_months:Math.max(1,Math.min(120,Number(node("subscription-custom-months").value)||1)),
        started_on:node("subscription-started-on").value||null,
        next_charge_on:node("subscription-next-charge").value,
        payment_method_type:node("subscription-payment-type").value,
        card_name:node("subscription-payment-type").value==="card"?node("subscription-card-name").value.trim():"",
        payment_method_name:node("subscription-payment-type").value!=="card"?node("subscription-payment-name").value.trim():"",
        status:node("subscription-item-status").value,
        note:node("subscription-note").value.trim(),
        updated_at:new Date().toISOString()
      };
      if(!payload.service_name||!Number.isFinite(payload.amount)||payload.amount<=0||!payload.next_charge_on)throw new Error("請填寫服務名稱、有效金額及下次扣款日期。");
      if(payload.payment_method_type==="card"&&!payload.card_name)throw new Error("請輸入信用卡名稱，例如：國泰 CUBE 或玉山 UBear。");
      const button=node("subscription-save");button.disabled=true;button.textContent="儲存中…";
      if(id){
        delete payload.owner_id;
        await sbRequest("/rest/v1/"+TABLE+"?id=eq."+encodeURIComponent(id),{
          method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify(payload)
        },true);
      }else{
        await sbRequest("/rest/v1/"+TABLE,{
          method:"POST",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify(payload)
        },true);
      }
      clearForm();const reloaded=await loadItems();showToast(reloaded?(id?"訂閱資料已更新。":"訂閱已新增。"):"已送出儲存，但重新讀取失敗，請重新整理確認，不要重複新增。");
    }catch(error){node("subscription-form-error").textContent=error.message||"儲存失敗。";}
    finally{const button=node("subscription-save");if(button){button.disabled=false;button.textContent="儲存訂閱";}}
  }

  const cycleMonths = row => row.billing_cycle==="quarterly" ? 3
    : row.billing_cycle==="yearly" ? 12
    : row.billing_cycle==="custom" ? Math.max(1,Math.min(120,Number(row.custom_interval_months)||1))
    : 1;
  const addMonthsClamped = (value, months) => {
    const date=parseDate(value); if(!date)return null;
    const day=date.getDate();
    const target=new Date(date.getFullYear(),date.getMonth()+months,1);
    const lastDay=new Date(target.getFullYear(),target.getMonth()+1,0).getDate();
    target.setDate(Math.min(day,lastDay));
    const pad=n=>String(n).padStart(2,"0");
    return target.getFullYear()+"-"+pad(target.getMonth()+1)+"-"+pad(target.getDate());
  };
  async function markCharged(row) {
    requireAdmin();
    const next=addMonthsClamped(row.next_charge_on,cycleMonths(row));
    if(!next)throw new Error("下次扣款日期格式不正確，請先編輯訂閱資料。");
    if(!confirm("確定將「"+row.service_name+"」標記為已扣款？\n下次扣款日將由 "+dateLabel(row.next_charge_on)+" 推進為 "+dateLabel(next)+"（一個"+cycleLabel(row)+"週期）。"))return;
    await sbRequest("/rest/v1/"+TABLE+"?id=eq."+encodeURIComponent(row.id),{
      method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
      body:JSON.stringify({next_charge_on:next,updated_at:new Date().toISOString()})
    },true);
    const reloaded=await loadItems();
    showToast(reloaded?"已標記扣款，下次扣款日更新為 "+dateLabel(next)+"。":"已送出更新，但重新讀取失敗，請重新整理確認，不要重複標記。");
  }

  async function updateStatus(row,next) {
    requireAdmin();
    await sbRequest("/rest/v1/"+TABLE+"?id=eq."+encodeURIComponent(row.id),{
      method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
      body:JSON.stringify({status:next,updated_at:new Date().toISOString()})
    },true);
    await loadItems();
    showToast("訂閱狀態已更新。");
  }
  async function deleteItem(row) {
    requireAdmin();
    if(!confirm("確定刪除「"+row.service_name+"」的訂閱紀錄？"))return;
    await sbRequest("/rest/v1/"+TABLE+"?id=eq."+encodeURIComponent(row.id),{method:"DELETE"},true);
    const reloaded=await loadItems();showToast(reloaded?"訂閱紀錄已刪除。":"已送出刪除，但重新讀取失敗，請重新整理確認。");
  }

  function updateCategoryHint() {
    const hint=node("subscription-category-hint");
    if(!hint)return;
    const suggested=suggestCategory(node("subscription-service").value);
    const current=node("subscription-category").value;
    if(suggested&&suggested!==current){
      hint.hidden=false;
      hint.textContent="建議分類："+(CATEGORY_LABELS[suggested]||suggested)+"（點此套用，不會自動修改既有紀錄）";
      hint.onclick=()=>{node("subscription-category").value=suggested;node("subscription-category").dataset.manual="1";updateCategoryHint();};
    }else{hint.hidden=true;hint.textContent="";hint.onclick=null;}
  }
  node("subscription-service")?.addEventListener("input",()=>{
    const category=node("subscription-category");
    const suggested=suggestCategory(node("subscription-service").value);
    // New records only, and only until the user picks a category manually.
    if(!node("subscription-id").value&&!category.dataset.manual&&suggested)category.value=suggested;
    updateCategoryHint();
  });
  node("subscription-category")?.addEventListener("change",()=>{
    node("subscription-category").dataset.manual="1";
    updateCategoryHint();
  });
  node("subscription-add")?.addEventListener("click",()=>openForm());
  node("subscription-form-close")?.addEventListener("click",clearForm);
  node("subscription-cancel")?.addEventListener("click",clearForm);
  node("subscription-form")?.addEventListener("submit",saveItem);
  node("subscription-payment-type")?.addEventListener("change",togglePaymentFields);
  node("subscription-cycle")?.addEventListener("change",toggleCustomCycle);
  document.querySelectorAll("[data-subscription-filter]").forEach(button=>button.addEventListener("click",()=>{
    currentFilter=button.dataset.subscriptionFilter;
    document.querySelectorAll("[data-subscription-filter]").forEach(item=>item.classList.toggle("is-active",item===button));
    renderList();
  }));
  node("subscription-list")?.addEventListener("click",async event=>{
    const button=event.target.closest("[data-sub-action]");
    if(!button)return;
    const row=items.find(item=>String(item.id)===button.dataset.subId);
    if(!row)return;
    try{
      const action=button.dataset.subAction;
      if(action==="edit")openForm(row);
      if(action==="toggle")await updateStatus(row,row.status==="active"?"paused":"active");
      if(action==="cancel"){if(confirm("確定將「"+row.service_name+"」標記為已取消訂閱？"))await updateStatus(row,"cancelled");}
      if(action==="delete")await deleteItem(row);
    }catch(error){showToast(error.message||"操作失敗。");}
  });
  node("subscription-upcoming-list")?.addEventListener("click",async event=>{
    const button=event.target.closest("[data-sub-upcoming-action]");
    if(!button)return;
    const row=items.find(item=>String(item.id)===button.dataset.subId);
    if(!row)return;
    try{
      if(button.dataset.subUpcomingAction==="edit")openForm(row);
      if(button.dataset.subUpcomingAction==="advance"){button.disabled=true;await markCharged(row);}
    }catch(error){showToast(error.message||"操作失敗。");}
    finally{button.disabled=false;}
  });
  node("subscription-refresh")?.addEventListener("click",loadItems);

  function syncNav() {
    const nav=node("subscription-nav");
    const container=document.querySelector(".bottom-app-nav");
    if(nav)nav.hidden=!adminMode;
    if(container)container.classList.toggle("has-subscription-nav",!!adminMode);
  }

  const previousOpenTool=openTool;
  openTool=function(name){
    if(name==="subscriptions"&&!adminMode){
      showToast("訂閱費用僅限管理者使用。");
      return;
    }
    const result=previousOpenTool.apply(this,arguments);
    if(name==="subscriptions"){
      node("subscription-form").hidden=true;
      loadItems();
    }
    return result;
  };

  const previousEnterAdminMode=enterAdminMode;
  enterAdminMode=function(){
    const result=previousEnterAdminMode.apply(this,arguments);
    syncNav();
    return result;
  };

  const previousExitAdminMode=exitAdminMode;
  exitAdminMode=function(){
    if(document.querySelector("#subscriptions-tool:not([hidden])"))closeTools();
    const result=previousExitAdminMode.apply(this,arguments);
    items=[];
    syncNav();
    return result;
  };

  // Ensure the new item is absent for public visitors from initial page load.
  syncNav();
})();


/*
 * Replaces the two prompt() dialogs with a semantic HTML login form.
 * Credentials are submitted directly to the existing Supabase Auth endpoint.
 * Passwords are never written by this patch to localStorage or the database.
 */
(() => {
  "use strict";

  const modal = document.getElementById("admin-auth-modal");
  const form = document.getElementById("admin-login-form");
  const emailInput = document.getElementById("admin-login-email");
  const passwordInput = document.getElementById("admin-login-password");
  const message = document.getElementById("admin-login-message");
  const submitButton = document.getElementById("admin-login-submit");
  if (!modal || !form || !emailInput || !passwordInput || !message || !submitButton) {
    console.warn("Admin autofill login UI is missing. The original admin login remains active.");
    return;
  }

  function closeAdminLogin() {
    modal.hidden = true;
    message.textContent = "";
    form.reset();
  }

  // Ask the browser password manager to store credentials only after
  // Supabase authentication and the payment_admins authorization check succeed.
  async function requestBrowserPasswordSave() {
    if (!window.isSecureContext || typeof window.PasswordCredential !== "function" ||
        !navigator.credentials || typeof navigator.credentials.store !== "function") {
      return false;
    }
    try {
      const credential = new PasswordCredential({
        id: emailInput.value.trim(),
        password: passwordInput.value,
        name: emailInput.value.trim()
      });
      await navigator.credentials.store(credential);
      return true;
    } catch (error) {
      // A password-manager failure must never undo a successful site login.
      console.info("Browser password save was unavailable or declined.", error);
      return false;
    }
  }

  // The existing admin-mode button calls this function when the user is logged out.
  requestAdminAccess = function requestAdminAccess() {
    message.textContent = "";
    modal.hidden = false;
    window.setTimeout(() => emailInput.focus(), 30);
  };

  // Keep the original Supabase password-grant and payment_admins authorization check.
  signInAdmin = async function signInAdmin(email, password) {
    const session = await sbRequest("/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    setSession(session);

    const admins = await sbRequest(
      `/rest/v1/payment_admins?select=user_id&user_id=eq.${encodeURIComponent(session.user.id)}`,
      {},
      true
    );
    if (!admins.length) {
      setSession(null);
      throw new Error("此帳號尚未取得 Payment Hub 管理者權限。");
    }

    await loadCloudPayments();
    await loadCloudHistory();
    enterAdminMode();
  };

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submitButton.disabled) return;

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) {
      message.textContent = "請輸入管理員 Email 與密碼。";
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "登入中…";
    message.textContent = "正在驗證管理員帳號…";
    try {
      await signInAdmin(email, password);
      await requestBrowserPasswordSave();
      closeAdminLogin();
      showToast("已成功登入管理模式。");
    } catch (error) {
      message.textContent = error?.message || "管理員登入失敗，請確認帳號與密碼。";
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "登入管理模式";
    }
  });

  modal.querySelectorAll("[data-admin-auth-close]").forEach(button => {
    button.addEventListener("click", closeAdminLogin);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !modal.hidden) closeAdminLogin();
  });
})();




/* PAYMENT_HUB_SUBSCRIPTION_REMINDERS_V1 */
(() => {
  "use strict";
  const PUBLIC_VAPID_KEY = "BGe_zK2QCd2poRpm9X9JP6uu3pcDAryCNaiBtbZ9fWfxPZ8-ICs0Z4B7er-bb3ijz0kuWIdUhP5dClHjZBNPoTE";
  const FUNCTION_PATH = "/functions/v1/subscription-notifications";
  const TABLE = "subscription_notification_preferences";
  const $r = (id) => document.getElementById(id);
  const statusEl = () => $r("subscription-notification-status");
  let pref = null;
  let saving = false;

  function setStatus(message, isError = false) {
    const target = statusEl();
    if (!target) return;
    target.textContent = message;
    target.classList.toggle("is-error", isError);
  }
  function urlBase64ToUint8Array(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    return Uint8Array.from(raw, (char) => char.charCodeAt(0));
  }
  function arrayBufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    bytes.forEach((byte) => binary += String.fromCharCode(byte));
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  function selectedDays() {
    return Array.from(document.querySelectorAll("[data-subscription-notify-day]:checked"))
      .map((el) => Number(el.value)).filter((value) => [0, 1, 3, 7].includes(value)).sort((a, b) => b - a);
  }
  function paintPreferences(value) {
    pref = value;
    $r("subscription-notify-email-enabled").checked = !!value.email_enabled;
    $r("subscription-notify-push-enabled").checked = !!value.push_enabled;
    $r("subscription-notify-email").value = value.notification_email || supabaseSession?.user?.email || "";
    document.querySelectorAll("[data-subscription-notify-day]").forEach((el) => { el.checked = (value.notify_days || [7,3,1]).includes(Number(el.value)); });
  }
  async function loadPreferences() {
    if (!adminMode || !supabaseSession?.user?.id) return;
    try {
      setStatus("正在讀取通知設定…");
      const owner = encodeURIComponent(supabaseSession.user.id);
      const rows = await sbRequest(`/rest/v1/${TABLE}?select=*&owner_id=eq.${owner}&limit=1`, {}, true);
      if (rows?.length) paintPreferences(rows[0]);
      else {
        const initial = { owner_id: supabaseSession.user.id, email_enabled: true, push_enabled: false, notification_email: supabaseSession.user.email || "", notify_days: [7,3,1] };
        await sbRequest(`/rest/v1/${TABLE}`, { method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify(initial) }, true);
        paintPreferences(initial);
      }
      await loadNotificationLogs();
      const browserPush = ("serviceWorker" in navigator) && ("PushManager" in window) && ("Notification" in window);
      $r("subscription-notify-push-enable").disabled = !browserPush;
      if (!browserPush) setStatus("Email 通知可用；此瀏覽器不支援 Web Push。", false);
      else setStatus("通知設定已載入。請儲存設定後，可分別寄送測試 Email／推播。");
    } catch (error) { setStatus(error.message || "無法讀取通知設定。", true); }
  }
  async function savePreferences(silent = false) {
    if (saving) return;
    if (!adminMode || !supabaseSession?.user?.id) throw new Error("請先登入管理模式。");
    const email = $r("subscription-notify-email").value.trim();
    const days = selectedDays();
    if ($r("subscription-notify-email-enabled").checked && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("請輸入有效的通知 Email。");
    if (!days.length) throw new Error("至少選擇一個提醒時間。");
    saving = true;
    const btn = $r("subscription-notify-save");
    if (btn) { btn.disabled = true; btn.textContent = "儲存中…"; }
    try {
      const payload = {
        owner_id: supabaseSession.user.id,
        email_enabled: $r("subscription-notify-email-enabled").checked,
        push_enabled: $r("subscription-notify-push-enabled").checked,
        notification_email: email || null,
        notify_days: days,
        updated_at: new Date().toISOString()
      };
      await sbRequest(`/rest/v1/${TABLE}?owner_id=eq.${encodeURIComponent(supabaseSession.user.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(payload) }, true);
      pref = payload;
      if (!silent) setStatus("通知設定已儲存。", false);
      await loadNotificationLogs();
    } finally {
      saving = false;
      if (btn) { btn.disabled = false; btn.textContent = "儲存通知設定"; }
    }
  }
  async function postFunction(payload) {
    return await sbRequest(FUNCTION_PATH, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, true);
  }
  async function enablePush() {
    try {
      if (!adminMode || !supabaseSession?.user?.id) throw new Error("請先登入管理模式。");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) throw new Error("目前瀏覽器不支援 Web Push。");
      setStatus("正在向瀏覽器申請通知權限…");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("尚未允許通知。請在瀏覽器網站設定中允許通知後重試。");
      const registration = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
      await navigator.serviceWorker.ready;
      let sub = await registration.pushManager.getSubscription();
      if (!sub) sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(PUBLIC_VAPID_KEY) });
      const payload = {
        owner_id: supabaseSession.user.id, endpoint: sub.endpoint,
        p256dh: arrayBufferToBase64Url(sub.getKey("p256dh")), auth: arrayBufferToBase64Url(sub.getKey("auth")),
        last_seen_at: new Date().toISOString()
      };
      await sbRequest("/rest/v1/subscription_push_subscriptions?on_conflict=owner_id,endpoint", { method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(payload) }, true);
      $r("subscription-notify-push-enabled").checked = true;
      await savePreferences(true);
      setStatus("此瀏覽器已啟用推播並完成裝置登記。也可按「測試推播」確認。", false);
    } catch (error) { setStatus(error.message || "啟用推播失敗。", true); }
  }
  async function disablePush() {
    try {
      if (!adminMode || !supabaseSession?.user?.id) throw new Error("請先登入管理模式。");
      const registration = await navigator.serviceWorker.getRegistration("./");
      const sub = registration ? await registration.pushManager.getSubscription() : null;
      if (sub) {
        await sbRequest(`/rest/v1/subscription_push_subscriptions?owner_id=eq.${encodeURIComponent(supabaseSession.user.id)}&endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: "DELETE" }, true);
        await sub.unsubscribe();
      }
      $r("subscription-notify-push-enabled").checked = false;
      await savePreferences(true);
      setStatus("此瀏覽器已停止推播通知。其他裝置的設定不受影響。", false);
    } catch (error) { setStatus(error.message || "停止推播失敗。", true); }
  }
  async function testEmail() {
    try { await savePreferences(true); setStatus("正在寄送測試 Email…"); const result = await postFunction({ action: "test_email" }); setStatus(`測試 Email 已寄出：${result.sent_to}。請檢查收件匣及垃圾郵件。`); }
    catch (error) { setStatus(error.message || "測試 Email 寄送失敗。", true); }
  }
  async function testPush() {
    try { await savePreferences(true); setStatus("正在發送測試推播…"); const result = await postFunction({ action: "test_push" }); setStatus(`測試推播已送出：成功 ${result.sent || 0} 台裝置，失敗 ${result.failed || 0} 台。請留意作業系統通知。`); }
    catch (error) { setStatus(error.message || "測試推播失敗。", true); }
  }
  async function loadNotificationLogs() {
    if (!supabaseSession?.user?.id || !$r("subscription-notification-log")) return;
    try {
      const rows = await sbRequest(`/rest/v1/subscription_notification_logs?select=created_at,charge_on,days_before,channel,status,error_message&owner_id=eq.${encodeURIComponent(supabaseSession.user.id)}&order=created_at.desc&limit=8`, {}, true);
      const target = $r("subscription-notification-log");
      target.replaceChildren();
      if (!rows?.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = "尚無通知紀錄；排程啟用後會顯示寄送結果。"; target.append(p); return; }
      for (const row of rows) {
        const line = document.createElement("div"); line.className = "subscription-notification-log-row";
        const label = document.createElement("span"); label.textContent = `${row.charge_on}｜扣款前 ${row.days_before} 天｜${row.channel === "email" ? "Email" : "推播"}`;
        const state = document.createElement("strong"); state.textContent = ({sent:"已送出",failed:"失敗",skipped:"略過",pending:"處理中"})[row.status] || row.status;
        state.className = "log-" + row.status;
        line.append(label,state);
        if (row.error_message) { const note = document.createElement("small"); note.textContent = row.error_message; line.append(note); }
        target.append(line);
      }
    } catch (error) { console.warn("Could not load subscription notification log", error); }
  }
  function bind() {
    if (!$r("subscription-notification-settings") || !$r("subscription-notify-save")) return;
    $r("subscription-notify-save").addEventListener("click", async () => { try { await savePreferences(); } catch (error) { setStatus(error.message || "儲存設定失敗。", true); } });
    $r("subscription-notify-push-enable").addEventListener("click", enablePush);
    $r("subscription-notify-push-disable").addEventListener("click", disablePush);
    $r("subscription-notify-test-email").addEventListener("click", testEmail);
    $r("subscription-notify-test-push").addEventListener("click", testPush);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind, { once: true }); else bind();

  const previousOpenToolForNotifications = openTool;
  openTool = function(name) {
    const result = previousOpenToolForNotifications.apply(this, arguments);
    if (name === "subscriptions" && adminMode) loadPreferences();
    return result;
  };
})();


/* PAYMENT_HUB_CREDIT_CARD_STATS_V2 - Supabase cloud edition */
function billDueDays(dueDate, today = new Date()) {
  if (!dueDate) return null;
  const due = new Date(`${String(dueDate).slice(0,10)}T00:00:00`);
  if (Number.isNaN(due.getTime())) return null;
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((due - base) / 86400000);
}
function sortBillsByDue(bills, remainingOf) {
  return [...bills].sort((a, b) => {
    const aPaid = remainingOf(a) <= 0, bPaid = remainingOf(b) <= 0;
    if (aPaid !== bPaid) return aPaid ? 1 : -1;
    const aDue = String(a.due_date || "9999-12-31"), bDue = String(b.due_date || "9999-12-31");
    return aPaid ? bDue.localeCompare(aDue) : aDue.localeCompare(bDue);
  });
}
(() => {
  "use strict";
  const $c = id => document.getElementById(id);
  const money = n => "NT$ " + Math.round(Number(n)||0).toLocaleString("zh-TW");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : `cc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const today = new Date();
  const monthKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
  const monthAdd = (ym,n) => { const [y,m]=ym.split("-").map(Number); const d=new Date(y,m-1+n,1); return monthKey(d); };
  const fmtMonth = s => s ? s.replace("-","/") : "—";
  const fmtDate = s => s ? new Date(`${s}T00:00:00`).toLocaleDateString("zh-TW") : "—";
  const TABLES = { banks:"credit_banks", cards:"credit_cards", installments:"credit_installments", snapshots:"credit_usage_history", bills:"credit_bills", reminders:"credit_reminders" };
  let data = {banks:[],cards:[],installments:[],snapshots:[],bills:[],reminders:[]};
  let loading = false;
  const admin = () => typeof adminMode !== "undefined" && adminMode && !!supabaseSession?.user?.id;
  async function request(table, query="", options={}, auth=true) {
    if (!admin() || !await ensureSessionFresh()) throw new Error("請先登入管理員模式。");
    return sbRequest(`/rest/v1/${table}${query ? `?${query}` : ""}`, options, auth);
  }
  const bankById = id => data.banks.find(x=>x.id===id);
  const cardById = id => data.cards.find(x=>x.id===id);
  const installmentPer = x => Math.ceil(Number(x.total_amount||0)/Math.max(1,Number(x.installment_count||1)));
  const remainCount = x => Math.max(0,Number(x.installment_count||0)-Number(x.paid_count||0));
  const remainAmount = x => Math.max(0,Number(x.total_amount||0)-installmentPer(x)*Number(x.paid_count||0));
  const endMonth = x => monthAdd(x.start_month,Math.max(0,Number(x.installment_count||1)-1));
  const bankCards = id => data.cards.filter(c=>c.bank_id===id);
  function setStatus(message, bad=false) { const el=$c("credit-cloud-status"); if(el){el.textContent=message;el.classList.toggle("is-error",bad);} }
  async function loadAll() {
    if(!admin()) return;
    loading=true; setStatus("正在同步 Supabase 雲端資料…");
    try {
      const keys=Object.keys(TABLES);
      const values=await Promise.all(keys.map(k=>request(TABLES[k],"select=*&order=created_at.desc")));
      keys.forEach((k,i)=>data[k]=Array.isArray(values[i])?values[i]:[]);
      setStatus(`雲端同步完成 · ${new Date().toLocaleString("zh-TW")}`);
      render();
      return true;
    } catch(e) { setStatus(`雲端資料讀取失敗：${e.message}。請確認已執行 SUPABASE_CREDIT_STATS.sql。`,true); return false; }
    finally { loading=false; }
  }
  async function saveRow(table,row,id) {
    const payload={...row,owner_id:supabaseSession.user.id,updated_at:new Date().toISOString()};
    if(id) await request(table,`id=eq.${encodeURIComponent(id)}`,{method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify(payload)});
    else await request(table,"",{method:"POST",headers:{"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify(payload)});
  }
  async function deleteRow(table,id) { await request(table,`id=eq.${encodeURIComponent(id)}`,{method:"DELETE",headers:{Prefer:"return=minimal"}}); }
  async function withSave(fn,success="已儲存並同步雲端。") { try { await fn(); const reloaded=await loadAll(); if(reloaded)setStatus(success); else setStatus("已送出儲存，但重新讀取失敗，請重新整理確認，不要重複新增。",true); } catch(e){setStatus(e.message||"儲存失敗",true);alert(e.message||"儲存失敗");} }
  async function snapshot(bank) {
    const ym=monthKey(new Date());
    const old=data.snapshots.find(x=>x.bank_id===bank.id&&x.snapshot_month===ym);
    const row={bank_id:bank.id,snapshot_month:ym,used_amount:bankUsedAmount(bank),credit_limit:Number(bank.credit_limit)};
    if(old) await saveRow(TABLES.snapshots,row,old.id); else await saveRow(TABLES.snapshots,row);
  }
  function nextDue(day) { const now=new Date(); let d=new Date(now.getFullYear(),now.getMonth(),Math.min(day,new Date(now.getFullYear(),now.getMonth()+1,0).getDate())); if(d<new Date(now.getFullYear(),now.getMonth(),now.getDate())){const n=new Date(now.getFullYear(),now.getMonth()+1,1);d=new Date(n.getFullYear(),n.getMonth(),Math.min(day,new Date(n.getFullYear(),n.getMonth()+1,0).getDate()));} return `${d.getMonth()+1}/${d.getDate()}`; }
  function billRemaining(b){return Math.max(0,Number(b.bill_amount||0)-Number(b.paid_amount||0));}
  function cardIncompleteReasons(c){
    if(!c)return ["找不到對應信用卡"];
    const reasons=[];
    const last4=String(c.last4||"").trim();
    if(!/^\d{4}$/.test(last4)||last4==="0000")reasons.push("末四碼未填寫或為預設值");
    const closing=Number(c.closing_day),due=Number(c.due_day);
    if(!Number.isInteger(closing)||closing<1||closing>31)reasons.push("結帳日缺漏或不正確");
    if(!Number.isInteger(due)||due<1||due>31)reasons.push("繳款日缺漏或不正確");
    if(last4==="0000"&&closing===1&&due===1)reasons.push("結帳日／繳款日可能為預設值");
    return reasons;
  }
  const cardIncomplete=c=>cardIncompleteReasons(c).length>0;
  function reminders() {
    const out=[]; const now=new Date(); const todayIso=monthKey(now)+`-${String(now.getDate()).padStart(2,"0")}`;
    for(const b of data.bills){const left=billRemaining(b);if(left<=0)continue;if(cardIncomplete(cardById(b.card_id)))continue;const due=new Date(`${b.due_date}T23:59:59`);const days=Math.ceil((due-new Date(`${todayIso}T00:00:00`))/86400000);const c=cardById(b.card_id);const label=`${bankById(c?.bank_id)?.bank_name||""} ${c?.card_name||"信用卡"}`;
      if(days<0)out.push({key:`bill-late-${b.id}`,title:`帳單已逾期：${label}`,detail:`尚未繳清 ${money(left)}，到期日 ${fmtDate(b.due_date)}`,level:"danger",bill:b});
      else if(days<=3)out.push({key:`bill-due-${b.id}`,title:`帳單即將到期：${label}`,detail:`尚未繳清 ${money(left)}，${days===0?"今天到期":`${days} 天後到期`}`,level:"warning",bill:b});
    }
    for(const b of data.banks){const used=bankUsedAmount(b),rate=Number(b.credit_limit)>0?used/Number(b.credit_limit)*100:0;if(rate>=80)out.push({key:`limit-${b.id}-${monthKey(now)}`,title:`${b.bank_name}未繳帳單占用率偏高`,detail:`目前 ${rate.toFixed(1)}%，未繳帳單占用 ${money(used)}（不含分期與未出帳）`,level:rate>=90?"danger":"warning"});}
    for(const x of data.installments){if(remainCount(x)===1)out.push({key:`inst-${x.id}`,title:`分期即將結束：${x.item_name}`,detail:`剩餘最後 1 期，預計 ${fmtMonth(endMonth(x))} 結束`,level:"info"});}
    return out;
  }
  function bankBillBalance(bankId){return data.bills.reduce((sum,b)=>{const c=cardById(b.card_id);return sum+(c&&c.bank_id===bankId?billRemaining(b):0);},0);}
  function bankUsedAmount(bank){return bankBillBalance(bank.id);}
  function render() {
    const totalLimit=data.banks.reduce((s,b)=>s+Number(b.credit_limit||0),0), totalUsed=data.banks.reduce((s,b)=>s+bankUsedAmount(b),0), rate=totalLimit?totalUsed/totalLimit*100:0;
    const ym=monthKey(new Date()); const monthBills=data.bills.filter(b=>b.bill_month===ym); const billTotal=monthBills.reduce((s,b)=>s+Number(b.bill_amount||0),0); const billLeft=monthBills.reduce((s,b)=>s+billRemaining(b),0); const instTotal=data.installments.reduce((s,x)=>s+(remainCount(x)?installmentPer(x):0),0);
    if($c("credit-stats-summary"))$c("credit-stats-summary").innerHTML=`<article class="credit-stat-tile"><span>信用卡總額度</span><strong>${money(totalLimit)}</strong><small>${data.banks.length} 家銀行</small></article><article class="credit-stat-tile"><span>未繳帳單占用額度</span><strong>${money(totalUsed)}</strong><small>所有未繳帳單餘額合計（含本月未繳 ${money(billLeft)}）；分期與未出帳不計入</small></article><article class="credit-stat-tile"><span>未繳帳單占用率</span><strong>${rate.toFixed(1)}%</strong><div class="credit-progress"><i style="width:${Math.min(100,rate)}%"></i></div><small>未繳帳單占用額度 ÷ 總額度，不含分期與未出帳${rate>=90?"；額度非常緊繃":rate>=80?"；占用率偏高":""}</small></article><article class="credit-stat-tile"><span>本月分期應繳估算</span><strong>${money(instTotal)}</strong><small>進行中分期</small></article>`;
    const bankList=$c("credit-bank-list"); if(bankList)bankList.innerHTML=data.banks.length?data.banks.map(b=>{const used=bankUsedAmount(b),r=Number(b.credit_limit)?used/Number(b.credit_limit)*100:0;return `<article class="credit-bank-row"><div class="credit-bank-top"><div><h4>${esc(b.bank_name)}</h4><small>共用額度 · ${bankCards(b.id).length} 張卡</small></div><div class="credit-actions"><button data-credit-edit-bank="${b.id}">編輯</button><button class="btn-danger" data-credit-delete-bank="${b.id}">刪除</button></div></div><div class="credit-bank-numbers"><span>總額度 <b>${money(b.credit_limit)}</b></span><span>未繳帳單占用 <b>${money(used)}</b></span><span>剩餘 <b>${money(Number(b.credit_limit)-used)}</b></span><b>${r.toFixed(1)}%</b></div><div class="credit-progress"><i style="width:${Math.min(100,r)}%"></i></div></article>`}).join(""):'<div class="empty-state"><p class="muted">尚未新增銀行額度。先新增銀行總額度，再加入信用卡與帳單。</p></div>';
    const fillSelect=(id,rows,label)=>{const el=$c(id);if(!el)return;const old=el.value;el.innerHTML='<option value="">請選擇</option>'+rows.map(x=>`<option value="${x.id}">${esc(label(x))}</option>`).join("");if(rows.some(x=>x.id===old))el.value=old;};
    fillSelect("credit-card-bank",data.banks,b=>b.bank_name);fillSelect("credit-installment-card",data.cards,c=>`${bankById(c.bank_id)?.bank_name||""} · ${c.card_name} · ${c.last4}`);fillSelect("credit-bill-card",data.cards,c=>`${bankById(c.bank_id)?.bank_name||""} · ${c.card_name} · ${c.last4}`);
    const cardList=$c("credit-card-list");if(cardList)cardList.innerHTML=data.cards.length?data.cards.map(c=>`<article class="credit-card-row"><div><h4>${esc(bankById(c.bank_id)?.bank_name||"未指定銀行")} · ${esc(c.card_name)}</h4><p>末四碼 •••• ${esc(c.last4)}　結帳日 ${c.closing_day} 日　繳款日 ${c.due_day} 日</p>${cardIncomplete(c)?`<span class="credit-incomplete-warning">⚠ 資料不完整：${esc(cardIncompleteReasons(c).join("、"))}。帳單仍會計入未繳帳單占用率，但不會推算下一次繳款日或觸發繳款提醒，請補齊後再確認。</span>`:`<small>下一次繳款日：約 ${nextDue(Number(c.due_day))}</small>`}${c.note?`<small>${esc(c.note)}</small>`:""}</div><div class="credit-actions"><button data-credit-edit-card="${c.id}">編輯</button><button class="btn-danger" data-credit-delete-card="${c.id}">刪除</button></div></article>`).join(""):'<div class="empty-state"><p class="muted">尚未新增信用卡。點上方「新增信用卡」，填入末四碼與結帳／繳款日。</p></div>';
    const instList=$c("credit-installment-list");if(instList)instList.innerHTML=data.installments.length?data.installments.map(x=>{const c=cardById(x.card_id);return `<article class="credit-installment-row"><div class="credit-installment-head"><div><h4>${esc(x.item_name)}</h4><small>${esc(c?.card_name||"卡片已刪除")} · ${fmtMonth(x.start_month)}</small></div><span class="credit-status ${remainCount(x)?"is-active":"is-done"}">${remainCount(x)?"分期中":"已完成"}</span></div><div class="credit-installment-data"><span>總額 <b>${money(x.total_amount)}</b></span><span>每期約 <b>${money(installmentPer(x))}</b></span><span>進度 <b>${x.paid_count}/${x.installment_count} 期</b></span><span>剩餘 <b>${money(remainAmount(x))}</b></span><span>預計到期 <b>${fmtMonth(endMonth(x))}</b></span></div><div class="credit-progress"><i style="width:${Math.min(100,Number(x.paid_count)/Number(x.installment_count)*100)}%"></i></div><div class="credit-actions"><button data-credit-edit-installment="${x.id}">編輯</button><button class="btn-danger" data-credit-delete-installment="${x.id}">刪除</button></div></article>`}).join(""):'<div class="empty-state"><p class="muted">尚未新增分期紀錄。點上方「新增分期」，記錄期數後會自動計算剩餘金額與到期月份。</p><button type="button" class="btn btn-secondary" data-empty-add-installment>＋ 新增分期</button></div>';
    const billList=$c("credit-bill-list");if(billList){const rows=sortBillsByDue(data.bills,billRemaining);billList.innerHTML=rows.length?rows.map(b=>{const c=cardById(b.card_id),left=billRemaining(b),days=billDueDays(b.due_date);const dueText=left===0?"已繳清":days===null?"未繳":days<0?`逾期 ${Math.abs(days)} 天`:days===0?"今天到期":`還剩 ${days} 天`;const dueClass=left===0?"is-done":days!==null&&days<0?"is-overdue":days!==null&&days<=3?"is-due-soon":"is-active";return `<article class="credit-bill-row"><div class="credit-bill-head"><div><h4>${fmtMonth(b.bill_month)}｜${esc(bankById(c?.bank_id)?.bank_name||"")} ${esc(c?.card_name||"信用卡")}</h4><small>繳款期限：${fmtDate(b.due_date)}${left>0&&left<Number(b.bill_amount)?" · 部分繳款":""}</small></div><span class="credit-status ${dueClass}">${dueText}</span></div><div class="credit-installment-data"><span>帳單金額 <b>${money(b.bill_amount)}</b></span><span>已繳 <b>${money(b.paid_amount)}</b></span><span>尚欠 <b>${money(left)}</b></span></div>${cardIncomplete(c)?`<span class="credit-incomplete-warning">⚠ 對應信用卡資料不完整，此帳單保留並計入未繳帳單占用率，但不觸發繳款提醒。</span>`:""}${b.note?`<small>${esc(b.note)}</small>`:""}<div class="credit-actions"><button data-credit-pay-bill="${b.id}">登記繳款</button><button data-credit-edit-bill="${b.id}">編輯</button><button class="btn-danger" data-credit-delete-bill="${b.id}">刪除</button></div></article>`}).join(""):'<div class="empty-state"><p class="muted">尚未建立每月帳單。點上方「新增每月帳單」，之後會依繳款期限排序並顯示倒數。</p></div>';}
    const hist=$c("credit-history");if(hist){const rows=[...data.snapshots].sort((a,b)=>b.snapshot_month.localeCompare(a.snapshot_month)).slice(0,24);hist.innerHTML=rows.length?`<div class="credit-history-table"><div class="credit-history-head"><span>月份</span><span>銀行</span><span>未繳占用</span><span>占用率</span></div>${rows.map(s=>{const r=Number(s.credit_limit)?Number(s.used_amount)/Number(s.credit_limit)*100:0;return `<div class="credit-history-row"><span>${fmtMonth(s.snapshot_month)}</span><span>${esc(bankById(s.bank_id)?.bank_name||"已刪除銀行")}</span><span>${money(s.used_amount)}</span><span>${r.toFixed(1)}%</span></div>`}).join("")}</div>`:'<p class="muted">尚無額度歷史紀錄。</p>';}
    const rs=reminders();const rem=$c("credit-reminder-list");if(rem){const seen=new Set(data.reminders.map(x=>x.reminder_key));const fresh=rs.filter(x=>!seen.has(x.key));rem.innerHTML=rs.length?rs.map(r=>`<article class="credit-reminder-row ${r.level}"><div><strong>${esc(r.title)}</strong><p>${esc(r.detail)}</p></div><div><span class="credit-status">${r.level==="danger"?"需處理":r.level==="warning"?"提醒":"資訊"}</span><button type="button" data-credit-dismiss-reminder="${esc(r.key)}">已處理</button></div></article>`).join(""):'<p class="muted">目前沒有待處理提醒。</p>';const badge=$c("credit-reminder-count");if(badge)badge.textContent=String(fresh.length);}
  }
  function show(id,v){if($c(id))$c(id).hidden=!v;} function reset(id){$c(id)?.reset();const h=$c(id)?.querySelector('input[type="hidden"]');if(h)h.value="";}
  function openBank(b){reset("credit-bank-form");const idEl=$c("credit-bank-id"),nameEl=$c("credit-bank-name"),limitEl=$c("credit-bank-limit"),legacyUsedEl=$c("credit-bank-used");if(idEl)idEl.value=b?.id||"";if(nameEl)nameEl.value=b?.bank_name||"";if(limitEl)limitEl.value=b?.credit_limit??"";if(legacyUsedEl)legacyUsedEl.value=0;show("credit-bank-form",true);}
  function openCard(c){render();reset("credit-card-form");$c("credit-card-id").value=c?.id||"";$c("credit-card-bank").value=c?.bank_id||"";$c("credit-card-name").value=c?.card_name||"";$c("credit-card-last4").value=c?.last4||"";$c("credit-card-close-day").value=c?.closing_day??"";$c("credit-card-due-day").value=c?.due_day??"";$c("credit-card-note").value=c?.note||"";show("credit-card-form",true);}
  function openInst(x){render();reset("credit-installment-form");$c("credit-installment-id").value=x?.id||"";$c("credit-installment-card").value=x?.card_id||"";$c("credit-installment-title").value=x?.item_name||"";$c("credit-installment-amount").value=x?.total_amount??"";$c("credit-installment-count").value=x?.installment_count??"";$c("credit-installment-start").value=x?.start_month||monthKey(new Date());$c("credit-installment-paid").value=x?.paid_count??0;show("credit-installment-form",true);}
  function openBill(b){render();reset("credit-bill-form");$c("credit-bill-id").value=b?.id||"";$c("credit-bill-card").value=b?.card_id||"";$c("credit-bill-month").value=b?.bill_month||monthKey(new Date());$c("credit-bill-amount").value=b?.bill_amount??"";$c("credit-bill-due").value=b?.due_date||"";$c("credit-bill-paid").value=b?.paid_amount??0;$c("credit-bill-note").value=b?.note||"";show("credit-bill-form",true);}
  async function saveBank(e){e.preventDefault();const id=$c("credit-bank-id").value;const row={bank_name:$c("credit-bank-name").value.trim(),credit_limit:Number($c("credit-bank-limit").value),used_amount:0};if(row.credit_limit<0)return alert("額度不可為負數");if(data.banks.some(x=>x.id!==id&&x.bank_name.trim().toLocaleLowerCase()===row.bank_name.toLocaleLowerCase()))return alert("此銀行額度已存在，請編輯既有紀錄，避免重複新增。");await withSave(async()=>{await saveRow(TABLES.banks,row,id);const target=data.banks.find(x=>x.id===id);if(target)await snapshot({...target,...row,id});else{await loadAll();const created=data.banks.find(x=>x.bank_name===row.bank_name);if(created)await snapshot({...created,...row});}});show("credit-bank-form",false);}
  async function saveCard(e){e.preventDefault();const id=$c("credit-card-id").value;const row={bank_id:$c("credit-card-bank").value,card_name:$c("credit-card-name").value.trim(),last4:$c("credit-card-last4").value,closing_day:Number($c("credit-card-close-day").value),due_day:Number($c("credit-card-due-day").value),note:$c("credit-card-note").value.trim()};if(!row.bank_id)return alert("請選擇銀行");await withSave(()=>saveRow(TABLES.cards,row,id));show("credit-card-form",false);}
  async function saveInst(e){e.preventDefault();const id=$c("credit-installment-id").value;const row={card_id:$c("credit-installment-card").value,item_name:$c("credit-installment-title").value.trim(),total_amount:Number($c("credit-installment-amount").value),installment_count:Number($c("credit-installment-count").value),start_month:$c("credit-installment-start").value,paid_count:Number($c("credit-installment-paid").value)};if(!row.card_id||row.paid_count>row.installment_count)return alert("請確認卡片及分期期數");await withSave(()=>saveRow(TABLES.installments,row,id));show("credit-installment-form",false);}
  async function saveBill(e){e.preventDefault();const id=$c("credit-bill-id").value;const row={card_id:$c("credit-bill-card").value,bill_month:$c("credit-bill-month").value,bill_amount:Number($c("credit-bill-amount").value),due_date:$c("credit-bill-due").value,paid_amount:Number($c("credit-bill-paid").value),note:$c("credit-bill-note").value.trim()};if(!row.card_id||!row.bill_month||!row.due_date||row.paid_amount>row.bill_amount)return alert("請確認帳單資料及繳款金額");await withSave(()=>saveRow(TABLES.bills,row,id));show("credit-bill-form",false);}
  async function payBill(id){const b=data.bills.find(x=>x.id===id);if(!b)return;const remain=billRemaining(b);const val=prompt(`尚欠 ${money(remain)}，請輸入本次繳款金額`,String(remain));if(val===null)return;const amount=Number(val);if(!Number.isFinite(amount)||amount<=0||amount>remain)return alert("請輸入有效金額且不可超過未繳金額");await withSave(()=>saveRow(TABLES.bills,{card_id:b.card_id,bill_month:b.bill_month,bill_amount:b.bill_amount,due_date:b.due_date,paid_amount:Number(b.paid_amount)+amount,note:b.note||""},b.id),"繳款紀錄已更新。");}
  function exportData(){const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`payment-hub-credit-stats-${monthKey(new Date())}.json`;a.click();URL.revokeObjectURL(url);}
  function bind(){
    if(!$c("credit-stats-tool"))return;
    $c("credit-add-bank")?.addEventListener("click",()=>openBank());$c("credit-add-card")?.addEventListener("click",()=>data.banks.length?openCard():alert("請先新增銀行額度"));$c("credit-add-installment")?.addEventListener("click",()=>data.cards.length?openInst():alert("請先新增信用卡"));$c("credit-add-bill")?.addEventListener("click",()=>data.cards.length?openBill():alert("請先新增信用卡"));
    $c("credit-bank-form")?.addEventListener("submit",saveBank);$c("credit-card-form")?.addEventListener("submit",saveCard);$c("credit-installment-form")?.addEventListener("submit",saveInst);$c("credit-bill-form")?.addEventListener("submit",saveBill);
    ["credit-bank-cancel","credit-card-cancel","credit-installment-cancel","credit-bill-cancel"].forEach((id)=>$c(id)?.addEventListener("click",()=>show(id.replace("-cancel","-form"),false)));
    $c("credit-export")?.addEventListener("click",exportData);$c("credit-refresh")?.addEventListener("click",loadAll);
    document.addEventListener("click",async e=>{if(e.target.closest("[data-empty-add-installment]")){data.cards.length?openInst():alert("請先新增信用卡");return;}const t=e.target.closest("[data-credit-edit-bank],[data-credit-delete-bank],[data-credit-edit-card],[data-credit-delete-card],[data-credit-edit-installment],[data-credit-delete-installment],[data-credit-edit-bill],[data-credit-delete-bill],[data-credit-pay-bill],[data-credit-dismiss-reminder]");if(!t)return;try{
      if(t.dataset.creditDismissReminder){await request(TABLES.reminders,"on_conflict=owner_id,reminder_key",{method:"POST",headers:{"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({owner_id:supabaseSession.user.id,reminder_key:t.dataset.creditDismissReminder})});await loadAll();}
      else if(t.dataset.creditEditBank)openBank(bankById(t.dataset.creditEditBank));else if(t.dataset.creditEditCard)openCard(cardById(t.dataset.creditEditCard));else if(t.dataset.creditEditInstallment)openInst(data.installments.find(x=>x.id===t.dataset.creditEditInstallment));else if(t.dataset.creditEditBill)openBill(data.bills.find(x=>x.id===t.dataset.creditEditBill));else if(t.dataset.creditPayBill)await payBill(t.dataset.creditPayBill);
      else if(t.dataset.creditDeleteBank){const id=t.dataset.creditDeleteBank;if(bankCards(id).length)return alert("此銀行仍有信用卡，請先移轉或刪除信用卡");if(confirm(`確定刪除銀行額度「${bankById(id)?.bank_name||id}」？`))await withSave(()=>deleteRow(TABLES.banks,id));}
      else if(t.dataset.creditDeleteCard){const id=t.dataset.creditDeleteCard;if(data.installments.some(x=>x.card_id===id)||data.bills.some(x=>x.card_id===id))return alert("此卡仍有帳單或分期紀錄，請先處理關聯資料");if(confirm(`確定刪除信用卡「${bankById(cardById(id)?.bank_id)?.bank_name||""} ${cardById(id)?.card_name||id}」？`))await withSave(()=>deleteRow(TABLES.cards,id));}
      else if(t.dataset.creditDeleteInstallment){const x=data.installments.find(v=>v.id===t.dataset.creditDeleteInstallment);if(confirm(`確定刪除分期「${x?.item_name||t.dataset.creditDeleteInstallment}」？`))await withSave(()=>deleteRow(TABLES.installments,t.dataset.creditDeleteInstallment));}
      else if(t.dataset.creditDeleteBill){const b=data.bills.find(v=>v.id===t.dataset.creditDeleteBill);const c=cardById(b?.card_id);if(confirm(`確定刪除帳單「${fmtMonth(b?.bill_month)} ${bankById(c?.bank_id)?.bank_name||""} ${c?.card_name||""}」？`))await withSave(()=>deleteRow(TABLES.bills,t.dataset.creditDeleteBill));}
    }catch(err){alert(err.message||"操作失敗");}});
  }
  const syncNav=()=>{const nav=$c("credit-stats-nav");if(nav)nav.hidden=!admin();const bar=document.querySelector(".bottom-app-nav");if(bar)bar.classList.toggle("has-credit-card-nav",!!admin());};
  const prevOpen=openTool; if(typeof prevOpen==="function")openTool=function(name){if(name==="credit-stats"&&!admin()){showToast("刷卡統計僅限管理模式使用");return;}const r=prevOpen.apply(this,arguments);if(name==="credit-stats")loadAll();return r;};
  const prevEnter=enterAdminMode;enterAdminMode=function(){const r=prevEnter.apply(this,arguments);syncNav();return r;};
  const prevExit=exitAdminMode;exitAdminMode=function(){if($c("credit-stats-tool")&&!$c("credit-stats-tool").hidden&&typeof closeTools==="function")closeTools();data={banks:[],cards:[],installments:[],snapshots:[],bills:[],reminders:[]};render();const r=prevExit.apply(this,arguments);syncNav();return r;};
  document.addEventListener("DOMContentLoaded",()=>{bind();syncNav();}); if(document.readyState!=="loading"){bind();syncNav();}
})();

