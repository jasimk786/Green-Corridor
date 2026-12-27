import { describe, expect, it } from 'vitest';
import { duration, junctionAt } from './timeline';

describe('Junction demonstration', () => {
  it('holds all three competing approaches on red and blue throughout priority', () => {
    for (let n = 0; n <= duration*10; n++) {
      const { signals, priority } = junctionAt(n/10);
      expect(signals.filter(s => s.lamp === 'green').length).toBeLessThanOrEqual(1);
      expect(signals.every(s => s.blue === priority)).toBe(true);
      if (priority) expect(signals.map(s => s.lamp)).toEqual(['green','red','red','red']);
    }
  });
  it('activates at exactly 100 metres and holds until the rear clears', () => {
    expect(junctionAt(3.99).priority).toBe(false);
    expect(junctionAt(3.99).signals[0].lamp).toBe('red');
    expect(junctionAt(4).distance).toBe(100);
    expect(junctionAt(4).priority).toBe(true);
    expect(junctionAt(4).signals[0].lamp).toBe('green');
    expect(junctionAt(17).priority).toBe(true);
    expect(junctionAt(18).priority).toBe(false);
    expect(junctionAt(18).z + 2.2).toBeLessThan(-7);
  });
  it('clears both cars before reaching the queue and never stops', () => {
    expect(junctionAt(4).carZ).toEqual([11.6, 16.2]);
    expect(junctionAt(5).carZ[0]).toBeLessThan(11.6);
    expect(junctionAt(5).carZ[1]).toBeLessThan(16.2);
    expect(junctionAt(9).carZ[1] + 1.725).toBeLessThan(-7);
    expect(junctionAt(9).distance).toBe(50);
    for (let i=1; i<=duration*10; i++) {
      const { carZ, z } = junctionAt(i/10);
      expect(carZ[1] - carZ[0]).toBeGreaterThan(3.45);
      expect(z - carZ[1]).toBeGreaterThan(2.2 + 1.725);
      expect(junctionAt(i/10).z).toBeLessThan(junctionAt((i-1)/10).z);
    }
  });
});
