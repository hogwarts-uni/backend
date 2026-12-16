import { createRoot } from "react-dom/client";
import { AuthPage } from "@/components/AuthPage";

const root = document.getElementById("app");
if (root) {
  createRoot(root).render(<AuthPage initialMode="register" />);
}
