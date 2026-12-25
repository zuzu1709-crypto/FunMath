package app.saba.crossmath;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;

/**
 * Shows the game. Every request the page makes is answered here from files on the phone, so the
 * page itself cannot reach the internet; only checkForUpdate() does, and only for UPDATE_URL.
 */
public class MainActivity extends Activity {
    private static final String UPDATE_URL =
            "https://raw.githubusercontent.com/zuzu1709-crypto/FunMath/updates/game.bundle";
    private static final String UPDATE_KEY =
            "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE/L2ZDGYJRi8KwiMEzScpvbB1HVd0nFDBDah7R6npgR4tSSqP548VRhS013Tgh81qxWwtnuGbpWtRezBKU4a7Dg==";
    private static final String HOST = "appassets.androidplatform.net"; // reserved, never a real site
    private static final long CHECK_EVERY = 6 * 60 * 60 * 1000L;
    private static final long AWAY_LONG_ENOUGH = 10 * 60 * 1000L;
    private static final long OPEN_TIMEOUT = 15_000L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private Updates updates;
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
            updates = new Updates(new File(getFilesDir(), "game"), packed, Base64.decode(UPDATE_KEY, Base64.DEFAULT));
        } catch (Exception e) {
            updates = null; // the packed game still works
        }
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

    private void openGame() {
        main.removeCallbacks(tooSlow);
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
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("GM.back()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    /** answer: tell the page how it went ("ready", "none" or "failed"). */
    private void checkForUpdate(boolean answer) {
        if (checking || updates == null) {
            if (answer) tell("failed");
            return;
        }
        checking = true;
        new Thread(() -> {
            String result = "failed";
            try {
                byte[] file = download();
                result = file != null && updates.install(file) ? "ready" : "none";
                lastCheck = SystemClock.elapsedRealtime();
            } catch (Exception e) {
                // offline, or not a valid update: keep playing the current version
            }
            checking = false;
            if (answer) tell(result);
        }).start();
    }

    private void tell(String result) {
        main.post(() -> {
            if (!isDestroyed()) web.evaluateJavascript("GM.updateResult('" + result + "')", null);
        });
    }

    /** null when nothing was published yet. */
    private static byte[] download() throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(UPDATE_URL).openConnection();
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
                    if (out.size() > Updates.MAX_BYTES) throw new IOException("too large");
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
