# Replace Sounds

A Millennium plugin that replaces Steam's default notification sounds with your own.

When you choose a file, the plugin level-matches it, encodes a 256 kbps MP3, and stores that under Millennium's config directory. Playback uses the MP3, so the original can be moved or deleted afterward.

## Prerequisites

- **[Millennium](https://github.com/SteamClientHomebrew/Millennium)** >= v3.4.0
- **[Bun](https://bun.com/)** >= v1.0.0

## Building

```bash
bun install
bun run build
```

Enable **Replace Sounds** in Millennium's plugin settings. Open its configuration and choose a file for each sound you want to replace. Preview plays Steam's sound until a replacement is turned on.

Each copy is saved as `<id>.mp3` in `config/replace-sounds/sounds`. On Windows that is `%STEAM%/millennium/config/replace-sounds/sounds`. The original file name is not saved. A quiet file and a loud file are brought to the same level as Steam's own notification sounds, so the same volume percent sounds the same. Files longer than 30 seconds are rejected.

While the plugin is enabled, a notification plays its stored file instead of Steam's sound. Turn a row off, or turn off **Replacements Enabled**, to hear Steam's file again. The stored copy stays in that sounds folder until you remove it.

## Adding a sound

The settings rows come from `frontend/slots.ts`. Add an entry there for a new notification. Use a new `id`, and add that same id to `SLOT_IDS` in `backend/library.lua`. The stored file is named from the id. Set `eTypes`, `navSounds`, and `urlPattern` to the Steam events that should play it, and set `steamSound` to the file Preview should play before a replacement is chosen.
