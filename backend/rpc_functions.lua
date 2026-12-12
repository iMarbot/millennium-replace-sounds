local library = require("library")

---@ffi
---Store a level-matched MP3 for this sound. The file name is <slotId>.mp3.
---@param slotId string
---@param mp3Base64 string
---@return string
function storeMp3(slotId, mp3Base64)
	return library.store_mp3(slotId, mp3Base64)
end

---@ffi
---Delete the copy stored for a sound and forget its file name.
---@param slotId string
---@return string
function clearSound(slotId)
	return library.clear_sound(slotId)
end

---@ffi
---Read the stored copy of a sound as a data URI. The original path is never used.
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
