// Turns codexbar's JSON into what the UI shows. Plain JS with no Shell
// imports, so prefs.js and tests can share it.

export const PROVIDERS = [
    {id: 'claude', name: 'Claude', color: '#d97757'},
    {id: 'codex', name: 'Codex', color: '#10a37f'},
    {id: 'antigravity', name: 'Antigravity', color: '#4f8ef7'},
];

const SHORT_WINDOW_MINUTES = 1440;
const WEEKLY_WINDOW_MINUTES = 7 * SHORT_WINDOW_MINUTES;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function usefulStderr(stderr) {
    return stderr
        .split('\n')
        .filter(line => !/libcurl.*no version information available/i.test(line))
        .join('\n')
        .trim();
}

export function parseReport(stdout, stderr = '', processError = '') {
    const diagnostics = usefulStderr(stderr ?? '');
    const raw = (stdout ?? '').trim();
    if (!raw)
        throw new Error(diagnostics || processError || 'codexbar returned no data');

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error(diagnostics || processError || 'codexbar returned invalid JSON');
    }

    const report = Array.isArray(parsed) ? parsed[0] : parsed;
    const providerError = typeof report?.error === 'string' ? report.error : report?.error?.message;
    if (report?.error || processError)
        throw new Error(providerError || diagnostics || processError || 'codexbar failed');
    if (!report || typeof report !== 'object' || Array.isArray(report))
        throw new Error(diagnostics || 'codexbar returned no data');
    return report;
}

const NORMAL_EXTRA_IDS = new Set(['antigravity-quota-summary-gemini-weekly']);

function toWindow(key, label, raw, fallbackLabel = '', extra = false) {
    const minutes = typeof raw.windowMinutes === 'number' && Number.isFinite(raw.windowMinutes)
        ? raw.windowMinutes
        : null;
    return {
        key,
        label: label ?? fallbackLabel,
        used: clamp(raw.usedPercent, 0, 100),
        resetsAt: Date.parse(raw.resetsAt),
        minutes,
        extra,
        weekly: minutes === null &&
            (key.endsWith('-weekly') || /(^|\s)weekly(\s|$)/i.test(label ?? '')),
    };
}

// Antigravity titles a model's own quota like the general one ("Gemini
// weekly") and only the id tells them apart: ...-gemini-argon-wtu-weekly.
function extraTitle({id, title}) {
    const model = id.match(/-gemini-([a-z]+)-/)?.[1];
    if (!model || title.toLowerCase().includes(model))
        return title;
    return title.replace('Gemini', `Gemini ${model[0].toUpperCase()}${model.slice(1)}`);
}

// When codexbar can't read Antigravity's quotas it reports an untouched window
// without a length that "resets" a whole number of hours after the report was
// made: a placeholder recomputed on every call, not real usage. Real untouched
// windows have a length. The report time may be a second off.
function isPlaceholder(window, updatedAt) {
    const ms = window.resetsAt - updatedAt;
    return window.minutes === null && window.used === 0 && ms > 0 &&
        Math.abs(ms - Math.round(ms / 3600000) * 3600000) <= 2000;
}

const isSameQuota = (a, b) =>
    a.minutes === b.minutes && Object.is(a.resetsAt, b.resetsAt) && a.used === b.used;

export function isWeekly(window) {
    return window.minutes === WEEKLY_WINDOW_MINUTES || window.weekly === true;
}

export function isSession(window) {
    return window.minutes !== null
        ? window.minutes <= SHORT_WINDOW_MINUTES
        : window.key === 'primary';
}

const highestUsed = windows =>
    windows.reduce((a, b) => (!a || b.used > a.used ? b : a), null);

// Antigravity repeats the main quotas in its extra windows. Keep the more
// descriptive titles and use the original keys for the top bar preference.
export function windowsOf(report) {
    const usage = report.usage ?? {};
    const labels = report.rateWindowLabels ?? {};
    const core = [];
    const extras = [];

    for (const [key, fallback] of [['primary', 'Session'], ['secondary', 'Weekly'], ['tertiary', 'Other']]) {
        if (typeof usage[key]?.usedPercent === 'number')
            core.push(toWindow(key, labels[key], usage[key], fallback, key === 'tertiary'));
    }

    for (const extra of usage.extraRateWindows ?? []) {
        if (extra.usageKnown === false || typeof extra.window?.usedPercent !== 'number')
            continue;
        const window = toWindow(extra.id, extraTitle(extra), extra.window, '', !NORMAL_EXTRA_IDS.has(extra.id));
        const twin = core.find(w => isSameQuota(w, window));
        if (twin) {
            core.splice(core.indexOf(twin), 1);
            window.key = twin.key;
            window.weekly ||= twin.weekly;
        }
        extras.push(window);
    }
    const windows = [...core, ...extras];
    if (windows.length === 0)
        return [];
    // All placeholders means nothing is connected, so no usage is known.
    const updatedAt = Date.parse(usage.updatedAt);
    if (windows.every(w => isPlaceholder(w, updatedAt)))
        return [];
    // Stable, so windows of equal length keep codexbar's order.
    return windows.sort((a, b) => {
        const am = a.minutes ?? Infinity;
        const bm = b.minutes ?? Infinity;
        return am === bm ? 0 : am - bm;
    });
}

// Picks the window the top bar shows. Falls back to the highest-used window
// when a provider has no window matching the requested metric. Null when empty.
export function panelWindow(windows, metric) {
    if (metric === 'session')
        return highestUsed(windows.filter(isSession)) ?? highestUsed(windows);
    if (metric === 'weekly')
        return highestUsed(windows.filter(isWeekly)) ?? highestUsed(windows);
    return highestUsed(windows);
}

function isLaterReset(candidate, current) {
    const cFinite = Number.isFinite(candidate.resetsAt);
    const curFinite = Number.isFinite(current.resetsAt);
    if (cFinite !== curFinite)
        return cFinite;
    return cFinite && candidate.resetsAt > current.resetsAt;
}

const isNormalWeekly = window =>
    isWeekly(window) && !window.extra && window.key !== 'tertiary';

// If several normal weekly quotas are full, show the one that resets last.
export function exhaustedWindow(windows) {
    return windows
        .filter(w => isNormalWeekly(w) && w.used === 100)
        .reduce((a, b) => (!a || isLaterReset(b, a) ? b : a), null);
}

export function usageColor(used, baseColor) {
    if (used >= 90)
        return '#e01b24';
    return used >= 70 ? '#e5a50a' : baseColor;
}

// Human-readable duration for a positive millisecond span, or '' / 'now'.
export function durationText(ms) {
    if (!Number.isFinite(ms))
        return '';
    if (ms <= 0)
        return 'now';
    if (ms < 60000)
        return '<1m';
    const mins = Math.floor(ms / 60000);
    const d = Math.floor(mins / 1440);
    const h = Math.floor(mins % 1440 / 60);
    const m = mins % 60;
    if (d)
        return `${d}d ${h}h`;
    return h ? `${h}h ${m}m` : `${m}m`;
}

// Short countdown to the window's reset, or '' if unknown.
export function resetText(window, now = Date.now()) {
    return durationText(window.resetsAt - now);
}
