const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const { LostFoundStore } = require('./store');

let mainWindow = null;
let store = null;
const access = { admin: false, guest: false };

function handle(channel, handler) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      console.error(`${channel}:`, error);
      throw new Error(error.message || 'The operation could not be completed.');
    }
  });
}

function handleAdmin(channel, handler) {
  handle(channel, async (...args) => {
    if (!access.admin) throw new Error('Administrator PIN access is required.');
    return handler(...args);
  });
}

function createWindow() {
  access.admin = false;
  access.guest = false;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 800,
    title: 'BAUST Lost & Found',
    backgroundColor: '#f4f6fa',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.removeMenu();
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

async function runMaintenance() {
  try {
    const archived = await store.archiveDueItems();
    if (archived.count) console.log(`Archived ${archived.count} eligible items.`);
  } catch (error) {
    console.error('Archive maintenance failed:', error);
  }
  try {
    await store.ensureDailyBackup();
  } catch (error) {
    console.error('Automatic backup failed:', error);
  }
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  store = new LostFoundStore(path.join(app.getPath('userData'), 'data'));
  try {
    await store.init();
  } catch (error) {
    dialog.showErrorBox('BAUST Lost & Found could not start', error.message);
    app.quit();
    return;
  }

  handle('auth:status', () => store.isPinConfigured());
  handle('auth:setup', async (pin) => {
    const result = await store.setupPin(pin);
    access.admin = true;
    access.guest = false;
    return result;
  });
  handle('auth:verify', async (pin) => {
    const valid = await store.verifyPin(pin);
    access.admin = valid;
    access.guest = false;
    return valid;
  });
  handle('auth:lock', () => {
    access.admin = false;
    access.guest = false;
    return { success: true };
  });
  handleAdmin('auth:changePin', (currentPin, newPin) => store.changePin(currentPin, newPin));
  handle('guest:enter', () => {
    access.admin = false;
    access.guest = true;
    return { success: true };
  });
  handle('guest:exit', () => {
    access.admin = false;
    access.guest = false;
    return { success: true };
  });
  handle('guest:context', async () => {
    if (!access.guest && !access.admin) throw new Error('Guest or administrator access is required.');
    const { categories, locations } = await store.getState();
    return { categories, locations, requests: [] };
  });
  handleAdmin('db:state', () => store.getState());
  handleAdmin('items:save', (payload) => store.saveItem(payload));
  handleAdmin('items:delete', (id) => store.deleteItem(id));
  handleAdmin('items:restore', (id) => store.restoreItem(id));
  handleAdmin('items:archiveDue', () => store.archiveDueItems());
  handleAdmin('matches:link', (lostId, foundId) => store.linkMatch(lostId, foundId));
  handleAdmin('matches:unlink', (itemId) => store.unlinkMatch(itemId));
  handleAdmin('claims:save', (payload) => store.saveClaim(payload));
  handleAdmin('claims:decide', (id, decision, notes) => store.decideClaim(id, decision, notes));
  handleAdmin('claims:handover', (id, staffName, notes) => store.completeHandover(id, staffName, notes));
  handle('requests:save', async (payload) => {
    if (!access.guest && !access.admin) throw new Error('Guest access is required to submit a request.');
    return store.saveGuestRequest(payload);
  });
  handleAdmin('requests:review', (id, decision, notes) => store.reviewGuestRequest(id, decision, notes));
  handleAdmin('categories:save', (payload) => store.saveCategory(payload));
  handleAdmin('categories:delete', (id) => store.deleteCategory(id));
  handleAdmin('locations:save', (payload) => store.saveLocation(payload));
  handleAdmin('locations:delete', (id) => store.deleteLocation(id));
  handleAdmin('images:read', (relativePath) => store.imageToDataUrl(relativePath));
  handleAdmin('backup:create', (type) => store.createBackup(type));
  handleAdmin('backup:list', () => store.listBackups());
  handleAdmin('backup:restore', (backupPath) => store.restoreBackup(backupPath));
  handleAdmin('backup:openFolder', async () => {
    await shell.openPath(store.backupsPath);
    return { success: true };
  });
  handleAdmin('backup:chooseFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select a BAUST Lost & Found backup',
      properties: ['openDirectory']
    });
    return result.canceled ? null : result.filePaths[0];
  });
  handleAdmin('data:reset', (pin) => store.resetData(pin));
  handleAdmin('demo:load', () => store.loadDemoData());
  handleAdmin('demo:remove', () => store.removeDemoData());
  handle('app:info', () => ({ ...store.getInfo(), version: app.getVersion(), platform: process.platform }));

  handleAdmin('export:json', async (payload) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export records as JSON',
      defaultPath: `BAUST-Lost-Found-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON files', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { canceled: false, path: result.filePath };
  });

  handleAdmin('export:pdf', async (base64) => {
    const data = base64.includes(',') ? base64.split(',')[1] : base64;
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save report as PDF',
      defaultPath: `BAUST-Lost-Found-Report-${new Date().toISOString().slice(0, 10)}.pdf`,
      filters: [{ name: 'PDF files', extensions: ['pdf'] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    await fs.writeFile(result.filePath, Buffer.from(data, 'base64'));
    return { canceled: false, path: result.filePath };
  });

  createWindow();
  await runMaintenance();
  setInterval(runMaintenance, 24 * 60 * 60 * 1000);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && store) createWindow();
});
