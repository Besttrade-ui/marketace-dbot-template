import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Candle, DIGIT_WINDOW_SIZE, estimateTickReferenceBand, getConsecutiveRangeStats, mergeCandles, normalizeActiveSymbols, normalizeCandles, normalizeContractTypes, normalizeHistory, PricePoint } from './market-data';
import { ACCUMULATOR_GROWTH_RATES, ACCUMULATOR_MAX_TICKS, clampAccumulatorDuration, getDurationUnitOptions } from './contract-controls';
import DigitDistribution from './DigitDistribution';
import CandlestickChart, { ChartType } from './CandlestickChart';
import './dtrader.scss';

const PUBLIC_MARKET_SOCKET = 'wss://api.derivws.com/trading/v1/options/ws/public';
const CONTRACT_FAMILIES = [
    { label: 'Rise / Fall', types: ['CALL', 'PUT'], outcomes: ['Rise', 'Fall'] },
    { label: 'Higher / Lower', types: ['HIGHER', 'LOWER'], outcomes: ['Higher', 'Lower'] },
    { label: 'Even / Odd', types: ['DIGITEVEN', 'DIGITODD'], outcomes: ['Even', 'Odd'] },
    { label: 'Over / Under', types: ['DIGITOVER', 'DIGITUNDER'], outcomes: ['Over', 'Under'] },
    { label: 'Matches / Differs', types: ['DIGITMATCH', 'DIGITDIFF'], outcomes: ['Matches', 'Differs'] },
    { label: 'Accumulators', types: ['ACCU'], outcomes: ['Accumulator'] },
    { label: 'Touch / No Touch', types: ['ONETOUCH', 'NOTOUCH'], outcomes: ['Touch', 'No Touch'] },
    { label: 'Stay Between / Goes Outside', types: ['RANGE', 'UPORDOWN'], outcomes: ['Stay Between', 'Go Outside'] },
    { label: 'Ends Between / Ends Outside', types: ['EXPIRYRANGE', 'EXPIRYMISS'], outcomes: ['Ends Between', 'Ends Outside'] },
    { label: 'Turbos', types: ['TURBOSLONG', 'TURBOSSHORT'], outcomes: ['Long', 'Short'] },
    { label: 'Multipliers', types: ['MULTUP', 'MULTDOWN'], outcomes: ['Up', 'Down'] },
] as const;

const CHART_TYPES: { value: ChartType; label: string; icon: string }[] = [
    { value: 'area', label: 'Area', icon: '📈' },
    { value: 'candles', label: 'Candles', icon: '📊' },
    { value: 'hollow', label: 'Hollow', icon: '◻️' },
    { value: 'ohlc', label: 'OHLC', icon: '↕️' },
];

const CHART_INTERVALS = [
    { seconds: 0, label: 'Ticks', shortLabel: 'Ticks' },
    { seconds: 60, label: '1 minute', shortLabel: '1m' },
    { seconds: 120, label: '2 minutes', shortLabel: '2m' },
    { seconds: 180, label: '3 minutes', shortLabel: '3m' },
    { seconds: 300, label: '5 minutes', shortLabel: '5m' },
    { seconds: 600, label: '10 minutes', shortLabel: '10m' },
    { seconds: 900, label: '15 minutes', shortLabel: '15m' },
    { seconds: 1800, label: '30 minutes', shortLabel: '30m' },
    { seconds: 3600, label: '1 hour', shortLabel: '1h' },
    { seconds: 7200, label: '2 hours', shortLabel: '2h' },
    { seconds: 14400, label: '4 hours', shortLabel: '4h' },
    { seconds: 28800, label: '8 hours', shortLabel: '8h' },
    { seconds: 86400, label: '1 day', shortLabel: '1d' },
] as const;

type FeedStatus = 'connecting' | 'live' | 'offline';
type AccountTab = 'positions' | 'history' | null;
type MessageRecord = Record<string, any>;

const formatPrice = (value?: number) =>
    typeof value === 'number' && Number.isFinite(value)
        ? value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 5 })
        : '—';

