import { ACCUMULATOR_GROWTH_RATES, ACCUMULATOR_MAX_TICKS, clampAccumulatorDuration } from './contract-controls';

describe('DTrader Accumulator controls', () => {
    it('offers the documented 1% to 5% growth-rate choices', () => {
        expect(ACCUMULATOR_GROWTH_RATES).toEqual([1, 2, 3, 4, 5]);
    });

    it('caps durations at 230 whole ticks and enforces a minimum of one', () => {
        expect(clampAccumulatorDuration('250')).toBe(String(ACCUMULATOR_MAX_TICKS));
        expect(clampAccumulatorDuration('230')).toBe('230');
        expect(clampAccumulatorDuration('7.9')).toBe('7');
        expect(clampAccumulatorDuration('0')).toBe('1');
        expect(clampAccumulatorDuration('-3')).toBe('1');
    });

    it('preserves an empty input and rejects non-numeric values', () => {
        expect(clampAccumulatorDuration('')).toBe('');
        expect(clampAccumulatorDuration('not-a-number')).toBeNull();
    });
});
