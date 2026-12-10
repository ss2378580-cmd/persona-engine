-- Villagers driven by the persona engine.
local http = core.request_http_api() -- must be called while the mod loads
local URL = core.settings:get("persona_url") or "http://127.0.0.1:7878"

persona = {}
local OFFLINE = "(They stare blankly. The persona engine isn't running. Close the game and start it with play.cmd.)"

-- ---- talking to the engine ----

local world_id
local function world()
	if not world_id then
		local store = core.get_worldpath() .. "/persona_world.txt"
		local f = io.open(store)
		world_id = f and f:read("*l")
		if f then f:close() end
		if not world_id or world_id == "" then
			world_id = "luanti-" .. core.sha1(store .. core.get_us_time() .. math.random()):sub(1, 16)
			core.safe_file_write(store, world_id)
		end
	end
	return world_id
end

local function post(path, data, done)
	if not http then
		core.log("error", "[persona] secure.http_mods must include persona_npcs")
		return done(nil)
	end
	http.fetch({
		url = URL .. path, method = "POST", timeout = 10,
		data = core.write_json(data), extra_headers = {"Content-Type: application/json"},
	}, function(res)
		local reply = res.succeeded and res.code == 200 and core.parse_json(res.data)
		if not reply then
			core.log("warning", "[persona] engine problem, code " .. tostring(res.code) .. " " .. tostring(res.data))
		end
		done(reply or nil)
	end)
end

local function look(ent, reply)
	ent.display = reply.name
	ent.object:set_properties({nametag = reply.name .. "\n" .. reply.job, infotext = reply.name})
end

