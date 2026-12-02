package dev.junitdoctor;

import com.google.gson.GsonBuilder;
import java.io.File;
import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Set;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import net.sourceforge.pmd.PMDConfiguration;
import net.sourceforge.pmd.PmdAnalysis;
import net.sourceforge.pmd.reporting.RuleViolation;
import org.apache.maven.execution.MavenSession;
import org.apache.maven.plugin.AbstractMojo;
import org.apache.maven.plugin.MojoExecutionException;
import org.apache.maven.plugin.MojoFailureException;
import org.apache.maven.plugins.annotations.Mojo;
import org.apache.maven.plugins.annotations.Parameter;
import org.apache.maven.plugins.annotations.ResolutionScope;
import org.apache.maven.project.MavenProject;

/** Scans this module's Java test sources for ineffective tests. */
@Mojo(name = "scan", requiresDependencyResolution = ResolutionScope.TEST, threadSafe = true)
public final class ScanMojo extends AbstractMojo {
    @Parameter(defaultValue = "${project}", readonly = true, required = true)
    private MavenProject project;
    @Parameter(defaultValue = "${session}", readonly = true, required = true)
    private MavenSession session;
    /** Comma-separated effective JUnit Platform engine IDs, for nonstandard builds. */
    @Parameter(property = "junitDoctor.engines")
    private String engines;
    /** Fail Maven after writing a report that contains any finding. */
    @Parameter(property = "junitDoctor.failOnFindings", defaultValue = "false")
    private boolean failOnFindings;
    @Parameter(defaultValue = "${project.build.directory}/junit-doctor.json", required = true)
    private File reportFile;
    @Parameter(property = "junitDoctor.consoleDirectory")
    private File consoleDirectory;
    @Parameter(property = "junitDoctor.previewSource", defaultValue = "false")
    private boolean previewSource;

    @Parameter(property = "junitDoctor.selectedFiles")
    private File selectedFiles;

    record Finding(String rule, String file, int line, int column, int endLine, int endColumn, String message) {}
    record Result(int schemaVersion, String module, int filesScanned, EnginePolicy junit4TestOnJupiter,
                  List<Finding> findings, String scope) {}
    record ConsoleReport(String reportPath, Result result, Map<String, Map<Integer, String>> sourceLines) {}

    @Override
    public void execute() throws MojoExecutionException, MojoFailureException {
        Result result;
        try {
            result = scan();
            save(result);
            if (consoleDirectory != null) {
                var file = Files.createTempFile(consoleDirectory.toPath(), "module-", ".json");
                var report = new ConsoleReport(outputPath().toString(), result,
                        previewSource ? sourceLines(result.findings) : null);
                Files.writeString(file, new GsonBuilder().create().toJson(report));
            }
        } catch (Exception e) {
            throw new MojoExecutionException("JUnit Doctor scan failed: " + e.getMessage(), e);
        }
        getLog().info("JUnit4TestOnJupiter " + result.junit4TestOnJupiter.status() + " — " + result.junit4TestOnJupiter.reason());
        for (var f : result.findings) {
            getLog().warn(f.file + ":" + f.line + ":" + f.column + " [" + f.rule + "] " + f.message);
        }
        getLog().info("JUnit Doctor scanned " + result.filesScanned + " file(s), found " + result.findings.size()
                + " issue(s). Report: " + outputPath());
        if (failOnFindings && !result.findings.isEmpty()) {
            throw new MojoFailureException("JUnit Doctor found " + result.findings.size() + " issue(s)");
        }
    }

