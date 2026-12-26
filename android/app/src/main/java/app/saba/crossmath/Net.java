package app.saba.crossmath;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The only way for the game to reach the internet: requests to our Firebase database, for duels.
 * No Android classes here, so it is tested on a computer.
 */
final class Net {
    interface Listener {
        /** A finished request. Status 0: no connection. */
        void done(int id, int status, String body);
        /** Something that arrived on an open stream; "end" (with the HTTP status) is the last one. */
        void event(int id, String event, String data);
    }

    private static final int MAX_BYTES = 1_000_000;

    private final Listener listener;
    private final boolean anyHost; // tests only
    private final ExecutorService threads = Executors.newCachedThreadPool();
    private final Map<Integer, HttpURLConnection> streams = new ConcurrentHashMap<>();

    Net(Listener listener, boolean anyHost) {
        this.listener = listener;
        this.anyHost = anyHost;
    }

    static boolean allowed(String url) {
        try {
            URL u = new URL(url);
            String h = u.getHost();
            return "https".equals(u.getProtocol()) && u.getUserInfo() == null && (h.endsWith(".firebasedatabase.app")
                    || h.endsWith(".firebaseio.com") || h.equals("identitytoolkit.googleapis.com")
                    || h.equals("securetoken.googleapis.com"));
        } catch (IOException e) {
            return false;
        }
    }

    private HttpURLConnection connect(String url, int readTimeout) throws IOException {
        if (!anyHost && !allowed(url)) throw new IOException("not allowed");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10_000);
        c.setReadTimeout(readTimeout);
        c.setUseCaches(false);
        return c;
    }

    void request(int id, String method, String url, String type, String body) {
        threads.execute(() -> {
            int status = 0;
            String text = "";
            HttpURLConnection c = null;
            try {
                c = connect(url, 15_000);
                // Java does not know PATCH; Firebase accepts it this way.
                boolean patch = "PATCH".equals(method);
                c.setRequestMethod(patch ? "POST" : method);
                if (patch) c.setRequestProperty("X-HTTP-Method-Override", "PATCH");
                if (body != null && !"GET".equals(method) && !"DELETE".equals(method)) {
                    byte[] b = body.getBytes(StandardCharsets.UTF_8);
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", type);
                    c.setFixedLengthStreamingMode(b.length);
                    c.getOutputStream().write(b);
                }
                int code = c.getResponseCode();
                try (InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream()) {
                    text = in == null ? "" : read(in);
                }
                status = code; // only a complete answer counts
            } catch (IOException | RuntimeException e) {
                text = "";
            } finally {
                if (c != null) c.disconnect();
            }
            listener.done(id, status, text);
        });
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) {
            out.write(buf, 0, n);
            if (out.size() > MAX_BYTES) throw new IOException("too large");
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    /** Opens a stream of changes (server-sent events). Firebase sends a sign of life every 30 seconds. */
    void listen(int id, String url) {
        HttpURLConnection c;
        try {
            c = connect(url, 70_000);
            c.setRequestProperty("Accept", "text/event-stream");
        } catch (IOException e) {
            listener.event(id, "end", "0");
            return;
        }
        streams.put(id, c);
        threads.execute(() -> {
            int status = 0;
            try {
                status = c.getResponseCode();
                if (status == 200) {
                    BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
                    String event = "", data = "";
                    for (String line; streams.containsKey(id) && (line = in.readLine()) != null; ) {
                        if (line.startsWith("event:")) event = line.substring(6).trim();
                        else if (line.startsWith("data:")) data = line.substring(5).trim();
                        else if (line.isEmpty() && !event.isEmpty()) {
                            listener.event(id, event, data);
                            event = data = "";
                        }
                    }
                }
            } catch (IOException | RuntimeException e) {
                // reported below
            }
            c.disconnect();
            if (streams.remove(id) != null) listener.event(id, "end", String.valueOf(status));
        });
    }

    void close(int id) {
        HttpURLConnection c = streams.remove(id);
        if (c != null) threads.execute(c::disconnect);
    }

    void closeAll() {
        for (Integer id : streams.keySet()) close(id);
    }
}
