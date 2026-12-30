const CELLS = [
	[58, 132], [84, 120], [112, 136], [152, 98], [182, 120], [206, 84], [236, 108], [262, 70], [292, 98], [322, 124], [350, 104], [138, 150], [256, 146],
];

function SharedPicture() {
	return (
		<svg className="start-picture" viewBox="0 0 400 190" role="img" aria-label="Three people's shapes on one picture, each with their name beside it">
			<path d="M-10 128C40 70 92 96 132 60S232 8 286 34s70 66 126 48v120H-10Z" fill="#e6c3d2" />
			<path d="M-10 160c60-42 108-8 160-38s92-52 142-30 70 34 120 26v80H-10Z" fill="#d3a0b8" />
			<g fill="#7d4a78" opacity="0.55">
				{CELLS.map(([x, y]) => (
					<circle key={x} cx={x} cy={y} r="3.5" />
				))}
			</g>
			<g fill="none" strokeWidth="3">
				<path d="M42 112c14-22 62-24 80-4s4 48-28 50-68-20-52-46Z" stroke="#1d6b6b" />
				<rect x="186" y="62" width="74" height="62" stroke="#a04a00" />
				<path d="M296 82l44-14 32 32-20 42-50-8Z" stroke="#4a3fa0" />
			</g>
			<g fill="#fff" fontSize="14" fontWeight="600" textAnchor="middle">
				<rect x="30" y="64" width="94" height="24" rx="5" fill="#1d6b6b" />
				<text x="77" y="81">Amber Otter</text>
				<rect x="173" y="30" width="106" height="24" rx="5" fill="#a04a00" />
				<text x="226" y="47">Copper Heron</text>
				<rect x="286" y="152" width="92" height="24" rx="5" fill="#4a3fa0" />
				<text x="332" y="169">Indigo Hare</text>
			</g>
		</svg>
	);
}

export default SharedPicture;
