import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { STUDY_MAX_EDITORS } from "./start/study";

// The backends are proxied through the page's own server (see
// vite.config.ts), so this works from localhost, the LAN or the VPN without
// anything but port 5173 being reachable. Deployed, each service has its own
// address, set when it's built (see infra/deploy.py).
const backend = window.location.origin;
const env = import.meta.env;

// Available slide IDs, from tiler/data/ (each id.mrxs + a same-named
// companion folder):
//   000  CMU-1 (1/16 downsample) - H&E brightfield, 7436x15494
//   001  Mirax2-Fluorescence-1   - 3-channel fluorescence
//   002  Mirax2-Fluorescence-2   - 3-channel fluorescence
//   003  HPS stain, brightfield   - HPS brightfield, 101832x219976
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<App
			source={"003"}
			tilerServiceUrl={env.VITE_TILER_URL ?? `${backend}/tiler`}
			annotationStoreUrl={env.VITE_ANNOTATION_STORE_URL ?? `${backend}/store`}
			realtimeHubUrl={env.VITE_REALTIME_HUB_URL ?? `${backend}/hub`}
			messagingUrl={env.VITE_MESSAGING_URL ?? `${backend}/messaging`}
			docsUrl={`${env.BASE_URL}docs.html`}
			auth={{ authority: `${env.VITE_KEYCLOAK_URL ?? `${backend}/auth`}/realms/diss`, clientId: "image-viewer" }}
			options={{
				fontSize: "11px",
				maxEditors: STUDY_MAX_EDITORS ?? 6,
				editPolicy: "lastWriteWins",
				tools: ["fullscreen", "gallery", "annotations", "cellcount", "rotate", "depth", "ruler", "adjustments", "realtime", "collections", "messages"],
			}}
			on={env.DEV ? (event, payload) => console.log(event, payload) : undefined}
		/>
	</StrictMode>,
);
