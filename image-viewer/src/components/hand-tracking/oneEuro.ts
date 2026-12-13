// One Euro filter (Casiez, Roussel and Vogel, CHI 2012): a low-pass filter
// whose cutoff rises with speed, so a still hand stays still and a moving
// one isn't dragged behind. minCutoff sets the jitter when still (lower is
// steadier), beta how fast it opens up when moving (higher is less lag).

interface OneEuroOptions {
	minCutoff: number;
	beta: number;
	dCutoff: number;
}

// From a sweep on synthetic 30fps data (docs/hand-tracking.md): a third of the
// jitter when still, about 5px behind a 300px/s drag. Retune on real recordings.
const DEFAULT_ONE_EURO: OneEuroOptions = { minCutoff: 0.5, beta: 0.02, dCutoff: 1 };

function alpha(cutoff: number, dt: number): number {
	const tau = 1 / (2 * Math.PI * cutoff);
	return 1 / (1 + tau / dt);
}

// Filters one number. t is in seconds.
function oneEuro(options: OneEuroOptions = DEFAULT_ONE_EURO) {
	let last: { t: number; x: number; dx: number } | null = null;
	return {
		filter(x: number, t: number): number {
			if (!last || t <= last.t) {
				last = { t, x, dx: 0 };
				return x;
			}
			const dt = t - last.t;
			const dx = last.dx + alpha(options.dCutoff, dt) * ((x - last.x) / dt - last.dx);
			const cutoff = options.minCutoff + options.beta * Math.abs(dx);
			const filtered = last.x + alpha(cutoff, dt) * (x - last.x);
			last = { t, x: filtered, dx };
			return filtered;
		},
		reset() {
			last = null;
		},
	};
}

// The same filter on x and y.
function oneEuroPoint(options: OneEuroOptions = DEFAULT_ONE_EURO) {
	const fx = oneEuro(options);
	const fy = oneEuro(options);
	return {
		filter: (p: { x: number; y: number }, t: number) => ({ x: fx.filter(p.x, t), y: fy.filter(p.y, t) }),
		reset() {
			fx.reset();
			fy.reset();
		},
	};
}

export { oneEuro, oneEuroPoint, DEFAULT_ONE_EURO };
export type { OneEuroOptions };
