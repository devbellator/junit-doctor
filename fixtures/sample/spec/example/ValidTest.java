package example;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.*;

public class ValidTest {
    @Test
    void fluentAndAssignedAssertions() {
        assertThat(2 + 2).isEqualTo(4);
        var check = assertThat("real");
        check.startsWith("r");
    }

    @Test
    void unrelatedHelper() {
        Helper.assertThat(true);
    }

    @Test
    void explicitExpectation() {
        var ex = assertThrows(IllegalArgumentException.class, Service::reject);
        assertEquals("invalid", ex.getMessage());
    }

    @Test
    void explicitFailure() {
        try {
            Service.reject();
            fail("expected IllegalArgumentException");
        } catch (IllegalArgumentException ex) {
            assertEquals("invalid", ex.getMessage());
        }
    }

    @Test
    void bothPathsAssert() {
        try {
            Service.accept();
        } catch (IllegalArgumentException ex) {
            assertEquals("invalid", ex.getMessage());
        }
        assertTrue(true);
    }

    @Test
    void suppressed() {
        assertThat(42); // NOPMD - deliberately demonstrate PMD suppression
    }

    @java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.RUNTIME)
    @Test
    @interface FastTest {}

    @FastTest
    @org.junit.Test
    public void alsoRunsOnJupiter() {}

    @Test
    void assertProviderPerformsCheck() {
        org.assertj.core.api.AssertProvider<String> provider = () -> {
            assertEquals(4, 2 + 2);
            return "checked";
        };
        assertThat(provider);
    }

    static class Helper {
        static void assertThat(boolean condition) {
            assertTrue(condition);
        }
    }
}
