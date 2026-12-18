import { DockView } from "./components/DockView";
import { SettingsView } from "./components/SettingsView";
import { UpdateView } from "./components/UpdateView";

export function App() {
  const params = new URLSearchParams(window.location.search);
  const winFlag = (window as unknown as { __DOCKDO_WINDOW__?: string })
    .__DOCKDO_WINDOW__;
  const isSettings =
    winFlag === "settings" ||
    window.location.pathname.endsWith("settings.html") ||
    params.get("window") === "settings";
  const isUpdate =
    winFlag === "update" ||
    window.location.pathname.endsWith("update.html") ||
    params.get("window") === "update";

  if (isSettings) {
    return <SettingsView />;
  }
  if (isUpdate) {
    return <UpdateView />;
  }
  return <DockView />;
}

export default App;
