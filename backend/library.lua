local fs = require("fs")
local logger = require("logger")
local millennium = require("millennium")
local utils = require("utils")

-- Slot ids are the only names accepted from the frontend. Keep them aligned
-- with frontend/slots.ts. Stored files are always sounds/<id>.<ext> inside
-- this plugin, never the path the user picked.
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

local MAX_BYTES = 8 * 1024 * 1024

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

local function is_file(path)
	local ok, result = pcall(fs.is_file, path)
	return ok and result == true
end

-- Millennium's path API reads MILLENNIUM_PLUGIN_SECRET_BACKEND_ABSOLUTE and
-- returns nil when that is unset. The same value is also published as a Lua
-- global, and this file's own path is enough to find the plugin folder.
local function host_plugin_path()
	local from_utils
	local ok, value = pcall(utils.get_backend_path)
	if ok then
		from_utils = non_empty(value)
	end

	local from_env
	local env_ok, env_value = pcall(utils.getenv, "MILLENNIUM_PLUGIN_SECRET_BACKEND_ABSOLUTE")
	if env_ok then
		from_env = non_empty(env_value)
	end

	local from_script
	local info = debug.getinfo(1, "S")
	if type(info) == "table" and type(info.source) == "string" and info.source:sub(1, 1) == "@" then
		from_script = non_empty(info.source:sub(2))
	end

	return from_utils or non_empty(rawget(_G, "MILLENNIUM_PLUGIN_SECRET_BACKEND_ABSOLUTE")) or from_env or from_script
end

local function plugin_root()
	local current = host_plugin_path()
	if not current then
		return nil
	end
	if is_file(current) then
		current = fs.parent_path(current)
	end

	for _ = 1, 6 do
		if type(current) ~= "string" or current == "" then
			return nil
		end
		if is_file(join(current, "millennium.toml")) or is_dir(join(current, "backend")) then
			return current
		end

		local name = fs.filename(current)
		local parent = fs.parent_path(current)
		if name == "backend" and type(parent) == "string" and parent ~= "" and parent ~= current then
			if fs.filename(parent) == ".millennium" then
				local above = fs.parent_path(parent)
				if type(above) == "string" and above ~= "" then
					return above
				end
			end
			return parent
		end
		if type(parent) ~= "string" or parent == "" or parent == current then
			break
		end
		current = parent
	end

	return nil
end

local function sounds_dir()
	local root = plugin_root()
	if not root then
		return nil
	end
	return join(root, "sounds")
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

local function base_name(path)
	local name = fs.filename(path)
	if type(name) ~= "string" or name == "" then
		name = path:match("([^\\/]+)$") or "sound"
	end
	return name
end

local function shell_quote(path)
	if operating_system() == "Windows" then
		return '"' .. path:gsub('"', "") .. '"'
	end
	return "'" .. path:gsub("'", "'\\''") .. "'"
end

local function read_picked_path(result_path)
	if not fs.is_file(result_path) then
		return nil
	end
	local text = utils.read_file(result_path)
	pcall(fs.remove, result_path)
	if type(text) ~= "string" then
		return nil
	end
	text = utils.trim(text):gsub("^\239\187\191", "")
	local last = text:match("([^\r\n]+)%s*$")
	if not last then
		return nil
	end
	last = utils.trim(last)
	if last == "" then
		return nil
	end
	if fs.is_file(last) then
		return last
	end
	return nil, "The selected file could not be opened."
end

