package app.saba.crossmath;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;

/** Run by tests/updates.sh. */
public class UpdatesTest {
    static Path dir;
    static int n;

    static byte[] read(String f) throws Exception { return Files.readAllBytes(dir.resolve(f)); }
    static Updates at(File home, int packed) throws Exception { return new Updates(home, packed); }
    static File home() { return dir.resolve("home" + n++).toFile(); }
    static void is(Object got, Object want) { if (!got.equals(want)) throw new AssertionError("got " + got + ", wanted " + want); }
    static void refused(Updates u, byte[] b) {
        try { u.install(b); } catch (Exception e) { is(u.pending(), false); return; }
        throw new AssertionError("accepted a bad file");
    }

    public static void main(String[] a) throws Exception {
        dir = Path.of(a[0]);

        // normal life: install, open, confirm, still there after a restart, then the next one
        File h = home();
        Updates u = at(h, 1);
        is(u.open(), 0);
        is(u.install(read("12.bundle")), true);
        is(at(h, 1).open(), 12);
        u = at(h, 1); // first opening was cut short: one more try
        is(u.open(), 12);
        u.ready(12);
        u = at(h, 1);
        is(u.pending(), false);
        is(u.open(), 12);
        is(new String(u.file(12, "js/ui.js").readAllBytes()), Files.readString(Path.of("web/js/ui.js")));
        is(u.file(12, "../state") == null, true);
        is(u.install(read("12.bundle")), false);
        is(u.install(read("13.bundle")), true);

        // version 3 never opens: back to 2, and 3 is not taken again, but 4 is
        is(at(h, 1).open(), 13);
        is(at(h, 1).open(), 13);
        u = at(h, 1);
        is(u.open(), 12);
        is(u.install(read("13.bundle")), false);
        is(u.install(read("14.bundle")), true);
        is(u.open(), 14);
        u.reject(14); // did not come up in time
        is(u.open(), 12);

        // a newer app installed by hand wins over an older download
        is(at(h, 13).open(), 0);
        is(at(h, 13).install(read("12.bundle")), false);

        // damaged and cut files, and a login page of some public network
        u = at(home(), 1);
        byte[] b = read("14.bundle");
        b[b.length - 5] ^= 1;
        refused(u, b);
        refused(u, java.util.Arrays.copyOf(read("14.bundle"), 5000));
        refused(u, new byte[0]);
        refused(u, "<html>login page</html>".getBytes());
        is(u.open(), 0);

        // damaged state or missing files fall back to the packed game
        h = home();
        u = at(h, 1);
        u.install(read("12.bundle")); u.open(); u.ready(12);
        new File(h, "v12/index.html").delete();
        is(at(h, 1).open(), 0);
        Files.writeString(new File(h, "state").toPath(), "active=\\uZZ");
        is(at(h, 1).open(), 0);

        // the app itself
        File d = new File(home(), "app");
        AppUpdate app = new AppUpdate(d, 4);
        byte[] apk = read("5.apk");
        String info = new String(read("app.txt")), other = info.replaceFirst("5", "6");
        is(app.ready(), 0);
        is(app.wants(info.replaceFirst("5", "4")), false); // already installed
        is(app.wants(info), true);
        for (byte[] bad : new byte[][]{java.util.Arrays.copyOf(apk, 100), new byte[0]}) {
            try { app.store(info, bad); throw new AssertionError("accepted a damaged app"); } catch (java.io.IOException e) { }
        }
        for (String bad : new String[]{"", "<html>login page</html>", "5", "5 abc", "../5 " + info.substring(2)}) {
            try { app.wants(bad); throw new AssertionError("accepted " + bad); } catch (java.io.IOException e) { }
        }
        is(app.ready(), 0);
        app.store(info, apk);
        is(new AppUpdate(d, 4).ready(), 5);
        is(java.util.Arrays.equals(Files.readAllBytes(app.file(5).toPath()), apk), true);
        is(app.wants(info), false); // no second download
        is(app.wants(other), true);
        app.store(other, apk);
        is(app.ready(), 6);
        is(d.list().length, 1);
        is(new AppUpdate(d, 6).ready(), 0); // after it was installed
        System.out.println("updates: all passed");
    }
}
