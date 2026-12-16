// Plain values only (no CSS, no React Native imports) so every platform can consume them.

export const colors = {
	light: {
		background: "#ffffff",
		foreground: "#0a0a0a",
		muted: "#f4f4f5",
		mutedForeground: "#71717a",
		border: "#e4e4e7",
		primary: "#208aef",
		primaryForeground: "#ffffff",
		danger: "#dc2626",
	},
	dark: {
		background: "#0a0a0a",
		foreground: "#fafafa",
		muted: "#18181b",
		mutedForeground: "#a1a1aa",
		border: "#27272a",
		primary: "#4da3ff",
		primaryForeground: "#0a0a0a",
		danger: "#f87171",
	},
} as const;

/** 4px grid. */
export const spacing = {
	xs: 4,
	sm: 8,
	md: 16,
	lg: 24,
	xl: 32,
} as const;

export const radii = { sm: 4, md: 8, lg: 12, full: 9999 } as const;

export const fontSizes = { sm: 14, md: 16, lg: 20, xl: 28 } as const;

export type ColorScheme = keyof typeof colors;
export type ColorToken = keyof (typeof colors)["light"];
