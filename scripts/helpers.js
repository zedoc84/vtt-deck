/**
 * Outils partagés, exposés aux extensions (dont VTT Deck Premium) via
 * game.modules.get("vtt-deck").api.helpers
 */
import { BORDER, COLORS, t } from "./constants.js";

export { BORDER, COLORS, t };

export const getProperty = (o, p) => foundry.utils.getProperty(o, p);
export const loc = (s) => (s ? game.i18n.localize(s) : "");
export const list = (x) => (Array.isArray(x) ? x : Object.values(x ?? {}));

/**
 * États configurés (CONFIG.statusEffects) sous forme de liste. La plupart des systèmes les rangent en liste ;
 * Pathfinder 2e récent (Foundry 14) les range dans un objet indexé par identifiant.
 */
export function statusEffectList() {
	const se = globalThis.CONFIG?.statusEffects;
	if (!se || typeof se !== "object") return [];
	const raw = Array.isArray(se) ? [...se] : Object.entries(se).map(([k, e]) => (e && typeof e === "object" && !e.id ? { ...e, id: k } : e));
	return raw.filter((e) => e && typeof e === "object" && typeof e.id === "string" && e.id);
}

/** Erreur « normale » : affichée en avertissement, pas en erreur rouge */
export class UserError extends Error {}

/** Texte HTML sûr (les notifications de Foundry sont du HTML) */
export const escapeText = (v) =>
	globalThis.foundry?.utils?.escapeHTML?.(String(v ?? "")) ?? String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Valeurs insérées dans un message de notification (noms de documents, réglages de touche…) : échappées */
export const safeData = (data) => (data ? Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === "number" ? v : escapeText(v)])) : data);

export function fail(key, data) {
	throw new UserError(t(key, safeData(data)));
}

export function requireGM() {
	if (!game.user.isGM) fail("Errors.GMOnly");
}

/* ------------------------------------------------------------------ */
/*  Journaux : ouvrir une note sur son propre écran                    */
/* ------------------------------------------------------------------ */
/** Journal et page choisis sur une touche (par identifiant, sinon par nom : profil venu d'un autre monde) */
export function journalOf(s, key = "journalId", pageKey = "pageId") {
	const id = s?.[key];
	const entry = id ? game.journal?.get(id) ?? (s[`${key}Name`] ? game.journal?.getName?.(s[`${key}Name`]) : null) ?? null : null;
	const pid = s?.[pageKey];
	const page = entry && pid ? entry.pages?.get(pid) ?? (s[`${pageKey}Name`] ? entry.pages?.getName?.(s[`${pageKey}Name`]) : null) ?? null : null;
	return { entry, page };
}

/** Le journal est-il ouvert sur cet écran (à cette page, si une page est donnée) ? */
export function noteShown(entry, page = null) {
	const sheet = entry?.sheet;
	if (!sheet?.rendered) return false;
	if (!page) return true;
	return (sheet.pageId ?? page.id) === page.id;
}

/**
 * Ouvre un journal sur cet écran seulement, à la page choisie ; s'il y est déjà, le referme (toggle) ou le ramène devant.
 * Rien n'est montré aux autres joueurs.
 */
export async function toggleNote(entry, page = null, { toggle = true } = {}) {
	if (!entry) return;
	if (!entry.testUserPermission?.(game.user, "OBSERVER") && !entry.visible) fail("Errors.JournalNoAccess");
	const sheet = entry.sheet;
	if (!sheet) return;
	if (noteShown(entry, page) && !sheet.minimized && toggle) return sheet.close();
	if (sheet.minimized) await sheet.maximize?.();
	await sheet.render(true, page ? { pageId: page.id } : {});
	if (page && sheet.pageId !== undefined && sheet.pageId !== page.id) await sheet.goToPage?.(page.id);
	if (typeof sheet.bringToFront === "function") sheet.bringToFront();
	else sheet.bringToTop?.();
}

export const canvasReady = () => !!globalThis.canvas?.ready;

export function tokenImage(doc, actor) {
	return doc?.texture?.src || actor?.img || null;
}

export function panTo(token) {
	if (!token || !canvasReady()) return;
	const { x, y } = token.center;
	canvas.animatePan({ x, y, duration: 250 });
}

export function selectAndPan(token) {
	if (!token) fail("Errors.NoTokenOnScene");
	token.control({ releaseOthers: true });
	panTo(token);
}

