import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import RightClicks from "../components/panel/RightClicks";
import ToastStack from "../components/toast/ToastStack";
import { ToastContextProvider } from "../context/ToastContext";
import DocsPage from "./DocsPage";

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<ToastContextProvider>
			<DocsPage />
			<ToastStack />
			<RightClicks />
		</ToastContextProvider>
	</StrictMode>,
);
