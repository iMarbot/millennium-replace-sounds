# Replace Sounds

A Millennium plugin that replaces Steam's default notification sounds. The achievement sound is the one to set first.

When you choose a file, the plugin copies it into its own `sounds` directory and plays that copy. Playback does not use the file from the folder where you selected it, so the original can be moved or deleted afterward.

## Prerequisites

- **[Millennium](https://github.com/SteamClientHomebrew/Millennium)** >= v3.4.0
- **[Bun](https://bun.com/)** >= v1.0.0

## Building

```bash
bun install
bun run build
```

Enable **Replace Sounds** in Millennium's plugin settings.
