import { forgetStoredSound, playStoredSound } from './player';
import { SOUND_SLOTS } from './slots';

type SlotPlayback = {
	enabled: boolean;
	volume: number;
	file: string;
};

type PlaybackConfig = {
	master: boolean;
	slots: Record<string, SlotPlayback>;
};

type WebpackRequire = {
	c?: Record<string, { exports?: unknown }>;
};

const EMPTY_CONFIG: PlaybackConfig = { master: true, slots: {} };
const RETRY_LIMIT = 40;
const RETRY_MS = 500;
const DUPLICATE_WINDOW_MS = 400;

const eTypeToSlot = new Map<number, string>();
const navNameToSlot = new Map<string, string>();
const urlSlots: { id: string; pattern: RegExp }[] = [];

for (const slot of SOUND_SLOTS) {
	for (const eType of slot.eTypes) eTypeToSlot.set(eType, slot.id);
	for (const name of slot.navSounds) navNameToSlot.set(name, slot.id);
	if (slot.urlPattern) urlSlots.push({ id: slot.id, pattern: slot.urlPattern });
}

let current = EMPTY_CONFIG;
const knownFiles = new Map<string, string>();
const lastHandled = new Map<string, number>();
let started = false;
let loggedReady = false;
let loggedMissing = false;

function parseConfig(raw: unknown): PlaybackConfig | null {
	let value: unknown = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch {
			return null;
		}
	}
	if (!value || typeof value !== 'object') return null;
	const config = value as PlaybackConfig;
	if (typeof config.master !== 'boolean' || !config.slots || typeof config.slots !== 'object') return null;
	return config;
}

function applyConfig(next: PlaybackConfig): void {
	for (const slot of SOUND_SLOTS) {
		const file = next.slots[slot.id]?.file ?? '';
		if (knownFiles.get(slot.id) !== file) {
			forgetStoredSound(slot.id);
			knownFiles.set(slot.id, file);
		}
	}
	current = next;
}

/** Reload which plugin copies should play. Safe to call after a setting changes. */
export function refreshPlaybackConfig(): void {
	backend
		.getPlaybackConfig()
		.then((raw) => {
			const next = parseConfig(raw);
			if (next) applyConfig(next);
		})
		.catch((error: unknown) => {
			console.warn('[Replace Sounds] Could not read stored sounds', error);
		});
}

function replacementFor(slotId: string): { volume: number } | null {
	if (!current.master) return null;
	const slot = current.slots[slotId];
	if (!slot?.enabled || !slot.file) return null;
	return { volume: typeof slot.volume === 'number' ? slot.volume : 100 };
}

/**
 * Returns true when the caller should skip Steam's sound.
 * A second trigger for the same notification (nav sound plus a direct URL)
 * is swallowed so the stored copy plays once.
 */
function tryReplace(slotId: string, fallback: () => void): boolean {
	const replacement = replacementFor(slotId);
	if (!replacement) return false;
	const now = Date.now();
	const previous = lastHandled.get(slotId) ?? 0;
	if (now - previous < DUPLICATE_WINDOW_MS) return true;
	lastHandled.set(slotId, now);
	playStoredSound(slotId, replacement.volume)
		.then((played) => {
			if (played) return;
			lastHandled.delete(slotId);
			fallback();
		})
		.catch(() => {
			lastHandled.delete(slotId);
			fallback();
		});
	return true;
}

function slotForNotification(notification: unknown): string | null {
	if (!notification || typeof notification !== 'object') return null;
	const record = notification as Record<string, unknown>;
	const value = record.eType ?? record.type ?? record.nType;
	if (typeof value !== 'number') return null;
	return eTypeToSlot.get(value) ?? null;
}

function slotForNav(navEnum: Record<string, unknown> | null, type: unknown): string | null {
	if (!navEnum) return null;
	for (const [name, slotId] of navNameToSlot) {
		if (navEnum[name] === type) return slotId;
	}
	return null;
}

function slotForUrl(url: unknown): string | null {
	if (typeof url !== 'string') return null;
	for (const entry of urlSlots) {
		if (entry.pattern.test(url)) return entry.id;
	}
	return null;
}

function captureRequire(): WebpackRequire | null {
	const windowRecord = window as unknown as Record<string, unknown>;
	for (const name of Object.getOwnPropertyNames(window)) {
		if (!name.startsWith('webpackChunk')) continue;
		const chunk = windowRecord[name];
		if (!Array.isArray(chunk)) continue;
		let requireRef: WebpackRequire | null = null;
		try {
			chunk.push([
				[Math.random().toString(36).slice(2)],
				{},
				(requireFn: WebpackRequire) => {
					requireRef = requireFn;
				},
			]);
		} catch {
			continue;
		}
		if (requireRef?.c) return requireRef;
	}
	return null;
}

