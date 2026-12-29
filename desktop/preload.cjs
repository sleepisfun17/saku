// Runs before every page. The budget itself can only ask where it is and open the screen that changes it. Changing it is
// up to that screen, which is part of the app. main.cjs checks which page is asking.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("sakuConnection", {
    state: () => ipcRenderer.invoke("connection:state"),
    /** `address` is null for the budget on this PC. Resolves to a problem, or to nothing once the budget is opening. */
    open: (address) => ipcRenderer.invoke("connection:open", address),
    change: () => ipcRenderer.invoke("connection:change"),
    /** Goes back to the budget, or tries the server again. */
    back: () => ipcRenderer.invoke("connection:back"),
  });
} else {
  contextBridge.exposeInMainWorld("sakuDesktop", {
    server: () => ipcRenderer.invoke("budget:server"),
    change: () => ipcRenderer.invoke("budget:change"),
  });
}
