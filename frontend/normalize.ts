import { Mp3Encoder } from '@breezystack/lamejs';

/** Constant bitrate. High enough that short notification sounds stay clear. */
const MP3_KBPS = 256;
const MAX_SECONDS = 30;
/**
 * Gated RMS of Steam's own notification sounds, measured from
 * deck_ui_achievement_toast.wav, desktop_toast_default.wav, and the friends
 * sounds. They sit between about -24 and -26 dB.
 */
const TARGET_RMS_DB = -25.5;
/** Leave a decibel of headroom so the encode does not clip. */
const PEAK_CEILING = 10 ** (-1 / 20);
const RMS_GATE = 10 ** (-40 / 20);
const LAME_RATES = new Set([8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]);

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor {
	const scope = window as Window & { webkitAudioContext?: AudioContextCtor };
	const ctor = scope.AudioContext ?? scope.webkitAudioContext;
	if (!ctor) throw new Error('This Steam client cannot decode audio files.');
	return ctor;
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		let piece = '';
		const end = Math.min(i + chunk, bytes.length);
		for (let j = i; j < end; j++) piece += String.fromCharCode(bytes[j]);
		binary += piece;
	}
	return btoa(binary);
}

/** One gain for the whole file, so a quiet clip and a loud clip meet at the same level. */
export function levelMatchGain(channels: Float32Array[]): number {
	let sumSquares = 0;
	let gated = 0;
	let peak = 0;
	for (const data of channels) {
		for (let i = 0; i < data.length; i++) {
			const sample = data[i];
			const abs = sample < 0 ? -sample : sample;
			if (abs > peak) peak = abs;
			if (abs >= RMS_GATE) {
				sumSquares += sample * sample;
				gated += 1;
			}
		}
	}
	if (peak === 0) return 0;
	const rms = gated > 0 ? Math.sqrt(sumSquares / gated) : peak;
	const target = 10 ** (TARGET_RMS_DB / 20);
	return Math.min(target / rms, PEAK_CEILING / peak);
}

function applyGain(channels: Float32Array[], gain: number): Float32Array[] {
	return channels.map((data) => {
		const out = new Float32Array(data.length);
		for (let i = 0; i < data.length; i++) {
			const sample = data[i] * gain;
			out[i] = sample > 1 ? 1 : sample < -1 ? -1 : sample;
		}
		return out;
	});
}

function floatTo16(data: Float32Array): Int16Array {
	const pcm = new Int16Array(data.length);
	for (let i = 0; i < data.length; i++) {
		const sample = data[i];
		pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
	}
	return pcm;
}

async function renderForEncoder(buffer: AudioBuffer): Promise<AudioBuffer> {
	const channels = Math.min(2, buffer.numberOfChannels);
	const sampleRate = LAME_RATES.has(buffer.sampleRate) ? buffer.sampleRate : 48000;
	if (channels === buffer.numberOfChannels && sampleRate === buffer.sampleRate) return buffer;
	const length = Math.max(1, Math.ceil(buffer.duration * sampleRate));
	const offline = new OfflineAudioContext(channels, length, sampleRate);
	const source = offline.createBufferSource();
	source.buffer = buffer;
	source.connect(offline.destination);
	source.start();
	return offline.startRendering();
}

function encodeMp3(channels: Float32Array[], sampleRate: number): Uint8Array {
	const encoder = new Mp3Encoder(channels.length, sampleRate, MP3_KBPS);
	const pcm = channels.map(floatTo16);
	const chunks: Uint8Array[] = [];
	const frame = 1152;
	for (let offset = 0; offset < pcm[0].length; offset += frame) {
		const left = pcm[0].subarray(offset, offset + frame);
		const block =
			pcm.length === 1 ? encoder.encodeBuffer(left) : encoder.encodeBuffer(left, pcm[1].subarray(offset, offset + frame));
		if (block.length > 0) chunks.push(block);
	}
	const end = encoder.flush();
	if (end.length > 0) chunks.push(end);
	let length = 0;
	for (const chunk of chunks) length += chunk.length;
	const mp3 = new Uint8Array(length);
	let writeAt = 0;
	for (const chunk of chunks) {
		mp3.set(chunk, writeAt);
		writeAt += chunk.length;
	}
	return mp3;
}

const ACCEPTED_EXTENSIONS = new Set(['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac']);
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;

/** Decode the chosen file, match its level, and return a 256 kbps MP3 as base64. */
export async function normalizeFileToMp3Base64(file: File): Promise<string> {
	const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
	if (!ACCEPTED_EXTENSIONS.has(extension)) {
		throw new Error('Choose a wav, mp3, ogg, flac, m4a, or aac file.');
	}
	if (file.size <= 0) throw new Error('That file is empty.');
	if (file.size > MAX_SOURCE_BYTES) throw new Error('Choose a file smaller than 8 MB.');
	const bytes = new Uint8Array(await file.arrayBuffer());
	return encodeNormalizedMp3(bytes);
}

async function encodeNormalizedMp3(bytes: Uint8Array): Promise<string> {
	const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
	const audio = new (audioContextCtor())();
	try {
		const decoded = await audio.decodeAudioData(copy);
		if (decoded.duration > MAX_SECONDS) {
			throw new Error(`Choose a sound that is ${MAX_SECONDS} seconds or shorter.`);
		}
		const rendered = await renderForEncoder(decoded);
		const channels: Float32Array[] = [];
		for (let i = 0; i < rendered.numberOfChannels; i++) channels.push(rendered.getChannelData(i));
		const gain = levelMatchGain(channels);
		if (gain === 0) throw new Error('That file is silent.');
		const mp3 = encodeMp3(applyGain(channels, gain), rendered.sampleRate);
		if (mp3.length < 4) throw new Error('Could not encode that sound.');
		return bytesToBase64(mp3);
	} catch (cause) {
		if (cause instanceof Error && cause.message.startsWith('Choose a sound')) throw cause;
		if (cause instanceof Error && (cause.message === 'That file is silent.' || cause.message === 'Could not encode that sound.')) {
			throw cause;
		}
		if (cause instanceof Error && cause.message === 'This Steam client cannot decode audio files.') throw cause;
		throw new Error('Could not read that audio file.');
	} finally {
		await audio.close();
	}
}
