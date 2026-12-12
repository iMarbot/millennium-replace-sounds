import {
	DialogButton,
	DialogControlsSection,
	DialogControlsSectionHeader,
	DialogLabel,
	SliderField,
	ToggleField,
	usePluginConfig,
} from 'millennium';
import { useRef, useState, type ChangeEvent } from 'react';
import { normalizeFileToMp3Base64 } from './normalize';
import { refreshPlaybackConfig } from './playback';
import { forgetStoredSound, playSteamSound, playStoredSound } from './player';
import { SOUND_SLOTS, type SoundSlot } from './slots';

// DialogButton is full width. Size these to their labels so the three actions sit in a row.
const actionButtonStyle = {
	width: 'auto',
	display: 'inline-block',
	margin: '0 8px 0 0',
	padding: '0 12px',
};

type ImportResult = {
	ok: boolean;
	cancelled?: boolean;
	error?: string;
};

function readImportResult(raw: unknown): ImportResult {
	let value: unknown = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch {
			return { ok: false, error: 'The plugin returned an unexpected response.' };
		}
	}
	if (!value || typeof value !== 'object' || typeof (value as ImportResult).ok !== 'boolean') {
		return { ok: false, error: 'The plugin returned an unexpected response.' };
	}
	return value as ImportResult;
}

const SoundRow = ({ slot }: { slot: SoundSlot }) => {
	const [master] = usePluginConfig<boolean>('masterEnabled');
	const [enabled, setEnabled] = usePluginConfig<boolean>(`${slot.id}.enabled`);
	const [volume, setVolume] = usePluginConfig<number>(`${slot.id}.volume`);
	const [file] = usePluginConfig<string>(`${slot.id}.file`);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const fileInput = useRef<HTMLInputElement>(null);

	const hasFile = typeof file === 'string' && file.length > 0;
	const status = error ?? (hasFile ? `Stored copy: ${file}.` : "Steam's sound is used until you choose a file.");

	const chooseFile = () => {
		setError(undefined);
		const input = fileInput.current;
		if (!input) return;
		input.value = '';
		input.click();
	};

	const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const chosen = event.target.files?.[0];
		if (!chosen) return;
		setBusy(true);
		setError(undefined);
		try {
			const mp3 = await normalizeFileToMp3Base64(chosen);
			const stored = readImportResult(await backend.storeMp3(slot.id, mp3));
			forgetStoredSound(slot.id);
			refreshPlaybackConfig();
			if (!stored.ok) setError(stored.error || 'Could not store that sound.');
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'Could not store that sound.');
		} finally {
			setBusy(false);
		}
	};

	const preview = async () => {
		setBusy(true);
		setError(undefined);
		const replacementActive = (master ?? true) && (enabled ?? true) && hasFile;
		try {
			if (replacementActive) {
				const played = await playStoredSound(slot.id, volume ?? 100);
				if (!played) setError('The stored copy could not be read.');
				return;
			}
			await playSteamSound(slot.steamSound);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Steam's sound could not be played.");
		} finally {
			setBusy(false);
		}
	};

	const remove = async () => {
		setBusy(true);
		setError(undefined);
		try {
			const result = readImportResult(await backend.clearSound(slot.id));
			forgetStoredSound(slot.id);
			refreshPlaybackConfig();
			if (!result.ok) setError(result.error || 'Could not remove the stored copy.');
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'Could not remove the stored copy.');
		} finally {
			setBusy(false);
		}
	};

	return (
		<DialogControlsSection style={{marginBottom: '20px'}}>
			<DialogControlsSectionHeader>{slot.label}</DialogControlsSectionHeader>
			<DialogLabel style={{fontSize: '11px'}}>{slot.description}</DialogLabel>
			<ToggleField
				label="Use replacement"
				description={status}
				checked={enabled ?? true}
				disabled={!hasFile || busy}
				onChange={(checked) => {
					setEnabled(checked);
					window.setTimeout(refreshPlaybackConfig, 0);
				}}
			/>
			<SliderField
				label="Volume"
				value={volume ?? 100}
				min={0}
				max={100}
				step={1}
				showValue
				valueSuffix="%"
				disabled={!hasFile || busy}
				onChange={setVolume}
			/>
			{/* Steam has no file-picker component */}
			<input
				ref={fileInput}
				type="file"
				accept=".wav,.mp3,.ogg,.flac,.m4a,.aac,audio/*"
				onChange={onFile}
				style={{ display: 'none' }}
			/>
			{/* ControlsList appears broken, otherwise I'd use that */}
			<DialogButton style={actionButtonStyle} onClick={chooseFile} disabled={busy}>
				Choose file
			</DialogButton>
			<DialogButton style={actionButtonStyle} onClick={preview} disabled={busy}>
				Preview
			</DialogButton>
			<DialogButton style={actionButtonStyle} onClick={remove} disabled={!hasFile || busy}>
				Remove
			</DialogButton>
		</DialogControlsSection>
	);
};

export const SettingsContent = () => {
	const [master, setMaster] = usePluginConfig<boolean>('masterEnabled');

	return (
		<>
			<DialogControlsSection>
				<ToggleField
					label="Replacements Enabled"
					checked={master ?? true}
					bottomSeparator="none"
					onChange={(checked) => {
						setMaster(checked);
						window.setTimeout(refreshPlaybackConfig, 0);
					}}
				/>
			</DialogControlsSection>
			{SOUND_SLOTS.map((slot) => (
				<SoundRow key={slot.id} slot={slot} />
			))}
		</>
	);
};
