export interface Emitter<E> {
  on<K extends keyof E>(name: K, f: (v: E[K]) => void): void;
  /** An event whose value is `void` is emitted with the name alone. */
  emit<K extends keyof E>(name: K, ...v: E[K] extends void ? [] : [v: E[K]]): void;
}

export function createEmitter<E>(): Emitter<E> {
  const listeners: { [K in keyof E]?: ((v: never) => void)[] } = {};
  return {
    on(name, f) { (listeners[name] ??= []).push(f); },
    emit(name: keyof E, v?: unknown) { (listeners[name] || []).forEach(f => f(v as never)); },
  };
}
