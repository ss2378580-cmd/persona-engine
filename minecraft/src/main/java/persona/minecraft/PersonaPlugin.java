package persona.minecraft;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import io.papermc.paper.event.player.PlayerTradeEvent;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.AbstractVillager;
import org.bukkit.entity.IronGolem;
import org.bukkit.entity.Monster;
import org.bukkit.entity.Player;
import org.bukkit.entity.Projectile;
import org.bukkit.entity.Villager;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntityDeathEvent;
import org.bukkit.event.entity.EntityTargetLivingEntityEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.potion.PotionEffect;
import org.bukkit.potion.PotionEffectType;
import org.bukkit.util.Vector;

public class PersonaPlugin extends JavaPlugin implements Listener {
    private static final double EARSHOT = 10;
    private Engine engine;
    private NamespacedKey nameKey;
    private Material gift;
    private final Map<String, Long> last = new HashMap<>();
    private final Map<String, Long> refusing = new HashMap<>();
    private record Hunt(UUID villager, long at) { }
    private static final long HUNT_MS = 60_000;
    private final Map<UUID, Hunt> hunts = new HashMap<>();
    private final Set<UUID> naming = new HashSet<>();

    @Override
    public void onEnable() {
        saveDefaultConfig();
        engine = new Engine(getConfig().getString("engine-url", "http://127.0.0.1:7878"));
        Material m = Material.matchMaterial(getConfig().getString("gift", "BREAD"));
        gift = m != null && m.isItem() ? m : Material.BREAD;
        nameKey = new NamespacedKey(this, "name");
        getServer().getPluginManager().registerEvents(this, this);
        getServer().getScheduler().runTaskTimer(this, this::nameVillagers, 40, 100);
        engine.health().whenComplete((ok, err) -> onMainThread(() -> {
            if (err == null) getLogger().info("Connected to the persona engine.");
            else getLogger().warning("The persona engine is not running. Start it with: npm start");
        }));
    }

    // ---- what players do ----

