const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { LostFoundStore } = require('../electron/store');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function createStore(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'baust-lost-found-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new LostFoundStore(path.join(root, 'data'));
  await store.init();
  return store;
}

function itemPayload(overrides = {}) {
  return {
    type: 'found',
    title: 'Test wallet',
    categoryId: 'wallets',
    locationId: 'cafeteria',
    locationNote: 'Near the counter',
    eventDate: '2026-11-28',
    description: 'A black wallet with a silver zip.',
    reporterName: 'Test Reporter',
    reporterPhone: '01700000000',
    reporterEmail: '',
    photos: [{ dataUrl: PNG }],
    ...overrides
  };
}

test('PIN setup, verification, and change', async (t) => {
  const store = await createStore(t);
  assert.equal(await store.isPinConfigured(), false);
  await store.setupPin('1234');
  assert.equal(await store.isPinConfigured(), true);
  assert.equal(await store.verifyPin('1234'), true);
  assert.equal(await store.verifyPin('9999'), false);
  await store.changePin('1234', '56789');
  assert.equal(await store.verifyPin('1234'), false);
  assert.equal(await store.verifyPin('56789'), true);
});

test('items and photos persist across store instances', async (t) => {
  const store = await createStore(t);
  const item = await store.saveItem(itemPayload());
  assert.match(item.id, /^LF-\d{4}-\d{4}$/);
  assert.equal(item.photos.length, 1);
  const dataUrl = await store.imageToDataUrl(item.photos[0].path);
  assert.equal(dataUrl.startsWith('data:image/png;base64,'), true);
  const reopened = new LostFoundStore(store.root);
  await reopened.init();
  const saved = await reopened.getState();
  assert.equal(saved.items.length, 1);
  assert.equal(saved.items[0].title, 'Test wallet');
});

test('matching links one lost and one found item', async (t) => {
  const store = await createStore(t);
  const lost = await store.saveItem(itemPayload({ type: 'lost', title: 'Lost keys', photos: [] }));
  const found = await store.saveItem(itemPayload({ type: 'found', title: 'Found keys', photos: [] }));
  await store.linkMatch(lost.id, found.id);
  const state = await store.getState();
  assert.equal(state.items.find((item) => item.id === lost.id).matchedItemId, found.id);
  assert.equal(state.items.find((item) => item.id === found.id).matchedItemId, lost.id);
  await store.unlinkMatch(lost.id);
  const unlinked = await store.getState();
  assert.equal(unlinked.items.find((item) => item.id === lost.id).matchedItemId, null);
  assert.equal(unlinked.items.find((item) => item.id === found.id).matchedItemId, null);
});

test('rejected claims delete ID photos and verified handovers retain them', async (t) => {
  const store = await createStore(t);
  const item = await store.saveItem(itemPayload({ photos: [] }));
  const rejected = await store.saveClaim({
    itemId: item.id,
    claimantName: 'Rejected Claimant',
    phone: '01700000001',
    email: '',
    proofAnswers: 'Incorrect detail',
    idPhotoDataUrl: PNG
  });
  const rejectedPath = rejected.idPhotoPath;
  await store.decideClaim(rejected.id, 'rejected', 'Ownership not verified.');
  const afterReject = await store.getState();
  assert.equal(afterReject.claims.find((claim) => claim.id === rejected.id).idPhotoPath, '');
  await assert.rejects(() => store.imageToDataUrl(rejectedPath));

  const competitor = await store.saveClaim({
    itemId: item.id,
    claimantName: 'Competing Claimant',
    phone: '01700000003',
    email: '',
    proofAnswers: 'Competing detail',
    idPhotoDataUrl: PNG
  });
  const approved = await store.saveClaim({
    itemId: item.id,
    claimantName: 'Verified Claimant',
    phone: '01700000002',
    email: '',
    proofAnswers: 'Correct detail',
    idPhotoDataUrl: PNG
  });
  await store.decideClaim(approved.id, 'approved', 'Verified.');
  const afterApproval = await store.getState();
  const rejectedCompetitor = afterApproval.claims.find((claim) => claim.id === competitor.id);
  assert.equal(rejectedCompetitor.status, 'rejected');
  assert.equal(rejectedCompetitor.idPhotoPath, '');
  assert.equal(afterApproval.items.find((entry) => entry.id === item.id).status, 'claim_pending');
  await assert.rejects(() => store.imageToDataUrl(competitor.idPhotoPath));

  await store.completeHandover(approved.id, 'Test Staff', 'Handed over.');
  const afterHandover = await store.getState();
  const claim = afterHandover.claims.find((entry) => entry.id === approved.id);
  const returnedItem = afterHandover.items.find((entry) => entry.id === item.id);
  assert.equal(claim.status, 'handed_over');
  assert.ok(claim.idPhotoPath);
  assert.equal(returnedItem.status, 'returned');
  assert.equal((await store.imageToDataUrl(claim.idPhotoPath)).startsWith('data:image/png;'), true);
});

