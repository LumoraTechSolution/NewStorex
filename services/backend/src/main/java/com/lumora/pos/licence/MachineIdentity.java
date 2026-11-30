package com.lumora.pos.licence;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * The code a licence is tied to: {@code XXXX-XXXX-XXXX-XXXX}, the same on every boot of one PC.
 *
 * <h2>Where it comes from</h2>
 *
 * Windows' {@code MachineGuid}, written once when Windows is installed. Hashed with a StoreX prefix
 * rather than shown raw, so the code a shop reads out over the phone is not an identifier anything
 * else on the PC also uses. MAC addresses were rejected: they change with a USB Wi-Fi dongle, a
 * VPN, or a docking station, and a licence that breaks when somebody plugs in a dongle is a support
 * call at the worst moment.
 *
 * <p>It changes when Windows is reinstalled. That is acceptable — a reinstall is a visit from
 * whoever set the till up, and the till gives 14 days to get a new key regardless.
 *
 * <h2>Read here, not handed in by Electron</h2>
 *
 * An environment variable would be one {@code setx} away from claiming another PC's code. The
 * backend reads the registry itself. Tests replace this bean; there is no property to override.
 */
@Component
@Profile("desktop")
public class MachineIdentity {

    private volatile String cached;

    /** @throws IllegalStateException when the PC will not say who it is */
    public String machineCode() {
        String code = cached;
        if (code == null) {
            code = format(rawIdentity());
            cached = code;
        }
        return code;
    }

    /** {@code storex:<id>} → SHA-256 → first 8 bytes, upper-case hex in four groups. */
    public static String format(String rawIdentity) {
        try {
            byte[] digest =
                    MessageDigest.getInstance("SHA-256")
                            .digest(
                                    ("storex:" + rawIdentity.trim().toLowerCase(Locale.ROOT))
                                            .getBytes(StandardCharsets.UTF_8));
            String hex = HexFormat.of().withUpperCase().formatHex(digest, 0, 8);
            return hex.substring(0, 4)
                    + "-"
                    + hex.substring(4, 8)
                    + "-"
                    + hex.substring(8, 12)
                    + "-"
                    + hex.substring(12, 16);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    protected String rawIdentity() {
        if (System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("windows")) {
            return windowsMachineGuid();
        }
        // Not a shipping platform, but a developer on Linux should get a stable answer, not a crash.
        for (String file : new String[] {"/etc/machine-id", "/var/lib/dbus/machine-id"}) {
            try {
                String id = Files.readString(Path.of(file)).trim();
                if (!id.isEmpty()) {
                    return id;
                }
            } catch (IOException ignored) {
                // try the next one
            }
        }
        throw new IllegalStateException("This computer does not report a machine id");
    }

    private static String windowsMachineGuid() {
        try {
            // /reg:64 so a 32-bit JVM would still read the real key rather than the WOW64 mirror.
            Process process =
                    new ProcessBuilder(
                                    "reg",
                                    "query",
                                    "HKLM\\SOFTWARE\\Microsoft\\Cryptography",
                                    "/v",
                                    "MachineGuid",
                                    "/reg:64")
                            .redirectErrorStream(true)
                            .start();
            String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            if (!process.waitFor(10, TimeUnit.SECONDS)) {
                process.destroyForcibly();
            }
            for (String line : output.split("\\R")) {
                String trimmed = line.trim();
                if (trimmed.startsWith("MachineGuid")) {
                    String[] parts = trimmed.split("\\s+");
                    return parts[parts.length - 1];
                }
            }
        } catch (IOException e) {
            throw new IllegalStateException("Could not read this computer's machine id", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted reading this computer's machine id", e);
        }
        throw new IllegalStateException("Windows did not report a MachineGuid");
    }
}
