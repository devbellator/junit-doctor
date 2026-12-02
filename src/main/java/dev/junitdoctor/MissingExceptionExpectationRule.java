package dev.junitdoctor;

import java.util.Set;
import net.sourceforge.pmd.lang.java.ast.ASTCatchClause;
import net.sourceforge.pmd.lang.java.ast.ASTExpressionStatement;
import net.sourceforge.pmd.lang.java.ast.ASTMethodCall;
import net.sourceforge.pmd.lang.java.ast.ASTMethodDeclaration;
import net.sourceforge.pmd.lang.java.ast.ASTTryStatement;
import net.sourceforge.pmd.lang.java.ast.ASTVariableAccess;
import net.sourceforge.pmd.lang.java.rule.AbstractJavaRulechainRule;

public final class MissingExceptionExpectationRule extends AbstractJavaRulechainRule {
    private static final Set<String> ASSERTJ_CHECKS = Set.of("isEqualTo", "isInstanceOf",
            "isExactlyInstanceOf", "hasMessage", "hasMessageContaining", "hasMessageMatching",
            "hasCauseInstanceOf", "isNotNull", "contains", "startsWith", "endsWith");

    public MissingExceptionExpectationRule() {
        super(ASTTryStatement.class);
    }

    @Override
    public Object visit(ASTTryStatement attempt, Object data) {
        if (!(attempt.getParent().getParent() instanceof ASTMethodDeclaration method)
                || method.getBody() != attempt.getParent() || method.getBody().getLastChild() != attempt
                || !JupiterOnlyRule.isJupiterTest(method)
                || attempt.isTryWithResources() || attempt.getFinallyClause() != null
                || attempt.getBody().getNumChildren() != 1
                || !(attempt.getBody().getFirstChild() instanceof ASTExpressionStatement operation)
                || !(operation.getExpr() instanceof ASTMethodCall call)
                || call.getOverloadSelectionInfo().isFailed()) {
            return null;
        }
        String ownerPackage = call.getMethodType().getSymbol().getPackageName();
        if (ownerPackage.startsWith("org.junit.") || ownerPackage.equals("org.junit")
                || ownerPackage.startsWith("org.assertj.")) {
            return null;
        }
        var catches = attempt.getCatchClauses().toList();
        if (catches.size() == 1 && checksCaughtException(catches.get(0))) {
            asCtx(data).addViolation(attempt);
        }
        return null;
    }

    private static boolean checksCaughtException(ASTCatchClause handler) {
        var caught = handler.getParameter().getVarId().getSymbol();
        for (var statement : handler.getBody().children(ASTExpressionStatement.class)) {
            if (statement.getExpr() instanceof ASTMethodCall call && isAssertion(call)
                    && call.descendants(ASTVariableAccess.class).any(access -> caught.equals(access.getReferencedSym()))) {
                return true;
            }
        }
        return false;
    }

    private static boolean isAssertion(ASTMethodCall call) {
        if (call.getOverloadSelectionInfo().isFailed()) {
            return false;
        }
        var symbol = call.getMethodType().getSymbol();
        String owner = symbol.getEnclosingClass().getBinaryName();
        if (owner.equals("org.junit.jupiter.api.Assertions") || owner.equals("org.junit.Assert")) {
            return call.getMethodName().startsWith("assert");
        }
        return symbol.getPackageName().equals("org.assertj.core.api") && ASSERTJ_CHECKS.contains(call.getMethodName());
    }
}
