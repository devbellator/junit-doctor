package dev.junitdoctor;

import java.util.HashSet;
import java.util.Set;
import net.sourceforge.pmd.lang.java.symbols.JClassSymbol;
import net.sourceforge.pmd.lang.java.ast.ASTMethodDeclaration;
import net.sourceforge.pmd.lang.java.rule.AbstractJavaRulechainRule;

public final class JupiterOnlyRule extends AbstractJavaRulechainRule {
    private static final Set<String> JUPITER_TESTS = Set.of("org.junit.jupiter.api.Test",
            "org.junit.jupiter.api.RepeatedTest", "org.junit.jupiter.params.ParameterizedTest",
            "org.junit.jupiter.api.TestFactory", "org.junit.jupiter.api.TestTemplate");

    public JupiterOnlyRule() {
        super(ASTMethodDeclaration.class);
    }

    @Override
    public Object visit(ASTMethodDeclaration method, Object data) {
        var annotation = method.getAnnotation("org.junit.Test");
        if (annotation != null && !isJupiterTest(method)) {
            asCtx(data).addViolation(annotation);
        }
        return null;
    }

    static boolean isJupiterTest(ASTMethodDeclaration method) {
        Set<String> visited = new HashSet<>();
        return method.getDeclaredAnnotations().any(annotation ->
                isJupiterAnnotation(annotation.getTypeMirror().getSymbol(), visited));
    }

    private static boolean isJupiterAnnotation(JClassSymbol annotation, Set<String> visited) {
        String name = annotation.getBinaryName();
        if (JUPITER_TESTS.contains(name)) {
            return true;
        }
        if (name.startsWith("java.lang.annotation.") || !visited.add(name)) {
            return false;
        }
        return annotation.getDeclaredAnnotations().stream()
                .anyMatch(meta -> isJupiterAnnotation(meta.getAnnotationSymbol(), visited));
    }
}
