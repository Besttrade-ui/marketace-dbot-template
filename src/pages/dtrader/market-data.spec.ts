import {
    aggregateCandles,
    calculateDigitDistribution,
    estimateTickReferenceBand,
    getConsecutiveRangeStats,
    getLastDigit,
    mergeCandles,
    normalizeCandles,
    normalizeActiveSymbols,
    normalizeContractTypes,
    normalizeHistory,
} from './market-data';
import { getDurationUnitOptions } from './contract-controls';

describe('DTrader market data normalizers', () => {
    it('keeps valid legacy market symbols and removes duplicates or malformed entries', () => {
        expect(normalizeActiveSymbols({
            active_symbols: [
                { symbol: 'R_100', display_name: 'Volatility 100 Index', market: 'synthetic_index' },
                { symbol: 'R_100', display_name: 'Duplicate' },
                { symbol: '', display_name: 'Missing symbol' },
                null,
            ],
        })).toEqual([{ symbol: 'R_100', displayName: 'Volatility 100 Index', market: 'synthetic_index', submarket: undefined }]);
    });

    it('normalizes current Deriv symbol fields and preserves the reported pip size', () => {
        expect(normalizeActiveSymbols({
            active_symbols: [
                {
                    underlying_symbol: 'R_100',
                    underlying_symbol_name: 'Volatility 100 Index',
                    market: 'synthetic_index',
                    submarket: 'random_index',
                    pip_size: 0.01,
                },
            ],
        })).toEqual([{
            symbol: 'R_100',
            displayName: 'Volatility 100 Index',
            market: 'synthetic_index',
            submarket: 'random_index',
            pipSize: 0.01,
        }]);
    });

    it('accepts string and object contract entries without duplicating types', () => {
        expect(normalizeContractTypes({
            contracts_for: {
                available: ['CALL', { contract_type: 'PUT' }, { contract_type: 'CALL' }, {}],
            },
        })).toEqual(['CALL', 'PUT']);
    });

    it('returns only paired finite history points', () => {
        expect(normalizeHistory({ history: { prices: ['10.1', 'bad', 10.3, 99], times: [100, 101, 102] } })).toEqual([
            { quote: 10.1, epoch: 100 },
            { quote: 10.3, epoch: 102 },
        ]);
    });

    it('normalizes candle bounds, deduplicates interval buckets, and keeps valid Deriv bars ordered', () => {
        expect(normalizeCandles({ candles: [
            { epoch: '120', open: '4.2', high: '4.8', low: '4.1', close: '4.6' },
            { epoch: 60, open: 3, high: 4, low: 2.9, close: 3.5 },
            { epoch: 60, open: 3.2, high: 3.1, low: 3.3, close: 3.4 },
            { epoch: 180, open: 'bad', high: 5, low: 4, close: 4.8 },
        ] })).toEqual([
            { epoch: 60, open: 3.2, high: 3.4, low: 3.2, close: 3.4 },
            { epoch: 120, open: 4.2, high: 4.8, low: 4.1, close: 4.6 },
        ]);
    });

    it('normalizes individual OHLC subscription updates', () => {
        expect(normalizeCandles({ ohlc: { epoch: 120, open: '4.2', high: 4.9, low: 4, close: 4.7 } })).toEqual([
            { epoch: 120, open: 4.2, high: 4.9, low: 4, close: 4.7 },
        ]);
    });

    it('replaces the matching live candle instead of drawing duplicate bars', () => {
        expect(mergeCandles(
            [{ epoch: 60, open: 3, high: 3.5, low: 2.9, close: 3.2 }],
            [{ epoch: 60, open: 3, high: 3.8, low: 2.8, close: 3.7 }],
        )).toEqual([{ epoch: 60, open: 3, high: 3.8, low: 2.8, close: 3.7 }]);
    });
});

describe('DTrader contract duration units', () => {
    it.each(['Even / Odd', 'Over / Under', 'Matches / Differs'])('offers ticks only for %s digit contracts', contractFamily => {
        expect(getDurationUnitOptions(contractFamily, 'DIGITMATCH').map(unit => unit.value)).toEqual(['t']);
    });

    it.each([
        ['Rise / Fall', 'CALL'],
        ['Multipliers', 'MULTUP'],
        ['Stay Between / Goes Outside', 'UPORDOWN'],
    ])('offers ticks, minutes, hours, and days for %s / %s', (contractFamily, contractType) => {
        expect(getDurationUnitOptions(contractFamily, contractType).map(unit => unit.value)).toEqual(['t', 'm', 'h', 'd']);
    });

    it('keeps the existing seconds option for other contract families', () => {
        expect(getDurationUnitOptions('Higher / Lower', 'HIGHER').map(unit => unit.value)).toEqual(['t', 's', 'm', 'h', 'd']);
    });
});

