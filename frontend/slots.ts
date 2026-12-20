export type SoundSlot = {
	id: string;
	label: string;
	description: string;
	primary?: boolean;
	/** EClientNotificationType values that play this sound. */
	eTypes: number[];
	/** PlayNavSound enum member names on Steam's sound enum. */
	navSounds: string[];
	urlPattern?: RegExp;
	/** Desktop client file Steam plays for this notification. */
	steamSound: string;
};

/**
 * Achievement is the primary replacement. The other entries share the same
 * stored-file pipeline. Keep ids aligned with backend/library.lua.
 */
export const SOUND_SLOTS: SoundSlot[] = [
	{
		id: 'achievement',
		label: 'Achievement',
		description: 'Played when you unlock an achievement.',
		primary: true,
		eTypes: [5],
		navSounds: ['ToastAchievement'],
		urlPattern: /deck_ui_achievement_toast|achievement_toast/i,
		steamSound: '/sounds/desktop_toast_default.wav',
	},
	{
		id: 'message',
		label: 'Message',
		description: 'Played for a friend message, group chat message, or comment.',
		eTypes: [8, 9, 27],
		navSounds: ['FriendMessage', 'ChatMessage', 'ChatMention', 'ToastMessage'],
		urlPattern: /steam_at_mention|steam_chatroom_notification|ui_steam_message|message_old/i,
		steamSound: '/sounds/ui_steam_message_old_smooth.m4a',
	},
	{
		id: 'friend_online',
		label: 'Friend online',
		description: 'Played when a friend comes online.',
		eTypes: [4],
		navSounds: ['FriendOnline'],
		urlPattern: /friend_online/i,
		steamSound: '/sounds/ui_steam_smoother_friend_online.m4a',
	},
	{
		id: 'friend_in_game',
		label: 'Friend in game',
		description: 'Played when a friend starts a game.',
		eTypes: [3],
		navSounds: ['FriendInGame'],
		urlPattern: /friend_join|friend_in_game|friend_ingame/i,
		steamSound: '/sounds/ui_steam_smoother_friend_join.m4a',
	},
	{
		id: 'download',
		label: 'Download complete',
		description: 'Played when a download finishes.',
		eTypes: [1],
		navSounds: [],
		steamSound: '/sounds/desktop_toast_default.wav',
	},
	{
		id: 'screenshot',
		label: 'Screenshot',
		description: 'Played when Steam saves a screenshot.',
		eTypes: [14],
		navSounds: ['Screenshot'],
		urlPattern: /screenshot_shutter|camera_shutter|ui_camera_shutter/i,
		steamSound: '/sounds/camera1.wav',
	},
];

export function slotById(id: string): SoundSlot | undefined {
	return SOUND_SLOTS.find((slot) => slot.id === id);
}
