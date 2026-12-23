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

let rawImageKeys = [];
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
            const ratio = imageRatioCache.get(key) || 1.15;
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

function createImageCard(key, animate = false, index = 0) {
    const isFav = favorites.includes(key); const isSelected = selectedForDelete.includes(key);
    const wrap = document.createElement('div');
    wrap.className = `img-wrapper ${isSelected ? 'selected' : ''}`;
    wrap.dataset.key = key;
    wrap.dataset.order = String(index);
    if (animate) {
        wrap.style.setProperty('--card-delay', `${Math.min(index * 18, 180)}ms`);
        wrap.classList.add('gallery-enter');
    }
    const src = imageUrlForKey(key);
    wrap.innerHTML = `<img src="${src}" loading="lazy" decoding="async" draggable="false" alt="Memory ${index + 1}">${isFav ? `<div class="fav-badge" aria-label="Favorite">${FAV_HEART_SVG}</div>` : ''}<div class="select-check" aria-hidden="true">✓</div>`;

    const imgEl = wrap.querySelector('img');
    const markLoaded = () => {
        if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
            const hadRatio = imageRatioCache.has(key);
            const ratio = Math.max(0.55, Math.min(1.85, imgEl.naturalHeight / imgEl.naturalWidth));
            imageRatioCache.set(key, ratio);
            if (!hadRatio && layouts[layoutIdx] === 'grid-masonry') {
                scheduleMasonryRebalance();
            }
        }
        wrap.classList.add('loaded');
    };
    if (imgEl.complete && imgEl.naturalWidth > 0) {
        markLoaded();
    } else {
        imgEl.addEventListener('load', markLoaded, { once: true });
        imgEl.addEventListener('error', () => wrap.classList.add('loaded'), { once: true });
    }

    let pressTimer = null, longPressed = false, pressStartX = 0, pressStartY = 0;
    const clearPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };

    wrap.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return; if (document.body.classList.contains('delete-mode')) return;
        longPressed = false; pressStartX = event.clientX; pressStartY = event.clientY; clearPress();
        pressTimer = setTimeout(() => { longPressed = true; toggleFavorite(key, wrap); }, 550);
    }, { passive: true });
    wrap.addEventListener('pointermove', (event) => { if (!pressTimer) return; if (Math.hypot(event.clientX - pressStartX, event.clientY - pressStartY) > 12) clearPress(); }, { passive: true });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => wrap.addEventListener(type, clearPress, { passive: true }));
    wrap.addEventListener('click', (event) => {
        if (document.body.classList.contains('delete-mode')) {
            if (selectedForDelete.includes(key)) { selectedForDelete = selectedForDelete.filter(k => k !== key); wrap.classList.remove('selected'); } else { selectedForDelete.push(key); wrap.classList.add('selected'); }
            updateBulkBar(); return;
        }
        if (longPressed) { longPressed = false; event.preventDefault(); event.stopPropagation(); return; }
        const liveIdx = allImageKeys.indexOf(key);
        openViewerAt(liveIdx >= 0 ? liveIdx : index, false);
    });
    return wrap;
}

