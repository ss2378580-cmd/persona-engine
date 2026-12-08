-- Automatic test in the real game. Only runs when persona_selftest = true.
local function log(s) core.log("action", "[persona selftest] " .. s) end
local function villagers()
	local out = {}
	for _, e in pairs(core.luaentities) do if e.name == "persona_npcs:villager" then out[#out + 1] = e end end
	return out
end
core.register_on_joinplayer(function(player)
	local name = player:get_player_name()
	core.after(6, function()
		local all, named = villagers(), 0
		for _, e in ipairs(all) do if e.display then named = named + 1 end end
		log("villagers " .. #all .. " named " .. named)
		local ent = all[1]
		if not ent then log("FAIL no villagers") return core.request_shutdown() end
		player:set_pos(ent.object:get_pos():offset(0, 0, -2.5))
		player:set_look_horizontal(0)
		ent:on_rightclick(player)
		core.after(2, function()
			local send = function(fields)
				for _, f in ipairs(core.registered_on_player_receive_fields) do f(player, "persona:talk", fields) end
			end
			send({say = "I'm looking for my lost dog", key_enter_field = "say"})
			core.after(2, function()
				send({say = "Do you remember me?", send = "Say"})
				core.after(2, function()
					persona.event(ent, name, {type = "gift", item = "apple"}, function(r)
						log(r and r.mood == "grateful" and "PASS gift" or "FAIL gift")
					end)
					persona.event(ent, name, {type = "talk", text = "do you remember me"}, function(r)
						log((r and r.line:find("lost dog")) and "PASS memory: " .. r.line or "FAIL memory: " .. tostring(r and r.line))
					end)
					core.after(8, function()
						ent:on_punch(player)
						core.after(3, function()
							log("after a punch the plan is " .. tostring(ent.plan))
							core.after(tonumber(core.settings:get("persona_selftest_stay")) or 1, function() core.request_shutdown("Test finished") end)
						end)
					end)
				end)
			end)
		end)
	end)
end)
