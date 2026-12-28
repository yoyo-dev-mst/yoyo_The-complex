const state = {
  mode: "library",
  root: null,
  directory: null,
  directoryPath: "",
  stack: [{ name: "المكتبة المحلية", path: "" }],
  items: [],
  entries: [],
  view: "files",
  layout: "grid",
  favorites: new Set(readStoredArray("nazzam-favorites")),
  recent: readStoredArray("nazzam-recent"),
  contextItem: null,
  deferredInstall: null,
  importing: false,
  renderVersion: 0
};

const $ = (selector) => document.querySelector(selector);
const grid = $("#fileGrid");
const emptyState = $("#emptyState");
const menu = $("#contextMenu");
const dialog = $("#nameDialog");
const nameInput = $("#nameInput");
const nameForm = $("#nameForm");
const filesInput = $("#filesInput");
const folderInput = $("#folderInput");
const previewURLs = new Set();

function readStoredArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function activateFilesView() {
  state.view = "files";
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === "files"));
  $("#pageTitle").textContent = "ملفاتي";
  $("#eyebrow").textContent = "المجلد الرئيسي";
  $("#sectionTitle").textContent = "كل العناصر";
}

function persistMode(mode) {
  try {
    localStorage.setItem("nazzam-mode", mode);
  } catch {
    showToast("تعذر حفظ طريقة العرض المفضلة.");
  }
}

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("nazzam-files", 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("handles")) db.createObjectStore("handles");
      if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "path" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveHandle(handle) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("handles", "readwrite");
    tx.objectStore("handles").put(handle, "root");
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
    tx.onabort = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
  });
}

async function loadHandle() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("handles", "readonly");
    const request = tx.objectStore("handles").get("root");
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
  });
}

async function readLocalEntries() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries", "readonly");
    const request = tx.objectStore("entries").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
  });
}

async function putLocalEntry(entry) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries", "readwrite");
    tx.objectStore("entries").put(entry);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
    tx.onabort = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
  });
}

async function updateLocalEntries(removePaths, entries) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries", "readwrite");
    const store = tx.objectStore("entries");
    removePaths.forEach((path) => store.delete(path));
    entries.forEach((entry) => store.put(entry));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
    tx.onabort = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
  });
}

async function removeLocalEntries(paths) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries", "readwrite");
    const store = tx.objectStore("entries");
    paths.forEach((path) => store.delete(path));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
    tx.onabort = () => {
      const error = tx.error;
      db.close();
      reject(error);
    };
  });
}

async function ensurePermission(handle) {
  if (!handle) return false;
  const options = { mode: "readwrite" };
  if ((await handle.queryPermission(options)) === "granted") return true;
  return (await handle.requestPermission(options)) === "granted";
}

async function openFolder() {
  if (!("showDirectoryPicker" in window)) {
    showToast("فتح المجلد مباشرة غير مدعوم هنا. يمكنك استيراد ملفات أو مجلد بدلًا من ذلك.");
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    activateFilesView();
    state.mode = "direct";
    persistMode("direct");
    state.root = handle;
    state.directory = handle;
    state.stack = [{ name: handle.name, path: "", handle }];
    await saveHandle(handle);
    await refresh();
    showToast(`تم فتح مجلد ${handle.name}`);
  } catch (error) {
    if (error.name === "AbortError") return;
    showToast(errorMessage(error, "تعذر فتح المجلد."));
  }
}

async function readDirectory(directory) {
  const entries = [];
  for await (const [name, handle] of directory.entries()) {
    let size = 0;
    let modified = 0;
    let type = "";
    if (handle.kind === "file") {
      try {
        const file = await handle.getFile();
        size = file.size;
        modified = file.lastModified;
        type = file.type;
      } catch {
        showToast(`تعذر قراءة بيانات الملف «${name}».`);
      }
    }
    entries.push({
      name,
      kind: handle.kind,
      handle,
      size,
      modified,
      type,
      key: [...state.stack.map((part) => part.name), name].join("/")
    });
  }
  return entries;
}

function pathParent(path) {
  const separator = path.lastIndexOf("/");
  return separator === -1 ? "" : path.slice(0, separator);
}

