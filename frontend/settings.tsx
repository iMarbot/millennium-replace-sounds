import { DialogButton, DialogControlsSection, SliderField, ToggleField, usePluginConfig } from 'millennium';
import { useState } from 'react';
import { refreshPlaybackConfig } from './playback';
import { forgetStoredSound, playStoredSound } from './player';
import { SOUND_SLOTS, type SoundSlot } from './slots';

type ImportResult = {
	ok: boolean;
	cancelled?: boolean;
	error?: string;
};

function readImportResult(raw: string): ImportResult {
	try {
		const value = JSON.parse(raw) as ImportResult;
		if (!value || typeof value.ok !== 'boolean') {
			return { ok: false, error: 'The plugin returned an unexpected response.' };
		}
		return value;
	} catch {
		return { ok: false, error: 'The plugin returned an unexpected response.' };
	}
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
	const [enabled, setEnabled] = usePluginConfig<boolean>(`${slot.id}.enabled`);
	const [volume, setVolume] = usePluginConfig<number>(`${slot.id}.volume`);
	const [displayName] = usePluginConfig<string>(`${slot.id}.displayName`);
	const [file] = usePluginConfig<string>(`${slot.id}.file`);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();

	const hasFile = typeof file === 'string' && file.length > 0;
	const storedLabel = hasFile ? displayName || file : undefined;
	const status = error ?? (storedLabel ? `Stored copy: ${storedLabel}.` : "Steam's sound is used until you choose a file.");

	const chooseFile = async () => {
		setBusy(true);
		setError(undefined);
		try {
			const result = readImportResult(await backend.importSound(slot.id));
			forgetStoredSound(slot.id);
			refreshPlaybackConfig();
			if (!result.ok && !result.cancelled) {
				setError(result.error || 'Could not store that sound.');
			}
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'Could not store that sound.');
		} finally {
			setBusy(false);
		}
	};

	const preview = async () => {
		setBusy(true);
		setError(undefined);
		try {
			const played = await playStoredSound(slot.id, volume ?? 100);
			if (!played) setError('The stored copy could not be read.');
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'Could not play the stored copy.');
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
				<DialogButton onClick={chooseFile} disabled={busy}>
					Choose file
				</DialogButton>
				<DialogButton onClick={preview} disabled={!hasFile || busy}>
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
				<hr style={soundDividerStyle} />w
			</DialogControlsSection>
			{SOUND_SLOTS.map((slot, index) => (
				<SoundRow key={slot.id} slot={slot} divided={index > 0} />
			))}
		</>
	);
};
