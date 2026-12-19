import { contextBridge, ipcRenderer } from 'electron';

// The HUD window is a plain page; this is its only capability.
contextBridge.exposeInMainWorld('overlay', {
  onState: (callback: (state: unknown) => void) => {
    ipcRenderer.on('overlay:state', (_event, state) => callback(state));
  }
});