local PICK_SCRIPT = [[
param(
  [Parameter(Mandatory = $true)][string]$ResultPath
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$owner.Opacity = 0
$owner.Show()
$owner.Activate()
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = 'Choose a replacement sound'
$dialog.Filter = 'Audio (*.wav;*.mp3;*.ogg;*.flac;*.m4a;*.aac)|*.wav;*.mp3;*.ogg;*.flac;*.m4a;*.aac'
$dialog.CheckFileExists = $true
$dialog.Multiselect = $false
$accepted = $dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK
$owner.Close()
if ($accepted) {
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllText($ResultPath, $dialog.FileName, $utf8)
}
]]

local function pick_windows(dir)
	local script_path = join(dir, "_pick.ps1")
	local result_path = join(dir, "_pick_result.txt")
	pcall(fs.remove, result_path)
	local wrote, write_err = utils.write_file(script_path, PICK_SCRIPT)
	if not wrote then
		return nil, write_err or "Could not open the file chooser."
	end
	local command = "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "
		.. shell_quote(script_path)
		.. " -ResultPath "
		.. shell_quote(result_path)
	local _, status = utils.exec(command)
	pcall(fs.remove, script_path)
	if type(status) == "string" or (type(status) == "number" and status ~= 0) then
		pcall(fs.remove, result_path)
		return nil, "Could not open the file chooser."
	end
	return read_picked_path(result_path)
end

local function pick_unix(dir, command)
	local result_path = join(dir, "_pick_result.txt")
	pcall(fs.remove, result_path)
	local _, status = utils.exec(command .. " > " .. shell_quote(result_path))
	if type(status) == "string" then
		pcall(fs.remove, result_path)
		return nil, "Could not open the file chooser."
	end
	return read_picked_path(result_path)
end

local function command_exists(name)
	local output, status = utils.exec("command -v " .. name)
	return type(status) == "number" and status == 0 and type(output) == "string" and utils.trim(output) ~= ""
end

local function pick_file(dir)
	local system = operating_system()
	if system == "Windows" then
		return pick_windows(dir)
	end
	if system == "OSX" then
		return pick_unix(
			dir,
			[[osascript -e 'POSIX path of (choose file with prompt "Choose a replacement sound")']]
		)
	end
	if command_exists("zenity") then
		return pick_unix(
			dir,
			[[zenity --file-selection --title="Choose a replacement sound" --file-filter="Audio | *.wav *.mp3 *.ogg *.flac *.m4a *.aac"]]
		)
	end
	if command_exists("kdialog") then
		return pick_unix(dir, [[kdialog --getopenfilename ~ '*.wav *.mp3 *.ogg *.flac *.m4a *.aac']])
	end
	return nil, "A file chooser is not available. Install zenity or kdialog and try again."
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

local function copy_into_plugin(source, destination)
	local copied, copy_err = fs.copy(source, destination, false)
	if copied then
		return true
	end
	local content, read_err = utils.read_file(source)
	if not content then
		return nil, copy_err or read_err or "Could not copy the sound into the plugin folder."
	end
	local wrote, write_err = utils.write_file(destination, content)
	if not wrote then
		return nil, write_err or "Could not write the sound into the plugin folder."
	end
	return true
end

local function ensure_ready()
	local dir = sounds_dir()
	if not dir then
		logger:error("Millennium did not report this plugin's folder, and the running script has no file path, so sounds/ was not created.")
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

local function import_sound(slot)
	if not SLOT_SET[slot] then
		return failure("Unknown sound.")
	end
	local dir = sounds_dir()
	if not dir or not ensure_dir(dir) then
		return failure("The plugin sounds folder is not available.")
	end

	local source, pick_err = pick_file(dir)
	if pick_err then
		return failure(pick_err)
	end
	if not source then
		return '{"ok":false,"cancelled":true}'
	end

	local ext = extension_of(source)
	local mime = MIME[ext]
	if not mime then
		return failure("Choose a wav, mp3, ogg, flac, m4a, or aac file.")
	end

	local size = fs.file_size(source)
	if type(size) ~= "number" or size <= 0 then
		return failure("That file is empty.")
	end
	if size > MAX_BYTES then
		return failure("Choose a file smaller than 8 MB.")
	end

	local stored_name = slot .. "." .. ext
	local destination = join(dir, stored_name)
	local ok_source, absolute_source = pcall(fs.absolute, source)
	local ok_dest, absolute_dest = pcall(fs.absolute, destination)
	local same_file = ok_source
		and ok_dest
		and type(absolute_source) == "string"
		and absolute_source == absolute_dest
	if not same_file then
		local copied, copy_err = copy_into_plugin(source, destination)
		if not copied then
			logger:error("Failed to store " .. slot .. ": " .. tostring(copy_err))
			return failure("Could not copy the sound into the plugin folder.")
		end
	end
	if not fs.is_file(destination) then
		return failure("Could not copy the sound into the plugin folder.")
	end

	remove_slot_files(dir, slot, stored_name)
	local display_name = base_name(source)
	config_set(slot .. ".file", stored_name)
	config_set(slot .. ".displayName", display_name)
	config_set(slot .. ".mime", mime)
	if config_get(slot .. ".enabled") == nil then
		config_set(slot .. ".enabled", true)
	end
	if config_get(slot .. ".volume") == nil then
		config_set(slot .. ".volume", 100)
	end

	logger:info("Stored " .. slot .. " as " .. stored_name)
	return '{"ok":true,"displayName":' .. json_string(display_name) .. ',"file":' .. json_string(stored_name) .. "}"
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
	import_sound = import_sound,
	clear_sound = clear_sound,
	sound_data_uri = sound_data_uri,
	playback_config = playback_config,
}
