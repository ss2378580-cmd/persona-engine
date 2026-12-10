-- The world: flat grass, a few houses, and five villagers.
local function tex(base, speck) return "[fill:16x16:" .. base .. "^[fill:3x2:2,3:" .. speck .. "^[fill:2x2:10,6:" .. speck .. "^[fill:3x2:6,12:" .. speck .. "^[fill:2x1:13,14:" .. speck end
local function planks(base, line) return "[fill:16x16:" .. base .. "^[fill:16x1:0,3:" .. line .. "^[fill:16x1:0,7:" .. line .. "^[fill:16x1:0,11:" .. line .. "^[fill:16x1:0,15:" .. line end

local function node(name, desc, tiles, extra)
	local d = {description = desc, tiles = type(tiles) == "table" and tiles or {tiles}, groups = {oddly_breakable_by_hand = 2}}
	for k, v in pairs(extra or {}) do d[k] = v end
	core.register_node("village:" .. name, d)
end
local dirt = tex("#7a5535", "#68472b")
node("grass", "Grass", {tex("#6aa84f", "#5b9643"), dirt, dirt .. "^[fill:16x4:0,0:#6aa84f"})
node("dirt", "Dirt", dirt)
node("stone", "Stone", tex("#8b8b90", "#7a7a80"))
node("path", "Path", tex("#b59a6a", "#a3895b"))
node("plank", "Planks", planks("#b98a56", "#9c7143"))
node("roof", "Roof", planks("#9a4436", "#7f352a"))
node("log", "Log", planks("#6b4a2e", "#553a23"))
node("leaves", "Leaves", tex("#3f7d3a", "#346b30"))
node("glass", "Window", "[fill:16x16:#bfe3ee90^[fill:16x1:0,0:#ffffff^[fill:1x16:0,0:#ffffff", {drawtype = "glasslike", use_texture_alpha = "blend", paramtype = "light", sunlight_propagates = true})
node("lamp", "Lamp", tex("#ffe08a", "#fff3c4"), {light_source = 14, paramtype = "light"})
core.register_node("village:water", {description = "Water", tiles = {"[fill:16x16:#3a78c2"}, drawtype = "liquid", walkable = false, liquidtype = "none"})
core.register_alias("mapgen_stone", "village:stone")
core.register_alias("mapgen_water_source", "village:water")
core.register_alias("mapgen_river_water_source", "village:water")

core.register_craftitem("village:apple", {description = "Apple", inventory_image = "[fill:16x16:#00000000^[fill:10x9:3,5:#d23b34^[fill:2x4:7,2:#5a3a20"})
core.register_craftitem("village:flower", {description = "Flower", inventory_image = "[fill:16x16:#00000000^[fill:2x9:7,6:#3f7d3a^[fill:6x6:5,1:#e58bc0^[fill:2x2:7,3:#ffe08a"})
core.register_craftitem("village:pie", {description = "Homemade pie", inventory_image = "[fill:16x16:#00000000^[fill:14x6:1,7:#c98b3c^[fill:10x2:3,5:#e0aa5c"})
persona.gift = "village:pie"
core.override_item("", {wield_image = "[fill:8x8:#d9a173", tool_capabilities = {
	full_punch_interval = 0.8, groupcaps = {oddly_breakable_by_hand = {times = {[2] = 0.8}, uses = 0}}, damage_groups = {fleshy = 1}}})

local Y = 8 -- ground height
local S = function(x, y, z, n) core.set_node({x = x, y = Y + y, z = z}, {name = n == "air" and "air" or "village:" .. n}) end

local function house(x, z)
	for dx = 0, 6 do for dz = 0, 5 do
		S(x + dx, 0, z + dz, "plank")
		for y = 1, 3 do
			local wall = dx == 0 or dx == 6 or dz == 0 or dz == 5
			local corner = (dx == 0 or dx == 6) and (dz == 0 or dz == 5)
			local window = y == 2 and ((dx == 2 or dx == 4) and dz == 5 or (dx == 0 or dx == 6) and dz == 2)
			S(x + dx, y, z + dz, corner and "log" or window and "glass" or wall and "plank" or "air")
		end
	end end
	S(x + 3, 1, z, "air") S(x + 3, 2, z, "air")
	for i = 0, 3 do for dx = -1, 7 do for dz = -1 + i, 6 - i do S(x + dx, 4 + i, z + dz, "roof") end end end
	S(x + 3, 3, z + 3, "lamp")
	for k = 1, 3 do S(x + 3, 0, z - k, "path") end
end

local function tree(x, z)
	for y = 3, 6 do for dx = -2, 2 do for dz = -2, 2 do
		if math.abs(dx) + math.abs(dz) + math.abs(y - 4) < 5 then S(x + dx, y, z + dz, "leaves") end
	end end end
	for y = 1, 4 do S(x, y, z, "log") end
end

core.register_on_generated(function(lo, hi)
	if lo.y > Y or hi.y < Y - 3 then return end
	local vm, e1, e2 = core.get_mapgen_object("voxelmanip")
	local a, data = VoxelArea(e1, e2), vm:get_data()
	local g, d = core.get_content_id("village:grass"), core.get_content_id("village:dirt")
	for z = lo.z, hi.z do for x = lo.x, hi.x do for y = math.max(lo.y, Y - 3), math.min(hi.y, Y) do
		data[a:index(x, y, z)] = y == Y and g or d
	end end end
	vm:set_data(data)
	vm:write_to_map()
end)

local store = core.get_mod_storage()
local function build()
	house(-14, 8) house(-3, 10) house(8, 8)
	for x = -14, 14 do for z = 3, 4 do S(x, 0, z, "path") end end
	for z = -12, 8 do S(0, 0, z, "path") end
	for _, t in ipairs({{-18, 3}, {18, 2}, {-9, -6}, {10, -7}, {20, 14}, {-20, 15}, {5, 20}}) do tree(t[1], t[2]) end
	for _, l in ipairs({{-6, 1}, {6, 1}}) do S(l[1], 1, l[2], "log") S(l[1], 2, l[2], "log") S(l[1], 3, l[2], "lamp") end
	for i, v in ipairs({{-8, 2, "farmer"}, {3, 0, "baker"}, {9, 3, "farmer"}, {-3, 5, "smith"}, {4, 6, "librarian"}}) do
		persona.spawn(vector.new(v[1], Y + 1, v[2]), v[3], "villager-" .. i)
	end
	store:set_int("built", 1)
end

core.register_on_joinplayer(function(player)
	player:hud_set_hotbar_itemcount(8)
	core.change_player_privs(player:get_player_name(), {give = true})
	if store:get_int("built") == 1 then return end
	core.emerge_area(vector.new(-32, 0, -32), vector.new(32, 24, 32), function(_, _, left)
		if left == 0 and store:get_int("built") ~= 1 then build() end
	end)
end)

core.register_on_newplayer(function(player)
	local inv = player:get_inventory()
	inv:add_item("main", "village:apple 10")
	inv:add_item("main", "village:flower 10")
	core.chat_send_player(player:get_player_name(), "Look at a villager and press E (or right-click) to talk. Or press T and type to whoever is nearest. Left-click hits them... and they'll remember.")
end)
