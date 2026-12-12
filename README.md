# Replace Sounds

A Millennium plugin that replaces Steam's default notification sounds. The achievement sound is the one to set first.

When you choose a file, the plugin level-matches it, encodes a 256 kbps MP3, and stores that under Millennium's config directory. Playback uses the MP3, so the original can be moved or deleted afterward. Steam plays MP3 on Windows, Linux, and macOS.

## Prerequisites

- **[Millennium](https://github.com/SteamClientHomebrew/Millennium)** >= v3.4.0
- **[Bun](https://bun.com/)** >= v1.0.0

## Building

```bash
bun install
bun run build
```

Enable **Replace Sounds** in Millennium's plugin settings. Open its configuration and choose a file for **Achievement** first. The other notification sounds are optional.

Each copy is named for the sound it replaces: `achievement.mp3`, `message.mp3`, `friend_online.mp3`, `friend_in_game.mp3`, `download.mp3`, and `screenshot.mp3`. They live in `config/replace-sounds/sounds`. On Windows that is `%STEAM%/millennium/config/replace-sounds/sounds`. The original file name is not saved. A quiet file and a loud file are brought to the same level as Steam's own notification sounds, so the same volume percent sounds the same. Files longer than 30 seconds are rejected.

While the plugin is enabled, unlocking an achievement plays the stored achievement file instead of Steam's sound. The other rows do the same for messages, friend status, completed downloads, and screenshots. Turn a row off, or turn off **Replace sounds**, to hear Steam's file again. The stored copy stays in that sounds folder until you remove it.