function renderGallery(animate = false) {
    if (!galleryContainer) return;
    let imgArray = sortImageKeys(rawImageKeys); galleryContainer.innerHTML = '';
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

    if (isMasonry) {
        const colCount = getMasonryColumnCount();
        lastMasonryCols = colCount;
        const columns = Array.from({ length: colCount }, () => {
            const col = document.createElement('div');
            col.className = 'masonry-column';
            galleryContainer.appendChild(col);
            return col;
        });
        const colHeights = new Array(colCount).fill(0);
        imgArray.forEach((key, index) => {
            const ratio = imageRatioCache.get(key) || 1.15;
            let shortestIdx = 0;
            for (let i = 1; i < colCount; i++) {
                if (colHeights[i] < colHeights[shortestIdx]) shortestIdx = i;
            }
            columns[shortestIdx].appendChild(createImageCard(key, animate, index));
            colHeights[shortestIdx] += ratio + 0.06;
        });
        balanceMasonryTail(columns, colHeights);
    } else {
        const frag = document.createDocumentFragment();
        imgArray.forEach((key, index) => frag.appendChild(createImageCard(key, animate, index)));
        galleryContainer.appendChild(frag);
    }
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

async function loadImages() {
    if (!galleryContainer) return;
    galleryContainer.classList.add('gallery-loading');
    if (!rawImageKeys.length) {
        galleryContainer.innerHTML = '<div class="loading-text"><div class="state-spinner"></div><span>Loading memories…</span></div>';
    }
    try {
        const res = await fetch(`${WORKER_URL}/api/images`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Failed');
        const data = await res.json();
        rawImageKeys = Array.isArray(data.images) ? data.images : [];
        renderGallery(true);
    } catch (err) {
        galleryContainer.innerHTML = '<div class="loading-text"><span>Could not load photos.</span></div>';
        updateGalleryCount(0);
    } finally {
        galleryContainer.classList.remove('gallery-loading');
    }
}

// On Load, check if we skipped lock from admin
if (document.getElementById('gallery-screen')?.classList.contains('active-screen')) {
    loadImages();
}

function updateBulkBar() { const bar = document.getElementById('bulk-action-bar'); document.getElementById('bulk-count').innerText = `${selectedForDelete.length} selected`; if(selectedForDelete.length > 0) bar.classList.add('active'); else bar.classList.remove('active'); }
safeClick('bulk-delete-btn', async () => {
    if(!confirm(`Delete ${selectedForDelete.length} photos permanently?`)) return;
    galleryContainer.innerHTML = '<div class="loading-text"><div class="state-spinner"></div><span>Deleting…</span></div>'; document.getElementById('bulk-action-bar').classList.remove('active');
    try {
        await fetch(`${WORKER_URL}/api/admin/files/bulk`, { method: 'DELETE', headers: { 'X-Admin-Password': ADMIN_PASS, 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: selectedForDelete }) });
        favorites = favorites.filter(k => !selectedForDelete.includes(k)); rawImageKeys = rawImageKeys.filter(k => !selectedForDelete.includes(k)); saveFavorites(); selectedForDelete = []; renderGallery(true);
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
    const img = new Image();
    img.src = imageUrlForKey(key);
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
    const nextUrl = imageUrlForKey(key);
    const token = ++slideToken;

    updateViewerCounter();
    updateViewerFavButton();
    if (!fromSlideshow) resetZoom(false);

    const incomingSlot = activeSlot === 0 ? 1 : 0;
    const outgoingEl = viewerImgSlots[activeSlot];
    const incomingEl = viewerImgSlots[incomingSlot];
    if (!incomingEl || !outgoingEl) return;

    const loader = new Image();
    loader.onload = () => {
        if (token !== slideToken) return;
        incomingEl.src = nextUrl;
        incomingEl.classList.remove('ken-burns');
        if (fromSlideshow || isSlideshowPlaying) {
            void incomingEl.offsetWidth;
            incomingEl.classList.add('ken-burns');
        }
        incomingEl.classList.add('visible');
        outgoingEl.classList.remove('visible');
        activeSlot = incomingSlot;
        preloadImageKey(allImageKeys[(currentSlide + 1) % allImageKeys.length]);
        if (isSlideshowPlaying) restartSlideshowTimer();
    };
    loader.onerror = () => {
        if (token !== slideToken) return;
        if (isSlideshowPlaying) restartSlideshowTimer();
    };
    loader.src = nextUrl;

    // Handle cached image immediately on first open
    if (loader.complete && loader.naturalWidth > 0 && outgoingEl.src === '') {
        loader.onload();
    }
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
    const url = imageUrlForKey(allImageKeys[currentSlide]);
    const mainEl = viewerImgSlots[activeSlot];
    const altEl = viewerImgSlots[activeSlot === 0 ? 1 : 0];
    if (mainEl && altEl) {
        altEl.classList.remove('visible', 'ken-burns');
        altEl.src = '';
        mainEl.src = url;
        mainEl.classList.add('visible');
        mainEl.classList.remove('ken-burns');
        if (isSlideshowPlaying) {
            void mainEl.offsetWidth;
            mainEl.classList.add('ken-burns');
        }
    }
    updateViewerCounter();
    updateViewerFavButton();
    preloadImageKey(allImageKeys[(currentSlide + 1) % allImageKeys.length]);
    preloadImageKey(allImageKeys[(currentSlide - 1 + allImageKeys.length) % allImageKeys.length]);
    if (isSlideshowPlaying) restartSlideshowTimer();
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
    if (history.state && history.state.modal) history.back();
});
window.addEventListener('popstate', () => { closeFullscreen(); });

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
        if (history.state && history.state.modal) history.back();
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
function changeTheme() {
    const apply = () => {
        document.body.classList.remove(...themes);
        themeIdx = (themeIdx + 1) % themes.length;
        document.body.classList.add(themes[themeIdx]);
        localStorage.setItem('savedTheme', themeIdx);
        syncMetaThemeColor();
        showToast(`Theme: ${themeLabels[themeIdx]}`);
    };
    if (document.startViewTransition && !document.body.classList.contains('uploading')) {
        document.startViewTransition(apply);
    } else {
        document.body.classList.add('theme-changing');
        requestAnimationFrame(() => {
            apply();
            setTimeout(() => document.body.classList.remove('theme-changing'), 300);
        });
    }
}
safeClick('theme-toggle', changeTheme);

safeClick('layout-toggle', () => {
    if (!galleryContainer) return;
    galleryContainer.classList.add('layout-changing');
    layoutIdx = (layoutIdx + 1) % layouts.length;
    localStorage.setItem('savedLayout', layoutIdx);
    showToast(`Grid: ${layoutLabels[layoutIdx]}`);
    setTimeout(() => {
        galleryContainer.className = layouts[layoutIdx];
        renderGallery(true);
        requestAnimationFrame(() => galleryContainer.classList.remove('layout-changing'));
    }, 150);
});

const navDelete = document.getElementById('nav-delete');
safeClick('nav-delete', () => {
    document.body.classList.toggle('delete-mode'); const isDeleteMode = document.body.classList.contains('delete-mode');
    if(navDelete) { navDelete.classList.toggle('danger', isDeleteMode); navDelete.classList.toggle('active', isDeleteMode); }
    selectedForDelete = []; updateBulkBar(); document.querySelectorAll('.img-wrapper.selected').forEach(el => el.classList.remove('selected'));
    if (isDeleteMode) { document.getElementById('nav-home')?.classList.remove('active'); document.getElementById('nav-favs')?.classList.remove('active'); } else { document.getElementById('nav-home')?.classList.toggle('active', !showFavsOnly); document.getElementById('nav-favs')?.classList.toggle('active', showFavsOnly); }
});
safeClick('nav-home', () => { document.body.classList.remove('delete-mode'); showFavsOnly = false; navDelete?.classList.remove('danger', 'active'); document.getElementById('nav-favs')?.classList.remove('active'); document.getElementById('nav-home')?.classList.add('active'); selectedForDelete = []; updateBulkBar(); renderGallery(true); });
safeClick('nav-favs', () => { document.body.classList.remove('delete-mode'); showFavsOnly = true; navDelete?.classList.remove('danger', 'active'); document.getElementById('nav-home')?.classList.remove('active'); document.getElementById('nav-favs')?.classList.add('active'); selectedForDelete = []; updateBulkBar(); renderGallery(true); });

if ('serviceWorker' in navigator) { window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.log('SW failed:', err))); }

