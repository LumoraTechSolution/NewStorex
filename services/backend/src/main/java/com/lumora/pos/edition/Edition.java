package com.lumora.pos.edition;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Which build of StoreX this till is: {@code local} (production) or {@code hybrid} (test phase).
 *
 * <h2>Why there are two</h2>
 *
 * Free hosting is not something to put under a paying shop (decision 2026-11-19, ROADMAP §E). So
 * the production installer never talks to the internet at all, and the cloud half — outbox drain,
 * entitlement pull, cloud token check, console — lives on only in a separately built test
 * installer.
 *
 * <h2>Fail closed</h2>
 *
 * The value is fixed when the installer is built and arrives as {@code LUMORA_EDITION}. Anything
 * other than exactly {@code hybrid} (ignoring case) is local — a missing variable, a typo, an empty
 * string. A garbled setting must never be the thing that sends a shop's data somewhere.
 *
 * <p>The cloud beans themselves are switched by {@code @ConditionalOnProperty(name = PROPERTY,
 * havingValue = HYBRID)}, which compares ignoring case and without trimming, exactly as {@link
 * #isHybrid()} does here. The two must agree, or the strip could say "local" while a drain runs.
 */
@Component
@Profile("desktop")
public class Edition {

    public static final String PROPERTY = "lumora.edition";
    public static final String HYBRID = "hybrid";
    public static final String LOCAL = "local";

    private final boolean hybrid;

    public Edition(@Value("${" + PROPERTY + ":" + LOCAL + "}") String configured) {
        this.hybrid = HYBRID.equalsIgnoreCase(configured);
    }

    public boolean isHybrid() {
        return hybrid;
    }

    public boolean isLocal() {
        return !hybrid;
    }

    /** What the terminal is told: always one of the two canonical spellings. */
    public String name() {
        return hybrid ? HYBRID : LOCAL;
    }
}
