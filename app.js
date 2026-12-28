const CATEGORIES = ["Images", "Documents", "Videos", "Audio", "Archives", "Others"];
const EXTENSIONS = {
  Images: new Set(["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "tif", "tiff", "heic", "avif"]),
  Documents: new Set(["pdf", "doc", "docx", "odt", "rtf", "txt", "md", "csv", "xls", "xlsx", "ppt", "pptx", "html", "json"]),
  Videos: new Set(["mp4", "mov", "avi", "mkv", "webm", "m4v", "mpeg", "mpg", "3gp"]),
  Audio: new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac", "wma", "opus"]),
  Archives: new Set(["zip", "rar", "7z", "tar", "gz", "bz2", "xz"]),
  Others: new Set()
};

const state = { files: [], nextId: 0 };
const $ = (selector) => document.querySelector(selector);
const fileInput = $("#fileInput");
const dropZone = $("#dropZone");
const grid = $("#fileGrid");
const emptyState = $("#emptyState");
const preview = $("#renamePreview");

function categoryFor(file) {
  const extension = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "";
  for (const category of CATEGORIES) {
    if (EXTENSIONS[category].has(extension)) return category;
  }
  const type = file.type.toLowerCase();
  if (type.startsWith("image/")) return "Images";
  if (type.startsWith("video/")) return "Videos";
  if (type.startsWith("audio/")) return "Audio";
  return "Others";
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}

function escapeHTML(value) {
  const element = document.createElement("span");
  element.textContent = value;
  return element.innerHTML;
}

function duplicates() {
  const seen = new Set();
  const duplicateIds = new Set();
  for (const entry of state.files) {
    const key = `${entry.file.name.toLocaleLowerCase()}\u0000${entry.file.size}`;
    if (seen.has(key)) duplicateIds.add(entry.id);
    else seen.add(key);
  }
  return duplicateIds;
}

function selectedFiles() {
  return state.files.filter((entry) => entry.selected);
}

function generatedNames(entries) {
  const prefix = $("#renamePrefix").value.trim().replace(/[\\/:*?"<>|]/g, "-") || "File";
  const padding = Number($("#numberPadding").value);
  const date = $("#includeDate").checked
    ? `_${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`
    : "";
  return new Map(entries.map((entry, index) => {
    const name = entry.file.name;
    const extension = name.includes(".") ? `.${name.split(".").pop()}` : "";
    const number = String(index + 1).padStart(padding, "0");
    return [entry.id, `${prefix}${date}_${number}${extension}`];
  }));
}

function render() {
  const query = $("#searchInput").value.trim().toLocaleLowerCase();
  const duplicatesFound = duplicates();
  const matches = state.files.filter((entry) => entry.file.name.toLocaleLowerCase().includes(query));
  const totalSize = state.files.reduce((sum, entry) => sum + entry.file.size, 0);
  const categoryCount = new Set(state.files.map((entry) => entry.category)).size;

  $("#fileCount").textContent = selectedFiles().length;
  $("#storageText").textContent = state.files.length ? `${formatSize(totalSize)} in this batch` : "Choose files to get started";
  $("#storageFill").style.width = `${Math.min(100, state.files.length ? 100 : 0)}%`;
  $("#summaryFolders").textContent = categoryCount;
  $("#summaryFiles").textContent = state.files.length;
  $("#summarySize").textContent = formatSize(totalSize);
  $("#duplicateCount").textContent = duplicatesFound.size ? `(${duplicatesFound.size})` : "";
  $("#removeDuplicates").disabled = duplicatesFound.size === 0;
  $("#downloadZip").disabled = state.files.length === 0;
  $("#previewButton").disabled = selectedFiles().length === 0;
  $("#applyRename").disabled = selectedFiles().length === 0;
  $("#selectAll").textContent = selectedFiles().length === state.files.length && state.files.length ? "Deselect all" : "Select all";
  $("#selectAll").disabled = state.files.length === 0;

  const categoryList = $("#categoryList");
  categoryList.replaceChildren();
  for (const category of CATEGORIES) {
    const count = state.files.filter((entry) => entry.category === category).length;
    if (!count) continue;
    const chip = document.createElement("span");
    chip.className = "category-chip";
    chip.textContent = `${category} · ${count}`;
    categoryList.append(chip);
  }

  grid.querySelectorAll(".file-card").forEach((card) => card.remove());
  emptyState.hidden = state.files.length > 0 && matches.length > 0;
  if (state.files.length && !matches.length) {
    emptyState.querySelector("h3").textContent = "No matching files";
    emptyState.querySelector("p").textContent = "Try another search term.";
  } else {
    emptyState.querySelector("h3").textContent = "Your file desk is ready";
    emptyState.querySelector("p").textContent = "Choose or drop files above to sort, rename, and package them.";
  }
  if (!state.files.length) return;

  for (const entry of matches) {
    const card = document.createElement("article");
    card.className = `file-card${duplicatesFound.has(entry.id) ? " duplicate" : ""}`;
    const label = entry.file.type.startsWith("image/")
      ? `<span class="file-type-icon">▧</span>`
      : `<span class="file-type-icon">${escapeHTML(entry.category.slice(0, 1))}</span>`;
    card.innerHTML = `
      <label class="file-select" aria-label="Select ${escapeHTML(entry.file.name)}">
        <input type="checkbox" ${entry.selected ? "checked" : ""} />
      </label>
      <span class="file-preview">${label}</span>
      <span class="file-info">
        <span class="file-name" title="${escapeHTML(entry.outputName || entry.file.name)}">${escapeHTML(entry.outputName || entry.file.name)}</span>
        <span class="file-meta">${entry.category} · ${formatSize(entry.file.size)}</span>
        ${duplicatesFound.has(entry.id) ? '<span class="duplicate-label">Duplicate</span>' : ""}
      </span>`;
    card.querySelector("input").addEventListener("change", (event) => {
      entry.selected = event.target.checked;
      render();
      updatePreview();
    });
    grid.append(card);
  }
}

function addFiles(fileList) {
  const files = Array.from(fileList);
  for (const file of files) {
    state.files.push({ id: state.nextId++, file, category: categoryFor(file), selected: true, outputName: file.name });
  }
  if (files.length) {
    render();
    updatePreview();
    showToast(`${files.length} file${files.length === 1 ? "" : "s"} added.`);
  }
}

function updatePreview() {
  const entries = selectedFiles();
  if (!entries.length) {
    preview.textContent = "Select files to preview their new names.";
    return;
  }
  const names = generatedNames(entries);
  preview.replaceChildren();
  const heading = document.createElement("p");
  heading.className = "preview-count";
  heading.textContent = `Preview for ${entries.length} selected file${entries.length === 1 ? "" : "s"}`;
  preview.append(heading);
  for (const entry of entries.slice(0, 8)) {
    const row = document.createElement("div");
    row.className = "preview-row";
    const oldName = document.createElement("span");
    oldName.textContent = entry.file.name;
    const arrow = document.createElement("span");
    arrow.textContent = "→";
    const newName = document.createElement("strong");
    newName.textContent = names.get(entry.id);
    row.append(oldName, arrow, newName);
    preview.append(row);
  }
  if (entries.length > 8) {
    const remainder = document.createElement("p");
    remainder.textContent = `And ${entries.length - 8} more…`;
    preview.append(remainder);
  }
}

async function downloadZip() {
  if (!window.JSZip) {
    showToast("ZIP export needs an internet connection to load the ZIP library.");
    return;
  }
  const button = $("#downloadZip");
  button.disabled = true;
  button.textContent = "Preparing ZIP…";
  try {
    const zip = new window.JSZip();
    for (const entry of state.files) {
      zip.folder(entry.category).file(entry.outputName, entry.file);
    }
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "organized-files.zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    showToast("Your organized ZIP is ready.");
  } catch (error) {
    console.error("Could not create ZIP archive:", error);
    showToast("Could not create the ZIP file. Please try again.");
  } finally {
    button.textContent = "Download Organized ZIP";
    button.disabled = state.files.length === 0;
  }
}

function removeDuplicates() {
  const duplicateIds = duplicates();
  if (!duplicateIds.size) return;
  state.files = state.files.filter((entry) => !duplicateIds.has(entry.id));
  render();
  updatePreview();
  showToast(`${duplicateIds.size} duplicate file${duplicateIds.size === 1 ? "" : "s"} removed.`);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2800);
}

fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});

for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("dragging");
  });
}
dropZone.addEventListener("drop", (event) => addFiles(event.dataTransfer.files));

$("#searchInput").addEventListener("input", render);
$("#renamePrefix").addEventListener("input", updatePreview);
$("#numberPadding").addEventListener("change", updatePreview);
$("#includeDate").addEventListener("change", updatePreview);
$("#previewButton").addEventListener("click", updatePreview);
$("#applyRename").addEventListener("click", () => {
  const names = generatedNames(selectedFiles());
  for (const entry of selectedFiles()) entry.outputName = names.get(entry.id);
  render();
  updatePreview();
  showToast(`${names.size} new file name${names.size === 1 ? "" : "s"} applied for export.`);
});
$("#selectAll").addEventListener("click", () => {
  const select = selectedFiles().length !== state.files.length;
  state.files.forEach((entry) => { entry.selected = select; });
  render();
  updatePreview();
});
$("#removeDuplicates").addEventListener("click", removeDuplicates);
$("#downloadZip").addEventListener("click", downloadZip);

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  $("#installButton").hidden = false;
  $("#installButton").addEventListener("click", async () => {
    await event.prompt();
    $("#installButton").hidden = true;
  }, { once: true });
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => console.error("Service worker registration failed:", error));
  });
}

render();
