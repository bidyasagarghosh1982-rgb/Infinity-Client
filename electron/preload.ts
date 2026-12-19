import { contextBridge, ipcRenderer } from 'electron';

const api = {
  invoke: (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
  on: (callback: (event: { type: string; payload: any }) => void) => {
    const listener = (_e: unknown, data: { type: string; payload: any }) => callback(data);
    ipcRenderer.on('infinity:event', listener);
    return () => ipcRenderer.removeListener('infinity:event', listener);
  },
  platform: process.platform,
  isElectron: true
};

contextBridge.exposeInMainWorld('infinity', api);
