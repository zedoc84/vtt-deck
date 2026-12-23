/**
 * Actions de la version gratuite.
 * Chaque action expose :
 *   render(settings, key) -> spec (voir renderer.js)
 *   press(settings, key)  -> exécute l'action dans Foundry
 *   needsPro(settings)    -> true si les réglages demandent une fonction de VTT Deck Premium
 *   hooks: noms de hooks Foundry qui doivent rafraîchir ce type de touche
 *
 * VTT Deck Premium remplace les actions « token » et « combat » par des versions complètes,
 * et fournit les actions « numpad », « ambiance » et « page » (voir api.js → registerAction).
 * Une action marquée « layout: true » est redessinée quand la disposition des touches change
 * (elle peut lire sa position avec api.deck.rank()).
 */
import {
	BORDER, COLORS, t, loc, list, fail, requireGM, canvasReady, tokenImage, panTo, selectAndPan,
	toggleSheet, toggleCombat, visibleTurns, lockedSpec, failPro, safeData, rollsFor, formulaLabel,
	journalOf, noteShown, toggleNote, statusEffectList
} from "./helpers.js";
import { MODULE_ID } from "./constants.js";

/* ------------------------------------------------------------------ */
/*  MACRO                                                              */
/* ------------------------------------------------------------------ */
/** Noms que Foundry donne déjà à la macro, ou dangereux */
const RESERVED_ARGS = new Set(["speaker", "actor", "token", "character", "scope", "event", "this", "arguments", "eval", "__proto__", "prototype", "constructor"]);

/**
 * Paramètres d'une macro, saisis sur la touche : « degats=8; type=feu; critique=oui ».
 * La macro les lit par leur nom (scope.degats). Nombres et oui/non convertis, le reste en texte.
 */
export function macroArgs(text) {
	const out = {};
	for (const part of String(text ?? "").slice(0, 1000).split(";")) {
		if (!part.trim()) continue;
		const i = part.indexOf("=");
		const name = (i < 0 ? part : part.slice(0, i)).trim();
		if (i < 0 || !/^[A-Za-z_$][\w$]{0,40}$/.test(name) || RESERVED_ARGS.has(name)) fail("Errors.MacroArgs", { name });
		const raw = part.slice(i + 1).trim();
		if (raw !== "" && Number.isFinite(Number(raw))) out[name] = Number(raw);
		else if (/^(true|vrai|oui|yes)$/i.test(raw)) out[name] = true;
		else if (/^(false|faux|non|no)$/i.test(raw)) out[name] = false;
		else out[name] = raw;
	}
	return out;
}

const macroAction = {
	hooks: ["createMacro", "updateMacro", "deleteMacro"],
	find(s) {
		return game.macros.get(s.macroId) ?? (s.macroIdName ? game.macros.getName(s.macroIdName) : null);
	},
	render(s) {
		const macro = this.find(s);
		if (!macro) return { icon: "❓", text: [s.macroId ? t("Keys.MacroMissing") : t("Keys.ChooseMacro")], dim: true };
		return { image: macro.img, fit: "contain", text: [macro.name], vars: { name: macro.name } };
	},
	async press(s) {
		const macro = this.find(s);
		if (!macro) fail("Errors.MacroMissing");
		if (macro.canExecute === false) fail("Errors.MacroNoPermission", { name: macro.name });
		await macro.execute(macroArgs(s.macroArgs));
	}
};

/* ------------------------------------------------------------------ */
/*  SCÈNE                                                              */
/* ------------------------------------------------------------------ */
const PRO_SCENE_PRESS = ["levelUp", "levelDown"];

const sceneAction = {
	hooks: ["createScene", "updateScene", "deleteScene", "canvasReady"],
	needsPro(s) {
		return PRO_SCENE_PRESS.includes(s.onPress);
	},
	find(s) {
		return game.scenes.get(s.sceneId) ?? (s.sceneIdName ? game.scenes.getName(s.sceneIdName) : null);
	},
	render(s) {
		if (this.needsPro(s)) return lockedSpec();
		const scene = this.find(s);
		if (!scene) return { icon: "🗺️", text: [t("Keys.ChooseScene")], dim: true };
		const name = scene.navName || scene.name;
		return {
			image: scene.thumb || scene.background?.src || null,
			fit: "cover",
			icon: "🗺️",
			text: [name],
			border: scene.active ? BORDER.active : scene.isView ? BORDER.viewed : null,
			dim: (s.onPress ?? "view") === "navToggle" && !scene.navigation,
			vars: { name }
		};
	},
	async press(s) {
		if (this.needsPro(s)) failPro();
		const scene = this.find(s);
		if (!scene) fail("Errors.SceneMissing");
		switch (s.onPress ?? "view") {
			case "activate":
				requireGM();
				return scene.activate();
			case "config":
				return scene.sheet.render(true);
			case "navToggle":
				requireGM();
				return scene.update({ navigation: !scene.navigation });
			default:
				return scene.view();
		}
	}
};