    @EventHandler(ignoreCancelled = true)
    public void onClick(PlayerInteractEntityEvent e) {
        if (e.getHand() != EquipmentSlot.HAND || !(e.getRightClicked() instanceof Villager v)) return;
        Player p = e.getPlayer();
        ItemStack held = p.getInventory().getItemInMainHand();
        if (p.isSneaking() && !held.getType().isAir()) {
            e.setCancelled(true);
            if (onCooldown(p, v, "gift")) return;
            String item = held.getType().getKey().getKey().replace('_', ' ');
            // The gift only changes hands once the villager has actually responded.
            send(p, v, "gift", null, item, () -> p.getInventory().removeItem(new ItemStack(held.getType(), 1)).isEmpty());
            return;
        }
        Long until = refusing.get(key(p, v));
        if (until != null && until > System.currentTimeMillis()) e.setCancelled(true);
        if (!onCooldown(p, v, "greet")) send(p, v, "greet", null, null, null);
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onHit(EntityDamageByEntityEvent e) {
        if (!(e.getEntity() instanceof Villager v)) return;
        Player p = e.getDamager() instanceof Player direct ? direct
                : e.getDamager() instanceof Projectile shot && shot.getShooter() instanceof Player shooter ? shooter : null;
        if (p != null && !onCooldown(p, v, "hit")) send(p, v, "hit", null, null, null);
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onTrade(PlayerTradeEvent e) {
        AbstractVillager a = e.getVillager();
        if (a instanceof Villager v && !onCooldown(e.getPlayer(), v, "trade")) send(e.getPlayer(), v, "trade", null, null, null);
    }

    /** Remembers which villager a monster went after, because it turns on the player once hit. */
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onHunt(EntityTargetLivingEntityEvent e) {
        if (!(e.getEntity() instanceof Monster m) || !(e.getTarget() instanceof Villager v)) return;
        long now = System.currentTimeMillis();
        if (hunts.size() > 200) hunts.values().removeIf(h -> now - h.at > HUNT_MS);
        hunts.put(m.getUniqueId(), new Hunt(v.getUniqueId(), now));
    }

    /** Killing a monster that was hunting a villager counts as helping that villager. */
    @EventHandler
    public void onKill(EntityDeathEvent e) {
        Hunt hunt = hunts.remove(e.getEntity().getUniqueId());
        Player p = e.getEntity().getKiller();
        if (p == null || hunt == null || System.currentTimeMillis() - hunt.at > HUNT_MS) return;
        if (getServer().getEntity(hunt.villager) instanceof Villager v && v.isValid()) send(p, v, "help", null, null, null);
    }

    @Override
    public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
        if (cmd.getName().equals("persona")) {
            engine.health().whenComplete((ok, err) -> onMainThread(() -> sender.sendMessage(err == null
                    ? Component.text("The persona engine is running.", NamedTextColor.GREEN)
                    : Component.text("The persona engine is not running. Start it with: npm start", NamedTextColor.RED))));
            return true;
        }
        if (!(sender instanceof Player p)) {
            sender.sendMessage("Only players can talk to villagers.");
            return true;
        }
        if (args.length == 0) return false;
        Villager v = listener(p);
        if (v == null) {
            p.sendMessage(Component.text("There is no villager close enough to hear you.", NamedTextColor.GRAY));
            return true;
        }
        if (onCooldown(p, v, "talk")) return true;
        String text = String.join(" ", args);
        p.sendMessage(Component.text("You: " + text, NamedTextColor.GRAY));
        send(p, v, "talk", text, null, null);
        return true;
    }

    /** Who the player is talking to: the villager nearest the middle of their view, else the closest one. */
    private Villager listener(Player p) {
        Location eye = p.getEyeLocation();
        Vector look = eye.getDirection();
        return p.getNearbyEntities(6, 4, 6).stream().filter(Villager.class::isInstance).map(Villager.class::cast)
                .min(Comparator.comparingDouble(v -> {
                    Vector to = v.getEyeLocation().toVector().subtract(eye.toVector());
                    double distance = to.length();
                    double angle = distance < 0.01 ? 0 : Math.toDegrees(to.angle(look));
                    // In view: best-aimed first. Out of view: closest, and always after anyone in view.
                    return angle < 40 ? angle : 100 + distance;
                })).orElse(null);
    }

    // ---- talking to the engine ----

    private interface Check { boolean ok(); }

    private void send(Player p, Villager v, String type, String text, String item, Check onReply) {
        JsonObject who = new JsonObject();
        who.addProperty("id", p.getUniqueId().toString());
        who.addProperty("name", p.getName());
        JsonObject ev = new JsonObject();
        ev.addProperty("type", type);
        if (text != null) ev.addProperty("text", text);
        if (item != null) ev.addProperty("item", item);
        JsonArray witnesses = new JsonArray();
        for (var n : v.getNearbyEntities(16, 8, 16)) if (n instanceof Villager) witnesses.add(n.getUniqueId().toString());
        JsonObject body = about(v);
        body.add("player", who);
        body.add("event", ev);
        body.add("witnesses", witnesses);
        ask("/v1/event", body, reply -> {
            if (!p.isOnline()) return;
            if (onReply != null && !onReply.ok()) return;
            name(v, reply.get("name").getAsString());
            say(p, v, reply.get("name").getAsString(), reply.get("line").getAsString());
            act(p, v, reply.get("action").getAsString());
        }, () -> {
            if (cooling("down:" + p.getUniqueId(), 30_000)) return;
            p.sendMessage(Component.text("Villagers can't respond: the persona engine is not running.", NamedTextColor.RED));
        });
    }

    private JsonObject about(Villager v) {
        JsonObject o = new JsonObject();
        o.addProperty("world", v.getWorld().getUID().toString());
        o.addProperty("npc", v.getUniqueId().toString());
        String job = v.getProfession().getKey().getKey().replace('_', ' ');
        o.addProperty("job", job.equals("none") || job.equals("nitwit") ? "villager" : job);
        return o;
    }

    private void ask(String path, JsonObject body, Consumer<JsonObject> then, Runnable failed) {
        engine.post(path, body).whenComplete((reply, err) -> onMainThread(() -> {
            if (err == null) {
                then.accept(reply);
                return;
            }
            if (!cooling("log", 30_000)) getLogger().warning("Persona engine problem: " + err.getMessage());
            failed.run();
        }));
    }

    private void onMainThread(Runnable r) {
        if (isEnabled()) getServer().getScheduler().runTask(this, r);
    }

    // ---- showing the response ----

    private void say(Player p, Villager v, String name, String line) {
        Component msg = Component.text(name + ": ", NamedTextColor.GOLD).append(Component.text(line, NamedTextColor.WHITE));
        p.sendMessage(msg);
        for (var n : v.getNearbyEntities(EARSHOT, EARSHOT, EARSHOT)) if (n instanceof Player o && !o.equals(p)) o.sendMessage(msg);
    }

    void act(Player p, Villager v, String action) {
        if (!v.isValid()) return;
        switch (action) {
            case "flee" -> {
                // Villagers also panic at random, so keep steering until this one has got away.
                int[] left = {10};
                getServer().getScheduler().runTaskTimer(this, t -> {
                    if (left[0]-- <= 0 || !p.isOnline() || !v.isValid() || p.getWorld() != v.getWorld()
                            || v.getLocation().distanceSquared(p.getLocation()) > 100) t.cancel();
                    else flee(p, v);
                }, 1, 8);
            }
            case "refuse" -> {
                refusing.put(key(p, v), System.currentTimeMillis() + 60_000);
                p.closeInventory();
            }
            case "guards" -> v.getNearbyEntities(24, 8, 24).forEach(n -> { if (n instanceof IronGolem g) g.setTarget(p); });
            case "gift" -> v.getWorld().dropItem(v.getLocation().add(0, 1, 0), new ItemStack(gift));
            case "discount" -> p.addPotionEffect(new PotionEffect(PotionEffectType.HERO_OF_THE_VILLAGE, 20 * 120, 0));
            case "follow" -> {
                int[] left = {15};
                getServer().getScheduler().runTaskTimer(this, t -> {
                    if (left[0]-- <= 0 || !p.isOnline() || !v.isValid() || p.getWorld() != v.getWorld()) t.cancel();
                    else if (v.getLocation().distanceSquared(p.getLocation()) > 9) v.getPathfinder().moveTo(p, 0.8);
                }, 1, 20);
            }
            default -> { }
        }
    }

    /** Runs away at the villager's own height, so it doesn't head for the roof when indoors. */
    private void flee(Player p, Villager v) {
        Vector away = v.getLocation().toVector().subtract(p.getLocation().toVector()).setY(0);
        if (away.lengthSquared() < 0.01) away = new Vector(1, 0, 0);
        away.normalize();
        // Straight away if possible; otherwise sideways, or a shorter run, rather than into a wall.
        for (int distance : new int[] {10, 5}) {
            for (int angle : new int[] {0, 45, -45, 90, -90}) {
                Location to = v.getLocation().add(away.clone().rotateAroundY(Math.toRadians(angle)).multiply(distance));
                var path = v.getPathfinder().findPath(to);
                if (path != null && path.canReachFinalPoint()) {
                    v.getPathfinder().moveTo(path, 1.3);
                    return;
                }
            }
        }
    }

    /** Puts a villager's name above its head, unless a player already named it with a name tag. */
    private void name(Villager v, String name) {
        var data = v.getPersistentDataContainer();
        if (!data.has(nameKey) && v.customName() != null) return;
        if (name.equals(data.get(nameKey, PersistentDataType.STRING))) return;
        data.set(nameKey, PersistentDataType.STRING, name);
        v.customName(Component.text(name));
    }

    private void nameVillagers() {
        for (Player p : getServer().getOnlinePlayers()) {
            for (var n : p.getNearbyEntities(16, 8, 16)) {
                if (!(n instanceof Villager v) || v.getPersistentDataContainer().has(nameKey) || v.customName() != null) continue;
                if (naming.size() >= 10 || !naming.add(v.getUniqueId())) continue;
                ask("/v1/npc", about(v), reply -> {
                    naming.remove(v.getUniqueId());
                    name(v, reply.get("name").getAsString());
                }, () -> naming.remove(v.getUniqueId()));
            }
        }
    }

    // ---- cooldowns ----

    private static String key(Player p, Villager v) {
        return p.getUniqueId() + "/" + v.getUniqueId();
    }

    private boolean onCooldown(Player p, Villager v, String type) {
        return cooling(key(p, v) + type, 1500);
    }

    private boolean cooling(String what, long ms) {
        long now = System.currentTimeMillis();
        if (last.size() > 500) last.values().removeIf(t -> now - t > 60_000);
        Long before = last.get(what);
        if (before != null && now - before < ms) return true;
        last.put(what, now);
        return false;
    }
}
