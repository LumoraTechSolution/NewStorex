package com.lumora.pos.sync;

import com.lumora.pos.edition.Edition;
import java.time.Instant;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * What the terminal's status strip polls.
 *
 * <p>The pending count is a trust feature, not a debug stat. A shopkeeper who can see "12 sales
 * saved locally, waiting to sync" understands what happens when the internet goes far better than
 * any amount of reassurance — and a count that never falls is how they find out something is wrong
 * before their accountant does.
 */
@RestController
@RequestMapping("/api/sync")
@Profile("desktop")
public class SyncStatusController {

    // The backlog, not the worker: the worker exists only in the hybrid edition, and this endpoint
    // has to answer in both — it is how the terminal learns which edition it is running.
    private final OutboxBacklog backlog;
    private final SyncStatus status;
    private final Edition edition;

    public SyncStatusController(OutboxBacklog backlog, SyncStatus status, Edition edition) {
        this.backlog = backlog;
        this.status = status;
        this.edition = edition;
    }

    @GetMapping("/status")
    public Status status() {
        return new Status(
                edition.name(),
                status.online(),
                backlog.pendingCount(),
                backlog.oldestPendingAt(),
                status.lastSuccessAt(),
                status.lastAttemptAt(),
                status.lastError());
    }

    /**
     * @param edition {@code local} or {@code hybrid}. In local the outbox is never drained, so
     *     {@code online} is always false and {@code pending} only grows; the terminal shows neither
     *     as a problem there.
     * @param online the last attempt succeeded — not merely that a cable is plugged in
     * @param pending unsynced rows sitting in the outbox
     * @param oldestPendingAt when the oldest of them was written. A count alone cannot distinguish
     *     "busy minute" from "offline since Tuesday".
     */
    public record Status(
            String edition,
            boolean online,
            int pending,
            Instant oldestPendingAt,
            Instant lastSuccessAt,
            Instant lastAttemptAt,
            String lastError) {}
}
