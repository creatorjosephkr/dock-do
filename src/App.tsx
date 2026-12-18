import { DockView } from "./components/DockView";
import { SettingsView } from "./components/SettingsView";

export function App() {
  const params = new URLSearchParams(window.location.search);
  const winFlag = (window as unknown as { __DOCKDO_WINDOW__?: string })
    .__DOCKDO_WINDOW__;
  const isSettings =
    winFlag === "settings" ||
    window.location.pathname.endsWith("settings.html") ||
    params.get("window") === "settings";

  return isSettings ? <SettingsView /> : <DockView />;
}

export default App;
