import { vi } from 'vitest';

// Mock localStorage
const localStorageMock = {
  store: {} as Record<string, string>,
  getItem(key: string) { return this.store[key] || null; },
  setItem(key: string, value: string) { this.store[key] = value; },
  removeItem(key: string) { delete this.store[key]; },
  clear() { this.store = {}; },
};

Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageMock,
  writable: true,
  configurable: true,
});

// Mock BroadcastChannel
class MockBroadcastChannel {
  static instances: MockBroadcastChannel[] = [];
  name: string;
  onmessage: ((event: MessageEvent) => void) | null = null;
  private listeners: Map<string, Set<EventListenerOrEventListenerObject>> = new Map();

  constructor(name: string) {
    this.name = name;
    MockBroadcastChannel.instances.push(this);
  }

  postMessage(message: unknown): void {
    const event = new MessageEvent('message', { data: message });
    if (this.onmessage) this.onmessage(event);
    const handlers = this.listeners.get('message');
    if (handlers) handlers.forEach((handler) => {
      if (typeof handler === 'function') handler.call(this, event);
      else handler.handleEvent(event);
    });
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.listeners.clear();
  }

  static clearInstances() {
    MockBroadcastChannel.instances = [];
  }
}

Object.defineProperty(globalThis, 'BroadcastChannel', {
  value: MockBroadcastChannel,
  writable: true,
  configurable: true,
});

// Mock window event listeners
const eventListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

const originalAddEventListener = EventTarget.prototype.addEventListener;
const originalRemoveEventListener = EventTarget.prototype.removeEventListener;
const originalDispatchEvent = EventTarget.prototype.dispatchEvent;

EventTarget.prototype.addEventListener = vi.fn(function(type: string, listener: EventListenerOrEventListenerObject) {
  if (!eventListeners.has(type)) eventListeners.set(type, new Set());
  eventListeners.get(type)!.add(listener);
  return originalAddEventListener.call(this, type, listener);
});

EventTarget.prototype.removeEventListener = vi.fn(function(type: string, listener: EventListenerOrEventListenerObject) {
  eventListeners.get(type)?.delete(listener);
  return originalRemoveEventListener.call(this, type, listener);
});

EventTarget.prototype.dispatchEvent = vi.fn(function(event: Event) {
  const handlers = eventListeners.get(event.type);
  if (handlers) handlers.forEach((handler) => {
    if (typeof handler === 'function') handler.call(this, event);
    else handler.handleEvent(event);
  });
  return originalDispatchEvent.call(this, event);
});

// Reset between tests
beforeEach(() => {
  localStorageMock.store = {};
  eventListeners.clear();
  MockBroadcastChannel.clearInstances();
  vi.clearAllMocks();
});