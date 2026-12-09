// Types shared by the backend and the web UI.

export interface PanelStatus {
  panel: {
    version: string;
    node: string;
  };
  server: {
    /** RustDedicated.exe is present in the runtime folder. */
    installed: boolean;
    running: boolean;
  };
}