function findExport(requireRef: WebpackRequire, predicate: (value: unknown) => boolean): unknown {
	const cache = requireRef.c;
	if (!cache) return null;
	for (const id of Object.keys(cache)) {
		let exportsValue: unknown;
		try {
			exportsValue = cache[id]?.exports;
		} catch {
			continue;
		}
		if (!exportsValue || typeof exportsValue !== 'object') continue;
		if (predicate(exportsValue)) return exportsValue;
		const record = exportsValue as Record<string, unknown>;
		const fallback = record.default;
		if (fallback && fallback !== exportsValue && predicate(fallback)) return fallback;
		for (const key of Object.keys(record)) {
			let nested: unknown;
			try {
				nested = record[key];
			} catch {
				continue;
			}
			if (nested && predicate(nested)) return nested;
		}
	}
	return null;
}

type OriginalCall = ((this: unknown, ...args: unknown[]) => unknown) & { __replaceSounds?: boolean };

function wrapMethod(target: object, method: string, factory: (original: OriginalCall) => OriginalCall): boolean {
	const record = target as Record<string, unknown>;
	const original = record[method];
	if (typeof original !== 'function') return false;
	const current = original as OriginalCall;
	if (current.__replaceSounds) return true;
	const wrapped = factory(current);
	wrapped.__replaceSounds = true;
	record[method] = wrapped;
	return true;
}

function wrapNotificationStore(store: object): boolean {
	const wrap = (target: object) =>
		wrapMethod(target, 'PlayNotificationSound', (original) => {
			return function (this: unknown, notification: unknown, ...rest: unknown[]) {
				const slotId = slotForNotification(notification);
				const fallback = () => original.call(this, notification, ...rest);
				if (slotId && tryReplace(slotId, fallback)) return undefined;
				return fallback();
			};
		});
	let wrapped = wrap(store);
	const proto = Object.getPrototypeOf(store);
	if (proto && proto !== Object.prototype) wrapped = wrap(proto) || wrapped;
	return wrapped;
}

function wrapNav(manager: object, navEnum: Record<string, unknown> | null): boolean {
	return wrapMethod(manager, 'PlayNavSound', (original) => {
		return function (this: unknown, type: unknown, ...rest: unknown[]) {
			const slotId = slotForNav(navEnum, type);
			const fallback = () => original.call(this, type, ...rest);
			if (slotId && tryReplace(slotId, fallback)) return undefined;
			return fallback();
		};
	});
}

function wrapAudioMethod(target: object, method: string): boolean {
	return wrapMethod(target, method, (original) => {
		return function (this: unknown, url: unknown, ...rest: unknown[]) {
			const slotId = slotForUrl(url);
			const fallback = () => original.call(this, url, ...rest);
			if (slotId && tryReplace(slotId, fallback)) return undefined;
			return fallback();
		};
	});
}

function wrapAudioUrl(target: object): boolean {
	const wrap = (candidate: object) => {
		const url = wrapAudioMethod(candidate, 'PlayAudioURL');
		const repeats = wrapAudioMethod(candidate, 'PlayAudioURLWithRepeats');
		return url || repeats;
	};
	let wrapped = wrap(target);
	const proto = Object.getPrototypeOf(target);
	if (proto && proto !== Object.prototype) wrapped = wrap(proto) || wrapped;
	return wrapped;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object';
}

function steamWindows(): unknown[] {
	const windows: unknown[] = [window];
	try {
		if (window.opener) windows.push(window.opener);
	} catch {
		// A cross-origin opener cannot be inspected. The shared Steam window is checked above.
	}
	return windows;
}

function directStores(): object[] {
	const stores: object[] = [];
	for (const candidate of steamWindows()) {
		if (!isRecord(candidate)) continue;
		const store = candidate.NotificationStore;
		if (isRecord(store) && typeof store.PlayNotificationSound === 'function') stores.push(store);
	}
	return stores;
}

/** Friend messages, online, and in-game sounds play through this manager, not the toast nav path. */
function directAudioManagers(): object[] {
	const found: object[] = [];
	const addManager = (candidate: unknown) => {
		if (!isRecord(candidate)) return;
		if (typeof candidate.PlayAudioURL === 'function' || typeof candidate.PlayAudioURLWithRepeats === 'function') {
			found.push(candidate);
		}
		const nested = candidate.AudioPlaybackManager;
		if (isRecord(nested) && (typeof nested.PlayAudioURL === 'function' || typeof nested.PlayAudioURLWithRepeats === 'function')) {
			found.push(nested);
		}
	};
	for (const candidate of steamWindows()) {
		if (!isRecord(candidate)) continue;
		addManager(candidate.g_FriendsUIApp);
		addManager(candidate.GamepadUIAudio);
	}
	return found;
}

