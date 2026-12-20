import { aggregateCandles, Candle, PricePoint, TickReferenceBand } from './market-data';

export type ChartType = 'area' | 'candles' | 'hollow' | 'ohlc';

type CandlestickChartProps = {
    points: PricePoint[];
    intervalCandles?: Candle[];
    chartType?: ChartType;
    intervalSeconds?: number;
    intervalLabel?: string;
    referenceBand?: TickReferenceBand;
    barrierLevel?: number;
    barrierLevel2?: number;
    barrierLabel?: string;
};

const WIDTH = 800;
const HEIGHT = 300;
const PADDING = 20;
const MAX_AREA_POINTS = 160;

const formatClock = (epoch: number | undefined, intervalSeconds: number) => {
    if (typeof epoch !== 'number') return '—';
    const date = new Date(epoch * 1000);
    if (intervalSeconds >= 86_400) return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    if (intervalSeconds >= 3_600) return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

const formatPrice = (value: number) =>
    Number.isFinite(value)
        ? value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 5 })
        : '—';

const CandlestickChart = ({
    points,
    intervalCandles,
    chartType = 'area',
    intervalSeconds = 60,
    intervalLabel = '1 minute',
    referenceBand,
    barrierLevel,
    barrierLevel2,
    barrierLabel = 'Preview reference',
}: CandlestickChartProps) => {
    const candles = intervalCandles === undefined
        ? aggregateCandles(points, intervalSeconds, chartType === 'area' ? MAX_AREA_POINTS : 80)
        : intervalCandles.slice(-400);
    const areaPoints: PricePoint[] = candles.map(candle => ({ epoch: candle.epoch, quote: candle.close }));
    const visibleValues = chartType === 'area'
        ? areaPoints.map(point => point.quote)
        : candles.flatMap(candle => [candle.low, candle.high]);
    if (referenceBand) visibleValues.push(referenceBand.lower, referenceBand.upper, referenceBand.center);
    if (typeof barrierLevel === 'number' && Number.isFinite(barrierLevel)) visibleValues.push(barrierLevel);
    if (typeof barrierLevel2 === 'number' && Number.isFinite(barrierLevel2)) visibleValues.push(barrierLevel2);

    const hasData = candles.length > 0;
    const rawMin = visibleValues.length ? Math.min(...visibleValues) : 0;
    const rawMax = visibleValues.length ? Math.max(...visibleValues) : 1;
    const rawRange = rawMax - rawMin;
    const rangePadding = visibleValues.length
        ? (rawRange ? rawRange * 0.08 : Math.max(Math.abs(rawMax) * 0.0002, 0.0001))
        : 0;
    const min = rawMin - rangePadding;
    const max = rawMax + rangePadding;
    const range = max - min || 1;
    const plotLeft = PADDING;
    const plotTop = PADDING;
    const plotBottom = HEIGHT - PADDING;
    const plotRight = referenceBand ? WIDTH * 0.62 : WIDTH - PADDING;
    const plotWidth = plotRight - plotLeft;
    const priceToY = (price: number) => plotBottom - ((price - min) / range) * (plotBottom - plotTop);
    const xForIndex = (index: number, count: number) => plotLeft + ((index + 0.5) / Math.max(count, 1)) * plotWidth;

    const areaPath = areaPoints.map((point, index) => {
        const command = index === 0 ? 'M' : 'L';
        return `${command} ${xForIndex(index, areaPoints.length)} ${priceToY(point.quote)}`;
    }).join(' ');
    const candleSpace = plotWidth / Math.max(candles.length, 1);
    const bodyWidth = Math.max(1.8, Math.min(11, candleSpace * 0.62));
    const lastEpoch = candles[candles.length - 1]?.epoch;
    const firstEpoch = candles[0]?.epoch;
    const centerY = referenceBand ? priceToY(referenceBand.center) : 0;
    const bandUpperY = referenceBand ? priceToY(referenceBand.upper) : 0;
    const bandLowerY = referenceBand ? priceToY(referenceBand.lower) : 0;
    const axisValues = [0.25, 0.5, 0.75].map(position => max - range * position);
    const hasBarrierLevel = typeof barrierLevel === 'number' && Number.isFinite(barrierLevel);
    const hasBarrierLevel2 = typeof barrierLevel2 === 'number' && Number.isFinite(barrierLevel2);

    return (
        <div
            className={`dtrader-chart dtrader-market-chart is-${chartType}`}
            data-chart-type={chartType}
            data-interval-seconds={intervalSeconds}
            role='img'
            aria-label={hasData
                ? `${chartType} live market chart, ${intervalLabel}, ${chartType === 'area' ? areaPoints.length : candles.length} interval-based observations${referenceBand ? ', with an illustrative one-sigma market reference band' : ''}${hasBarrierLevel ? `, with ${barrierLabel.toLowerCase()}` : ''}`
                : `Waiting for ${intervalCandles === undefined ? 'live market ticks' : 'Deriv candle history'} to build the ${chartType} chart at ${intervalLabel} intervals`}
        >
            {hasData ? (
                <svg className='dtrader-chart__svg' viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio='none' aria-hidden='true'>
                    <defs>
                        <linearGradient id='dtrader-area-line-gradient' x1='0' y1='0' x2='1' y2='0' gradientUnits='objectBoundingBox'>
                            <stop className='dtrader-area-series__gradient-start' offset='0%' />
                            <stop className='dtrader-area-series__gradient-end' offset='100%' />
                        </linearGradient>
                    </defs>
                    {[0.25, 0.5, 0.75].map(position => (
                        <line key={position} x1={plotLeft} x2={WIDTH - PADDING} y1={HEIGHT * position} y2={HEIGHT * position} className='dtrader-chart__grid' />
                    ))}
                    {axisValues.map((value, index) => (
                        <text key={index} x={WIDTH - PADDING} y={HEIGHT * (0.25 + index * 0.25) - 5} className='dtrader-chart__y-label' textAnchor='end'>{formatPrice(value)}</text>
                    ))}

                    {referenceBand && (
                        <g className='dtrader-reference-band'>
                            <rect
                                x={plotRight}
                                y={Math.min(bandUpperY, bandLowerY)}
                                width={WIDTH - PADDING - plotRight}
                                height={Math.abs(bandLowerY - bandUpperY)}
                                className='dtrader-reference-band__area'
                            />
                            <line x1={plotRight} x2={WIDTH - PADDING} y1={bandUpperY} y2={bandUpperY} className='dtrader-reference-band__edge' />
                            <line x1={plotRight} x2={WIDTH - PADDING} y1={bandLowerY} y2={bandLowerY} className='dtrader-reference-band__edge' />
                            <line x1={plotRight} x2={WIDTH - PADDING} y1={centerY} y2={centerY} className='dtrader-reference-band__center' />
                            <circle cx={plotRight} cy={centerY} r='5' className='dtrader-reference-band__marker' />
                            <text x={WIDTH - PADDING - 6} y={Math.max(PADDING + 12, bandUpperY - 7)} className='dtrader-reference-band__label' textAnchor='end'>+{formatPrice(referenceBand.delta)}</text>
                            <text x={WIDTH - PADDING - 6} y={Math.min(HEIGHT - PADDING, bandLowerY + 15)} className='dtrader-reference-band__label' textAnchor='end'>−{formatPrice(referenceBand.delta)}</text>
                            <rect x={WIDTH - PADDING - 90} y={centerY - 13} width='90' height='26' rx='5' className='dtrader-reference-band__price-pill' />
                            <text x={WIDTH - PADDING - 45} y={centerY + 5} className='dtrader-reference-band__price' textAnchor='middle'>{formatPrice(referenceBand.center)}</text>
                        </g>
                    )}

                    {hasBarrierLevel && (
                        <g className='dtrader-barrier-reference'>
                            <line x1={plotLeft} x2={WIDTH - PADDING} y1={priceToY(barrierLevel)} y2={priceToY(barrierLevel)} className='dtrader-barrier-reference__line' />
                            <rect x={WIDTH - PADDING - 122} y={priceToY(barrierLevel) - 12} width='122' height='24' rx='5' className='dtrader-barrier-reference__pill' />
                            <text x={WIDTH - PADDING - 61} y={priceToY(barrierLevel) + 4} className='dtrader-barrier-reference__label' textAnchor='middle'>{barrierLabel}: {formatPrice(barrierLevel)}</text>
                        </g>
                    )}

                    {hasBarrierLevel2 && (
                        <g className='dtrader-barrier-reference'>
                            <line x1={plotLeft} x2={WIDTH - PADDING} y1={priceToY(barrierLevel2)} y2={priceToY(barrierLevel2)} className='dtrader-barrier-reference__line' />
                            <rect x={WIDTH - PADDING - 122} y={priceToY(barrierLevel2) - 12} width='122' height='24' rx='5' className='dtrader-barrier-reference__pill' />
                            <text x={WIDTH - PADDING - 61} y={priceToY(barrierLevel2) + 4} className='dtrader-barrier-reference__label' textAnchor='middle'>Second: {formatPrice(barrierLevel2)}</text>
                        </g>
                    )}

                    {chartType === 'area' && areaPoints.length > 0 && (
                        <g className='dtrader-area-series'>
                            <path d={areaPath} className='dtrader-area-series__line' />
                            {areaPoints.length === 1 && <circle cx={xForIndex(0, 1)} cy={priceToY(areaPoints[0].quote)} r='2.5' className='dtrader-area-series__last-point' />}
                        </g>
                    )}

                    {chartType === 'candles' && candles.map((candle: Candle, index) => {
                        const x = xForIndex(index, candles.length);
                        const openY = priceToY(candle.open);
                        const closeY = priceToY(candle.close);
                        const bodyHeight = Math.max(2, Math.abs(closeY - openY));
                        const isUp = candle.close >= candle.open;
                        return (
                            <g key={`${candle.epoch}-${index}`} className={`dtrader-candle ${isUp ? 'is-up' : 'is-down'}${index === candles.length - 1 ? ' is-current' : ''}`}>
                                <line className='dtrader-candle__wick' x1={x} x2={x} y1={priceToY(candle.high)} y2={priceToY(candle.low)} />
                                <rect className='dtrader-candle__body' x={x - bodyWidth / 2} y={Math.min(openY, closeY)} width={bodyWidth} height={bodyHeight} rx='1.2' />
                            </g>
                        );
                    })}

                    {chartType === 'hollow' && candles.map((candle: Candle, index) => {
                        const x = xForIndex(index, candles.length);
                        const openY = priceToY(candle.open);
                        const closeY = priceToY(candle.close);
                        const bodyHeight = Math.max(2, Math.abs(closeY - openY));
                        const isUp = candle.close >= candle.open;
                        return (
                            <g key={`${candle.epoch}-${index}`} className={`dtrader-candle ${isUp ? 'is-up' : 'is-down'}${index === candles.length - 1 ? ' is-current' : ''}`}>
                                <line className='dtrader-candle__wick' x1={x} x2={x} y1={priceToY(candle.high)} y2={priceToY(candle.low)} />
                                <rect className={`dtrader-candle__body${isUp ? ' is-hollow' : ''}`} x={x - bodyWidth / 2} y={Math.min(openY, closeY)} width={bodyWidth} height={bodyHeight} rx='1.2' />
                            </g>
                        );
                    })}

                    {chartType === 'ohlc' && candles.map((candle: Candle, index) => {
                        const x = xForIndex(index, candles.length);
                        const isUp = candle.close >= candle.open;
                        return (
                            <g key={`${candle.epoch}-${index}`} className={`dtrader-ohlc ${isUp ? 'is-up' : 'is-down'}`}>
                                <line className='dtrader-ohlc__stem' x1={x} x2={x} y1={priceToY(candle.high)} y2={priceToY(candle.low)} />
                                <line className='dtrader-ohlc__open' x1={x - bodyWidth * 0.7} x2={x} y1={priceToY(candle.open)} y2={priceToY(candle.open)} />
                                <line className='dtrader-ohlc__close' x1={x} x2={x + bodyWidth * 0.7} y1={priceToY(candle.close)} y2={priceToY(candle.close)} />
                            </g>
                        );
                    })}
                </svg>
            ) : (
                <div className='dtrader-chart__empty'>
                    <span className='dtrader-chart__empty-mark' aria-hidden='true'>⌁</span>
                    <strong>{intervalCandles === undefined ? 'Waiting for live ticks' : 'Loading Deriv candle history'}</strong>
                    <span>{intervalCandles === undefined ? 'The selected chart will use quotes returned by Deriv’s public market feed.' : `Waiting for interval-accurate ${intervalLabel} bars from Deriv.`}</span>
                </div>
            )}
            <div className='dtrader-chart__axis'>
                <span>{formatClock(firstEpoch, intervalSeconds)}</span>
                <span>{formatClock(lastEpoch, intervalSeconds)}</span>
            </div>
        </div>
    );
};

export default CandlestickChart;
