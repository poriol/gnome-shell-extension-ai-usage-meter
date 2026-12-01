import {describe, it} from 'node:test';
import assert from 'node:assert/strict';

import {
    durationText,
    exhaustedWindow,
    isSession,
    isWeekly,
    panelWindow,
    parseReport,
    resetText,
    usageColor,
    windowsOf,
} from '../usage.js';

const NOW = Date.parse('2026-11-23T21:30:00Z');

const CLAUDE_REPORT = {
    provider: 'claude',
    rateWindowLabels: {primary: 'Session', secondary: 'Weekly'},
    usage: {
        updatedAt: '2026-11-23T21:29:47Z',
        primary: {windowMinutes: 300, resetsAt: '2026-11-24T01:20:00Z', usedPercent: 79},
        secondary: {windowMinutes: 10080, resetsAt: '2026-11-26T23:00:00Z', usedPercent: 6},
        tertiary: null,
    },
};

const CODEX_REPORT = {
    provider: 'codex',
    rateWindowLabels: {primary: 'Session', secondary: 'Weekly'},
    usage: {
        updatedAt: '2026-11-23T21:45:21Z',
        primary: {windowMinutes: 300, resetsAt: '2026-11-24T02:45:20Z', usedPercent: 0},
        secondary: {windowMinutes: 10080, resetsAt: '2026-11-25T18:17:32Z', usedPercent: 100},
        tertiary: null,
    },
};

const ANTIGRAVITY_REPORT = {
    provider: 'antigravity',
    rateWindowLabels: {primary: 'Gemini Models', secondary: 'Claude and GPT'},
    usage: {
        updatedAt: '2026-11-23T21:26:13Z',
        primary: {windowMinutes: 300, resetsAt: '2026-11-24T01:06:22Z', usedPercent: 4.5},
        secondary: {windowMinutes: 300, resetsAt: '2026-11-24T02:26:12Z', usedPercent: 0},
        tertiary: null,
        extraRateWindows: [
            {
                id: 'antigravity-quota-summary-gemini-5h',
                title: 'Gemini 5-hour',
                window: {windowMinutes: 300, resetsAt: '2026-11-24T01:06:22Z', usedPercent: 4.5},
            },
            {
                id: 'antigravity-quota-summary-gemini-weekly',
                title: 'Gemini weekly',
                window: {windowMinutes: 10080, resetsAt: '2026-11-30T20:06:22Z', usedPercent: 2.1},
            },
            {
                id: 'antigravity-quota-summary-3p-5h',
                title: 'Claude/GPT 5-hour',
                window: {windowMinutes: 300, resetsAt: '2026-11-24T02:26:12Z', usedPercent: 0},
            },
            {
                id: 'antigravity-quota-summary-3p-weekly',
                title: 'Claude/GPT weekly',
                window: {windowMinutes: 10080, resetsAt: '2026-11-30T21:26:12Z', usedPercent: 0},
            },
        ],
    },
};

describe('parseReport', () => {
    it('parses valid array output and ignores libcurl warnings on stderr', () => {
        const stderr = 'CodexBarCLI: /lib64/libcurl.so.4: no version information available\n';
        const report = parseReport(JSON.stringify([CLAUDE_REPORT]), stderr);
        assert.equal(report.provider, 'claude');
    });

    it('surfaces useful stderr when stdout is empty', () => {
        const stderr = 'CodexBarCLI: /lib64/libcurl.so.4: no version information available\nfatal: crash\n  try again\n';
        assert.throws(() => parseReport('', stderr), {message: 'fatal: crash\n  try again'});
    });

    it('falls back to a clear message when both stdout and stderr are useless', () => {
        assert.throws(() => parseReport('', ''), /codexbar returned no data/);
        assert.throws(() => parseReport('not json', ''), /invalid JSON/);
    });

    it('throws provider error messages from JSON', () => {
        assert.throws(
            () => parseReport(JSON.stringify([{error: {message: 'Token expired'}}])),
            /Token expired/);
    });

    it('prefers a structured provider error on a failed exit', () => {
        const stdout = JSON.stringify([{error: {message: 'Token expired\nSign in again'}}]);
        assert.throws(() => parseReport(stdout, 'generic stderr', 'codexbar exited with status 1'),
            {message: 'Token expired\nSign in again'});
    });

    it('rejects valid-looking usage from an unsuccessful process', () => {
        const stdout = JSON.stringify([CLAUDE_REPORT]);
        assert.throws(() => parseReport(stdout, '', 'codexbar exited with status 2'),
            {message: 'codexbar exited with status 2'});
    });
});

