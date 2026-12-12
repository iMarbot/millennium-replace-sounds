const cache = new Map<string, HTMLAudioElement>();

function clampVolume(volume: number): number {
	if (!Number.isFinite(volume)) return 1;
	return Math.min(1, Math.max(0, volume / 100));
}

/** Play the copy stored in the plugin. Returns false when that copy is missing. */
export async function playStoredSound(slotId: string, volume: number): Promise<boolean> {
	let audio = cache.get(slotId);
	if (!audio) {
		const uri = await backend.getSoundDataUri(slotId);
		if (!uri) return false;
		audio = new Audio(uri);
		cache.set(slotId, audio);
	}
	audio.volume = clampVolume(volume);
	try {
		audio.currentTime = 0;
	} catch {
		// Seeking can throw before metadata loads. play() still starts at the beginning.
	}
	await audio.play();
	return true;
}

const steamCache = new Map<string, HTMLAudioElement>();

/** Play the file Steam uses for this notification when no replacement is active. */
export async function playSteamSound(url: string): Promise<void> {
	let audio = steamCache.get(url);
	if (!audio) {
		audio = new Audio(url);
		steamCache.set(url, audio);
	}
	audio.volume = 1;
	try {
		audio.currentTime = 0;
	} catch {
		// Seeking can throw before metadata loads. play() still starts at the beginning.
	}
	await audio.play();
}

/** Drop a cached clip so the next play reads the file copied into the plugin. */
export function forgetStoredSound(slotId: string): void {
	const audio = cache.get(slotId);
	audio?.pause();
	cache.delete(slotId);
}
