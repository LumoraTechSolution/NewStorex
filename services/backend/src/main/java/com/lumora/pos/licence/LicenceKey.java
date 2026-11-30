package com.lumora.pos.licence;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lumora.pos.web.RejectedException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.PublicKey;
import java.security.Signature;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Base64;

/**
 * A StoreX licence key, read and checked offline (M7-08).
 *
 * <h2>Format</h2>
 *
 * <pre>STOREX1.&lt;base64url JSON payload&gt;.&lt;base64url Ed25519 signature&gt;</pre>
 *
 * The signature covers {@code STOREX1.<payload>} as ASCII, so the version prefix is signed too and
 * a later format cannot be confused with this one. The payload is {@code {v, id, shop, machine,
 * plan, issuedAt, expiresAt}}, with {@code expiresAt} a date or null for "never".
 *
 * <p>Mirrored in {@code scripts/licence.mjs}, which issues them. Change one, change both.
 *
 * <h2>Why Ed25519 and nothing else</h2>
 *
 * Both Java 17 and Node ship it, so neither side needs a library, and the pattern is the one the
 * Keygen, hive-license and Signet projects use. License3j was considered and passed over: its
 * hardware binding uses MAC addresses and UUIDs its own maintainer calls unreliable.
 *
 * @param expiresAt the last day the licence is current, or null when it never expires
 * @param raw the key exactly as given, for storing
 */
public record LicenceKey(
        String id,
        String shop,
        String machine,
        String plan,
        LocalDate issuedAt,
        LocalDate expiresAt,
        String raw) {

    public static final String PREFIX = "STOREX1";

    private static final ObjectMapper JSON = new ObjectMapper();

    /**
     * Parses a key and checks its signature. Does <em>not</em> check the machine or the date —
     * those are judgements about this till and today, made by {@link LicenceService}.
     *
     * @throws InvalidLicenceException with a sentence a shopkeeper can act on
     */
    public static LicenceKey parse(String input, PublicKey publicKey) {
        String raw = input == null ? "" : input.replaceAll("\\s+", "");
        if (raw.isEmpty()) {
            throw new InvalidLicenceException("Paste the licence key you were sent.");
        }
        String[] parts = raw.split("\\.");
        if (parts.length != 3 || !PREFIX.equals(parts[0])) {
            throw new InvalidLicenceException(
                    "That is not a StoreX licence key. It should start with " + PREFIX + ".");
        }

        byte[] payload;
        byte[] signature;
        try {
            payload = Base64.getUrlDecoder().decode(parts[1]);
            signature = Base64.getUrlDecoder().decode(parts[2]);
        } catch (IllegalArgumentException e) {
            throw new InvalidLicenceException(
                    "That licence key is damaged. Copy it again, all of it, from the message you were sent.");
        }

        if (!signatureHolds(parts[0] + "." + parts[1], signature, publicKey)) {
            // The same words whether it was mistyped or forged: the shopkeeper's next step is the
            // same either way, and telling a forger which of the two they got is no help to anyone.
            throw new InvalidLicenceException(
                    "That licence key is not genuine or has been changed. Copy it again, all of it,"
                            + " from the message you were sent.");
        }

        try {
            JsonNode node = JSON.readTree(payload);
            if (node.path("v").asInt() != 1) {
                throw new InvalidLicenceException(
                        "That licence key is for a newer version of StoreX. Update StoreX, then try again.");
            }
            return new LicenceKey(
                    text(node, "id"),
                    text(node, "shop"),
                    text(node, "machine"),
                    text(node, "plan"),
                    date(node, "issuedAt"),
                    node.hasNonNull("expiresAt") ? date(node, "expiresAt") : null,
                    raw);
        } catch (InvalidLicenceException e) {
            throw e;
        } catch (Exception e) {
            // Signed by us and still unreadable is our bug, not the shop's — but the shop still
            // needs a sentence rather than a 500.
            throw new InvalidLicenceException(
                    "That licence key could not be read. Ask Lumora Tech to issue it again.");
        }
    }

    public boolean neverExpires() {
        return expiresAt == null;
    }

    private static boolean signatureHolds(String body, byte[] signature, PublicKey publicKey) {
        try {
            Signature verifier = Signature.getInstance("Ed25519");
            verifier.initVerify(publicKey);
            verifier.update(body.getBytes(StandardCharsets.US_ASCII));
            return verifier.verify(signature);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            return false;
        }
    }

    private static String text(JsonNode node, String field) {
        String value = node.path(field).asText("");
        if (value.isBlank()) {
            throw new IllegalArgumentException("missing " + field);
        }
        return value;
    }

    private static LocalDate date(JsonNode node, String field) {
        try {
            return LocalDate.parse(text(node, field));
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("bad " + field, e);
        }
    }

    /** A key the till will not accept. A 422: sending it again unchanged will never work. */
    public static class InvalidLicenceException extends RejectedException {
        public InvalidLicenceException(String message) {
            super(message);
        }
    }
}
