package app.saba.crossmath;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;

/** Run by tests/updates.sh. */
public class UpdatesTest {
    static Path dir;
    static int n;

    static byte[] read(String f) throws Exception { return Files.readAllBytes(dir.resolve(f)); }
    static Updates at(File home, int packed) throws Exception { return new Updates(home, packed, read("ours.pub")); }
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
        is(u.install(read("2.bundle")), true);
        is(at(h, 1).open(), 2);
        u = at(h, 1); // first opening was cut short: one more try
        is(u.open(), 2);
        u.ready(2);
        u = at(h, 1);
        is(u.pending(), false);
        is(u.open(), 2);
        is(new String(u.file(2, "js/ui.js").readAllBytes()), Files.readString(Path.of("web/js/ui.js")));
        is(u.file(2, "../state") == null, true);
        is(u.install(read("2.bundle")), false);
        is(u.install(read("3.bundle")), true);

        // version 3 never opens: back to 2, and 3 is not taken again, but 4 is
        is(at(h, 1).open(), 3);
        is(at(h, 1).open(), 3);
        u = at(h, 1);
        is(u.open(), 2);
        is(u.install(read("3.bundle")), false);
        is(u.install(read("4.bundle")), true);
        is(u.open(), 4);
        u.reject(4); // did not come up in time
        is(u.open(), 2);

        // a newer app installed by hand wins over an older download
        is(at(h, 3).open(), 0);
        is(at(h, 3).install(read("2.bundle")), false);

        // forged, damaged and cut files
        u = at(home(), 1);
        refused(u, read("forged.bundle"));
        byte[] b = read("4.bundle");
        b[b.length - 5] ^= 1;
        refused(u, b);
        refused(u, java.util.Arrays.copyOf(read("4.bundle"), 5000));
        refused(u, new byte[0]);
        refused(u, "<html>login page</html>".getBytes());
        is(u.open(), 0);

        // damaged state or missing files fall back to the packed game
        h = home();
        u = at(h, 1);
        u.install(read("2.bundle")); u.open(); u.ready(2);
        new File(h, "v2/index.html").delete();
        is(at(h, 1).open(), 0);
        Files.writeString(new File(h, "state").toPath(), "active=\\uZZ");
        is(at(h, 1).open(), 0);
        System.out.println("updates: all passed");
    }
}
