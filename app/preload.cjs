// Safe bridge between the windows and the main process.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('ae', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  detectDaws: () => ipcRenderer.invoke('daws:detect'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  scanPlugins: () => ipcRenderer.invoke('plugins:scan'),
  lastScan: () => ipcRenderer.invoke('plugins:last'),
  testPlugins: (opts) => ipcRenderer.invoke('plugins:test', opts),
  bridgeInfo: () => ipcRenderer.invoke('bridge:list'),
  bridgeRequest: (id, order) => ipcRenderer.invoke('bridge:request', { id, order }),
  installBridge: () => ipcRenderer.invoke('bridge:install'),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  setAiKey: (key) => ipcRenderer.invoke('ai:setKey', key),
  forgetAiKey: () => ipcRenderer.invoke('ai:forgetKey'),
  askAi: (request) => ipcRenderer.invoke('ai:ask', request),
  installFlScript: () => ipcRenderer.invoke('fl:installScript'),
  pickFlUserData: () => ipcRenderer.invoke('fl:pickUserData'),
  openFlScriptFolder: () => ipcRenderer.invoke('fl:openScriptFolder'),
  setMode: (mode) => ipcRenderer.send('win:mode', mode),
  moveBy: (dx, dy) => ipcRenderer.send('win:move', { dx, dy }),
  moved: () => ipcRenderer.send('win:moved'),
  openBooth: () => ipcRenderer.send('booth:open'),
  closeBooth: () => ipcRenderer.send('booth:close'),
  boothState: (state) => ipcRenderer.send('booth:state', state),
  boothReady: () => ipcRenderer.send('booth:ready'),
  boothAction: (action) => ipcRenderer.send('booth:action', action),
  quit: () => ipcRenderer.send('app:quit'),
  onMode: on('win:mode'),
  onHotkey: on('hotkey'),
  onScanProgress: on('plugins:progress'),
  onTestProgress: on('plugins:testProgress'),
  onBridges: on('bridge:list'),
  onBoothState: on('booth:state'),
  onBoothReady: on('booth:ready'),
  onBoothClosed: on('booth:closed'),
});