(function initTouchEffect() {
    const canvas = document.createElement('canvas'); canvas.id = 'magic-touch-canvas'; canvas.style.position = 'fixed'; canvas.style.top = '0'; canvas.style.left = '0'; canvas.style.width = '100vw'; canvas.style.height = '100vh'; canvas.style.pointerEvents = 'none'; canvas.style.zIndex = '9999'; document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d'); let w = canvas.width = window.innerWidth, h = canvas.height = window.innerHeight; window.addEventListener('resize', () => { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; }, { passive: true });
    const particles = []; const colors = ['#ff4f81', '#ff9dd0', '#ffffff', '#ffdce8'];
    class Particle {
        constructor(x, y) { this.x = x; this.y = y; this.size = Math.random() * 3 + 1.5; this.speedX = Math.random() * 2 - 1; this.speedY = Math.random() * -1.5 - 0.5; this.color = colors[Math.floor(Math.random() * colors.length)]; this.life = 1; this.decay = Math.random() * 0.02 + 0.015; this.isHeart = Math.random() > 0.75; }
        update() { this.x += this.speedX; this.y += this.speedY; this.life -= this.decay; this.size *= 0.95; }
        draw() { ctx.globalAlpha = Math.max(0, this.life); if (this.isHeart) { ctx.fillStyle = this.color; ctx.font = `${this.size * 3.5}px Arial`; ctx.fillText('❤', this.x, this.y); } else { ctx.fillStyle = this.color; ctx.beginPath(); ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2); ctx.fill(); } }
    }
    function animate() { ctx.clearRect(0, 0, w, h); for (let i = particles.length - 1; i >= 0; i--) { particles[i].update(); particles[i].draw(); if (particles[i].life <= 0 || particles[i].size <= 0.1) particles.splice(i, 1); } requestAnimationFrame(animate); } animate();
    const addParticles = (x, y, count = 1) => { for(let i=0; i<count; i++) particles.push(new Particle(x, y)); };
    window.addEventListener('pointermove', (e) => addParticles(e.clientX, e.clientY, 1), { passive: true }); window.addEventListener('pointerdown', (e) => addParticles(e.clientX, e.clientY, 6), { passive: true });
})();