function localChildren() {
  return state.entries
    .filter((entry) => pathParent(entry.path) === state.directoryPath)
    .map((entry) => ({ ...entry, key: entry.path }));
}

async function refresh() {
  try {
    if (state.mode === "library") {
      state.entries = await readLocalEntries();
      state.items = localChildren();
    } else {
      if (!state.directory) {
        state.items = [];
      } else if (!(await ensurePermission(state.directory))) {
        showToast("لم يُمنح إذن الوصول إلى المجلد. يمكنك اختيار المجلد مجددًا.");
        return;
      } else {
        state.items = await readDirectory(state.directory);
      }
    }
    await renderItems(state.items);
    updateBreadcrumb();
    await updateStorageEstimate();
  } catch (error) {
    showToast(errorMessage(error, "تعذر تحميل العناصر."));
  }
}

function fileExtension(name) {
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(index + 1).toLowerCase() : "";
}

function fileIcon(kind, name) {
  const ext = fileExtension(name);
  if (kind === "directory") {
    return `<svg viewBox="0 0 24 24"><path d="M3.5 6.5h6l2-2h9v15h-17z"/></svg>`;
  }
  if (["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) {
    return `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m5 18 4-4 3 3 3-5 4 6"/></svg>`;
  }
  if (ext === "pdf") {
    return `<svg viewBox="0 0 24 24"><path d="M6 3h9l3 3v15H6zM15 3v4h4"/><path d="M9 16h6M9 12h6"/></svg>`;
  }
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) {
    return `<svg viewBox="0 0 24 24"><path d="M6 3h12v18H6zM12 3v4M12 7v3M12 10v3M12 13v3M12 16v5"/></svg>`;
  }
  if (["doc", "docx", "txt", "md"].includes(ext)) {
    return `<svg viewBox="0 0 24 24"><path d="M6 3h9l3 3v15H6zM15 3v4h4M9 11h6M9 15h6"/></svg>`;
  }
  if (["mp3", "wav", "ogg", "m4a"].includes(ext)) {
    return `<svg viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>`;
  }
  if (["mp4", "mov", "avi", "mkv", "webm"].includes(ext)) {
    return `<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24"><path d="M6 3h9l3 3v15H6zM15 3v4h4"/></svg>`;
}

function formatSize(bytes) {
  if (!bytes) return "0 ب";
  if (bytes < 1024) return `${bytes} ب`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} ك ب`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} م ب`;
  return `${(bytes / 1073741824).toFixed(1)} ج ب`;
}

function formatDate(timestamp) {
  if (!timestamp) return "غير معروف";
  return new Intl.DateTimeFormat("ar", { month: "short", day: "numeric" }).format(timestamp);
}

function displayType(item) {
  if (item.kind === "directory") return "مجلد";
  return item.type || (fileExtension(item.name) ? `نوع غير معروف (.${fileExtension(item.name)})` : "نوع غير معروف");
}

function visibleItems(items) {
  let result = [...items];
  const query = $("#searchInput").value.trim().toLocaleLowerCase();
  if (query) result = result.filter((item) => item.name.toLocaleLowerCase().includes(query));
  if (state.view === "recent") {
    const recentKeys = new Set(state.recent);
    result = result.filter((item) => recentKeys.has(item.key));
  }
  if (state.view === "favorites") result = result.filter((item) => state.favorites.has(item.key));

  const sort = $("#sortSelect").value;
  result.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    if (sort === "size") return (b.size || 0) - (a.size || 0);
    if (sort === "modified") return (b.modified || 0) - (a.modified || 0);
    if (sort === "kind") return displayType(a).localeCompare(displayType(b), "ar");
    return a.name.localeCompare(b.name, "ar");
  });
  return result;
}

function releasePreviews() {
  previewURLs.forEach((url) => URL.revokeObjectURL(url));
  previewURLs.clear();
}

