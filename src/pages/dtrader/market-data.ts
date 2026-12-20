export type MarketSymbol = {
    symbol: string;
    displayName: string;
    market?: string;
    submarket?: string;
    pipSize?: number;
};

export type PricePoint = {
    epoch: number;
    quote: number;
};

export type Candle = {
    epoch: number;
    open: number;
    high: number;
    low: number;
    close: number;
};

export const DIGIT_WINDOW_SIZE = 1000;

type UnknownRecord = Record<string, unknown>;

const asRecord = (value: unknown): UnknownRecord | undefined =>
    typeof value === 'object' && value !== null ? (value as UnknownRecord) : undefined;

export const normalizeActiveSymbols = (payload: unknown): MarketSymbol[] => {
    const response = asRecord(payload);
    const values = response?.active_symbols;
    if (!Array.isArray(values)) return [];

    const seen = new Set<string>();
    return values.reduce<MarketSymbol[]>((symbols, value) => {
        const entry = asRecord(value);
        const symbol = typeof entry?.symbol === 'string'
            ? entry.symbol
            : typeof entry?.underlying_symbol === 'string' ? entry.underlying_symbol : '';
        const displayName = typeof entry?.display_name === 'string'
            ? entry.display_name
            : typeof entry?.underlying_symbol_name === 'string' ? entry.underlying_symbol_name : symbol;
        const pipSize = Number(entry?.pip_size);
        if (!symbol || seen.has(symbol)) return symbols;
        seen.add(symbol);
        symbols.push({
            symbol,
            displayName,
            market: typeof entry.market === 'string' ? entry.market : undefined,
            submarket: typeof entry.submarket === 'string' ? entry.submarket : undefined,
            ...(Number.isFinite(pipSize) && pipSize > 0 ? { pipSize } : {}),
        });
        return symbols;
    }, []);
};

export const normalizeContractTypes = (payload: unknown): string[] => {
    const response = asRecord(payload);
    const contractResponse = asRecord(response?.contracts_for) ?? response;
    const entries = contractResponse?.available ?? contractResponse?.contract_types;
    if (!Array.isArray(entries)) return [];

    const types = entries
        .map(entry => {
            if (typeof entry === 'string') return entry;
            const item = asRecord(entry);
            return typeof item?.contract_type === 'string' ? item.contract_type : '';
        })
        .filter(Boolean);
    return [...new Set(types)];
};

export const normalizeHistory = (payload: unknown): PricePoint[] => {
    const response = asRecord(payload);
    const history = asRecord(response?.history);
    const prices = history?.prices;
    const times = history?.times;
    if (!Array.isArray(prices) || !Array.isArray(times)) return [];

    const points: PricePoint[] = [];
    const length = Math.min(prices.length, times.length);
    for (let index = 0; index < length; index += 1) {
        const quote = Number(prices[index]);
        const epoch = Number(times[index]);
        if (Number.isFinite(quote) && Number.isFinite(epoch)) points.push({ epoch, quote });
    }
    return points;
};

export const normalizeCandles = (payload: unknown): Candle[] => {
    const response = asRecord(payload);
    const rawCandles = Array.isArray(response?.candles)
        ? response.candles
        : response?.ohlc ? [response.ohlc] : [];
    const byEpoch = new Map<number, Candle>();
    rawCandles.forEach(value => {
            const candle = asRecord(value);
            const epoch = Number(candle?.epoch);
            const open = Number(candle?.open);
            const high = Number(candle?.high);
            const low = Number(candle?.low);
            const close = Number(candle?.close);
            if (![epoch, open, high, low, close].every(Number.isFinite)) return;
            byEpoch.set(epoch, {
                epoch,
                open,
                high: Math.max(high, open, close),
                low: Math.min(low, open, close),
                close,
            });
        });
    return [...byEpoch.values()].sort((left, right) => left.epoch - right.epoch);
};

export const mergeCandles = (current: Candle[], updates: Candle[], maxCandles = 80): Candle[] => {
    if (!Number.isFinite(maxCandles) || maxCandles < 1) return [];
    const byEpoch = new Map<number, Candle>();
    [...current, ...updates].forEach(candle => {
        if (![candle.epoch, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)) return;
        byEpoch.set(candle.epoch, {
            ...candle,
            high: Math.max(candle.high, candle.open, candle.close),
            low: Math.min(candle.low, candle.open, candle.close),
        });
    });
    return [...byEpoch.values()].sort((left, right) => left.epoch - right.epoch).slice(-Math.floor(maxCandles));
};

