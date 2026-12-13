package com.feiyu.asmr300;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * 播放前台服务：持有 MediaSession，负责通知栏 / 锁屏 / 耳机线控。
 * 真正的播放仍在 WebView 里，这里只做一个媒体会话外壳。
 */
public class MediaSvc extends Service {

    static final String CH = "asmr300_play";
    static final int NID = 30001;

    private static MediaSvc inst;
    private MediaSession session;
    private NotificationManager nm;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private String title = "";
    private String artist = "";
    private boolean playing = false;
    private long duration = 0;
    private long position = 0;
    private boolean started = false;

    @Override
    public void onCreate() {
        super.onCreate();
        inst = this;
        nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "播放控制", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }
        session = new MediaSession(this, "asmr300");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { send("play"); }
            @Override public void onPause() { send("pause"); }
            @Override public void onStop() { send("pause"); }
            @Override public void onSkipToNext() { send("next"); }
            @Override public void onSkipToPrevious() { send("prev"); }
            @Override public void onSkipToQueueItem(long id) { }
            @Override public void onSeekTo(long pos) { sendSeek(pos); }
        });
        session.setActive(true);
    }

    private void send(final String a) {
        ui.post(() -> {
            try {
                if (MainActivity.webRef != null) {
                    MainActivity.webRef.evaluateJavascript(
                            "window.__mediaCmd&&window.__mediaCmd('" + a + "')", null);
                }
            } catch (Throwable ignored) { }
        });
    }

    private void sendSeek(final long ms) {
        ui.post(() -> {
            try {
                if (MainActivity.webRef != null) {
                    MainActivity.webRef.evaluateJavascript(
                            "window.__mediaSeek&&window.__mediaSeek(" + (ms / 1000.0) + ")", null);
                }
            } catch (Throwable ignored) { }
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        android.util.Log.d("Asmr300Media", "onStartCommand action=" + (intent != null ? intent.getAction() : "null"));
        String a = intent != null ? intent.getAction() : null;
        if (a != null) send(a);
        if (!started) {
            started = true;
            try { startForeground(NID, buildNotif()); } catch (Throwable t) { android.util.Log.e("Asmr300Media", "startForeground failed", t); }
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        try { if (session != null) { session.setActive(false); session.release(); } } catch (Throwable ignored) { }
        inst = null;
        super.onDestroy();
    }

    // ---------------------------------------------------------------- 对外

    static void update(String t, String ar, boolean pl, long dur, long pos) {
        MediaSvc s = inst;
        if (s == null) return;
        s.ui.post(() -> s.applyState(t, ar, pl, dur, pos));
    }

    static void shutdown() {
        MediaSvc s = inst;
        if (s == null) return;
        s.ui.post(() -> {
            try { s.stopForeground(true); } catch (Throwable ignored) { }
            try { s.stopSelf(); } catch (Throwable ignored) { }
        });
    }

    private void applyState(String t, String ar, boolean pl, long dur, long pos) {
        title = t == null ? "" : t;
        artist = ar == null ? "" : ar;
        playing = pl;
        duration = dur;
        position = pos;

        try {
            MediaMetadata.Builder md = new MediaMetadata.Builder();
            md.putString(MediaMetadata.METADATA_KEY_TITLE, title);
            md.putString(MediaMetadata.METADATA_KEY_ARTIST, artist);
            if (duration > 0) md.putLong(MediaMetadata.METADATA_KEY_DURATION, duration * 1000);
            session.setMetadata(md.build());

            PlaybackState.Builder ps = new PlaybackState.Builder();
            ps.setState(pl ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, position * 1000, 1f);
            ps.setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO);
            session.setPlaybackState(ps.build());
        } catch (Throwable ignored) { }

        try {
            if (!started) { started = true; startForeground(NID, buildNotif()); }
            else nm.notify(NID, buildNotif());
        } catch (Throwable ignored) { }
    }

    private Notification buildNotif() {
        Intent it = new Intent(this, MainActivity.class);
        it.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent content = PendingIntent.getActivity(this, 0, it, piFlags);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CH)
                : new Notification.Builder(this);

        b.setContentTitle(title.isEmpty() ? "ASMR300" : title)
                .setContentText(artist.isEmpty() ? "ASMR300" : artist)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(content)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC);

        b.addAction(action(android.R.drawable.ic_media_previous, "prev", 1));
        b.addAction(playing
                ? action(android.R.drawable.ic_media_pause, "pause", 2)
                : action(android.R.drawable.ic_media_play, "play", 2));
        b.addAction(action(android.R.drawable.ic_media_next, "next", 3));

        if (Build.VERSION.SDK_INT >= 21) {
            Notification.MediaStyle ms = new Notification.MediaStyle();
            ms.setShowActionsInCompactView(0, 1, 2);
            try { ms.setMediaSession(session.getSessionToken()); } catch (Throwable ignored) { }
            b.setStyle(ms);
        }
        return b.build();
    }

    private Notification.Action action(int icon, String cmd, int req) {
        int piFlags = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent pi = PendingIntent.getService(this, req,
                new Intent(this, MediaSvc.class).setAction(cmd), piFlags);
        return new Notification.Action.Builder(icon, cmd, pi).build();
    }
}
