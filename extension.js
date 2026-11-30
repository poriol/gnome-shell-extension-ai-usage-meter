import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {readUsage} from './codexbar.js';
import {PROVIDERS, exhaustedWindow, panelWindow, resetText, usageColor} from './usage.js';

function addNote(menu, text) {
    const item = new PopupMenu.PopupMenuItem(text, {reactive: false, can_focus: false});
    item.label.add_style_class_name('aiu-note');
    const label = item.label.clutter_text;
    label.line_wrap = true;
    label.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    label.ellipsize = Pango.EllipsizeMode.NONE;
    menu.addMenuItem(item);
}

function quotaBar(used, color) {
    return new St.Bin({
        style_class: 'aiu-progress',
        y_align: Clutter.ActorAlign.CENTER,
        child: new St.Widget({
            x_align: Clutter.ActorAlign.START,
            style_class: 'aiu-fill',
            style: `width: ${Math.round(28 * used / 100)}px; background-color: ${color};`,
        }),
    });
}

function providerIcon(dir, {id, name, color}, size) {
    return new St.Icon({
        gicon: Gio.FileIcon.new(dir.get_child('icons').get_child(`${id}-symbolic.svg`)),
        icon_size: size,
        style: `color: ${color};`,
        y_align: Clutter.ActorAlign.CENTER,
        accessible_name: name,
    });
}

export default class AiUsageExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._cancellable = new Gio.Cancellable();
        this._states = new Map();
        this._inFlight = new Set();
        this._timerId = 0;

        this._createIndicator();
        this._settings.connectObject('changed', (_settings, key) => {
            if (key === 'panel-position' || key === 'panel-index') {
                this._indicator.destroy();
                this._createIndicator();
            } else if (key === 'refresh-minutes') {
                this._scheduleRefresh();
            } else {
                this._renderPanel();
                if (this._indicator.menu.isOpen)
                    this._renderMenu();
                const provider = PROVIDERS.find(({id}) => key === `show-${id}`);
                if (provider && this._settings.get_boolean(key))
                    this._refreshProvider(provider);
            }
        }, this);
        this._scheduleRefresh();
        this._refresh();
    }

    disable() {
        this._settings.disconnectObject(this);
        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._cancellable.cancel();
        this._indicator.destroy();
        this._timerId = 0;
        this._indicator = null;
        this._panel = null;
        this._cancellable = null;
        this._settings = null;
        this._states = null;
        this._inFlight = null;
    }

    _createIndicator() {
        this._indicator = new PanelMenu.Button(0.5, 'AI Usage Meter');
        this._panel = new St.BoxLayout({style_class: 'aiu-panel'});
        this._indicator.add_child(this._panel);
        this._indicator.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._renderMenu();
        });
        Main.panel.addToStatusArea(this.uuid, this._indicator,
            this._settings.get_int('panel-index'), this._settings.get_string('panel-position'));
        this._renderPanel();
        this._renderMenu();
    }

    _enabledProviders() {
        return PROVIDERS.filter(({id}) => this._settings.get_boolean(`show-${id}`));
    }

    _scheduleRefresh() {
        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            this._settings.get_int('refresh-minutes') * 60, () => {
                this._refresh();
                return GLib.SOURCE_CONTINUE;
            });
    }

    _refresh() {
        for (const provider of this._enabledProviders())
            this._refreshProvider(provider);
    }

    async _refreshProvider({id}) {
        const cancellable = this._cancellable;
        const inFlight = this._inFlight;
        if (inFlight.has(id))
            return;

        inFlight.add(id);
        let state;
        try {
            state = {windows: await readUsage(id, cancellable)};
        } catch (error) {
            if (cancellable.is_cancelled())
                return;
            state = {...this._states.get(id), error: error.message};
        } finally {
            inFlight.delete(id);
        }
        if (cancellable.is_cancelled())
            return;

        this._states.set(id, state);
        this._renderPanel();
        if (this._indicator.menu.isOpen)
            this._renderMenu();
    }

    _renderPanel() {
        this._panel.destroy_all_children();
        const metric = this._settings.get_string('panel-metric');
        const threshold = this._settings.get_int('percent-min');

        for (const provider of this._enabledProviders()) {
            const {id, color} = provider;
            const state = this._states.get(id);
            const windows = state?.windows ?? [];
            const locked = exhaustedWindow(windows);
            const quota = panelWindow(windows, metric);
            const row = new St.BoxLayout({style_class: 'aiu-provider'});
            row.add_child(providerIcon(this.dir, provider, 16));
            if (locked) {
                row.add_child(new St.Icon({
                    icon_name: 'changes-prevent-symbolic',
                    style_class: 'aiu-lock',
                    accessible_name: 'Weekly quota exhausted',
                }));
                row.add_child(new St.Label({text: resetText(locked).split(' ')[0],
                    y_align: Clutter.ActorAlign.CENTER}));
            } else if (quota) {
                row.add_child(quotaBar(quota.used, usageColor(quota.used, color)));
                if (quota.used >= threshold) {
                    row.add_child(new St.Label({text: `${Math.round(quota.used)}%`,
                        y_align: Clutter.ActorAlign.CENTER}));
                }
            } else {
                row.add_child(new St.Label({text: state?.error ? '!' : '–',
                    y_align: Clutter.ActorAlign.CENTER}));
            }
            this._panel.add_child(row);
        }
        if (!this._panel.get_n_children())
            this._panel.add_child(new St.Label({text: 'AI Usage', y_align: Clutter.ActorAlign.CENTER}));
    }

    _renderMenu() {
        const menu = this._indicator.menu;
        menu.removeAll();
        const providers = this._enabledProviders();
        if (!providers.length)
            addNote(menu, 'No providers enabled');

        for (const provider of providers) {
            const {id, name} = provider;
            const heading = new PopupMenu.PopupSeparatorMenuItem(name);
            heading.insert_child_at_index(providerIcon(this.dir, provider, 14), 0);
            menu.addMenuItem(heading);
            const state = this._states.get(id);
            if (!state) {
                addNote(menu, 'Loading…');
                continue;
            }

            const windows = state.windows ?? [];
            if (state.error) {
                addNote(menu, state.error);
                if (windows.length)
                    addNote(menu, 'Last successful reading');
            } else if (!windows.length) {
                addNote(menu, 'No limits reported');
            }
            for (const quota of windows) {
                const reset = resetText(quota);
                const usage = `${quota.label} · ${Math.round(quota.used)}% used`;
                const resetLabel = reset === 'now' ? 'resets now' : `resets in ${reset}`;
                addNote(menu, reset ? `${usage} · ${resetLabel}` : usage);
            }
        }
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction('Refresh now', () => this._refresh());
        menu.addAction('Settings', () => this.openPreferences());
    }
}
