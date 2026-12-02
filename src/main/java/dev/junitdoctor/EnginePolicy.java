package dev.junitdoctor;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Set;
import org.apache.maven.artifact.versioning.ComparableVersion;
import org.apache.maven.execution.MavenSession;
import org.apache.maven.project.MavenProject;
import org.codehaus.plexus.util.xml.Xpp3Dom;

record EnginePolicy(String status, String reason) {
    private static final String SUREFIRE = "org.apache.maven.plugins:maven-surefire-plugin";

    static EnginePolicy resolve(MavenProject project, MavenSession session, String explicit) {
        if (explicit != null && !explicit.isBlank()) {
            return fromIds(split(explicit), "junitDoctor.engines");
        }
        var plugin = project.getPlugin(SUREFIRE);
        if (plugin == null || plugin.getVersion() == null
                || new ComparableVersion(plugin.getVersion()).compareTo(new ComparableVersion("3.0.0-M6")) < 0) {
            return unknown("Surefire engine-filter support could not be established");
        }
        if (!plugin.getDependencies().isEmpty() || plugin.getExecutions().stream()
                .anyMatch(e -> e.getGoals().contains("test") && !"default-test".equals(e.getId()))) {
            return unknown("Custom Surefire providers or test executions");
        }
        boolean jupiterPresent = project.getArtifacts().stream().anyMatch(a ->
                "org.junit.jupiter".equals(a.getGroupId()) && "junit-jupiter-engine".equals(a.getArtifactId()));
        if (!jupiterPresent) {
            return unknown("The resolved test dependencies do not identify a Jupiter engine");
        }
        var config = project.getGoalConfiguration("org.apache.maven.plugins", "maven-surefire-plugin",
                "default-test", "test");
        var include = values(config, "includeJUnit5Engines", project, session);
        var exclude = values(config, "excludeJUnit5Engines", project, session);
        if (include.isEmpty() || !exclude.isEmpty()) {
            return unknown("No unambiguous Surefire engine include list");
        }
        return fromIds(include, "Surefire includeJUnit5Engines");
    }

    private static Set<String> values(Xpp3Dom config, String name, MavenProject project, MavenSession session) {
        var node = config == null ? null : config.getChild(name);
        if (node == null) {
            String key = "surefire." + name;
            return split(session.getUserProperties().getProperty(key, project.getProperties().getProperty(key, "")));
        }
        if (node.getChildCount() == 0) {
            return split(node.getValue());
        }
        var result = new LinkedHashSet<String>();
        for (var child : node.getChildren()) {
            result.addAll(split(child.getValue()));
        }
        return result;
    }

    private static Set<String> split(String list) {
        var ids = new LinkedHashSet<String>();
        if (list != null) {
            Arrays.stream(list.split(",")).map(String::trim).filter(s -> !s.isEmpty()).forEach(ids::add);
        }
        return ids;
    }

    private static EnginePolicy fromIds(Set<String> ids, String source) {
        if (ids.equals(Set.of("junit-jupiter"))) {
            return new EnginePolicy("enabled", source + " selects Jupiter alone");
        }
        if (ids.isEmpty() || ids.stream().anyMatch(id -> id.contains("${"))) {
            return unknown("Unresolved engine selection in " + source);
        }
        return new EnginePolicy("not-applicable", source + " selects " + String.join(", ", ids));
    }

    private static EnginePolicy unknown(String reason) {
        return new EnginePolicy("skipped", reason + ". Set junitDoctor.engines to the effective engine IDs to check explicitly.");
    }
}