async function renderItems(items) {
  const renderVersion = ++state.renderVersion;
  const visible = visibleItems(items);
  releasePreviews();
  grid.classList.toggle("list-layout", state.layout === "list");
  grid.querySelectorAll(".file-card").forEach((card) => card.remove());

  const folders = items.filter((item) => item.kind === "directory").length;
  const files = items.filter((item) => item.kind === "file");
  $("#folderCount").textContent = folders;
  $("#fileCount").textContent = files.length;
  $("#fileSize").textContent = formatSize(files.reduce((sum, item) => sum + (item.size || 0), 0));
  $("#newFolderButton").disabled = state.view !== "files" || state.importing;

  if (!visible.length) {
    emptyState.hidden = false;
    if (!grid.contains(emptyState)) grid.prepend(emptyState);
    emptyState.querySelector("h3").textContent = !items.length
      ? state.mode === "library" && !state.entries.length ? "مكتبتك المحلية فارغة" : "لا توجد عناصر في هذا المجلد"
      : "لا توجد عناصر مطابقة";
    emptyState.querySelector("p").textContent = $("#searchInput").value
      ? "جرّب كلمة بحث أخرى."
      : state.mode === "library" && !state.entries.length
        ? "استورد ملفات من جهازك لتظهر هنا."
        : "أضف مجلدًا أو ملفًا إلى المجلد الحالي.";
    emptyState.querySelector("button").hidden = state.mode !== "library" || state.entries.length > 0;
    return;
  }
  emptyState.hidden = true;

  for (const item of visible) {
    const card = document.createElement("article");
    card.className = `file-card ${item.kind === "directory" ? "folder" : ""}`;
    card.dataset.key = item.key;

    let preview = fileIcon(item.kind, item.name);
    const canPreviewImage = item.kind === "file" && /\.(jpg|jpeg|png|gif|webp)$/i.test(item.name);
    if (canPreviewImage) {
      try {
        const file = item.blob || await item.handle.getFile();
        if (renderVersion !== state.renderVersion) return;
        const url = URL.createObjectURL(file);
        preview = `<img src="${url}" alt="" />`;
        previewURLs.add(url);
      } catch {
        showToast(`تعذر إنشاء معاينة الملف «${item.name}».`);
      }
    }

    const favorite = state.favorites.has(item.key);
    card.innerHTML = `
      ${favorite ? `<span class="favorite-mark" title="مفضلة"><svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/></svg></span>` : ""}
      <button class="file-card-main">
        <span class="file-preview ${preview.startsWith("<img") ? "image-preview" : ""}">${preview}</span>
        <span class="file-info">
          <span class="file-name"></span>
          <span class="file-meta"></span>
        </span>
      </button>
      <button class="more-button">•••</button>
    `;
    card.querySelector(".file-name").textContent = item.name;
    card.querySelector(".file-meta").textContent = item.kind === "directory"
      ? "مجلد"
      : `${formatSize(item.size || 0)} · ${displayType(item)} · ${formatDate(item.modified)}`;
    const mainButton = card.querySelector(".file-card-main");
    mainButton.setAttribute("aria-label", item.name);
    card.querySelector(".more-button").setAttribute("aria-label", `خيارات ${item.name}`);
    mainButton.addEventListener("click", () => openItem(item));
    card.querySelector(".more-button").addEventListener("click", (event) => openContext(event, item));
    card.addEventListener("contextmenu", (event) => openContext(event, item));
    grid.append(card);
  }
}

