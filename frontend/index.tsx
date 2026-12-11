import { definePlugin } from 'millennium';
import { installSoundHooks } from './playback';
import { SettingsContent } from './settings';

export default definePlugin(() => {
	installSoundHooks();
	return {
		title: 'Replace Sounds',
		content: <SettingsContent />,
	};
});
