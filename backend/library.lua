local bit = require("bit")
local fs = require("fs")
local logger = require("logger")
local millennium = require("millennium")
local utils = require("utils")

-- Slot ids are the only names accepted from the frontend. Keep them aligned
-- with frontend/slots.ts. Stored files are always <id>.mp3 under Millennium's
-- config directory, never the path or name the user picked.
local SLOT_IDS = {
	"achievement",
	"message",
	"friend_online",
	"friend_in_game",
	"download",
	"screenshot",
}

local MIME = {
	wav = "audio/wav",
	mp3 = "audio/mpeg",
	ogg = "audio/ogg",
	flac = "audio/flac",
	m4a = "audio/mp4",
	aac = "audio/aac",
}

local MAX_MP3_BYTES = 2 * 1024 * 1024
local PLUGIN_ID = "replace-sounds"

local SLOT_SET = {}
for _, id in ipairs(SLOT_IDS) do
	SLOT_SET[id] = true
end

local function join(left, right)
	local ok, result = pcall(fs.join, left, right)
	if ok and type(result) == "string" and result ~= "" then
		return result
	end
	local sep = package.config:sub(1, 1)
	if left:sub(-1) == "/" or left:sub(-1) == "\\" then
		return left .. right
	end
	return left .. sep .. right
end

local function operating_system()
	if jit and type(jit.os) == "string" and jit.os ~= "" then
		return jit.os
	end
	if package.config:sub(1, 1) == "\\" then
		return "Windows"
	end
	return "Linux"
end

local function non_empty(value)
	if type(value) == "string" and value ~= "" then
		return value
	end
	return nil
end

local function is_dir(path)
	local ok, result = pcall(fs.is_directory, path)
	return ok and result == true
end

local function getenv(name)
	local ok, value = pcall(utils.getenv, name)
	if ok then
		local text = non_empty(value)
		if text then
			return text
		end
	end
	if os and type(os.getenv) == "function" then
		return non_empty(os.getenv(name))
	end
	return nil
end

-- Copies always live under Millennium's user config, for packed and unpacked
-- installs alike. Rebuilding a .star replaces the archive and leaves this folder.
local function config_data_dir()
	local ok, steam = pcall(millennium.steam_path)
	if ok and type(steam) == "string" and steam ~= "" then
		local millennium_dir = join(steam, "millennium")
		if is_dir(millennium_dir) then
			return join(join(millennium_dir, "config"), PLUGIN_ID)
		end
	end

	if operating_system() == "Windows" then
		return nil
	end

	local config_home = getenv("XDG_CONFIG_HOME")
	if config_home then
		return join(join(config_home, "millennium"), PLUGIN_ID)
	end

	local home = getenv("HOME")
	if home then
		return join(join(join(home, ".config"), "millennium"), PLUGIN_ID)
	end

	return nil
end

local function sounds_dir()
	local data = config_data_dir()
	if not data then
		return nil
	end
	return join(data, "sounds")
end

local function ensure_dir(path)
	if fs.exists(path) and fs.is_directory(path) then
		return true
	end
	local ok, err = fs.create_directories(path)
	if not ok then
		logger:error("Could not create the sounds folder: " .. tostring(err))
		return false
	end
	return true
end

local function config_get(key)
	local ok, value = pcall(millennium.config.get, key)
	if not ok then
		return nil
	end
	return value
end

local function config_set(key, value)
	local ok, err = pcall(millennium.config.set, key, value)
	if not ok then
		logger:error("Could not save " .. key .. ": " .. tostring(err))
	end
	return ok
end

local function as_bool(value, default)
	if value == nil then
		return default
	end
	if value == true or value == 1 or value == "1" or value == "true" then
		return true
	end
	if value == false or value == 0 or value == "0" or value == "false" then
		return false
	end
	return default
end

local function as_volume(value)
	local number = tonumber(value)
	if not number then
		return 100
	end
	if number < 0 then
		return 0
	end
	if number > 100 then
		return 100
	end
	return math.floor(number + 0.5)
end

local function json_escape(value)
	return (tostring(value):gsub('[%z\1-\31\\"]', function(char)
		if char == "\\" then
			return "\\\\"
		end
		if char == '"' then
			return '\\"'
		end
		if char == "\n" then
			return "\\n"
		end
		if char == "\r" then
			return "\\r"
		end
		if char == "\t" then
			return "\\t"
		end
		return string.format("\\u%04x", string.byte(char))
	end))
end

local function json_string(value)
	return '"' .. json_escape(value) .. '"'
end

local function failure(message)
	return '{"ok":false,"error":' .. json_string(message) .. "}"
end

local function extension_of(path)
	local ext = fs.extension(path)
	if type(ext) ~= "string" or ext == "" then
		ext = path:match("%.([^.\\/]+)$") or ""
	end
	ext = ext:lower():gsub("^%.", "")
	return ext
end

local function base64_decode(data)
	local alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	local index = {}
	for i = 1, #alphabet do
		index[alphabet:sub(i, i)] = i - 1
	end
	data = data:gsub("%s", ""):gsub("=", "")
	local out = {}
	local count = 0
	local buffer = 0
	local bits = 0
	for i = 1, #data do
		local value = index[data:sub(i, i)]
		if not value then
			return nil
		end
		buffer = bit.bor(bit.lshift(buffer, 6), value)
		bits = bits + 6
		if bits >= 8 then
			bits = bits - 8
			count = count + 1
			out[count] = string.char(bit.band(bit.rshift(buffer, bits), 0xFF))
			buffer = bit.band(buffer, bit.lshift(1, bits) - 1)
		end
	end
	return table.concat(out)
end

