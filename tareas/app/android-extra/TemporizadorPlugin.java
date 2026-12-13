package io.github.pmorenod16.tasca;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.SystemClock;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Notificación fija con el reloj del Enfoque. El tiempo lo cuenta Android solo (cronómetro del sistema),
 * así sigue bien aunque la app esté en segundo plano o cerrada. Se quita sola al llegar a cero.
 */
@CapacitorPlugin(name = "Temporizador")
public class TemporizadorPlugin extends Plugin {
    // canal nuevo con importancia normal (sin sonido): los de importancia baja no salen en la pantalla de bloqueo
    static final String CANAL = "reloj_estudio";
    static final int ID = 4000;
    /** La última notificación del reloj: el bloqueo de apps la usa como su notificación (así solo hay una) */
    static volatile android.app.Notification ultima = null;
    static volatile boolean visible = false;

    static NotificationManager gestor(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CANAL) == null) {
            NotificationChannel c = new NotificationChannel(CANAL, "Reloj del estudio", NotificationManager.IMPORTANCE_DEFAULT);
            c.setDescription("El tiempo que queda mientras estudias (también en la pantalla de bloqueo)");
            c.setShowBadge(false);
            c.setSound(null, null);
            c.enableVibration(false);
            c.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(c);
            try { nm.deleteNotificationChannel("temporizador"); nm.deleteNotificationChannel("bloqueo"); } catch (Exception ignored) {}
        }
        return nm;
    }

    private NotificationManager gestor() { return gestor(getContext()); }

    @PluginMethod
    public void mostrar(PluginCall call) {
        Context ctx = getContext();
        org.json.JSONObject d = new org.json.JSONObject();
        try {
            d.put("titulo", call.getString("titulo", "Estudio"));
            d.put("texto", call.getString("texto", ""));
            d.put("base", numero(call, "base", System.currentTimeMillis()));
            d.put("cuentaAtras", call.getBoolean("cuentaAtras", true));
            d.put("pausa", call.getBoolean("pausa", false));
            d.put("restante", numero(call, "restante", 0L));
            d.put("color", call.getString("color", "#8E7CC3"));
        } catch (Exception ignored) {}
        // los tramos que vienen solos (descanso → siguiente bloque…): Android cambia la notificación al llegar
        org.json.JSONArray sig = null;
        try { if (call.getData().has("siguientes")) sig = call.getData().getJSONArray("siguientes"); } catch (Exception ignored) {}
        RelojAlarma.guardar(ctx, sig, d.optBoolean("pausa") ? 0 : d.optLong("base"));
        publicar(ctx, d);
        call.resolve();
    }

    /** Pone la notificación del reloj (desde la app o desde la alarma de cambio de tramo) */
    static void publicar(Context ctx, org.json.JSONObject d) {
        String titulo = d.optString("titulo", "Estudio");
        String texto = d.optString("texto", "");
        long base = d.optLong("base", System.currentTimeMillis());
        boolean cuentaAtras = d.optBoolean("cuentaAtras", true);
        boolean pausa = d.optBoolean("pausa", false);
        long restante = d.optLong("restante", 0L);   // en pausa: lo que queda (o lo que llevas, si cuenta hacia arriba)
        String color = d.optString("color", "#8E7CC3");

        Intent abrir = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (abrir != null) { abrir.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT); abrir.putExtra("tasca_accion", "ver-estudio"); }
        PendingIntent pi = PendingIntent.getActivity(ctx, ID, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        int icono = ctx.getResources().getIdentifier("ic_stat_tasca", "drawable", ctx.getPackageName());
        if (icono == 0) icono = ctx.getApplicationInfo().icon;

        // Reloj grande con una vista propia (el cronómetro del sistema en la cabecera es muy pequeño).
        // El Chronometer cuenta con el reloj de arranque del móvil: se pasa la base a ese reloj.
        long ahora = System.currentTimeMillis(), arranque = SystemClock.elapsedRealtime();
        long baseCrono = pausa ? (cuentaAtras ? arranque + restante : arranque - restante)
                               : (cuentaAtras ? arranque + (base - ahora) : arranque - (ahora - base));
        // en pausa el tiempo va como texto fijo: un cronómetro parado se calcula al pintar la notificación
        String fijo = pausa ? formato(restante) : null;
        RemoteViews peque = vista(ctx, "notif_reloj", titulo, texto, baseCrono, !pausa, cuentaAtras, fijo);
        RemoteViews grande = vista(ctx, "notif_reloj_grande", titulo, texto, baseCrono, !pausa, cuentaAtras, fijo);
        int col;
        try { col = Color.parseColor(color); } catch (Exception e) { col = 0xFF8E7CC3; }

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CANAL)
            .setSmallIcon(icono)
            .setContentTitle(titulo)
            .setContentText(texto)
            .setColor(col)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(peque)
            .setCustomBigContentView(grande)
            .setShowWhen(false)
            .setContentIntent(pi)
            .setOngoing(!pausa)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);
        if (!pausa && cuentaAtras && !RelojAlarma.hayMas(ctx, base)) {
            long queda = base - ahora;
            if (queda > 0) b.setTimeoutAfter(queda + 1000); // al llegar a cero se quita (llega el aviso de fin)
        }
        android.app.Notification n = b.build();
        ultima = n; visible = true;
        gestor(ctx).notify(ID, n);
    }

    /** Número de la llamada venga como venga (entero, largo o decimal): getLong devolvía 0 si llegaba con decimales */
    static long numero(PluginCall call, String nombre, long defecto) {
        Object o = call.getData().opt(nombre);
        if (o instanceof Number) return ((Number) o).longValue();
        try { return Long.parseLong(String.valueOf(o)); } catch (Exception e) { return defecto; }
    }

    static String formato(long ms) {
        long s = Math.max(0, Math.round(ms / 1000.0)), h = s / 3600, m = (s % 3600) / 60, x = s % 60;
        return h > 0 ? String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, x) : String.format(java.util.Locale.US, "%02d:%02d", m, x);
    }

    private static RemoteViews vista(Context ctx, String layout, String titulo, String texto, long baseCrono, boolean enMarcha, boolean cuentaAtras, String fijo) {
        int id = ctx.getResources().getIdentifier(layout, "layout", ctx.getPackageName());
        RemoteViews v = new RemoteViews(ctx.getPackageName(), id);
        v.setTextViewText(idDe(ctx, "reloj_titulo"), titulo);
        v.setTextViewText(idDe(ctx, "reloj_texto"), texto);
        int crono = idDe(ctx, "reloj_crono");
        int textoFijo = idDe(ctx, "reloj_fijo");
        if (fijo != null && textoFijo != 0) {
            v.setViewVisibility(crono, android.view.View.GONE);
            v.setViewVisibility(textoFijo, android.view.View.VISIBLE);
            v.setTextViewText(textoFijo, fijo);
            return v;
        }
        if (textoFijo != 0) v.setViewVisibility(textoFijo, android.view.View.GONE);
        v.setViewVisibility(crono, android.view.View.VISIBLE);
        v.setChronometer(crono, baseCrono, null, enMarcha);
        if (Build.VERSION.SDK_INT >= 24) v.setChronometerCountDown(crono, cuentaAtras);
        return v;
    }

    private static int idDe(Context ctx, String nombre) {
        return ctx.getResources().getIdentifier(nombre, "id", ctx.getPackageName());
    }

    @PluginMethod
    public void ocultar(PluginCall call) {
        visible = false; ultima = null;
        RelojAlarma.guardar(getContext(), null, 0);
        gestor().cancel(ID);
        call.resolve();
    }

    /** Colores de la barra de arriba (hora, batería) y de la de abajo (botones de Android), a juego con la app */
    @PluginMethod
    public void barras(PluginCall call) {
        String arriba = call.getString("arriba", "#F3F3F1"), abajo = call.getString("abajo", "#F3F3F1");
        getActivity().runOnUiThread(() -> {
            try {
                android.view.Window w = getActivity().getWindow();
                int ca = Color.parseColor(arriba), cb = Color.parseColor(abajo);
                w.setStatusBarColor(ca);
                w.setNavigationBarColor(cb);
                if (Build.VERSION.SDK_INT >= 29) w.setNavigationBarContrastEnforced(false);
                androidx.core.view.WindowInsetsControllerCompat c = androidx.core.view.WindowCompat.getInsetsController(w, w.getDecorView());
                c.setAppearanceLightStatusBars(clara(ca));
                c.setAppearanceLightNavigationBars(clara(cb));
            } catch (Exception ignored) {}
        });
        call.resolve();
    }

    private static boolean clara(int c) {
        return (0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c)) > 150;
    }
}
