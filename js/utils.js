const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ICONS = {
  menu: "M4 7h16M4 12h16M4 17h16",
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6L6 18",
  settings: "M12 8.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H8.4a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V8.4a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1.5v2M12 20.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1.5 12h2M20.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M17.5 15.5A7.5 7.5 0 1 1 11 4.5 9 9 0 0 0 17.5 15.5z",
  logout: "M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M15 8l5 4-5 4M10 12h10",
  send: "M4 12l16-8-6 16-2-6-8-2z",
  mic: "M12 3a3 3 0 0 1 3 3v6a3 3 0 1 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6",
  micOff: "M5 5l14 14M9 9v3a3 3 0 0 0 5.1 2.1M15 11V6a3 3 0 0 0-5.2-2M6 11a6 6 0 0 0 10.5 4M12 17v4M9 21h6",
  phone: "M7 3h3l1 5-2 1a12 12 0 0 0 6 6l1-2 5 1v3a2 2 0 0 1-2 2A16 16 0 0 1 5 5a2 2 0 0 1 2-2z",
  phoneOff: "M3 3l18 18M14 14c-1 .8-2.2 1.5-3.6 2L9 14l-5 1v3a2 2 0 0 0 2 2A16 16 0 0 0 12 21M16.5 8.5l5 1v2M7 3h3l1 5",
  plus: "M12 5v14M5 12h14",
  users: "M16 19v-1a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v1M10 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 19v-1a3 3 0 0 0-2.2-2.9M16 5.1a3 3 0 0 1 0 5.8",
  copy: "M8 8h12v12H8zM4 16V4h12",
  speaker: "M8 9H5v6h3l4 4V5L8 9zM17 9a4 4 0 0 1 0 6M19.5 7a7 7 0 0 1 0 10",
  hash: "M9 4l-2 16M17 4l-2 16M5 9h15M4 15h15",
  headset: "M4 12a8 8 0 0 1 16 0M4 12v5a2 2 0 0 0 2 2h1v-7H6a2 2 0 0 0-2 2zM20 12v5a2 2 0 0 1-2 2h-1v-7h1a2 2 0 0 1 2 2z",
  userPlus: "M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 19v-1a3 3 0 0 1 3-3h6M18 11v6M15 14h6",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z",
  search: "M11 6a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM20 20l-4-4",
  check: "M5 12l5 5 9-10",
  door: "M4 20h16M7 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M10 10h.01",
  message: "M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
  screen: "M3 5h18v12H3zM8 21h8M12 17v4",
  screenOff: "M3 5h18v12H3zM8 21h8M12 17v4M4 4l16 16",
  more: "M12 7a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM12 19a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  edit: "M4 20h4l10-10-4-4L4 16v4zM14 6l4 4",
  trash: "M5 7h14M10 7V5h4v2M8 7v12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V7",
  image: "M4 6h16v12H4zM8 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM4 16l5-5 3 3 3-3 5 5",
};


function svgIcon(name, size = 18) {
  const path = ICONS[name];
  if (!path) return "";
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}

