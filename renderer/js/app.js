(function () {
  'use strict';

  const API = window.lostFound;
  const {
    $, $$, escapeHtml, formatDate, todayInput, monthInput, daysSince,
    statusBadge, typeBadge, showToast, setBusy, openModal, closeModal,
    confirmDialog, compressImage, hydrateImages, emptyState, initials
  } = window.LF;

  const VIEW_META = {
    dashboard: ['Dashboard', 'Overview of current Lost & Found activity'],
    items: ['Items', 'Manage lost and found item records'],
    matching: ['Matching', 'Compare and link possible lost/found pairs'],
    claims: ['Claims', 'Verify claimants and record item handovers'],
    requests: ['Guest Requests', 'Review lost and found requests submitted by guests'],
    archive: ['Archive', 'Review and restore automatically archived records'],
    reports: ['Reports', 'Summaries, printable reports, PDF, and JSON exports'],
    settings: ['Settings', 'Categories, locations, security, backup, and data']
  };

  const state = {
    db: null,
    appInfo: null,
    unlocked: false,
    guest: false,
    guestConfirmation: null,
    authMode: 'login',
    view: 'dashboard',
    itemFilters: { search: '', type: 'all', status: 'active', category: 'all', location: 'all' },
    claimFilters: { search: '', status: 'all' },
    report: { preset: 'month', from: todayInput().slice(0, 8) + '01', to: todayInput() },
    settingsTab: 'categories',
    itemDraft: [],
    claimPhotoPath: '',
    claimPhotoDataUrl: '',
    matchLostId: '',
    matchFoundId: '',
    backups: []
  };

  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    try {
      if (!API) throw new Error('The application bridge is unavailable. Please reinstall the application.');
      const configured = await API.auth.status();
      state.authMode = configured ? 'login' : 'setup';
      render();
    } catch (error) {
      $('#root').innerHTML = `<div class="auth-screen"><div class="auth-card"><h1>BAUST Lost &amp; Found</h1><p class="text-danger">${escapeHtml(error.message)}</p></div></div>`;
    }
  }

  async function enterApp() {
    state.db = await API.db.state();
    state.appInfo = await API.app.info();
    state.unlocked = true;
    state.guest = false;
    state.guestConfirmation = null;
    state.view = 'dashboard';
    render();
  }

  async function enterGuest() {
    await API.guest.enter();
    state.db = await API.guest.context();
    state.appInfo = await API.app.info();
    state.unlocked = false;
    state.guest = true;
    state.guestConfirmation = null;
    render();
  }

  async function exitGuest() {
    await API.guest.exit();
    state.guest = false;
    state.guestConfirmation = null;
    state.authMode = 'login';
    closeModal();
    render();
  }

  async function refresh(close = false) {
    state.db = await API.db.state();
    if (close) closeModal();
    render();
  }

  function render() {
    if (state.guest) {
      renderGuest();
      return;
    }
    if (!state.unlocked) {
      renderAuth();
      return;
    }
    renderShell();
    hydrateImages(document);
    if (state.view === 'settings') loadBackupsIntoUi();
  }

  function renderAuth() {
    const setup = state.authMode === 'setup';
    $('#root').innerHTML = `
      <div class="auth-screen">
        <section class="auth-card">
          <div class="auth-logo flex">
            <div class="brand-logo" aria-hidden="true"></div>
            <div><div class="brand-name">BAUST Lost &amp; Found</div><div class="brand-subtitle">Desktop desk application</div></div>
          </div>
          <h1>${setup ? 'Create Administrator PIN' : 'Welcome Back'}</h1>
          <p class="lead">${setup ? 'Set a private PIN before using the application.' : 'Enter your administrator PIN to unlock the desk.'}</p>
          <form id="auth-form" data-mode="${setup ? 'setup' : 'login'}">
            <div class="field">
              <label for="auth-pin">${setup ? 'New PIN' : 'Administrator PIN'} <span class="required">*</span></label>
              <input class="pin-input" id="auth-pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off" required>
              <div class="field-hint">Use 4 to 6 digits.</div>
            </div>
            ${setup ? `
              <div class="field">
                <label for="auth-pin-confirm">Confirm PIN <span class="required">*</span></label>
                <input class="pin-input" id="auth-pin-confirm" name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off" required>
              </div>` : ''}
            <div class="form-error" id="auth-error" role="alert"></div>
            <button class="button button-primary" style="width:100%" type="submit">${setup ? 'Create PIN &amp; Continue' : 'Unlock Application'}</button>
          </form>
          <div class="auth-divider"><span>or</span></div>
          <button class="button button-secondary guest-access" type="button" data-action="guest-enter">Continue as Guest</button>
          <p class="guest-hint">Submit a lost or found request without opening administrator records.</p>
          <div class="auth-note">${setup ? 'There is no default PIN. Keep it safe because it protects all local records.' : 'Your records remain stored locally on this computer.'}</div>
        </section>
      </div>`;
  }

  function renderGuest() {
    const confirmation = state.guestConfirmation;
    $('#root').innerHTML = `
      <div class="auth-screen">
        <section class="auth-card guest-card">
          <div class="auth-logo flex">
            <div class="brand-logo" aria-hidden="true"></div>
            <div><div class="brand-name">BAUST Lost &amp; Found</div><div class="brand-subtitle">Guest request portal</div></div>
          </div>
          <div class="flex-between guest-heading">
            <h1>Submit a Request</h1>
            <button class="button button-ghost button-small" type="button" data-action="guest-exit">Administrator Login</button>
          </div>
          <p class="lead">Report a lost item or hand in a found item. A desk administrator will review your request.</p>
          ${confirmation ? `
            <div class="guest-success">
              <strong>Request submitted successfully.</strong>
              <p>Your request number is <span class="mono">${escapeHtml(confirmation.id)}</span>.</p>
              <p class="muted small">Please keep this number for follow-up at the Lost &amp; Found desk.</p>
            </div>` : ''}
          <div class="guest-actions">
            <button class="guest-action" type="button" data-action="add-item" data-type="lost"><span class="quick-symbol">+L</span><strong>Report Lost Item</strong><span>Submit details of an item you lost</span></button>
            <button class="guest-action" type="button" data-action="add-item" data-type="found"><span class="quick-symbol">+F</span><strong>Report Found Item</strong><span>Submit details of an item you found</span></button>
          </div>
          <div class="auth-note">Guest mode cannot view, edit, match, approve, or delete desk records. Administrator PIN access is required for those actions.</div>
        </section>
      </div>`;
  }

  function renderShell() {
    const pendingClaims = state.db.claims.filter((claim) => claim.status === 'pending').length;
    const pendingRequests = state.db.requests.filter((request) => request.status === 'pending').length;
    const meta = VIEW_META[state.view];
    $('#root').innerHTML = `
      <div class="app-shell">
        <aside class="sidebar">
          <div class="brand">
            <div class="brand-logo" aria-hidden="true"></div>
            <div><div class="brand-name">BAUST Lost &amp; Found</div><div class="brand-subtitle">Desk application</div></div>
          </div>
          <nav class="nav-list" aria-label="Main navigation">
            ${navItem('dashboard', '▦', 'Dashboard')}
            ${navItem('items', '◫', 'Items')}
            ${navItem('matching', '⇄', 'Matching')}
            ${navItem('claims', '✓', 'Claims', pendingClaims)}
            ${navItem('requests', '⇥', 'Guest Requests', pendingRequests)}
            ${navItem('archive', '▤', 'Archive')}
            ${navItem('reports', '▥', 'Reports')}
            ${navItem('settings', '⚙', 'Settings')}
          </nav>
          <div class="sidebar-footer">
            <div class="admin-chip"><div class="avatar">AD</div><div><div class="admin-name">Administrator</div><div class="admin-role">Local desk access</div></div></div>
            <button class="nav-item" type="button" data-action="lock"><span class="nav-icon">□</span>Lock Application</button>
          </div>
        </aside>
        <main class="main-area">
          <header class="topbar">
            <div class="topbar-title"><h1>${escapeHtml(meta[0])}</h1><p>${escapeHtml(meta[1])}</p></div>
            <div class="page-actions">${topbarActions()}</div>
          </header>
          <div class="content"><div id="view-content">${renderView()}</div></div>
        </main>
      </div>`;
  }

  function navItem(view, icon, label, count = 0) {
    return `<button type="button" class="nav-item ${state.view === view ? 'active' : ''}" data-action="navigate" data-view="${view}"><span class="nav-icon">${icon}</span><span>${label}</span>${count ? `<span class="nav-count">${count}</span>` : ''}</button>`;
  }

  function topbarActions() {
    if (state.view === 'items') return `<button class="button button-secondary" data-action="add-item" data-type="lost">+ Add Lost Item</button><button class="button button-primary" data-action="add-item" data-type="found">+ Add Found Item</button>`;
    if (state.view === 'claims') return `<button class="button button-primary" data-action="new-claim">+ New Claim</button>`;
    if (state.view === 'reports') return `<button class="button button-secondary" data-action="report-json">Export JSON</button><button class="button button-primary" data-action="report-pdf">Save PDF</button>`;
    return '';
  }

  function renderView() {
    switch (state.view) {
      case 'items': return renderItems();
      case 'matching': return renderMatching();
      case 'claims': return renderClaims();
      case 'requests': return renderRequests();
      case 'archive': return renderArchive();
      case 'reports': return renderReports();
      case 'settings': return renderSettings();
      default: return renderDashboard();
    }
  }

  function categoryName(id) {
    return state.db.categories.find((entry) => entry.id === id)?.name || 'Uncategorized';
  }

  function locationName(id) {
    return state.db.locations.find((entry) => entry.id === id)?.name || 'Unspecified';
  }

  function findItem(id) {
    return state.db.items.find((item) => item.id === id);
  }

  function itemClaims(itemId) {
    return state.db.claims.filter((claim) => claim.itemId === itemId);
  }

  function hasActiveClaim(itemId) {
    return state.db.claims.some((claim) => claim.itemId === itemId && ['pending', 'approved'].includes(claim.status));
  }

  function renderDashboard() {
    const openItems = state.db.items.filter((item) => ['open', 'claim_pending'].includes(item.status));
    const lost = openItems.filter((item) => item.type === 'lost').length;
    const found = openItems.filter((item) => item.type === 'found').length;
    const pending = state.db.claims.filter((claim) => claim.status === 'pending').length;
    const pendingRequests = state.db.requests.filter((request) => request.status === 'pending').length;
    const returned = state.db.items.filter((item) => item.status === 'returned').length;
    const archived = state.db.items.filter((item) => item.status === 'archived').length;
    const reminderDays = state.db.settings.reminderDaysBeforeArchive || 7;
    const upcoming = openItems
      .filter((item) => item.status === 'open' && !item.matchedItemId && !hasActiveClaim(item.id) && daysSince(item.createdAt) >= 30 - reminderDays)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const recentItems = [...state.db.items].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6);
    const recentClaims = [...state.db.claims].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 4);

    return `
      <section class="stats-grid">
        ${statCard('Open Lost Items', lost, 'L', 'Reports currently open')}
        ${statCard('Open Found Items', found, 'F', 'Items waiting at the desk', 'success')}
        ${statCard('Pending Claims', pending, 'C', 'Require staff verification', 'warning')}
        ${statCard('Returned Items', returned, 'R', 'Verified handovers completed', 'success')}
        ${statCard('Archived Items', archived, 'A', 'Kept for search and restore', 'purple')}
      </section>
      ${pendingRequests ? `<div class="request-alert"><div><strong>${pendingRequests} guest request${pendingRequests === 1 ? '' : 's'} awaiting review</strong><span>Approve a request to add it to the active item records, or reject it with notes.</span></div><button class="button button-primary button-small" data-action="navigate" data-view="requests">Review Requests</button></div>` : ''}
      <section class="dashboard-grid">
        <div class="stack">
          <div class="panel">
            <div class="panel-header"><h2>Quick Actions</h2><span class="small muted">Start a common desk task</span></div>
            <div class="panel-body">
              <div class="quick-actions">
                <button class="quick-action" data-action="add-item" data-type="found"><span class="quick-symbol">+F</span><strong>Add Found Item</strong><span>Record an item handed in</span></button>
                <button class="quick-action" data-action="add-item" data-type="lost"><span class="quick-symbol">+L</span><strong>Add Lost Item</strong><span>Record a missing item report</span></button>
                <button class="quick-action" data-action="new-claim"><span class="quick-symbol">+C</span><strong>New Claim</strong><span>Begin ownership verification</span></button>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-header"><h2>Recent Items</h2><button class="button button-ghost button-small" data-action="navigate" data-view="items">View all</button></div>
            <div class="panel-body flush">
              ${recentItems.length ? `<div class="activity-list" style="padding:0 17px">${recentItems.map(activityItemRow).join('')}</div>` : emptyState('No items yet', 'Add the first lost or found item to begin.', '<button class="button button-primary button-small" data-action="add-item" data-type="found">Add Item</button>')}
            </div>
          </div>
        </div>
        <div class="stack">
          <div class="panel">
            <div class="panel-header"><h2>Archive Reminders</h2><span class="count-pill">${upcoming.length}</span></div>
            <div class="panel-body">
              ${upcoming.length ? `<div class="reminder-list">${upcoming.slice(0, 5).map((item) => `
                <div class="reminder-item">
                  <div class="spacer"><div class="reminder-title">${escapeHtml(item.title)}</div><div class="reminder-meta">${escapeHtml(item.id)} · eligible in ${Math.max(0, 30 - daysSince(item.createdAt))} day(s)</div></div>
                  <button class="button button-secondary button-small" data-action="view-item" data-id="${escapeHtml(item.id)}">View</button>
                </div>`).join('')}</div>` : '<p class="muted small" style="margin:0">No items are approaching the 30-day archive date.</p>'}
            </div>
          </div>
          <div class="panel">
            <div class="panel-header"><h2>Recent Claims</h2><button class="button button-ghost button-small" data-action="navigate" data-view="claims">View all</button></div>
            <div class="panel-body flush">
              ${recentClaims.length ? `<div class="activity-list" style="padding:0 17px">${recentClaims.map(activityClaimRow).join('')}</div>` : '<div class="panel-body"><p class="muted small" style="margin:0">No claims have been recorded.</p></div>'}
            </div>
          </div>
          <div class="info-banner"><span>i</span><span>Records are stored locally. Create a manual backup before moving or reinstalling the application.</span></div>
        </div>
      </section>`;
  }

  function statCard(label, value, icon, foot, tone = '') {
    return `<div class="stat-card ${tone}"><div class="stat-top"><span class="stat-label">${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
  }

  function activityItemRow(item) {
    return `<div class="activity-row">${typeBadge(item.type)}<div class="activity-main"><div class="activity-title">${escapeHtml(item.title)}</div><div class="activity-meta">${escapeHtml(item.id)} · ${escapeHtml(locationName(item.locationId))} · ${formatDate(item.createdAt)}</div></div>${statusBadge(item.status)}<button class="icon-button" data-action="view-item" data-id="${escapeHtml(item.id)}" aria-label="View item">›</button></div>`;
  }

  function activityClaimRow(claim) {
    const item = findItem(claim.itemId);
    return `<div class="activity-row"><div class="avatar">${escapeHtml(initials(claim.claimantName))}</div><div class="activity-main"><div class="activity-title">${escapeHtml(claim.claimantName)}</div><div class="activity-meta">${escapeHtml(claim.id)} · ${escapeHtml(item?.title || 'Unknown item')}</div></div>${statusBadge(claim.status)}<button class="icon-button" data-action="view-claim" data-id="${escapeHtml(claim.id)}" aria-label="View claim">›</button></div>`;
  }

  function getFilteredItems() {
    const filters = state.itemFilters;
    const search = filters.search.trim().toLowerCase();
    return state.db.items.filter((item) => {
      if (filters.type !== 'all' && item.type !== filters.type) return false;
      if (filters.status === 'active' && !['open', 'claim_pending'].includes(item.status)) return false;
      if (filters.status !== 'all' && filters.status !== 'active' && item.status !== filters.status) return false;
      if (filters.category !== 'all' && item.categoryId !== filters.category) return false;
      if (filters.location !== 'all' && item.locationId !== filters.location) return false;
      if (search) {
        const haystack = [item.id, item.title, item.description, item.reporterName, item.reporterPhone, categoryName(item.categoryId), locationName(item.locationId)].join(' ').toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  function renderItems() {
    return `
      <div class="toolbar">
        <div class="field search-field"><label for="item-search">Search</label><input id="item-search" data-filter="item-search" value="${escapeHtml(state.itemFilters.search)}" placeholder="Item number, name, description, or phone"></div>
        <div class="field"><label for="item-type">Type</label><select id="item-type" data-filter="item-type">${selectOptions([['all', 'All Types'], ['lost', 'Lost'], ['found', 'Found']], state.itemFilters.type)}</select></div>
        <div class="field"><label for="item-status">Status</label><select id="item-status" data-filter="item-status">${selectOptions([['active', 'Active'], ['all', 'All Statuses'], ['open', 'Open'], ['claim_pending', 'Claim Pending'], ['returned', 'Returned'], ['archived', 'Archived']], state.itemFilters.status)}</select></div>
        <div class="field"><label for="item-category">Category</label><select id="item-category" data-filter="item-category"><option value="all">All Categories</option>${state.db.categories.map((entry) => `<option value="${escapeHtml(entry.id)}" ${entry.id === state.itemFilters.category ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="item-location">Location</label><select id="item-location" data-filter="item-location"><option value="all">All Locations</option>${state.db.locations.map((entry) => `<option value="${escapeHtml(entry.id)}" ${entry.id === state.itemFilters.location ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select></div>
      </div>
      <div id="items-results">${itemsTableHtml()}</div>`;
  }

  function itemsTableHtml() {
    const items = getFilteredItems();
    if (!items.length) return `<div class="panel">${emptyState('No matching items', 'Change the filters or add a new lost/found record.', '<button class="button button-primary button-small" data-action="add-item" data-type="found">Add Found Item</button>')}</div>`;
    return `<div class="table-wrap"><table><thead><tr><th>Item</th><th>Type</th><th>Category</th><th>Location</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody>${items.map((item) => `
      <tr>
        <td><div class="table-title">${escapeHtml(item.title)}</div><div class="table-sub mono">${escapeHtml(item.id)}</div></td>
        <td>${typeBadge(item.type)}</td>
        <td>${escapeHtml(categoryName(item.categoryId))}</td>
        <td>${escapeHtml(locationName(item.locationId))}${item.locationNote ? `<div class="table-sub">${escapeHtml(item.locationNote)}</div>` : ''}</td>
        <td class="nowrap">${formatDate(item.eventDate)}</td>
        <td>${statusBadge(item.status)}${item.matchedItemId ? '<div class="table-sub text-success">Matched</div>' : ''}</td>
        <td><div class="table-actions"><button class="button button-secondary button-small" data-action="view-item" data-id="${escapeHtml(item.id)}">View</button>${['open', 'claim_pending'].includes(item.status) ? `<button class="button button-ghost button-small" data-action="edit-item" data-id="${escapeHtml(item.id)}">Edit</button>` : ''}</div></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function selectOptions(options, selected) {
    return options.map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
  }

  function renderRequests() {
    const requests = [...state.db.requests].sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
    if (!requests.length) return `<div class="panel">${emptyState('No guest requests', 'Lost and found requests submitted from guest mode will appear here.', '')}</div>`;
    return `<div class="table-wrap"><table><thead><tr><th>Request</th><th>Type</th><th>Item</th><th>Reporter / Finder</th><th>Submitted</th><th>Status</th><th></th></tr></thead><tbody>${requests.map((request) => `
      <tr>
        <td class="mono">${escapeHtml(request.id)}</td>
        <td>${typeBadge(request.type)}</td>
        <td><div class="table-title">${escapeHtml(request.title)}</div><div class="table-sub">${escapeHtml(categoryName(request.categoryId))}</div></td>
        <td>${escapeHtml(request.reporterName)}<div class="table-sub">${escapeHtml(request.reporterPhone)}</div></td>
        <td class="nowrap">${formatDate(request.createdAt)}</td>
        <td>${statusBadge(request.status)}${request.itemId ? `<div class="table-sub mono">${escapeHtml(request.itemId)}</div>` : ''}</td>
        <td><div class="table-actions"><button class="button button-secondary button-small" data-action="view-request" data-id="${escapeHtml(request.id)}">View</button>${request.status === 'pending' ? `<button class="button button-primary button-small" data-action="review-request" data-id="${escapeHtml(request.id)}" data-decision="approved">Approve</button><button class="button button-danger button-small" data-action="review-request" data-id="${escapeHtml(request.id)}" data-decision="rejected">Reject</button>` : ''}</div></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  async function openRequestDetails(id) {
    const request = state.db.requests.find((entry) => entry.id === id);
    if (!request) return;
    const item = request.itemId ? findItem(request.itemId) : null;
    const html = `
      <div class="flex-between" style="margin-bottom:14px"><div class="flex">${typeBadge(request.type)}${statusBadge(request.status)}</div><span class="mono muted">${escapeHtml(request.id)}</span></div>
      ${request.photos.length ? `<div class="detail-gallery" style="margin-bottom:18px">${request.photos.map((photo) => `<img data-image-path="${escapeHtml(photo.path)}" alt="${escapeHtml(request.title)}">`).join('')}</div>` : '<div class="info-banner">No photos were attached to this request.</div>'}
      <div class="detail-grid">
        <div class="detail-item detail-full"><div class="detail-label">Item</div><div class="detail-value"><strong>${escapeHtml(request.title)}</strong></div></div>
        <div class="detail-item"><div class="detail-label">Category</div><div class="detail-value">${escapeHtml(categoryName(request.categoryId))}</div></div>
        <div class="detail-item"><div class="detail-label">Date ${request.type === 'lost' ? 'Lost' : 'Found'}</div><div class="detail-value">${formatDate(request.eventDate)}</div></div>
        <div class="detail-item"><div class="detail-label">Campus Location</div><div class="detail-value">${escapeHtml(locationName(request.locationId))}</div></div>
        <div class="detail-item"><div class="detail-label">Exact Location</div><div class="detail-value">${escapeHtml(request.locationNote || '—')}</div></div>
        <div class="detail-item detail-full"><div class="detail-label">Description</div><div class="detail-value">${escapeHtml(request.description)}</div></div>
        <div class="detail-item"><div class="detail-label">${request.type === 'lost' ? 'Reporter' : 'Finder'}</div><div class="detail-value">${escapeHtml(request.reporterName)}</div></div>
        <div class="detail-item"><div class="detail-label">Phone</div><div class="detail-value">${escapeHtml(request.reporterPhone)}</div></div>
        <div class="detail-item"><div class="detail-label">Email</div><div class="detail-value">${escapeHtml(request.reporterEmail || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Submitted</div><div class="detail-value">${formatDate(request.createdAt, true)}</div></div>
        ${request.reviewedAt ? `<div class="detail-item"><div class="detail-label">Reviewed</div><div class="detail-value">${formatDate(request.reviewedAt, true)}</div></div>` : ''}
        ${request.reviewNotes ? `<div class="detail-item detail-full"><div class="detail-label">Review Notes</div><div class="detail-value">${escapeHtml(request.reviewNotes)}</div></div>` : ''}
        ${item ? `<div class="detail-item detail-full"><div class="detail-label">Created Item</div><div class="detail-value"><button class="button button-secondary button-small" data-action="view-item" data-id="${escapeHtml(item.id)}">${escapeHtml(item.id)} · ${escapeHtml(item.title)}</button></div></div>` : ''}
      </div>`;
    const footer = `<button type="button" class="button button-secondary" data-close-modal>Close</button>${request.status === 'pending' ? `<button class="button button-danger" data-action="review-request" data-id="${escapeHtml(request.id)}" data-decision="rejected">Reject</button><button class="button button-primary" data-action="review-request" data-id="${escapeHtml(request.id)}" data-decision="approved">Approve &amp; Add Item</button>` : ''}`;
    openModal({ title: 'Guest Request Details', html, footer, size: 'large' });
    hydrateImages($('#modal-root'));
  }

  function openItemForm(type = 'found', item = null) {
    const guest = state.guest;
    state.itemDraft = item ? item.photos.map((photo) => ({ path: photo.path })) : [];
    const html = `
      <form id="${guest ? 'guest-item-form' : 'item-form'}" data-id="${escapeHtml(item?.id || '')}">
        <div class="form-grid">
          <div class="field"><label for="item-form-type">Record Type <span class="required">*</span></label><select id="item-form-type" name="type" required><option value="found" ${(item?.type || type) === 'found' ? 'selected' : ''}>Found Item</option><option value="lost" ${(item?.type || type) === 'lost' ? 'selected' : ''}>Lost Item</option></select></div>
          <div class="field"><label for="item-form-title">Item Name <span class="required">*</span></label><input id="item-form-title" name="title" maxlength="120" value="${escapeHtml(item?.title || '')}" placeholder="e.g. Black leather wallet" required></div>
          <div class="field"><label for="item-form-category">Category <span class="required">*</span></label><select id="item-form-category" name="categoryId" required>${state.db.categories.map((entry) => `<option value="${escapeHtml(entry.id)}" ${entry.id === item?.categoryId ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select></div>
          <div class="field"><label for="item-form-location">Campus Location <span class="required">*</span></label><select id="item-form-location" name="locationId" required>${state.db.locations.map((entry) => `<option value="${escapeHtml(entry.id)}" ${entry.id === item?.locationId ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select></div>
          <div class="field"><label for="item-form-date">Date ${(item?.type || type) === 'lost' ? 'Lost' : 'Found'} <span class="required">*</span></label><input id="item-form-date" name="eventDate" type="date" value="${escapeHtml(item?.eventDate || todayInput())}" required></div>
          <div class="field"><label for="item-form-location-note">Exact Location Note</label><input id="item-form-location-note" name="locationNote" maxlength="200" value="${escapeHtml(item?.locationNote || '')}" placeholder="Room, floor, counter, or landmark"></div>
          <div class="field full"><label for="item-form-description">Description <span class="required">*</span></label><textarea id="item-form-description" name="description" maxlength="1500" placeholder="Color, brand, identifying marks, contents, and other useful details" required>${escapeHtml(item?.description || '')}</textarea></div>
        </div>
        <div class="form-section"><h3>Reporter / Finder Contact</h3><div class="form-grid">
          <div class="field"><label for="item-form-reporter">Name <span class="required">*</span></label><input id="item-form-reporter" name="reporterName" maxlength="120" value="${escapeHtml(item?.reporterName || '')}" required></div>
          <div class="field"><label for="item-form-phone">Phone <span class="required">*</span></label><input id="item-form-phone" name="reporterPhone" maxlength="20" value="${escapeHtml(item?.reporterPhone || '')}" placeholder="01XXXXXXXXX" required></div>
          <div class="field full"><label for="item-form-email">Email <span class="muted">(optional)</span></label><input id="item-form-email" name="reporterEmail" type="email" maxlength="120" value="${escapeHtml(item?.reporterEmail || '')}"></div>
        </div></div>
        <div class="form-section"><h3>Item Photos <span class="muted small">(up to 3)</span></h3><div class="photo-uploader">
          <label class="photo-input"><input id="item-photo-input" type="file" accept="image/png,image/jpeg,image/webp" multiple><span>Choose photos to add. Large images are compressed automatically.</span></label>
          <div class="photo-preview-grid" id="item-photo-previews"></div>
        </div></div>
        <div class="form-actions"><button type="button" class="button button-secondary" data-close-modal>Cancel</button><button type="submit" class="button button-primary">${guest ? 'Submit Request' : item ? 'Save Changes' : 'Add Item'}</button></div>
      </form>`;
    openModal({ title: guest ? `Submit ${type === 'found' ? 'Found' : 'Lost'} Request` : item ? `Edit ${item.id}` : `Add ${type === 'found' ? 'Found' : 'Lost'} Item`, html, size: 'large' });
    renderItemPhotoPreviews();
  }

  function renderItemPhotoPreviews() {
    const root = $('#item-photo-previews');
    if (!root) return;
    root.innerHTML = state.itemDraft.map((photo, index) => `<div class="photo-preview">${photo.dataUrl ? `<img src="${photo.dataUrl}" alt="Item photo ${index + 1}">` : `<img data-image-path="${escapeHtml(photo.path)}" alt="Item photo ${index + 1}">`}<button type="button" class="remove-photo" data-action="remove-item-photo" data-index="${index}" aria-label="Remove photo">×</button></div>`).join('');
    hydrateImages(root);
  }

  async function openItemDetails(id) {
    const item = findItem(id);
    if (!item) return;
    const matched = item.matchedItemId ? findItem(item.matchedItemId) : null;
    const claims = itemClaims(item.id);
    const html = `
      <div class="flex-between" style="margin-bottom:14px"><div class="flex">${typeBadge(item.type)}${statusBadge(item.status)}${item.isDemo ? '<span class="count-pill">Demo</span>' : ''}</div><span class="mono muted">${escapeHtml(item.id)}</span></div>
      ${item.photos.length ? `<div class="detail-gallery" style="margin-bottom:18px">${item.photos.map((photo) => `<img data-image-path="${escapeHtml(photo.path)}" alt="${escapeHtml(item.title)}">`).join('')}</div>` : `<div class="info-banner">No photos were attached to this item.</div>`}
      <div class="detail-grid">
        <div class="detail-item detail-full"><div class="detail-label">Item</div><div class="detail-value"><strong>${escapeHtml(item.title)}</strong></div></div>
        <div class="detail-item"><div class="detail-label">Category</div><div class="detail-value">${escapeHtml(categoryName(item.categoryId))}</div></div>
        <div class="detail-item"><div class="detail-label">Date ${item.type === 'lost' ? 'Lost' : 'Found'}</div><div class="detail-value">${formatDate(item.eventDate)}</div></div>
        <div class="detail-item"><div class="detail-label">Campus Location</div><div class="detail-value">${escapeHtml(locationName(item.locationId))}</div></div>
        <div class="detail-item"><div class="detail-label">Exact Location</div><div class="detail-value">${escapeHtml(item.locationNote || '—')}</div></div>
        <div class="detail-item detail-full"><div class="detail-label">Description</div><div class="detail-value">${escapeHtml(item.description)}</div></div>
        <div class="detail-item"><div class="detail-label">${item.type === 'lost' ? 'Reporter' : 'Finder'}</div><div class="detail-value">${escapeHtml(item.reporterName)}</div></div>
        <div class="detail-item"><div class="detail-label">Phone</div><div class="detail-value">${escapeHtml(item.reporterPhone)}</div></div>
        <div class="detail-item"><div class="detail-label">Email</div><div class="detail-value">${escapeHtml(item.reporterEmail || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Record Created</div><div class="detail-value">${formatDate(item.createdAt, true)}</div></div>
        ${matched ? `<div class="detail-item detail-full"><div class="detail-label">Matched Item</div><div class="detail-value"><button class="button button-ghost button-small" data-action="view-item" data-id="${escapeHtml(matched.id)}">${escapeHtml(matched.id)} · ${escapeHtml(matched.title)}</button></div></div>` : ''}
      </div>
      <div class="form-section"><h3>Related Claims (${claims.length})</h3>${claims.length ? `<div class="table-wrap"><table><thead><tr><th>Claim</th><th>Claimant</th><th>Status</th><th></th></tr></thead><tbody>${claims.map((claim) => `<tr><td class="mono">${escapeHtml(claim.id)}</td><td>${escapeHtml(claim.claimantName)}</td><td>${statusBadge(claim.status)}</td><td><button class="button button-secondary button-small" data-action="view-claim" data-id="${escapeHtml(claim.id)}">View</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No claims have been made for this item.</p>'}</div>`;
    const footer = `<button type="button" class="button button-secondary" data-close-modal>Close</button>${['open', 'claim_pending'].includes(item.status) ? `<button class="button btn-secondary button-secondary" data-action="edit-item" data-id="${escapeHtml(item.id)}">Edit</button>${item.type === 'found' ? `<button class="button button-primary" data-action="new-claim" data-item-id="${escapeHtml(item.id)}">New Claim</button>` : ''}` : ''}${item.status === 'archived' ? `<button class="button btn-secondary button-secondary" data-action="restore-item" data-id="${escapeHtml(item.id)}">Restore</button><button class="button button-danger" data-action="delete-item" data-id="${escapeHtml(item.id)}">Delete</button>` : ''}`;
    openModal({ title: 'Item Details', html, footer, size: 'large' });
    hydrateImages($('#modal-root'));
  }

  function renderMatching() {
    const lostItems = state.db.items.filter((item) => item.type === 'lost' && item.status === 'open' && !item.matchedItemId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const foundItems = state.db.items.filter((item) => item.type === 'found' && item.status === 'open' && !item.matchedItemId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    if (!lostItems.some((item) => item.id === state.matchLostId)) state.matchLostId = lostItems[0]?.id || '';
    if (!foundItems.some((item) => item.id === state.matchFoundId)) state.matchFoundId = foundItems[0]?.id || '';
    const lost = findItem(state.matchLostId);
    const found = findItem(state.matchFoundId);
    const linked = state.db.items.filter((item) => item.matchedItemId && item.id < item.matchedItemId);
    return `
      <div class="info-banner">Manual matching never happens automatically. Compare identifying details, then link only a pair you have confirmed.</div>
      <div class="panel" style="margin-bottom:16px"><div class="panel-body"><div class="form-grid">
        <div class="field"><label for="match-lost">Lost Item</label><select id="match-lost">${lostItems.length ? lostItems.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === state.matchLostId ? 'selected' : ''}>${escapeHtml(item.id)} · ${escapeHtml(item.title)}</option>`).join('') : '<option value="">No open lost items</option>'}</select></div>
        <div class="field"><label for="match-found">Possible Found Item</label><select id="match-found">${foundItems.length ? [...foundItems].sort((a, b) => Number(b.categoryId === lost?.categoryId) - Number(a.categoryId === lost?.categoryId)).map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === state.matchFoundId ? 'selected' : ''}>${escapeHtml(item.id)} · ${escapeHtml(item.title)}${item.categoryId === lost?.categoryId ? ' (same category)' : ''}</option>`).join('') : '<option value="">No open found items</option>'}</select></div>
      </div></div></div>
      ${lost && found ? `<div class="match-grid">${matchCard(lost)}${matchCard(found)}</div><div class="match-center"><button class="button button-primary" data-action="link-match">Link These Items</button></div>` : emptyState('No pair available', 'Add at least one open lost item and one open found item to compare them.')}
      <div class="panel" style="margin-top:18px"><div class="panel-header"><h2>Linked Pairs</h2><span class="count-pill">${linked.length}</span></div><div class="panel-body">${linked.length ? `<div class="linked-list">${linked.map((item) => { const other = findItem(item.matchedItemId); return `<div class="linked-row">${typeBadge(item.type)}<div class="spacer"><div class="table-title">${escapeHtml(item.title)}</div><div class="table-sub">${escapeHtml(item.id)}</div></div><span class="match-link">⇄</span>${typeBadge(other?.type || 'found')}<div class="spacer"><div class="table-title">${escapeHtml(other?.title || 'Missing item')}</div><div class="table-sub">${escapeHtml(other?.id || '')}</div></div><button class="button button-secondary button-small" data-action="unlink-match" data-id="${escapeHtml(item.id)}">Unlink</button></div>`; }).join('')}</div>` : '<p class="muted small" style="margin:0">No lost/found pairs are currently linked.</p>'}</div></div>`;
  }

  function matchCard(item) {
    return `<article class="match-card"><div class="flex-between">${typeBadge(item.type)}${statusBadge(item.status)}</div>${item.photos[0] ? `<img class="match-photo" data-image-path="${escapeHtml(item.photos[0].path)}" alt="${escapeHtml(item.title)}">` : '<div class="match-photo image-error">No photo</div>'}<h3>${escapeHtml(item.title)}</h3><div class="mono muted small">${escapeHtml(item.id)}</div><div class="detail-grid" style="margin-top:14px;grid-template-columns:1fr"><div class="detail-item"><div class="detail-label">Category</div><div class="detail-value">${escapeHtml(categoryName(item.categoryId))}</div></div><div class="detail-item"><div class="detail-label">Location</div><div class="detail-value">${escapeHtml(locationName(item.locationId))}</div></div><div class="detail-item"><div class="detail-label">Date</div><div class="detail-value">${formatDate(item.eventDate)}</div></div><div class="detail-item"><div class="detail-label">Description</div><div class="detail-value">${escapeHtml(item.description)}</div></div></div></article>`;
  }

  function getFilteredClaims() {
    const search = state.claimFilters.search.trim().toLowerCase();
    return state.db.claims.filter((claim) => {
      if (state.claimFilters.status !== 'all' && claim.status !== state.claimFilters.status) return false;
      if (search) {
        const item = findItem(claim.itemId);
        const haystack = [claim.id, claim.claimantName, claim.phone, item?.title, item?.id].join(' ').toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  function renderClaims() {
    return `
      <div class="toolbar">
        <div class="field search-field"><label for="claim-search">Search</label><input id="claim-search" data-filter="claim-search" value="${escapeHtml(state.claimFilters.search)}" placeholder="Claim number, claimant, phone, or item"></div>
        <div class="field"><label for="claim-status">Status</label><select id="claim-status" data-filter="claim-status">${selectOptions([['all', 'All Claims'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['handed_over', 'Handed Over']], state.claimFilters.status)}</select></div>
      </div>
      <div id="claims-results">${claimsTableHtml()}</div>`;
  }

  function claimsTableHtml() {
    const claims = getFilteredClaims();
    if (!claims.length) return `<div class="panel">${emptyState('No matching claims', 'Change the filters or record a new claim for a found item.', '<button class="button button-primary button-small" data-action="new-claim">New Claim</button>')}</div>`;
    return `<div class="table-wrap"><table><thead><tr><th>Claim</th><th>Item</th><th>Claimant</th><th>Phone</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>${claims.map((claim) => { const item = findItem(claim.itemId); return `<tr><td><div class="table-title mono">${escapeHtml(claim.id)}</div></td><td><div class="table-title">${escapeHtml(item?.title || 'Unknown item')}</div><div class="table-sub mono">${escapeHtml(item?.id || '')}</div></td><td>${escapeHtml(claim.claimantName)}</td><td class="nowrap">${escapeHtml(claim.phone)}</td><td>${statusBadge(claim.status)}</td><td class="nowrap">${formatDate(claim.createdAt)}</td><td><div class="table-actions"><button class="button button-secondary button-small" data-action="view-claim" data-id="${escapeHtml(claim.id)}">View</button>${claim.status === 'pending' ? `<button class="button button-ghost button-small" data-action="edit-claim" data-id="${escapeHtml(claim.id)}">Edit</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>`;
  }

  function openClaimForm(claim = null, itemId = '') {
    const eligibleItems = state.db.items.filter((item) => item.type === 'found' && ['open', 'claim_pending'].includes(item.status));
    const selectedItemId = claim?.itemId || itemId || eligibleItems[0]?.id || '';
    state.claimPhotoPath = claim?.idPhotoPath || '';
    state.claimPhotoDataUrl = '';
    const html = `
      <form id="claim-form" data-id="${escapeHtml(claim?.id || '')}">
        <div class="info-banner">The claimant must provide an ID photo. Rejected or unsuccessful claims have their ID photos removed; only verified handovers retain them.</div>
        <div class="form-grid">
          <div class="field full"><label for="claim-form-item">Found Item <span class="required">*</span></label><select id="claim-form-item" name="itemId" required ${claim ? 'disabled' : ''}>${eligibleItems.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === selectedItemId ? 'selected' : ''}>${escapeHtml(item.id)} · ${escapeHtml(item.title)}</option>`).join('') || '<option value="">No eligible found items</option>'}</select>${claim ? `<input type="hidden" name="itemId" value="${escapeHtml(claim.itemId)}">` : ''}</div>
          <div class="field"><label for="claim-form-name">Claimant Name <span class="required">*</span></label><input id="claim-form-name" name="claimantName" maxlength="120" value="${escapeHtml(claim?.claimantName || '')}" required></div>
          <div class="field"><label for="claim-form-phone">Phone <span class="required">*</span></label><input id="claim-form-phone" name="phone" maxlength="20" value="${escapeHtml(claim?.phone || '')}" required></div>
          <div class="field full"><label for="claim-form-email">Email <span class="muted">(optional)</span></label><input id="claim-form-email" name="email" type="email" maxlength="120" value="${escapeHtml(claim?.email || '')}"></div>
          <div class="field full"><label for="claim-form-proof">Ownership Proof <span class="required">*</span></label><textarea id="claim-form-proof" name="proofAnswers" maxlength="2000" placeholder="Record identifying details only the owner should know" required>${escapeHtml(claim?.proofAnswers || '')}</textarea><div class="field-hint">Ask about contents, serial numbers, marks, or other private details.</div></div>
          <div class="field full"><label for="claim-form-notes">Initial Staff Notes</label><textarea id="claim-form-notes" name="staffNotes" maxlength="2000">${escapeHtml(claim?.staffNotes || '')}</textarea></div>
        </div>
        <div class="form-section"><h3>Claimant ID Photo <span class="required">*</span></h3><div class="photo-uploader"><label class="photo-input"><input id="claim-photo-input" type="file" accept="image/png,image/jpeg,image/webp"><span>${claim ? 'Choose a replacement ID photo, or keep the current photo.' : 'Choose a clear photo of the claimant ID.'}</span></label><div id="claim-photo-preview" class="photo-preview-grid"></div></div></div>
        <div class="form-actions"><button type="button" class="button button-secondary" data-close-modal>Cancel</button><button type="submit" class="button button-primary">${claim ? 'Save Claim' : 'Create Claim'}</button></div>
      </form>`;
    openModal({ title: claim ? `Edit ${claim.id}` : 'New Claim', html, size: 'large' });
    renderClaimPhotoPreview();
  }

  function renderClaimPhotoPreview() {
    const root = $('#claim-photo-preview');
    if (!root) return;
    if (state.claimPhotoDataUrl) {
      root.innerHTML = `<div class="photo-preview"><img src="${state.claimPhotoDataUrl}" alt="Selected claimant ID"><button type="button" class="remove-photo" data-action="remove-claim-photo" aria-label="Remove selected photo">×</button></div>`;
    } else if (state.claimPhotoPath) {
      root.innerHTML = `<div class="photo-preview"><img data-image-path="${escapeHtml(state.claimPhotoPath)}" alt="Current claimant ID"></div>`;
      hydrateImages(root);
    } else {
      root.innerHTML = '';
    }
  }

  async function openClaimDetails(id) {
    const claim = state.db.claims.find((entry) => entry.id === id);
    if (!claim) return;
    const item = findItem(claim.itemId);
    const html = `
      <div class="flex-between" style="margin-bottom:14px"><div class="flex">${statusBadge(claim.status)}${claim.isDemo ? '<span class="count-pill">Demo</span>' : ''}</div><span class="mono muted">${escapeHtml(claim.id)}</span></div>
      <div class="info-banner ${claim.status === 'rejected' ? 'danger' : claim.status === 'handed_over' ? '' : 'warning'}">${claim.status === 'pending' ? 'Verify the ownership proof and ID before approving this claim.' : claim.status === 'approved' ? 'This claim is approved and is waiting for a verified handover.' : claim.status === 'rejected' ? 'This claim was rejected. Its ID photo has been removed.' : 'Verified handover completed. The handover record and ID photo are retained.'}</div>
      <div class="detail-grid">
        <div class="detail-item detail-full"><div class="detail-label">Item</div><div class="detail-value"><button class="button button-ghost button-small" data-action="view-item" data-id="${escapeHtml(item?.id || '')}">${escapeHtml(item?.title || 'Unknown item')} · ${escapeHtml(item?.id || '')}</button></div></div>
        <div class="detail-item"><div class="detail-label">Claimant</div><div class="detail-value">${escapeHtml(claim.claimantName)}</div></div>
        <div class="detail-item"><div class="detail-label">Phone</div><div class="detail-value">${escapeHtml(claim.phone)}</div></div>
        <div class="detail-item"><div class="detail-label">Email</div><div class="detail-value">${escapeHtml(claim.email || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Created</div><div class="detail-value">${formatDate(claim.createdAt, true)}</div></div>
        <div class="detail-item detail-full"><div class="detail-label">Ownership Proof</div><div class="detail-value">${escapeHtml(claim.proofAnswers)}</div></div>
        <div class="detail-item detail-full"><div class="detail-label">Staff Verification Notes</div><div class="detail-value">${escapeHtml(claim.staffNotes || '—')}</div></div>
        ${claim.handedOverAt ? `<div class="detail-item"><div class="detail-label">Handover Date</div><div class="detail-value">${formatDate(claim.handedOverAt, true)}</div></div><div class="detail-item"><div class="detail-label">Handover Staff</div><div class="detail-value">${escapeHtml(claim.handoverStaff)}</div></div><div class="detail-item detail-full"><div class="detail-label">Handover Notes</div><div class="detail-value">${escapeHtml(claim.handoverNotes || '—')}</div></div>` : ''}
      </div>
      ${claim.idPhotoPath ? `<div class="form-section"><h3>Claimant ID Photo</h3><div class="detail-gallery" style="grid-template-columns:minmax(220px, 360px)"><img data-image-path="${escapeHtml(claim.idPhotoPath)}" alt="Claimant ID"></div></div>` : ''}`;
    const footer = `<button type="button" class="button button-secondary" data-close-modal>Close</button>${claim.status === 'pending' ? `<button class="button button-danger" data-action="decide-claim" data-id="${escapeHtml(claim.id)}" data-decision="rejected">Reject</button><button class="button button-primary" data-action="decide-claim" data-id="${escapeHtml(claim.id)}" data-decision="approved">Approve</button>` : ''}${claim.status === 'approved' ? `<button class="button button-secondary" data-action="return-claim-pending" data-id="${escapeHtml(claim.id)}">Return to Pending</button><button class="button button-success" data-action="handover-claim" data-id="${escapeHtml(claim.id)}">Complete Handover</button>` : ''}`;
    openModal({ title: 'Claim Details', html, footer, size: 'large' });
    hydrateImages($('#modal-root'));
  }

  function openDecisionModal(id, decision) {
    const claim = state.db.claims.find((entry) => entry.id === id);
    if (!claim) return;
    const approve = decision === 'approved';
    const html = `<form id="claim-decision-form" data-id="${escapeHtml(id)}" data-decision="${decision}"><div class="info-banner ${approve ? '' : 'danger'}">${approve ? 'Approving this claim will reject any other pending claims for the same item.' : 'Rejecting this claim will permanently remove its ID photo. The claim record and notes will remain.'}</div><div class="field"><label for="decision-notes">Staff Notes <span class="required">*</span></label><textarea id="decision-notes" name="notes" maxlength="2000" placeholder="Record the verification reason" required>${escapeHtml(claim.staffNotes || '')}</textarea></div><div class="form-actions"><button type="button" class="button button-secondary" data-close-modal>Cancel</button><button type="submit" class="button ${approve ? 'button-primary' : 'button-danger'}">${approve ? 'Approve Claim' : 'Reject Claim'}</button></div></form>`;
    openModal({ title: approve ? 'Approve Claim' : 'Reject Claim', html, size: 'small' });
  }

  function openHandoverModal(id) {
    const html = `<form id="handover-form" data-id="${escapeHtml(id)}"><div class="info-banner">Complete this only after physically handing the item to the verified claimant. The item and any linked match will be marked Returned.</div><div class="field"><label for="handover-staff">Staff Name <span class="required">*</span></label><input id="handover-staff" name="staffName" maxlength="120" required></div><div class="field"><label for="handover-notes">Handover Notes</label><textarea id="handover-notes" name="notes" maxlength="2000" placeholder="Optional handover details"></textarea></div><div class="form-actions"><button type="button" class="button button-secondary" data-close-modal>Cancel</button><button type="submit" class="button button-success">Confirm Handover</button></div></form>`;
    openModal({ title: 'Complete Verified Handover', html, size: 'small' });
  }

  function renderArchive() {
    const items = state.db.items.filter((item) => item.status === 'archived').sort((a, b) => new Date(b.archivedAt) - new Date(a.archivedAt));
    return `<div class="info-banner">Open items are archived automatically after 30 days when they have no pending claim or confirmed match. Archiving never deletes the record.</div>${items.length ? `<div class="table-wrap"><table><thead><tr><th>Item</th><th>Type</th><th>Category</th><th>Location</th><th>Archived</th><th></th></tr></thead><tbody>${items.map((item) => `<tr><td><div class="table-title">${escapeHtml(item.title)}</div><div class="table-sub mono">${escapeHtml(item.id)}</div></td><td>${typeBadge(item.type)}</td><td>${escapeHtml(categoryName(item.categoryId))}</td><td>${escapeHtml(locationName(item.locationId))}</td><td class="nowrap">${formatDate(item.archivedAt)}</td><td><div class="table-actions"><button class="button button-secondary button-small" data-action="view-item" data-id="${escapeHtml(item.id)}">View</button><button class="button button-primary button-small" data-action="restore-item" data-id="${escapeHtml(item.id)}">Restore</button></div></td></tr>`).join('')}</tbody></table></div>` : `<div class="panel">${emptyState('Archive is empty', 'Items older than 30 days will appear here when they become eligible.')}</div>`}`;
  }

  function getReportRange() {
    if (state.report.preset === 'all') return { from: null, to: null, label: 'All time' };
    if (state.report.preset === 'custom') return { from: state.report.from, to: state.report.to, label: `${state.report.from} to ${state.report.to}` };
    const today = todayInput();
    if (state.report.preset === 'today') return { from: today, to: today, label: 'Today' };
    if (state.report.preset === 'last30') {
      const date = new Date();
      date.setDate(date.getDate() - 29);
      const from = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      return { from, to: today, label: 'Last 30 days' };
    }
    return { from: state.report.from || today.slice(0, 8) + '01', to: today, label: 'This month' };
  }

  function getReportData() {
    const range = getReportRange();
    const inRange = (value) => {
      if (!range.from && !range.to) return true;
      const date = String(value || '').slice(0, 10);
      return (!range.from || date >= range.from) && (!range.to || date <= range.to);
    };
    const items = state.db.items.filter((item) => inRange(item.createdAt)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const claims = state.db.claims.filter((claim) => inRange(claim.createdAt)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const requests = state.db.requests.filter((request) => inRange(request.createdAt)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return {
      range,
      items,
      claims,
      requests,
      summary: {
        lost: items.filter((item) => item.type === 'lost').length,
        found: items.filter((item) => item.type === 'found').length,
        returned: items.filter((item) => item.status === 'returned').length,
        pending: claims.filter((claim) => claim.status === 'pending').length,
        pendingRequests: requests.filter((request) => request.status === 'pending').length,
        archived: items.filter((item) => item.status === 'archived').length
      }
    };
  }

  function renderReports() {
    const report = getReportData();
    return `
      <div class="toolbar">
        <div class="field"><label for="report-preset">Period</label><select id="report-preset" data-filter="report-preset">${selectOptions([['today', 'Today'], ['month', 'This Month'], ['last30', 'Last 30 Days'], ['custom', 'Custom Range'], ['all', 'All Time']], state.report.preset)}</select></div>
        <div class="field"><label for="report-from">From</label><input id="report-from" data-filter="report-from" type="date" value="${escapeHtml(report.range.from || '')}" ${state.report.preset !== 'custom' ? 'disabled' : ''}></div>
        <div class="field"><label for="report-to">To</label><input id="report-to" data-filter="report-to" type="date" value="${escapeHtml(report.range.to || '')}" ${state.report.preset !== 'custom' ? 'disabled' : ''}></div>
        <div class="spacer"></div>
        <button class="button button-secondary" data-action="report-print">Print</button>
        <button class="button button-secondary" data-action="report-json">Export JSON</button>
        <button class="button button-primary" data-action="report-pdf">Save PDF</button>
      </div>
      <div class="report-summary">${reportMetric('Lost', report.summary.lost)}${reportMetric('Found', report.summary.found)}${reportMetric('Returned', report.summary.returned)}${reportMetric('Pending Claims', report.summary.pending)}${reportMetric('Archived', report.summary.archived)}</div>
      <div class="panel"><div class="panel-header"><h2>Item Report</h2><span class="count-pill">${report.items.length} records</span></div><div class="panel-body flush">${report.items.length ? `<div class="table-wrap" style="border:0;border-radius:0"><table><thead><tr><th>Item</th><th>Type</th><th>Category</th><th>Location</th><th>Status</th><th>Created</th></tr></thead><tbody>${report.items.map((item) => `<tr><td><div class="table-title">${escapeHtml(item.title)}</div><div class="table-sub mono">${escapeHtml(item.id)}</div></td><td>${typeBadge(item.type)}</td><td>${escapeHtml(categoryName(item.categoryId))}</td><td>${escapeHtml(locationName(item.locationId))}</td><td>${statusBadge(item.status)}</td><td class="nowrap">${formatDate(item.createdAt)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No records in this period', 'Choose another reporting period.')}</div></div>
      <div class="panel" style="margin-top:16px"><div class="panel-header"><h2>Claim Report</h2><span class="count-pill">${report.claims.length} records</span></div><div class="panel-body flush">${report.claims.length ? `<div class="table-wrap" style="border:0;border-radius:0"><table><thead><tr><th>Claim</th><th>Item</th><th>Claimant</th><th>Status</th><th>Handover</th></tr></thead><tbody>${report.claims.map((claim) => `<tr><td class="mono">${escapeHtml(claim.id)}</td><td>${escapeHtml(findItem(claim.itemId)?.title || 'Unknown item')}</td><td>${escapeHtml(claim.claimantName)}</td><td>${statusBadge(claim.status)}</td><td>${claim.handedOverAt ? formatDate(claim.handedOverAt) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="panel-body"><p class="muted small" style="margin:0">No claims in this period.</p></div>'}</div></div>`;
  }

  function reportMetric(label, value) {
    return `<div class="report-metric"><span>${label}</span><strong>${value}</strong></div>`;
  }

  function printReportHtml(report) {
    return `<h1>BAUST Lost &amp; Found</h1><div class="print-meta">Report period: ${escapeHtml(report.range.label)} · Generated: ${escapeHtml(formatDate(new Date(), true))}</div><div class="print-summary">Lost: ${report.summary.lost} · Found: ${report.summary.found} · Returned: ${report.summary.returned} · Pending Claims: ${report.summary.pending} · Archived: ${report.summary.archived}</div><h2>Items</h2><table><thead><tr><th>Number</th><th>Item</th><th>Type</th><th>Category</th><th>Location</th><th>Status</th><th>Created</th></tr></thead><tbody>${report.items.map((item) => `<tr><td>${escapeHtml(item.id)}</td><td>${escapeHtml(item.title)}</td><td>${escapeHtml(item.type)}</td><td>${escapeHtml(categoryName(item.categoryId))}</td><td>${escapeHtml(locationName(item.locationId))}</td><td>${escapeHtml(statusBadge(item.status).replace(/<[^>]+>/g, ''))}</td><td>${formatDate(item.createdAt)}</td></tr>`).join('')}</tbody></table><h2 style="margin-top:18px">Claims</h2><table><thead><tr><th>Claim</th><th>Item</th><th>Claimant</th><th>Status</th><th>Handover</th></tr></thead><tbody>${report.claims.map((claim) => `<tr><td>${escapeHtml(claim.id)}</td><td>${escapeHtml(findItem(claim.itemId)?.title || '')}</td><td>${escapeHtml(claim.claimantName)}</td><td>${escapeHtml(statusBadge(claim.status).replace(/<[^>]+>/g, ''))}</td><td>${claim.handedOverAt ? formatDate(claim.handedOverAt) : '—'}</td></tr>`).join('')}</tbody></table>`;
  }

  async function savePdfReport() {
    const report = getReportData();
    const button = $('[data-action="report-pdf"]');
    setBusy(button, true, 'Preparing PDF…');
    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      doc.setFontSize(18);
      doc.text('BAUST Lost & Found', 14, 16);
      doc.setFontSize(10);
      doc.setTextColor(90);
      doc.text(`Period: ${report.range.label}`, 14, 23);
      doc.text(`Generated: ${formatDate(new Date(), true)}`, 14, 28);
      doc.setTextColor(0);
      doc.setFontSize(11);
      doc.text(`Lost: ${report.summary.lost}    Found: ${report.summary.found}    Returned: ${report.summary.returned}    Pending Claims: ${report.summary.pending}    Archived: ${report.summary.archived}`, 14, 36);
      doc.autoTable({
        startY: 42,
        head: [['Number', 'Item', 'Type', 'Category', 'Location', 'Status', 'Created']],
        body: report.items.map((item) => [item.id, item.title, item.type, categoryName(item.categoryId), locationName(item.locationId), statusBadge(item.status).replace(/<[^>]+>/g, ''), formatDate(item.createdAt)]),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [37, 99, 235] },
        columnStyles: { 1: { cellWidth: 55 }, 4: { cellWidth: 38 } }
      });
      const afterItems = doc.lastAutoTable.finalY + 10;
      doc.setFontSize(13);
      doc.text('Claims', 14, afterItems);
      doc.autoTable({
        startY: afterItems + 5,
        head: [['Claim', 'Item', 'Claimant', 'Status', 'Handover']],
        body: report.claims.map((claim) => [claim.id, findItem(claim.itemId)?.title || '', claim.claimantName, statusBadge(claim.status).replace(/<[^>]+>/g, ''), claim.handedOverAt ? formatDate(claim.handedOverAt) : '—']),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [37, 99, 235] }
      });
      const result = await API.exports.pdf(doc.output('datauristring'));
      if (!result.canceled) showToast('PDF report saved.');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function exportJsonReport() {
    const report = getReportData();
    const payload = {
      application: 'BAUST Lost & Found',
      exportedAt: new Date().toISOString(),
      period: report.range,
      summary: report.summary,
      items: report.items,
      claims: report.claims.map(({ idPhotoPath, ...claim }) => ({ ...claim, idPhotoRetained: Boolean(idPhotoPath) })),
      requests: report.requests
    };
    try {
      const result = await API.exports.json(payload);
      if (!result.canceled) showToast('JSON records exported.');
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  function renderSettings() {
    return `<div class="tabs">${settingsTab('categories', 'Categories')}${settingsTab('locations', 'Locations')}${settingsTab('backup', 'Backup & Data')}${settingsTab('security', 'Security')}</div><div id="settings-content">${renderSettingsTab()}</div>`;
  }

  function settingsTab(tab, label) {
    return `<button class="tab-button ${state.settingsTab === tab ? 'active' : ''}" data-action="settings-tab" data-tab="${tab}">${label}</button>`;
  }

  function renderSettingsTab() {
    if (state.settingsTab === 'locations') return renderLocationsSettings();
    if (state.settingsTab === 'backup') return renderBackupSettings();
    if (state.settingsTab === 'security') return renderSecuritySettings();
    return renderCategorySettings();
  }

  function renderCategorySettings() {
    return `<div class="settings-grid"><div class="panel"><div class="panel-header"><h2>Add Category</h2></div><div class="panel-body"><form id="category-form"><div class="field"><label for="category-name">Category Name</label><input id="category-name" name="name" maxlength="80" required></div><button class="button button-primary" type="submit">Add Category</button></form></div></div><div class="panel"><div class="panel-header"><h2>Categories</h2><span class="count-pill">${state.db.categories.length}</span></div><div class="panel-body flush"><div class="table-wrap" style="border:0;border-radius:0"><table><thead><tr><th>Name</th><th></th></tr></thead><tbody>${state.db.categories.map((category) => `<tr><td>${escapeHtml(category.name)}</td><td><div class="table-actions"><button class="button button-ghost button-small" data-action="edit-category" data-id="${escapeHtml(category.id)}" data-name="${escapeHtml(category.name)}">Edit</button><button class="button button-ghost button-small text-danger" data-action="delete-category" data-id="${escapeHtml(category.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div></div></div></div>`;
  }

  function renderLocationsSettings() {
    return `<div class="settings-grid"><div class="panel"><div class="panel-header"><h2>Add Location</h2></div><div class="panel-body"><form id="location-form"><div class="field"><label for="location-name">Location Name</label><input id="location-name" name="name" maxlength="100" required></div><button class="button button-primary" type="submit">Add Location</button></form></div></div><div class="panel"><div class="panel-header"><h2>Campus Locations</h2><span class="count-pill">${state.db.locations.length}</span></div><div class="panel-body flush"><div class="table-wrap" style="border:0;border-radius:0"><table><thead><tr><th>Name</th><th></th></tr></thead><tbody>${state.db.locations.map((location) => `<tr><td>${escapeHtml(location.name)}</td><td><div class="table-actions"><button class="button button-ghost button-small" data-action="edit-location" data-id="${escapeHtml(location.id)}" data-name="${escapeHtml(location.name)}">Edit</button><button class="button button-ghost button-small text-danger" data-action="delete-location" data-id="${escapeHtml(location.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div></div></div></div>`;
  }

  function renderBackupSettings() {
    const hasDemo = state.db.items.some((item) => item.isDemo);
    return `<div class="settings-grid"><div class="stack"><div class="panel"><div class="panel-header"><h2>Backup &amp; Restore</h2></div><div class="panel-body stack"><div class="info-banner">Automatic backups run daily. Seven recent automatic backups are retained; manual backups are kept until you remove them.</div><div class="flex-wrap"><button class="button button-primary" data-action="backup-create">Create Manual Backup</button><button class="button button-secondary" data-action="backup-open">Open Backup Folder</button><button class="button button-secondary" data-action="backup-choose">Restore External Backup</button></div><div id="backup-list" class="backup-list"><p class="muted small">Loading backups…</p></div></div></div><div class="panel"><div class="panel-header"><h2>Storage Information</h2></div><div class="panel-body stack"><div><div class="detail-label">Live Data Folder</div><div class="storage-path">${escapeHtml(state.appInfo?.dataPath || '')}</div></div><div><div class="detail-label">Backup Folder</div><div class="storage-path">${escapeHtml(state.appInfo?.backupsPath || '')}</div></div><div class="detail-grid"><div class="detail-item"><div class="detail-label">Items</div><div class="detail-value">${state.db.items.length}</div></div><div class="detail-item"><div class="detail-label">Claims</div><div class="detail-value">${state.db.claims.length}</div></div><div class="detail-item"><div class="detail-label">Auto-archive</div><div class="detail-value">${state.db.settings.archiveAfterDays} days</div></div><div class="detail-item"><div class="detail-label">Reminder</div><div class="detail-value">${state.db.settings.reminderDaysBeforeArchive} days before</div></div></div></div></div></div><div class="stack"><div class="panel"><div class="panel-header"><h2>Demo Data</h2></div><div class="panel-body stack"><p class="muted small">Load clearly marked sample records for practice or presentation. Removing demo data does not remove your real records.</p><div class="flex-wrap">${hasDemo ? '<button class="button button-danger" data-action="demo-remove">Remove Demo Data</button>' : '<button class="button button-secondary" data-action="demo-load">Load Demo Data</button>'}</div></div></div><div class="panel"><div class="panel-header"><h2>Danger Zone</h2></div><div class="panel-body stack"><p class="muted small">Reset removes all items, claims, photos, categories, and locations after creating a safety backup. Your PIN is kept.</p><button class="button button-danger" data-action="reset-data">Reset All Application Data</button></div></div></div></div>`;
  }

  function renderSecuritySettings() {
    return `<div class="settings-grid"><div class="panel"><div class="panel-header"><h2>Change Administrator PIN</h2></div><div class="panel-body"><form id="change-pin-form"><div class="field"><label for="current-pin">Current PIN</label><input id="current-pin" name="currentPin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required></div><div class="field"><label for="new-pin">New PIN</label><input id="new-pin" name="newPin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required></div><div class="field"><label for="confirm-new-pin">Confirm New PIN</label><input id="confirm-new-pin" name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required></div><button class="button button-primary" type="submit">Change PIN</button></form></div></div><div class="panel"><div class="panel-header"><h2>Local Security Notes</h2></div><div class="panel-body stack"><div class="info-banner warning">The PIN protects the application interface. It is not full-disk encryption, so physical access to the computer can still expose local files.</div><ul class="muted small"><li>The PIN is stored as a salted hash, not plain text.</li><li>The application requires the PIN each time it starts.</li><li>Use the Lock Application button before leaving the desk.</li><li>Keep Windows user accounts and device access secure.</li></ul></div></div></div>`;
  }

  async function loadBackupsIntoUi() {
    const root = $('#backup-list');
    if (!root) return;
    try {
      state.backups = await API.backup.list();
      root.innerHTML = state.backups.length ? state.backups.map((backup) => `<div class="backup-row"><div class="spacer"><div class="table-title">${formatDate(backup.createdAt, true)}</div><div class="table-sub">${backup.type === 'auto' ? 'Automatic' : 'Manual'} backup</div></div><button class="button button-secondary button-small" data-action="backup-restore" data-path="${escapeHtml(backup.path)}">Restore</button></div>`).join('') : '<p class="muted small" style="margin:0">No backups found.</p>';
    } catch (error) {
      root.innerHTML = `<p class="text-danger small">${escapeHtml(error.message)}</p>`;
    }
  }

  function openNameEditor(kind, id, name) {
    const html = `<form id="name-editor-form" data-kind="${kind}" data-id="${escapeHtml(id)}"><div class="field"><label for="name-editor-input">Name</label><input id="name-editor-input" name="name" maxlength="${kind === 'category' ? '80' : '100'}" value="${escapeHtml(name)}" required></div><div class="form-actions"><button type="button" class="button button-secondary" data-close-modal>Cancel</button><button type="submit" class="button button-primary">Save</button></div></form>`;
    openModal({ title: `Edit ${kind === 'category' ? 'Category' : 'Location'}`, html, size: 'small' });
  }

  function openResetModal() {
    const html = `<form id="reset-form"><div class="info-banner danger">This permanently replaces current application data after creating a safety backup. Type <strong>RESET</strong> to continue.</div><div class="field"><label for="reset-pin">Administrator PIN</label><input id="reset-pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required></div><div class="field"><label for="reset-confirm">Confirmation Text</label><input id="reset-confirm" name="confirmation" autocomplete="off" required></div><div class="form-actions"><button type="button" class="button button-secondary" data-close-modal>Cancel</button><button type="submit" class="button button-danger">Reset All Data</button></div></form>`;
    openModal({ title: 'Reset All Application Data', html, size: 'small' });
  }

  async function restoreBackup(backupPath) {
    const approved = await confirmDialog({ title: 'Restore Backup', message: 'Restoring replaces all current records and photos. A safety backup of the current data will be created first. Continue?', confirmText: 'Restore Backup' });
    if (!approved) return;
    try {
      await API.backup.restore(backupPath);
      state.db = await API.db.state();
      state.settingsTab = 'backup';
      render();
      showToast('Backup restored successfully.');
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  document.addEventListener('click', async (event) => {
    if (event.target.classList.contains('modal-backdrop') || event.target.closest('button[data-close-modal]')) {
      closeModal();
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    try {
      if (action === 'navigate') {
        state.view = button.dataset.view;
        closeModal();
        render();
      } else if (action === 'lock') {
        await API.auth.lock();
        state.unlocked = false;
        state.guest = false;
        state.guestConfirmation = null;
        state.authMode = 'login';
        closeModal();
        render();
      } else if (action === 'guest-enter') {
        await enterGuest();
      } else if (action === 'guest-exit') {
        await exitGuest();
      } else if (action === 'add-item') {
        openItemForm(button.dataset.type || 'found');
      } else if (action === 'edit-item') {
        openItemForm('found', findItem(button.dataset.id));
      } else if (action === 'view-item') {
        await openItemDetails(button.dataset.id);
      } else if (action === 'view-request') {
        await openRequestDetails(button.dataset.id);
      } else if (action === 'review-request') {
        const approved = button.dataset.decision === 'approved';
        const confirmed = await confirmDialog({
          title: approved ? 'Approve Guest Request' : 'Reject Guest Request',
          message: approved ? 'Approve this request and add it to active item records?' : 'Reject this request? The request history will remain available for review.',
          confirmText: approved ? 'Approve & Add Item' : 'Reject Request',
          danger: !approved
        });
        if (!confirmed) return;
        await API.requests.review(button.dataset.id, button.dataset.decision, approved ? 'Approved by administrator.' : 'Rejected by administrator.');
        await refresh(true);
        showToast(approved ? 'Request approved and item added.' : 'Request rejected.');
      } else if (action === 'remove-item-photo') {
        state.itemDraft.splice(Number(button.dataset.index), 1);
        renderItemPhotoPreviews();
      } else if (action === 'link-match') {
        await API.matches.link(state.matchLostId, state.matchFoundId);
        state.matchLostId = '';
        state.matchFoundId = '';
        await refresh();
        showToast('Items linked as a matched pair.');
      } else if (action === 'unlink-match') {
        await API.matches.unlink(button.dataset.id);
        await refresh();
        showToast('Match link removed.');
      } else if (action === 'new-claim') {
        openClaimForm(null, button.dataset.itemId || '');
      } else if (action === 'view-claim') {
        await openClaimDetails(button.dataset.id);
      } else if (action === 'edit-claim') {
        openClaimForm(state.db.claims.find((claim) => claim.id === button.dataset.id));
      } else if (action === 'decide-claim') {
        openDecisionModal(button.dataset.id, button.dataset.decision);
      } else if (action === 'return-claim-pending') {
        const approved = await confirmDialog({ title: 'Return to Pending', message: 'Return this approved claim to pending review?', confirmText: 'Return to Pending' });
        if (!approved) return;
        await API.claims.decide(button.dataset.id, 'pending', 'Returned to pending by staff.');
        await refresh(true);
        showToast('Claim returned to pending.');
      } else if (action === 'handover-claim') {
        openHandoverModal(button.dataset.id);
      } else if (action === 'remove-claim-photo') {
        state.claimPhotoDataUrl = '';
        renderClaimPhotoPreview();
      } else if (action === 'restore-item') {
        await API.items.restore(button.dataset.id);
        await refresh(true);
        showToast('Item restored to active records.');
      } else if (action === 'delete-item') {
        const approved = await confirmDialog({ title: 'Delete Archived Item', message: 'This permanently deletes the archived item, its photos, and all related claims. This cannot be undone.', confirmText: 'Delete Permanently', danger: true });
        if (!approved) return;
        await API.items.remove(button.dataset.id);
        await refresh(true);
        showToast('Archived item deleted.');
      } else if (action === 'report-print') {
        $('#print-report').innerHTML = printReportHtml(getReportData());
        setTimeout(() => window.print(), 50);
      } else if (action === 'report-pdf') {
        await savePdfReport();
      } else if (action === 'report-json') {
        await exportJsonReport();
      } else if (action === 'settings-tab') {
        state.settingsTab = button.dataset.tab;
        $('#settings-content').innerHTML = renderSettingsTab();
        $$('.tab-button').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === state.settingsTab));
        if (state.settingsTab === 'backup') loadBackupsIntoUi();
      } else if (action === 'edit-category') {
        openNameEditor('category', button.dataset.id, button.dataset.name);
      } else if (action === 'edit-location') {
        openNameEditor('location', button.dataset.id, button.dataset.name);
      } else if (action === 'delete-category' || action === 'delete-location') {
        const category = action === 'delete-category';
        const approved = await confirmDialog({ title: `Delete ${category ? 'Category' : 'Location'}`, message: 'This is only possible when no item uses it. Continue?', confirmText: 'Delete', danger: true });
        if (!approved) return;
        if (category) await API.categories.remove(button.dataset.id);
        else await API.locations.remove(button.dataset.id);
        await refresh();
        showToast(`${category ? 'Category' : 'Location'} deleted.`);
      } else if (action === 'backup-create') {
        setBusy(button, true, 'Creating…');
        await API.backup.create('manual');
        setBusy(button, false);
        await loadBackupsIntoUi();
        showToast('Manual backup created.');
      } else if (action === 'backup-open') {
        await API.backup.openFolder();
      } else if (action === 'backup-restore') {
        await restoreBackup(button.dataset.path);
      } else if (action === 'backup-choose') {
        const folder = await API.backup.chooseFolder();
        if (folder) await restoreBackup(folder);
      } else if (action === 'demo-load') {
        setBusy(button, true, 'Loading…');
        await API.data.loadDemo();
        setBusy(button, false);
        await refresh();
        showToast('Demo data loaded.');
      } else if (action === 'demo-remove') {
        const approved = await confirmDialog({ title: 'Remove Demo Data', message: 'Remove all sample items and claims? Real records will not be affected.', confirmText: 'Remove Demo Data' });
        if (!approved) return;
        await API.data.removeDemo();
        await refresh();
        showToast('Demo data removed.');
      } else if (action === 'reset-data') {
        openResetModal();
      }
    } catch (error) {
      if (button.dataset.originalText) setBusy(button, false);
      showToast(error.message, 'error');
    }
  });

  document.addEventListener('input', (event) => {
    const filter = event.target.dataset.filter;
    if (filter === 'item-search') {
      state.itemFilters.search = event.target.value;
      $('#items-results').innerHTML = itemsTableHtml();
    } else if (filter === 'claim-search') {
      state.claimFilters.search = event.target.value;
      $('#claims-results').innerHTML = claimsTableHtml();
    }
  });

  document.addEventListener('change', async (event) => {
    const filter = event.target.dataset.filter;
    if (filter === 'item-type' || filter === 'item-status' || filter === 'item-category' || filter === 'item-location') {
      const key = filter.replace('item-', '');
      state.itemFilters[key] = event.target.value;
      $('#items-results').innerHTML = itemsTableHtml();
      return;
    }
    if (filter === 'claim-status') {
      state.claimFilters.status = event.target.value;
      $('#claims-results').innerHTML = claimsTableHtml();
      return;
    }
    if (filter === 'report-preset') {
      state.report.preset = event.target.value;
      if (state.report.preset === 'month') state.report.from = todayInput().slice(0, 8) + '01';
      $('#view-content').innerHTML = renderReports();
      return;
    }
    if (filter === 'report-from' || filter === 'report-to') {
      state.report[filter === 'report-from' ? 'from' : 'to'] = event.target.value;
      $('#view-content').innerHTML = renderReports();
      return;
    }
    if (event.target.id === 'match-lost' || event.target.id === 'match-found') {
      if (event.target.id === 'match-lost') state.matchLostId = event.target.value;
      else state.matchFoundId = event.target.value;
      $('#view-content').innerHTML = renderMatching();
      hydrateImages($('#view-content'));
      return;
    }
    if (event.target.id === 'item-photo-input') {
      const files = Array.from(event.target.files || []);
      const remaining = 3 - state.itemDraft.length;
      if (files.length > remaining) showToast(`You can add only ${remaining} more photo(s).`, 'error');
      try {
        for (const file of files.slice(0, remaining)) state.itemDraft.push({ dataUrl: await compressImage(file) });
        renderItemPhotoPreviews();
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        event.target.value = '';
      }
      return;
    }
    if (event.target.id === 'claim-photo-input') {
      const file = event.target.files[0];
      if (!file) return;
      try {
        state.claimPhotoDataUrl = await compressImage(file, 1400, 0.8);
        renderClaimPhotoPreview();
      } catch (error) {
        showToast(error.message, 'error');
      } finally {
        event.target.value = '';
      }
    }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    try {
      if (form.id === 'auth-form') {
        const pin = new FormData(form).get('pin');
        setBusy(submit, true, 'Please wait…');
        if (form.dataset.mode === 'setup') {
          const confirmPin = new FormData(form).get('confirmPin');
          if (pin !== confirmPin) throw new Error('PIN confirmation does not match.');
          await API.auth.setup(pin);
        } else {
          const valid = await API.auth.verify(pin);
          if (!valid) throw new Error('Incorrect PIN. Please try again.');
        }
        setBusy(submit, false);
        await enterApp();
      } else if (form.id === 'guest-item-form') {
        const payload = Object.fromEntries(new FormData(form).entries());
        payload.photos = state.itemDraft.map((photo) => photo.dataUrl ? { dataUrl: photo.dataUrl } : { path: photo.path });
        setBusy(submit, true, 'Submitting…');
        const request = await API.requests.save(payload);
        setBusy(submit, false);
        state.db.requests.unshift(request);
        state.guestConfirmation = { id: request.id, type: request.type };
        closeModal();
        render();
        showToast('Request submitted for administrator review.');
      } else if (form.id === 'item-form') {
        const data = new FormData(form);
        const payload = Object.fromEntries(data.entries());
        payload.id = form.dataset.id || undefined;
        payload.photos = state.itemDraft.map((photo) => photo.dataUrl ? { dataUrl: photo.dataUrl } : { path: photo.path });
        setBusy(submit, true, 'Saving…');
        await API.items.save(payload);
        setBusy(submit, false);
        await refresh(true);
        showToast(form.dataset.id ? 'Item updated.' : 'Item added successfully.');
      } else if (form.id === 'claim-form') {
        const data = new FormData(form);
        const payload = Object.fromEntries(data.entries());
        payload.id = form.dataset.id || undefined;
        payload.idPhotoDataUrl = state.claimPhotoDataUrl || undefined;
        if (!payload.id && !payload.idPhotoDataUrl) throw new Error('A claimant ID photo is required.');
        setBusy(submit, true, 'Saving…');
        await API.claims.save(payload);
        setBusy(submit, false);
        await refresh(true);
        showToast(form.dataset.id ? 'Claim updated.' : 'Claim created.');
      } else if (form.id === 'claim-decision-form') {
        const notes = new FormData(form).get('notes');
        setBusy(submit, true, 'Saving…');
        await API.claims.decide(form.dataset.id, form.dataset.decision, notes);
        setBusy(submit, false);
        await refresh(true);
        showToast(form.dataset.decision === 'approved' ? 'Claim approved.' : 'Claim rejected and ID photo removed.');
      } else if (form.id === 'handover-form') {
        const data = new FormData(form);
        setBusy(submit, true, 'Completing…');
        await API.claims.handover(form.dataset.id, data.get('staffName'), data.get('notes'));
        setBusy(submit, false);
        await refresh(true);
        showToast('Verified handover completed.');
      } else if (form.id === 'category-form' || form.id === 'location-form') {
        const name = new FormData(form).get('name');
        setBusy(submit, true, 'Saving…');
        if (form.id === 'category-form') await API.categories.save({ name });
        else await API.locations.save({ name });
        setBusy(submit, false);
        await refresh();
        showToast('Saved successfully.');
      } else if (form.id === 'name-editor-form') {
        const name = new FormData(form).get('name');
        setBusy(submit, true, 'Saving…');
        if (form.dataset.kind === 'category') await API.categories.save({ id: form.dataset.id, name });
        else await API.locations.save({ id: form.dataset.id, name });
        setBusy(submit, false);
        await refresh(true);
        showToast('Name updated.');
      } else if (form.id === 'change-pin-form') {
        const data = new FormData(form);
        if (data.get('newPin') !== data.get('confirmPin')) throw new Error('New PIN confirmation does not match.');
        setBusy(submit, true, 'Changing…');
        await API.auth.changePin(data.get('currentPin'), data.get('newPin'));
        setBusy(submit, false);
        form.reset();
        showToast('Administrator PIN changed.');
      } else if (form.id === 'reset-form') {
        const data = new FormData(form);
        if (data.get('confirmation') !== 'RESET') throw new Error('Type RESET exactly to confirm.');
        setBusy(submit, true, 'Resetting…');
        await API.data.reset(data.get('pin'));
        setBusy(submit, false);
        await refresh(true);
        showToast('Application data reset. A safety backup was created.');
      }
    } catch (error) {
      setBusy(submit, false);
      if (form.id === 'auth-form') $('#auth-error').textContent = error.message;
      else showToast(error.message, 'error');
    }
  });
})();
