package com.feiyu.asmr300;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * JS <-> 原生 桥。
 * 所有网络请求走原生 HttpURLConnection，绕开 WebView 的 CORS 限制（站点只允许自家 origin）。
 */
public class Bridge {

    static final String UA =
            "Mozilla/5.0 (Linux; Android 12; SM-G998B) AppleWebKit/537.36 (KHTML, like Gecko) " +
            "Chrome/126.0.0.0 Mobile Safari/537.36";

    private final Activity act;
    private final WebView web;
    private final Handler ui;
    private final ExecutorService pool = Executors.newFixedThreadPool(6);
    private final SharedPreferences prefs;
    private volatile boolean stopped = false;
    /** App 在前台时，外部悬浮字幕隐藏 */
    private volatile boolean appForeground = true;

    Bridge(Activity act, WebView web, Handler ui) {
        this.act = act;
        this.web = web;
        this.ui = ui;
        this.prefs = act.getSharedPreferences("asmr300", Context.MODE_PRIVATE);
    }

    void onPause() {
        appForeground = false;
        ui.post(() -> {
            try { if (overlayView != null) overlayView.setVisibility(android.view.View.VISIBLE); } catch (Throwable ignored) { }
        });
    }

    void onResume() {
        appForeground = true;
        ui.post(() -> {
            try { if (overlayView != null) overlayView.setVisibility(android.view.View.GONE); } catch (Throwable ignored) { }
        });
    }
    void shutdown() {
        stopped = true;
        overlayHide();
        pool.shutdownNow();
    }

    // ---------------------------------------------------------------- 回调

    private void cb(String id, String payload) {
        if (stopped) return;
        final String js = "window.__fishCb&&window.__fishCb(" + JSONObject.quote(id) + ","
                + JSONObject.quote(payload) + ")";
        ui.post(() -> {
            try {
                web.evaluateJavascript(js, null);
            } catch (Throwable ignored) {
            }
        });
    }

    private void progress(String id, long done, long total) {
        if (stopped) return;
        final String js = "window.__fishProgress&&window.__fishProgress(" + JSONObject.quote(id) + ","
                + done + "," + total + ")";
        ui.post(() -> {
            try {
                web.evaluateJavascript(js, null);
            } catch (Throwable ignored) {
            }
        });
    }

    // ---------------------------------------------------------------- 请求

    @JavascriptInterface
    public void request(final String id, final String method, final String url,
                        final String body, final String headersJson) {
        pool.execute(() -> {
            try {
                cb(id, http(method, url, body, headersJson));
            } catch (Throwable t) {
                cb(id, "{\"__status\":0,\"body\":\"\",\"__error\":" + JSONObject.quote(String.valueOf(t)) + "}");
            }
        });
    }

