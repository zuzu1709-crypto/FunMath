package app.saba.crossmath;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * Shows the game. Every request the page makes is answered here from files on the phone, so the
 * page itself cannot reach the internet. checkForUpdate() does, only for RELEASE, and Net does for
 * duels, only to Firebase.
 */
public class MainActivity extends Activity {
    private static final String RELEASE =
            "https://raw.githubusercontent.com/zuzu1709-crypto/FunMath/main/release/";
    private static final String HOST = "appassets.androidplatform.net"; // reserved, never a real site
    private static final long CHECK_EVERY = 6 * 60 * 60 * 1000L;
    private static final long AWAY_LONG_ENOUGH = 10 * 60 * 1000L;
    private static final long OPEN_TIMEOUT = 15_000L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private Updates updates;
    private AppUpdate app;
    private Net net;
    private int packed;
    private volatile int shown;      // version on screen, 0 = packed
    private volatile boolean opened; // the game reported that it is up
    private volatile boolean checking;
    private long lastCheck = -CHECK_EVERY;
    private long leftAt;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Phones stay upright; tablets may also be used on their side.
        if (getResources().getConfiguration().smallestScreenWidthDp < 600) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }
        try (InputStream in = getAssets().open("version.txt")) {
            packed = Updates.parseVersion(in);
            updates = new Updates(new File(getFilesDir(), "game"), packed);
        } catch (Exception e) {
            updates = null; // the packed game still works
        }
        keepPrivate();
        app = new AppUpdate(ApkProvider.folder(this), BuildConfig.VERSION_CODE);
        net = new Net(new Net.Listener() {
            @Override
            public void done(int id, int status, String body) {
                call("GM.netDone(" + id + "," + status + "," + JSONObject.quote(body) + ")");
            }

            @Override
            public void event(int id, String event, String data) {
                call("GM.netEvent(" + id + "," + JSONObject.quote(event) + "," + JSONObject.quote(data) + ")");
            }
        }, false);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // saved boards and settings
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100); // sizes are already large; system scaling would break the board
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setLongClickable(false);
        web.setHapticFeedbackEnabled(false);
        web.setWebViewClient(new LocalFiles());
        web.addJavascriptInterface(new Phone(), "Phone");
        setContentView(web);
        openGame();
    }

    private File privateFile() {
        return new File(getFilesDir(), "private.json");
    }

    /**
     * The address of our Firebase project comes only in the install file handed over in person.
     * It is kept on the phone, because later versions, which anyone can download, come without it.
     */
    private void keepPrivate() {
        try (InputStream in = getAssets().open("private.json")) {
            Files.copy(in, privateFile().toPath(), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            // a public version: what was kept before stays
        }
    }

    private void openGame() {
        main.removeCallbacks(tooSlow);
        net.closeAll();
        shown = updates == null ? 0 : updates.open();
        opened = false;
        web.loadUrl("https://" + HOST + "/index.html");
        if (shown != 0) main.postDelayed(tooSlow, OPEN_TIMEOUT);
    }

    /** A downloaded version that does not come up is replaced by the previous one. */
    private final Runnable tooSlow = () -> {
        if (opened) return;
        updates.reject(shown);
        openGame();
    };

    @Override
    protected void onPause() {
        leftAt = SystemClock.elapsedRealtime();
        main.removeCallbacks(tooSlow);
        net.closeAll(); // the game connects again when it is back on screen
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        long now = SystemClock.elapsedRealtime();
        // The app may stay in memory for days, so coming back after a while also counts as opening.
        if (leftAt != 0 && now - leftAt > AWAY_LONG_ENOUGH && updates != null && updates.pending()) openGame();
        else if (shown != 0 && !opened) main.postDelayed(tooSlow, OPEN_TIMEOUT);
        if (now - lastCheck >= CHECK_EVERY) checkForUpdate(false);
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacks(tooSlow);
        net.closeAll();
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("GM.back()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    /** answer: tell the page how it went ("app", "ready", "none" or "failed"). */
    private void checkForUpdate(boolean answer) {
        if (checking) {
            if (answer) tell("failed");
            return;
        }
        checking = true;
        new Thread(() -> {
            String result = "failed";
            try {
                byte[] file = download("game.bundle", Updates.MAX_BYTES);
                result = file != null && updates != null && updates.install(file) ? "ready" : "none";
                checkApp();
                lastCheck = SystemClock.elapsedRealtime();
            } catch (Exception e) {
                // offline, or not a valid update: keep playing the current version
                if (result.equals("none")) result = "failed";
            }
            if (app.ready() != 0) result = "app";
            checking = false;
            if (answer) tell(result);
        }).start();
    }

    /** Fetches a newer version of the app itself. The game offers it on its home screen. */
    private void checkApp() throws IOException {
        byte[] info = download("app.txt", 200);
        if (info == null) return;
        String text = new String(info, StandardCharsets.UTF_8);
        if (!app.wants(text)) return;
        byte[] apk = download("saba.apk", AppUpdate.MAX_BYTES);
        if (apk != null) app.store(text, apk);
    }

    /** Opens Android's own installer, which asks the player to confirm. */
    private void installApp() {
        int version = app.ready();
        if (version == 0) return;
        Uri uri = Uri.parse("content://" + getPackageName() + ".apk/" + app.file(version).getName());
        try {
            startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, ApkProvider.TYPE)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException | SecurityException e) {
            tell("failed");
        }
    }

    private void tell(String result) {
        call("GM.updateResult('" + result + "')");
    }

    private void call(String script) {
        main.post(() -> {
            if (!isDestroyed()) web.evaluateJavascript(script, null);
        });
    }

    /** null when nothing was published yet. */
    private static byte[] download(String name, int max) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(RELEASE + name).openConnection();
        try {
            c.setConnectTimeout(10_000);
            c.setReadTimeout(20_000);
            c.setUseCaches(false);
            int code = c.getResponseCode();
            if (code == 404) return null;
            if (code != 200) throw new IOException("HTTP " + code);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16_384];
            try (InputStream in = c.getInputStream()) {
                for (int n; (n = in.read(buf)) > 0; ) {
                    out.write(buf, 0, n);
                    if (out.size() > max) throw new IOException("too large");
                }
            }
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    private class LocalFiles extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String path = u.getPath() == null ? "" : u.getPath().replaceFirst("^/", "");
            if (HOST.equals(u.getHost()) && Updates.validName(path)) {
                try {
                    InputStream in = shown == 0 ? getAssets().open(path) : updates.file(shown, path);
                    if (in != null) return new WebResourceResponse(type(path), "utf-8", in);
                } catch (IOException e) {
                    // answered below
                }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not here",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        private String type(String path) {
            if (path.endsWith(".html")) return "text/html";
            if (path.endsWith(".js")) return "text/javascript";
            if (path.endsWith(".css")) return "text/css";
            if (path.endsWith(".svg")) return "image/svg+xml";
            if (path.endsWith(".png")) return "image/png";
            return "application/octet-stream";
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return true; // never leave the game
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            recreate(); // the board is saved after every move
            return true;
        }
    }

    /** What the game may ask of the phone. Raise Updates.SHELL when adding to this. */
    private class Phone {
        @JavascriptInterface
        public void ready() {
            opened = true;
            if (updates != null) updates.ready(shown);
        }

        @JavascriptInterface
        public int version() {
            return shown == 0 ? packed : shown;
        }

        @JavascriptInterface
        public void checkUpdate() {
            main.post(() -> checkForUpdate(true));
        }

        /** Version of the app that waits for the player's agreement, or 0. */
        @JavascriptInterface
        public int appUpdate() {
            return app.ready();
        }

        @JavascriptInterface
        public void installApp() {
            main.post(MainActivity.this::installApp);
        }

        /** Where duels take place, as JSON; empty on a phone that never had the private install file. */
        @JavascriptInterface
        public String firebase() {
            try {
                return new String(Files.readAllBytes(privateFile().toPath()), StandardCharsets.UTF_8);
            } catch (IOException e) {
                return "";
            }
        }

        /** Answered with GM.netDone. */
        @JavascriptInterface
        public void http(int id, String method, String url, String type, String body) {
            net.request(id, method, url, type, body);
        }

        /** Answered with GM.netEvent, until "end" or unlisten. */
        @JavascriptInterface
        public void listen(int id, String url) {
            net.listen(id, url);
        }

        @JavascriptInterface
        public void unlisten(int id) {
            net.close(id);
        }

        @JavascriptInterface
        public void restart() {
            main.post(MainActivity.this::openGame);
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            Vibrator v = getSystemService(Vibrator.class);
            if (v != null && v.hasVibrator()) {
                v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            }
        }

        @JavascriptInterface
        public void setDark(boolean dark) {
            main.post(() -> {
                int color = Color.parseColor(dark ? "#141922" : "#EAF0F9");
                getWindow().setStatusBarColor(color);
                getWindow().setNavigationBarColor(color);
                web.setBackgroundColor(color);
                getWindow().getDecorView().setSystemUiVisibility(dark ? 0
                        : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            });
        }
    }
}