describe('windowsOf', () => {
    it('deduplicates Antigravity core/extra twins', () => {
        const windows = windowsOf(ANTIGRAVITY_REPORT);
        assert.equal(windows.length, 4);
        assert.deepEqual(
            windows.map(w => [w.label, w.minutes]),
            [
                ['Gemini 5-hour', 300],
                ['Claude/GPT 5-hour', 300],
                ['Gemini weekly', 10080],
                ['Claude/GPT weekly', 10080],
            ]);
    });

    it('deduplicates twins even when resetsAt is missing (NaN)', () => {
        const report = {
            rateWindowLabels: {primary: 'Gemini Models'},
            usage: {
                updatedAt: '2026-11-23T21:26:13Z',
                primary: {windowMinutes: 300, usedPercent: 10},
                extraRateWindows: [{
                    id: 'antigravity-quota-summary-gemini-5h',
                    title: 'Gemini 5-hour',
                    window: {windowMinutes: 300, usedPercent: 10},
                }],
            },
        };
        const windows = windowsOf(report);
        assert.equal(windows.length, 1);
        assert.equal(windows[0].label, 'Gemini 5-hour');
    });

    it('rejects reports containing only codexbar placeholder windows', () => {
        const report = {
            usage: {
                updatedAt: '2026-11-23T21:00:00Z',
                primary: {usedPercent: 0, resetsAt: '2026-11-24T02:00:01Z'},
            },
        };
        assert.deepEqual(windowsOf(report), []);
    });

    it('keeps real untouched 0% windows that include windowMinutes', () => {
        const report = {
            usage: {
                updatedAt: '2026-11-23T21:00:00Z',
                primary: {windowMinutes: 300, usedPercent: 0, resetsAt: '2026-11-24T02:00:00Z'},
            },
        };
        assert.equal(windowsOf(report).length, 1);
    });

    it('disambiguates model-specific Gemini titles', () => {
        const report = {
            usage: {
                updatedAt: '2026-11-23T21:00:00Z',
                extraRateWindows: [{
                    id: 'antigravity-quota-summary-gemini-argon-wtu-weekly',
                    title: 'Gemini weekly',
                    window: {windowMinutes: 10080, usedPercent: 15, resetsAt: '2026-11-30T21:00:00Z'},
                }],
            },
        };
        const [win] = windowsOf(report);
        assert.equal(win.label, 'Gemini Argon weekly');
    });
});

describe('panelWindow', () => {
    it('picks weekly windows properly for Antigravity instead of secondary 5h', () => {
        const windows = windowsOf(ANTIGRAVITY_REPORT);
        assert.equal(panelWindow(windows, 'weekly').label, 'Gemini weekly');
        assert.equal(panelWindow(windows, 'session').label, 'Gemini 5-hour');
        assert.equal(panelWindow(windows, 'highest').label, 'Gemini 5-hour');
    });

    it('picks the highest-used session window when multiple exist', () => {
        const report = structuredClone(ANTIGRAVITY_REPORT);
        report.usage.secondary.usedPercent = 65;
        report.usage.extraRateWindows[2].window.usedPercent = 65;
        const windows = windowsOf(report);
        assert.equal(panelWindow(windows, 'session').label, 'Claude/GPT 5-hour');
    });

    it('falls back to highest window when requested metric is absent', () => {
        const weeklyOnly = [
            {key: 'a', label: 'Weekly A', used: 10, resetsAt: NOW + 1e7, minutes: 10080},
            {key: 'b', label: 'Weekly B', used: 40, resetsAt: NOW + 1e7, minutes: 10080},
        ];
        assert.equal(panelWindow(weeklyOnly, 'session').label, 'Weekly B');
        assert.equal(panelWindow([], 'session'), null);
    });
});

