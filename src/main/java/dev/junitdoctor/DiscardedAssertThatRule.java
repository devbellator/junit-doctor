package dev.junitdoctor;

import net.sourceforge.pmd.lang.java.ast.ASTExpressionStatement;
import net.sourceforge.pmd.lang.java.ast.ASTMethodCall;
import net.sourceforge.pmd.lang.java.types.JClassType;
import net.sourceforge.pmd.lang.java.rule.AbstractJavaRulechainRule;

public final class DiscardedAssertThatRule extends AbstractJavaRulechainRule {
    public DiscardedAssertThatRule() {
        super(ASTMethodCall.class);
    }

    @Override
    public Object visit(ASTMethodCall call, Object data) {
        if (call.getParent() instanceof ASTExpressionStatement && call.getMethodName().equals("assertThat")
                && !call.getOverloadSelectionInfo().isFailed()
                && call.getMethodType().getSymbol().getPackageName().equals("org.assertj.core.api")
                && !usesAssertProvider(call)) {
            asCtx(data).addViolation(call);
        }
        return null;
    }

    private static boolean usesAssertProvider(ASTMethodCall call) {
        var formal = call.getMethodType().getFormalParameters().get(0);
        return formal instanceof JClassType type && type.getSymbol().getBinaryName().equals("org.assertj.core.api.AssertProvider");
    }
}
