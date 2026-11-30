package com.lumora.pos.licence;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.io.ClassPathResource;

/**
 * The key licences are checked against, read from the jar.
 *
 * <p><b>Deliberately not configurable.</b> No property, no environment variable, no file on disk
 * beside the install. Anything a shop can point somewhere else is a way to trust a key pair they
 * generated themselves. The test suite gets its own pair by shadowing this classpath resource from
 * {@code src/test/resources}, which a packaged till never has.
 */
@Configuration
@Profile("desktop")
public class LicencePublicKeyConfig {

    static final String RESOURCE = "licence/storex-licence-public.pem";

    @Bean
    public PublicKey licencePublicKey() {
        try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
            return parsePem(new String(in.readAllBytes(), StandardCharsets.US_ASCII));
        } catch (IOException e) {
            throw new IllegalStateException(
                    "This build has no licence public key at " + RESOURCE + ". It was built wrongly.", e);
        }
    }

    static PublicKey parsePem(String pem) {
        String base64 =
                pem.replace("-----BEGIN PUBLIC KEY-----", "")
                        .replace("-----END PUBLIC KEY-----", "")
                        .replaceAll("\\s+", "");
        try {
            return KeyFactory.getInstance("Ed25519")
                    .generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(base64)));
        } catch (Exception e) {
            throw new IllegalStateException("The licence public key in this build is unreadable", e);
        }
    }
}