/* ------------------------------------------------------------------ */
/*  JETON (version gratuite : jeton sélectionné, nom, sélection/fiche)  */
/* ------------------------------------------------------------------ */
const FREE_TOKEN = {
	target: ["selected"],
	display: ["name", "none"],
	onPress: ["select", "pan", "sheet", "none"]
};

const tokenAction = {
	hooks: ["controlToken", "updateToken", "createToken", "deleteToken", "updateActor", "canvasReady"],
	needsPro(s) {
		return Object.entries(FREE_TOKEN).some(([k, ok]) => s[k] !== undefined && s[k] !== "" && !ok.includes(s[k]));
	},
	render(s) {
		if (this.needsPro(s)) return lockedSpec();
		const token = canvasReady() ? canvas.tokens.controlled[0] ?? null : null;
		if (!token) return { icon: "👤", text: [t("Keys.NoToken")], dim: true };
		const doc = token.document;
		const name = doc.name ?? token.actor?.name ?? "?";
		return {
			image: tokenImage(doc, token.actor),
			fit: "cover",
			text: [(s.display ?? "name") === "none" ? null : name],
			dim: !!doc.hidden,
			vars: { name }
		};
	},
	async press(s) {
		if (this.needsPro(s)) failPro();
		const token = canvasReady() ? canvas.tokens.controlled[0] ?? null : null;
		switch (s.onPress ?? "select") {
			case "select":
				return selectAndPan(token);
			case "pan":
				if (!token) fail("Errors.NoTokenOnScene");
				return panTo(token);
			case "sheet":
				if (!token?.actor) fail("Errors.NoToken");
				return toggleSheet(token.actor);
		}
	}
};

/* ------------------------------------------------------------------ */
/*  COMBAT (version gratuite : pilotage du suivi de combat)            */
/* ------------------------------------------------------------------ */
const COMBAT_FN = {
	next: { icon: "⏭️", key: "Keys.NextTurn", gm: false },
	prev: { icon: "⏮️", key: "Keys.PrevTurn", gm: true },
	nextRound: { icon: "⏩", key: "Keys.NextRound", gm: true },
	prevRound: { icon: "⏪", key: "Keys.PrevRound", gm: true },
	start: { icon: "⚔️", key: "Keys.StartCombat", gm: true },
	end: { icon: "🏁", key: "Keys.EndCombat", gm: true },
	rollAll: { icon: "🎲", key: "Keys.RollAll", gm: true },
	rollNPC: { icon: "🎲", key: "Keys.RollNPC", gm: true }
};

