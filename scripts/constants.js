export const MODULE_ID = "vtt-deck";
export const PROTOCOL = 2;
export const PRO_ID = "vtt-deck-premium";
/** Page de vente de VTT Deck Premium (à remplir : itch.io, Patreon…). Vide = pas de lien. */
export const PRO_URL = "https://www.foundryvtt.store/products/vtt-deck-premium";

/** Couleurs de fond par défaut (identiques aux icônes du plugin) */
export const COLORS = {
	macro: "#4b2d73",
	scene: "#1f5a41",
	token: "#2a2420",
	combat: "#7a2424",
	playlist: "#174e78",
	system: "#3a414c",
	numpad: "#5c2a1c",
	ambiance: "#1d4a52",
	page: "#4a4320",
	sequence: "#3c2a52",
	dial: "#2b2b33",
	character: "#5c1f28",
	pf2e: "#3d2a5c",
	daggerheart: "#6b4a12",
	coc7: "#1d3d3a",
	wfrp4e: "#5b2c14"
};

export const BORDER = {
	active: "#3fbf5f",
	viewed: "#4a8fe0",
	current: "#ffcc33",
	selected: "#ff8c1a",
	alert: "#d94f4f"
};

/** Raccourci de localisation */
export const t = (key, data) =>
	data ? game.i18n.format(`VTTDECK.${key}`, data) : game.i18n.localize(`VTTDECK.${key}`);
