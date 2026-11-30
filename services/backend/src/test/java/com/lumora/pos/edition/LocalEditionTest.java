package com.lumora.pos.edition;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.lumora.pos.setup.CloudCredentialCheck;
import com.lumora.pos.setup.ShopSetupController;
import com.lumora.pos.sync.CloudSyncClient;
import com.lumora.pos.sync.SyncStatusController;
import com.lumora.pos.sync.SyncWorker;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.web.server.ResponseStatusException;

/**
 * The production build has no way to reach the cloud — not a switched-off one, none.
 *
 * <p>The rest of the suite runs as {@code hybrid} because it tests the sync half. This class puts
 * the till back to the value the production installer ships, and asserts the cloud half is
 * <em>absent</em> from the context: no drain, no HTTP client, no token check. A bean that exists
 * but is "disabled" is one refactor away from running; a bean that was never created is not.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
@ActiveProfiles({"desktop", "test"})
@TestPropertySource(properties = "lumora.edition=local")
class LocalEditionTest {

    @Autowired ApplicationContext context;
    @Autowired SyncStatusController syncStatus;
    @Autowired ShopSetupController setup;

    @Test
    void noCloudBeanExists() {
        assertThat(context.getBeansOfType(SyncWorker.class)).isEmpty();
        assertThat(context.getBeansOfType(CloudSyncClient.class)).isEmpty();
        assertThat(context.getBeansOfType(CloudCredentialCheck.class)).isEmpty();
    }

    @Test
    void theStatusStripIsToldItIsLocal() {
        assertThat(syncStatus.status().edition()).isEqualTo("local");
        assertThat(syncStatus.status().online()).isFalse();
    }

    @Test
    void theWizardIsToldItIsLocal() {
        assertThat(setup.status().edition()).isEqualTo("local");
    }

    @Test
    void theCloudTokenCheckIsGoneRatherThanUnreachable() {
        // "Unreachable" is an answer the wizard treats as "save it anyway". Gone must not be.
        assertThatThrownBy(
                        () ->
                                setup.checkCloud(
                                        new ShopSetupController.CloudCheckRequest(
                                                "https://example.invalid", "lum_anything")))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(
                        e ->
                                assertThat(((ResponseStatusException) e).getStatusCode())
                                        .isEqualTo(HttpStatus.NOT_FOUND));
    }
}