const combatAction = {
	hooks: ["createCombat", "updateCombat", "deleteCombat", "combatStart", "combatTurnChange", "createCombatant", "deleteCombatant"],
	/** Fonctions de base, réutilisables par VTT Deck Premium */
	FUNCTIONS: COMBAT_FN,
	needsPro(s) {
		const fn = s.fn ?? "next";
		return fn !== "round" && !(fn in COMBAT_FN);
	},
	render(s) {
		if (this.needsPro(s)) return lockedSpec();
		const combat = game.combat;
		const fn = s.fn ?? "next";
		if (fn === "round") {
			if (!combat) return { big: "—", text: [t("Keys.NoCombat")], dim: true };
			const turns = visibleTurns(combat);
			const idx = combat.combatant ? turns.findIndex((c) => c.id === combat.combatant.id) + 1 : 0;
			return {
				big: combat.started ? `R${combat.round}` : "R0",
				text: [combat.started ? t("Keys.TurnOf", { n: idx || "?", total: turns.length }) : t("Keys.NotStarted")],
				vars: { round: combat.round, turn: idx }
			};
		}
		const def = COMBAT_FN[fn];
		let dim = false;
		if (["next", "prev", "nextRound", "prevRound", "end"].includes(fn)) dim = !combat?.started;
		if (fn === "start") dim = !!combat?.started;
		if (fn === "rollAll" || fn === "rollNPC") dim = !combat;
		return { icon: def.icon, text: [t(def.key)], dim, vars: { round: combat?.round } };
	},
	async press(s) {
		if (this.needsPro(s)) failPro();
		const fn = s.fn ?? "next";
		let combat = game.combat;
		if (fn === "round") {
			ui.sidebar?.expand?.();
			return ui.sidebar?.changeTab?.("combat", "primary");
		}
		if (COMBAT_FN[fn]?.gm) requireGM();
		if (fn === "start") {
			if (!combat) {
				// Pas de rencontre : on la crée à partir des jetons sélectionnés
				const docs = canvasReady() ? canvas.tokens.controlled.map((tk) => tk.document) : [];
				if (!docs.length) fail("Errors.NoCombatNoSelection");
				await toggleCombat(docs);
				combat = game.combat;
			}
			return combat?.startCombat();
		}
		if (!combat) fail("Errors.NoCombat");
		switch (fn) {
			case "next":
				return combat.nextTurn();
			case "prev":
				return combat.previousTurn();
			case "nextRound":
				return combat.nextRound();
			case "prevRound":
				return combat.previousRound();
			case "end":
				return combat.endCombat();
			case "rollAll":
				return combat.rollAll();
			case "rollNPC":
				return combat.rollNPC();
		}
	}
};

/* ------------------------------------------------------------------ */
/*  PLAYLISTS / SONS                                                   */
/* ------------------------------------------------------------------ */
const basename = (p = "") => decodeURIComponent(p.split("/").pop() ?? "").replace(/\.[^.]+$/, "");

const playlistAction = {
	hooks: ["createPlaylist", "updatePlaylist", "deletePlaylist", "createPlaylistSound", "updatePlaylistSound", "deletePlaylistSound"],
	/** Fondu enchaîné entre playlists : fonction de VTT Deck Premium */
	needsPro(s) {
		return (s.mode ?? "playlist") === "playlist" && Number(s.crossfade) > 0;
	},
	find(s) {
		return game.playlists.get(s.playlistId) ?? (s.playlistIdName ? game.playlists.getName(s.playlistIdName) : null);
	},
	render(s) {
		if (this.needsPro(s)) return lockedSpec();
		const mode = s.mode ?? "playlist";
		if (mode === "stopAll") {
			const any = game.playlists.playing?.length > 0;
			return { icon: "⏹️", text: [t("Keys.StopAll")], dim: !any };
		}
		if (mode === "file") {
			return { icon: "🔔", text: [s.src ? basename(s.src) : t("Keys.ChooseFile")], dim: !s.src, badge: s.broadcast === false ? "🎧" : null };
		}
		const pl = this.find(s);
		if (!pl) return { icon: "🎵", text: [t("Keys.ChoosePlaylist")], dim: true };
		if (mode === "sound") {
			const sound = pl.sounds.get(s.soundId) ?? (s.soundIdName ? pl.sounds.getName(s.soundIdName) : null);
			if (!sound) return { icon: "🎵", text: [t("Keys.ChooseSound")], dim: true };
			return {
				icon: sound.playing ? "🔊" : "🔈",
				text: [sound.name],
				border: sound.playing ? BORDER.active : null,
				vars: { name: sound.name }
			};
		}
		return {
			icon: pl.playing ? "🎶" : "🎵",
			text: [pl.name],
			border: pl.playing ? BORDER.active : null,
			badge: pl.playing ? "▶" : null,
			vars: { name: pl.name }
		};
	},
	async press(s) {
		if (this.needsPro(s)) failPro();
		const mode = s.mode ?? "playlist";
		if (mode === "file") {
			if (!s.src) fail("Errors.ChooseFile");
			const volume = Math.max(0, Math.min(100, Number(s.volume ?? 80))) / 100;
			return foundry.audio.AudioHelper.play({ src: s.src, volume, autoplay: true, loop: false }, s.broadcast !== false);
		}
		if (mode === "stopAll") {
			for (const p of game.playlists.playing ?? []) await p.stopAll();
			return;
		}
		const pl = this.find(s);
		if (!pl) fail("Errors.PlaylistMissing");
		if (mode === "sound") {
			const sound = pl.sounds.get(s.soundId) ?? (s.soundIdName ? pl.sounds.getName(s.soundIdName) : null);
			if (!sound) fail("Errors.SoundMissing");
			return sound.playing ? pl.stopSound(sound) : pl.playSound(sound);
		}
		return pl.playing ? pl.stopAll() : pl.playAll();
	}
};

