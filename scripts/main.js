/**
 * VTT Deck — module Foundry VTT (v13 / v14)
 * Relie Foundry au plugin Stream Deck « VTT Deck » (com.vttdeck.foundry).
 */
import { MODULE_ID } from "./constants.js";
import { createApi } from "./api.js";
import { BUILTIN_ACTIONS } from "./actions.js";
import { Deck } from "./deck.js";
import { StatusApp } from "./status-app.js";
import { initEncrier } from "./encrier.js";

Hooks.once("init", () => {
	const restart = () => game.modules.get(MODULE_ID)?.api?.restart();

	game.settings.registerMenu(MODULE_ID, "status", {
		name: "VTTDECK.Settings.Status.Name",
		label: "VTTDECK.Settings.Status.Label",
		hint: "VTTDECK.Settings.Status.Hint",
		icon: "fa-solid fa-table-cells",
		type: StatusApp,
		restricted: false
	});

	game.settings.register(MODULE_ID, "enabled", {
		name: "VTTDECK.Settings.Enabled.Name",
		hint: "VTTDECK.Settings.Enabled.Hint",
		scope: "client",
		config: true,
		type: String,
		choices: {
			auto: "VTTDECK.Settings.Enabled.auto",
			on: "VTTDECK.Settings.Enabled.on",
			off: "VTTDECK.Settings.Enabled.off"
		},
		default: "auto",
		onChange: restart
	});

	game.settings.register(MODULE_ID, "host", {
		name: "VTTDECK.Settings.Host.Name",
		hint: "VTTDECK.Settings.Host.Hint",
		scope: "client",
		config: true,
		type: String,
		default: "127.0.0.1",
		onChange: restart
	});

	game.settings.register(MODULE_ID, "pairingCode", {
		name: "VTTDECK.Settings.PairingCode.Name",
		hint: "VTTDECK.Settings.PairingCode.Hint",
		scope: "client",
		config: true,
		type: String,
		default: "",
		onChange: restart
	});

	game.settings.register(MODULE_ID, "port", {
		name: "VTTDECK.Settings.Port.Name",
		hint: "VTTDECK.Settings.Port.Hint",
		scope: "client",
		config: true,
		type: Number,
		default: 3006,
		onChange: restart
	});

	game.settings.register(MODULE_ID, "notify", {
		name: "VTTDECK.Settings.Notify.Name",
		hint: "VTTDECK.Settings.Notify.Hint",
		scope: "client",
		config: true,
		type: Boolean,
		default: true
	});

	// Fenêtre « VTT Deck Premium » au premier appui sur une touche verrouillée (MJ) ; « Ne plus proposer » la coupe
	game.settings.register(MODULE_ID, "proOffer", {
		scope: "client",
		config: false,
		type: Boolean,
		default: true
	});

	// L'Encrier du Cartographe : bouton, aperçu, carte offerte, annonce unique
	initEncrier();

	// API disponible dès l'init, pour que les extensions puissent s'y greffer
	const api = createApi(BUILTIN_ACTIONS);
	game.modules.get(MODULE_ID).api = api;
	Hooks.callAll("vttDeck.init", api);
});

Hooks.once("ready", () => {
	const api = game.modules.get(MODULE_ID).api;
	api.deck = new Deck(api);
	api.deck.start();
	console.log(
		`VTT Deck | prêt (v${api.version}${api.pro ? `, Pro ${api.pro.version}` : ""}) — connexion ${api.deck.shouldConnect ? "activée" : "désactivée"} sur ce navigateur`
	);
});
