const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_CATEGORIES = [
  ['electronics', 'Electronics'],
  ['id-cards', 'ID Cards'],
  ['wallets', 'Wallets & Money'],
  ['bags', 'Bags & Backpacks'],
  ['books-notes', 'Books & Notes'],
  ['keys', 'Keys'],
  ['clothing', 'Clothing'],
  ['accessories', 'Accessories'],
  ['documents', 'Documents'],
  ['other', 'Other']
];

const DEFAULT_LOCATIONS = [
  ['academic-building', 'Academic Building'],
  ['central-library', 'Central Library'],
  ['cafeteria', 'Cafeteria'],
  ['auditorium', 'Auditorium'],
  ['sports-ground', 'Sports Ground'],
  ['campus-gate', 'Campus Gate'],
  ['bus-area', 'Bus Area'],
  ['other', 'Other']
];

const DEMO_ID_PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function nowIso() {
  return new Date().toISOString();
}

function daysAgo(days, hour = 10) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

function dateInputDaysAgo(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function createDefaultDb() {
  return {
    schemaVersion: 1,
    settings: {
      archiveAfterDays: 30,
      reminderDaysBeforeArchive: 7,
      lastAutoBackupDate: null
    },
    categories: DEFAULT_CATEGORIES.map(([id, name]) => ({ id, name, createdAt: nowIso() })),
    locations: DEFAULT_LOCATIONS.map(([id, name]) => ({ id, name, createdAt: nowIso() })),
    items: [],
    claims: [],
    requests: [],
    counters: { item: 0, claim: 0, request: 0 },
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
}

function validateDb(db) {
  if (!db || db.schemaVersion !== 1) throw new Error('Unsupported data file version.');
  if (!Array.isArray(db.items) || !Array.isArray(db.claims)) throw new Error('Data file is missing required records.');
  if (!Array.isArray(db.categories) || !Array.isArray(db.locations)) throw new Error('Data file is missing settings lists.');
  if (!Array.isArray(db.requests)) db.requests = [];
  if (!db.counters || !Number.isFinite(db.counters.item) || !Number.isFinite(db.counters.claim)) {
    throw new Error('Data file has invalid record counters.');
  }
  if (!Number.isFinite(db.counters.request)) db.counters.request = 0;
  return db;
}

function cleanText(value, label, maxLength = 500) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${label} is too long.`);
  return text;
}

function optionalText(value, label, maxLength = 500) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw new Error(`${label} is invalid.`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${label} is too long.`);
  return text;
}

function validPhone(value) {
  return /^[+0-9()\-\s]{6,20}$/.test(value);
}