    private Result scan() throws Exception {
        var config = new PMDConfiguration();
        config.setIgnoreIncrementalAnalysis(true);
        config.setThreads(1);
        config.setSourceEncoding(sourceEncoding());
        var classpath = new ArrayList<String>();
        classpath.add(Path.of(System.getProperty("java.home"), "lib", "jrt-fs.jar").toString());
        project.getTestClasspathElements().stream().filter(p -> Files.exists(Path.of(p))).forEach(classpath::add);
        config.setAuxClasspath(String.join(File.pathSeparator, classpath));
        var policy = EnginePolicy.resolve(project, session, engines);
        try (var analysis = PmdAnalysis.create(config)) {
            var loader = analysis.newRuleSetLoader().loadResourcesWith(getClass().getClassLoader());
            analysis.addRuleSet(loader.loadFromResource("junit-doctor.xml"));
            if (!"not-applicable".equals(policy.status())) {
                analysis.addRuleSet(loader.loadFromResource("junit-doctor-engine.xml"));
            }
            Set<Path> selected = new HashSet<>();
            if (selectedFiles != null) {
                for (String name : Files.readString(selectedFiles.toPath()).split("\u0000")) {
                    if (!name.isEmpty() && Files.isRegularFile(Path.of(name))) selected.add(Path.of(name).toRealPath());
                }
            }
            for (String root : project.getTestCompileSourceRoots()) {
                Path dir = Path.of(root);
                if (!Files.isDirectory(dir)) continue;
                if (selectedFiles == null) {
                    analysis.files().addDirectory(dir);
                } else {
                    Path absolute = dir.toRealPath();
                    for (Path file : selected) {
                        if (file.startsWith(absolute)) analysis.files().addFile(file);
                    }
                }
            }
            int files = analysis.files().getCollectedFiles().size();
            var report = analysis.performAnalysisAndCollectReport();
            if (!report.getProcessingErrors().isEmpty()) {
                var error = report.getProcessingErrors().get(0);
                throw new IOException(error.getFileId() + ": " + error.getMsg(), error.getError());
            }
            if (!report.getConfigurationErrors().isEmpty() || analysis.getReporter().numErrors() > 0) {
                throw new IOException("PMD reported an analysis or configuration error");
            }
            var findings = report.getViolations().stream().map(this::finding)
                    .sorted(Comparator.comparing(Finding::file).thenComparingInt(Finding::line)
                            .thenComparingInt(Finding::column).thenComparing(Finding::rule)).toList();
            if ("skipped".equals(policy.status()) && files > 0) {
                if (findings.stream().noneMatch(f -> f.rule.equals("JUnit4TestOnJupiter"))) {
                    policy = new EnginePolicy("not-applicable", "No JUnit 4-only test annotations found in scanned files");
                } else {
                    findings = findings.stream().filter(f -> !f.rule.equals("JUnit4TestOnJupiter")).toList();
                }
            }
            return new Result(1, project.getGroupId() + ":" + project.getArtifactId(), files, policy,
                    findings, selectedFiles == null ? "full" : "files");
        }
    }

    private Finding finding(RuleViolation v) {
        var base = project.getBasedir().toPath().toAbsolutePath().normalize();
        var file = Path.of(v.getFileId().getAbsolutePath()).toAbsolutePath().normalize();
        return new Finding(v.getRule().getName(), base.relativize(file).toString().replace(File.separatorChar, '/'),
                v.getBeginLine(), v.getBeginColumn(), v.getEndLine(), v.getEndColumn(), v.getDescription());
    }

    private Charset sourceEncoding() {
        return Charset.forName(project.getProperties().getProperty("project.build.sourceEncoding", "UTF-8"));
    }

    private Map<String, Map<Integer, String>> sourceLines(List<Finding> findings) {
        var excerpts = new HashMap<String, Map<Integer, String>>();
        var byFile = findings.stream().collect(Collectors.groupingBy(Finding::file));
        for (var entry : byFile.entrySet()) {
            List<String> lines;
            try {
                lines = Files.readAllLines(project.getBasedir().toPath().resolve(entry.getKey()), sourceEncoding());
            } catch (IOException e) {
                getLog().debug("Source preview unavailable for " + entry.getKey(), e);
                continue;
            }
            var selected = new HashMap<Integer, String>();
            for (var site : entry.getValue()) {
                int firstLine = site.rule.equals("JUnitJupiterTestNoPrivateModifier") ? Math.max(1, site.line - 2) : site.line;
                for (int line = firstLine; line <= site.endLine && line <= lines.size(); line++) {
                    selected.put(line, lines.get(line - 1));
                }
            }
            excerpts.put(entry.getKey(), selected);
        }
        return excerpts;
    }

    private Path outputPath() {
        var path = reportFile.toPath().toAbsolutePath();
        return selectedFiles == null ? path : path.resolveSibling("junit-doctor-files.json");
    }

    private void save(Result result) throws IOException {
        var path = outputPath();
        Files.createDirectories(path.getParent());
        var temp = Files.createTempFile(path.getParent(), "junit-doctor-", ".tmp");
        try {
            var json = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
            Files.writeString(temp, json.toJson(result) + "\n");
            try {
                Files.move(temp, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(temp, path, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
