export const ACCUMULATOR_GROWTH_RATES = [1, 2, 3, 4, 5] as const;
export const ACCUMULATOR_MAX_TICKS = 230;

export type DurationUnitValue = 't' | 's' | 'm' | 'h' | 'd';
export type DurationUnitOption = { value: DurationUnitValue; label: string };

const TICKS_ONLY: readonly DurationUnitOption[] = [{ value: 't', label: 'Ticks' }];
const ALL_DURATION_UNITS: readonly DurationUnitOption[] = [
    { value: 't', label: 'Ticks' },
    { value: 's', label: 'Seconds' },
    { value: 'm', label: 'Minutes' },
    { value: 'h', label: 'Hours' },
    { value: 'd', label: 'Days' },
];
const UP_DOWN_DURATION_UNITS: readonly DurationUnitOption[] = [
    { value: 't', label: 'Ticks' },
    { value: 'm', label: 'Minutes' },
    { value: 'h', label: 'Hours' },
    { value: 'd', label: 'Days' },
];

export const getDurationUnitOptions = (contractFamily: string, contractType: string): readonly DurationUnitOption[] => {
    if (['Even / Odd', 'Over / Under', 'Matches / Differs', 'Accumulators'].includes(contractFamily)) return TICKS_ONLY;
    if (
        contractFamily === 'Rise / Fall'
        || contractFamily === 'Multipliers'
        || (contractFamily === 'Stay Between / Goes Outside' && contractType === 'UPORDOWN')
    ) return UP_DOWN_DURATION_UNITS;
    return ALL_DURATION_UNITS;
};

export const clampAccumulatorDuration = (rawValue: string): string | null => {
    if (rawValue === '') return '';
    const value = Number(rawValue);
    if (!Number.isFinite(value)) return null;
    return String(Math.min(ACCUMULATOR_MAX_TICKS, Math.max(1, Math.trunc(value))));
};
