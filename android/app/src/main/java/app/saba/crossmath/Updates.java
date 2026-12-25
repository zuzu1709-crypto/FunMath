package app.saba.crossmath;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Properties;

/**
 * Keeps downloaded versions of the game. No Android classes here, so it is tested on a computer.
 *
 * A new version is accepted only when signed with our key. It then has to prove itself: until the
 * game reports that it opened, it is on trial, and after MAX_TRIES failed openings it is dropped
 * for good and the previous version is used. Version 0 stands for "the one packed in the app".
 *
 * File format: u16 signature length, signature, then the signed part:
 * i32 version, i32 oldest app shell it runs on, u16 count, then per file UTF name, i32 length, bytes.
 */
final class Updates {
    static final int SHELL = 1; // raise when MainActivity offers something new to the game
    static final int MAX_BYTES = 5_000_000;
    private static final int MAX_TRIES = 2;

    private final File dir;
    private final int packed;
    private final PublicKey key;
    private final Properties state = new Properties();

    Updates(File dir, int packed, byte[] publicKey) throws GeneralSecurityException {
        this.dir = dir;
        this.packed = packed;
        this.key = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(publicKey));
        dir.mkdirs();
        try (InputStream in = new FileInputStream(new File(dir, "state"))) {
            state.load(in);
        } catch (IOException | IllegalArgumentException e) {
            state.clear(); // first run, or unreadable: start from the packed game
        }
    }

    private int get(String name) {
        try {
            return Integer.parseInt(state.getProperty(name, "0"));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private void put(Object... pairs) {
        for (int i = 0; i < pairs.length; i += 2) state.setProperty((String) pairs[i], pairs[i + 1].toString());
        File tmp = new File(dir, "state.tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            state.store(out, null);
            out.getFD().sync();
        } catch (IOException e) {
            return;
        }
        try {
            Files.move(tmp.toPath(), new File(dir, "state").toPath(), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            // the old state stays in force
        }
    }

    /** The proven version to use, or 0 when the packed one is as new. */
    private int proven() {
        int v = get("active");
        return v > packed && new File(folder(v), "index.html").isFile() ? v : 0;
    }

    synchronized boolean pending() {
        return get("trial") > Math.max(packed, proven());
    }

    /** Chooses what to open now. Counts as one try for a version on trial. */
    synchronized int open() {
        if (!pending()) return proven();
        int trial = get("trial"), tries = get("tries");
        if (tries >= MAX_TRIES || !new File(folder(trial), "index.html").isFile()) {
            reject(trial);
            return proven();
        }
        put("tries", tries + 1);
        return trial;
    }

    /** The game opened properly. */
    synchronized void ready(int version) {
        if (version == 0 || version != get("trial")) return;
        int old = get("active");
        put("active", version, "trial", 0, "tries", 0);
        if (old != version) delete(folder(old));
    }

    /** The game did not open: never try this version again. */
    synchronized void reject(int version) {
        if (version == 0 || version != get("trial")) return;
        put("bad", Math.max(version, get("bad")), "trial", 0, "tries", 0);
        delete(folder(version));
    }

    /** Checks and stores a downloaded file. True when a new version now waits to be opened. */
    synchronized boolean install(byte[] file) throws IOException, GeneralSecurityException {
        DataInputStream head = new DataInputStream(new ByteArrayInputStream(file));
        byte[] sig = new byte[head.readUnsignedShort()];
        head.readFully(sig);
        int from = 2 + sig.length;
        Signature check = Signature.getInstance("SHA256withECDSA");
        check.initVerify(key);
        check.update(file, from, file.length - from);
        if (!check.verify(sig)) throw new GeneralSecurityException("not signed by us");

        DataInputStream in = new DataInputStream(new ByteArrayInputStream(file, from, file.length - from));
        int version = in.readInt();
        int shell = in.readInt();
        if (shell > SHELL || version <= Math.max(packed, proven()) || version <= get("bad")) return false;
        if (version <= get("trial")) return true;

        File tmp = new File(dir, "tmp");
        delete(tmp);
        int count = in.readUnsignedShort();
        for (int i = 0; i < count; i++) {
            String name = in.readUTF();
            if (!validName(name)) throw new IOException("bad name " + name);
            int size = in.readInt();
            if (size < 0 || size > in.available()) throw new IOException("bad size");
            byte[] data = new byte[size];
            in.readFully(data);
            File f = new File(tmp, name);
            f.getParentFile().mkdirs();
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(data);
                out.getFD().sync();
            }
        }
        File to = folder(version);
        delete(to);
        if (!tmp.renameTo(to)) throw new IOException("could not store the update");
        int skipped = get("trial");
        put("trial", version, "tries", 0);
        if (skipped != 0) delete(folder(skipped));
        return true;
    }

    /** A file of a downloaded version, or null. */
    InputStream file(int version, String name) throws IOException {
        File f = new File(folder(version), name);
        return validName(name) && f.isFile() ? new FileInputStream(f) : null;
    }

    static boolean validName(String name) {
        return name.matches("[a-z0-9]+(/[a-z0-9]+)*\\.[a-z0-9]+");
    }

    static int parseVersion(InputStream in) throws IOException {
        byte[] b = new byte[16];
        int n = Math.max(0, in.read(b));
        return Integer.parseInt(new String(b, 0, n, StandardCharsets.UTF_8).trim());
    }

    private File folder(int version) {
        return new File(dir, "v" + version);
    }

    private static void delete(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) delete(k);
        f.delete();
    }
}
