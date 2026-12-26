package app.saba.crossmath;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.Base64;

/** Lets tests/duel.js use the real Net.java: one command per line, fields in base64. */
public class NetTest {
    static String un(String s) { return new String(Base64.getDecoder().decode(s), java.nio.charset.StandardCharsets.UTF_8); }
    static String en(String s) { return Base64.getEncoder().encodeToString(s.getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
    static synchronized void say(String s) { System.out.println(s); System.out.flush(); }

    public static void main(String[] args) throws Exception {
        for (String bad : new String[]{"http://x.firebasedatabase.app/", "https://example.com/", "https://x.firebasedatabase.app@example.com/",
                "https://firebasedatabase.app.example.com/", "https://evilfirebasedatabase.app/", "file:///etc/passwd", "nonsense"}) {
            if (Net.allowed(bad)) throw new AssertionError("allowed " + bad);
        }
        if (!Net.allowed("https://x.europe-west1.firebasedatabase.app/a.json?auth=1")) throw new AssertionError();
        Net net = new Net(new Net.Listener() {
            public void done(int id, int status, String body) { say("done " + id + " " + status + " " + en(body)); }
            public void event(int id, String e, String d) { say("event " + id + " " + en(e) + " " + en(d)); }
        }, true);
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
        for (String line; (line = in.readLine()) != null; ) {
            String[] f = line.split(" ", -1);
            int id = Integer.parseInt(f[1]);
            if (f[0].equals("http")) net.request(id, f[2], un(f[3]), un(f[4]), un(f[5]));
            else if (f[0].equals("listen")) net.listen(id, un(f[2]));
            else if (f[0].equals("close")) net.close(id);
            else net.closeAll();
        }
        System.exit(0);
    }
}
