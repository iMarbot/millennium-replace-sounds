import { definePlugin } from 'millennium';

const SettingsContent = () => {
	return <p>Choose replacement sounds in this plugin. Files are stored with the plugin.</p>;
};

export default definePlugin(() => {
	return {
		title: 'Replace Sounds',
		content: <SettingsContent />,
	};
});