async function openItem(item) {
  if (item.kind === "directory") {
    if (state.mode === "library") {
      state.directoryPath = item.path;
      state.stack.push({ name: item.name, path: item.path });
    } else {
      state.directory = item.handle;
      state.stack.push({ name: item.name, path: item.key, handle: item.handle });
    }
    await refresh();
    return;
  }
  try {
    const file = item.blob || await item.handle.getFile();
    const url = URL.createObjectURL(file);
    const opened = window.open(url, "_blank", "noopener");
    if (!opened) showToast("منع المتصفح فتح الملف. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    state.recent.unshift(item.key);
    state.recent = [...new Set(state.recent)].slice(0, 50);
    localStorage.setItem("nazzam-recent", JSON.stringify(state.recent));
  } catch (error) {
    showToast(errorMessage(error, "تعذر فتح الملف."));
  }
}

function updateBreadcrumb() {
  const breadcrumb = $("#breadcrumb");
  breadcrumb.replaceChildren();
  state.stack.forEach((part, index) => {
    const button = document.createElement("button");
    button.textContent = part.name;
    button.addEventListener("click", async () => {
      state.stack = state.stack.slice(0, index + 1);
      if (state.mode === "library") state.directoryPath = part.path;
      else state.directory = part.handle;
      await refresh();
    });
    breadcrumb.append(button);
    if (index < state.stack.length - 1) {
      const separator = document.createElement("span");
      separator.textContent = "‹";
      breadcrumb.append(separator);
    }
  });
}

function openContext(event, item) {
  event.preventDefault();
  state.contextItem = item;
  menu.querySelector('[data-action="favorite"]').textContent = state.favorites.has(item.key)
    ? "إزالة من المفضلة"
    : "إضافة للمفضلة";
  menu.hidden = false;
  const x = Math.min(event.clientX, window.innerWidth - 160);
  const y = Math.min(event.clientY, window.innerHeight - 130);
  menu.style.right = `${window.innerWidth - x - 150}px`;
  menu.style.left = "auto";
  menu.style.top = `${Math.max(4, y)}px`;
}

function showNameDialog(mode, item) {
  $("#nameDialogTitle").textContent = mode === "create" ? "مجلد جديد" : "إعادة تسمية";
  nameInput.value = item?.name || "";
  dialog.dataset.mode = mode;
  dialog.showModal();
  setTimeout(() => mode === "create" ? nameInput.focus() : nameInput.select(), 50);
}

async function newFolder() {
  if (state.view !== "files") return;
  showNameDialog("create");
}

function saveArray(key, values) {
  try {
    localStorage.setItem(key, JSON.stringify(values));
    return true;
  } catch {
    showToast("تعذر حفظ تفضيلاتك في المتصفح.");
    return false;
  }
}

function descendantPath(path, candidate) {
  return candidate === path || candidate.startsWith(`${path}/`);
}

async function deleteItem(item) {
  if (!confirm(`حذف "${item.name}"؟ ${state.mode === "library" ? "سيُحذف من التخزين المحلي فقط، وليس من المجلد الأصلي." : ""}`)) return;
  try {
    if (state.mode === "library") {
      const paths = state.entries
        .filter((entry) => item.kind === "directory" ? descendantPath(item.path, entry.path) : entry.path === item.path)
        .map((entry) => entry.path);
      await removeLocalEntries(paths);
      state.favorites = new Set([...state.favorites].filter((key) => !paths.some((path) => descendantPath(path, key))));
      state.recent = state.recent.filter((key) => !paths.some((path) => descendantPath(path, key)));
    } else {
      await state.directory.removeEntry(item.name, { recursive: item.kind === "directory" });
      state.favorites.delete(item.key);
      state.recent = state.recent.filter((key) => key !== item.key && !key.startsWith(`${item.key}/`));
    }
    saveArray("nazzam-favorites", [...state.favorites]);
    saveArray("nazzam-recent", state.recent);
    await refresh();
    showToast("تم الحذف.");
  } catch (error) {
    showToast(errorMessage(error, "تعذر حذف العنصر."));
  }
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 3200);
}

function errorMessage(error, fallback) {
  if (error?.name === "QuotaExceededError") return "امتلأت مساحة التخزين المتاحة لهذا الموقع.";
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") return "لم يُمنح الإذن اللازم. تحقق من إعدادات المتصفح.";
  return fallback;
}

function cleanPathParts(path) {
  return path
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..");
}

function uniqueName(parentPath, desiredName, byPath) {
  const candidatePath = parentPath ? `${parentPath}/${desiredName}` : desiredName;
  if (!byPath.has(candidatePath)) return desiredName;
  const dot = desiredName.lastIndexOf(".");
  const stem = dot > 0 ? desiredName.slice(0, dot) : desiredName;
  const extension = dot > 0 ? desiredName.slice(dot) : "";
  let suffix = 2;
  while (byPath.has(parentPath ? `${parentPath}/${stem} (${suffix})${extension}` : `${stem} (${suffix})${extension}`)) suffix += 1;
  return `${stem} (${suffix})${extension}`;
}

