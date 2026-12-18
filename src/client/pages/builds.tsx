import { createRoot } from "react-dom/client";
import { BuildsPage } from "@/components/BuildsPage";

const root = document.getElementById("app");
if (root) {
  createRoot(root).render(<BuildsPage />);
}