const formatTickTime = (epoch: number) =>
    new Date(epoch * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const DigitFamilyIcon = ({ family }: { family: string }) => {
    if (family === 'Even / Odd') {
        return (
            <span className='dtrader-digit-family-icons' aria-hidden='true'>
                <svg className='is-even-icon' viewBox='0 0 24 24'><rect x='3' y='3' width='7' height='7' rx='1' /><rect x='14' y='3' width='7' height='7' rx='1' /><rect x='3' y='14' width='7' height='7' rx='1' /><rect x='14' y='14' width='7' height='7' rx='1' /></svg>
                <svg className='is-odd-icon' viewBox='0 0 24 24'><path d='m12 3-4 7h8l-4-7ZM6 13l-4 7h8l-4-7Zm12 0-4 7h8l-4-7Z' /></svg>
            </span>
        );
    }
    if (family === 'Over / Under') {
        return <svg className='dtrader-digit-family-icon is-line-icon' viewBox='0 0 24 24' aria-hidden='true'><path d='M7 19V5m0 0L3 9m4-4 4 4m6 6v4m0 0-4-4m4 4 4-4' /></svg>;
    }
    return <span className='dtrader-digit-family-icon dtrader-digit-family-icon--match' aria-hidden='true'>=≠</span>;
};

const DigitOutcomeIcon = ({ label }: { label: string }) => {
    const normalized = label.toLowerCase();
    if (normalized === 'even') return <svg className='is-even-icon' viewBox='0 0 24 24' aria-hidden='true'><rect x='3' y='3' width='7' height='7' rx='1' /><rect x='14' y='3' width='7' height='7' rx='1' /><rect x='3' y='14' width='7' height='7' rx='1' /><rect x='14' y='14' width='7' height='7' rx='1' /></svg>;
    if (normalized === 'odd') return <svg className='is-odd-icon' viewBox='0 0 24 24' aria-hidden='true'><path d='m12 2-4 7h8l-4-7ZM6 12l-4 7h8l-4-7Zm12 0-4 7h8l-4-7Z' /></svg>;
    if (['over', 'higher', 'rise', 'up'].includes(normalized)) return <svg className='is-line-icon' viewBox='0 0 24 24' aria-hidden='true'><path d='M12 20V4m0 0-6 6m6-6 6 6' /></svg>;
    if (['under', 'lower', 'fall', 'down'].includes(normalized)) return <svg className='is-line-icon' viewBox='0 0 24 24' aria-hidden='true'><path d='M12 4v16m0 0 6-6m-6 6-6-6' /></svg>;
    if (normalized === 'matches') return <svg className='is-line-icon' viewBox='0 0 24 24' aria-hidden='true'><path d='M5 8h14M5 16h14' /></svg>;
    if (normalized === 'differs') return <svg className='is-line-icon' viewBox='0 0 24 24' aria-hidden='true'><path d='m6 6 12 12M18 6 6 18' /></svg>;
    return null;
};

const DTraderPage = () => {
    const [markets, setMarkets] = useState<ReturnType<typeof normalizeActiveSymbols>>([]);
    const [selectedSymbol, setSelectedSymbol] = useState('R_100');
    const [points, setPoints] = useState<PricePoint[]>([]);
    const [intervalCandles, setIntervalCandles] = useState<Candle[]>([]);
    const [contractTypes, setContractTypes] = useState<string[]>([]);
    const [contractsLoaded, setContractsLoaded] = useState(false);
    const [feedStatus, setFeedStatus] = useState<FeedStatus>('connecting');
    const [feedMessage, setFeedMessage] = useState('Connecting to Deriv public market data…');
    const [feedError, setFeedError] = useState('');
    const [reconnectKey, setReconnectKey] = useState(0);
    const [contractFamily, setContractFamily] = useState('Rise / Fall');
    const [chartType, setChartType] = useState<ChartType>('area');
    const [chartInterval, setChartInterval] = useState<number>(60);
    const [chartChooserOpen, setChartChooserOpen] = useState(false);
    const [accumulatorStatsOpen, setAccumulatorStatsOpen] = useState(false);
    const [growthRate, setGrowthRate] = useState<number>(3);
    const [growthMenuOpen, setGrowthMenuOpen] = useState(false);
    const [proposalData, setProposalData] = useState<MessageRecord | null>(null);
    const [proposalError, setProposalError] = useState('');
    const [proposalLoading, setProposalLoading] = useState(false);
    const [proposalContractType, setProposalContractType] = useState('ONETOUCH');
    const [chartSize, setChartSize] = useState<'normal' | 'minimized' | 'maximized'>('normal');
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [historyExhausted, setHistoryExhausted] = useState(false);
    const [stake, setStake] = useState('10');
    const [duration, setDuration] = useState('5');
    const [durationUnit, setDurationUnit] = useState('t');
    const [barrier, setBarrier] = useState('');
    const [barrier2, setBarrier2] = useState('');
    const [predictionThreshold, setPredictionThreshold] = useState('');
    const [activeAccountTab, setActiveAccountTab] = useState<AccountTab>(null);

    useEffect(() => {
        const allowedUnits = getDurationUnitOptions(contractFamily, proposalContractType);
        if (!allowedUnits.some(unit => unit.value === durationUnit)) setDurationUnit(allowedUnits[0].value);
    }, [contractFamily, durationUnit, proposalContractType]);

    const socketRef = useRef<WebSocket | null>(null);
    const currentSymbolRef = useRef(selectedSymbol);
    const requestIdRef = useRef(10);
    const tickSubscriptionRef = useRef<string | null>(null);
    const candleSubscriptionRef = useRef<string | null>(null);
    const candleRequestRef = useRef<{ symbol: string; interval: number; reqId: number } | null>(null);
    const olderCandleRequestsRef = useRef(new Map<number, { symbol: string; interval: number }>());
    const proposalSubscriptionRef = useRef<string | null>(null);
    const proposalReqIdRef = useRef<number | null>(null);

    useEffect(() => {
        const previousTitle = document.title;
        document.title = 'DTrader Preview | Marketace';
        return () => {
            document.title = previousTitle;
        };
    }, []);

    useEffect(() => {
        if (!accumulatorStatsOpen) return;
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setAccumulatorStatsOpen(false);
        };
        window.addEventListener('keydown', handleEscape);
        return () => window.removeEventListener('keydown', handleEscape);
    }, [accumulatorStatsOpen]);

    useEffect(() => {
        currentSymbolRef.current = selectedSymbol;
    }, [selectedSymbol]);

    useEffect(() => {
        let active = true;
        let socket: WebSocket;
        setFeedStatus('connecting');
        setFeedMessage('Connecting to Deriv public market data…');
        setFeedError('');
        setPoints([]);
        setProposalData(null);
        setProposalError('');
        setProposalLoading(false);
        if (proposalSubscriptionRef.current && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ forget: proposalSubscriptionRef.current, req_id: requestIdRef.current++ }));
        proposalSubscriptionRef.current = null;
        setContractTypes([]);
        setContractsLoaded(false);

        try {
            socket = new WebSocket(PUBLIC_MARKET_SOCKET);
            socketRef.current = socket;
        } catch {
            setFeedStatus('offline');
            setFeedMessage('The public market feed could not be opened.');
            return () => undefined;
        }

        socket.onopen = () => {
            if (!active) return;
            setFeedStatus('live');
            setFeedMessage('Public market feed connected');
            socket.send(JSON.stringify({ active_symbols: 'brief', req_id: requestIdRef.current++ }));
        };

        socket.onmessage = event => {
            if (!active || typeof event.data !== 'string') return;
            let message: MessageRecord;
            try {
                message = JSON.parse(event.data) as MessageRecord;
            } catch {
                setFeedError('Received an unreadable market-data response.');
                return;
            }

            if (message.error) {
                const messageText = typeof message.error.message === 'string' ? message.error.message : 'Deriv request failed.';
                if (Number(message.req_id) === proposalReqIdRef.current) { setProposalError(messageText); setProposalLoading(false); return; }
                setFeedError(messageText);
                return;
            }

            if (message.msg_type === 'proposal' && message.proposal) {
                setProposalData(message.proposal as MessageRecord);
                setProposalError('');
                setProposalLoading(false);
                if (typeof message.subscription?.id === 'string') proposalSubscriptionRef.current = message.subscription.id;
                return;
            }

            if (message.msg_type === 'active_symbols') {
                const discovered = normalizeActiveSymbols(message);
                setMarkets(discovered);
                setFeedError('');
                if (discovered.length) {
                    setSelectedSymbol(current => discovered.some(market => market.symbol === current) ? current : discovered[0].symbol);
                } else {
                    setFeedMessage('Connected, but the market list is not available yet.');
                }
            }

            if (Array.isArray(message.candles)) {
                const responseReqId = Number(message.req_id);
                const olderRequest = olderCandleRequestsRef.current.get(responseReqId);
                if (olderRequest) {
                    olderCandleRequestsRef.current.delete(responseReqId);
                    if (olderRequest.symbol === currentSymbolRef.current && olderRequest.interval === chartInterval) {
                        const olderCandles = normalizeCandles(message);
                        setIntervalCandles(current => mergeCandles([...olderCandles, ...current], [], 400));
                        if (olderCandles.length < 80) setHistoryExhausted(true);
                    }
                    setLoadingOlder(false);
                    return;
                }
                const activeRequest = candleRequestRef.current;
                const echoedSymbol = message.echo_req?.ticks_history;
                const echoedInterval = Number(message.echo_req?.granularity);
                const initialResponseReqId = Number(message.req_id);
                const responseSubscription = message.subscription?.id;
                if (!activeRequest || echoedSymbol !== activeRequest.symbol || echoedInterval !== activeRequest.interval || initialResponseReqId !== activeRequest.reqId) {
                    if (typeof responseSubscription === 'string') socket.send(JSON.stringify({ forget: responseSubscription, req_id: requestIdRef.current++ }));
                    return;
                }
                const loadedCandles = normalizeCandles(message);
                setIntervalCandles(loadedCandles.slice(-80));
                setHistoryExhausted(loadedCandles.length < 80);
                if (typeof responseSubscription === 'string') candleSubscriptionRef.current = responseSubscription;
                return;
            }

            if (message.msg_type === 'ohlc' && message.ohlc) {
                const responseSubscription = message.subscription?.id;
                const candle = normalizeCandles(message)[0];
                if (!candleSubscriptionRef.current || !candle || (typeof responseSubscription === 'string' && responseSubscription !== candleSubscriptionRef.current)) return;
                setIntervalCandles(current => mergeCandles(current, [candle], 400));
                return;
            }

            if (message.msg_type === 'history' || message.history) {
                const requestedSymbol = message.echo_req?.ticks_history;
                if (typeof requestedSymbol === 'string' && requestedSymbol !== currentSymbolRef.current) {
                    const oldSubscription = message.subscription?.id;
                    if (typeof oldSubscription === 'string') socket.send(JSON.stringify({ forget: oldSubscription, req_id: requestIdRef.current++ }));
                    return;
                }
                const history = normalizeHistory(message);
                if (history.length) setPoints(history.slice(-DIGIT_WINDOW_SIZE));
                if (typeof message.subscription?.id === 'string') tickSubscriptionRef.current = message.subscription.id;
            }

            if (message.msg_type === 'tick' && message.tick) {
                const tick = message.tick;
                if (tick.symbol !== currentSymbolRef.current || !Number.isFinite(Number(tick.quote))) return;
                setPoints(current => [...current, { quote: Number(tick.quote), epoch: Number(tick.epoch) || Math.floor(Date.now() / 1000) }].slice(-DIGIT_WINDOW_SIZE));
            }

            if (message.msg_type === 'contracts_for' || message.contracts_for) {
                const requestedSymbol = message.echo_req?.contracts_for;
                if (typeof requestedSymbol === 'string' && requestedSymbol !== currentSymbolRef.current) return;
                setContractTypes(normalizeContractTypes(message));
                setContractsLoaded(true);
            }
        };

        socket.onerror = () => {
            if (active) {
                setFeedStatus('offline');
                setFeedMessage('Market feed connection error');
            }
        };

        socket.onclose = () => {
            if (active) {
                setFeedStatus('offline');
                setFeedMessage('Market feed disconnected');
            }
        };

        return () => {
            active = false;
            if (tickSubscriptionRef.current && socket.readyState === WebSocket.OPEN) {
                socket.send(JSON.stringify({ forget: tickSubscriptionRef.current, req_id: requestIdRef.current++ }));
            }
            if (candleSubscriptionRef.current && socket.readyState === WebSocket.OPEN) {
                socket.send(JSON.stringify({ forget: candleSubscriptionRef.current, req_id: requestIdRef.current++ }));
            }
            if (proposalSubscriptionRef.current && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ forget: proposalSubscriptionRef.current, req_id: requestIdRef.current++ }));
            tickSubscriptionRef.current = null;
            candleSubscriptionRef.current = null;
            candleRequestRef.current = null;
            proposalSubscriptionRef.current = null;
            olderCandleRequestsRef.current.clear();
            socket.close();
            if (socketRef.current === socket) socketRef.current = null;
        };
    }, [reconnectKey]);

    useEffect(() => {
        const socket = socketRef.current;
        if (!socket || socket.readyState !== WebSocket.OPEN || !selectedSymbol) return;
        if (tickSubscriptionRef.current) {
            socket.send(JSON.stringify({ forget: tickSubscriptionRef.current, req_id: requestIdRef.current++ }));
            tickSubscriptionRef.current = null;
        }
        setPoints([]);
        setProposalData(null);
        setProposalError('');
        setProposalLoading(false);
        if (proposalSubscriptionRef.current && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ forget: proposalSubscriptionRef.current, req_id: requestIdRef.current++ }));
        proposalSubscriptionRef.current = null;
        setContractTypes([]);
        setContractsLoaded(false);
        socket.send(JSON.stringify({
            ticks_history: selectedSymbol,
            count: DIGIT_WINDOW_SIZE,
            end: 'latest',
            style: 'ticks',
            subscribe: 1,
            req_id: requestIdRef.current++,
        }));
        socket.send(JSON.stringify({ contracts_for: selectedSymbol, req_id: requestIdRef.current++ }));
    }, [selectedSymbol, feedStatus, reconnectKey]);

    useEffect(() => {
        const socket = socketRef.current;
        setIntervalCandles([]);
        setHistoryExhausted(false);
        setLoadingOlder(false);
        olderCandleRequestsRef.current.clear();
        if (candleSubscriptionRef.current && socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ forget: candleSubscriptionRef.current, req_id: requestIdRef.current++ }));
        }
        candleSubscriptionRef.current = null;
        candleRequestRef.current = null;

        const selectedFamily = CONTRACT_FAMILIES.find(family => family.label === contractFamily);
        const digitOnly = selectedFamily?.types.some(type => type.startsWith('DIGIT')) ?? false;
        if (!socket || socket.readyState !== WebSocket.OPEN || !selectedSymbol || digitOnly || contractFamily === 'Accumulators' || chartInterval === 0) return;

        const reqId = requestIdRef.current++;
        candleRequestRef.current = { symbol: selectedSymbol, interval: chartInterval, reqId };
        socket.send(JSON.stringify({
            ticks_history: selectedSymbol,
            count: 80,
            end: 'latest',
            style: 'candles',
            granularity: chartInterval,
            subscribe: 1,
            req_id: reqId,
        }));
    }, [selectedSymbol, feedStatus, reconnectKey, chartInterval, contractFamily]);

    const selectedMarket = markets.find(market => market.symbol === selectedSymbol);
    const latest = points[points.length - 1];
    const first = points[0];
    const change = latest && first ? latest.quote - first.quote : undefined;
    const changePercent = change !== undefined && first?.quote ? (change / first.quote) * 100 : undefined;
    const referenceBand = useMemo(() => estimateTickReferenceBand(points), [points]);
    const derivStreakHistory = Array.isArray(proposalData?.contract_details?.ticks_stayed_in)
        ? proposalData.contract_details.ticks_stayed_in.filter((count: unknown) => Number.isInteger(Number(count)) && Number(count) >= 0).map(Number)
        : undefined;
    const chosenContract = CONTRACT_FAMILIES.find(contract => contract.label === contractFamily);
    const matchingContracts = chosenContract?.types.filter(type => contractTypes.includes(type)) ?? [];
    const outcomeLabels = chosenContract?.outcomes ?? [];
    const isDigitContract = chosenContract?.types.some(type => type.startsWith('DIGIT')) ?? false;
    const isAccumulator = contractFamily === 'Accumulators';
    const supportsChart = !isDigitContract;
    const visibleChartType: ChartType = isAccumulator ? 'area' : chartType;
    const selectedInterval = CHART_INTERVALS.find(interval => interval.seconds === chartInterval) ?? CHART_INTERVALS[1];
    const usesDigitThreshold = contractFamily === 'Over / Under' || contractFamily === 'Matches / Differs';
    const supportsPriceBarrier = contractFamily === 'Higher / Lower'
        || contractFamily === 'Touch / No Touch'
        || contractFamily === 'Stay Between / Goes Outside'
        || contractFamily === 'Ends Between / Ends Outside';
    const returnedBarrier = Number(supportsPriceBarrier ? proposalData?.contract_details?.barrier : undefined);
    const returnedHighBarrier = Number(supportsPriceBarrier ? proposalData?.contract_details?.high_barrier : undefined);
    const returnedLowBarrier = Number(supportsPriceBarrier ? proposalData?.contract_details?.low_barrier : undefined);
    const chartBarrierLevel = Number.isFinite(returnedBarrier) ? returnedBarrier : Number.isFinite(returnedHighBarrier) ? returnedHighBarrier : undefined;
    const chartBarrierLevel2 = Number.isFinite(returnedLowBarrier) ? returnedLowBarrier : undefined;
    const needsSecondBarrier = ['RANGE', 'EXPIRYRANGE', 'EXPIRYMISS'].includes(proposalContractType);
    const contractStatus = !contractsLoaded
        ? 'Checking market availability'
        : matchingContracts.length
            ? `${matchingContracts.length} matching contract types available`
            : 'Not available for this market';
    const feedLabel = useMemo(() => feedStatus === 'live' ? 'LIVE FEED' : feedStatus === 'connecting' ? 'CONNECTING' : 'OFFLINE', [feedStatus]);
    const isFamilyAvailable = (types: readonly string[]) => !contractsLoaded || types.some(type => contractTypes.includes(type));

    const handleContractFamilyChange = (nextFamily: string) => {
        const currentFamilyIsDigit = CONTRACT_FAMILIES.find(family => family.label === contractFamily)?.types.some(type => type.startsWith('DIGIT')) ?? false;
        const nextFamilyIsDigit = CONTRACT_FAMILIES.find(family => family.label === nextFamily)?.types.some(type => type.startsWith('DIGIT')) ?? false;
        setContractFamily(nextFamily);
        stopLiveProposal();
        setBarrier('');
        setBarrier2('');
        setProposalData(null);
        setProposalError('');
        setProposalContractType(CONTRACT_FAMILIES.find(family => family.label === nextFamily)?.types[0] ?? 'ONETOUCH');
        setPredictionThreshold('');
        setAccumulatorStatsOpen(false);
        if (nextFamilyIsDigit && !currentFamilyIsDigit) setDuration('1');
        if (nextFamily === 'Accumulators') {
            setChartType('area');
            setChartInterval(0);
            setChartChooserOpen(false);
            setDurationUnit('t');
            setDuration(current => clampAccumulatorDuration(current) ?? '5');
        }
    };

    const handleDurationChange = (value: string) => {
        if (value === '') {
            setDuration('');
            return;
        }
        const numericValue = Number(value);
        if (!Number.isFinite(numericValue)) return;
        const wholeTicks = Math.max(1, Math.trunc(numericValue));
        setDuration(isAccumulator ? clampAccumulatorDuration(value) ?? '' : String(wholeTicks));
    };

    const preventSubmit = (event: FormEvent<HTMLFormElement>) => event.preventDefault();

    const requestAccumulatorStats = () => {
        const socket = socketRef.current;
        if (!socket || socket.readyState !== WebSocket.OPEN) { setProposalError('Deriv public feed is not connected.'); return; }
        if (proposalSubscriptionRef.current) socket.send(JSON.stringify({ forget: proposalSubscriptionRef.current, req_id: requestIdRef.current++ }));
        const reqId = requestIdRef.current++;
        proposalReqIdRef.current = reqId;
        setProposalData(null);
        setProposalError('');
        setProposalLoading(true);
        socket.send(JSON.stringify({ proposal: 1, contract_type: 'ACCU', currency: 'USD', underlying_symbol: selectedSymbol, amount: Number(stake), growth_rate: growthRate / 100, subscribe: 1, req_id: reqId }));
    };

    const stopLiveProposal = () => {
        const socket = socketRef.current;
        if (proposalSubscriptionRef.current && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ forget: proposalSubscriptionRef.current, req_id: requestIdRef.current++ }));
        proposalSubscriptionRef.current = null;
        setProposalLoading(false);
        setProposalData(null);
    };

    const requestLiveProposal = () => {
        const socket = socketRef.current;
        if (!socket || socket.readyState !== WebSocket.OPEN || !barrier.trim() || (needsSecondBarrier && !barrier2.trim())) {
            setProposalError(!barrier.trim() || (needsSecondBarrier && !barrier2.trim()) ? 'Enter the barrier value(s) to request a quote for those levels.' : 'Deriv public feed is not connected.');
            return;
        }
        if (proposalSubscriptionRef.current) socket.send(JSON.stringify({ forget: proposalSubscriptionRef.current, req_id: requestIdRef.current++ }));
        const reqId = requestIdRef.current++;
        proposalReqIdRef.current = reqId;
        setProposalData(null);
        setProposalError('');
        setProposalLoading(true);
        socket.send(JSON.stringify({ proposal: 1, contract_type: proposalContractType, currency: 'USD', underlying_symbol: selectedSymbol, amount: Number(stake), barrier: barrier.trim(), ...(needsSecondBarrier ? { barrier2: barrier2.trim() } : {}), duration: Number(duration), duration_unit: durationUnit, subscribe: 1, req_id: reqId }));
    };

    const loadEarlierCandles = () => {
        const socket = socketRef.current;
        const oldest = intervalCandles[0];
        if (!socket || socket.readyState !== WebSocket.OPEN || !oldest || !chartInterval || loadingOlder || historyExhausted) return;
        const reqId = requestIdRef.current++;
        olderCandleRequestsRef.current.set(reqId, { symbol: selectedSymbol, interval: chartInterval });
        setLoadingOlder(true);
        socket.send(JSON.stringify({ ticks_history: selectedSymbol, count: 80, end: oldest.epoch - 1, style: 'candles', granularity: chartInterval, req_id: reqId }));
    };

    return (
        <main className={`dtrader-page${isDigitContract ? ' is-digit-contract' : ''}`}>
            <div className='dtrader-page__topline'>
                <div>
                    <div className='dtrader-breadcrumb'><span>MARKETACE</span><span className='dtrader-breadcrumb__divider'>/</span><span>DTRADER</span></div>
                    <h1>Manual trading</h1>
                    <p className='dtrader-page__subtitle'>A focused view of Deriv markets, with live public prices.</p>
                </div>
                <div className='dtrader-preview-pill'><span aria-hidden='true' />Preview only · trading disabled</div>
            </div>

            <section className={`dtrader-contract-picker${isDigitContract ? ' is-digit-mode' : ''}`} aria-label='Choose a contract type'>
                <div className='dtrader-contract-picker__head'><span>Contract type</span><small>{contractStatus}</small></div>
                <div className='dtrader-contract-picker__pills' role='radiogroup' aria-label='Contract type'>
                    {CONTRACT_FAMILIES.map(contract => {
                        const available = isFamilyAvailable(contract.types);
                        const selected = contractFamily === contract.label;
                        return (
                            <button
                                key={contract.label}
                                type='button'
                                role='radio'
                                aria-checked={selected}
                                className={`dtrader-contract-pill${selected ? ' is-selected' : ''}${available ? '' : ' is-unavailable'}`}
                                disabled={!available}
                                title={available ? contract.label : 'Not reported for this market'}
                                onClick={() => handleContractFamilyChange(contract.label)}
                            >
                                {contract.label}
                            </button>
                        );
                    })}
                </div>
            </section>

            <section className='dtrader-notice' aria-label='Preview limitations'>
                <div className='dtrader-notice__icon' aria-hidden='true'>i</div>
                <div><strong>Live market data and quote-only Deriv proposals</strong><p>Account actions remain unavailable. Quote requests never buy or execute a contract.</p></div>
                <span className='dtrader-notice__account'>Account: not connected</span>
            </section>

            <div className='dtrader-workspace'>
                <section className='dtrader-market-column' aria-label='Market preview'>
                    <section className='dtrader-card dtrader-market-card dtrader-market-data-card' aria-label='Market'>
                        <div className='dtrader-market-head'>
                            <label className='dtrader-field dtrader-market-select'>
                                <span className='dtrader-market-select__icon' aria-hidden='true'>
                                    <span>{selectedSymbol.match(/\d+/)?.[0] ?? 'V'}</span>
                                    <svg viewBox='0 0 24 24'><path d='M4 19V9m5 10V5m5 14v-7m5 7V3' /></svg>
                                </span>
                                <span className='dtrader-market-select__content'>
                                    <span className='dtrader-market-select__label'>Market</span>
                                    <select value={selectedSymbol} onChange={event => setSelectedSymbol(event.target.value)} aria-label='Select market'>
                                        {markets.length ? markets.map(market => <option key={market.symbol} value={market.symbol}>{market.displayName} · {market.symbol}</option>) : <option value='R_100'>Volatility 100 Index · R_100</option>}
                                    </select>
                                </span>
                            </label>
                            <div className={`dtrader-feed-status is-${feedStatus}`}><span />{feedLabel}</div>
                        </div>
                        <div className='dtrader-price-summary'>
                            <div><span className='dtrader-eyebrow'>{selectedMarket?.displayName ?? 'Selected market'}</span><strong className='dtrader-price'>{formatPrice(latest?.quote)}</strong></div>
                            <div className={`dtrader-change ${change !== undefined && change < 0 ? 'is-down' : 'is-up'}`}>
                                <span>{change === undefined ? 'Awaiting ticks' : `${change >= 0 ? '+' : ''}${formatPrice(change)}`}</span>
                                {changePercent !== undefined && <small>{`${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(3)}%`}</small>}
                            </div>
                        </div>
                        <div className='dtrader-market-tab-content'>
                            {!supportsChart ? (
                                <DigitDistribution
                                    contractFamily={contractFamily}
                                    points={points}
                                    pipSize={selectedMarket?.pipSize}
                                    selectedPrediction={predictionThreshold}
                                    onPredictionSelect={setPredictionThreshold}
                                />
                            ) : (
                                <>
                                    <div className={`dtrader-market-chart-wrap is-${chartSize}`}>
                                        <CandlestickChart
                                            points={points}
                                            intervalCandles={chartInterval !== 0 && !isAccumulator ? intervalCandles : undefined}
                                            chartType={visibleChartType}
                                            intervalSeconds={isAccumulator ? 0 : chartInterval}
                                            intervalLabel={isAccumulator ? 'Ticks' : selectedInterval.label}
                                            referenceBand={isAccumulator ? referenceBand : undefined}
                                            barrierLevel={chartBarrierLevel}
                                            barrierLevel2={chartBarrierLevel2}
                                            barrierLabel='Deriv proposal barrier'
                                        />
                                    </div>
                                    <div className='dtrader-market-stats' aria-label='Live market statistics'>
                                        <span><strong>Spot</strong>{formatPrice(latest?.quote)}</span>
                                        <span><strong>Change</strong>{change === undefined ? '—' : `${change >= 0 ? '+' : ''}${formatPrice(change)}`}</span>
                                        <span><strong>Change %</strong>{changePercent === undefined ? '—' : `${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(3)}%`}</span>
                                        <span><strong>Ticks</strong>{points.length.toLocaleString()}</span>
                                        <span><strong>Interval</strong>{isAccumulator ? 'Ticks' : selectedInterval.label}</span>
                                    </div>
                                    {isAccumulator && (
                                        <section className='dtrader-streak-stats' aria-label='Deriv Accumulator consecutive ticks-stayed-in statistics'>
                                            <div className='dtrader-streak-stats__recent' aria-live='polite'>
                                                {derivStreakHistory
                                                    ? derivStreakHistory.slice(-8).reverse().map((count: number, index: number) => <span className='dtrader-streak-stats__run' key={`${index}-${count}`}>Run {index + 1} · {count} ticks</span>)
                                                    : <span className='dtrader-streak-stats__empty'>{proposalLoading ? 'Loading Deriv streak counts…' : 'Open stats to load Deriv-reported consecutive tick counts.'}</span>}
                                            </div>
                                            <button
                                                type='button'
                                                className={`dtrader-streak-stats__toggle${accumulatorStatsOpen ? ' is-active' : ''}`}
                                                aria-expanded={accumulatorStatsOpen}
                                                aria-controls='dtrader-accumulator-tick-history'
                                                aria-label='Open consecutive in-range tick count history'
                                                title='Open the consecutive in-range tick count history'
                                                onClick={() => { setAccumulatorStatsOpen(true); requestAccumulatorStats(); }}
                                            >
                                                <svg viewBox='0 0 20 20' aria-hidden='true'><path d='M10 16V4m-5 5 5-5 5 5' /></svg>
                                            </button>
                                        </section>
                                    )}
                                    <div className='dtrader-chart-toolbar'>
                                        {!isAccumulator && chartInterval !== 0 && <button type='button' className='dtrader-chart-size-button' onClick={loadEarlierCandles} disabled={loadingOlder || historyExhausted || !intervalCandles.length} title={historyExhausted ? 'No more Deriv candle history available' : 'Load earlier Deriv candles'}>{loadingOlder ? 'Loading…' : historyExhausted ? 'History loaded' : 'Load earlier'}</button>}
                                        <button type='button' className='dtrader-chart-size-button' aria-label={chartSize === 'minimized' ? 'Restore chart size' : 'Minimize chart'} onClick={() => setChartSize(size => size === 'minimized' ? 'normal' : 'minimized')}>{chartSize === 'minimized' ? 'Restore' : 'Minimize'}</button>
                                        <button type='button' className='dtrader-chart-size-button' aria-label={chartSize === 'maximized' ? 'Exit maximized chart' : 'Maximize chart'} onClick={() => setChartSize(size => size === 'maximized' ? 'normal' : 'maximized')}>{chartSize === 'maximized' ? 'Exit max' : 'Maximize'}</button>
                                        <button
                                            type='button'
                                            className='dtrader-chart-style-trigger'
                                            aria-expanded={chartChooserOpen}
                                            aria-haspopup='dialog'
                                            aria-label={`Chart style and interval. Selected: ${CHART_TYPES.find(option => option.value === visibleChartType)?.label ?? 'Area'}${isAccumulator ? '' : `, ${selectedInterval.label}`}`}
                                            onClick={() => setChartChooserOpen(open => !open)}
                                        >
                                            <svg viewBox='0 0 24 24' aria-hidden='true'><path d='M3 18V6m0 12h18M6 15l4-5 3 2 5-7' /></svg>
                                            <span>Chart style</span><strong>{CHART_TYPES.find(option => option.value === visibleChartType)?.label ?? 'Area'}{!isAccumulator && ` · ${selectedInterval.shortLabel}`}</strong><span className='dtrader-chart-style-trigger__caret' aria-hidden='true'>⌄</span>
                                        </button>
                                        {chartChooserOpen && (
                                            <div className='dtrader-chart-chooser' role='dialog' aria-label='Chart style and interval'>
                                                <div className='dtrader-chart-chooser__styles' role='group' aria-label='Chart style'>
                                                    {CHART_TYPES.filter(option => !isAccumulator || option.value === 'area').map(option => (
                                                        <button
                                                            type='button'
                                                            key={option.value}
                                                            className={`dtrader-chart-style-option${visibleChartType === option.value ? ' is-selected' : ''}`}
                                                            aria-pressed={visibleChartType === option.value}
                                                            onClick={() => setChartType(option.value)}
                                                        >
                                                            <span className={`dtrader-chart-style-option__logo is-${option.value}`} aria-hidden='true'>
                                                                <span className='dtrader-chart-style-option__symbol'>{option.icon}</span>
                                                                <span className='dtrader-chart-style-option__label'>{option.label}</span>
                                                            </span>
                                                        </button>
                                                    ))}
                                                </div>
                                                {!isAccumulator && (
                                                    <div className='dtrader-chart-chooser__intervals' role='group' aria-label='Chart interval'>
                                                        <span>Interval</span>
                                                        <div>{CHART_INTERVALS.map(interval => (
                                                            <button
                                                                key={interval.seconds}
                                                                type='button'
                                                                className={chartInterval === interval.seconds ? 'is-selected' : ''}
                                                                aria-pressed={chartInterval === interval.seconds}
                                                                onClick={() => setChartInterval(interval.seconds)}
                                                            >{interval.shortLabel}</button>
                                                        ))}</div>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                        <div className='dtrader-chart-footer'><span>{feedMessage}</span><button type='button' className='dtrader-text-button' onClick={() => setReconnectKey(value => value + 1)}>Reconnect</button></div>
                        {feedError && <p className='dtrader-error' role='status'>{feedError}</p>}
                    </section>
                </section>

                <aside className='dtrader-ticket-column' aria-label='Trade ticket'>
                    <section className='dtrader-card dtrader-ticket'>
                        <div className='dtrader-ticket__heading'><div><span className='dtrader-eyebrow'>ORDER TICKET</span><h2>Set up a contract</h2></div><span className='dtrader-ticket__lock' aria-label='Trading disabled'>LOCKED</span></div>
                        <form onSubmit={preventSubmit}>
                            {isDigitContract && (
                                <section className='dtrader-mobile-digit-contract' aria-label='Contract type'>
                                    <label className='dtrader-mobile-digit-contract__select'>
                                        <DigitFamilyIcon family={contractFamily} />
                                        <select value={contractFamily} onChange={event => handleContractFamilyChange(event.target.value)} aria-label='Select contract type'>
                                            {CONTRACT_FAMILIES.map(contract => (
                                                <option key={contract.label} value={contract.label} disabled={!isFamilyAvailable(contract.types) && contract.label !== contractFamily}>{contract.label}</option>
                                            ))}
                                        </select>
                                        <svg className='dtrader-mobile-digit-contract__chevron' viewBox='0 0 24 24' aria-hidden='true'><path d='m9 5 7 7-7 7' /></svg>
                                    </label>
                                </section>
                            )}
                            {isAccumulator && (
                                <div className='dtrader-buy-row is-single dtrader-accumulator-buy'>
                                    <button type='button' className='dtrader-button dtrader-button--outcome-primary' disabled title='Trading is disabled in this preview'>Buy Accumulator</button>
                                </div>
                            )}
                            {isAccumulator && (
                                <section className='dtrader-accumulator-estimator' aria-label='Illustrative Accumulator market reference band'>
                                    <div className='dtrader-accumulator-estimator__head'>
                                        <div><strong>Accumulator barrier estimator</strong><span>Illustrative market reference · not an official Deriv barrier or quote</span></div>
                                        <span className='dtrader-accumulator-estimator__badge'>ILLUSTRATIVE</span>
                                    </div>
                                    <div className='dtrader-accumulator-estimator__stats'>
                                        <div><span>Lower reference</span><strong>{referenceBand ? formatPrice(referenceBand.lower) : '—'}</strong></div>
                                        <div><span>Market reference</span><strong>{formatPrice(referenceBand?.center ?? latest?.quote)}</strong></div>
                                        <div><span>Upper reference</span><strong>{referenceBand ? formatPrice(referenceBand.upper) : '—'}</strong></div>
                                        <div><span>Growth setting</span><strong>{growthRate}%</strong></div>
                                    </div>
                                    <p>{referenceBand ? `Estimated ±${formatPrice(referenceBand.delta)} range from ${referenceBand.sampleSize.toLocaleString()} observed tick moves. This sample-statistics display is informational only.` : 'More variable tick moves are needed to estimate a reference range. No Deriv barrier or payout is being calculated.'}</p>
                                </section>
                            )}
                            {isAccumulator && (
                                <section className='dtrader-accumulator-panel' aria-label='Accumulator controls and market statistics'>
                                    <div className='dtrader-accumulator-panel__head'>
                                        <div><strong>Accumulator setup</strong><span>Preview controls · quote-only Deriv streak stats on request</span></div>
                                        <span className='dtrader-accumulator-panel__badge'>PREVIEW</span>
                                    </div>
                                    <div className='dtrader-growth-control'>
                                        <span className='dtrader-field__label'>Growth rate</span>
                                        <button type='button' className='dtrader-growth-selected' aria-expanded={growthMenuOpen} aria-controls='dtrader-growth-options' onClick={() => setGrowthMenuOpen(open => !open)}>{growthRate}% <span aria-hidden='true'>⌄</span></button>
                                        {growthMenuOpen && <div id='dtrader-growth-options' className='dtrader-growth-pills' role='radiogroup' aria-label='Accumulator growth rate'>
                                            {ACCUMULATOR_GROWTH_RATES.map(rate => (
                                                <button
                                                    key={rate}
                                                    type='button'
                                                    role='radio'
                                                    aria-checked={growthRate === rate}
                                                    className={growthRate === rate ? 'is-selected' : ''}
                                                    onClick={() => { setGrowthRate(rate); setGrowthMenuOpen(false); stopLiveProposal(); }}
                                                >
                                                    {rate}%
                                                </button>
                                            ))}
                                        </div>}
                                    </div>
                                    <p className='dtrader-accumulator-note'>Growth rate selection is a preview control only; proposals, contract terms, and payouts require an authorized Deriv account.</p>
                                </section>
                            )}

                            <div className='dtrader-form-row'>
                                <label className='dtrader-field dtrader-field--stake'><span>Stake</span><div className='dtrader-input-with-suffix'><input type='number' min='0.35' step='0.01' value={stake} onChange={event => { setStake(event.target.value); stopLiveProposal(); }} /><span>USD</span></div></label>
                                <label className='dtrader-field dtrader-field--duration'>
                                    <span className='dtrader-field--duration__label'>Duration</span>
                                    <div className={`dtrader-input-with-suffix${isDigitContract ? ' dtrader-digit-duration' : ''}`}>
                                        {isDigitContract ? (
                                            <select value={duration} onChange={event => handleDurationChange(event.target.value)} aria-label='Select number of ticks'>
                                                {Array.from({ length: 10 }, (_, index) => String(index + 1)).map(ticks => <option key={ticks} value={ticks}>{ticks} {ticks === '1' ? 'tick' : 'ticks'}</option>)}
                                            </select>
                                        ) : (
                                            <>
                                                <input type='number' min='1' max={isAccumulator ? ACCUMULATOR_MAX_TICKS : undefined} step='1' value={duration} onChange={event => handleDurationChange(event.target.value)} />
                                                {isAccumulator ? <span>Ticks</span> : (
                                                    <select value={durationUnit} onChange={event => setDurationUnit(event.target.value)} aria-label='Duration unit'>
                                                        {getDurationUnitOptions(contractFamily, proposalContractType).map(unit => <option key={unit.value} value={unit.value}>{unit.label}</option>)}
                                                    </select>
                                                )}
                                            </>
                                        )}
                                    </div>
                                    {isAccumulator && <small className='dtrader-field__hint'>Tick-based duration · maximum 230 ticks</small>}
                                </label>
                            </div>
                            {usesDigitThreshold && (
                                <label className='dtrader-field'>
                                    <span>Prediction threshold <em>Digit 0–9</em></span>
                                    <input type='number' min='0' max='9' step='1' value={predictionThreshold} onChange={event => setPredictionThreshold(event.target.value)} placeholder='Choose a digit in Market' />
                                    {predictionThreshold !== '' && <small className='dtrader-field__hint' role='status'>Digit {predictionThreshold} selected from Market and added to this preview ticket. Purchase remains disabled.</small>}
                                </label>
                            )}
                            {supportsPriceBarrier && (
                                <label className='dtrader-field'>
                                    <span>{contractFamily === 'Higher / Lower' ? 'Prediction threshold' : 'Barrier reference'} <em>Deriv proposal input</em></span>
                                    <input type='text' inputMode='decimal' value={barrier} onChange={event => { setBarrier(event.target.value); stopLiveProposal(); }} placeholder='e.g. +3.55' />
                                    <small className='dtrader-field__hint'>Deriv requires a barrier in the proposal request; it does not recommend one. The quote below resolves this entered value against the live spot.</small>
                                </label>
                            )}
                            {supportsPriceBarrier && needsSecondBarrier && <label className='dtrader-field'><span>Second barrier</span><input type='text' inputMode='decimal' value={barrier2} onChange={event => { setBarrier2(event.target.value); stopLiveProposal(); }} placeholder='e.g. -3.55' /><small className='dtrader-field__hint'>Required by this contract type to price the two-barrier range.</small></label>}
                            <div className='dtrader-ticket__preview-note'><span aria-hidden='true'>⌑</span><p>Quote-only public Deriv proposals are available for supported barrier contracts. Buying and account actions remain disabled.</p></div>
                            {supportsPriceBarrier && <section className='dtrader-live-proposal' aria-live='polite'><label className='dtrader-field'><span>Quote contract type</span><select value={proposalContractType} onChange={event => { setProposalContractType(event.target.value); stopLiveProposal(); }} aria-label='Quote contract type'>{(chosenContract?.types ?? []).filter(type => matchingContracts.includes(type)).map(type => <option key={type} value={type}>{type}</option>)}</select></label><button type='button' className='dtrader-button dtrader-button--secondary' onClick={requestLiveProposal} disabled={proposalLoading || !matchingContracts.length}>{proposalLoading ? 'Requesting Deriv quote…' : proposalSubscriptionRef.current ? 'Refresh live quote' : 'Get live Deriv quote'}</button>{proposalError && <p className='dtrader-error' role='status'>{proposalError}</p>}{proposalData && <div className='dtrader-live-proposal__values'><span>Deriv barrier<strong>{String(proposalData.contract_details?.barrier ?? proposalData.contract_details?.high_barrier ?? '—')}</strong></span>{proposalData.contract_details?.low_barrier !== undefined && <span>Second Deriv barrier<strong>{String(proposalData.contract_details.low_barrier)}</strong></span>}<span>Live spot<strong>{formatPrice(Number(proposalData.spot))}</strong></span><span>Ask price<strong>{formatPrice(Number(proposalData.ask_price))} USD</strong></span><span>Payout<strong>{formatPrice(Number(proposalData.payout))} USD</strong></span><small>Live USD Preview proposal for the entered barrier value(s) · quote only, no trade sent. Account currency is not linked.</small></div>}</section>}
                            {!isAccumulator && (
                                <div className={`dtrader-buy-row ${outcomeLabels.length === 1 ? 'is-single' : ''}`}>
                                    {outcomeLabels.map((label, index) => (
                                        <button key={label} type='button' className={`dtrader-button ${index % 2 ? 'dtrader-button--outcome-secondary' : 'dtrader-button--outcome-primary'}`} disabled title='Trading is disabled in this preview'>{isDigitContract && <DigitOutcomeIcon label={label} />}<span>{label}</span></button>
                                    ))}
                                </div>
                            )}
                        </form>

                        <div className='dtrader-ticket-activity'>
                            <div className='dtrader-tabs dtrader-ticket-activity__tabs' role='tablist' aria-label='Account activity'>
                                <button type='button' role='tab' aria-selected={activeAccountTab === 'positions'} className={activeAccountTab === 'positions' ? 'is-active' : ''} onClick={() => setActiveAccountTab('positions')}>Open positions</button>
                                <button type='button' role='tab' aria-selected={activeAccountTab === 'history'} className={activeAccountTab === 'history' ? 'is-active' : ''} onClick={() => setActiveAccountTab('history')}>Trade history</button>
                            </div>
                            {activeAccountTab && (
                                <div className='dtrader-ticket-activity__panel' role='tabpanel'>
                                    <div className='dtrader-empty-state dtrader-ticket-activity__empty'>
                                        <span className='dtrader-empty-state__icon' aria-hidden='true'>◌</span>
                                        <strong>{activeAccountTab === 'positions' ? 'Positions unavailable in preview' : 'Trade history unavailable in preview'}</strong>
                                        <span>Account records require a secure authenticated integration; no account data is connected here.</span>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className='dtrader-ticket__footer'><span>Market contract data</span><strong>{contractsLoaded ? `${contractTypes.length} types received` : 'Not loaded'}</strong></div>
                    </section>
                    <div className='dtrader-security-note'><span aria-hidden='true'>◈</span><p>No OAuth token or account credential is requested or stored by this preview.</p></div>
                </aside>
                {isAccumulator && accumulatorStatsOpen && (
                    <div
                        className='dtrader-streak-modal-backdrop'
                        onClick={event => { if (event.target === event.currentTarget) setAccumulatorStatsOpen(false); }}
                    >
                        <section id='dtrader-accumulator-tick-history' className='dtrader-streak-modal' role='dialog' aria-modal='true' aria-labelledby='dtrader-streak-modal-title'>
                            <header className='dtrader-streak-modal__header'>
                                <div><span className='dtrader-eyebrow'>LIVE PUBLIC MARKET FEED</span><h2 id='dtrader-streak-modal-title'>Consecutive ticks in range</h2></div>
                                <button type='button' aria-label='Close streak history' onClick={() => setAccumulatorStatsOpen(false)} autoFocus>
                                    <svg viewBox='0 0 20 20' aria-hidden='true'><path d='m5 5 10 10M15 5 5 15' /></svg>
                                </button>
                            </header>
                            <div className='dtrader-streak-modal__summary' aria-live='polite'>
                                <span><strong>{derivStreakHistory?.length ?? '—'}</strong> consecutive-tick entries returned</span>
                                <span><strong>{proposalData ? formatPrice(Number(proposalData.spot)) : '—'}</strong> proposal spot</span>
                            </div>
                            <p className='dtrader-streak-modal__note'>These counts come directly from Deriv's live Accumulator proposal field <code>contract_details.ticks_stayed_in</code>. They are quote data only; no contract is purchased.</p>
                            {proposalError && <p className='dtrader-error' role='status'>{proposalError}</p>}
                            <ol className='dtrader-streak-count-list'>{derivStreakHistory?.slice().reverse().map((count: number, index: number) => <li key={`${index}-${count}`}><span>Run {index + 1}</span><strong>{count} consecutive ticks in range</strong></li>)}{proposalLoading && <li>Waiting for Deriv's Accumulator response…</li>}{!proposalLoading && !derivStreakHistory?.length && <li>Deriv has not returned consecutive-tick statistics for this request.</li>}</ol>
                        </section>
                    </div>
                )}
            </div>
        </main>
    );
};

export default DTraderPage;
