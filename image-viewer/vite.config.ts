/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig, type ProxyOptions } from "vite";
import { KEYCLOAK_PATHS } from "./keycloakPaths.ts";
import { countProxy, Traffic, trafficPlugin } from "./traffic.ts";

// Every backend goes through this server, so other machines (e.g. over the
// VPN) only need to reach port 5173. The services themselves can stay on
// localhost and nothing else needs opening in the firewall.
function to(target: string, prefix: string, ws = false): ProxyOptions {
	return { target, ws, changeOrigin: true, rewrite: (path) => path.slice(prefix.length) };
}

// TILER_URL points it at another tiler - e.g. one started with a volume, on
// another port, without stopping the usual one.
const tilerUrl = process.env.TILER_URL ?? "http://localhost:5095";

const proxy: Record<string, ProxyOptions> = {
	"/tiler": to(tilerUrl, "/tiler"),
	"/store": to("http://localhost:5252", "/store"),
	"/messaging": to("http://localhost:5260", "/messaging"),
	// xfwd - the hub limits guest passes per browser, so it needs to know
	// which one it is rather than seeing this server for everyone.
	"/hub": { ...to("http://localhost:5180", "/hub", true), xfwd: true },
	// Keycloak (see auth/) - already served under /auth, so no rewrite. The
	// Host and X-Forwarded-* headers go through as the browser sent them, so
	// Keycloak's links and token issuer use the address the viewer was
	// opened on (localhost, LAN or VPN) rather than localhost:8080.
	[KEYCLOAK_PATHS]: { target: "http://localhost:8080", changeOrigin: false, xfwd: true },
};

// Set by run_all.py --network, which shows what goes through here.
const traffic = process.env.VIEWER_TRAFFIC ? new Traffic() : null;
if (traffic) for (const [prefix, options] of Object.entries(proxy)) options.configure = countProxy(traffic, prefix.match(/\w+/)![0]);

// https://vite.dev/config/
// HTTPS (a self-signed certificate - the browser warns once) because
// sign-in uses the browser's crypto, which only works on https or
// localhost - over plain http the VPN address couldn't sign in at all.
// `npm run dev:http` (mode "http") skips it, for localhost only - no
// certificate warning, and for browsers that won't accept one at all.
export default defineConfig(({ mode }) => ({
	plugins: [react(), mode !== "http" && basicSsl(), traffic && trafficPlugin(traffic)],
	server: { proxy },
	// The viewer, the documentation page and the study's start page - apart, so none loads another's code.
	build: { rolldownOptions: { input: ["index.html", "docs.html", "start.html"] } },
	// The same address as the dev server, so links and bookmarks work on both.
	preview: { proxy, port: 5173, strictPort: true },
	// Vitest hands back an empty string for CSS it isn't told to process, ?raw
	// too. Only the ?raw imports are, so a test can read a stylesheet's rules.
	test: { css: { include: [/\.css\?raw$/] } },
}));
