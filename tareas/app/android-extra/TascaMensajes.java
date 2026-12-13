package io.github.pmorenod16.tasca;

import android.content.Context;
import android.content.SharedPreferences;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Avisos push de tus otros dispositivos: si empiezas a estudiar en el ordenador (o en otro móvil), este móvil
 * bloquea las apps aunque Tasca esté cerrada; si paras, las desbloquea.
 */
public class TascaMensajes extends FirebaseMessagingService {
    @Override
    public void onNewToken(String token) {
        getSharedPreferences(BloqueoServicio.PREFS, MODE_PRIVATE).edit().putString("token_push", token).putBoolean("token_nuevo", true).apply();
    }

    @Override
    public void onMessageReceived(RemoteMessage m) {
        Map<String, String> d = m.getData();
        if (!"reloj".equals(d.get("tipo"))) return;
        Context c = getApplicationContext();
        SharedPreferences p = c.getSharedPreferences(BloqueoServicio.PREFS, MODE_PRIVATE);
        if (d.get("origen") != null && d.get("origen").equals(p.getString("disp", ""))) return; // lo he mandado yo
        long enviado = parse(d.get("enviado"));
        if (enviado > 0 && enviado < p.getLong("push_ultimo", 0)) return; // llega uno más viejo que el último
        long hasta = parse(d.get("hasta"));
        // los relojes de los dispositivos no van exactos: se usa lo que quedaba al enviarlo, no la hora del otro
        long ahoraOrigen = parse(d.get("ahora"));
        if (hasta > 0 && ahoraOrigen > 0) hasta = System.currentTimeMillis() + (hasta - ahoraOrigen);
        String a = d.get("apps");
        Set<String> apps = a == null || a.isEmpty() ? new HashSet<>() : new HashSet<>(Arrays.asList(a.split(",")));
        if (apps.isEmpty()) apps = new HashSet<>(p.getStringSet("apps", new HashSet<>()));
        long desdeOrigen = parse(d.get("desde"));
        long desdeLocal = desdeOrigen > 0 && ahoraOrigen > 0 ? System.currentTimeMillis() - (ahoraOrigen - desdeOrigen) : 0;
        // tramos relativos → a la hora de este móvil
        StringBuilder tr = new StringBuilder();
        long ahora = System.currentTimeMillis();
        String rel = d.get("tramos");
        if (rel != null && !rel.isEmpty()) for (String t : rel.split(",")) {
            String[] x = t.split("_");
            try { if (tr.length() > 0) tr.append(','); tr.append(ahora + Long.parseLong(x[0])).append('_').append(ahora + Long.parseLong(x[1])); } catch (Exception ignored) {}
        }
        p.edit().putStringSet("apps", apps).putLong("hasta", hasta).putString("tramos", tr.toString()).putLong("desde", desdeLocal).putLong("push_ultimo", enviado).commit();
        try {
            if (hasta > System.currentTimeMillis() && !apps.isEmpty() && BloqueoPlugin.accesoUso(c)) BloqueoServicio.arrancar(c);
            else BloqueoServicio.parar(c);
        } catch (Exception ignored) {}
    }

    private static long parse(String s) { try { return Long.parseLong(s); } catch (Exception e) { return 0; } }
}
