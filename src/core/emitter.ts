export interface Emitter<E> {
  on<K extends keyof E>(name: K, f: (v: E[K]) => void): void;
  /** An event whose value is `void` is emitted with the name alone. */
  emit<K extends keyof E>(name: K, ...v: E[K] extends void ? [] : [v: E[K]]): void;
}

export function createEmitter<E>(): Emitter<E> {
  const listeners: { [K in keyof E]?: ((v: never) => void)[] } = {};
  return {
    on(name, f) { (listeners[name] ??= []).push(f); },
    /* A listener that throws stops neither the others nor the caller; its error is left for the page to see, unhandled. */
    emit(name: keyof E, v?: unknown) { (listeners[name] || []).forEach(f => { try { f(v as never); } catch (e) { Promise.reject(e); } }); },
  };
}
