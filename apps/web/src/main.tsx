import { createRoot } from "react-dom/client";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./common/context/ToastContext";
import { AppearanceProvider } from "./common/context/AppearanceContext";
import { App } from "./App";
import "./style.css";

createRoot(document.getElementById("app")!).render(
  <ToastProvider>
    <AuthProvider>
      <AppearanceProvider>
        <App />
      </AppearanceProvider>
    </AuthProvider>
  </ToastProvider>,
);