describe('exhaustedWindow', () => {
    it('returns Codex weekly window when at 100%', () => {
        const win = exhaustedWindow(windowsOf(CODEX_REPORT));
        assert.equal(win.label, 'Weekly');
        assert.equal(isWeekly(win), true);
        assert.equal(isSession(win), false);
    });

    it('prefers finite resetsAt over NaN and picks the latest reset', () => {
        const windows = [
            {key: 'a', label: 'W1', used: 100, resetsAt: NaN, minutes: 10080},
            {key: 'b', label: 'W2', used: 100, resetsAt: NOW + 3600000, minutes: 10080},
            {key: 'c', label: 'W3', used: 100, resetsAt: NOW + 7200000, minutes: 10080},
        ];
        assert.equal(exhaustedWindow(windows).key, 'c');
    });

    it('does not lock on full sessions, multiday quotas, or a weekly quota below 100%', () => {
        const windows = [
            {key: 'primary', used: 100, minutes: 300},
            {key: 'secondary', used: 100, minutes: 4320},
            {key: 'tertiary', used: 99.9, minutes: 10080},
        ];
        assert.equal(exhaustedWindow(windows), null);
    });

    it('requires an explicit weekly label when the duration is missing', () => {
        const usage = {secondary: {usedPercent: 100}};
        assert.equal(exhaustedWindow(windowsOf({usage})), null);
        const windows = windowsOf({usage, rateWindowLabels: {secondary: 'Weekly'}});
        assert.equal(exhaustedWindow(windows), windows[0]);
    });

    it('does not lock on tertiary or extra weekly limits (e.g. Antigravity Claude/GPT or model-specific)', () => {
        const claudeWithFullSonnet = structuredClone(CLAUDE_REPORT);
        claudeWithFullSonnet.usage.tertiary = {
            windowMinutes: 10080,
            resetsAt: '2026-11-28T23:00:00Z',
            usedPercent: 100,
        };
        assert.equal(exhaustedWindow(windowsOf(claudeWithFullSonnet)), null);

        const antigravity3pFull = {
            provider: 'antigravity',
            rateWindowLabels: {primary: 'Gemini Models', secondary: 'Claude and GPT'},
            usage: {
                updatedAt: '2026-12-01T08:32:17Z',
                primary: {windowMinutes: 300, resetsAt: '2026-12-01T13:12:23Z', usedPercent: 7},
                secondary: {windowMinutes: 10080, resetsAt: '2026-12-07T13:44:48Z', usedPercent: 100},
                extraRateWindows: [
                    {
                        id: 'antigravity-quota-summary-gemini-5h',
                        title: 'Gemini 5-hour',
                        window: {windowMinutes: 300, resetsAt: '2026-12-01T13:12:23Z', usedPercent: 7},
                    },
                    {
                        id: 'antigravity-quota-summary-gemini-weekly',
                        title: 'Gemini weekly',
                        window: {windowMinutes: 10080, resetsAt: '2026-12-08T08:12:23Z', usedPercent: 3},
                    },
                    {
                        id: 'antigravity-quota-summary-3p-5h',
                        title: 'Claude/GPT 5-hour',
                        usageKnown: false,
                        window: {windowMinutes: 300, usedPercent: 0},
                    },
                    {
                        id: 'antigravity-quota-summary-3p-weekly',
                        title: 'Claude/GPT weekly',
                        window: {windowMinutes: 10080, resetsAt: '2026-12-07T13:44:48Z', usedPercent: 100},
                    },
                    {
                        id: 'antigravity-quota-summary-gemini-argon-wtu-weekly',
                        title: 'Gemini weekly',
                        window: {windowMinutes: 10080, resetsAt: '2026-12-08T08:12:23Z', usedPercent: 100},
                    },
                ],
            },
        };
        assert.equal(exhaustedWindow(windowsOf(antigravity3pFull)), null);
    });

    it('locks when Antigravity normal Gemini weekly is at 100%', () => {
        const report = structuredClone(ANTIGRAVITY_REPORT);
        report.usage.extraRateWindows[1].window.usedPercent = 100;
        const win = exhaustedWindow(windowsOf(report));
        assert.equal(win.label, 'Gemini weekly');
    });
});

describe('durationText and resetText', () => {
    it('formats sub-minute positive durations as <1m instead of now', () => {
        assert.equal(durationText(30000), '<1m');
        assert.equal(durationText(0), 'now');
        assert.equal(durationText(-5000), 'now');
        assert.equal(durationText(NaN), '');
        assert.equal(durationText(90 * 60000), '1h 30m');
        assert.equal(durationText(26 * 3600000), '1d 2h');
        assert.equal(resetText({resetsAt: NOW + 15000}, NOW), '<1m');
    });
});

it('colors high usage amber and near-full usage red', () => {
    assert.equal(usageColor(90, '#10a37f'), '#e01b24');
    assert.equal(usageColor(70, '#10a37f'), '#e5a50a');
    assert.equal(usageColor(50, '#10a37f'), '#10a37f');
});
