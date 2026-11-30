package com.lumora.pos.edition;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

/** Anything but "hybrid" is the production edition. A typo must never switch the cloud on. */
class EditionTest {

    @ParameterizedTest
    @ValueSource(strings = {"hybrid", "HYBRID", "Hybrid"})
    void hybridOnlyWhenSaidExactly(String value) {
        assertThat(new Edition(value).isHybrid()).isTrue();
        assertThat(new Edition(value).name()).isEqualTo("hybrid");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"local", "hybrid ", "hybird", "cloud", "true", "production"})
    void everythingElseIsLocal(String value) {
        assertThat(new Edition(value).isLocal()).isTrue();
        assertThat(new Edition(value).name()).isEqualTo("local");
    }
}