export const aggregateCandles = (points: PricePoint[], intervalSeconds = 60, maxCandles = 80): Candle[] => {
    if (!Number.isFinite(intervalSeconds) || intervalSeconds < 0 || !Number.isFinite(maxCandles) || maxCandles <= 0) return [];

    const validPoints = [...points]
        .filter(point => Number.isFinite(point.epoch) && Number.isFinite(point.quote))
        .sort((left, right) => left.epoch - right.epoch);
    if (intervalSeconds === 0) {
        return validPoints.slice(-Math.floor(maxCandles)).map(point => ({
            epoch: point.epoch,
            open: point.quote,
            high: point.quote,
            low: point.quote,
            close: point.quote,
        }));
    }

    const candles = new Map<number, Candle>();
    validPoints.forEach(point => {
            const epoch = Math.floor(point.epoch / intervalSeconds) * intervalSeconds;
            const candle = candles.get(epoch);
            if (candle) {
                candle.high = Math.max(candle.high, point.quote);
                candle.low = Math.min(candle.low, point.quote);
                candle.close = point.quote;
            } else {
                candles.set(epoch, { epoch, open: point.quote, high: point.quote, low: point.quote, close: point.quote });
            }
        });

    return [...candles.values()].slice(-Math.floor(maxCandles));
};

export type TickReferenceBand = {
    center: number;
    lower: number;
    upper: number;
    delta: number;
    sampleSize: number;
};

export type ConsecutiveRangeStats = {
    currentStreak: number;
    completedStreaks: number[];
    range: { lower: number; upper: number };
};

/** Counts contiguous quote runs inside a fixed, clearly illustrative price band. */
export const getConsecutiveRangeStats = (
    points: PricePoint[],
    range: { lower: number; upper: number },
    maxCompletedRuns = 12,
): ConsecutiveRangeStats => {
    if (!Number.isFinite(range.lower) || !Number.isFinite(range.upper) || range.lower > range.upper) {
        return { currentStreak: 0, completedStreaks: [], range };
    }

    const validPoints = points
        .filter(point => Number.isFinite(point.epoch) && Number.isFinite(point.quote))
        .sort((left, right) => left.epoch - right.epoch);
    const runs: { inside: boolean; length: number }[] = [];
    validPoints.forEach(point => {
        const inside = point.quote >= range.lower && point.quote <= range.upper;
        const lastRun = runs[runs.length - 1];
        if (lastRun?.inside === inside) lastRun.length += 1;
        else runs.push({ inside, length: 1 });
    });

    const lastRun = runs[runs.length - 1];
    const currentStreak = lastRun?.inside ? lastRun.length : 0;
    const runLimit = Math.max(0, Math.floor(maxCompletedRuns));
    const completedStreaks = runLimit === 0 ? [] : runs
        .slice(0, currentStreak ? -1 : undefined)
        .filter(run => run.inside)
        .slice(-runLimit)
        .reverse()
        .map(run => run.length);

    return { currentStreak, completedStreaks, range };
};

export const estimateTickReferenceBand = (points: PricePoint[]): TickReferenceBand | undefined => {
    const validPoints = points.filter(point => Number.isFinite(point.epoch) && Number.isFinite(point.quote));
    const moves = validPoints.slice(1).map((point, index) => point.quote - validPoints[index].quote);
    if (moves.length < 2) return undefined;

    const mean = moves.reduce((sum, move) => sum + move, 0) / moves.length;
    const variance = moves.reduce((sum, move) => sum + (move - mean) ** 2, 0) / (moves.length - 1);
    const delta = Math.sqrt(variance);
    const center = validPoints[validPoints.length - 1].quote;
    if (!Number.isFinite(delta) || delta <= 0 || !Number.isFinite(center)) return undefined;

    return { center, lower: center - delta, upper: center + delta, delta, sampleSize: moves.length };
};

export type DigitDistributionRow = {
    digit: number;
    count: number;
    percentage: number;
};

const precisionFromPipSize = (pipSize: number): number | undefined => {
    if (!Number.isFinite(pipSize) || pipSize <= 0) return undefined;
    const [mantissa, exponentText] = pipSize.toString().toLowerCase().split('e');
    const decimalPlaces = (mantissa.split('.')[1] ?? '').length;
    const exponent = exponentText ? Number(exponentText) : 0;
    return Math.max(0, Math.min(12, decimalPlaces - exponent));
};

export const getLastDigit = (quote: number, pipSize?: number): number | undefined => {
    if (!Number.isFinite(quote) || typeof pipSize !== 'number') return undefined;
    const precision = precisionFromPipSize(pipSize);
    if (precision === undefined) return undefined;
    const finalCharacter = quote.toFixed(precision).match(/(\d)$/)?.[1];
    return finalCharacter === undefined ? undefined : Number(finalCharacter);
};

export const calculateDigitDistribution = (points: PricePoint[], pipSize?: number): DigitDistributionRow[] => {
    const counts = Array.from({ length: 10 }, (_, digit) => ({ digit, count: 0, percentage: 0 }));
    if (typeof pipSize !== 'number' || precisionFromPipSize(pipSize) === undefined) return counts;

    points.forEach(point => {
        const digit = getLastDigit(point.quote, pipSize);
        if (digit !== undefined) counts[digit].count += 1;
    });

    const total = counts.reduce((sum, row) => sum + row.count, 0);
    return counts.map(row => ({
        ...row,
        percentage: total ? (row.count / total) * 100 : 0,
    }));
};
