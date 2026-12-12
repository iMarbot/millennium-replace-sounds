import { definePlugin, IconsModule } from 'millennium';
import { installSoundHooks } from './playback';
import { SettingsContent } from './settings';

const Icon = IconsModule.Speaker;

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
		icon: <Icon />,
		content: <SettingsContent />,
	};
});
