package example;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;

public class BrokenTest {
    @org.junit.Test
    public void legacyOnly() {}

    @Test
    void discardedAssertion() {
        assertThat(2 + 2);
    }

    @Test
    void passesOnNormalReturn() {
        try {
            Service.accept();
        } catch (IllegalArgumentException ex) {
            assertEquals("invalid", ex.getMessage());
        }
    }

    @Test
    void passesOnNormalReturnWithAssertJ() {
        try {
            Service.accept();
        } catch (IllegalArgumentException ex) {
            assertThat(ex).hasMessage("invalid");
        }
    }
}
