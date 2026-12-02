package example;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

public class BrokenTest {
    @Test
    public void legacyOnly() {}

    @Test
    void discardedAssertion() {
        assertThat(2 + 2).isEqualTo(4);
    }

    @Test
    void passesOnNormalReturn() {
        var ex = assertThrows(IllegalArgumentException.class, Service::accept);
        assertEquals("invalid", ex.getMessage());
    }

    @Test
    void passesOnNormalReturnWithAssertJ() {
        var ex = assertThrows(IllegalArgumentException.class, Service::accept);
        assertThat(ex).hasMessage("invalid");
    }
}