function collectAudioTargets(requireRef: WebpackRequire): object[] {
	const found: object[] = [];
	const consider = (value: unknown) => {
		if (!isRecord(value) && typeof value !== 'function') return;
		const record = value as Record<string, unknown>;
		if (typeof record.PlayAudioURL === 'function' || typeof record.PlayAudioURLWithRepeats === 'function') found.push(record);
		if (typeof value === 'function') {
			const prototype = (value as { prototype?: unknown }).prototype;
			if (
				isRecord(prototype) &&
				(typeof prototype.PlayAudioURL === 'function' || typeof prototype.PlayAudioURLWithRepeats === 'function')
			) {
				found.push(prototype);
			}
		}
	};
	const cache = requireRef.c ?? {};
	for (const id of Object.keys(cache)) {
		let exportsValue: unknown;
		try {
			exportsValue = cache[id]?.exports;
		} catch {
			continue;
		}
		if (!isRecord(exportsValue)) continue;
		consider(exportsValue);
		consider(exportsValue.default);
		for (const key of Object.keys(exportsValue)) {
			try {
				consider(exportsValue[key]);
			} catch {
				// Some webpack exports throw from getters. Skip those.
			}
		}
	}
	return found;
}

function hookSteamSounds(): { stores: number; navHooks: number; audioHooks: number } {
	let stores = 0;
	let navHooks = 0;
	let audioHooks = 0;
	for (const store of directStores()) {
		if (wrapNotificationStore(store)) stores += 1;
	}
	for (const manager of directAudioManagers()) {
		if (wrapAudioUrl(manager)) audioHooks += 1;
	}
	const requireRef = captureRequire();
	if (requireRef) {
		const storeExport = findExport(requireRef, (value) => {
			return isRecord(value) && typeof value.PlayNotificationSound === 'function' && typeof value.ProcessNotification === 'function';
		});
		if (isRecord(storeExport) && wrapNotificationStore(storeExport)) stores += 1;

		const manager = findExport(requireRef, (value) => {
			return isRecord(value) && typeof value.PlayNavSound === 'function' && typeof value.RegisterCallbackOnPlaySound === 'function';
		});
		const navEnum = findExport(requireRef, (value) => {
			return isRecord(value) && 'ToastAchievement' in value && 'ToastMisc' in value;
		});
		if (isRecord(manager) && wrapNav(manager, isRecord(navEnum) ? navEnum : null)) navHooks += 1;

		for (const target of collectAudioTargets(requireRef)) {
			if (wrapAudioUrl(target)) audioHooks += 1;
		}
	}
	return { stores, navHooks, audioHooks };
}

function attempt(tryNumber: number): void {
	let stores = 0;
	let navHooks = 0;
	let audioHooks = 0;
	try {
		({ stores, navHooks, audioHooks } = hookSteamSounds());
	} catch (error) {
		console.warn('[Replace Sounds] Could not hook Steam sounds yet', error);
	}

	const foundPlayback = stores > 0 || navHooks > 0;
	if (foundPlayback && audioHooks > 0) {
		if (!loggedReady) {
			loggedReady = true;
			console.info(`[Replace Sounds] Replacing Steam sounds (notifications=${stores}, nav=${navHooks}, audio=${audioHooks})`);
		}
		return;
	}
	if (tryNumber < RETRY_LIMIT) {
		window.setTimeout(() => attempt(tryNumber + 1), RETRY_MS);
		return;
	}
	if (!loggedMissing) {
		loggedMissing = true;
		console.warn('[Replace Sounds] Steam sound playback was not found. Preview still plays the stored copy.');
	}
}

/** Start replacing Steam notification sounds with the copies stored by this plugin. */
export function installSoundHooks(): void {
	if (started) return;
	started = true;
	refreshPlaybackConfig();
	window.setInterval(refreshPlaybackConfig, 2000);
	attempt(0);
	// Friends audio starts after the toast store, and Steam can replace a method later.
	window.setInterval(() => {
		try {
			hookSteamSounds();
		} catch (error) {
			console.warn('[Replace Sounds] Could not refresh Steam sound hooks', error);
		}
	}, RETRY_MS);
}
