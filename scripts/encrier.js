/**
 * L'Encrier du Cartographe dans la version gratuite.
 *  - bouton dans l'onglet Scènes (MJ seulement, masquable)
 *  - fenêtre d'aperçu avec quelques cartes et le lien vers la boutique Foundry
 *  - une carte offerte, créée dans le monde à la demande
 *  - une seule annonce dans le chat, murmurée au MJ après la mise à jour
 * Avec VTT Deck Premium 1.9 ou plus, rien de tout cela n'apparaît : Premium apporte le vrai bouton.
 * Le générateur n'est pas ici : seulement des images (assets/encrier) et une scène toute faite.
 */
import { MODULE_ID, PRO_URL, t } from "./constants.js";

/** Première version de VTT Deck Premium qui contient L'Encrier */
export const ENCRIER_MIN = "1.9";
/** À changer pour une prochaine annonce : chaque valeur n'est annoncée qu'une fois par navigateur */
const NEWS_ID = "encrier";

const ASSETS = `modules/${MODULE_ID}/assets/encrier`;
const PREVIEWS = ["apercu-1", "apercu-2", "apercu-3", "apercu-4"];

const route = (path) => foundry.utils.getRoute(path);
const getApi = () => game.modules.get(MODULE_ID)?.api;

/** "offer" : sans Premium · "update" : Premium trop ancien · "owned" : L'Encrier est déjà là */
export function encrierState() {
	const pro = getApi()?.pro;
	if (!pro) return "offer";
	// version d'essai de Premium qui contient déjà L'Encrier : jamais deux boutons
	if (game.modules.get("vtt-deck-premium")?.api?.encrier || !/^\d/.test(pro.version)) return "owned";
	return foundry.utils.isNewerVersion(ENCRIER_MIN, pro.version) ? "update" : "owned";
}

/* ---------- Carte offerte ---------- */

/** Données de création d'une scène. En v14, le fond n'est plus sur la scène mais sur son premier niveau. */
export function sampleSceneData(sample, generation, lang) {
	const background = { src: `${ASSETS}/${sample.image}` };
	const data = {
		name: sample.name[lang] ?? sample.name.en,
		width: sample.width,
		height: sample.height,
		padding: sample.padding ?? 0,
		grid: sample.grid,
		...(sample.environment ? { environment: sample.environment } : {}),
		walls: sample.walls ?? [],
		lights: sample.lights ?? [],
		flags: { [MODULE_ID]: { encrierSample: true } }
	};
	if (generation >= 14) data.levels = [{ name: data.name, background }];
	else data.background = background;
	return data;
}

async function openSample() {
	// Déjà créée dans ce monde : on l'affiche. view() ne déplace pas les joueurs.
	let scene = game.scenes.find((s) => s.getFlag(MODULE_ID, "encrierSample"));
	if (!scene) {
		const res = await fetch(route(`${ASSETS}/carte-offerte.json`));
		if (!res.ok) throw new Error(`carte-offerte.json : ${res.status}`);
		const data = sampleSceneData(await res.json(), game.release.generation, game.i18n.lang);
		scene = await CONFIG.Scene.documentClass.create(data);
		if (!scene) return;
		ui.notifications.info(t("Encrier.SampleAdded", { scene: scene.name }));
	}
	await scene.view();
}

/* ---------- Fenêtre d'aperçu ---------- */

export class EncrierApp extends foundry.applications.api.ApplicationV2 {
	static DEFAULT_OPTIONS = {
		id: "vtt-deck-encrier",
		tag: "div",
		classes: ["vtt-deck-encrier"],
		window: { title: "VTTDECK.Encrier.Name", icon: "fa-solid fa-map", resizable: false },
		position: { width: 560, height: "auto" },
		actions: {
			sample: EncrierApp.#onSample,
			store: EncrierApp.#onStore,
			hide: EncrierApp.#onHide
		}
	};

