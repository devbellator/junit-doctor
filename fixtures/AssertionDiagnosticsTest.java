package example;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AssertionDiagnosticsTest {
    @Test
    private void privateTest() {
        assertTrue("sample".equals(System.getProperty("sample")));
    }

    @Test
    void discoverableTest() {
        assertEquals("sample", System.getProperty("sample"));
    }
}
