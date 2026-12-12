import { definePlugin, IconsModule } from 'millennium';
import { installSoundHooks } from './playback';
import { SettingsContent } from './settings';

export default definePlugin(() => {
	window.setTimeout(() => {
		try {
			installSoundHooks();
		} catch (error) {
			console.error('[Replace Sounds] Could not install sound hooks', error);
		}
	}, 0);

	return {
		title: 'Replace Sounds',
		icon: <IconsModule.Volume100 style={{ width: 20, height: 20 }} />,
		content: <SettingsContent />,
	};
});
