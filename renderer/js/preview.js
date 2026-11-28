(function () {
  if (window.lostFound || !['127.0.0.1', 'localhost'].includes(location.hostname)) return;

  const key = 'baust-lost-found-preview';
  const now = new Date().toISOString();
  const defaults = {
    schemaVersion: 1,
    settings: { archiveAfterDays: 30, reminderDaysBeforeArchive: 7, lastAutoBackupDate: null },
    categories: [
      { id: 'electronics', name: 'Electronics' }, { id: 'id-cards', name: 'ID Cards' },
      { id: 'wallets', name: 'Wallets & Money' }, { id: 'bags', name: 'Bags & Backpacks' },
      { id: 'books-notes', name: 'Books & Notes' }, { id: 'keys', name: 'Keys' },
      { id: 'clothing', name: 'Clothing' }, { id: 'accessories', name: 'Accessories' },
      { id: 'documents', name: 'Documents' }, { id: 'other', name: 'Other' }
    ],
    locations: [
      { id: 'academic-building', name: 'Academic Building' }, { id: 'central-library', name: 'Central Library' },
      { id: 'cafeteria', name: 'Cafeteria' }, { id: 'auditorium', name: 'Auditorium' },
      { id: 'sports-ground', name: 'Sports Ground' }, { id: 'campus-gate', name: 'Campus Gate' },
      { id: 'bus-area', name: 'Bus Area' }, { id: 'other', name: 'Other' }
    ],
    counters: { item: 4, claim: 2, request: 0 },
    items: [
      { id: 'LF-2026-0001', type: 'found', title: 'Black leather wallet', categoryId: 'wallets', locationId: 'cafeteria', locationNote: 'Near the counter', eventDate: '2026-11-27', description: 'Black bi-fold wallet with a silver zip.', reporterName: 'Rafiq Hasan', reporterPhone: '01700000001', reporterEmail: '', photos: [], status: 'open', matchedItemId: null, isDemo: false, createdAt: now, updatedAt: now, archivedAt: null, returnedAt: null },
      { id: 'LF-2026-0002', type: 'lost', title: 'Blue water bottle', categoryId: 'accessories', locationId: 'central-library', locationNote: 'Reading room', eventDate: '2026-11-26', description: 'Blue insulated bottle with a white sticker.', reporterName: 'Nusrat Jahan', reporterPhone: '01700000002', reporterEmail: '', photos: [], status: 'open', matchedItemId: null, isDemo: false, createdAt: now, updatedAt: now, archivedAt: null, returnedAt: null },
      { id: 'LF-2026-0003', type: 'found', title: 'House keys', categoryId: 'keys', locationId: 'campus-gate', locationNote: 'Main gate', eventDate: '2026-11-20', description: 'Three keys on a blue ring.', reporterName: 'Arif Rahman', reporterPhone: '01700000003', reporterEmail: '', photos: [], status: 'returned', matchedItemId: null, isDemo: false, createdAt: now, updatedAt: now, archivedAt: null, returnedAt: now },
      { id: 'LF-2026-0004', type: 'lost', title: 'Grey backpack', categoryId: 'bags', locationId: 'central-library', locationNote: '', eventDate: '2026-10-01', description: 'Grey backpack with books.', reporterName: 'Sumaiya Akter', reporterPhone: '01700000004', reporterEmail: '', photos: [], status: 'archived', matchedItemId: null, isDemo: false, createdAt: '2026-10-01T10:00:00.000Z', updatedAt: now, archivedAt: now, returnedAt: null }
    ],
    claims: [
      { id: 'CL-2026-0001', itemId: 'LF-2026-0001', claimantName: 'Demo Claimant', phone: '01700000008', email: '', proofAnswers: 'Silver zip and three cards inside.', staffNotes: 'Waiting for verification.', idPhotoPath: 'claims/CL-2026-0001/demo.jpg', status: 'pending', isDemo: false, createdAt: now, updatedAt: now, decidedAt: null, handedOverAt: null, handoverStaff: '', handoverNotes: '' },
      { id: 'CL-2026-0002', itemId: 'LF-2026-0003', claimantName: 'Returned Owner', phone: '01700000009', email: '', proofAnswers: 'Blue ring and wooden charm.', staffNotes: 'Verified.', idPhotoPath: 'claims/CL-2026-0002/demo.jpg', status: 'handed_over', isDemo: false, createdAt: now, updatedAt: now, decidedAt: now, handedOverAt: now, handoverStaff: 'Demo Staff', handoverNotes: 'Handed over.' }
    ],
    requests: [],
    createdAt: now,
    updatedAt: now
  };

  let db;
  try {
    db = JSON.parse(localStorage.getItem(key)) || defaults;
  } catch {
    db = defaults;
  }

  if (!Array.isArray(db.requests)) db.requests = [];
  if (!Number.isFinite(db.counters.request)) db.counters.request = 0;

  function save() {
    db.updatedAt = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(db));
  }

  function clone() {
    return JSON.parse(JSON.stringify(db));
  }

  function nextItem() {
    db.counters.item += 1;
    return `LF-${new Date().getFullYear()}-${String(db.counters.item).padStart(4, '0')}`;
  }

  function nextClaim() {
    db.counters.claim += 1;
    return `CL-${new Date().getFullYear()}-${String(db.counters.claim).padStart(4, '0')}`;
  }

  function nextRequest() {
    db.counters.request += 1;
    return `RQ-${new Date().getFullYear()}-${String(db.counters.request).padStart(4, '0')}`;
  }

  const pinKey = 'baust-lost-found-preview-pin';
  const previewAccess = { admin: false, guest: false };

  function previewPin() {
    return localStorage.getItem(pinKey) || '1234';
  }

  window.lostFound = {
    auth: {
      status: async () => true,
      setup: async () => {
        previewAccess.admin = true;
        previewAccess.guest = false;
        return { success: true };
      },
      verify: async (pin) => {
        previewAccess.admin = pin === previewPin();
        previewAccess.guest = false;
        return previewAccess.admin;
      },
      lock: async () => {
        previewAccess.admin = false;
        previewAccess.guest = false;
        return { success: true };
      },
      changePin: async (currentPin, newPin) => {
        if (!previewAccess.admin) throw new Error('Administrator PIN access is required.');
        if (currentPin !== previewPin()) throw new Error('Current PIN is incorrect.');
        if (!/^\d{4,6}$/.test(newPin)) throw new Error('PIN must contain 4 to 6 digits.');
        localStorage.setItem(pinKey, newPin);
        return { success: true };
      }
    },
    guest: {
      enter: async () => {
        previewAccess.admin = false;
        previewAccess.guest = true;
        return { success: true };
      },
      exit: async () => {
        previewAccess.admin = false;
        previewAccess.guest = false;
        return { success: true };
      },
      context: async () => {
        if (!previewAccess.guest && !previewAccess.admin) throw new Error('Guest or administrator access is required.');
        return { categories: clone().categories, locations: clone().locations, requests: [] };
      }
    },
    db: {
      state: async () => {
        if (!previewAccess.admin) throw new Error('Administrator PIN access is required.');
        return clone();
      }
    },
    items: {
      save: async (payload) => {
        let item;
        if (payload.id) {
          item = db.items.find((entry) => entry.id === payload.id);
          Object.assign(item, payload, { updatedAt: new Date().toISOString() });
        } else {
          item = {
            ...payload,
            id: nextItem(),
            photos: (payload.photos || []).map((_, index) => ({ path: `items/preview-${index}.jpg` })),
            status: 'open', matchedItemId: null, isDemo: false,
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), archivedAt: null, returnedAt: null
          };
          db.items.unshift(item);
        }
        save();
        return item;
      },
      remove: async (id) => { db.items = db.items.filter((entry) => entry.id !== id); save(); return { success: true }; },
      restore: async (id) => { const item = db.items.find((entry) => entry.id === id); item.status = 'open'; item.archivedAt = null; save(); return item; },
      archiveDue: async () => ({ count: 0 })
    },
    matches: {
      link: async (lostId, foundId) => {
        const lost = db.items.find((entry) => entry.id === lostId);
        const found = db.items.find((entry) => entry.id === foundId);
        lost.matchedItemId = foundId;
        found.matchedItemId = lostId;
        save();
        return { lost, found };
      },
      unlink: async (id) => {
        const item = db.items.find((entry) => entry.id === id);
        const matched = db.items.find((entry) => entry.id === item.matchedItemId);
        item.matchedItemId = null;
        if (matched) matched.matchedItemId = null;
        save();
        return { success: true };
      }
    },
    claims: {
      save: async (payload) => {
        let claim;
        if (payload.id) {
          claim = db.claims.find((entry) => entry.id === payload.id);
          Object.assign(claim, payload, { idPhotoPath: payload.idPhotoDataUrl ? 'claims/preview.jpg' : claim.idPhotoPath, updatedAt: new Date().toISOString() });
        } else {
          claim = {
            ...payload, id: nextClaim(), idPhotoPath: 'claims/preview.jpg', status: 'pending', isDemo: false,
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), decidedAt: null,
            handedOverAt: null, handoverStaff: '', handoverNotes: ''
          };
          db.claims.unshift(claim);
        }
        save();
        return claim;
      },
      decide: async (id, decision, notes) => {
        const claim = db.claims.find((entry) => entry.id === id);
        claim.status = decision;
        claim.staffNotes = notes;
        claim.decidedAt = decision === 'pending' ? null : new Date().toISOString();
        if (decision === 'rejected') claim.idPhotoPath = '';
        const item = db.items.find((entry) => entry.id === claim.itemId);
        item.status = decision === 'approved' ? 'claim_pending' : 'open';
        save();
        return claim;
      },
      handover: async (id, staffName, notes) => {
        const claim = db.claims.find((entry) => entry.id === id);
        Object.assign(claim, { status: 'handed_over', handoverStaff: staffName, handoverNotes: notes, handedOverAt: new Date().toISOString() });
        const item = db.items.find((entry) => entry.id === claim.itemId);
        item.status = 'returned';
        item.returnedAt = new Date().toISOString();
        if (item.matchedItemId) {
          const matched = db.items.find((entry) => entry.id === item.matchedItemId);
          if (matched) {
            matched.status = 'returned';
            matched.returnedAt = item.returnedAt;
          }
        }
        save();
        return claim;
      }
    },
    requests: {
      save: async (payload) => {
        if (!previewAccess.guest && !previewAccess.admin) throw new Error('Guest access is required to submit a request.');
        const request = {
          ...payload,
          id: nextRequest(),
          photos: (payload.photos || []).map((_, index) => ({ path: `requests/preview-${index}.jpg` })),
          status: 'pending',
          reviewNotes: '',
          reviewedAt: null,
          itemId: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        db.requests.unshift(request);
        save();
        return request;
      },
      review: async (id, decision, notes) => {
        const request = db.requests.find((entry) => entry.id === id);
        if (request.status !== 'pending') throw new Error('Only pending requests can be reviewed.');
        let item = null;
        if (decision === 'approved') {
          item = {
            id: nextItem(),
            type: request.type,
            title: request.title,
            categoryId: request.categoryId,
            locationId: request.locationId,
            locationNote: request.locationNote,
            eventDate: request.eventDate,
            description: request.description,
            reporterName: request.reporterName,
            reporterPhone: request.reporterPhone,
            reporterEmail: request.reporterEmail,
            photos: request.photos,
            status: 'open',
            matchedItemId: null,
            isDemo: false,
            source: 'guest_request',
            requestId: request.id,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            archivedAt: null,
            returnedAt: null
          };
          db.items.unshift(item);
          request.itemId = item.id;
          request.photos = [];
        }
        request.status = decision;
        request.reviewNotes = notes || '';
        request.reviewedAt = new Date().toISOString();
        request.updatedAt = request.reviewedAt;
        save();
        return { request, item };
      }
    },
    categories: {
      save: async (payload) => {
        if (payload.id) {
          const category = db.categories.find((entry) => entry.id === payload.id);
          category.name = payload.name;
          save();
          return category;
        }
        const category = { id: `category-${Date.now()}`, name: payload.name };
        db.categories.push(category);
        save();
        return category;
      },
      remove: async (id) => {
        if (db.items.some((item) => item.categoryId === id) || db.requests.some((request) => request.status === 'pending' && request.categoryId === id)) throw new Error('This category is used by one or more items or guest requests.');
        db.categories = db.categories.filter((entry) => entry.id !== id);
        save();
        return { success: true };
      }
    },
    locations: {
      save: async (payload) => {
        if (payload.id) {
          const location = db.locations.find((entry) => entry.id === payload.id);
          location.name = payload.name;
          save();
          return location;
        }
        const location = { id: `location-${Date.now()}`, name: payload.name };
        db.locations.push(location);
        save();
        return location;
      },
      remove: async (id) => {
        if (db.items.some((item) => item.locationId === id) || db.requests.some((request) => request.status === 'pending' && request.locationId === id)) throw new Error('This location is used by one or more items or guest requests.');
        db.locations = db.locations.filter((entry) => entry.id !== id);
        save();
        return { success: true };
      }
    },
    images: { read: async () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' },
    backup: {
      create: async () => {
        const backup = { path: `C:/Preview/Backup/${Date.now()}`, createdAt: new Date().toISOString(), type: 'manual' };
        const history = JSON.parse(localStorage.getItem(`${key}-backups`) || '[]');
        localStorage.setItem(`${key}-backups`, JSON.stringify([backup, ...history]));
        return backup;
      },
      list: async () => JSON.parse(localStorage.getItem(`${key}-backups`) || '[]'),
      restore: async () => ({ success: true }), openFolder: async () => ({ success: true }), chooseFolder: async () => null
    },
    data: {
      reset: async (pin) => {
        if (pin !== previewPin()) throw new Error('PIN is incorrect.');
        db = JSON.parse(JSON.stringify(defaults));
        db.items = [];
        db.claims = [];
        save();
        return { success: true };
      },
      loadDemo: async () => {
        if (db.items.some((item) => item.isDemo)) throw new Error('Demo data is already loaded.');
        const nowIso = new Date().toISOString();
        const demoItems = defaults.items.map((item) => ({
          ...item,
          id: nextItem(),
          isDemo: true,
          createdAt: item.createdAt === now ? nowIso : item.createdAt,
          updatedAt: nowIso
        }));
        const demoClaims = defaults.claims.map((claim) => {
          const itemIndex = defaults.items.findIndex((item) => item.id === claim.itemId);
          return { ...claim, id: nextClaim(), itemId: demoItems[itemIndex].id, isDemo: true, createdAt: nowIso, updatedAt: nowIso };
        });
        db.items.unshift(...demoItems);
        db.claims.unshift(...demoClaims);
        save();
        return { items: demoItems.length, claims: demoClaims.length };
      },
      removeDemo: async () => {
        const demoIds = new Set(db.items.filter((item) => item.isDemo).map((item) => item.id));
        for (const item of db.items) {
          if (demoIds.has(item.matchedItemId)) item.matchedItemId = null;
        }
        db.items = db.items.filter((item) => !item.isDemo);
        db.claims = db.claims.filter((claim) => !demoIds.has(claim.itemId));
        save();
        return { success: true };
      }
    },
    exports: { json: async () => ({ canceled: true }), pdf: async () => ({ canceled: true }) },
    app: { info: async () => ({ version: '1.0.0', dataPath: 'C:/Users/Demo/AppData/Roaming/BAUST Lost & Found/data', backupsPath: 'C:/Users/Demo/AppData/Roaming/BAUST Lost & Found/data/backups', archiveAfterDays: 30, reminderDaysBeforeArchive: 7 }) }
  };
})();
