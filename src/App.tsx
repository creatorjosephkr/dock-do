import { DockView } from "./components/DockView";
import { SettingsView } from "./components/SettingsView";

export function App() {
  const params = new URLSearchParams(window.location.search);
  const isSettings = params.get("window") === "settings";

  return isSettings ? <SettingsView /> : <DockView />;
}

export default App;
