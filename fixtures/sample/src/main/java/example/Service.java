package example;

public final class Service {
    public static void accept() {}

    public static void reject() {
        throw new IllegalArgumentException("invalid");
    }
}
