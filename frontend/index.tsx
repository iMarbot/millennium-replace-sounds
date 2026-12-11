import { definePlugin } from 'millennium';
import { SettingsContent } from './settings';

export default definePlugin(() => {
	return {
		title: 'Replace Sounds',
		content: <SettingsContent />,
	};
});
