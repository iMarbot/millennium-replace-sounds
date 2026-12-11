local logger = require("logger")
local millennium = require("millennium")

local function on_load()
	logger:info("Replace Sounds loaded with Millennium " .. millennium.version())
	millennium.ready()
end

local function on_unload()
	logger:info("Replace Sounds unloaded")
end

return {
	on_load = on_load,
	on_unload = on_unload,
}
