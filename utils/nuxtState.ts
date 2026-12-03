import { isRef, ref, type Ref } from 'vue'

const fallbackStateStore = new Map<string, Ref<unknown>>()
const stubbedRefCache = new WeakMap<object, Ref<unknown>>()

/**
 * Resolve a reactive Nuxt `useState` ref.
 * When `useState` is absent, shares state via an in-memory map.
 * When a test stubs `useState` with a plain non-reactive `{ value }` object, caches a real Vue `Ref`
 * per stub object identity so test isolation resets (`beforeEach`) stay clean while reactivity works.
 */
export function useSafeState<T>(key: string, init: () => T): Ref<T> {
  if (typeof useState === 'function') {
    const state = useState<T>(key, init)
    if (isRef(state)) {
      return state
    }
    if (state && typeof state === 'object') {
      const existing = stubbedRefCache.get(state)
      if (existing) {
        return existing as Ref<T>
      }
      const initial = 'value' in state ? (state as { value: T }).value : init()
      const wrapped = ref(initial) as Ref<T>
      stubbedRefCache.set(state, wrapped)
      return wrapped
    }
    return ref(init()) as Ref<T>
  }

  const existing = fallbackStateStore.get(key)
  if (existing) {
    return existing as Ref<T>
  }
  const created = ref(init()) as Ref<T>
  fallbackStateStore.set(key, created)
  return created
}
