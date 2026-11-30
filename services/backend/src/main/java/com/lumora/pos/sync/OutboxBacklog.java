package com.lumora.pos.sync;

import java.time.Instant;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * How much of the outbox has not reached the cloud.
 *
 * <p>Its own bean, not methods on {@link SyncWorker}, because the status strip needs it in both
 * editions and the worker exists only in hybrid. In the local edition the outbox is still written —
 * rule §A1 does not bend, and a shop that moves to hybrid later replays its whole history — but
 * nothing ever drains it, so these numbers only climb. The terminal knows that and does not show
 * them as "waiting to sync" there.
 */
@Component
@Profile("desktop")
public class OutboxBacklog {

    private final JdbcTemplate jdbc;

    public OutboxBacklog(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public int pendingCount() {
        Integer n =
                jdbc.queryForObject("SELECT count(*) FROM outbox WHERE acked_at IS NULL", Integer.class);
        return n == null ? 0 : n;
    }

    public Instant oldestPendingAt() {
        return jdbc.queryForObject(
                "SELECT min(created_at) FROM outbox WHERE acked_at IS NULL",
                (rs, row) -> rs.getTimestamp(1) == null ? null : rs.getTimestamp(1).toInstant());
    }
}
