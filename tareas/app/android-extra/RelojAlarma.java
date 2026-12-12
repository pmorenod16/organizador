package io.github.pmorenod16.tasca;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Cambia la notificación del reloj cuando empieza solo el siguiente tramo (descanso → bloque → descanso…),
 * aunque Tasca esté cerrada. La app le deja la lista de tramos que vienen; esto se despierta al acabar cada uno.
 */
public class RelojAlarma extends BroadcastReceiver {
    private static final String PREFS = "tasca_reloj";

    static void guardar(Context c, JSONArray siguientes, long finActual) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("cadena", siguientes == null ? "[]" : siguientes.toString()).commit();
        programar(c, siguientes != null && siguientes.length() > 0 ? finActual : 0);
    }

    /** ¿Viene otro tramo después de «fin»? (entonces la notificación no se quita sola al llegar a cero) */
    static boolean hayMas(Context c, long fin) {
        try {
            JSONArray l = new JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("cadena", "[]"));
            for (int i = 0; i < l.length(); i++) if (l.getJSONObject(i).optLong("base") > fin) return true;
        } catch (Exception ignored) {}
        return false;
    }

    private static PendingIntent intent(Context c) {
        return PendingIntent.getBroadcast(c, 4200, new Intent(c, RelojAlarma.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void programar(Context c, long cuando) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = intent(c);
        am.cancel(pi);
        if (cuando <= 0) return;
        long t = cuando + 300;
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
            else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
        } catch (Exception e) { am.set(AlarmManager.RTC_WAKEUP, t, pi); }
    }

    @Override
    public void onReceive(Context c, Intent i) {
        try {
            JSONArray l = new JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("cadena", "[]"));
            long ahora = System.currentTimeMillis();
            for (int k = 0; k < l.length(); k++) {
                JSONObject s = l.getJSONObject(k);
                if (s.optLong("base") <= ahora + 500) continue; // ya pasado
                JSONObject d = new JSONObject();
                d.put("titulo", s.optString("titulo")); d.put("texto", s.optString("texto"));
                d.put("base", s.optLong("base")); d.put("cuentaAtras", true); d.put("pausa", false); d.put("color", s.optString("color", "#8E7CC3"));
                TemporizadorPlugin.publicar(c, d);
                // el widget de Estudio también
                JSONObject w = new JSONObject();
                w.put("estado", "corriendo"); w.put("titulo", s.optString("titulo")); w.put("texto", s.optString("texto"));
                w.put("base", s.optLong("base")); w.put("cuentaAtras", true); w.put("restante", 0);
                TascaWidgetEstudio.guardarEstado(c, w.toString(), hayMas(c, s.optLong("base")) ? 0 : s.optLong("base"));
                programar(c, s.optLong("base"));
                return;
            }
        } catch (Exception ignored) {}
    }
}