export function toggleSheet(actor) {
	const sheet = actor?.sheet;
	if (!sheet) return;
	if (sheet.rendered) sheet.close();
	else sheet.render(true);
}

/** Ajoute ou retire des jetons du combat (crée le combat si besoin) */
export async function toggleCombat(docs) {
	const cls = docs[0]?.constructor;
	const inCombat = docs.filter((d) => d.inCombat);
	const out = docs.filter((d) => !d.inCombat);
	if (inCombat.length) {
		if (cls?.deleteCombatants) await cls.deleteCombatants(inCombat);
		else for (const d of inCombat) await d.toggleCombatant?.();
	}
	if (out.length) {
		if (cls?.createCombatants) await cls.createCombatants(out);
		else for (const d of out) await d.toggleCombatant?.();
	}
}

/* ------------------------------------------------------------------ */
/*  Dés avec les valeurs du personnage (1d20 + @abilities.str.mod)     */
/* ------------------------------------------------------------------ */
const FORMULA_REF = /@([a-z.0-9_-]+)/gi;
const MAX_ROLLERS = 20;

/** Qui lance : les jetons sélectionnés que l'utilisateur possède, sinon son personnage */
function rollers() {
	const tokens = canvasReady() ? canvas.tokens.controlled.filter((tk) => tk.actor && (game.user.isGM || tk.actor.isOwner)) : [];
	if (tokens.length) return tokens.slice(0, MAX_ROLLERS).map((tk) => ({ actor: tk.actor, token: tk.document }));
	return game.user.character ? [{ actor: game.user.character, token: undefined }] : [];
}

const refValue = (data, path) => {
	const v = getProperty(data, path.replace(/\.+$/, ""));
	return v === undefined || v === null || typeof v === "object" ? null : v;
};

/**
 * Lancers à faire pour une formule : un seul sans « @ » ; avec « @ », un par jeton sélectionné
 * (ou pour le personnage du joueur), avec les valeurs de sa fiche.
 */
export function rollsFor(formula) {
	const text = String(formula ?? "");
	const paths = [...text.matchAll(FORMULA_REF)].map((m) => m[1]);
	if (!paths.length) return [{ roll: new Roll(text), speaker: ChatMessage.getSpeaker() }];
	const who = rollers();
	if (!who.length) fail("Errors.FormulaNoActor");
	return who.map(({ actor, token }) => {
		const data = actor.getRollData?.() ?? {};
		for (const path of paths) if (refValue(data, path) === null) fail("Errors.FormulaValue", { path: `@${path}`, name: token?.name ?? actor.name });
		return { roll: new Roll(text, data), speaker: ChatMessage.getSpeaker({ actor, token }) };
	});
}

/** Formule telle qu'elle sera lancée, pour la touche : « 1d20 + 3 ». Sans personnage : « 1d20 + mod » */
export function formulaLabel(formula) {
	const text = String(formula ?? "");
	if (!text.includes("@")) return { text, ready: true };
	const [first] = rollers();
	const data = first?.actor.getRollData?.() ?? null;
	let ready = !!data;
	const shown = text.replace(FORMULA_REF, (m, path) => {
		const v = data ? refValue(data, path) : null;
		if (v !== null) return `${v}`;
		ready = false;
		return path.split(".").filter(Boolean).pop() ?? m;
	});
	return { text: shown.replace(/\+\s*-/g, "-"), ready, name: first?.token?.name ?? first?.actor.name ?? null };
}

/** Combattants visibles par l'utilisateur, dans l'ordre d'initiative */
export function visibleTurns(combat) {
	return (combat?.turns ?? []).filter((c) => game.user.isGM || c.visible);
}

/** Touche verrouillée : la fonction demandée fait partie de VTT Deck Premium (module payant) */
export function lockedSpec() {
	return { locked: true, icon: "🔒", text: [t("Pro.Locked")], bg: "#3b2f12", badge: "★", badgeColor: "rgba(200,140,20,.95)" };
}

/** Fonction de VTT Deck Premium demandée sans le module payant (affichée comme une UserError, avec le lien vers la boutique) */
export class ProError extends UserError {}

export function failPro() {
	throw new ProError(t("Pro.Required"));
}

/** Empreinte SHA-256 d'un texte (ex. reconnaître un script déjà approuvé) */
export { sha256 } from "./hmac.js";
