local library = require("library")

---@ffi
---Copy a user-selected audio file into this plugin's sounds folder.
---@param slotId string
---@return string
function importSound(slotId)
	return library.import_sound(slotId)
end

---@ffi
---Delete the copy stored for a sound and forget its file name.
---@param slotId string
---@return string
function clearSound(slotId)
	return library.clear_sound(slotId)
end

---@ffi
---Read the plugin-local copy of a sound as a data URI. The original path is never used.
---@param slotId string
---@return string
function getSoundDataUri(slotId)
	return library.sound_data_uri(slotId)
end

---@ffi
---Return which stored copies are enabled, plus volume and display name.
---@return string
function getPlaybackConfig()
	return library.playback_config()
end
