import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {parseReport, windowsOf} from './usage.js';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

const TIMEOUT_SECONDS = 100;

export async function readUsage(provider, cancellable) {
    const extraDirs = [
        GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin']),
        '/home/linuxbrew/.linuxbrew/bin',
    ];
    const binary = GLib.find_program_in_path('codexbar') ??
        extraDirs.map(dir => GLib.build_filenamev([dir, 'codexbar']))
            .find(path => GLib.file_test(path, GLib.FileTest.IS_EXECUTABLE));
    if (!binary)
        throw new Error('codexbar not found. Install it to read your usage.');

    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
    });
    const path = new Set([...(GLib.getenv('PATH') ?? '').split(':').filter(Boolean), ...extraDirs]);
    launcher.setenv('PATH', [...path].join(':'), true);
    const process = launcher.spawnv(
        [binary, 'usage', '--provider', provider, '--format', 'json', '--no-color']);

    // Cancelling Gio's read does not terminate the child process.
    const read = new Gio.Cancellable();
    const stop = () => {
        read.cancel();
        process.force_exit();
    };
    let timedOut = false;
    let timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TIMEOUT_SECONDS, () => {
        timeout = 0;
        timedOut = true;
        stop();
        return GLib.SOURCE_REMOVE;
    });
    const removeTimeout = () => {
        if (timeout)
            GLib.Source.remove(timeout);
        timeout = 0;
    };
    const cancelId = cancellable.connect(() => {
        removeTimeout();
        stop();
    });

    let stdout, stderr;
    try {
        [stdout, stderr] = await process.communicate_utf8_async(null, read);
    } catch (error) {
        if (!read.is_cancelled())
            process.force_exit();
        if (timedOut)
            throw new Error(`Timed out after ${TIMEOUT_SECONDS}s`);
        throw error;
    } finally {
        removeTimeout();
        if (cancelId)
            cancellable.disconnect(cancelId);
    }

    let failure = '';
    if (!process.get_successful()) {
        failure = process.get_if_signaled()
            ? `codexbar terminated by signal ${process.get_term_sig()}`
            : `codexbar exited with status ${process.get_exit_status()}`;
    }
    return windowsOf(parseReport(stdout, stderr, failure));
}
