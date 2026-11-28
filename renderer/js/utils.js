(function () {
  const imageCache = new Map();
  let toastTimer = null;
  let lastFocusedElement = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatDate(value, withTime = false) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const options = withTime
      ? { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }
      : { year: 'numeric', month: 'short', day: '2-digit' };
    return new Intl.DateTimeFormat('en-GB', options).format(date);
  }

  function todayInput() {
    const date = new Date();
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 10);
  }

  function monthInput() {
    return todayInput().slice(0, 7);
  }

  function daysSince(value) {
    if (!value) return 0;
    return Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86400000));
  }

  function statusMeta(status) {
    const values = {
      open: ['Open', 'status-open'],
      claim_pending: ['Claim Pending', 'status-pending'],
      returned: ['Returned', 'status-returned'],
      archived: ['Archived', 'status-archived'],
      pending: ['Pending', 'status-pending'],
      approved: ['Approved', 'status-approved'],
      rejected: ['Rejected', 'status-rejected'],
      handed_over: ['Handed Over', 'status-returned']
    };
    const [label, className] = values[status] || [status || 'Unknown', 'status-archived'];
    return { label, className };
  }

  function statusBadge(status) {
    const meta = statusMeta(status);
    return `<span class="status-badge ${meta.className}">${escapeHtml(meta.label)}</span>`;
  }

  function typeBadge(type) {
    return `<span class="type-badge ${type === 'found' ? 'type-found' : 'type-lost'}">${type === 'found' ? 'Found' : 'Lost'}</span>`;
  }

  function showToast(message, type = 'success') {
    const root = $('#toast-root');
    if (!root) return;
    clearTimeout(toastTimer);
    root.innerHTML = `<div class="toast toast-${type}">${escapeHtml(message)}</div>`;
    toastTimer = setTimeout(() => {
      root.innerHTML = '';
    }, type === 'error' ? 6000 : 3500);
  }

  function setBusy(button, busy, busyText = 'Working…') {
    if (!button) return;
    if (busy) {
      button.dataset.originalText = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `<span class="spinner"></span>${escapeHtml(busyText)}`;
    } else {
      button.disabled = false;
      if (button.dataset.originalText) button.innerHTML = button.dataset.originalText;
    }
  }

  function openModal({ title = '', html = '', footer = '', size = 'medium', onClose = null }) {
    const root = $('#modal-root');
    lastFocusedElement = document.activeElement;
    root.hidden = false;
    root.innerHTML = `
      <div class="modal-backdrop">
        <section class="modal modal-${size}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
          <header class="modal-header">
            <h2>${escapeHtml(title)}</h2>
            <button type="button" class="icon-button" data-close-modal aria-label="Close dialog">×</button>
          </header>
          <div class="modal-body">${html}</div>
          ${footer ? `<footer class="modal-footer">${footer}</footer>` : ''}
        </section>
      </div>`;
    root._onClose = onClose;
    setTimeout(() => {
      const focusable = root.querySelector('input:not([type="hidden"]), select, textarea, button:not([data-close-modal])');
      focusable?.focus();
    }, 30);
    return root;
  }

  function closeModal() {
    const root = $('#modal-root');
    if (!root || root.hidden) return;
    const callback = root._onClose;
    root.hidden = true;
    root.innerHTML = '';
    root._onClose = null;
    if (callback) callback();
    if (lastFocusedElement && document.contains(lastFocusedElement)) lastFocusedElement.focus();
  }

  function confirmDialog({ title = 'Please confirm', message = '', confirmText = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      let result = false;
      openModal({
        title,
        size: 'small',
        html: `<p class="confirm-message">${escapeHtml(message)}</p>`,
        footer: `
          <button type="button" class="button button-secondary" data-close-modal>Cancel</button>
          <button type="button" class="button ${danger ? 'button-danger' : 'button-primary'}" id="confirm-yes">${escapeHtml(confirmText)}</button>`,
        onClose: () => resolve(result)
      });
      $('#confirm-yes').addEventListener('click', () => {
        result = true;
        closeModal();
      });
    });
  }

  async function compressImage(file, maxDimension = 1600, quality = 0.82) {
    if (!file || !file.type.startsWith('image/')) throw new Error('Choose an image file.');
    if (file.size > 15 * 1024 * 1024) throw new Error('Choose an image smaller than 15 MB.');
    const objectUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', quality);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function readImage(relativePath) {
    if (!relativePath) return '';
    if (imageCache.has(relativePath)) return imageCache.get(relativePath);
    const promise = window.lostFound.images.read(relativePath);
    imageCache.set(relativePath, promise);
    try {
      return await promise;
    } catch (error) {
      imageCache.delete(relativePath);
      throw error;
    }
  }

  async function hydrateImages(root = document) {
    const images = $$('[data-image-path]', root);
    await Promise.all(images.map(async (image) => {
      const relativePath = image.dataset.imagePath;
      try {
        image.src = await readImage(relativePath);
        image.classList.add('is-loaded');
      } catch {
        image.removeAttribute('src');
        image.classList.add('image-error');
      }
    }));
  }

  function photoPlaceholder(label = 'No photo') {
    return `<div class="photo-placeholder">${escapeHtml(label)}</div>`;
  }

  function emptyState(title, message, action = '') {
    return `
      <div class="empty-state">
        <div class="empty-icon">?</div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
        ${action}
      </div>`;
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }

  window.LF = {
    $,
    $$,
    escapeHtml,
    formatDate,
    todayInput,
    monthInput,
    daysSince,
    statusMeta,
    statusBadge,
    typeBadge,
    showToast,
    setBusy,
    openModal,
    closeModal,
    confirmDialog,
    compressImage,
    readImage,
    hydrateImages,
    photoPlaceholder,
    emptyState,
    initials
  };
})();