function appendImportStatus(file, status, message) {
  const list = $("#importStatusList");
  const row = document.createElement("li");
  const name = document.createElement("span");
  const details = document.createElement("span");
  const result = document.createElement("strong");
  name.className = "import-file-name";
  name.textContent = file.webkitRelativePath || file.name;
  details.textContent = `${formatSize(file.size)} · ${file.type || "نوع غير معروف"}`;
  result.textContent = message;
  result.className = status;
  row.append(name, details, result);
  list.append(row);
}

function setImportButtonsDisabled(disabled) {
  state.importing = disabled;
  $("#importFilesButton").disabled = disabled;
  $("#importFolderButton").disabled = disabled;
  $("#openFolderButton").disabled = disabled;
  $("#newFolderButton").disabled = disabled;
  filesInput.disabled = disabled;
  folderInput.disabled = disabled;
}

async function importFiles(fileList) {
  const files = [...fileList];
  if (!files.length || state.importing) return;
  setImportButtonsDisabled(true);
  activateFilesView();
  state.mode = "library";
  persistMode("library");
  state.directoryPath = "";
  state.stack = [{ name: "المكتبة المحلية", path: "" }];
  $("#importStatus").hidden = false;
  $("#importStatusList").replaceChildren();
  $("#importStatusTitle").textContent = `جارٍ استيراد ${files.length} ملف`;
  try {
    state.entries = await readLocalEntries();
    const byPath = new Map(state.entries.map((entry) => [entry.path, entry]));
    let imported = 0;
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      try {
        const parts = cleanPathParts(file.webkitRelativePath || file.name);
        if (!parts.length) throw new Error("اسم الملف غير صالح.");
        let parentPath = "";
        for (const folderName of parts.slice(0, -1)) {
          let folderPath = parentPath ? `${parentPath}/${folderName}` : folderName;
          let existing = byPath.get(folderPath);
          if (existing && existing.kind !== "directory") {
            const name = uniqueName(parentPath, folderName, byPath);
            folderPath = parentPath ? `${parentPath}/${name}` : name;
            existing = null;
          }
          if (!existing) {
            const entry = {
              path: folderPath,
              name: folderPath.slice(parentPath ? parentPath.length + 1 : 0),
              kind: "directory",
              size: 0,
              type: "",
              modified: Date.now()
            };
            await putLocalEntry(entry);
            byPath.set(folderPath, entry);
            state.entries.push(entry);
          }
          parentPath = folderPath;
        }

        const originalName = parts[parts.length - 1];
        const name = uniqueName(parentPath, originalName, byPath);
        const path = parentPath ? `${parentPath}/${name}` : name;
        const entry = {
          path,
          name,
          kind: "file",
          size: file.size,
          type: file.type,
          modified: file.lastModified,
          blob: file
        };
        await putLocalEntry(entry);
        byPath.set(path, entry);
        state.entries.push(entry);
        imported += 1;
        appendImportStatus(file, "success", "تم الاستيراد");
      } catch (error) {
        appendImportStatus(file, "failure", errorMessage(error, "فشل الاستيراد"));
        if (error?.name === "QuotaExceededError") {
          for (const remaining of files.slice(index + 1)) appendImportStatus(remaining, "failure", "لم يُستورد: امتلأت المساحة");
          break;
        }
      }
      $("#importStatusTitle").textContent = `استيراد الملفات: ${index + 1} من ${files.length}`;
    }
    await refresh();
    showToast(imported ? `تم استيراد ${imported} من ${files.length} ملف إلى التخزين المحلي.` : "لم يتم استيراد أي ملف.");
    $("#importStatusTitle").textContent = `اكتمل الاستيراد: ${imported} من ${files.length} ملف`;
  } catch (error) {
    showToast(errorMessage(error, "تعذر بدء استيراد الملفات."));
    $("#importStatusTitle").textContent = "تعذر إكمال الاستيراد";
  } finally {
    setImportButtonsDisabled(false);
    filesInput.value = "";
    folderInput.value = "";
  }
}

function remapKeySet(values, oldPath, newPath) {
  return [...values].map((key) => descendantPath(oldPath, key) ? `${newPath}${key.slice(oldPath.length)}` : key);
}

