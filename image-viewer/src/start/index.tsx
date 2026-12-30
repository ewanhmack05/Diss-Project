import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import ToastStack from "../components/toast/ToastStack";
import { ToastContextProvider } from "../context/ToastContext";
import StartPage from "./StartPage";
import { STUDY_PASSWORD } from "./study";

// With the study off, links to here still open the viewer as usual.
if (!STUDY_PASSWORD) window.location.replace(import.meta.env.BASE_URL + window.location.search);
else
	createRoot(document.getElementById("root")!).render(
		<StrictMode>
			<ToastContextProvider>
				<StartPage />
				<ToastStack />
			</ToastContextProvider>
		</StrictMode>,
	);
