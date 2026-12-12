import { DialogButton, DialogControlsSection, SliderField, ToggleField, usePluginConfig } from 'millennium';
import { useRef, useState, type ChangeEvent } from 'react';
import { normalizeFileToMp3Base64 } from './normalize';
import { refreshPlaybackConfig } from './playback';
import { forgetStoredSound, playSteamSound, playStoredSound } from './player';
import { SOUND_SLOTS, type SoundSlot } from './slots';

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

const headingStyle = {
	fontSize: '16px',
	fontWeight: 'bold',
	textTransform: 'uppercase' as const,
	letterSpacing: '1px',
};

const subheadingStyle = {
	fontSize: '11px',
	color: '#8f98a0',
	padding: '4px 0 8px',
	borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
};

const soundDividerStyle = {
	border: 'none',
	borderTop: '1px solid rgba(255, 255, 255, 0.2)',
	margin: '0 0 16px',
};

const SoundRow = ({ slot, divided }: { slot: SoundSlot; divided: boolean }) => {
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
		<DialogControlsSection>
			{divided ? <hr style={soundDividerStyle} /> : null}
			<div style={headingStyle}>{slot.label}</div>
			<div style={subheadingStyle}>{slot.description}</div>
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
			<div style={{ display: 'flex', gap: '8px', padding: '0 16px 16px' }}>
				<input
					ref={fileInput}
					type="file"
					accept=".wav,.mp3,.ogg,.flac,.m4a,.aac,audio/*"
					onChange={onFile}
					style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
				/>
				<DialogButton onClick={chooseFile} disabled={busy}>
					Choose file
				</DialogButton>
				<DialogButton onClick={preview} disabled={busy}>
					Preview
				</DialogButton>
				<DialogButton onClick={remove} disabled={!hasFile || busy}>
					Remove
				</DialogButton>
			</div>
		</DialogControlsSection>
	);
};

export const SettingsContent = () => {
	const [master, setMaster] = usePluginConfig<boolean>('masterEnabled');

	return (
		<>
			<DialogControlsSection>
				<div style={headingStyle}>Replace Sounds</div>
				<ToggleField
					label="Replacements Enabled"
					checked={master ?? true}
					onChange={(checked) => {
						setMaster(checked);
						window.setTimeout(refreshPlaybackConfig, 0);
					}}
				/>
				<hr style={soundDividerStyle} />
			</DialogControlsSection>
			{SOUND_SLOTS.map((slot, index) => (
				<SoundRow key={slot.id} slot={slot} divided={index > 0} />
			))}
		</>
	);
};
