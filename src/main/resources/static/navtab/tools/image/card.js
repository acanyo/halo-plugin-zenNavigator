/*
 * 图片压缩小组件
 *
 * 逻辑源自「轻压」单页工具（image-compressor.html），原样保留：
 * 选图/拖拽/粘贴 → 按设置（格式、质量、最大宽高）在 canvas 里重编码 → 逐张下载。
 * 全部在浏览器本地完成，图片不会上传。
 *
 * 外层包了个 IIFE，等窗口第一次打开时才初始化（没打开就不占资源）。
 */
(function () {
    'use strict';

    var inited = false;

    function boot() {
        if (inited) {
            return;
        }

        inited = true;
        (() => {
              "use strict";
        
              const els = {
                dropzone: document.querySelector("#dropzone"),
                fileInput: document.querySelector("#fileInput"),
                chooseBtn: document.querySelector("#chooseBtn"),
                queue: document.querySelector("#queue"),
                fileList: document.querySelector("#fileList"),
                fileTemplate: document.querySelector("#fileTemplate"),
                fileCount: document.querySelector("#fileCount"),
                clearBtn: document.querySelector("#clearBtn"),
                downloadAllBtn: document.querySelector("#downloadAllBtn"),
                originalTotal: document.querySelector("#originalTotal"),
                compressedTotal: document.querySelector("#compressedTotal"),
                savedTotal: document.querySelector("#savedTotal"),
                format: document.querySelector("#format"),
                formatSelect: document.querySelector("#formatSelect"),
                formatTrigger: document.querySelector("#formatTrigger"),
                formatTriggerValue: document.querySelector("#formatTriggerValue"),
                formatMenu: document.querySelector("#formatMenu"),
                formatHelp: document.querySelector("#formatHelp"),
                flowOutput: document.querySelector("#flowOutput"),
                quality: document.querySelector("#quality"),
                qualityValue: document.querySelector("#qualityValue"),
                qualityHelp: document.querySelector("#qualityHelp"),
                resizeEnabled: document.querySelector("#resizeEnabled"),
                sizeMode: document.querySelector("#sizeMode"),
                fmtGrid: document.querySelector("#fmtGrid"),
                qSeg: document.querySelector("#qSeg"),
                dimensionFields: document.querySelector("#dimensionFields"),
                maxWidth: document.querySelector("#maxWidth"),
                maxHeight: document.querySelector("#maxHeight"),
                toastRegion: document.querySelector("#toastRegion"),
                previewDialog: document.querySelector("#previewDialog"),
                previewTitle: document.querySelector("#previewTitle"),
                previewImage: document.querySelector("#previewImage"),
                previewClose: document.querySelector("#previewClose")
              };
        
              const supportedTypes = new Set([
                "image/jpeg", "image/png", "image/apng", "image/webp", "image/avif",
                "image/gif", "image/bmp", "image/x-ms-bmp", "image/svg+xml",
                "image/x-icon", "image/vnd.microsoft.icon", "image/heic", "image/heif",
                "image/tiff"
              ]);
              const supportedExtensions = new Set([
                "jpg", "jpeg", "jfif", "png", "apng", "webp", "avif", "gif", "bmp",
                "svg", "ico", "heic", "heif", "tif", "tiff"
              ]);
              const items = [];
              let nextId = 1;
              let settingsTimer = 0;
              let formatMenuTimer = 0;
              let processing = false;
        
              function iconCheck() {
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
              }
        
              function showToast(message) {
                const toast = document.createElement("div");
                toast.className = "toast";
                toast.innerHTML = iconCheck() + "<span></span>";
                toast.querySelector("span").textContent = message;
                els.toastRegion.appendChild(toast);
                window.setTimeout(() => {
                  toast.style.opacity = "0";
                  toast.style.transform = "translateY(-6px)";
                  window.setTimeout(() => toast.remove(), 220);
                }, 2600);
              }
        
              function formatOptions() {
                return Array.from(els.formatMenu.querySelectorAll(".format-option"));
              }
        
              function syncFormatControl() {
                const options = formatOptions();
                const selected = options.find(option => option.dataset.value === els.format.value && !option.disabled)
                  || options.find(option => !option.disabled);
                if (!selected) return;
                if (els.format.value !== selected.dataset.value) els.format.value = selected.dataset.value;
                options.forEach(option => {
                  option.setAttribute("aria-selected", String(option === selected));
                  option.classList.toggle("is-highlighted", false);
                });
                const name = selected.querySelector(".option-name").textContent;
                const note = selected.querySelector(".option-note").textContent;
                els.formatTriggerValue.textContent = name + " · " + note;
                els.flowOutput.textContent = name;
              }
        
              function openFormatMenu({ focusSelected = false } = {}) {
                if (els.formatTrigger.getAttribute("aria-expanded") === "true") return;
                window.clearTimeout(formatMenuTimer);
                els.formatMenu.hidden = false;
                els.formatMenu.classList.remove("is-closing");
                const triggerRect = els.formatTrigger.getBoundingClientRect();
                els.formatMenu.classList.toggle(
                  "opens-up",
                  triggerRect.bottom + 280 > window.innerHeight && triggerRect.top > 280
                );
                els.formatTrigger.setAttribute("aria-expanded", "true");
                els.formatMenu.getBoundingClientRect();
                els.formatMenu.classList.add("is-open");
                if (focusSelected) {
                  const selected = formatOptions().find(option => option.getAttribute("aria-selected") === "true" && !option.disabled);
                  if (selected) selected.focus();
                }
              }
        
              function closeFormatMenu({ returnFocus = false } = {}) {
                if (els.formatTrigger.getAttribute("aria-expanded") !== "true") return;
                els.formatTrigger.setAttribute("aria-expanded", "false");
                els.formatMenu.classList.remove("is-open");
                els.formatMenu.classList.add("is-closing");
                formatMenuTimer = window.setTimeout(() => {
                  els.formatMenu.hidden = true;
                  els.formatMenu.classList.remove("is-closing", "opens-up");
                }, 160);
                if (returnFocus) els.formatTrigger.focus();
              }
        
              function setFormat(value, { returnFocus = false } = {}) {
                const option = formatOptions().find(candidate => candidate.dataset.value === value);
                if (!option || option.disabled) return;
                els.format.value = value;
                syncFormatControl();
                els.flowOutput.classList.add("is-updating");
                window.setTimeout(() => els.flowOutput.classList.remove("is-updating"), 180);
                els.format.dispatchEvent(new Event("change", { bubbles: true }));
                closeFormatMenu({ returnFocus });
              }
        
              function moveFormatFocus(step) {
                const options = formatOptions().filter(option => !option.disabled);
                if (!options.length) return;
                const activeIndex = options.indexOf(document.activeElement);
                const nextIndex = activeIndex < 0
                  ? (step > 0 ? 0 : options.length - 1)
                  : (activeIndex + step + options.length) % options.length;
                options[nextIndex].focus();
              }
        
              function formatBytes(bytes) {
                if (!Number.isFinite(bytes) || bytes < 0) return "—";
                if (bytes === 0) return "0 B";
                const units = ["B", "KB", "MB", "GB"];
                const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
                const value = bytes / Math.pow(1024, index);
                const digits = index === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
                return value.toFixed(digits) + " " + units[index];
              }
        
              function safeBaseName(name) {
                return name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "-").trim() || "image";
              }
        
              function fileExtension(name = "") {
                const match = name.toLowerCase().match(/\.([a-z0-9]+)$/);
                return match ? match[1] : "";
              }
        
              function isSupportedInput(file) {
                return supportedTypes.has(file.type) || supportedExtensions.has(fileExtension(file.name));
              }
        
              function normalizeMime(type) {
                if (type === "image/jpg") return "image/jpeg";
                if (type === "image/x-ms-bmp") return "image/bmp";
                if (type === "image/vnd.microsoft.icon") return "image/x-icon";
                return type;
              }
        
              function formatName(type, name = "") {
                const normalized = normalizeMime(type);
                const names = {
                  "image/jpeg": "JPEG",
                  "image/png": "PNG",
                  "image/apng": "APNG",
                  "image/webp": "WebP",
                  "image/avif": "AVIF",
                  "image/gif": "GIF",
                  "image/bmp": "BMP",
                  "image/svg+xml": "SVG",
                  "image/x-icon": "ICO",
                  "image/heic": "HEIC",
                  "image/heif": "HEIF",
                  "image/tiff": "TIFF"
                };
                if (names[normalized]) return names[normalized];
                const extension = fileExtension(name);
                return extension ? extension.toUpperCase() : "图片";
              }
        
              function extensionFor(type) {
                if (type === "image/png") return "png";
                if (type === "image/webp") return "webp";
                if (type === "image/avif") return "avif";
                if (normalizeMime(type) === "image/bmp") return "bmp";
                return "jpg";
              }
        
              function currentSettings() {
                /*
                 * 输出尺寸有两种语义：
                 *   下拉选比例（75% / 50% / 25%）→ 按原始像素等比缩
                 *   选「限制最大边」→ 走 resize + maxWidth/maxHeight 那套老逻辑
                 * scale 参与 settingsKey，换比例会自动重算。
                 */
                const mode = els.sizeMode ? String(els.sizeMode.value) : "limit";
                const scale = "limit" === mode ? 1 : Math.max(0.01, Math.min(1, Number(mode) || 1));
        
                return {
                  type: els.format.value,
                  quality: Number(els.quality.value) / 100,
                  resize: els.resizeEnabled.checked,
                  scale: scale,
                  maxWidth: Math.max(1, Math.min(20000, Number(els.maxWidth.value) || 1920)),
                  maxHeight: Math.max(1, Math.min(20000, Number(els.maxHeight.value) || 1920))
                };
              }
        
              function settingsKey(settings = currentSettings()) {
                return JSON.stringify(settings);
              }
        
              function calculateDimensions(width, height, settings) {
                /* 选了百分比就纯等比缩，不再走「最大边」的 compare */
                if (settings.scale && settings.scale < 1) {
                  return {
                    width: Math.max(1, Math.round(width * settings.scale)),
                    height: Math.max(1, Math.round(height * settings.scale))
                  };
                }
        
                if (!settings.resize || (width <= settings.maxWidth && height <= settings.maxHeight)) {
                  return { width, height };
                }
                const scale = Math.min(settings.maxWidth / width, settings.maxHeight / height, 1);
                return {
                  width: Math.max(1, Math.round(width * scale)),
                  height: Math.max(1, Math.round(height * scale))
                };
              }
        
              function canvasToBmpBlob(canvas) {
                const width = canvas.width;
                const height = canvas.height;
                const context = canvas.getContext("2d");
                const rgba = context.getImageData(0, 0, width, height).data;
                const rowSize = Math.floor((width * 3 + 3) / 4) * 4;
                const pixelBytes = rowSize * height;
                const buffer = new ArrayBuffer(54 + pixelBytes);
                const view = new DataView(buffer);
        
                view.setUint16(0, 0x4d42, true);
                view.setUint32(2, 54 + pixelBytes, true);
                view.setUint32(10, 54, true);
                view.setUint32(14, 40, true);
                view.setInt32(18, width, true);
                view.setInt32(22, height, true);
                view.setUint16(26, 1, true);
                view.setUint16(28, 24, true);
                view.setUint32(34, pixelBytes, true);
                view.setInt32(38, 2835, true);
                view.setInt32(42, 2835, true);
        
                let offset = 54;
                for (let y = height - 1; y >= 0; y--) {
                  const rowStart = offset;
                  for (let x = 0; x < width; x++) {
                    const source = (y * width + x) * 4;
                    view.setUint8(offset++, rgba[source + 2]);
                    view.setUint8(offset++, rgba[source + 1]);
                    view.setUint8(offset++, rgba[source]);
                  }
                  offset = rowStart + rowSize;
                }
                return new Blob([buffer], { type: "image/bmp" });
              }
        
              function canvasToBlob(canvas, type, quality) {
                if (type === "image/bmp") {
                  return Promise.resolve(canvasToBmpBlob(canvas));
                }
                return new Promise((resolve, reject) => {
                  canvas.toBlob(blob => {
                    if (!blob) {
                      reject(new Error("当前浏览器无法生成此格式"));
                      return;
                    }
                    if (blob.type !== type) {
                      reject(new Error("当前浏览器不支持导出 " + formatName(type)));
                      return;
                    }
                    resolve(blob);
                  }, type, quality);
                });
              }
        
              function loadImage(file) {
                return new Promise((resolve, reject) => {
                  const url = URL.createObjectURL(file);
                  const image = new Image();
                  image.onload = () => resolve({ image, url });
                  image.onerror = () => {
                    URL.revokeObjectURL(url);
                    reject(new Error("当前浏览器无法解码 " + formatName(file.type, file.name) + " 文件"));
                  };
                  image.src = url;
                });
              }
        
              async function compress(item) {
                const settings = currentSettings();
                const key = settingsKey(settings);
                item.status = "processing";
                item.error = "";
                item.preservedOriginal = false;
                renderItem(item);
                let loaded;
        
                try {
                  loaded = await loadImage(item.file);
                  const sourceWidth = loaded.image.naturalWidth || loaded.image.width;
                  const sourceHeight = loaded.image.naturalHeight || loaded.image.height;
                  if (!sourceWidth || !sourceHeight) throw new Error("图片尺寸无效");
        
                  item.sourceWidth = sourceWidth;
                  item.sourceHeight = sourceHeight;
                  const target = calculateDimensions(sourceWidth, sourceHeight, settings);
                  const canvas = document.createElement("canvas");
                  canvas.width = target.width;
                  canvas.height = target.height;
                  const supportsAlpha = ["image/png", "image/webp", "image/avif"].includes(settings.type);
                  const context = canvas.getContext("2d", { alpha: supportsAlpha });
                  if (!context) throw new Error("浏览器无法创建画布");
        
                  if (settings.type === "image/jpeg" || settings.type === "image/bmp") {
                    context.fillStyle = "#ffffff";
                    context.fillRect(0, 0, target.width, target.height);
                  }
                  context.imageSmoothingEnabled = true;
                  context.imageSmoothingQuality = "high";
                  context.drawImage(loaded.image, 0, 0, target.width, target.height);
        
                  const generatedBlob = await canvasToBlob(canvas, settings.type, settings.quality);
                  if (!items.includes(item) || settingsKey() !== key) {
                    return;
                  }
        
                  /*
                   * 只要重编码结果不比原文件小，就直接用原文件 —— 压缩工具不能把文件压大。
                   * 以前还要求「同格式 + 同尺寸」才保留，于是 PNG 转 WebP 时小图反而变大也照给，
                   * 用户拿到的文件比原图还大。现在不管什么格式，只要没变小就保留原图。
                   */
                  const preserveOriginal = generatedBlob.size >= item.file.size;
                  const blob = preserveOriginal ? item.file : generatedBlob;
        
                  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
                  item.blob = blob;
                  item.outputUrl = URL.createObjectURL(blob);
                  item.outputType = blob.type || settings.type;
                  item.outputWidth = preserveOriginal ? sourceWidth : target.width;
                  item.outputHeight = preserveOriginal ? sourceHeight : target.height;
                  item.preservedOriginal = preserveOriginal;
                  item.settingsKey = key;
                  item.status = "done";
                } catch (error) {
                  item.status = "error";
                  item.error = error && error.message ? error.message : "压缩失败";
                } finally {
                  if (loaded && loaded.url) URL.revokeObjectURL(loaded.url);
                  renderItem(item);
                  updateSummary();
                }
              }
        
              async function processPending() {
                if (processing) return;
                processing = true;
                try {
                  while (true) {
                    const pending = items.filter(item => item.status === "pending").slice(0, 2);
                    if (!pending.length) break;
                    await Promise.all(pending.map(compress));
                  }
                } finally {
                  processing = false;
                  const stale = items.some(item => item.status === "pending");
                  if (stale) processPending();
                }
              }
        
              function addFiles(fileList) {
                const incoming = Array.from(fileList || []);
                if (!incoming.length) return;
        
                const remaining = Math.max(0, 40 - items.length);
                const accepted = incoming.filter(isSupportedInput).slice(0, remaining);
                const rejected = incoming.length - accepted.length;
        
                accepted.forEach(file => {
                  const previewUrl = URL.createObjectURL(file);
                  items.push({
                    id: nextId++,
                    file,
                    previewUrl,
                    outputUrl: "",
                    blob: null,
                    status: "pending",
                    error: "",
                    sourceWidth: 0,
                    sourceHeight: 0,
                    outputWidth: 0,
                    outputHeight: 0,
                    preservedOriginal: false,
                    settingsKey: ""
                  });
                });
        
                if (rejected > 0) {
                  showToast(items.length >= 40 ? "最多可同时处理 40 张图片" : "已忽略不支持的文件");
                }
                if (accepted.length) {
                  renderAll();
                  processPending();
                }
              }
        
              function renderAll() {
                els.fileList.replaceChildren();
                items.forEach(item => {
                  const fragment = els.fileTemplate.content.cloneNode(true);
                  const card = fragment.querySelector(".file-card");
                  card.dataset.id = String(item.id);
                  els.fileList.appendChild(fragment);
                  renderItem(item);
                });
                updateWorkspaceState();
                updateSummary();
              }
        
              function renderItem(item) {
                const card = els.fileList.querySelector('[data-id="' + item.id + '"]');
                if (!card) return;
                const image = card.querySelector(".thumb img");
                const name = card.querySelector(".file-name");
                const meta = card.querySelector(".file-meta");
                const progress = card.querySelector(".progress");
                const download = card.querySelector(".download-one");
        
                image.src = item.status === "done" && item.outputUrl ? item.outputUrl : item.previewUrl;
                image.alt = item.file.name;
                name.textContent = item.file.name;
                progress.hidden = item.status !== "processing";
                download.disabled = item.status !== "done";
        
                if (item.status === "processing" || item.status === "pending") {
                  meta.textContent = formatBytes(item.file.size) + " · 正在压缩…";
                } else if (item.status === "error") {
                  meta.innerHTML = "";
                  const error = document.createElement("span");
                  error.className = "error-text";
                  error.textContent = item.error;
                  meta.appendChild(error);
                } else {
                  const saved = 1 - item.blob.size / item.file.size;
                  const dimensionText = item.outputWidth + " × " + item.outputHeight;
                  const sourceFormat = formatName(item.file.type, item.file.name);
                  const outputFormat = formatName(item.outputType);
                  meta.innerHTML = "";
                  meta.append(document.createTextNode(
                    sourceFormat + " → " + outputFormat + " · " +
                    formatBytes(item.file.size) + " → " + formatBytes(item.blob.size) +
                    " · " + dimensionText + " "
                  ));
                  const badge = document.createElement("span");
                  badge.className = "saving" + (item.preservedOriginal ? " is-original" : saved < 0 ? " is-worse" : "");
                  badge.textContent = item.preservedOriginal
                    ? "重编码更大，已保留原图"
                    : saved >= 0
                      ? "节省 " + Math.round(saved * 100) + "%"
                      : "增加 " + Math.round(-saved * 100) + "%";
                  meta.appendChild(badge);
                }
              }
        
              function updateWorkspaceState() {
                const hasItems = items.length > 0;
                els.queue.classList.toggle("is-visible", hasItems);
                els.dropzone.classList.toggle("is-compact", hasItems);
                els.fileCount.textContent = String(items.length);
              }
        
              function updateSummary() {
                const original = items.reduce((sum, item) => sum + item.file.size, 0);
                const done = items.filter(item => item.status === "done");
                const compressed = done.reduce((sum, item) => sum + item.blob.size, 0);
                const allDone = items.length > 0 && done.length === items.length;
                const saved = allDone && original > 0 ? 1 - compressed / original : null;
        
                els.originalTotal.textContent = formatBytes(original);
                els.compressedTotal.textContent = done.length ? formatBytes(compressed) + (allDone ? "" : "（处理中）") : "—";
                els.savedTotal.textContent = saved === null
                  ? "—"
                  : saved >= 0
                    ? formatBytes(original - compressed) + " · " + Math.round(saved * 100) + "%"
                    : "体积增加 " + Math.round(-saved * 100) + "%";
                els.savedTotal.classList.toggle("positive", saved === null || saved >= 0);
                els.downloadAllBtn.disabled = done.length === 0;
              }
        
              function removeItem(id) {
                const index = items.findIndex(item => item.id === id);
                if (index < 0) return;
                const card = els.fileList.querySelector('[data-id="' + id + '"]');
                if (card) card.classList.add("is-removing");
                window.setTimeout(() => {
                  const currentIndex = items.findIndex(item => item.id === id);
                  if (currentIndex < 0) return;
                  const [item] = items.splice(currentIndex, 1);
                  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
                  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
                  renderAll();
                }, 180);
              }
        
              function clearAll() {
                if (!items.length || els.queue.classList.contains("is-clearing")) return;
                els.queue.classList.add("is-clearing");
                els.clearBtn.disabled = true;
                els.fileList.querySelectorAll(".file-card").forEach(card => card.classList.add("is-removing"));
                window.setTimeout(() => {
                  items.forEach(item => {
                    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
                    if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
                  });
                  items.length = 0;
                  els.fileInput.value = "";
                  els.queue.classList.remove("is-clearing");
                  els.clearBtn.disabled = false;
                  renderAll();
                }, 190);
              }
        
              /* 输出文件名：单下和打包共用一套规则，免得 zip 里和单独下的名字对不上 */
              function outputFileName(item) {
                const converted = normalizeMime(item.file.type) !== normalizeMime(item.outputType);
                const suffix = item.preservedOriginal ? "-original" : converted ? "-converted" : "-compressed";

                return safeBaseName(item.file.name) + suffix + "." + extensionFor(item.outputType);
              }
        
              function downloadItem(item) {
                if (!item || item.status !== "done" || !item.outputUrl) return;
                const anchor = document.createElement("a");
                anchor.href = item.outputUrl;
                anchor.download = outputFileName(item);
                document.body.appendChild(anchor);
                anchor.click();
                anchor.remove();
              }
        
              /* ---------- store 模式 zip（跟 tools/ext/card.js 那套同一个写法：不压缩，只打包） ---------- */
        
              const CRC_TABLE = (function () {
                const table = new Uint32Array(256);
        
                for (let i = 0; i < 256; i++) {
                  let c = i;
        
                  for (let k = 0; k < 8; k++) {
                    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
                  }
        
                  table[i] = c >>> 0;
                }
        
                return table;
              })();
        
              function crc32(buf) {
                let c = 0xffffffff;
        
                for (let i = 0; i < buf.length; i++) {
                  c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
                }
        
                return (c ^ 0xffffffff) >>> 0;
              }
        
              function makeZip(files) {
                const enc = new TextEncoder();
                const parts = [];
                const central = [];
                let offset = 0;
                const now = new Date();
                const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff;
                const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
        
                files.forEach(file => {
                  const nameBytes = enc.encode(file.name);
                  const data = file.data;
                  const crc = crc32(data);
                  const local = new DataView(new ArrayBuffer(30));
        
                  local.setUint32(0, 0x04034b50, true);
                  local.setUint16(4, 20, true);
                  local.setUint16(6, 0x0800, true);
                  local.setUint16(8, 0, true);
                  local.setUint16(10, dosTime, true);
                  local.setUint16(12, dosDate, true);
                  local.setUint32(14, crc, true);
                  local.setUint32(18, data.length, true);
                  local.setUint32(22, data.length, true);
                  local.setUint16(26, nameBytes.length, true);
                  local.setUint16(28, 0, true);
                  parts.push(new Uint8Array(local.buffer), nameBytes, data);
        
                  const cen = new DataView(new ArrayBuffer(46));
        
                  cen.setUint32(0, 0x02014b50, true);
                  cen.setUint16(4, 20, true);
                  cen.setUint16(6, 20, true);
                  cen.setUint16(8, 0x0800, true);
                  cen.setUint16(10, 0, true);
                  cen.setUint16(12, dosTime, true);
                  cen.setUint16(14, dosDate, true);
                  cen.setUint32(16, crc, true);
                  cen.setUint32(20, data.length, true);
                  cen.setUint32(24, data.length, true);
                  cen.setUint16(28, nameBytes.length, true);
                  cen.setUint32(42, offset, true);
                  central.push(new Uint8Array(cen.buffer), nameBytes);
        
                  offset += 30 + nameBytes.length + data.length;
                });
        
                let cenSize = 0;
                central.forEach(part => (cenSize += part.length));
        
                const eocd = new DataView(new ArrayBuffer(22));
        
                eocd.setUint32(0, 0x06054b50, true);
                eocd.setUint16(8, files.length, true);
                eocd.setUint16(10, files.length, true);
                eocd.setUint32(12, cenSize, true);
                eocd.setUint32(16, offset, true);
        
                const all = parts.concat(central, [new Uint8Array(eocd.buffer)]);
                let total = 0;
                all.forEach(part => (total += part.length));
        
                const out = new Uint8Array(total);
                let pos = 0;
                all.forEach(part => {
                  out.set(part, pos);
                  pos += part.length;
                });
        
                return out;
              }
        
              async function downloadAll() {
                const ready = items.filter(item => item.status === "done");
                if (!ready.length) return;
        
                /* 只有一张就直下，为一张图解压个 zip 反而麻烦 */
                if (1 === ready.length) {
                  downloadItem(ready[0]);
                  showToast("已开始下载");
                  return;
                }
        
                showToast("正在打包 " + ready.length + " 张图片…");
        
                try {
                  const used = new Map();
                  const files = [];
        
                  for (const item of ready) {
                    let name = outputFileName(item);
                    const hit = (used.get(name) || 0) + 1;
        
                    used.set(name, hit);
        
                    /* 同名（同一个文件选了两次）时加序号，别让 zip 里互相覆盖 */
                    if (hit > 1) {
                      name = name.replace(/(\.[^.]+)$/, "-" + hit + "$1");
                    }
        
                    files.push({ name: name, data: new Uint8Array(await item.blob.arrayBuffer()) });
                  }
        
                  const blob = new Blob([makeZip(files)], { type: "application/zip" });
                  const url = URL.createObjectURL(blob);
                  const anchor = document.createElement("a");
                  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
        
                  anchor.href = url;
                  anchor.download = "images-" + stamp + ".zip";
                  document.body.appendChild(anchor);
                  anchor.click();
                  anchor.remove();
                  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
                  showToast("已打包 " + files.length + " 张图片下载");
                } catch (error) {
                  /* 打包失败别让人干等，退回逐个下 */
                  showToast("打包失败，改为逐个下载");
                  for (const item of ready) {
                    downloadItem(item);
                    await new Promise(resolve => window.setTimeout(resolve, 140));
                  }
                }
              }
        
              function scheduleReprocess() {
                window.clearTimeout(settingsTimer);
                settingsTimer = window.setTimeout(() => {
                  const key = settingsKey();
                  items.forEach(item => {
                    if (item.settingsKey !== key || item.status === "error") {
                      item.status = "pending";
                      item.error = "";
                      renderItem(item);
                    }
                  });
                  updateSummary();
                  processPending();
                }, 280);
              }
        
              function updateFormatUi() {
                syncFormatControl();
                const isPng = els.format.value === "image/png";
                const isBmp = els.format.value === "image/bmp";
                const hasQuality = !isPng && !isBmp;
                els.quality.disabled = !hasQuality;
                els.qualityValue.textContent = isPng ? "无损" : isBmp ? "不适用" : els.quality.value + "%";
                els.qualityHelp.textContent = isPng
                  ? "PNG 重编码不保证更小；同格式且无需缩放时会自动保留较小原图。"
                  : isBmp
                    ? "BMP 为无压缩位图，文件通常较大，质量滑块不参与转换。"
                    : "推荐 75%–85%，通常肉眼几乎看不出差别。";
        
                const formatHelp = {
                  "image/webp": "支持透明背景，适合网页、社交媒体和现代设备。",
                  "image/jpeg": "适合照片，兼容性最好；透明区域会填充为白色。",
                  "image/png": "适合透明背景与截图；同格式、同尺寸时启用体积保底。",
                  "image/avif": "压缩效率高且支持透明背景，需浏览器支持 AVIF 编码。",
                  "image/bmp": "通用的无压缩位图格式，不支持透明背景。"
                };
                els.formatHelp.textContent = formatHelp[els.format.value] || "";
              }
        
              async function detectOutputSupport() {
                const canvas = document.createElement("canvas");
                canvas.width = 2;
                canvas.height = 2;
                const context = canvas.getContext("2d");
                context.fillStyle = "#147d55";
                context.fillRect(0, 0, 2, 2);
        
                for (const type of ["image/webp", "image/avif"]) {
                  const option = els.formatMenu.querySelector('[data-value="' + type + '"]');
                  const supported = await new Promise(resolve => {
                    canvas.toBlob(blob => resolve(Boolean(blob && blob.type === type)), type, .8);
                  });
                  if (!supported && option) {
                    option.disabled = true;
                    option.setAttribute("aria-disabled", "true");
                    option.querySelector(".option-note").textContent = "浏览器不可导出";
                    if (els.format.value === type) setFormat("image/jpeg");
                  }
                }
                updateFormatUi();
              }
        
              function openPreview(item) {
                const url = item.status === "done" && item.outputUrl ? item.outputUrl : item.previewUrl;
                els.previewImage.src = url;
                els.previewImage.alt = item.file.name;
                els.previewTitle.textContent = item.file.name + (
                  item.preservedOriginal
                    ? " · 重编码更大，已保留原图"
                    : item.status === "done"
                      ? " · 压缩后预览"
                      : " · 原图预览"
                );
                if (typeof els.previewDialog.showModal === "function") {
                  els.previewDialog.classList.remove("is-closing");
                  if (!els.previewDialog.open) els.previewDialog.showModal();
                  window.requestAnimationFrame(() => els.previewDialog.classList.add("is-opening"));
                } else {
                  window.open(url, "_blank", "noopener");
                }
              }
        
              function closePreview() {
                if (!els.previewDialog.open || els.previewDialog.classList.contains("is-closing")) return;
                els.previewDialog.classList.remove("is-opening");
                els.previewDialog.classList.add("is-closing");
                window.setTimeout(() => {
                  els.previewDialog.close();
                  els.previewDialog.classList.remove("is-closing");
                  els.previewImage.removeAttribute("src");
                }, 170);
              }
        
              els.chooseBtn.addEventListener("click", event => {
                event.stopPropagation();
                els.fileInput.click();
              });
              els.dropzone.addEventListener("click", event => {
                if (event.target !== els.fileInput && !event.target.closest("#chooseBtn")) els.fileInput.click();
              });
              els.fileInput.addEventListener("change", () => {
                addFiles(els.fileInput.files);
                els.fileInput.value = "";
              });
        
              ["dragenter", "dragover"].forEach(type => {
                els.dropzone.addEventListener(type, event => {
                  event.preventDefault();
                  els.dropzone.classList.add("is-dragging");
                });
              });
              ["dragleave", "drop"].forEach(type => {
                els.dropzone.addEventListener(type, event => {
                  event.preventDefault();
                  els.dropzone.classList.remove("is-dragging");
                });
              });
              els.dropzone.addEventListener("drop", event => addFiles(event.dataTransfer.files));
        
              /*
               * 粘贴只在弹窗开着的时候拦：原版是整页工具，绑在 document 上没问题；
               * 搬进 NavTab 之后如果不判断，窗口关着在记事本里粘贴图片也会被它抢走。
               */
              document.addEventListener("paste", event => {
                const host = document.getElementById("image-sheet");
                if (!host || host.hidden) return;
                const files = Array.from(event.clipboardData?.files || []).filter(isSupportedInput);
                if (files.length) {
                  event.preventDefault();
                  addFiles(files);
                  showToast("已添加剪贴板图片");
                }
              });
        
              els.fileList.addEventListener("click", event => {
                const button = event.target.closest("[data-action]");
                const card = event.target.closest(".file-card");
                if (!button || !card) return;
                const item = items.find(candidate => candidate.id === Number(card.dataset.id));
                if (!item) return;
                if (button.dataset.action === "remove") removeItem(item.id);
                if (button.dataset.action === "download") downloadItem(item);
                if (button.dataset.action === "preview") openPreview(item);
              });
        
              els.clearBtn.addEventListener("click", clearAll);
              els.downloadAllBtn.addEventListener("click", downloadAll);
              els.formatTrigger.addEventListener("click", () => {
                if (els.formatTrigger.getAttribute("aria-expanded") === "true") {
                  closeFormatMenu({ returnFocus: true });
                } else {
                  openFormatMenu();
                }
              });
              els.formatTrigger.addEventListener("keydown", event => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (els.formatTrigger.getAttribute("aria-expanded") === "true") {
                    moveFormatFocus(event.key === "ArrowDown" ? 1 : -1);
                  } else {
                    openFormatMenu({ focusSelected: true });
                  }
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  closeFormatMenu({ returnFocus: true });
                }
              });
              els.formatMenu.addEventListener("click", event => {
                const option = event.target.closest(".format-option");
                if (!option || option.disabled) return;
                setFormat(option.dataset.value, { returnFocus: true });
              });
              els.formatMenu.addEventListener("keydown", event => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  moveFormatFocus(1);
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  moveFormatFocus(-1);
                } else if (event.key === "Home" || event.key === "End") {
                  event.preventDefault();
                  const options = formatOptions().filter(option => !option.disabled);
                  const target = event.key === "Home" ? options[0] : options[options.length - 1];
                  if (target) target.focus();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  closeFormatMenu({ returnFocus: true });
                } else if (event.key === "Enter" || event.key === " ") {
                  const option = event.target.closest(".format-option");
                  if (!option || option.disabled) return;
                  event.preventDefault();
                  setFormat(option.dataset.value, { returnFocus: true });
                } else if (event.key === "Tab") {
                  closeFormatMenu();
                }
              });
              document.addEventListener("pointerdown", event => {
                if (!els.formatSelect.contains(event.target)) closeFormatMenu();
              });
        
              els.previewClose.addEventListener("click", closePreview);
              els.previewDialog.addEventListener("click", event => {
                if (event.target === els.previewDialog) closePreview();
              });
              els.previewDialog.addEventListener("cancel", event => {
                event.preventDefault();
                closePreview();
              });
        
              els.quality.addEventListener("input", () => {
                els.qualityValue.textContent = els.quality.value + "%";
                scheduleReprocess();
              });
              els.format.addEventListener("change", () => {
                updateFormatUi();
                scheduleReprocess();
              });
              els.resizeEnabled.addEventListener("change", () => {
                els.dimensionFields.classList.toggle("is-hidden", !els.resizeEnabled.checked);
                scheduleReprocess();
              });

              /* ---------- 新控件 ⇄ 原控件的联动（只驱动原生 input，逻辑一行不改） ---------- */

              function syncFormatChips() {
                if (!els.fmtGrid) return;

                els.fmtGrid.querySelectorAll(".fmt-chip").forEach(chip => {
                  const option = els.formatMenu.querySelector('[data-value="' + chip.dataset.value + '"]');
                  const unusable = !option || option.disabled;

                  chip.disabled = unusable;
                  chip.classList.toggle("is-active", !unusable && chip.dataset.value === els.format.value);
                });
              }

              function syncQualitySeg() {
                if (!els.qSeg) return;

                els.qSeg.querySelectorAll("button[data-q]").forEach(btn => {
                  btn.classList.toggle("is-active", btn.dataset.q === els.quality.value);
                });

                /* PNG / BMP 没有质量参数，JS 会把滑块 disable 掉，分段控件跟着灰 */
                els.qSeg.classList.toggle("is-disabled", els.quality.disabled);
              }

              if (els.fmtGrid) {
                els.fmtGrid.addEventListener("click", event => {
                  const chip = event.target.closest(".fmt-chip");

                  if (!chip || chip.disabled) return;

                  els.format.value = chip.dataset.value;
                  els.format.dispatchEvent(new Event("change", { bubbles: true }));
                  syncFormatChips();
                });
              }

              if (els.qSeg) {
                els.qSeg.addEventListener("click", event => {
                  const btn = event.target.closest("button[data-q]");

                  if (!btn) return;

                  els.quality.value = btn.dataset.q;
                  els.quality.dispatchEvent(new Event("input", { bubbles: true }));
                  syncQualitySeg();
                });
              }

              if (els.sizeMode) {
                els.sizeMode.addEventListener("change", () => {
                  const wantLimit = "limit" === els.sizeMode.value;

                  if (els.resizeEnabled.checked !== wantLimit) {
                    els.resizeEnabled.checked = wantLimit;
                    /* 走原来的监听：顺带切 dimensionFields 显隐 + 重新压缩 */
                    els.resizeEnabled.dispatchEvent(new Event("change", { bubbles: true }));
                  } else {
                    scheduleReprocess();
                  }
                });
              }

              /* format 的 change 里，updateFormatUi 可能把不支持的格式改回第一个，晚一拍再同步高亮 */
              els.format.addEventListener("change", () => window.setTimeout(syncFormatChips, 0));
              els.quality.addEventListener("input", syncQualitySeg);

              /* quality.disabled 是直接设属性的，属性变化不触发事件，用观察器补一下 */
              new MutationObserver(syncQualitySeg).observe(els.quality, {
                attributes: true,
                attributeFilter: ["disabled"]
              });

              syncFormatChips();
              syncQualitySeg();

              /*
               * 空队列时拖拽区铺满左栏（照 PxEvapo 的观感），有文件了收成一条让位给列表。
               * 用观察器跟着列表节点变化走，不用去改 addFiles / 移除那几处逻辑。
               */
              new MutationObserver(() => {
                els.dropzone.classList.toggle("has-files", els.fileList.children.length > 0);
              }).observe(els.fileList, { childList: true });

              els.dropzone.classList.toggle("has-files", els.fileList.children.length > 0);
              [els.maxWidth, els.maxHeight].forEach(input => {
                input.addEventListener("input", scheduleReprocess);
                input.addEventListener("blur", () => {
                  input.value = String(Math.max(1, Math.min(20000, Number(input.value) || 1920)));
                });
              });
        
              window.addEventListener("beforeunload", () => {
                items.forEach(item => {
                  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
                  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
                });
              });
        
              updateFormatUi();
              detectOutputSupport();
              updateWorkspaceState();
              updateSummary();
            })();
    }

    /* ---------- 弹窗开关 ---------- */

    var sheet = document.getElementById('image-sheet');

    function openSheet() {
        if (!sheet) {
            return;
        }

        sheet.hidden = false;
        document.body.classList.add('is-sheet-open');

        /* 原脚本第一次打开时才跑：没点开就不占内存，也不绑 paste 之类的事件 */
        boot();
    }

    function closeSheet() {
        if (!sheet || sheet.hidden) {
            return;
        }

        sheet.hidden = true;
        document.body.classList.remove('is-sheet-open');
    }

    /* 卡片上的点击由 nav.js 统一分发（跟日历、金额、今天吃什么一样） */
    window.el9ImageOpen = openSheet;

    if (sheet) {
        sheet.addEventListener('click', function (event) {
            if (event.target.closest('[data-image-close]')) {
                closeSheet();
            }
        });

        document.addEventListener('keydown', function (event) {
            if (!sheet || sheet.hidden || 'Escape' !== event.key) {
                return;
            }

            event.preventDefault();
            closeSheet();
        });
    }
})();
