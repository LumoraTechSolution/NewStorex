package com.lumora.pos.licence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.lumora.pos.licence.LicenceService.State;
import com.lumora.pos.web.RejectedException;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Base64;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

/**
 * The offline licence (M7-08), against real Postgres and real Ed25519.
 *
 * <p>Runs as the production (local) edition. Keys are signed here with the test pair in {@code
 * src/test/resources/licence}, whose public half shadows the real one on the test classpath — so
 * the real signing key is never needed, and a key signed by anything else must fail.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
@ActiveProfiles({"desktop", "test"})
@TestPropertySource(properties = "lumora.edition=local")
class LicenceTest {

    static final String THIS_PC = MachineIdentity.format("test-machine-guid");
    static final ZoneId COLOMBO = ZoneId.of("Asia/Colombo");

    @TestConfiguration
    static class FixedMachine {
        @Bean
        @Primary
        MachineIdentity testMachine() {
            return new MachineIdentity() {
                @Override
                protected String rawIdentity() {
                    return "test-machine-guid";
                }
            };
        }
    }

    @Autowired LicenceService licences;
    @Autowired JdbcTemplate jdbc;

    LocalDate today;

    @BeforeEach
    void freshTill() {
        jdbc.update("DELETE FROM licence");
        standOn(Duration.ZERO);
        today = LocalDate.now(COLOMBO);
    }

    @AfterEach
    void putTheClockBack() {
        licences.useClock(Clock.systemDefaultZone());
        jdbc.update("DELETE FROM licence");
    }

    // ------------------------------------------------------------------------ accepting

    @Test
    void aGenuineKeyForThisPcIsAccepted() {
        LicenceService.View view = licences.install(sign(THIS_PC, null));

        assertThat(view.state()).isEqualTo(State.VALID);
        assertThat(view.canSell()).isTrue();
        assertThat(view.shop()).isEqualTo("Jeewa Stores");
        assertThat(view.expiresAt()).isNull();
        assertThat(view.salesStopOn()).isNull();
    }

    /**
     * Issued by {@code scripts/licence.mjs} with the test signing key — the Node side of the format.
     * If this stops verifying, the issuing tool and the till disagree, and every key sent to a shop
     * from then on would be refused.
     */
    static final String ISSUED_BY_THE_NODE_TOOL =
            "STOREX1.eyJ2IjoxLCJpZCI6IkQ2NDQ3OUU3NkNBNCIsInNob3AiOiJHb2xkZW4gU3RvcmVzIiwibWFjaGluZSI6"
                    + "IjJDQzYtNTBFNy1DQjc4LUFFQUMiLCJwbGFuIjoic3RhbmRhcmQiLCJpc3N1ZWRBdCI6IjIwMjYtMTEtMTki"
                    + "LCJleHBpcmVzQXQiOm51bGx9.2rPQf-EXyQaxRRe53t1DAVjb7L8Tz91A5XRSuYKfJZdlmNowpNZzSu1EeZAD_"
                    + "POXK9isaLLrCXjAJcM94vUvAw";

    @Test
    void aKeyFromTheIssuingToolIsAccepted() {
        assertThat(THIS_PC).isEqualTo("2CC6-50E7-CB78-AEAC");
        LicenceService.View view = licences.install(ISSUED_BY_THE_NODE_TOOL);
        assertThat(view.state()).isEqualTo(State.VALID);
        assertThat(view.shop()).isEqualTo("Golden Stores");
        assertThat(view.licenceId()).isEqualTo("D64479E76CA4");
    }

    @Test
    void theShippedPublicKeyIsReadable() throws Exception {
        // The test classpath shadows it, so read the real one off disk.
        String pem =
                java.nio.file.Files.readString(
                        java.nio.file.Path.of(
                                "src/main/resources/" + LicencePublicKeyConfig.RESOURCE));
        assertThat(LicencePublicKeyConfig.parsePem(pem).getAlgorithm()).isIn("Ed25519", "EdDSA");
    }

    @Test
    void whitespaceFromAnEmailIsForgiven() {
        String key = sign(THIS_PC, null);
        String mangled = "  " + key.substring(0, 40) + "\r\n" + key.substring(40) + "\n";
        assertThat(licences.install(mangled).state()).isEqualTo(State.VALID);
    }

    // ------------------------------------------------------------------------ refusing

    @Test
    void aKeyForAnotherPcIsRefusedAndSaysWhichCodeToSend() {
        String other = MachineIdentity.format("some-other-pc");
        assertThatThrownBy(() -> licences.install(sign(other, null)))
                .isInstanceOf(LicenceKey.InvalidLicenceException.class)
                .hasMessageContaining("different computer")
                .hasMessageContaining(THIS_PC);
    }

    @Test
    void aChangedKeyIsRefused() {
        String key = sign(THIS_PC, null);
        String[] parts = key.split("\\.");
        // Push the expiry out by rewriting the payload and keeping the old signature.
        String forgedPayload =
                Base64.getUrlEncoder()
                        .withoutPadding()
                        .encodeToString(
                                payload(THIS_PC, "2099-12-31").getBytes(StandardCharsets.UTF_8));
        String forged = parts[0] + "." + forgedPayload + "." + parts[2];

        assertThatThrownBy(() -> licences.install(forged))
                .isInstanceOf(LicenceKey.InvalidLicenceException.class)
                .hasMessageContaining("not genuine");
    }

    @Test
    void aKeySignedByAnybodyElseIsRefused() throws Exception {
        PrivateKey stranger = KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPrivate();
        assertThatThrownBy(() -> licences.install(sign(THIS_PC, null, stranger)))
                .isInstanceOf(LicenceKey.InvalidLicenceException.class)
                .hasMessageContaining("not genuine");
    }

    @Test
    void anAlreadyExpiredKeyCannotBeInstalled() {
        assertThatThrownBy(() -> licences.install(sign(THIS_PC, today.minusDays(1).toString())))
                .isInstanceOf(LicenceKey.InvalidLicenceException.class)
                .hasMessageContaining("ran out");
    }

    @Test
    void rubbishIsRefusedInWords() {
        assertThatThrownBy(() -> licences.install("hello"))
                .isInstanceOf(LicenceKey.InvalidLicenceException.class)
                .hasMessageContaining("STOREX1");
        assertThatThrownBy(() -> licences.install(""))
                .isInstanceOf(LicenceKey.InvalidLicenceException.class)
                .hasMessageContaining("Paste");
    }

    // ------------------------------------------------------------------------ the ladder

    @Test
    void aDatedKeyWalksTheLadderAndOnlyBlockedStopsSales() {
        LocalDate expires = today.plusDays(30);
        licences.install(sign(THIS_PC, expires.toString()));

        assertThat(licences.status().state()).isEqualTo(State.VALID);
        assertThat(licences.status().salesStopOn()).isEqualTo(expires.plusDays(15));

        standOn(Duration.ofDays(20)); // 10 days before expiry
        assertThat(licences.status().state()).isEqualTo(State.EXPIRING);
        assertThat(licences.status().canSell()).isTrue();

        standOn(Duration.ofDays(30)); // the expiry day itself is still covered
        assertThat(licences.status().state()).isEqualTo(State.EXPIRING);

        standOn(Duration.ofDays(31)); // first day past
        assertThat(licences.status().state()).isEqualTo(State.GRACE);
        licences.requireCanSell();

        standOn(Duration.ofDays(44)); // last day of grace
        assertThat(licences.status().state()).isEqualTo(State.GRACE);

        standOn(Duration.ofDays(45));
        assertThat(licences.status().state()).isEqualTo(State.BLOCKED);
        assertThat(licences.status().canSell()).isFalse();
        assertThatThrownBy(licences::requireCanSell)
                .isInstanceOf(RejectedException.class)
                .hasMessageContaining("new sales are stopped")
                .hasMessageContaining("Refunds");
    }

    @Test
    void renewingClearsTheBlock() {
        licences.install(sign(THIS_PC, today.plusDays(1).toString()));
        standOn(Duration.ofDays(30));
        assertThat(licences.status().state()).isEqualTo(State.BLOCKED);

        licences.install(sign(THIS_PC, today.plusDays(400).toString()));
        assertThat(licences.status().state()).isEqualTo(State.VALID);
        licences.requireCanSell();
    }

    @Test
    void windingTheClockBackDoesNotWindTheLicenceBack() {
        licences.install(sign(THIS_PC, today.plusDays(1).toString()));
        standOn(Duration.ofDays(30));
        assertThat(licences.status().state()).isEqualTo(State.BLOCKED);

        standOn(Duration.ZERO);
        assertThat(licences.status().state()).isEqualTo(State.BLOCKED);
    }

    @Test
    void aTillWithNoKeyGetsFourteenDaysThenStops() {
        LicenceService.View first = licences.status();
        assertThat(first.state()).isEqualTo(State.UNLICENSED);
        assertThat(first.canSell()).isTrue();
        assertThat(first.machineCode()).isEqualTo(THIS_PC);
        assertThat(first.salesStopOn()).isEqualTo(today.plusDays(15));

        standOn(Duration.ofDays(14));
        assertThat(licences.status().state()).isEqualTo(State.UNLICENSED);

        standOn(Duration.ofDays(15));
        assertThat(licences.status().state()).isEqualTo(State.BLOCKED);
    }

    @Test
    void aKeyStoredForAnotherPcCountsAsNoKey() {
        // A backup restored onto a replacement PC: the stored key is genuine, for the old machine.
        jdbc.update(
                "INSERT INTO licence (id, licence_key) VALUES (1, ?)",
                sign(MachineIdentity.format("the-old-pc"), null));

        LicenceService.View view = licences.status();
        assertThat(view.state()).isEqualTo(State.UNLICENSED);
        assertThat(view.problem()).contains("different computer");
        assertThat(view.canSell()).isTrue();
    }

    @Test
    void theMachineCodeIsStableAndShaped() {
        assertThat(THIS_PC).matches("[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}");
        assertThat(MachineIdentity.format(" TEST-MACHINE-GUID ")).isEqualTo(THIS_PC);
    }

    // ------------------------------------------------------------------------ helpers

    private void standOn(Duration fromNow) {
        licences.useClock(Clock.offset(Clock.system(COLOMBO), fromNow));
    }

    private static String payload(String machine, String expiresAt) {
        return "{\"v\":1,\"id\":\"T1\",\"shop\":\"Jeewa Stores\",\"machine\":\""
                + machine
                + "\",\"plan\":\"standard\",\"issuedAt\":\"2026-11-19\",\"expiresAt\":"
                + (expiresAt == null ? "null" : "\"" + expiresAt + "\"")
                + "}";
    }

    static String sign(String machine, String expiresAt) {
        return sign(machine, expiresAt, testSigningKey());
    }

    static String sign(String machine, String expiresAt, PrivateKey key) {
        try {
            String body =
                    LicenceKey.PREFIX
                            + "."
                            + Base64.getUrlEncoder()
                                    .withoutPadding()
                                    .encodeToString(
                                            payload(machine, expiresAt).getBytes(StandardCharsets.UTF_8));
            Signature signer = Signature.getInstance("Ed25519");
            signer.initSign(key);
            signer.update(body.getBytes(StandardCharsets.US_ASCII));
            return body + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(signer.sign());
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static PrivateKey testSigningKey() {
        try (var in = new ClassPathResource("licence/test-signing-key.pem").getInputStream()) {
            String base64 =
                    new String(in.readAllBytes(), StandardCharsets.US_ASCII)
                            .replace("-----BEGIN PRIVATE KEY-----", "")
                            .replace("-----END PRIVATE KEY-----", "")
                            .replaceAll("\\s+", "");
            return KeyFactory.getInstance("Ed25519")
                    .generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(base64)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