local function is_mp3(content)
	if content:sub(1, 3) == "ID3" then
		return true
	end
	local first = content:byte(1)
	local second = content:byte(2)
	return first == 0xFF and second ~= nil and bit.band(second, 0xE0) == 0xE0
end

local function stored_path(slot, file_name)
	if type(file_name) ~= "string" then
		return nil
	end
	local ext = file_name:lower():match("^" .. slot .. "%.([a-z0-9]+)$")
	if not ext or not MIME[ext] then
		return nil
	end
	local dir = sounds_dir()
	if not dir then
		return nil
	end
	local path = join(dir, slot .. "." .. ext)
	if not fs.is_file(path) then
		return nil
	end
	return path
end

local function remove_slot_files(dir, slot, keep_name)
	local entries, err = fs.list(dir)
	if not entries then
		logger:error("Could not list stored sounds: " .. tostring(err))
		return
	end
	for _, entry in ipairs(entries) do
		local name = entry.name
		if entry.is_file and type(name) == "string" and name ~= keep_name and name:match("^" .. slot .. "%.[A-Za-z0-9]+$") then
			pcall(fs.remove, entry.path or join(dir, name))
		end
	end
end

local function ensure_ready()
	local dir = sounds_dir()
	if not dir then
		logger:error("Could not find Millennium's config directory, so sounds/ was not created.")
		return false
	end
	if not ensure_dir(dir) then
		return false
	end
	if config_get("masterEnabled") == nil then
		config_set("masterEnabled", true)
	end
	for _, slot in ipairs(SLOT_IDS) do
		if config_get(slot .. ".enabled") == nil then
			config_set(slot .. ".enabled", true)
		end
		if config_get(slot .. ".volume") == nil then
			config_set(slot .. ".volume", 100)
		end
	end
	logger:info("Replacement sounds are stored in " .. dir)
	return true
end

local function store_mp3(slot, encoded)
	if not SLOT_SET[slot] then
		return failure("Unknown sound.")
	end
	if type(encoded) ~= "string" or encoded == "" then
		return failure("Could not encode that sound.")
	end
	if #encoded > math.floor(MAX_MP3_BYTES * 4 / 3) + 8 then
		return failure("That sound is too large after encoding.")
	end

	local content = base64_decode(encoded)
	if type(content) ~= "string" or #content < 4 or not is_mp3(content) then
		return failure("Could not encode that sound.")
	end
	if #content > MAX_MP3_BYTES then
		return failure("That sound is too large after encoding.")
	end

	local dir = sounds_dir()
	if not dir or not ensure_dir(dir) then
		return failure("The sounds folder is not available.")
	end

	local stored_name = slot .. ".mp3"
	local destination = join(dir, stored_name)
	local wrote, write_err = utils.write_file(destination, content)
	if not wrote then
		logger:error("Failed to store " .. slot .. ": " .. tostring(write_err))
		return failure("Could not write the sound into the sounds folder.")
	end

	remove_slot_files(dir, slot, stored_name)
	config_set(slot .. ".file", stored_name)
	config_set(slot .. ".displayName", "")
	config_set(slot .. ".mime", "audio/mpeg")
	if config_get(slot .. ".enabled") == nil then
		config_set(slot .. ".enabled", true)
	end
	if config_get(slot .. ".volume") == nil then
		config_set(slot .. ".volume", 100)
	end

	logger:info("Stored " .. stored_name)
	return '{"ok":true,"file":' .. json_string(stored_name) .. "}"
end

local function clear_sound(slot)
	if not SLOT_SET[slot] then
		return failure("Unknown sound.")
	end
	local dir = sounds_dir()
	if dir and fs.is_directory(dir) then
		remove_slot_files(dir, slot, "")
	end
	config_set(slot .. ".file", "")
	config_set(slot .. ".displayName", "")
	config_set(slot .. ".mime", "")
	logger:info("Cleared stored sound for " .. slot)
	return '{"ok":true}'
end

local function sound_data_uri(slot)
	if not SLOT_SET[slot] then
		return ""
	end
	local path = stored_path(slot, config_get(slot .. ".file"))
	if not path then
		return ""
	end
	local content, err = utils.read_file(path)
	if type(content) ~= "string" then
		logger:error("Could not read stored " .. slot .. " sound: " .. tostring(err))
		return ""
	end
	local ext = extension_of(path)
	local mime = config_get(slot .. ".mime")
	if type(mime) ~= "string" or mime == "" then
		mime = MIME[ext] or "application/octet-stream"
	end
	return "data:" .. mime .. ";base64," .. utils.base64_encode(content)
end

local function playback_config()
	local parts = { '{"master":', as_bool(config_get("masterEnabled"), true) and "true" or "false", ',"slots":{' }
	for index, slot in ipairs(SLOT_IDS) do
		if index > 1 then
			parts[#parts + 1] = ","
		end
		local file_name = config_get(slot .. ".file")
		local path = stored_path(slot, file_name)
		local file_json = ""
		local display = ""
		if path then
			file_json = slot .. "." .. extension_of(path)
			local saved_name = config_get(slot .. ".displayName")
			if type(saved_name) == "string" then
				display = saved_name
			end
		end
		parts[#parts + 1] = json_string(slot)
			.. ':{"enabled":'
			.. (as_bool(config_get(slot .. ".enabled"), true) and "true" or "false")
			.. ',"volume":'
			.. tostring(as_volume(config_get(slot .. ".volume")))
			.. ',"file":'
			.. json_string(file_json)
			.. ',"displayName":'
			.. json_string(display)
			.. "}"
	end
	parts[#parts + 1] = "}}"
	return table.concat(parts)
end

return {
	ensure_ready = ensure_ready,
	store_mp3 = store_mp3,
	clear_sound = clear_sound,
	sound_data_uri = sound_data_uri,
	playback_config = playback_config,
}
