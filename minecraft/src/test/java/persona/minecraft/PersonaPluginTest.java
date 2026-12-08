package persona.minecraft;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.damage.DamageSource;
import org.bukkit.damage.DamageType;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.Villager;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockbukkit.mockbukkit.MockBukkit;
import org.mockbukkit.mockbukkit.ServerMock;
import org.mockbukkit.mockbukkit.entity.PlayerMock;

class PersonaPluginTest {
    ServerMock server;
    HttpServer engine;
    PersonaPlugin plugin;
    PlayerMock player;
    Villager villager;
    final List<JsonObject> received = new CopyOnWriteArrayList<>();
    volatile String action = "none";

    @BeforeEach
    void start() throws Exception {
        engine = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        engine.createContext("/", x -> {
            String in = new String(x.getRequestBody().readAllBytes());
            if (x.getRequestURI().getPath().equals("/v1/event")) received.add(JsonParser.parseString(in).getAsJsonObject());
            byte[] out = ("{\"name\":\"Mira\",\"line\":\"Hello there.\",\"action\":\"" + action + "\"}").getBytes();
            x.sendResponseHeaders(200, out.length);
            x.getResponseBody().write(out);
            x.close();
        });
        engine.start();
        server = MockBukkit.mock();
        plugin = MockBukkit.load(PersonaPlugin.class);
        use("http://127.0.0.1:" + engine.getAddress().getPort());
        var world = server.addSimpleWorld("world");
        player = server.addPlayer("Sam");
        player.setLocation(new Location(world, 0, 5, 0));
        villager = (Villager) world.spawnEntity(new Location(world, 2, 5, 0), EntityType.VILLAGER);
    }

    @AfterEach
    void stop() {
        MockBukkit.unmock();
        engine.stop(0);
    }

    void use(String url) throws Exception {
        var f = PersonaPlugin.class.getDeclaredField("engine");
        f.setAccessible(true);
        f.set(plugin, new Engine(url));
    }

    /** Runs game ticks until a message containing this text arrives. */
    String waitFor(String text) throws Exception {
        StringBuilder seen = new StringBuilder();
        for (int i = 0; i < 400; i++) {
            Thread.sleep(10);
            server.getScheduler().performOneTick();
            for (var m = player.nextComponentMessage(); m != null; m = player.nextComponentMessage()) {
                String s = PlainTextComponentSerializer.plainText().serialize(m);
                if (s.contains(text)) return s;
                seen.append(s).append('\n');
            }
        }
        return fail("never saw '" + text + "', saw: " + seen);
    }

    String sent() {
        return received.getLast().getAsJsonObject("event").get("type").getAsString();
    }

    @Test
    void clickingAVillagerMakesItSpeakAndShowsItsName() throws Exception {
        server.getPluginManager().callEvent(new PlayerInteractEntityEvent(player, villager, EquipmentSlot.HAND));
        assertEquals("Mira: Hello there.", waitFor("Mira"));
        assertEquals("greet", sent());
        assertEquals(villager.getUniqueId().toString(), received.getLast().get("npc").getAsString());
        assertEquals("Mira", PlainTextComponentSerializer.plainText().serialize(villager.customName()));
    }

    @Test
    void talkCommandSendsWhatYouSaid() throws Exception {
        player.performCommand("talk I like pumpkins");
        waitFor("Mira");
        assertEquals("I like pumpkins", received.getLast().getAsJsonObject("event").get("text").getAsString());
    }

    @Test
    void hittingAVillagerIsNoticed() throws Exception {
        server.getPluginManager().callEvent(new EntityDamageByEntityEvent(player, villager, EntityDamageEvent.DamageCause.ENTITY_ATTACK,
                DamageSource.builder(DamageType.PLAYER_ATTACK).withDirectEntity(player).withCausingEntity(player).build(), 1.0));
        waitFor("Mira");
        assertEquals("hit", sent());
    }

    @Test
    void sneakClickGivesOneItem() throws Exception {
        player.setSneaking(true);
        player.getInventory().setItemInMainHand(new ItemStack(Material.APPLE, 3));
        var e = new PlayerInteractEntityEvent(player, villager, EquipmentSlot.HAND);
        server.getPluginManager().callEvent(e);
        assertTrue(e.isCancelled());
        waitFor("Mira");
        assertEquals("gift", sent());
        assertEquals(2, player.getInventory().getItemInMainHand().getAmount());
    }

    @Test
    void youKeepYourGiftWhenTheEngineIsOffAndYouAreToldWhy() throws Exception {
        use("http://127.0.0.1:1");
        player.setSneaking(true);
        player.getInventory().setItemInMainHand(new ItemStack(Material.APPLE, 3));
        server.getPluginManager().callEvent(new PlayerInteractEntityEvent(player, villager, EquipmentSlot.HAND));
        waitFor("persona engine is not running");
        assertEquals(3, player.getInventory().getItemInMainHand().getAmount());
    }

    @Test
    void anAngryVillagerRefusesToTrade() throws Exception {
        action = "refuse";
        server.getPluginManager().callEvent(new PlayerInteractEntityEvent(player, villager, EquipmentSlot.HAND));
        waitFor("Mira");
        var again = new PlayerInteractEntityEvent(player, villager, EquipmentSlot.HAND);
        server.getPluginManager().callEvent(again);
        assertTrue(again.isCancelled());
    }

    @Test
    void talkingToNobodyExplainsWhy() throws Exception {
        villager.remove();
        player.performCommand("talk hello");
        waitFor("no villager close enough");
    }
}