test('handover returns the linked lost item and keeps matching history', async (t) => {
  const store = await createStore(t);
  const lost = await store.saveItem(itemPayload({ type: 'lost', title: 'Lost keys', photos: [] }));
  const found = await store.saveItem(itemPayload({ type: 'found', title: 'Found keys', photos: [] }));
  await store.linkMatch(lost.id, found.id);
  const claim = await store.saveClaim({
    itemId: found.id,
    claimantName: 'Owner',
    phone: '01700000004',
    email: '',
    proofAnswers: 'Unique keychain',
    idPhotoDataUrl: PNG
  });
  await store.decideClaim(claim.id, 'approved', 'Verified.');
  await store.completeHandover(claim.id, 'Desk Staff', 'Identity verified.');
  const state = await store.getState();
  assert.equal(state.items.find((item) => item.id === lost.id).status, 'returned');
  assert.equal(state.items.find((item) => item.id === found.id).status, 'returned');
  assert.equal(state.items.find((item) => item.id === lost.id).matchedItemId, found.id);
});

test('old eligible items archive and can be restored', async (t) => {
  const store = await createStore(t);
  const item = await store.saveItem(itemPayload({ photos: [] }));
  const matchedLost = await store.saveItem(itemPayload({ type: 'lost', title: 'Matched lost item', photos: [] }));
  const matchedFound = await store.saveItem(itemPayload({ title: 'Matched found item', photos: [] }));
  await store.linkMatch(matchedLost.id, matchedFound.id);
  const claimed = await store.saveItem(itemPayload({ title: 'Claimed item', photos: [] }));
  await store.saveClaim({
    itemId: claimed.id,
    claimantName: 'Pending Claimant',
    phone: '01700000005',
    email: '',
    proofAnswers: 'Private detail',
    idPhotoDataUrl: PNG
  });
  const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
  for (const entry of (await store.getState()).items) entry.createdAt = old;
  await store.writeDb();
  const result = await store.archiveDueItems();
  assert.equal(result.count, 1);
  const state = await store.getState();
  assert.equal(state.items.find((entry) => entry.id === item.id).status, 'archived');
  assert.equal(state.items.find((entry) => entry.id === matchedLost.id).status, 'open');
  assert.equal(state.items.find((entry) => entry.id === matchedFound.id).status, 'open');
  assert.equal(state.items.find((entry) => entry.id === claimed.id).status, 'open');
  await store.restoreItem(item.id);
  assert.equal((await store.getState()).items.find((entry) => entry.id === item.id).status, 'open');
});

test('manual backup restores data and images', async (t) => {
  const store = await createStore(t);
  await store.setupPin('1234');
  await store.saveItem(itemPayload());
  const backup = await store.createBackup('manual');
  await store.saveItem(itemPayload({ title: 'Second item', photos: [] }));
  assert.equal((await store.getState()).items.length, 2);
  await store.restoreBackup(backup.path);
  assert.equal((await store.getState()).items.length, 1);
  assert.equal(await store.verifyPin('1234'), true);
});

test('reset requires the PIN, creates a safety backup, and keeps security', async (t) => {
  const store = await createStore(t);
  await store.setupPin('1234');
  await store.saveItem(itemPayload());
  await assert.rejects(() => store.resetData('9999'), /PIN is incorrect/);
  assert.equal((await store.getState()).items.length, 1);
  await store.resetData('1234');
  const state = await store.getState();
  assert.equal(state.items.length, 0);
  assert.equal(state.claims.length, 0);
  assert.equal(await store.verifyPin('1234'), true);
  const backups = await store.listBackups();
  assert.equal(backups.length, 1);
  assert.equal(backups[0].type, 'manual');
});

test('demo data loads and removes without leaving records', async (t) => {
  const store = await createStore(t);
  const result = await store.loadDemoData();
  assert.equal(result.items, 7);
  assert.equal(result.claims, 2);
  assert.equal((await store.getState()).items.every((item) => item.isDemo), true);
  await store.removeDemoData();
  const state = await store.getState();
  assert.equal(state.items.length, 0);
  assert.equal(state.claims.length, 0);
});
