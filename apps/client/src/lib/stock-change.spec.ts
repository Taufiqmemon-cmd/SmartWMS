import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { publishStockChanged, subscribeStockChanged } from '@/lib/stock-change';

describe('stock-change notification system', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('publishStockChanged', () => {
    it('dispatches window event', () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      publishStockChanged();
      expect(dispatchSpy).toHaveBeenCalledOnce();
      const event = dispatchSpy.mock.calls[0][0];
      expect(event.type).toBe('smartwms:stock-changed');
    });

    it('does nothing on server (no window)', () => {
      vi.stubGlobal('window', undefined);
      expect(() => publishStockChanged()).not.toThrow();
    });
  });

  describe('subscribeStockChanged', () => {
    it('registers and unregisters window event listener', () => {
      const callback = vi.fn();
      const unsubscribe = subscribeStockChanged(callback);
      
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      expect(callback).toHaveBeenCalledOnce();
      
      unsubscribe();
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it('does not trigger on unrelated storage events', () => {
      const callback = vi.fn();
      subscribeStockChanged(callback);
      window.dispatchEvent(new StorageEvent('storage', { key: 'other-key' }));
      expect(callback).not.toHaveBeenCalled();
    });

    it('returns cleanup function that removes all listeners', () => {
      const callback = vi.fn();
      const unsubscribe = subscribeStockChanged(callback);
      expect(typeof unsubscribe).toBe('function');
      unsubscribe();
    });
  });

  describe('cross-tab isolation', () => {
    it('separate subscribe calls have independent cleanup', () => {
      const cb1 = vi.fn();
      const cb2 = vi.fn();
      const unsub1 = subscribeStockChanged(cb1);
      const unsub2 = subscribeStockChanged(cb2);
      
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      expect(cb1).toHaveBeenCalledOnce();
      expect(cb2).toHaveBeenCalledOnce();
      
      unsub1();
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      expect(cb1).toHaveBeenCalledTimes(1);
      expect(cb2).toHaveBeenCalledTimes(2);
      
      unsub2();
    });

    it('receiving event does not republish', () => {
      const callback = vi.fn();
      subscribeStockChanged(callback);
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      
      const publishCalls = dispatchSpy.mock.calls.filter(c => 
        c[0]?.type === 'smartwms:stock-changed'
      );
      expect(publishCalls.length).toBe(1);
    });
  });

  describe('no infinite loop', () => {
    it('multiple rapid events trigger callback', () => {
      const callback = vi.fn();
      subscribeStockChanged(callback);
      
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      
      expect(callback).toHaveBeenCalledTimes(3);
    });

    it('unsubscribed context receives no further events', () => {
      const callback = vi.fn();
      const unsubscribe = subscribeStockChanged(callback);
      unsubscribe();
      
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      window.dispatchEvent(new Event('smartwms:stock-changed'));
      
      expect(callback).not.toHaveBeenCalled();
    });
  });
});