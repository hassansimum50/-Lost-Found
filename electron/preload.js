const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('lostFound', {
  auth: {
    status: () => invoke('auth:status'),
    setup: (pin) => invoke('auth:setup', pin),
    verify: (pin) => invoke('auth:verify', pin),
    changePin: (currentPin, newPin) => invoke('auth:changePin', currentPin, newPin),
    lock: () => invoke('auth:lock')
  },
  guest: {
    enter: () => invoke('guest:enter'),
    exit: () => invoke('guest:exit'),
    context: () => invoke('guest:context')
  },
  db: {
    state: () => invoke('db:state')
  },
  items: {
    save: (payload) => invoke('items:save', payload),
    remove: (id) => invoke('items:delete', id),
    restore: (id) => invoke('items:restore', id),
    archiveDue: () => invoke('items:archiveDue')
  },
  matches: {
    link: (lostId, foundId) => invoke('matches:link', lostId, foundId),
    unlink: (itemId) => invoke('matches:unlink', itemId)
  },
  claims: {
    save: (payload) => invoke('claims:save', payload),
    decide: (id, decision, notes) => invoke('claims:decide', id, decision, notes),
    handover: (id, staffName, notes) => invoke('claims:handover', id, staffName, notes)
  },
  requests: {
    save: (payload) => invoke('requests:save', payload),
    review: (id, decision, notes) => invoke('requests:review', id, decision, notes)
  },
  categories: {
    save: (payload) => invoke('categories:save', payload),
    remove: (id) => invoke('categories:delete', id)
  },
  locations: {
    save: (payload) => invoke('locations:save', payload),
    remove: (id) => invoke('locations:delete', id)
  },
  images: {
    read: (relativePath) => invoke('images:read', relativePath)
  },
  backup: {
    create: (type = 'manual') => invoke('backup:create', type),
    list: () => invoke('backup:list'),
    restore: (backupPath) => invoke('backup:restore', backupPath),
    openFolder: () => invoke('backup:openFolder'),
    chooseFolder: () => invoke('backup:chooseFolder')
  },
  data: {
    reset: (pin) => invoke('data:reset', pin),
    loadDemo: () => invoke('demo:load'),
    removeDemo: () => invoke('demo:remove')
  },
  exports: {
    json: (payload) => invoke('export:json', payload),
    pdf: (base64) => invoke('export:pdf', base64)
  },
  app: {
    info: () => invoke('app:info')
  }
});
