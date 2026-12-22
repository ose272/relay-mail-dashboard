import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { MarketingHome } from "./pages/MarketingHome";
import { LegalPage } from "./pages/PublicPages";
import "./styles.css";
import "./uploaded/theme.css";

createRoot(document.getElementById("root")!).render(
  <BrowserRouter
    future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
  >
    <Routes>
      <Route path="/legal/*" element={<LegalPage hosted />} />
      <Route path="*" element={<MarketingHome hosted />} />
    </Routes>
  </BrowserRouter>,
);