describe('DTrader digit preview', () => {
    it('uses market precision to derive the quote last digit, including trailing zeroes', () => {
        expect(getLastDigit(123.4, 0.01)).toBe(0);
        expect(getLastDigit(123.41, 0.01)).toBe(1);
        expect(getLastDigit(12.34567, 0.00001)).toBe(7);
        expect(getLastDigit(123.45)).toBeUndefined();
    });

    it('counts each observed digit and calculates the share from the supplied ticks', () => {
        const rows = calculateDigitDistribution([
            { quote: 10.2, epoch: 1 },
            { quote: 10.4, epoch: 2 },
            { quote: 10.4, epoch: 3 },
            { quote: 10.5, epoch: 4 },
        ], 0.1);

        expect(rows.map(row => row.count)).toEqual([0, 0, 1, 0, 2, 1, 0, 0, 0, 0]);
        expect(rows[2].percentage).toBe(25);
        expect(rows[4].percentage).toBe(50);
        expect(rows[5].percentage).toBe(25);
    });

    it('counts digit zero as an ordinary digit when calculating percentages', () => {
        const rows = calculateDigitDistribution([
            { quote: 10, epoch: 1 },
            { quote: 10.1, epoch: 2 },
        ], 0.1);

        expect(rows[0]).toEqual({ digit: 0, count: 1, percentage: 50 });
        expect(rows[1]).toEqual({ digit: 1, count: 1, percentage: 50 });
        expect(rows.reduce((sum, row) => sum + row.percentage, 0)).toBe(100);
    });
});

describe('DTrader live candle aggregation', () => {
    it('aggregates ticks into ordered one-minute OHLC candles', () => {
        expect(aggregateCandles([
            { quote: 1.2, epoch: 61 },
            { quote: 1.5, epoch: 70 },
            { quote: 1.1, epoch: 119 },
            { quote: 1.8, epoch: 120 },
        ])).toEqual([
            { epoch: 60, open: 1.2, high: 1.5, low: 1.1, close: 1.1 },
            { epoch: 120, open: 1.8, high: 1.8, low: 1.8, close: 1.8 },
        ]);
    });

    it('keeps only the requested number of most recent candle buckets', () => {
        expect(aggregateCandles([
            { quote: 1, epoch: 1 },
            { quote: 2, epoch: 61 },
            { quote: 3, epoch: 121 },
        ], 60, 2).map(candle => candle.epoch)).toEqual([60, 120]);
    });

    it('aggregates interval-specific two-minute OHLC candles with the current close', () => {
        expect(aggregateCandles([
            { quote: 12, epoch: 121 },
            { quote: 14, epoch: 179 },
            { quote: 11, epoch: 240 },
        ], 120)).toEqual([
            { epoch: 120, open: 12, high: 14, low: 12, close: 14 },
            { epoch: 240, open: 11, high: 11, low: 11, close: 11 },
        ]);
    });

    it('keeps each quote as its own observation in Ticks mode even if timestamps match', () => {
        expect(aggregateCandles([
            { quote: 12, epoch: 120 },
            { quote: 13, epoch: 120 },
        ], 0)).toEqual([
            { epoch: 120, open: 12, high: 12, low: 12, close: 12 },
            { epoch: 120, open: 13, high: 13, low: 13, close: 13 },
        ]);
    });
});

describe('DTrader market reference band', () => {
    it('estimates a transparent one-sigma band from observed tick-to-tick moves', () => {
        expect(estimateTickReferenceBand([
            { quote: 10, epoch: 1 },
            { quote: 9, epoch: 2 },
            { quote: 9, epoch: 3 },
            { quote: 10, epoch: 4 },
        ])).toEqual({ center: 10, lower: 9, upper: 11, delta: 1, sampleSize: 3 });
    });

    it('does not estimate a band from too few or flat tick moves', () => {
        expect(estimateTickReferenceBand([{ quote: 10, epoch: 1 }, { quote: 11, epoch: 2 }])).toBeUndefined();
        expect(estimateTickReferenceBand([
            { quote: 10, epoch: 1 },
            { quote: 10, epoch: 2 },
            { quote: 10, epoch: 3 },
        ])).toBeUndefined();
    });
});

describe('Accumulator illustrative range streaks', () => {
    it('counts current consecutive in-range ticks and the recent broken runs', () => {
        expect(getConsecutiveRangeStats([
            { quote: 9, epoch: 1 },
            { quote: 10, epoch: 2 },
            { quote: 11, epoch: 3 },
            { quote: 13, epoch: 4 },
            { quote: 10, epoch: 5 },
            { quote: 10.5, epoch: 6 },
        ], { lower: 10, upper: 11 })).toEqual({
            currentStreak: 2,
            completedStreaks: [2],
            range: { lower: 10, upper: 11 },
        });
    });

    it('reports a zero current streak if the newest quote is outside the band', () => {
        expect(getConsecutiveRangeStats([
            { quote: 10, epoch: 1 },
            { quote: 12, epoch: 2 },
        ], { lower: 9, upper: 11 }).currentStreak).toBe(0);
    });
});