--- Tell the engine something happened to a villager. done(reply) gets nil if the engine is off.
function persona.event(ent, player_name, event, done)
	local witnesses = {}
	for _, o in ipairs(core.get_objects_inside_radius(ent.object:get_pos(), 16)) do
		local e = o:get_luaentity()
		if e and e.name == "persona_npcs:villager" and e ~= ent then witnesses[#witnesses + 1] = e.id end
	end
	post("/v1/event", {
		world = world(), npc = ent.id, job = ent.job,
		player = {id = player_name, name = player_name},
		event = event, witnesses = #witnesses > 0 and witnesses or nil,
	}, function(reply)
		if reply and ent.object:is_valid() then look(ent, reply) end
		done(reply)
	end)
end

-- ---- the conversation window ----

local open = {} -- player name -> {ent=, text=}
local esc = core.formspec_escape

local function show(name)
	local c = open[name]
	if not c then return end
	core.show_formspec(name, "persona:talk", table.concat({
		"formspec_version[6]size[12,6.4]no_prepend[]bgcolor[#1b1b24f0]field_close_on_enter[say;false]set_focus[say;true]",
		"label[0.6,0.7;", esc(core.colorize("#ffd479", c.ent.display or "Villager") .. "  " .. (c.mood or "")), "]",
		"textarea[0.6,1.1;10.8,2.2;;;", esc(c.text), "]",
		"field[0.6,3.9;8.4,0.9;say;Say something;]button[9.2,3.9;2.2,0.9;send;Say]",
		"button[0.6,5.1;5.2,0.9;give;Give what you're holding]button_exit[6.2,5.1;5.2,0.9;bye;Goodbye]",
	}))
end

local act

local function tell(player, ent, event, after)
	local name = player:get_player_name()
	local c = open[name]
	if c and c.ent == ent then c.text = "..." end
	persona.event(ent, name, event, function(reply)
		local p = core.get_player_by_name(name)
		if not p then return end
		c = open[name]
		if c and c.ent == ent then
			c.text = reply and reply.line or OFFLINE
			c.mood = reply and reply.mood
			show(name)
		else
			core.chat_send_player(name, reply and (reply.name .. ": " .. reply.line) or OFFLINE)
		end
		if reply then
			if after then after(p) end
			act(p, ent, reply)
		end
	end)
end

function persona.talk_to(player, ent)
	local name = player:get_player_name()
	if ent.refuse[name] and ent.refuse[name] > core.get_gametime() then
		core.chat_send_player(name, (ent.display or "The villager") .. " turns away from you.")
		return
	end
	open[name] = {ent = ent, text = "..."}
	show(name)
	tell(player, ent, {type = "greet"})
end

core.register_on_player_receive_fields(function(player, form, fields)
	if form ~= "persona:talk" then return end
	local name = player:get_player_name()
	local c = open[name]
	if not c then return true end
	if fields.quit then
		open[name] = nil
	elseif not c.ent.object:is_valid() or c.ent.object:get_pos():distance(player:get_pos()) > 12 then
		open[name] = nil
		core.close_formspec(name, "persona:talk")
	elseif fields.give then
		local held = player:get_wielded_item()
		if held:is_empty() then
			c.text = "(You aren't holding anything to give.)"
			return show(name) or true
		end
		local item = held:get_name()
		tell(player, c.ent, {type = "gift", item = held:get_short_description():lower()}, function(p)
			p:get_inventory():remove_item("main", ItemStack(item)) -- only once they've responded
		end)
	elseif (fields.send or fields.key_enter_field == "say") and fields.say and fields.say:trim() ~= "" then
		tell(player, c.ent, {type = "talk", text = fields.say})
	end
	return true
end)

core.register_on_leaveplayer(function(player) open[player:get_player_name()] = nil end)

-- ---- other ways to talk, for when right-click is awkward ----

--- The villager the player is looking at, within reach, or nil.
function persona.looked_at(player, reach)
	local eye = player:get_pos():offset(0, player:get_properties().eye_height, 0)
	local to = eye + player:get_look_dir() * (reach or 6)
	for hit in core.raycast(eye, to, true, false) do
		if hit.type == "node" then return nil end
		local e = hit.type == "object" and hit.ref:get_luaentity()
		if e and e.name == "persona_npcs:villager" then return e end
	end
end

--- The villager looked at, else the nearest one close by.
local function listener(player)
	local ent = persona.looked_at(player)
	if ent then return ent end
	local best, dist
	for _, o in ipairs(core.get_objects_inside_radius(player:get_pos(), 6)) do
		local e = o:get_luaentity()
		local d = e and e.name == "persona_npcs:villager" and o:get_pos():distance(player:get_pos())
		if d and (not dist or d < dist) then best, dist = e, d end
	end
	return best
end

-- E (the "special" key) while looking at a villager opens the conversation.
local held = {}
core.register_globalstep(function()
	for _, player in ipairs(core.get_connected_players()) do
		local name = player:get_player_name()
		local down = player:get_player_control().aux1
		if down and not held[name] then
			local ent = persona.looked_at(player)
			if ent then persona.talk_to(player, ent) end
		end
		held[name] = down
	end
end)

-- Chat (T) near a villager is said to them.
core.register_on_chat_message(function(name, message)
	local player = core.get_player_by_name(name)
	local ent = player and listener(player)
	if not ent then return false end
	if ent.refuse[name] and ent.refuse[name] > core.get_gametime() then
		core.chat_send_player(name, (ent.display or "The villager") .. " turns away from you.")
	else
		tell(player, ent, {type = "talk", text = message:sub(1, 300)})
	end
	return false
end)

-- ---- acting on feelings ----

function act(player, ent, reply)
	if not ent.object:is_valid() then return end
	local name = player:get_player_name()
	if reply.action == "flee" then
		ent.plan, ent.who, ent.timer = "flee", name, 4
		core.close_formspec(name, "persona:talk")
		open[name] = nil
		core.chat_send_player(name, reply.name .. " runs away: " .. reply.line)
	elseif reply.action == "follow" then
		ent.plan, ent.who, ent.timer = "follow", name, 20
	elseif reply.action == "refuse" then
		ent.refuse[name] = core.get_gametime() + 30
	elseif reply.action == "gift" and persona.gift then
		player:get_inventory():add_item("main", persona.gift)
		core.chat_send_player(name, reply.name .. " gave you something!")
	elseif reply.action == "guards" then
		core.chat_send_player(name, reply.name .. " shouts for the whole village to hear!")
	end
end

-- ---- the villager ----

local fill = function(c) return "[fill:8x8:" .. c end
local SKIN = {"#f1c9a5", "#d9a173", "#b07848", "#8a5a36", "#5f3d26"}
local HAIR = {"#2a1c14", "#5a3a20", "#a8752f", "#7a2f1a", "#8d8d8d"}
local SHIRT = {"#b5483a", "#3a6ea5", "#4f8a4c", "#8a5aa0", "#c28b2c", "#3b8686"}

core.register_entity("persona_npcs:villager", {
	initial_properties = {
		visual = "mesh", mesh = "persona_villager.obj", physical = true, collide_with_objects = true,
		collisionbox = {-0.35, 0, -0.35, 0.35, 1.95, 0.35}, stepheight = 1.1,
		backface_culling = false, nametag_color = "#ffffff",
	},
	on_activate = function(self, static)
		local d = core.deserialize(static) or {}
		self.id = d.id or ("npc-" .. core.sha1(core.get_us_time() .. math.random()):sub(1, 12))
		self.job = d.job or "villager"
		self.home = d.home and vector.copy(d.home) or self.object:get_pos():round() -- saving drops vector methods
		self.refuse, self.plan, self.timer = {}, "idle", 1
		self.object:set_armor_groups({immortal = 1})
		self.object:set_acceleration({x = 0, y = -9.8, z = 0})
		-- Looks come from the id, so a villager always looks the same.
		local n = tonumber(core.sha1(self.id):sub(1, 6), 16)
		local one = function(t, k) return fill(t[math.floor(n / k) % #t + 1]) end
		self.object:set_properties({textures = {one(SKIN, 1), one(SHIRT, 7), fill("#3d3a4a"), one(HAIR, 53), fill("#15151c")}})
		post("/v1/npc", {world = world(), npc = self.id, job = self.job}, function(reply)
			if reply and self.object:is_valid() then look(self, reply) end
		end)
	end,
	get_staticdata = function(self) return core.serialize({id = self.id, job = self.job, home = self.home}) end,
	on_rightclick = function(self, player) if player:is_player() then persona.talk_to(player, self) end end,
	on_punch = function(self, player)
		if player and player:is_player() and core.get_us_time() - (self.hit_at or 0) > 1500000 then
			self.hit_at = core.get_us_time()
			tell(player, self, {type = "hit"})
		end
		return true
	end,
	on_step = function(self, dt)
		self.timer = self.timer - dt
		local o, pos = self.object, self.object:get_pos()
		local v = o:get_velocity()
		local p = self.who and core.get_player_by_name(self.who)
		local busy
		for _, c in pairs(open) do busy = busy or c.ent == self end
		if self.timer <= 0 then
			self.who = nil
			if self.plan ~= "walk" and not busy and math.random() < 0.6 then
				local to = self.home:offset(math.random(-5, 5), 0, math.random(-5, 5))
				self.plan, self.dir, self.timer = "walk", pos:direction(to), math.random(1, 3)
			else
				self.plan, self.timer = "idle", math.random(2, 5)
			end
		end
		local dir, speed = nil, 0
		if self.plan == "flee" and p then dir, speed = p:get_pos():direction(pos), 4
		elseif self.plan == "follow" and p then
			dir = pos:direction(p:get_pos())
			speed = pos:distance(p:get_pos()) > 3 and 3 or 0
		elseif self.plan == "walk" and not busy then dir, speed = self.dir, 1.2
		end
		if not dir then -- look at whoever is nearby
			for _, q in ipairs(core.get_connected_players()) do
				if q:get_pos():distance(pos) < 5 then dir = pos:direction(q:get_pos()) end
			end
		end
		if dir and (dir.x ~= 0 or dir.z ~= 0) then
			dir = vector.new(dir.x, 0, dir.z):normalize()
			o:set_yaw(core.dir_to_yaw(dir))
		else
			dir = vector.zero()
		end
		o:set_velocity({x = dir.x * speed, y = v.y, z = dir.z * speed})
	end,
})

function persona.spawn(pos, job, id)
	return core.add_entity(pos, "persona_npcs:villager", core.serialize({id = id, job = job, home = pos:round()}))
end

core.register_chatcommand("villager", {
	params = "[job]", description = "Add a villager next to you", privs = {give = true},
	func = function(name, job)
		persona.spawn(core.get_player_by_name(name):get_pos():offset(2, 0.5, 0), job ~= "" and job:sub(1, 40) or "villager")
		return true, "A new villager has arrived."
	end,
})

if core.settings:get_bool("persona_selftest") then
	dofile(core.get_modpath("persona_npcs") .. "/selftest.lua")
end
