package com.lumora.pos.licence;

import com.lumora.pos.auth.SessionService;
import com.lumora.pos.user.Permission;
import java.time.LocalDate;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The till's licence (M7-08).
 *
 * <p>Reading it and checking a key are unauthenticated, for the same reasons as {@code
 * EntitlementController} and the setup wizard: the status strip must show "licence runs out on the
 * 30th" before anyone signs in, and the wizard must check a key on a till that has no users yet.
 * Neither discloses anything — the machine code is printed on this screen so the shop can read it
 * out, and a check only tells you about a key you already hold.
 *
 * <p>Installing one over an existing shop needs the owner.
 */
@RestController
@RequestMapping("/api/licence")
@Profile("desktop")
public class LicenceController {

    private final LicenceService licences;
    private final SessionService sessions;

    public LicenceController(LicenceService licences, SessionService sessions) {
        this.licences = licences;
        this.sessions = sessions;
    }

    @GetMapping
    public LicenceService.View status() {
        return licences.status();
    }

    /** What a key says, without saving it. 422 with a sentence when it would not be accepted. */
    @PostMapping("/check")
    public Details check(@RequestBody KeyRequest request) {
        LicenceKey key = licences.check(request.key());
        return new Details(key.id(), key.shop(), key.plan(), key.expiresAt(), key.machine());
    }

    @PostMapping
    public LicenceService.View install(
            @RequestHeader(name = HttpHeaders.AUTHORIZATION, required = false) String bearer,
            @RequestBody KeyRequest request) {
        sessions.require(bearer, Permission.MANAGE_LICENCE);
        return licences.install(request.key());
    }

    public record KeyRequest(String key) {}

    /** @param expiresAt null for a key that never expires */
    public record Details(String licenceId, String shop, String plan, LocalDate expiresAt, String machine) {}
}