/* ------------------------------------------------------------------ */
/*  SYSTÈME                                                            */
/* ------------------------------------------------------------------ */
const CONTROL_ICONS = {
	tokens: "🧍", token: "🧍", templates: "📐", measure: "📐", tiles: "🖼️", drawings: "✏️", walls: "🧱",
	lighting: "💡", sounds: "🔊", regions: "⬡", notes: "📌"
};
const TAB_ICONS = {
	chat: "💬", combat: "⚔️", scenes: "🗺️", actors: "👥", items: "🎒", journal: "📖", tables: "🎲",
	cards: "🃏", macros: "⚡", playlists: "🎵", compendium: "📚", settings: "⚙️"
};

function activeSidebarTab() {
	return ui.sidebar?.tabGroups?.primary ?? ui.sidebar?.activeTab ?? null;
}

function findControl(name) {
	return list(ui.controls?.controls).find((c) => c.name === name) ?? null;
}

function rollWhisper(mode) {
	if (mode === "gm") return ChatMessage.getWhisperRecipients("GM").map((u) => u.id);
	if (mode === "self") return [game.user.id];
	return [];
}

/** Fonctions Système de la version gratuite (les autres viennent de VTT Deck Premium) */
/** Échappe un texte saisi dans le Stream Deck avant de l'envoyer comme HTML */
export const escapeText = (str) =>
	foundry.utils?.escapeHTML?.(String(str ?? "")) ?? String(str ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* ------------------------------------------------------------------ */
/*  OUTILS DE SÉANCE (gratuits) : vue des joueurs, minuteur, brouillard */
/* ------------------------------------------------------------------ */
/**
 * Minuteurs de ce navigateur, partagés par nom entre les touches (une touche « Remettre à zéro »
 * réglée sur le même nom agit sur le même minuteur). Ils ne survivent pas au rechargement de la page.
 */
const TIMERS = new Map();
let timerTick = null;

const timerName = (s) => String(s.timerName ?? "").trim().slice(0, 20) || "A";
const timerTotal = (s) => Math.round(Math.max(0.1, Math.min(1440, Number(s.minutes ?? 5) || 5)) * 60000);

function timerOf(s) {
	const name = timerName(s);
	let tm = TIMERS.get(name);
	if (!tm) {
		tm = { name, type: "countdown", total: 300000, running: false, startedAt: 0, elapsed: 0, done: false, sound: true };
		TIMERS.set(name, tm);
	}
	// les réglages de la touche « Démarrer / pause » s'appliquent tant que le minuteur n'a pas démarré
	if ((s.timerPress ?? "toggle") === "toggle" && !tm.running && !tm.elapsed) {
		tm.type = s.timerType === "stopwatch" ? "stopwatch" : "countdown";
		tm.total = timerTotal(s);
		tm.sound = s.timerSound !== false;
	}
	return tm;
}

const timerElapsed = (tm, now = Date.now()) => tm.elapsed + (tm.running ? now - tm.startedAt : 0);

/** 75 s → « 1:15 », 3 725 s → « 1:02:05 » */
export function formatDuration(ms, { up = false } = {}) {
	const total = Math.max(0, up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const sec = String(total % 60).padStart(2, "0");
	return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

function redrawSystemKeys() {
	game.modules.get(MODULE_ID)?.api?.deck?.queueType?.("system");
}

function timerFinished(tm) {
	tm.running = false;
	tm.elapsed = tm.total;
	tm.done = true;
	ui.notifications?.info(t("Keys.TimerDone", safeData({ name: tm.name === "A" ? "" : tm.name })).trim());
	if (tm.sound) {
		try {
			foundry.audio.AudioHelper.play({ src: CONFIG.sounds.notification, volume: 0.8, autoplay: true, loop: false }, false);
		} catch {
			/* pas de son : la notification suffit */
		}
	}
}

/** Une seule horloge pour tous les minuteurs, arrêtée dès qu'aucun ne tourne */
function ensureTimerTick() {
	if (timerTick) return;
	timerTick = setInterval(() => {
		const now = Date.now();
		let running = false;
		for (const tm of TIMERS.values()) {
			if (!tm.running) continue;
			if (tm.type === "countdown" && timerElapsed(tm, now) >= tm.total) timerFinished(tm);
			else running = true;
		}
		redrawSystemKeys();
		if (!running) {
			clearInterval(timerTick);
			timerTick = null;
		}
	}, 500);
}

function pressTimer(s) {
	const tm = timerOf(s);
	if ((s.timerPress ?? "toggle") === "reset" || tm.done) {
		Object.assign(tm, { running: false, startedAt: 0, elapsed: 0, done: false });
	} else if (tm.running) {
		tm.elapsed = timerElapsed(tm);
		tm.running = false;
	} else {
		tm.startedAt = Date.now();
		tm.running = true;
		ensureTimerTick();
	}
	redrawSystemKeys();
}

function renderTimer(s) {
	const tm = timerOf(s);
	const el = timerElapsed(tm);
	const countdown = tm.type === "countdown";
	const left = Math.max(0, tm.total - el);
	const shown = formatDuration(countdown ? left : el, { up: !countdown });
	const label = tm.name !== "A" ? tm.name : t(countdown ? "Keys.Timer" : "Keys.Stopwatch");
	const vars = { value: shown, name: tm.name };
	if ((s.timerPress ?? "toggle") === "reset") return { icon: "⏮️", text: [t("Keys.TimerReset"), `${label} · ${shown}`], vars };
	const state = tm.done ? t("Keys.TimerDoneShort") : tm.running ? label : el ? t("Keys.TimerPaused") : label;
	return {
		big: shown,
		text: [state],
		bar: countdown && (tm.running || el) ? { value: left, max: tm.total } : null,
		border: tm.done ? BORDER.alert : tm.running ? BORDER.active : null,
		// en pause : grisé ; prêt à démarrer, en marche ou terminé : normal
		dim: !tm.running && !tm.done && el > 0,
		vars
	};
}

/** Ramène la vue de tous les joueurs sur le centre et le zoom de la vue du MJ */
async function pullPlayersView() {
	requireGM();
	if (!canvasReady()) fail("Errors.SceneMissing");
	const { x, y } = canvas.stage.pivot;
	const zoom = canvas.stage.scale?.x;
	return canvas.ping({ x, y }, { style: CONFIG.Canvas?.pings?.types?.PULL ?? "pull", pull: true, zoom });
}

/** Réinitialise l'exploration du brouillard de la scène, pour tous les joueurs, après confirmation */
async function resetFog() {
	requireGM();
	if (!canvasReady() || !canvas.fog) fail("Errors.SceneMissing");
	const Dialog = foundry.applications?.api?.DialogV2;
	const ok = Dialog
		? await Dialog.confirm({
				window: { title: t("Keys.ResetFogTitle") },
				content: `<p>${t("Keys.ResetFogConfirm", { scene: canvas.scene?.navName || canvas.scene?.name || "" })}</p>`,
				modal: true,
				rejectClose: false
			})
		: false;
	if (ok !== true) return;
	return canvas.fog.reset();
}

const FREE_SYSTEM_FN = ["pause", "control", "sidebar", "roll", "table", "chat", "darkness", "pullView", "timer", "resetFog", "openJournal"];

const systemAction = {
	hooks: ["pauseGame", "renderSceneControls", "activateCanvasLayer", "changeSidebarTab", "collapseSidebar", "updateScene", "canvasReady", "controlToken", "updateActor", "updateUser", "createRollTable", "updateRollTable", "deleteRollTable",
		"createJournalEntry", "updateJournalEntry", "deleteJournalEntry", "updateJournalEntryPage", "renderJournalEntrySheet", "closeJournalEntrySheet"],
	/** Fonctions de base, réutilisables par VTT Deck Premium */
	FUNCTIONS: FREE_SYSTEM_FN,
	needsPro(s) {
		return !FREE_SYSTEM_FN.includes(s.fn ?? "pause");
	},
	render(s) {
		if (this.needsPro(s)) return lockedSpec();
		const fn = s.fn ?? "pause";
		switch (fn) {
			case "pause":
				return {
					icon: game.paused ? "▶️" : "⏸️",
					text: [game.paused ? t("Keys.Resume") : t("Keys.Pause")],
					border: game.paused ? BORDER.alert : null
				};
			case "control": {
				const ctrl = findControl(s.control);
				if (!ctrl) return { icon: "🛠️", text: [t("Keys.ChooseControl")], dim: true };
				const tool = s.tool ? list(ctrl.tools).find((x) => x.name === s.tool) : null;
				const activeCtrl = ui.controls?.control?.name;
				const activeTool = ui.controls?.tool?.name ?? ui.controls?.activeTool;
				const on = activeCtrl === s.control && (!s.tool || activeTool === s.tool);
				return {
					icon: CONTROL_ICONS[s.control] ?? "🛠️",
					text: [loc(ctrl.title), tool ? loc(tool.title) : null],
					border: on ? BORDER.selected : null
				};
			}
			case "sidebar": {
				const tab = s.tab ?? "chat";
				return {
					icon: TAB_ICONS[tab] ?? "📑",
					text: [t(`Tabs.${tab}`)],
					border: activeSidebarTab() === tab ? BORDER.selected : null
				};
			}
			case "roll": {
				const f = formulaLabel(s.formula);
				return { icon: "🎲", text: [f.text || t("Keys.ChooseFormula"), f.name ?? null], dim: !s.formula || !f.ready, vars: { name: f.name ?? "", value: f.text }, badge: s.rollMode === "gm" ? "MJ" : s.rollMode === "self" ? "🔒" : null };
			}
			case "table": {
				const tbl = game.tables.get(s.tableId) ?? (s.tableIdName ? game.tables.getName(s.tableIdName) : null);
				if (!tbl) return { icon: "📜", text: [t("Keys.ChooseTable")], dim: true };
				return { image: tbl.img, fit: "contain", icon: "📜", text: [tbl.name], vars: { name: tbl.name } };
			}
			case "chat":
				return { icon: "💬", text: [s.message || t("Keys.ChooseMessage")], dim: !s.message, badge: s.whisperGM ? "MJ" : null };
			case "darkness": {
				const target = Math.max(0, Math.min(100, Number(s.darkness ?? 100))) / 100;
				const scene = canvasReady() ? canvas.scene : game.scenes.viewed;
				const cur = scene?.environment?.darknessLevel ?? scene?.darkness;
				return {
					icon: target >= 0.5 ? "🌙" : target > 0.1 ? "🌗" : "☀️",
					text: [`${Math.round(target * 100)} %`],
					border: cur !== undefined && Math.abs(cur - target) < 0.01 ? BORDER.current : null,
					vars: { value: Math.round(target * 100) }
				};
			}
			case "pullView":
				return { icon: "🎯", text: [t("Keys.PullView")], dim: !game.user.isGM || !canvasReady() };
			case "timer":
				return renderTimer(s);
			case "resetFog": {
				const scene = canvasReady() ? canvas.scene : null;
				const fogOn = scene ? scene.fog?.exploration ?? scene.fogExploration ?? true : false;
				return { icon: "🌫️", text: [t("Keys.Fog"), t("Keys.FogReset")], dim: !game.user.isGM || !fogOn };
			}
			case "openJournal": {
				// journal ouvert sur cet écran seulement (préparer un lieu, relire ses notes)
				const { entry, page } = journalOf(s);
				if (!entry) return { icon: "📖", text: [t("Keys.ChooseJournal")], dim: true };
				const name = page?.name ?? entry.name;
				return { icon: "📖", text: [name, page ? entry.name : null], border: noteShown(entry, page) ? BORDER.selected : null, vars: { name } };
			}
		}
		return { icon: "❓" };
	},
	async press(s) {
		if (this.needsPro(s)) failPro();
		const fn = s.fn ?? "pause";
		switch (fn) {
			case "pause":
				requireGM();
				return game.togglePause(!game.paused, { broadcast: true });
			case "control": {
				if (!s.control) fail("Errors.ChooseControl");
				if (!canvasReady()) return;
				return ui.controls.activate({ control: s.control, tool: s.tool || undefined });
			}
			case "sidebar": {
				const tab = s.tab ?? "chat";
				ui.sidebar?.expand?.();
				if (ui.sidebar?.changeTab) return ui.sidebar.changeTab(tab, "primary");
				return ui.sidebar?.activateTab?.(tab);
			}
			case "roll": {
				if (!s.formula) fail("Keys.ChooseFormula");
				const mode = s.rollMode ?? "current";
				const flavor = s.label || undefined;
				for (const { roll, speaker } of rollsFor(s.formula)) {
					await roll.evaluate();
					if (mode === "current") await roll.toMessage({ speaker, flavor });
					else
						await ChatMessage.implementation.create({
							speaker,
							flavor,
							rolls: [roll],
							content: String(roll.total),
							sound: CONFIG.sounds.dice,
							whisper: rollWhisper(mode)
						});
				}
				return;
			}
			case "table": {
				const tbl = game.tables.get(s.tableId) ?? (s.tableIdName ? game.tables.getName(s.tableIdName) : null);
				if (!tbl) fail("Errors.TableMissing");
				return tbl.draw();
			}
			case "chat":
				if (!s.message) fail("Keys.ChooseMessage");
				return ChatMessage.implementation.create({
					speaker: ChatMessage.getSpeaker(),
					// texte brut : un profil Stream Deck partagé ne doit pas pouvoir glisser du HTML dans le chat
					content: escapeText(s.message),
					whisper: s.whisperGM ? ChatMessage.getWhisperRecipients("GM").map((u) => u.id) : []
				});
			case "darkness": {
				requireGM();
				const scene = canvasReady() ? canvas.scene : game.scenes.viewed;
				if (!scene) fail("Errors.SceneMissing");
				const target = Math.max(0, Math.min(100, Number(s.darkness ?? 100))) / 100;
				return scene.update({ "environment.darknessLevel": target }, { animateDarkness: 2500 });
			}
			case "pullView":
				return pullPlayersView();
			case "timer":
				return pressTimer(s);
			case "resetFog":
				return resetFog();
			case "openJournal": {
				const { entry, page } = journalOf(s);
				if (!entry) fail("Errors.JournalMissing");
				return toggleNote(entry, page);
			}
		}
	}
};


/* ------------------------------------------------------------------ */
/*  ACTIONS ENTIÈREMENT PREMIUM                                        */
/*  (pavé dégâts/soins, ambiance, page dynamique)                      */
/*  Sans VTT Deck Premium : la touche affiche le cadenas.                  */
/* ------------------------------------------------------------------ */
const proOnlyAction = {
	hooks: [],
	needsPro: () => true,
	render: () => lockedSpec(),
	press: () => failPro(),
	/** molettes du Stream Deck + */
	renderDial: () => ({ title: "VTT Deck", value: `🔒 ${t("Pro.Locked")}`, indicator: { value: 0 }, locked: true }),
	dial: () => failPro()
};

/* ------------------------------------------------------------------ */
/** Actions intégrées (VTT Deck Premium peut en remplacer certaines) */
export const BUILTIN_ACTIONS = {
	macro: macroAction,
	scene: sceneAction,
	token: tokenAction,
	combat: combatAction,
	playlist: playlistAction,
	system: systemAction,
	numpad: { ...proOnlyAction },
	ambiance: { ...proOnlyAction },
	page: { ...proOnlyAction },
	sequence: { ...proOnlyAction },
	dial: { ...proOnlyAction },
	character: { ...proOnlyAction },
	pf2e: { ...proOnlyAction },
	daggerheart: { ...proOnlyAction },
	coc7: { ...proOnlyAction },
	wfrp4e: { ...proOnlyAction }
};

/** Dossiers Foundry d'un type de document, avec leur chemin complet (« Donjon / Niveau 1 ») */
function foldersOf(type) {
	return (game.folders?.contents ?? [])
		.filter((f) => f.type === type)
		.map((f) => {
			const path = [];
			for (let p = f; p; p = p.folder) path.unshift(p.name);
			return { id: f.id, name: path.join(" / ") };
		})
		.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/**
 * Nombres et oui/non de la fiche du jeton sélectionné (ou du personnage du joueur), pour choisir un champ
 * dans une liste au lieu d'écrire son chemin.
 */
function sheetFields() {
	const actor = (canvasReady() ? canvas.tokens.controlled[0]?.actor : null) ?? game.user.character;
	if (!actor || !(game.user.isGM || actor.isOwner)) return [];
	const out = [];
	const walk = (o, path) => {
		for (const [k, v] of Object.entries(o ?? {})) {
			if (out.length >= 600 || k.startsWith("_") || !/^[\w-]+$/.test(k)) continue;
			const p = [...path, k];
			if (typeof v === "number" || typeof v === "boolean")
				out.push({ id: p.join("."), name: `${p.filter((x, i) => i < p.length - 1 || x !== "value").join(".")} = ${typeof v === "boolean" ? t(v ? "Keys.Yes" : "Keys.No") : v}`, group: p[0] });
			else if (v && typeof v === "object" && !Array.isArray(v) && p.length < 7) walk(v, p);
		}
	};
	walk(actor.toObject().system, []);
	return out;
}

export function piData(what, api) {
	const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang);
	switch (what) {
		case "macros":
			return game.macros.contents
				.filter((m) => m.visible ?? true)
				.map((m) => ({ id: m.id, name: m.name, group: m.folder?.name }))
				.sort(byName);
		case "scenes":
			return game.scenes.contents.map((s) => ({ id: s.id, name: s.navName || s.name, group: s.folder?.name })).sort(byName);
		case "actors":
			return game.actors.contents
				.filter((a) => game.user.isGM || a.isOwner)
				.map((a) => ({ id: a.id, name: a.name, group: loc(CONFIG.Actor.typeLabels?.[a.type]) || a.type }))
				.sort(byName);
		case "playlists":
			return game.playlists.contents
				.map((p) => ({
					id: p.id,
					name: p.name,
					group: p.folder?.name,
					sounds: p.sounds.contents.map((x) => ({ id: x.id, name: x.name })).sort(byName)
				}))
				.sort(byName);
		case "statuses":
			return statusEffectList().map((e) => ({ id: e.id, name: loc(e.name ?? e.label) || e.id })).sort(byName);
		case "controls":
			return list(ui.controls?.controls).map((c) => ({
				id: c.name,
				name: loc(c.title) || c.name,
				tools: list(c.tools).map((x) => ({ id: x.name, name: loc(x.title) || x.name }))
			}));
		case "features":
			return { pro: !!api?.pro, proVersion: api?.pro?.version ?? null, version: api?.version };
		case "tables":
			return game.tables.contents.map((x) => ({ id: x.id, name: x.name, group: x.folder?.name })).sort(byName);
		case "macroFolders":
			return foldersOf("Macro");
		case "sceneFolders":
			return foldersOf("Scene");
		case "playlistFolders":
			return foldersOf("Playlist");
		case "actorFolders":
			return foldersOf("Actor");
		case "groupActors":
			// acteurs « groupe » (D&D 5e : group, PF2e : party…)
			return game.actors.contents
				.filter((a) => ["group", "party"].includes(a.type))
				.map((a) => ({ id: a.id, name: a.name }))
				.sort(byName);
		case "weather":
			return Object.entries(CONFIG.weatherEffects ?? {})
				.map(([id, e]) => ({ id, name: loc(e?.label) || id }))
				.sort(byName);
		case "users":
			return game.users.contents.filter((u) => !u.isGM).map((u) => ({ id: u.id, name: u.name })).sort(byName);
		case "fields":
			return sheetFields();
		case "journals":
			return game.journal.contents
				.filter((j) => j.visible ?? true)
				.map((j) => ({
					id: j.id,
					name: j.name,
					group: j.folder?.name,
					pages: (j.pages?.contents ?? []).map((p) => ({ id: p.id, name: p.name }))
				}))
				.sort(byName);
		case "itemTypes": {
			const labels = CONFIG.Item?.typeLabels ?? {};
			const types = Object.keys(labels).length ? Object.keys(labels) : Object.keys(game.system?.documentTypes?.Item ?? {});
			return types.filter((tp) => tp !== "base").map((tp) => ({ id: tp, name: loc(labels[tp]) || tp })).sort(byName);
		}
		case "selectedDoor": {
			// Porte sélectionnée sur la scène (calque des murs) — bouton « Utiliser la sélection » de l'inspecteur
			const walls = canvasReady() ? canvas.walls?.controlled ?? [] : [];
			return walls
				.filter((w) => w.document.door)
				.map((w, i) => ({ id: w.document.id, sceneId: canvas.scene.id, name: `${t("Keys.Door")} ${i + 1} — ${canvas.scene.name}` }));
		}
		case "selectedLight": {
			const lights = canvasReady() ? canvas.lighting?.controlled ?? [] : [];
			return lights.map((l, i) => ({ id: l.document.id, sceneId: canvas.scene.id, name: `${t("Keys.Light")} ${i + 1} — ${canvas.scene.name}` }));
		}
	}
	return [];
}

export function defaultColor(action) {
	return COLORS[action] ?? "#222";
}