function validEmail(value) {
  return !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function safeFilePart(value) {
  return String(value).replace(/[^a-zA-Z0-9_-]/g, '-');
}

class LostFoundStore {
  constructor(root) {
    this.root = root;
    this.dataPath = path.join(root, 'database.json');
    this.securityPath = path.join(root, 'security.json');
    this.imagesPath = path.join(root, 'images');
    this.backupsPath = path.join(root, 'backups');
    this.db = null;
    this.queue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(this.imagesPath, { recursive: true });
    await fs.mkdir(this.backupsPath, { recursive: true });
    try {
      const raw = await fs.readFile(this.dataPath, 'utf8');
      this.db = validateDb(JSON.parse(raw));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        const corruptPath = `${this.dataPath}.corrupt-${Date.now()}`;
        await fs.rename(this.dataPath, corruptPath).catch(() => {});
        throw new Error(`The data file could not be read. A copy was kept at ${corruptPath}. ${error.message}`);
      }
      this.db = createDefaultDb();
      await this.writeDb();
    }
  }

  enqueue(task) {
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => {});
    return result;
  }

  async writeJsonAtomic(filePath, value) {
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(value, null, 2), 'utf8');
    await fs.rename(tempPath, filePath);
  }

  async writeDb() {
    this.db.updatedAt = nowIso();
    await this.writeJsonAtomic(this.dataPath, this.db);
  }

  async readSecurity() {
    try {
      return JSON.parse(await fs.readFile(this.securityPath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async isPinConfigured() {
    return Boolean(await this.readSecurity());
  }

  async setupPin(pin) {
    if (!/^\d{4,6}$/.test(pin || '')) throw new Error('PIN must contain 4 to 6 digits.');
    return this.enqueue(async () => {
      if (await this.readSecurity()) throw new Error('An administrator PIN is already configured.');
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
      await this.writeJsonAtomic(this.securityPath, { salt, hash, createdAt: nowIso() });
      return { success: true };
    });
  }

  async verifyPin(pin) {
    const security = await this.readSecurity();
    if (!security || !/^\d{4,6}$/.test(pin || '')) return false;
    const expected = Buffer.from(security.hash, 'hex');
    const actual = crypto.scryptSync(pin, security.salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  async changePin(currentPin, newPin) {
    if (!/^\d{4,6}$/.test(newPin || '')) throw new Error('New PIN must contain 4 to 6 digits.');
    if (!(await this.verifyPin(currentPin))) throw new Error('Current PIN is incorrect.');
    return this.enqueue(async () => {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.scryptSync(newPin, salt, 64).toString('hex');
      await this.writeJsonAtomic(this.securityPath, { salt, hash, createdAt: nowIso(), updatedAt: nowIso() });
      return { success: true };
    });
  }

  async getState() {
    await this.queue;
    return this.db;
  }

  nextItemNumber() {
    this.db.counters.item += 1;
    return `LF-${new Date().getFullYear()}-${String(this.db.counters.item).padStart(4, '0')}`;
  }

  nextClaimNumber() {
    this.db.counters.claim += 1;
    return `CL-${new Date().getFullYear()}-${String(this.db.counters.claim).padStart(4, '0')}`;
  }

  nextRequestNumber() {
    this.db.counters.request += 1;
    return `RQ-${new Date().getFullYear()}-${String(this.db.counters.request).padStart(4, '0')}`;
  }

  findItem(id) {
    const item = this.db.items.find((entry) => entry.id === id);
    if (!item) throw new Error('Item not found.');
    return item;
  }

  findClaim(id) {
    const claim = this.db.claims.find((entry) => entry.id === id);
    if (!claim) throw new Error('Claim not found.');
    return claim;
  }

  findRequest(id) {
    const request = this.db.requests.find((entry) => entry.id === id);
    if (!request) throw new Error('Request not found.');
    return request;
  }

  resolveImage(relativePath) {
    if (typeof relativePath !== 'string' || !relativePath) throw new Error('Invalid image path.');
    const resolved = path.resolve(this.imagesPath, relativePath);
    if (!resolved.startsWith(`${path.resolve(this.imagesPath)}${path.sep}`)) throw new Error('Invalid image path.');
    return resolved;
  }

  async imageToDataUrl(relativePath) {
    const resolved = this.resolveImage(relativePath);
    const data = await fs.readFile(resolved);
    const extension = path.extname(resolved).toLowerCase();
    const mime = extension === '.png' ? 'image/png' : extension === '.webp' ? 'image/webp' : 'image/jpeg';
    return `data:${mime};base64,${data.toString('base64')}`;
  }

  async deleteImage(relativePath) {
    if (!relativePath) return;
    try {
      await fs.unlink(this.resolveImage(relativePath));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async saveImageData(itemId, dataUrl, kind) {
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
    if (!match) throw new Error('Only PNG, JPEG, or WebP images are supported.');
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 8 * 1024 * 1024) throw new Error('An image is larger than 8 MB.');
    const extension = match[1] === 'jpeg' ? 'jpg' : match[1];
    const directory = path.join(this.imagesPath, kind, safeFilePart(itemId));
    await fs.mkdir(directory, { recursive: true });
    const filename = `${Date.now()}-${crypto.randomBytes(5).toString('hex')}.${extension}`;
    await fs.writeFile(path.join(directory, filename), buffer);
    return path.posix.join(kind, safeFilePart(itemId), filename);
  }

  validateItemPayload(payload) {
    const type = payload.type;
    if (!['lost', 'found'].includes(type)) throw new Error('Choose Lost or Found.');
    const categoryId = cleanText(payload.categoryId, 'Category', 80);
    const locationId = cleanText(payload.locationId, 'Location', 80);
    if (!this.db.categories.some((entry) => entry.id === categoryId)) throw new Error('Selected category no longer exists.');
    if (!this.db.locations.some((entry) => entry.id === locationId)) throw new Error('Selected location no longer exists.');
    const eventDate = cleanText(payload.eventDate, 'Date', 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || Number.isNaN(Date.parse(eventDate))) throw new Error('Date is invalid.');
    const reporterPhone = cleanText(payload.reporterPhone, 'Phone number', 20);
    if (!validPhone(reporterPhone)) throw new Error('Phone number is invalid.');
    const reporterEmail = optionalText(payload.reporterEmail, 'Email', 120);
    if (!validEmail(reporterEmail)) throw new Error('Email address is invalid.');
    const photos = Array.isArray(payload.photos) ? payload.photos.slice(0, 3) : [];
    return {
      type,
      title: cleanText(payload.title, 'Item name', 120),
      categoryId,
      locationId,
      locationNote: optionalText(payload.locationNote, 'Exact location', 200),
      eventDate,
      description: cleanText(payload.description, 'Description', 1500),
      reporterName: cleanText(payload.reporterName, 'Reporter name', 120),
      reporterPhone,
      reporterEmail,
      photos
    };
  }

  async saveItem(payload) {
    return this.enqueue(async () => {
      const cleaned = this.validateItemPayload(payload);
      const existing = payload.id ? this.findItem(payload.id) : null;
      if (existing && existing.status !== 'open' && existing.status !== 'claim_pending') {
        throw new Error('Only active items can be edited. Restore the item first.');
      }
      const itemId = existing ? existing.id : this.nextItemNumber();
      const allowedPaths = new Set((existing?.photos || []).map((photo) => photo.path));
      const photos = [];
      const newPaths = [];
      for (const photo of cleaned.photos) {
        if (photo && typeof photo.dataUrl === 'string') {
          const imagePath = await this.saveImageData(itemId, photo.dataUrl, 'items');
          photos.push({ path: imagePath, createdAt: nowIso() });
          newPaths.push(imagePath);
        } else if (photo && typeof photo.path === 'string' && allowedPaths.has(photo.path)) {
          photos.push({ path: photo.path, createdAt: photo.createdAt || nowIso() });
        } else {
          throw new Error('One of the selected item photos is invalid.');
        }
      }
      const keptPaths = new Set(photos.map((photo) => photo.path));
      for (const oldPhoto of existing?.photos || []) {
        if (!keptPaths.has(oldPhoto.path)) await this.deleteImage(oldPhoto.path);
      }
      if (existing) {
        Object.assign(existing, cleaned, { photos, updatedAt: nowIso() });
        await this.writeDb();
        return existing;
      }
      const item = {
        id: itemId,
        ...cleaned,
        photos,
        status: 'open',
        matchedItemId: null,
        isDemo: false,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        archivedAt: null,
        returnedAt: null
      };
      this.db.items.unshift(item);
      await this.writeDb();
      return item;
    });
  }

  async saveGuestRequest(payload) {
    return this.enqueue(async () => {
      const cleaned = this.validateItemPayload(payload);
      const requestId = this.nextRequestNumber();
      const photos = [];
      for (const photo of cleaned.photos) {
        if (!photo || typeof photo.dataUrl !== 'string') throw new Error('One of the selected request photos is invalid.');
        const imagePath = await this.saveImageData(requestId, photo.dataUrl, 'requests');
        photos.push({ path: imagePath, createdAt: nowIso() });
      }
      const request = {
        id: requestId,
        ...cleaned,
        photos,
        status: 'pending',
        reviewNotes: '',
        reviewedAt: null,
        itemId: null,
        createdAt: nowIso(),
        updatedAt: nowIso()
      };
      this.db.requests.unshift(request);
      await this.writeDb();
      return request;
    });
  }

  async reviewGuestRequest(id, decision, notes = '') {
    return this.enqueue(async () => {
      const request = this.findRequest(id);
      if (request.status !== 'pending') throw new Error('Only pending requests can be reviewed.');
      if (!['approved', 'rejected'].includes(decision)) throw new Error('Invalid request decision.');
      let item = null;
      if (decision === 'approved') {
        const itemId = this.nextItemNumber();
        const photos = [];
        for (const photo of request.photos) {
          const source = this.resolveImage(photo.path);
          const targetPath = path.posix.join('items', safeFilePart(itemId), path.basename(source));
          const target = this.resolveImage(targetPath);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.copyFile(source, target);
          photos.push({ path: targetPath, createdAt: photo.createdAt || nowIso() });
        }
        item = {
          id: itemId,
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
          photos,
          status: 'open',
          matchedItemId: null,
          isDemo: false,
          source: 'guest_request',
          requestId: request.id,
          createdAt: nowIso(),
          updatedAt: nowIso(),
          archivedAt: null,
          returnedAt: null
        };
        this.db.items.unshift(item);
        request.itemId = itemId;
        request.photos = [];
        await fs.rm(path.join(this.imagesPath, 'requests', safeFilePart(request.id)), { recursive: true, force: true });
      }
      request.status = decision;
      request.reviewNotes = optionalText(notes, 'Review notes', 2000);
      request.reviewedAt = nowIso();
      request.updatedAt = nowIso();
      await this.writeDb();
      return { request, item };
    });
  }

  async deleteItem(id) {
    return this.enqueue(async () => {
      const item = this.findItem(id);
      if (item.status !== 'archived') throw new Error('Archive an item before permanently deleting it.');
      if (item.matchedItemId) {
        const matched = this.db.items.find((entry) => entry.id === item.matchedItemId);
        if (matched) matched.matchedItemId = null;
      }
      const relatedClaims = this.db.claims.filter((claim) => claim.itemId === id);
      for (const claim of relatedClaims) await this.deleteImage(claim.idPhotoPath);
      this.db.claims = this.db.claims.filter((claim) => claim.itemId !== id);
      for (const photo of item.photos) await this.deleteImage(photo.path);
      this.db.items = this.db.items.filter((entry) => entry.id !== id);
      await fs.rm(path.join(this.imagesPath, 'items', safeFilePart(id)), { recursive: true, force: true });
      await this.writeDb();
      return { success: true };
    });
  }

  async restoreItem(id) {
    return this.enqueue(async () => {
      const item = this.findItem(id);
      if (item.status !== 'archived') throw new Error('Only archived items can be restored.');
      item.status = 'open';
      item.archivedAt = null;
      item.updatedAt = nowIso();
      await this.writeDb();
      return item;
    });
  }

  async linkMatch(lostId, foundId) {
    return this.enqueue(async () => {
      const lost = this.findItem(lostId);
      const found = this.findItem(foundId);
      if (lost.type !== 'lost' || found.type !== 'found') throw new Error('Select one lost item and one found item.');
      if (lost.id === found.id) throw new Error('An item cannot be matched with itself.');
      if (lost.status !== 'open' || found.status !== 'open') throw new Error('Only open items can be matched.');
      if (lost.matchedItemId || found.matchedItemId) throw new Error('One of these items is already linked.');
      lost.matchedItemId = found.id;
      found.matchedItemId = lost.id;
      lost.updatedAt = nowIso();
      found.updatedAt = nowIso();
      await this.writeDb();
      return { lost, found };
    });
  }

  async unlinkMatch(itemId) {
    return this.enqueue(async () => {
      const item = this.findItem(itemId);
      if (!item.matchedItemId) return { success: true };
      const matched = this.db.items.find((entry) => entry.id === item.matchedItemId);
      if (matched) matched.matchedItemId = null;
      item.matchedItemId = null;
      item.updatedAt = nowIso();
      if (matched) matched.updatedAt = nowIso();
      await this.writeDb();
      return { success: true };
    });
  }

  validateClaimPayload(payload) {
    const item = this.findItem(payload.itemId);
    if (item.type !== 'found') throw new Error('Claims can only be made for found items.');
    if (!['open', 'claim_pending'].includes(item.status)) throw new Error('This item is not accepting claims.');
    const phone = cleanText(payload.phone, 'Claimant phone', 20);
    if (!validPhone(phone)) throw new Error('Claimant phone number is invalid.');
    const email = optionalText(payload.email, 'Claimant email', 120);
    if (!validEmail(email)) throw new Error('Claimant email address is invalid.');
    const proofAnswers = optionalText(payload.proofAnswers, 'Ownership proof', 2000);
    if (!proofAnswers) throw new Error('Ownership proof is required.');
    return {
      itemId: item.id,
      claimantName: cleanText(payload.claimantName, 'Claimant name', 120),
      phone,
      email,
      proofAnswers,
      staffNotes: optionalText(payload.staffNotes, 'Staff notes', 2000)
    };
  }

  async saveClaim(payload) {
    return this.enqueue(async () => {
      const cleaned = this.validateClaimPayload(payload);
      const existing = payload.id ? this.findClaim(payload.id) : null;
      if (existing && existing.status !== 'pending') throw new Error('Only pending claims can be edited.');
      const claimId = existing ? existing.id : this.nextClaimNumber();
      let idPhotoPath = existing?.idPhotoPath || '';
      if (payload.idPhotoDataUrl) {
        const newPath = await this.saveImageData(claimId, payload.idPhotoDataUrl, 'claims');
        if (idPhotoPath) await this.deleteImage(idPhotoPath);
        idPhotoPath = newPath;
      }
      if (!idPhotoPath) throw new Error('A claimant ID photo is required.');
      if (existing) {
        Object.assign(existing, cleaned, { idPhotoPath, updatedAt: nowIso() });
        await this.writeDb();
        return existing;
      }
      const claim = {
        id: claimId,
        ...cleaned,
        idPhotoPath,
        status: 'pending',
        isDemo: false,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        decidedAt: null,
        handedOverAt: null,
        handoverStaff: '',
        handoverNotes: ''
      };
      this.db.claims.unshift(claim);
      await this.writeDb();
      return claim;
    });
  }

  async decideClaim(id, decision, staffNotes = '') {
    return this.enqueue(async () => {
      const claim = this.findClaim(id);
      if (!['approved', 'rejected', 'pending'].includes(decision)) throw new Error('Invalid claim decision.');
      if (claim.status === 'handed_over') throw new Error('A completed handover cannot be changed.');
      if (decision === 'pending' && claim.status !== 'approved') throw new Error('Only an approved claim can be returned to pending.');
      claim.status = decision;
      claim.staffNotes = optionalText(staffNotes, 'Staff notes', 2000);
      claim.decidedAt = decision === 'pending' ? null : nowIso();
      claim.updatedAt = nowIso();
      const item = this.findItem(claim.itemId);
      if (decision === 'approved') {
        const others = this.db.claims.filter((entry) => entry.itemId === item.id && entry.id !== claim.id && entry.status === 'pending');
        for (const other of others) {
          other.status = 'rejected';
          other.staffNotes = other.staffNotes || 'Another claimant was approved for this item.';
          other.decidedAt = nowIso();
          other.updatedAt = nowIso();
          await this.deleteImage(other.idPhotoPath);
          other.idPhotoPath = '';
        }
        item.status = 'claim_pending';
      } else if (decision === 'rejected') {
        await this.deleteImage(claim.idPhotoPath);
        claim.idPhotoPath = '';
        const hasActiveClaim = this.db.claims.some((entry) => entry.itemId === item.id && ['pending', 'approved'].includes(entry.status));
        if (!hasActiveClaim) item.status = 'open';
      } else {
        item.status = 'claim_pending';
      }
      item.updatedAt = nowIso();
      await this.writeDb();
      return claim;
    });
  }

  async completeHandover(id, staffName, notes) {
    return this.enqueue(async () => {
      const claim = this.findClaim(id);
      if (claim.status !== 'approved') throw new Error('Only an approved claim can be handed over.');
      const cleanStaff = cleanText(staffName, 'Staff name', 120);
      claim.status = 'handed_over';
      claim.handoverStaff = cleanStaff;
      claim.handoverNotes = optionalText(notes, 'Handover notes', 2000);
      claim.handedOverAt = nowIso();
      claim.updatedAt = nowIso();
      const item = this.findItem(claim.itemId);
      item.status = 'returned';
      item.returnedAt = nowIso();
      item.updatedAt = nowIso();
      if (item.matchedItemId) {
        const matched = this.db.items.find((entry) => entry.id === item.matchedItemId);
        if (matched) {
          matched.status = 'returned';
          matched.returnedAt = nowIso();
          matched.updatedAt = nowIso();
        }
      }
      await this.writeDb();
      return claim;
    });
  }

  async archiveDueItems() {
    return this.enqueue(async () => {
      const cutoff = Date.now() - Number(this.db.settings.archiveAfterDays || 30) * 24 * 60 * 60 * 1000;
      let count = 0;
      for (const item of this.db.items) {
        if (item.status !== 'open' || item.matchedItemId) continue;
        if (Date.parse(item.createdAt) > cutoff) continue;
        const activeClaim = this.db.claims.some((claim) => claim.itemId === item.id && ['pending', 'approved'].includes(claim.status));
        if (activeClaim) continue;
        item.status = 'archived';
        item.archivedAt = nowIso();
        item.updatedAt = nowIso();
        count += 1;
      }
      if (count) await this.writeDb();
      return { count };
    });
  }

  async saveCategory(payload) {
    return this.enqueue(async () => {
      const name = cleanText(payload.name, 'Category name', 80);
      const duplicate = this.db.categories.find((entry) => entry.name.toLowerCase() === name.toLowerCase() && entry.id !== payload.id);
      if (duplicate) throw new Error('This category already exists.');
      if (payload.id) {
        const category = this.db.categories.find((entry) => entry.id === payload.id);
        if (!category) throw new Error('Category not found.');
        category.name = name;
        category.updatedAt = nowIso();
        await this.writeDb();
        return category;
      }
      const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
      let id = base;
      let suffix = 2;
      while (this.db.categories.some((entry) => entry.id === id)) id = `${base}-${suffix++}`;
      const category = { id, name, createdAt: nowIso() };
      this.db.categories.push(category);
      await this.writeDb();
      return category;
    });
  }

  async deleteCategory(id) {
    return this.enqueue(async () => {
      if (this.db.items.some((item) => item.categoryId === id) || this.db.requests.some((request) => request.status === 'pending' && request.categoryId === id)) throw new Error('This category is used by one or more items or guest requests.');
      this.db.categories = this.db.categories.filter((entry) => entry.id !== id);
      await this.writeDb();
      return { success: true };
    });
  }

  async saveLocation(payload) {
    return this.enqueue(async () => {
      const name = cleanText(payload.name, 'Location name', 100);
      const duplicate = this.db.locations.find((entry) => entry.name.toLowerCase() === name.toLowerCase() && entry.id !== payload.id);
      if (duplicate) throw new Error('This location already exists.');
      if (payload.id) {
        const location = this.db.locations.find((entry) => entry.id === payload.id);
        if (!location) throw new Error('Location not found.');
        location.name = name;
        location.updatedAt = nowIso();
        await this.writeDb();
        return location;
      }
      const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'location';
      let id = base;
      let suffix = 2;
      while (this.db.locations.some((entry) => entry.id === id)) id = `${base}-${suffix++}`;
      const location = { id, name, createdAt: nowIso() };
      this.db.locations.push(location);
      await this.writeDb();
      return location;
    });
  }

  async deleteLocation(id) {
    return this.enqueue(async () => {
      if (this.db.items.some((item) => item.locationId === id) || this.db.requests.some((request) => request.status === 'pending' && request.locationId === id)) throw new Error('This location is used by one or more items or guest requests.');
      this.db.locations = this.db.locations.filter((entry) => entry.id !== id);
      await this.writeDb();
      return { success: true };
    });
  }

  async createBackup(type = 'manual') {
    return this.enqueue(() => this.createBackupUnlocked(type));
  }

  async createBackupUnlocked(type = 'manual') {
    await this.writeDb();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const folder = path.join(this.backupsPath, `${stamp}-${type === 'auto' ? 'auto' : 'manual'}`);
    await fs.mkdir(folder, { recursive: true });
    await fs.copyFile(this.dataPath, path.join(folder, 'database.json'));
    try {
      await fs.copyFile(this.securityPath, path.join(folder, 'security.json'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await fs.cp(this.imagesPath, path.join(folder, 'images'), { recursive: true });
    const manifest = { app: 'BAUST Lost & Found', version: 1, type, createdAt: nowIso() };
    await this.writeJsonAtomic(path.join(folder, 'manifest.json'), manifest);
    if (type === 'auto') {
      this.db.settings.lastAutoBackupDate = new Date().toISOString().slice(0, 10);
      await this.writeDb();
      await this.pruneAutoBackups();
    }
    return { path: folder, ...manifest };
  }

  async pruneAutoBackups() {
    const entries = await fs.readdir(this.backupsPath, { withFileTypes: true });
    const autoFolders = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const manifest = JSON.parse(await fs.readFile(path.join(this.backupsPath, entry.name, 'manifest.json'), 'utf8'));
        if (manifest.type === 'auto') autoFolders.push({ name: entry.name, createdAt: manifest.createdAt });
      } catch {}
    }
    autoFolders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const old of autoFolders.slice(7)) {
      await fs.rm(path.join(this.backupsPath, old.name), { recursive: true, force: true });
    }
  }

  async ensureDailyBackup() {
    const today = new Date().toISOString().slice(0, 10);
    if (this.db.settings.lastAutoBackupDate === today) return null;
    return this.createBackup('auto');
  }

  async listBackups() {
    const entries = await fs.readdir(this.backupsPath, { withFileTypes: true });
    const backups = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const manifest = JSON.parse(await fs.readFile(path.join(this.backupsPath, entry.name, 'manifest.json'), 'utf8'));
        backups.push({ ...manifest, name: entry.name, path: path.join(this.backupsPath, entry.name) });
      } catch {}
    }
    return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async restoreBackup(backupPath) {
    const resolved = path.resolve(backupPath);
    const manifest = JSON.parse(await fs.readFile(path.join(resolved, 'manifest.json'), 'utf8'));
    if (manifest.app !== 'BAUST Lost & Found' || manifest.version !== 1) throw new Error('This is not a valid BAUST Lost & Found backup.');
    const restoredDb = validateDb(JSON.parse(await fs.readFile(path.join(resolved, 'database.json'), 'utf8')));
    let restoredSecurity = null;
    try {
      restoredSecurity = JSON.parse(await fs.readFile(path.join(resolved, 'security.json'), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return this.enqueue(async () => {
      await this.createBackupUnlocked('manual');
      await fs.rm(this.imagesPath, { recursive: true, force: true });
      await fs.mkdir(this.imagesPath, { recursive: true });
      await fs.cp(path.join(resolved, 'images'), this.imagesPath, { recursive: true });
      await fs.copyFile(path.join(resolved, 'database.json'), this.dataPath);
      if (restoredSecurity) await fs.copyFile(path.join(resolved, 'security.json'), this.securityPath);
      else await fs.rm(this.securityPath, { force: true });
      this.db = restoredDb;
      return { success: true };
    });
  }

  async resetData(pin) {
    if (!(await this.verifyPin(pin))) throw new Error('PIN is incorrect.');
    return this.enqueue(async () => {
      await this.createBackupUnlocked('manual');
      this.db = createDefaultDb();
      await this.writeDb();
      await fs.rm(this.imagesPath, { recursive: true, force: true });
      await fs.mkdir(this.imagesPath, { recursive: true });
      return { success: true };
    });
  }

  async loadDemoData() {
    return this.enqueue(async () => {
      if (this.db.items.some((item) => item.isDemo)) throw new Error('Demo data is already loaded.');
      const demo = [
        { type: 'found', title: 'Black leather wallet', categoryId: 'wallets', locationId: 'cafeteria', days: 2, description: 'Black bi-fold wallet containing cash and several cards. Found near the cafeteria counter.', reporterName: 'Rafiq Hasan', reporterPhone: '01700000001' },
        { type: 'lost', title: 'Blue steel water bottle', categoryId: 'accessories', locationId: 'sports-ground', days: 3, description: 'Blue insulated bottle with a small dent near the base and a white sticker.', reporterName: 'Nusrat Jahan', reporterPhone: '01700000002' },
        { type: 'found', title: 'Student ID card', categoryId: 'id-cards', locationId: 'central-library', days: 1, description: 'University ID card found on a reading table in the central library.', reporterName: 'Sadia Islam', reporterPhone: '01700000003' },
        { type: 'lost', title: 'Black scientific calculator', categoryId: 'electronics', locationId: 'academic-building', days: 5, description: 'Black Casio scientific calculator with a silver name label on the back.', reporterName: 'Tanvir Ahmed', reporterPhone: '01700000004' },
        { type: 'found', title: 'Black scientific calculator', categoryId: 'electronics', locationId: 'academic-building', days: 4, description: 'Casio calculator found in a classroom. There is a silver label on the back.', reporterName: 'Mehedi Hasan', reporterPhone: '01700000005' },
        { type: 'found', title: 'Set of house keys', categoryId: 'keys', locationId: 'campus-gate', days: 8, description: 'Three keys on a blue ring with a small wooden house charm.', reporterName: 'Arif Rahman', reporterPhone: '01700000006' },
        { type: 'lost', title: 'Grey backpack', categoryId: 'bags', locationId: 'bus-area', days: 35, description: 'Grey backpack with a notebook and a pencil case inside.', reporterName: 'Sumaiya Akter', reporterPhone: '01700000007' }
      ];
      const created = [];
      for (const entry of demo) {
        const item = {
          id: this.nextItemNumber(),
          type: entry.type,
          title: entry.title,
          categoryId: entry.categoryId,
          locationId: entry.locationId,
          locationNote: '',
          eventDate: dateInputDaysAgo(entry.days),
          description: entry.description,
          reporterName: entry.reporterName,
          reporterPhone: entry.reporterPhone,
          reporterEmail: '',
          photos: [],
          status: entry.days > 30 ? 'archived' : 'open',
          matchedItemId: null,
          isDemo: true,
          createdAt: daysAgo(entry.days),
          updatedAt: daysAgo(entry.days),
          archivedAt: entry.days > 30 ? daysAgo(5) : null,
          returnedAt: null
        };
        this.db.items.push(item);
        created.push(item);
      }
      const lostCalculator = created.find((item) => item.type === 'lost' && item.title.includes('calculator'));
      const foundCalculator = created.find((item) => item.type === 'found' && item.title.includes('calculator'));
      lostCalculator.matchedItemId = foundCalculator.id;
      foundCalculator.matchedItemId = lostCalculator.id;
      const idCard = created.find((item) => item.title === 'Student ID card');
      const pendingClaimId = this.nextClaimNumber();
      const pendingClaim = {
        id: pendingClaimId,
        itemId: idCard.id,
        claimantName: 'Demo Claimant',
        phone: '01700000008',
        email: 'demo@example.com',
        proofAnswers: 'The card has my name and the library sticker is on the back.',
        staffNotes: 'Waiting for staff verification.',
        idPhotoPath: await this.saveImageData(pendingClaimId, DEMO_ID_PHOTO, 'claims'),
        status: 'pending',
        isDemo: true,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(1),
        decidedAt: null,
        handedOverAt: null,
        handoverStaff: '',
        handoverNotes: ''
      };
      const keys = created.find((item) => item.title === 'Set of house keys');
      const returnedClaimId = this.nextClaimNumber();
      const returnedClaim = {
        id: returnedClaimId,
        itemId: keys.id,
        claimantName: 'Demo Returned Owner',
        phone: '01700000009',
        email: '',
        proofAnswers: 'Described the wooden house charm and all three keys.',
        staffNotes: 'Ownership verified.',
        idPhotoPath: await this.saveImageData(returnedClaimId, DEMO_ID_PHOTO, 'claims'),
        status: 'handed_over',
        isDemo: true,
        createdAt: daysAgo(7),
        updatedAt: daysAgo(6),
        decidedAt: daysAgo(6),
        handedOverAt: daysAgo(6),
        handoverStaff: 'Demo Staff',
        handoverNotes: 'Item handed over after verification.'
      };
      keys.status = 'returned';
      keys.returnedAt = daysAgo(6);
      this.db.claims.push(pendingClaim, returnedClaim);
      await this.writeDb();
      return { items: created.length, claims: 2 };
    });
  }

  async removeDemoData() {
    return this.enqueue(async () => {
      const demoIds = new Set(this.db.items.filter((item) => item.isDemo).map((item) => item.id));
      for (const item of this.db.items.filter((entry) => demoIds.has(entry.id))) {
        if (item.matchedItemId) {
          const matched = this.db.items.find((entry) => entry.id === item.matchedItemId);
          if (matched) matched.matchedItemId = null;
        }
        for (const photo of item.photos) await this.deleteImage(photo.path);
        await fs.rm(path.join(this.imagesPath, 'items', safeFilePart(item.id)), { recursive: true, force: true });
      }
      for (const claim of this.db.claims.filter((entry) => demoIds.has(entry.itemId) || entry.isDemo)) {
        await this.deleteImage(claim.idPhotoPath);
        await fs.rm(path.join(this.imagesPath, 'claims', safeFilePart(claim.id)), { recursive: true, force: true });
      }
      this.db.items = this.db.items.filter((item) => !demoIds.has(item.id));
      this.db.claims = this.db.claims.filter((claim) => !demoIds.has(claim.itemId) && !claim.isDemo);
      await this.writeDb();
      return { success: true };
    });
  }

  getInfo() {
    return {
      version: 1,
      dataPath: this.root,
      backupsPath: this.backupsPath,
      archiveAfterDays: this.db.settings.archiveAfterDays,
      reminderDaysBeforeArchive: this.db.settings.reminderDaysBeforeArchive
    };
  }
}

module.exports = { LostFoundStore, createDefaultDb, validateDb };