async function renameEntry(item, newName) {
  if (state.mode === "library") {
    const parentPath = pathParent(item.path);
    const newPath = parentPath ? `${parentPath}/${newName}` : newName;
    const moving = state.entries.filter((entry) => item.kind === "directory"
      ? descendantPath(item.path, entry.path)
      : entry.path === item.path);
    const movingPaths = new Set(moving.map((entry) => entry.path));
    if (state.entries.some((entry) => entry.path === newPath && !movingPaths.has(entry.path))) {
      throw new Error("يوجد عنصر بهذا الاسم بالفعل.");
    }
    const updated = moving.map((entry) => {
      const path = `${newPath}${entry.path.slice(item.path.length)}`;
      return { ...entry, path, name: path.slice(pathParent(path).length ? pathParent(path).length + 1 : 0) };
    });
    await updateLocalEntries([...movingPaths], updated);
    state.favorites = new Set(remapKeySet(state.favorites, item.path, newPath));
    state.recent = remapKeySet(state.recent, item.path, newPath);
  } else {
    if (state.items.some((entry) => entry.name === newName)) throw new Error("يوجد عنصر بهذا الاسم بالفعل.");
    if (item.kind === "directory") {
      const source = await state.directory.getDirectoryHandle(item.name);
      const target = await state.directory.getDirectoryHandle(newName, { create: true });
      await copyDirectory(source, target);
      await state.directory.removeEntry(item.name, { recursive: true });
    } else {
      const source = await state.directory.getFileHandle(item.name);
      const file = await source.getFile();
      const target = await state.directory.getFileHandle(newName, { create: true });
      const writable = await target.createWritable();
      await writable.write(file);
      await writable.close();
      await state.directory.removeEntry(item.name);
    }
    const newKey = item.key.slice(0, item.key.length - item.name.length) + newName;
    state.favorites = new Set(remapKeySet(state.favorites, item.key, newKey));
    state.recent = remapKeySet(state.recent, item.key, newKey);
  }
  saveArray("nazzam-favorites", [...state.favorites]);
  saveArray("nazzam-recent", state.recent);
}

async function copyDirectory(source, target) {
  for await (const [name, handle] of source.entries()) {
    if (handle.kind === "directory") {
      await copyDirectory(handle, await target.getDirectoryHandle(name, { create: true }));
    } else {
      const file = await handle.getFile();
      const writableHandle = await target.getFileHandle(name, { create: true });
      const writable = await writableHandle.createWritable();
      await writable.write(file);
      await writable.close();
    }
  }
}

async function updateStorageEstimate() {
  const fill = $("#storageFill");
  const percent = $("#usedPercent");
  const text = $("#storageText");
  if (!navigator.storage?.estimate) {
    percent.textContent = "غير متاح";
    text.textContent = "تقدير مساحة المتصفح غير متاح";
    fill.style.width = "0";
    return;
  }
  try {
    const { usage, quota } = await navigator.storage.estimate();
    if (!Number.isFinite(usage) || !Number.isFinite(quota) || quota <= 0) throw new Error("Storage estimate unavailable");
    const ratio = Math.min(100, Math.round((usage / quota) * 100));
    percent.textContent = `${ratio}%`;
    text.textContent = `${formatSize(usage)} من ${formatSize(quota)} تقريبًا`;
    fill.style.width = `${ratio}%`;
  } catch {
    percent.textContent = "غير متاح";
    text.textContent = "تقدير مساحة المتصفح غير متاح";
    fill.style.width = "0";
  }
}

$("#openFolderButton").addEventListener("click", openFolder);
$("#emptyOpenButton").addEventListener("click", () => $("#importFilesButton").click());
$("#importFilesButton").addEventListener("click", () => filesInput.click());
$("#importFolderButton").addEventListener("click", () => {
  if (!("webkitdirectory" in folderInput)) {
    showToast("استيراد المجلد غير مدعوم في هذا المتصفح. اختر عدة ملفات بدلًا من ذلك.");
    return;
  }
  folderInput.click();
});
filesInput.addEventListener("change", () => importFiles(filesInput.files));
folderInput.addEventListener("change", () => importFiles(folderInput.files));
$("#closeImportStatus").addEventListener("click", () => $("#importStatus").hidden = true);
$("#newFolderButton").addEventListener("click", newFolder);
$("#searchInput").addEventListener("input", () => renderItems(state.items));
$("#sortSelect").addEventListener("change", () => renderItems(state.items));

