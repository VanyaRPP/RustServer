// Gives the panel's page a few things only the Windows app can do (window.rustPanelDesktop).
// The page runs sandboxed: this is all it gets, and main.ts answers only pages from the panel.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DataFolderProgress, DesktopBridge } from '@rust-panel/shared';

const bridge: DesktopBridge = {
  dataFolder: () => ipcRenderer.invoke('data-folder:get'),
  changeDataFolder: (lang) => ipcRenderer.invoke('data-folder:change', lang),
  onDataFolderProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: DataFolderProgress) => listener(progress);
    ipcRenderer.on('data-folder:progress', handler);
    return () => {
      ipcRenderer.removeListener('data-folder:progress', handler);
    };
  },
};

contextBridge.exposeInMainWorld('rustPanelDesktop', bridge);
