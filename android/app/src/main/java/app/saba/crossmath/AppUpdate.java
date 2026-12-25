package app.saba.crossmath;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Keeps a downloaded new version of the app itself until the player agrees to install it.
 * No Android classes here, so it is tested on a computer.
 *
 * release/app.txt, made by tools/app.js, says what is published: "versionCode sha256".
 * Android itself refuses an app that is not signed with our key.
 */
final class AppUpdate {
    static final int MAX_BYTES = 30_000_000;
    private static final Pattern INFO = Pattern.compile("(\\d{1,9}) ([0-9a-f]{64})\\s*");
    private static final Pattern NAME = Pattern.compile("(\\d{1,9})\\.apk");

    private final File dir;
    private final int installed;

    AppUpdate(File dir, int installed) {
        this.dir = dir;
        this.installed = installed;
        dir.mkdirs();
    }

    /** The newest version waiting to be installed, or 0. */
    synchronized int ready() {
        int best = 0;
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) {
            Matcher m = NAME.matcher(f.getName());
            if (m.matches()) best = Math.max(best, Integer.parseInt(m.group(1)));
        }
        return best > installed ? best : 0;
    }

    File file(int version) {
        return new File(dir, version + ".apk");
    }

    /** Whether app.txt announces something that still has to be downloaded. */
    boolean wants(String info) throws IOException {
        return Integer.parseInt(parse(info).group(1)) > Math.max(installed, ready());
    }

    /** Stores a complete download and drops older ones. */
    synchronized void store(String info, byte[] apk) throws IOException {
        Matcher m = parse(info);
        StringBuilder sum = new StringBuilder();
        for (byte b : Updates.sha256(apk, 0)) sum.append(String.format("%02x", b));
        if (!sum.toString().equals(m.group(2))) throw new IOException("damaged or incomplete");
        File tmp = new File(dir, "tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(apk);
            out.getFD().sync();
        }
        File to = file(Integer.parseInt(m.group(1)));
        if (!tmp.renameTo(to)) throw new IOException("could not store the app");
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) if (!f.equals(to)) f.delete();
    }

    private static Matcher parse(String info) throws IOException {
        Matcher m = INFO.matcher(info);
        if (!m.matches()) throw new IOException("bad app.txt");
        return m;
    }
}