document.querySelectorAll("[data-layout]").forEach((button) => {
  button.addEventListener("click", () => {
    state.layout = button.dataset.layout;
    document.querySelectorAll("[data-layout]").forEach((item) => item.classList.toggle("active", item === button));
    renderItems(state.items);
  });
});

document.querySelectorAll(".nav-item").forEach((button) => {
  button.addEventListener("click", async () => {
    document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    state.view = button.dataset.view;
    $("#pageTitle").textContent = button.textContent.trim();
    $("#eyebrow").textContent = state.view === "files" ? "المجلد الرئيسي" : "المكتبة المحلية";
    $("#sectionTitle").textContent = state.view === "recent" ? "مفتوحة مؤخرًا" : state.view === "favorites" ? "عناصر مفضلة" : "كل العناصر";
    await renderItems(state.items);
    $("#sidebar").classList.remove("open");
  });
});

$("#menuButton").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target) && !event.target.closest(".more-button") && !event.target.closest(".file-card")) menu.hidden = true;
});

menu.addEventListener("click", async (event) => {
  const action = event.target.dataset.action;
  if (!action || !state.contextItem) return;
  menu.hidden = true;
  if (action === "rename") showNameDialog("rename", state.contextItem);
  if (action === "delete") await deleteItem(state.contextItem);
  if (action === "favorite") {
    const key = state.contextItem.key;
    if (state.favorites.has(key)) state.favorites.delete(key);
    else state.favorites.add(key);
    saveArray("nazzam-favorites", [...state.favorites]);
    await renderItems(state.items);
  }
});

nameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name || name === "." || name === ".." || /[/\\]/.test(name)) {
    showToast("أدخل اسمًا صالحًا لا يحتوي على مسار.");
    return;
  }
  try {
    if (dialog.dataset.mode === "rename" && state.contextItem) {
      await renameEntry(state.contextItem, name);
    } else if (state.mode === "library") {
      const parentPath = state.directoryPath;
      const path = parentPath ? `${parentPath}/${name}` : name;
      if (state.entries.some((entry) => entry.path === path)) throw new Error("يوجد عنصر بهذا الاسم بالفعل.");
      const entry = { path, name, kind: "directory", size: 0, type: "", modified: Date.now() };
      await putLocalEntry(entry);
    } else {
      if (state.items.some((entry) => entry.name === name)) throw new Error("يوجد عنصر بهذا الاسم بالفعل.");
      await state.directory.getDirectoryHandle(name, { create: true });
    }
    dialog.close();
    await refresh();
    showToast(dialog.dataset.mode === "rename" ? "تمت إعادة التسمية." : "تم إنشاء المجلد.");
  } catch (error) {
    showToast(errorMessage(error, error.message || "تعذر حفظ التغيير."));
  }
});

async function requestInstall() {
  if (!state.deferredInstall) {
    showToast("من قائمة المتصفح اختر «تثبيت التطبيق».");
    return;
  }
  await state.deferredInstall.prompt();
  await state.deferredInstall.userChoice;
  state.deferredInstall = null;
  $("#installButton").hidden = true;
}

$("#cancelName").addEventListener("click", () => dialog.close());
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.deferredInstall = event;
  $("#installButton").hidden = false;
});
$("#installButton").addEventListener("click", requestInstall);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => showToast("تعذر تفعيل العمل دون اتصال."));
  });
}

(async () => {
  try {
    const savedMode = localStorage.getItem("nazzam-mode");
    if (savedMode !== "library") {
      const handle = await loadHandle();
      if (handle && await ensurePermission(handle)) {
        activateFilesView();
        state.mode = "direct";
        state.root = handle;
        state.directory = handle;
        state.stack = [{ name: handle.name, path: "", handle }];
        persistMode("direct");
      } else if (savedMode === "direct") {
        persistMode("library");
      }
    }
  } catch (error) {
    showToast(errorMessage(error, "تعذر استعادة المجلد السابق."));
  }
  await refresh();
})();
