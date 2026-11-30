package com.lumora.pos.licence;

import com.lumora.pos.edition.Edition;
import com.lumora.pos.web.RejectedException;
import java.security.PublicKey;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Whether this till is licensed, and what it may do about it (M7-08).
 *
 * <h2>The ladder</h2>
 *
 * <pre>
 *   VALID ── 14 days before expiry ──▶ EXPIRING ── expiry day passes ──▶ GRACE ── 14 days ──▶ BLOCKED
 *   no key / key for another PC ──▶ UNLICENSED ── 14 days ──▶ BLOCKED
 * </pre>
 *
 * <b>BLOCKED stops new sales and nothing else.</b> Refunds, shifts, reports, the back office and
 * backups all keep working: a shop whose licence lapsed still has to close today's drawer, give a
 * customer their money back, and get its own data out. Every state before BLOCKED sells normally
 * and shows a notice, so no shop is ever surprised mid-sale by a date it was not warned about.
 *
 * <h2>Only in the local edition</h2>
 *
 * The hybrid (test) build keeps the cloud's entitlement and asks nothing here: {@link #status()}
 * answers {@code NOT_REQUIRED} and {@link #requireCanSell()} never refuses.
 *
 * <h2>Clocks</h2>
 *
 * Dates are judged against {@code max(now, last_seen_at)} in the PC's own time zone. Winding the
 * clock back a year does not buy a year: the till remembers the latest moment it has seen.
 */
@Service
@Profile("desktop")
public class LicenceService {

    static final int WARNING_DAYS = 14;
    static final int GRACE_DAYS = 14;

    public enum State {
        NOT_REQUIRED,
        VALID,
        EXPIRING,
        GRACE,
        UNLICENSED,
        BLOCKED
    }

    private final JdbcTemplate jdbc;
    private final PublicKey publicKey;
    private final MachineIdentity machine;
    private final Edition edition;
    private Clock clock = Clock.systemDefaultZone();

    public LicenceService(
            JdbcTemplate jdbc, PublicKey licencePublicKey, MachineIdentity machine, Edition edition) {
        this.jdbc = jdbc;
        this.publicKey = licencePublicKey;
        this.machine = machine;
        this.edition = edition;
    }

    /** For tests that need to stand on a particular day. Not a bean: nothing in production sets it. */
    void useClock(Clock clock) {
        this.clock = clock;
    }

    public String machineCode() {
        return machine.machineCode();
    }

    /**
     * Checks a key without installing it — the wizard's "is this right?" before anything is saved.
     *
     * @throws LicenceKey.InvalidLicenceException naming what is wrong in words a shop can act on
     */
    public LicenceKey check(String rawKey) {
        LicenceKey key = LicenceKey.parse(rawKey, publicKey);
        if (!key.machine().equalsIgnoreCase(machineCode())) {
            throw new LicenceKey.InvalidLicenceException(
                    "That licence key is for a different computer ("
                            + key.machine()
                            + "). This computer's code is "
                            + machineCode()
                            + ". Send this code to Lumora Tech for a key that works here.");
        }
        if (key.expiresAt() != null && today().isAfter(key.expiresAt())) {
            throw new LicenceKey.InvalidLicenceException(
                    "That licence key ran out on " + key.expiresAt() + ". Ask Lumora Tech for a new one.");
        }
        return key;
    }

    /**
     * Checks and stores a key, replacing whatever was there. Used by the wizard (inside the shop's
     * own setup transaction) and by the back office's renewal screen.
     */
    @Transactional
    public View install(String rawKey) {
        LicenceKey key = check(rawKey);
        jdbc.update(
                """
                INSERT INTO licence (id, licence_key, licence_id, installed_at, first_unlicensed_at)
                VALUES (1, ?, ?, ?, NULL)
                ON CONFLICT (id) DO UPDATE
                   SET licence_key = EXCLUDED.licence_key,
                       licence_id = EXCLUDED.licence_id,
                       installed_at = EXCLUDED.installed_at,
                       first_unlicensed_at = NULL
                """,
                key.raw(),
                key.id(),
                Timestamp.from(clock.instant()));
        return status();
    }

    /** Where this till stands today. Cheap enough to ask on every sale and every status poll. */
    @Transactional
    public View status() {
        if (edition.isHybrid()) {
            return View.notRequired(edition.name());
        }

        Row row = touch();
        LocalDate today = row.effectiveNow().atZone(zone()).toLocalDate();

        LicenceKey key = null;
        String problem = null;
        if (row.licenceKey() == null) {
            problem = "No licence key has been entered on this till.";
        } else {
            try {
                key = LicenceKey.parse(row.licenceKey(), publicKey);
                if (!key.machine().equalsIgnoreCase(machineCode())) {
                    // The usual cause is a backup restored onto a replacement PC. The shop's data
                    // is fine; the licence was for the old machine.
                    problem = "The licence on this till was issued for a different computer.";
                    key = null;
                }
            } catch (LicenceKey.InvalidLicenceException e) {
                problem = "The licence stored on this till is not valid.";
            }
        }

        if (key == null) {
            Instant since = row.firstUnlicensedAt();
            if (since == null) {
                since = markUnlicensed();
            }
            LocalDate stopsOn = since.atZone(zone()).toLocalDate().plusDays(GRACE_DAYS + 1L);
            State state = today.isBefore(stopsOn) ? State.UNLICENSED : State.BLOCKED;
            return new View(
                    edition.name(), state, state != State.BLOCKED, machineCode(),
                    null, null, null, null, stopsOn, problem);
        }

        if (row.firstUnlicensedAt() != null) {
            clearUnlicensed();
        }

        if (key.neverExpires()) {
            return View.of(edition.name(), State.VALID, machineCode(), key, null);
        }
        LocalDate stopsOn = key.expiresAt().plusDays(GRACE_DAYS + 1L);
        State state;
        if (today.isAfter(key.expiresAt())) {
            state = today.isBefore(stopsOn) ? State.GRACE : State.BLOCKED;
        } else if (!today.isBefore(key.expiresAt().minusDays(WARNING_DAYS))) {
            state = State.EXPIRING;
        } else {
            state = State.VALID;
        }
        return View.of(edition.name(), state, machineCode(), key, stopsOn);
    }

    /**
     * Called by the sale path before a new sale is written.
     *
     * @throws RejectedException when the licence has run out past its grace
     */
    public void requireCanSell() {
        View view = status();
        if (!view.canSell()) {
            throw new RejectedException(
                    "This till's StoreX licence has run out, so new sales are stopped. Refunds,"
                            + " shifts, reports and the back office still work. Ask Lumora Tech for a"
                            + " new key and enter it in Back office → Licence.");
        }
    }

    // ------------------------------------------------------------------------- storage

    /**
     * Ensures the row exists and moves the high-water mark forward, at most once a minute so a
     * status strip polling every five seconds is not a write every five seconds.
     */
    private Row touch() {
        jdbc.update(
                """
                INSERT INTO licence (id, last_seen_at) VALUES (1, ?)
                ON CONFLICT (id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at
                 WHERE licence.last_seen_at < EXCLUDED.last_seen_at - interval '1 minute'
                """,
                Timestamp.from(clock.instant()));
        return jdbc.queryForObject(
                """
                SELECT licence_key, first_unlicensed_at, last_seen_at FROM licence WHERE id = 1
                """,
                (rs, n) ->
                        new Row(
                                rs.getString("licence_key"),
                                instant(rs.getTimestamp("first_unlicensed_at")),
                                later(clock.instant(), instant(rs.getTimestamp("last_seen_at")))));
    }

    private Instant markUnlicensed() {
        jdbc.update(
                "UPDATE licence SET first_unlicensed_at = ? WHERE id = 1 AND first_unlicensed_at IS NULL",
                Timestamp.from(clock.instant()));
        return jdbc.queryForObject(
                "SELECT first_unlicensed_at FROM licence WHERE id = 1",
                (rs, n) -> instant(rs.getTimestamp(1)));
    }

    private void clearUnlicensed() {
        jdbc.update("UPDATE licence SET first_unlicensed_at = NULL WHERE id = 1");
    }

    private LocalDate today() {
        Instant lastSeen =
                jdbc.query(
                                "SELECT last_seen_at FROM licence WHERE id = 1",
                                (rs, n) -> instant(rs.getTimestamp(1)))
                        .stream()
                        .findFirst()
                        .orElse(null);
        return later(clock.instant(), lastSeen).atZone(zone()).toLocalDate();
    }

    private ZoneId zone() {
        return clock.getZone();
    }

    private static Instant instant(Timestamp ts) {
        return ts == null ? null : ts.toInstant();
    }

    private static Instant later(Instant a, Instant b) {
        if (b == null) return a;
        return a.isAfter(b) ? a : b;
    }

    private record Row(String licenceKey, Instant firstUnlicensedAt, Instant effectiveNow) {}

    /**
     * What the terminal is told.
     *
     * @param canSell false only in BLOCKED
     * @param expiresAt the last day the key is current; null for never, or when there is no key
     * @param salesStopOn the first day new sales are refused if nothing changes; null when never
     * @param problem why there is no usable key, in a sentence; null when there is one
     */
    public record View(
            String edition,
            State state,
            boolean canSell,
            String machineCode,
            String licenceId,
            String shop,
            String plan,
            LocalDate expiresAt,
            LocalDate salesStopOn,
            String problem) {

        static View notRequired(String edition) {
            return new View(edition, State.NOT_REQUIRED, true, null, null, null, null, null, null, null);
        }

        static View of(String edition, State state, String machineCode, LicenceKey key, LocalDate stopsOn) {
            return new View(
                    edition,
                    state,
                    state != State.BLOCKED,
                    machineCode,
                    key.id(),
                    key.shop(),
                    key.plan(),
                    key.expiresAt(),
                    stopsOn,
                    null);
        }
    }
}