    private String http(String method, String url, String body, String headersJson) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method == null ? "GET" : method.toUpperCase());
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", UA);
        c.setRequestProperty("Referer", "https://asmr-300.com/");
        c.setRequestProperty("Origin", "https://asmr-300.com");
        c.setRequestProperty("Accept", "application/json, text/plain, */*");
        if (headersJson != null && headersJson.length() > 2) {
            JSONObject h = new JSONObject(headersJson);
            for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                String k = it.next();
                String v = h.optString(k, "");
                if (k.equalsIgnoreCase("origin") || k.equalsIgnoreCase("referer")) continue;
                if (v != null && v.length() > 0) c.setRequestProperty(k, v);
            }
        }
        boolean hasBody = body != null && body.length() > 0 && !"GET".equalsIgnoreCase(method);
        if (hasBody) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json;charset=UTF-8");
            OutputStream os = c.getOutputStream();
            os.write(body.getBytes("UTF-8"));
            os.flush();
            os.close();
        }
        int code = c.getResponseCode();
        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
        byte[] data = readAll(is);
        String text = new String(data, "UTF-8");
        JSONObject out = new JSONObject();
        out.put("__status", code);
        out.put("body", text);
        return out.toString();
    }

    private static byte[] readAll(InputStream is) throws Exception {
        if (is == null) return new byte[0];
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        int n;
        while ((n = is.read(b)) > 0) bo.write(b, 0, n);
        is.close();
        return bo.toByteArray();
    }

    // ---------------------------------------------------------------- 下载

    @JavascriptInterface
    public void download(final String id, final String url, final String name) {
        pool.execute(() -> {
            File tmp = null;
            try {
                File dir = dlDir();
                if (!dir.exists()) dir.mkdirs();
                String safe = sanitizePath(name);
                // 如果选了外部目录，直接写到那
                try { if (writeToTree(safe, url, id, 0, null)) return; } catch (Throwable ignored) { }
                File target = new File(dir, safe);
                File parent = target.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                if (target.exists() && target.length() > 0) {
                    cb(id, "{\"ok\":true,\"path\":" + JSONObject.quote(target.getAbsolutePath())
                            + ",\"size\":" + target.length() + ",\"cached\":true}");
                    return;
                }
                tmp = new File(target.getAbsolutePath() + ".part");
                long already = tmp.exists() ? tmp.length() : 0L;
                HttpURLConnection c = (HttpURLConnection) new URL(encodeUrl(url)).openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(120000);
                c.setRequestProperty("User-Agent", UA);
                c.setRequestProperty("Referer", "https://asmr-300.com/");
                if (already > 0) c.setRequestProperty("Range", "bytes=" + already + "-");
                int code = c.getResponseCode();
                if (code >= 400) throw new Exception("HTTP " + code);
                // 206 = 服务端支持续传；200 = 从头来
                boolean append = (code == 206 && already > 0);
                long total = c.getContentLengthLong() + (append ? already : 0);
                InputStream in = c.getInputStream();
                FileOutputStream fo = new FileOutputStream(tmp, append);
                byte[] b = new byte[65536];
                long done = append ? already : 0, lastT = 0;
                int n;
                while ((n = in.read(b)) > 0) {
                    fo.write(b, 0, n);
                    done += n;
                    long now = System.currentTimeMillis();
                    if (now - lastT > 300) {
                        lastT = now;
                        progress(id, done, total);
                    }
                }
                fo.flush();
                fo.close();
                in.close();
                if (!tmp.renameTo(target)) throw new Exception("rename failed");
                cb(id, "{\"ok\":true,\"path\":" + JSONObject.quote(target.getAbsolutePath())
                        + ",\"size\":" + target.length() + "}");
            } catch (Throwable t) {
                if (tmp != null) tmp.delete();
                cb(id, "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(t)) + "}");
            }
        });
    }

    @JavascriptInterface
    public String listDownloads() {
        try {
            File root = dlDir();
            StringBuilder sb = new StringBuilder("[");
            walkDownloads(root, root, sb);
            return sb.append(']').toString();
        } catch (Throwable t) {
            return "[]";
        }
    }

    private void walkDownloads(File root, File dir, StringBuilder sb) {
        File[] fs = dir.listFiles();
        if (fs == null) return;
        String rootPath = root.getAbsolutePath();
        for (File f : fs) {
            if (f.getName().endsWith(".part")) continue;
            if (f.isDirectory()) {
                walkDownloads(root, f, sb);
                continue;
            }
            String full = f.getAbsolutePath();
            String rel = full.substring(rootPath.length() + 1).replace('\\', '/');
            int slash = rel.lastIndexOf('/');
            String folder = slash > 0 ? rel.substring(0, slash) : "";
            String base = slash > 0 ? rel.substring(slash + 1) : rel;
            if (sb.length() > 1) sb.append(',');
            sb.append("{\"name\":").append(JSONObject.quote(rel))
              .append(",\"base\":").append(JSONObject.quote(base))
              .append(",\"folder\":").append(JSONObject.quote(folder))
              .append(",\"path\":").append(JSONObject.quote(full))
              .append(",\"size\":").append(f.length())
              .append(",\"mtime\":").append(f.lastModified()).append('}');
        }
    }

    @JavascriptInterface
    public boolean deleteDownload(String path) {
        try {
            File f = new File(path);
            File root = dlDir();
            if (f.getAbsolutePath().startsWith(root.getAbsolutePath())) {
                boolean ok = f.delete();
                File parent = f.getParentFile();
                // 目录空了就一起删掉
                if (ok && parent != null && !parent.equals(root)) {
                    String[] rest = parent.list();
                    if (rest != null && rest.length == 0) parent.delete();
                }
                return ok;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    private File dlDir() {
        return new File(act.getExternalFilesDir(null), "dl");
    }

    /** 允许 a/b/c 这样的多级路径，每一段各自消毒 */
    private static String sanitizePath(String name) {
        if (name == null) name = "file";
        String[] parts = name.split("[/\\\\]+");
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p.isEmpty() || p.equals(".") || p.equals("..")) continue;
            if (sb.length() > 0) sb.append('/');
            sb.append(sanitize(p));
        }
        return sb.length() == 0 ? "file" : sb.toString();
    }

    private static String sanitize(String name) {
        if (name == null || name.trim().isEmpty()) name = "file_" + System.currentTimeMillis();
        String s = name.replaceAll("[\\\\/:*?\"<>|\\r\\n\\t]", "_");
        if (s.length() > 150) {
            String ext = "";
            int dot = s.lastIndexOf('.');
            if (dot > 0) ext = s.substring(dot);
            s = s.substring(0, Math.min(140, s.length())) + ext;
        }
        return s;
    }

    private static String encodeUrl(String u) {
        try {
            // 仅编码空格等非法字符，保留已有的 %XX
            return u.replace(" ", "%20");
        } catch (Exception e) {
            return u;
        }
    }

    // ---------------------------------------------------------------- 杂项

    @JavascriptInterface
    public String downloadDir() {
        try { return dlDir().getAbsolutePath(); } catch (Throwable t) { return ""; }
    }

    /** 读下载目录里的文本文件（字幕用） */
    @JavascriptInterface
    public String readText(String path) {
        try {
            File f = new File(path);
            File root = dlDir();
            if (!f.getAbsolutePath().startsWith(root.getAbsolutePath())) return "";
            if (!f.exists() || f.length() > 4 * 1024 * 1024) return "";
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            int n;
            while ((n = in.read(b)) > 0) bo.write(b, 0, n);
            in.close();
            return new String(bo.toByteArray(), "UTF-8");
        } catch (Throwable t) { return ""; }
    }

    @JavascriptInterface
    public void setLightStatusBar(final boolean light) {
        ui.post(() -> {
            try {
                if (android.os.Build.VERSION.SDK_INT >= 23) {
                    android.view.View decor = act.getWindow().getDecorView();
                    int flags = decor.getSystemUiVisibility();
                    if (light) flags |= android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    else flags &= ~android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    decor.setSystemUiVisibility(flags);
                }
            } catch (Throwable ignored) { }
        });
    }

    // ---------------------------------------------------------------- 外部悬浮字幕

    private android.view.View overlayView = null;
    private android.widget.TextView overlayTv = null;
    private android.view.WindowManager overlayWm = null;

    private int dp(int v) {
        return Math.round(v * act.getResources().getDisplayMetrics().density);
    }

    @JavascriptInterface
    public boolean hasOverlayPerm() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 23) return true;
            return android.provider.Settings.canDrawOverlays(act);
        } catch (Throwable t) { return false; }
    }

    @JavascriptInterface
    public void requestOverlayPerm() {
        ui.post(() -> {
            try {
                if (android.os.Build.VERSION.SDK_INT >= 23 && !android.provider.Settings.canDrawOverlays(act)) {
                    android.content.Intent i = new android.content.Intent(
                            android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            android.net.Uri.parse("package:" + act.getPackageName()));
                    i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                }
            } catch (Throwable t) { snack("无法打开权限设置"); }
        });
    }

    @JavascriptInterface
    public void overlayShow() {
        ui.post(() -> {
            if (overlayView != null) return;
            try {
                final android.content.Context ctx = act.getApplicationContext();
                final android.widget.TextView tv = new android.widget.TextView(ctx);
                tv.setText("");
                tv.setTextColor(0xFFFFFFFF);
                tv.setTextSize(15);
                tv.setGravity(android.view.Gravity.CENTER);
                tv.setPadding(dp(16), dp(10), dp(16), dp(10));
                tv.setMaxWidth(dp(330));
                tv.setVisibility(android.view.View.GONE);
                tv.setText("");
                android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
                bg.setColor(0xCC000000);
                bg.setCornerRadius(dp(14));
                tv.setBackground(bg);

                final android.view.WindowManager wm =
                        (android.view.WindowManager) ctx.getSystemService(android.content.Context.WINDOW_SERVICE);
                final android.view.WindowManager.LayoutParams lp = new android.view.WindowManager.LayoutParams(
                        android.view.WindowManager.LayoutParams.WRAP_CONTENT,
                        android.view.WindowManager.LayoutParams.WRAP_CONTENT,
                        android.os.Build.VERSION.SDK_INT >= 26
                                ? android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                                : android.view.WindowManager.LayoutParams.TYPE_PHONE,
                        android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                                | android.view.WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                        android.graphics.PixelFormat.TRANSLUCENT);
                lp.gravity = android.view.Gravity.BOTTOM | android.view.Gravity.CENTER_HORIZONTAL;
                lp.y = dp(150);

                tv.setOnTouchListener(new android.view.View.OnTouchListener() {
                    float downY = 0;
                    float origY = 0;
                    boolean moved = false;

                    @Override
                    public boolean onTouch(android.view.View v, android.view.MotionEvent e) {
                        switch (e.getAction()) {
                            case android.view.MotionEvent.ACTION_DOWN:
                                downY = e.getRawY();
                                origY = lp.y;
                                moved = false;
                                return true;
                            case android.view.MotionEvent.ACTION_MOVE:
                                if (Math.abs(e.getRawY() - downY) > dp(6)) moved = true;
                                lp.y = Math.max(0, (int) (origY + (downY - e.getRawY())));
                                try { wm.updateViewLayout(tv, lp); } catch (Throwable ignored) { }
                                return true;
                        }
                        return moved;
                    }
                });

                wm.addView(tv, lp);
                overlayView = tv;
                overlayTv = tv;
                overlayWm = wm;
                android.util.Log.d("Asmr300Overlay", "overlay added");
            } catch (Throwable t) {
                snack("悬浮窗创建失败：" + t);
            }
        });
    }

    @JavascriptInterface
    public void overlayText(final String s) {
        ui.post(() -> {
            if (overlayTv == null) return;
            try {
                // 只在 App 退到后台时才显示
                if (appForeground) { overlayTv.setVisibility(android.view.View.GONE); return; }
                if (s == null || s.trim().isEmpty()) return;
                overlayTv.setVisibility(android.view.View.VISIBLE);
                overlayTv.setText(s);
            } catch (Throwable ignored) { }
        });
    }

    @JavascriptInterface
    public void overlayHide() {
        ui.post(() -> {
            try {
                if (overlayWm != null && overlayView != null) overlayWm.removeView(overlayView);
            } catch (Throwable ignored) { }
            overlayView = null;
            overlayTv = null;
            overlayWm = null;
        });
    }

    // ---------------------------------------------------------------- 媒体会话

    @JavascriptInterface
    public void mediaStart() {
        try {
            android.content.Context ctx = act.getApplicationContext();
            android.content.Intent i = new android.content.Intent(ctx, MediaSvc.class);
            if (android.os.Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
            android.util.Log.d("Asmr300Media", "start requested");
        } catch (Throwable t) {
            android.util.Log.e("Asmr300Media", "start failed", t);
        }
    }

    @JavascriptInterface
    public void mediaUpdate(final String title, final String artist, final boolean playing,
                            final long dur, final long pos) {
        try {
            android.util.Log.d("Asmr300Media", "update " + title + " playing=" + playing);
            MediaSvc.update(title, artist, playing, dur, pos);
        } catch (Throwable t) {
            android.util.Log.e("Asmr300Media", "update failed", t);
        }
    }

    @JavascriptInterface
    public void mediaStop() {
        try { MediaSvc.shutdown(); } catch (Throwable ignored) { }
    }

    /** 当前是否有耳机（有线/蓝牙/USB） */
    @JavascriptInterface
    public boolean hasHeadphone() {
        try {
            android.media.AudioManager am = (android.media.AudioManager)
                    act.getSystemService(android.content.Context.AUDIO_SERVICE);
            if (am == null) return false;
            if (android.os.Build.VERSION.SDK_INT >= 23) {
                android.media.AudioDeviceInfo[] outs = am.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS);
                if (outs == null) return false;
                for (android.media.AudioDeviceInfo d : outs) {
                    int t = d.getType();
                    if (t == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET
                            || t == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                            || t == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                            || t == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                            || t == android.media.AudioDeviceInfo.TYPE_USB_HEADSET) return true;
                }
                return false;
            }
            return am.isWiredHeadsetOn();
        } catch (Throwable t) {
            return false;
        }
    }


    // ---------------------------------------------------------------- 播放缓存

    private File cacheDir() {
        File d = new File(act.getExternalFilesDir(null), "cache");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private static final long CACHE_LIMIT = 2L * 1024 * 1024 * 1024; // 2GB

    @JavascriptInterface
    public String cacheFile(String key, String ext) {
        try {
            File f = new File(cacheDir(), sanitize(key) + "." + sanitize(ext));
            return (f.exists() && f.length() > 0) ? f.getAbsolutePath() : "";
        } catch (Throwable t) {
            return "";
        }
    }

    @JavascriptInterface
    public String cacheInfo() {
        try {
            File d = cacheDir();
            File[] fs = d.listFiles();
            long size = 0;
            int n = 0;
            if (fs != null) {
                for (File f : fs) {
                    if (f.isFile() && !f.getName().endsWith(".part")) { size += f.length(); n++; }
                }
            }
            return "{\"count\":" + n + ",\"size\":" + size + "}";
        } catch (Throwable t) {
            return "{\"count\":0,\"size\":0}";
        }
    }

    @JavascriptInterface
    public boolean cacheClear() {
        try {
            File d = cacheDir();
            File[] fs = d.listFiles();
            if (fs != null) for (File f : fs) f.delete();
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    @JavascriptInterface
    public void cacheSave(final String id, final String url, final String key, final String ext) {
        pool.execute(() -> {
            File tmp = null;
            try {
                File dir = cacheDir();
                File target = new File(dir, sanitize(key) + "." + sanitize(ext));
                if (target.exists() && target.length() > 0) {
                    cb(id, "{\"ok\":true,\"cached\":true}");
                    return;
                }
                tmp = new File(target.getAbsolutePath() + ".part");
                long already = tmp.exists() ? tmp.length() : 0L;
                HttpURLConnection c = (HttpURLConnection) new URL(encodeUrl(url)).openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(120000);
                c.setRequestProperty("User-Agent", UA);
                c.setRequestProperty("Referer", "https://asmr-300.com/");
                if (already > 0) c.setRequestProperty("Range", "bytes=" + already + "-");
                int code = c.getResponseCode();
                if (code >= 400) throw new Exception("HTTP " + code);
                boolean append = (code == 206 && already > 0);
                InputStream in = c.getInputStream();
                FileOutputStream fo = new FileOutputStream(tmp, append);
                byte[] b = new byte[65536];
                int n;
                while ((n = in.read(b)) > 0) fo.write(b, 0, n);
                fo.flush();
                fo.close();
                in.close();
                if (!tmp.renameTo(target)) throw new Exception("rename failed");
                trimCache();
                cb(id, "{\"ok\":true}");
            } catch (Throwable t) {
                if (tmp != null) tmp.delete();
                cb(id, "{\"ok\":false}");
            }
        });
    }

    /** 超过 2GB 就删最旧的 */
    private void trimCache() {
        try {
            File dir = cacheDir();
            File[] fs = dir.listFiles();
            if (fs == null) return;
            long total = 0;
            for (File f : fs) if (f.isFile() && !f.getName().endsWith(".part")) total += f.length();
            if (total <= CACHE_LIMIT) return;
            java.util.List<File> list = new java.util.ArrayList<>();
            for (File f : fs) if (f.isFile() && !f.getName().endsWith(".part")) list.add(f);
            list.sort((a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            for (File f : list) {
                if (total <= CACHE_LIMIT) break;
                long len = f.length();
                if (f.delete()) total -= len;
            }
        } catch (Throwable ignored) { }
    }

    @JavascriptInterface
    public String cacheList() {
        try {
            File dir = cacheDir();
            File[] fs = dir.listFiles();
            StringBuilder sb = new StringBuilder("[");
            if (fs != null) {
                for (File f : fs) {
                    if (!f.isFile() || f.getName().endsWith(".part")) continue;
                    String base = f.getName();
                    int dot = base.lastIndexOf('.');
                    String key = dot > 0 ? base.substring(0, dot) : base;
                    if (sb.length() > 1) sb.append(',');
                    sb.append("{\"key\":").append(JSONObject.quote(key))
                      .append(",\"ext\":").append(JSONObject.quote(dot > 0 ? base.substring(dot + 1) : ""))
                      .append(",\"name\":").append(JSONObject.quote(base))
                      .append(",\"path\":").append(JSONObject.quote(f.getAbsolutePath()))
                      .append(",\"size\":").append(f.length())
                      .append(",\"mtime\":").append(f.lastModified()).append('}');
                }
            }
            return sb.append(']').toString();
        } catch (Throwable t) {
            return "[]";
        }
    }

    @JavascriptInterface
    public boolean cacheDelete(String path) {
        try {
            File f = new File(path);
            if (f.getAbsolutePath().startsWith(cacheDir().getAbsolutePath())) return f.delete();
        } catch (Throwable ignored) { }
        return false;
    }


    // ---------------------------------------------------------------- 来电暂停

    private boolean phoneWatching = false;
    private Object phoneObj = null;

    @JavascriptInterface
    public void watchPhone() {
        if (phoneWatching) return;
        try {
            android.telephony.TelephonyManager tm = (android.telephony.TelephonyManager)
                    act.getSystemService(android.content.Context.TELEPHONY_SERVICE);
            if (tm == null) return;
            android.telephony.PhoneStateListener l = new android.telephony.PhoneStateListener() {
                @Override
                public void onCallStateChanged(int state, String number) { notifyCallState(state); }
            };
            tm.listen(l, android.telephony.PhoneStateListener.LISTEN_CALL_STATE);
            phoneObj = l;
            phoneWatching = true;
        } catch (Throwable t) {
            android.util.Log.e("Asmr300Phone", "watch failed", t);
        }
    }

    private void notifyCallState(int state) {
        try {
            boolean busy = state == android.telephony.TelephonyManager.CALL_STATE_RINGING
                    || state == android.telephony.TelephonyManager.CALL_STATE_OFFHOOK;
            if (!busy) return;
            act.runOnUiThread(() -> {
                try {
                    if (MainActivity.webRef != null) {
                        MainActivity.webRef.evaluateJavascript(
                                "window.__phonePause&&window.__phonePause()", null);
                    }
                } catch (Throwable ignored) { }
            });
        } catch (Throwable ignored) { }
    }


    @JavascriptInterface
    public String localFile(String folder, String name) {
        try {
            File f = new File(new File(dlDir(), sanitizePath(folder)), sanitizePath(name));
            return (f.exists() && f.length() > 0) ? f.getAbsolutePath() : "";
        } catch (Throwable t) { return ""; }
    }


    // ---------------------------------------------------------------- 下载目录选择（SAF）

    public static final int REQ_TREE = 2002;

    @JavascriptInterface
    public void pickDownloadDir() {
        try {
            android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT_TREE);
            i.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | android.content.Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            act.startActivityForResult(i, REQ_TREE);
        } catch (Throwable t) {
            cb("tree", "{\"ok\":false}");
        }
    }

    /** 由 MainActivity.onActivityResult 调用 */
    public void onTreePicked(android.net.Uri uri) {
        if (uri == null) { cb("tree", "{\"ok\":false}"); return; }
        try {
            act.getContentResolver().takePersistableUriPermission(uri,
                    android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            prefsSet("tree_uri", uri.toString());
            cb("tree", "{\"ok\":true,\"path\":" + JSONObject.quote(uri.toString()) + "}");
        } catch (Throwable t) {
            cb("tree", "{\"ok\":false}");
        }
    }

    @JavascriptInterface
    public String treeDir() {
        try {
            String u = prefsGet("tree_uri", "");
            if (u == null || u.length() == 0) return "";
            String dec = android.net.Uri.decode(u);
            String name = dec;
            int slash = dec.lastIndexOf('/');
            if (slash >= 0) name = dec.substring(slash + 1);
            int colon = name.indexOf(':');
            if (colon >= 0) name = name.substring(colon + 1);
            if (name.length() == 0) name = dec;
            return name;
        } catch (Throwable t) {
            return "";
        }
    }

    /** 写入 SAF 目录，成功返回 true */
    private boolean writeToTree(String relPath, String url, String id, long already, File tmp) throws Exception {
        String tree = prefsGet("tree_uri", "");
        if (tree == null || tree.length() == 0) return false;
        android.net.Uri treeUri = android.net.Uri.parse(tree);
        android.content.ContentResolver cr = act.getContentResolver();
        String flat = relPath.replace('/', '_');
        android.net.Uri docUri = android.provider.DocumentsContract.createDocument(cr, treeUri, "application/octet-stream", flat);
        if (docUri == null) return false;

        HttpURLConnection c = (HttpURLConnection) new URL(encodeUrl(url)).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(120000);
        c.setRequestProperty("User-Agent", UA);
        c.setRequestProperty("Referer", "https://asmr-300.com/");
        int code = c.getResponseCode();
        if (code >= 400) { cr.delete(docUri, null, null); return false; }
        java.io.InputStream in = c.getInputStream();
        java.io.OutputStream os = cr.openOutputStream(docUri);
        byte[] buf = new byte[65536];
        long done = 0, lastT = 0, total = c.getContentLengthLong();
        int n;
        while ((n = in.read(buf)) > 0) {
            os.write(buf, 0, n);
            done += n;
            long now = System.currentTimeMillis();
            if (now - lastT > 400 || done == total) {
                lastT = now;
                cb(id, "{\"done\":" + done + ",\"total\":" + total + "}");
            }
        }
        os.flush(); os.close(); in.close();
        cb(id, "{\"ok\":true,\"path\":" + JSONObject.quote(docUri.toString()) + "}");
        return true;
    }

    @JavascriptInterface
    public void snack(final String msg) {
        ui.post(() -> Toast.makeText(act, msg, Toast.LENGTH_SHORT).show());
    }

    @JavascriptInterface
    public String prefsGet(String key, String def) {
        return prefs.getString(key, def);
    }

    @JavascriptInterface
    public void prefsSet(String key, String value) {
        prefs.edit().putString(key, value).apply();
    }

    @JavascriptInterface
    public void keepAwake(final boolean on) {
        ui.post(() -> {
            if (on) act.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else act.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    @JavascriptInterface
    public void exitApp() {
        ui.post(() -> act.finish());
    }

    @JavascriptInterface
    public String appInfo() {
        return "{\"pkg\":\"com.feiyu.asmr300\",\"ver\":\"1.0\",\"sdk\":" + android.os.Build.VERSION.SDK_INT + "}";
    }
}
