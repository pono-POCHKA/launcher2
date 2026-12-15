package dev.redlauncher.core;

import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

public final class EventBus {
    private final ConcurrentHashMap<Class<?>, CopyOnWriteArrayList<Consumer<Object>>> listeners =
            new ConcurrentHashMap<>();

    public <E> Subscription subscribe(Class<E> eventType, Consumer<? super E> listener) {
        Objects.requireNonNull(eventType, "eventType");
        Objects.requireNonNull(listener, "listener");
        Consumer<Object> typedListener = event -> listener.accept(eventType.cast(event));
        listeners.compute(eventType, (ignored, registered) -> {
            CopyOnWriteArrayList<Consumer<Object>> updated = registered == null
                    ? new CopyOnWriteArrayList<>()
                    : registered;
            updated.add(typedListener);
            return updated;
        });
        return () -> {
            listeners.computeIfPresent(eventType, (ignored, registered) -> {
                registered.remove(typedListener);
                return registered.isEmpty() ? null : registered;
            });
        };
    }

    public void publish(Object event) {
        Objects.requireNonNull(event, "event");
        var registered = listeners.get(event.getClass());
        if (registered == null) {
            return;
        }
        for (Consumer<Object> listener : registered) {
            listener.accept(event);
        }
    }

    @FunctionalInterface
    public interface Subscription extends AutoCloseable {
        @Override
        void close();
    }
}
