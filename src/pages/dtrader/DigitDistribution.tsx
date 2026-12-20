import { CSSProperties } from 'react';
import { calculateDigitDistribution, DIGIT_WINDOW_SIZE, getLastDigit, PricePoint } from './market-data';

type DigitDistributionProps = {
    contractFamily: string;
    points: PricePoint[];
    pipSize?: number;
    selectedPrediction?: string;
    onPredictionSelect?: (digit: string) => void;
};

const RING_CIRCUMFERENCE = 2 * Math.PI * 43;

type DigitRank = 'most' | 'second-most' | 'least' | 'second-least';

const DigitDistribution = ({ contractFamily, points, pipSize, selectedPrediction = '', onPredictionSelect }: DigitDistributionProps) => {
    const distribution = calculateDigitDistribution(points, pipSize);
    const supportsPrediction = contractFamily === 'Over / Under' || contractFamily === 'Matches / Differs';
    const latestPoint = points[points.length - 1];
    const latestDigit = latestPoint && typeof pipSize === 'number'
        ? getLastDigit(latestPoint.quote, pipSize)
        : undefined;
    const rankedRows = [...distribution].sort((left, right) => right.count - left.count || left.digit - right.digit);
    const rankByDigit = new Map<number, DigitRank>();

    if (points.length) {
        rankByDigit.set(rankedRows[0].digit, 'most');
        rankByDigit.set(rankedRows[1].digit, 'second-most');
        rankByDigit.set(rankedRows[rankedRows.length - 2].digit, 'second-least');
        rankByDigit.set(rankedRows[rankedRows.length - 1].digit, 'least');
    }

    const sampleLabel = points.length >= DIGIT_WINDOW_SIZE
        ? `Past ${DIGIT_WINDOW_SIZE.toLocaleString()} ticks`
        : `${points.length} of ${DIGIT_WINDOW_SIZE.toLocaleString()} ticks loaded`;

    return (
        <section className='dtrader-digit-preview' aria-label={`${contractFamily} digit distribution`}>
            <div className='dtrader-digit-preview__head'>
                <div>
                    <strong>Observed last digits</strong>
                    <span>{points.length ? sampleLabel : 'Waiting for live ticks'}</span>
                </div>
                <span className='dtrader-digit-preview__family'>{contractFamily}</span>
            </div>

            {!points.length ? (
                <div className='dtrader-digit-preview__empty'>Waiting for live prices from the selected market.</div>
            ) : typeof pipSize !== 'number' ? (
                <div className='dtrader-digit-preview__empty'>Waiting for market precision before calculating digits.</div>
            ) : (
                <>
                    <div className='dtrader-digit-preview__legend' aria-label='Ring colors by observed frequency'>
                        <span><i className='is-most' />Most</span>
                        <span><i className='is-second-most' />Second most</span>
                        <span><i className='is-least' />Least</span>
                        <span><i className='is-second-least' />Second least</span>
                    </div>
                    <ol className='dtrader-digit-preview__list' aria-label='Digits zero through nine, ordered numerically'>
                        {distribution.map(row => {
                            const isLatest = row.digit === latestDigit;
                            const rank = rankByDigit.get(row.digit);
                            const strokeOffset = RING_CIRCUMFERENCE * (1 - row.percentage / 100);
                            const style = { '--digit-ring-offset': strokeOffset } as CSSProperties;

                            return (
                                <li key={row.digit} className={`dtrader-digit-preview__item${isLatest ? ' is-latest' : ''}`} aria-current={isLatest ? 'true' : undefined}>
                                    {isLatest && <span className='dtrader-digit-preview__pointer' aria-hidden='true' />}
                                    <div className={`dtrader-digit-preview__circle${rank ? ` rank-${rank}` : ''}`} style={style} role='img' aria-label={`Digit ${row.digit}: ${row.percentage.toFixed(1)} percent, ${row.count} ticks${isLatest ? ', current price last digit' : ''}`}>
                                        <svg className='dtrader-digit-preview__ring' viewBox='0 0 100 100' aria-hidden='true'>
                                            <circle className='dtrader-digit-preview__ring-track' cx='50' cy='50' r='43' />
                                            <circle className='dtrader-digit-preview__ring-value' cx='50' cy='50' r='43' strokeDasharray={RING_CIRCUMFERENCE} strokeDashoffset={strokeOffset} />
                                        </svg>
                                        <span className='dtrader-digit-preview__digit'>{row.digit}</span>
                                        <span className='dtrader-digit-preview__percentage'>{row.percentage.toFixed(1)}%</span>
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                </>
            )}

            {supportsPrediction ? (
                <section className='dtrader-prediction-picker' aria-label='Prediction digit selection'>
                    <div className='dtrader-prediction-picker__heading'>
                        <strong>Prediction digit</strong>
                        <span>Choose a contract digit · the order ticket will be prefilled</span>
                    </div>
                    <div className='dtrader-prediction-picker__digits' role='group' aria-label='Choose prediction digit from zero to nine'>
                        {Array.from({ length: 10 }, (_, digit) => {
                            const value = String(digit);
                            const selected = selectedPrediction === value;
                            return (
                                <button
                                    key={digit}
                                    type='button'
                                    className={selected ? 'is-selected' : ''}
                                    aria-pressed={selected}
                                    onClick={() => onPredictionSelect?.(value)}
                                >{digit}</button>
                            );
                        })}
                    </div>
                    <p role='status'>{selectedPrediction !== '' ? `Digit ${selectedPrediction} selected; the preview ticket is prefilled. Trade execution remains disabled.` : 'Select a digit to prefill the preview ticket. This selection is not a forecast or trade signal.'}</p>
                </section>
            ) : (
                <p className='dtrader-digit-preview__note'>All digits from 0 to 9 are included. Percentages use the loaded tick window and market-reported precision{typeof pipSize === 'number' ? ` (pip size ${pipSize})` : ''}. This summarizes observed ticks; it is not a forecast or trade signal.</p>
            )}
        </section>
    );
};

export default DigitDistribution;