function toast(msg, ms = 2800) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), ms);
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function timeFmt(ts) {
  try {
    const d = ts?.toDate ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("pl-PL", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function dayKey(ts) {
  try {
    const d = ts?.toDate ? ts.toDate() : new Date(ts);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  } catch {
    return "";
  }
}

function dayLabel(ts) {
  try {
    const d = ts?.toDate ? ts.toDate() : new Date(ts);
    const now = new Date();
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = (start(now) - start(d)) / 86400000;
    if (diff === 0) return "Dziś";
    if (diff === 1) return "Wczoraj";
    return d.toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return "";
  }
}

function tsMs(ts) {
  try {
    const d = ts?.toDate ? ts.toDate() : new Date(ts);
    return d.getTime() || 0;
  } catch {
    return 0;
  }
}

function openModal(title, bodyHtml) {
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML = bodyHtml;
  $("#modal-root").classList.remove("hidden");
  const closeBtn = $("#modal-close");
  if (closeBtn) closeBtn.focus();
}

function closeModal() {
  const root = $("#modal-root");
  if (!root || root.classList.contains("hidden")) return;
  root.classList.add("hidden");
  $("#modal-body").innerHTML = "";
}

function themeColor() {
  return getComputedStyle(document.documentElement).getPropertyValue("--theme-color").trim() || "#0a0b10";
}

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try { localStorage.setItem("vrolyth-theme", theme); } catch (_) {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", themeColor());
  const btn = $("#btn-theme");
  if (btn) btn.innerHTML = svgIcon(theme === "dark" ? "sun" : "moon");
}

function initTheme() {
  let theme = "dark";
  try { theme = localStorage.getItem("vrolyth-theme") || "dark"; } catch (_) {}
  if (theme !== "light" && theme !== "dark") theme = "dark";
  setTheme(theme);
}

function avatarUrl(user) {
  if (user?.pfp) return user.pfp;
  const raw = String(user?.username || "?").charAt(0).toUpperCase() || "?";
  const letter = raw.replace(/[^\w\u00C0-\u024F]/g, "?").slice(0, 1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#6d7bff"/><stop offset="1" stop-color="#7b4edb"/></linearGradient></defs><rect width="128" height="128" rx="40" fill="url(#g)"/><text x="50%" y="54%" text-anchor="middle" dy=".08em" font-family="Plus Jakarta Sans,system-ui,sans-serif" font-weight="700" font-size="58" fill="#fff">${letter}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function inviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const arr = new Uint8Array(6);
  (crypto.getRandomValues ? crypto.getRandomValues(arr) : arr.forEach((_, i) => { arr[i] = Math.floor(Math.random() * 256); }));
  for (let i = 0; i < 6; i++) out += chars[arr[i] % chars.length];
  return out;
}

async function fileToBitmap(file) {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(file); } catch (_) {}
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Nie udało się wczytać obrazu."));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function dataUrlBytes(dataUrl) {
  const i = dataUrl.indexOf(",");
  const b64 = i >= 0 ? dataUrl.slice(i + 1) : dataUrl;
  return Math.ceil(b64.length * 0.75);
}

async function compressImageToDataUrl(file, maxDim = 256, maxBytes = 180000) {
  if (!file || !file.type.startsWith("image/")) throw new Error("Wybierz plik graficzny.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Plik jest za duży (maks. 12 MB).");
  const bitmap = await fileToBitmap(file);
  const srcW = bitmap.width || bitmap.naturalWidth;
  const srcH = bitmap.height || bitmap.naturalHeight;
  if (!srcW || !srcH) throw new Error("Nie udało się odczytać obrazu.");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  let scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  let w = Math.max(1, Math.round(srcW * scale));
  let h = Math.max(1, Math.round(srcH * scale));
  let quality = 0.84;
  let dataUrl = "";
  for (let i = 0; i < 10; i++) {
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (dataUrlBytes(dataUrl) <= maxBytes) return dataUrl;
    if (quality > 0.5) quality = Math.max(0.5, quality - 0.12);
    else {
      w = Math.max(24, Math.round(w * 0.8));
      h = Math.max(24, Math.round(h * 0.8));
      quality = 0.72;
    }
  }
  if (dataUrlBytes(dataUrl) > maxBytes) throw new Error("Obraz jest za duży nawet po kompresji.");
  return dataUrl;
}

async function uploadUserImage(uid, kind, file) {
  const maxDim = kind === "banner" ? 900 : 256;
  const maxBytes = kind === "banner" ? 180000 : 120000;
  const dataUrl = await compressImageToDataUrl(file, maxDim, maxBytes);
  const canStorage = typeof firebaseConfig !== "undefined"
    && firebaseConfig.storageBucket
    && typeof firebase !== "undefined"
    && typeof firebase.storage === "function";
  if (canStorage) {
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const ref = firebase.storage().ref(`users/${uid}/${kind}.jpg`);
      await ref.put(blob);
      return await ref.getDownloadURL();
    } catch (err) {
      console.warn("Firebase Storage niedostępne, zapisuję obraz w profilu.", err);
    }
  }
  return dataUrl;
}

function speak(text) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "pl-PL";
  window.speechSynthesis.speak(u);
}

function usernameOk(name) {
  return /^[A-Za-z0-9_]{3,20}$/.test(name || "");
}

const AUTH_ERRORS = {
  "auth/user-not-found": "Nie ma konta z tym adresem email.",
  "auth/wrong-password": "Nieprawidłowe hasło.",
  "auth/invalid-email": "Nieprawidłowy adres email.",
  "auth/email-already-in-use": "Ten email jest już używany.",
  "auth/weak-password": "Hasło jest za słabe (min. 8 znaków).",
  "auth/invalid-credential": "Nieprawidłowy email lub hasło.",
  "auth/popup-closed-by-user": "Anulowano logowanie.",
  "auth/popup-blocked": "Przeglądarka zablokowała okno logowania.",
  "auth/network-request-failed": "Brak połączenia z siecią.",
  "auth/requires-recent-login": "Zaloguj się ponownie, aby kontynuować.",
  "auth/too-many-requests": "Zbyt wiele prób. Spróbuj za chwilę.",
  "auth/operation-not-allowed": "Ta metoda logowania jest wyłączona.",
  "auth/account-exists-with-different-credential": "Konto z tym emailem już istnieje. Zaloguj się inną metodą.",
  "auth/cancelled-popup-request": "Anulowano logowanie.",
  "permission-denied": "Brak uprawnień. Opublikuj zaktualizowane reguły Firestore.",
};

function friendlyError(err, fallback = "Coś poszło nie tak.") {
  if (!err) return fallback;
  const code = err.code || "";
  const short = code.includes("/") ? code : code;
  if (AUTH_ERRORS[short]) return AUTH_ERRORS[short];
  if (AUTH_ERRORS[short.replace(/^functions\//, "")]) return AUTH_ERRORS[short];
  if (String(code).includes("permission-denied") || /insufficient permissions/i.test(err.message || "")) {
    return AUTH_ERRORS["permission-denied"];
  }
  return err.message || fallback;
}

function bindStaticIcons() {
  const map = [
    ["#btn-add-server", "plus"],
    ["#btn-theme", document.documentElement.getAttribute("data-theme") === "light" ? "moon" : "sun"],
    ["#btn-settings", "settings"],
    ["#btn-nav", "menu"],
    ["#btn-back", "back"],
    ["#btn-members", "users"],
    ["#btn-members-close", "close"],
    ["#modal-close", "close"],
    ["#btn-tts-toggle", "speaker"],
    [".btn-send", "send"],
    ["#btn-call-diag", "phone"],
  ];
  for (const [sel, name] of map) {
    const el = $(sel);
    if (el && !el.childElementCount) el.innerHTML = svgIcon(name);
  }
  const google = $("#btn-google");
  if (google && !google.querySelector("svg")) {
    google.insertAdjacentHTML("afterbegin", googleMark());
  }
}

function googleMark() {
  return `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <path fill="#EA4335" d="M9 7.24v3.51h4.86c-.21 1.13-1.6 3.32-4.86 3.32A5.35 5.35 0 1 1 9 3.64c1.53 0 2.55.65 3.13 1.22l2.14-2.06C12.96 1.4 11.15.5 9 .5 4.32.5.5 4.32.5 9S4.32 17.5 9 17.5c5.06 0 8.4-3.56 8.4-8.56 0-.57-.06-1.01-.14-1.45H9z"/>
    <path fill="#4285F4" d="M9 7.24v3.51h4.86c-.21 1.13-1.6 3.32-4.86 3.32a5.35 5.35 0 0 1-5.14-3.74H1.3v3.41A8.99 8.99 0 0 0 9 17.5c5.06 0 8.4-3.56 8.4-8.56 0-.57-.06-1.01-.14-1.45H9z" opacity="0"/>
  </svg>`;
}

function firestoreError(err, fallback = "Coś poszło nie tak.") {
  const code = err && (err.code || err.name) || "";
  const base = friendlyError(err, fallback);
  if (!code) return base;
  if (code === "failed-precondition") {
    return `${base} Uruchom brakujący indeks Firestore albo odśwież stronę. (${code})`;
  }
  if (code === "permission-denied") {
    return `${base} (${code})`;
  }
  return `${base} (${code})`;
}