	async _renderHTML() {
		const update = encrierState() === "update";
		const suffix = game.i18n.lang === "fr" ? "" : "-en";
		const previews = PREVIEWS.map(
			(p, i) => `<figure><img src="${route(`${ASSETS}/${p}${suffix}.webp`)}" alt="${t(`Encrier.Preview${i + 1}`)}"><figcaption>${t(`Encrier.Preview${i + 1}`)}</figcaption></figure>`
		).join("");
		return `
		<section class="vtt-deck-encrier-body">
			<p class="lead">${t("Encrier.Lead")}</p>
			<div class="previews">${previews}</div>
			<p>${t(update ? "Encrier.Update" : "Encrier.Offer")}</p>
			<footer class="form-footer">
				<button type="button" data-action="sample"><i class="fa-solid fa-gift"></i> ${t("Encrier.Sample")}</button>
				${update ? "" : `<button type="button" class="store" data-action="store"><i class="fa-solid fa-cart-shopping"></i> ${t("Pro.OfferStore")}</button>`}
			</footer>
			<p class="hide"><a data-action="hide">${t("Encrier.Hide")}</a></p>
		</section>`;
	}

	_replaceHTML(result, content) {
		content.innerHTML = result;
	}

	static async #onSample(event, target) {
		target.disabled = true;
		try {
			await openSample();
			this.close();
		} catch (err) {
			console.error("VTT Deck | carte offerte", err);
			ui.notifications.error(t("Encrier.SampleError"));
			target.disabled = false;
		}
	}

	static #onStore() {
		window.open(PRO_URL, "_blank", "noopener");
	}

	static async #onHide() {
		await game.settings.set(MODULE_ID, "encrierButton", false);
		ui.notifications.info(t("Encrier.Hidden"));
		this.close();
	}
}

const openEncrier = () => new EncrierApp().render({ force: true });

/* ---------- Bouton de l'onglet Scènes ---------- */

function addButton(app, html) {
	const root = html instanceof HTMLElement ? html : html?.[0];
	if (!root) return;
	root.querySelector(".vtt-deck-encrier-button")?.remove();
	if (!game.user.isGM || !game.settings.get(MODULE_ID, "encrierButton") || encrierState() === "owned") return;
	const button = document.createElement("button");
	button.type = "button";
	button.className = "vtt-deck-encrier-button";
	button.innerHTML = `<i class="fa-solid fa-map"></i> <span>${t("Encrier.Button")}</span>`;
	button.addEventListener("click", openEncrier);
	const header = root.querySelector(".directory-header");
	const actions = header?.querySelector(".header-actions");
	if (actions) actions.after(button);
	else (header ?? root).prepend(button);
}

/* ---------- Annonce unique ---------- */

async function announce() {
	if (!game.user.isGM || game.settings.get(MODULE_ID, "newsSeen") === NEWS_ID) return;
	await game.settings.set(MODULE_ID, "newsSeen", NEWS_ID);
	// Première installation (pas encore appairée) : ce n'est pas une nouveauté pour cette personne.
	if (!game.settings.get(MODULE_ID, "pairingCode")) return;
	// « Ne plus proposer » a été choisi dans la fenêtre Premium : on n'insiste pas.
	if (!game.settings.get(MODULE_ID, "proOffer")) return;
	const state = encrierState();
	if (state === "owned") return;
	await CONFIG.ChatMessage.documentClass.create({
		whisper: [game.user.id],
		speaker: { alias: "VTT Deck" },
		content: `<p><strong>${t("Encrier.NewsTitle")}</strong></p><p>${t(state === "update" ? "Encrier.NewsUpdate" : "Encrier.NewsText")}</p><p><a class="vtt-deck-encrier-open"><i class="fa-solid fa-map"></i> ${t("Encrier.NewsLink")}</a></p>`
	});
}

/* ---------- Branchement (appelé par main.js) ---------- */

export function initEncrier() {
	game.settings.register(MODULE_ID, "encrierButton", {
		name: "VTTDECK.Settings.EncrierButton.Name",
		hint: "VTTDECK.Settings.EncrierButton.Hint",
		scope: "client",
		config: true,
		type: Boolean,
		default: true,
		onChange: () => ui.scenes?.render()
	});
	game.settings.register(MODULE_ID, "newsSeen", { scope: "client", config: false, type: String, default: "" });

	Hooks.on("renderSceneDirectory", addButton);
	Hooks.on("renderChatMessageHTML", (message, html) => {
		html.querySelector(".vtt-deck-encrier-open")?.addEventListener("click", openEncrier);
	});
	Hooks.once("ready", () => {
		// Le réglage du bouton ne concerne que le MJ sans L'Encrier
		const setting = game.settings.settings.get(`${MODULE_ID}.encrierButton`);
		if (setting && (!game.user.isGM || encrierState() === "owned")) setting.config = false;
		announce().catch((err) => console.error("VTT Deck | annonce", err));
	});
}
