import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {PROVIDERS} from './usage.js';

function addChoice(group, settings, key, title, choices) {
    const row = new Adw.ComboRow({
        title,
        model: Gtk.StringList.new(choices.map(([, label]) => label)),
    });
    const sync = () => {
        row.selected = choices.findIndex(([value]) => value === settings.get_string(key));
    };
    sync();
    row.connect('notify::selected', () => settings.set_string(key, choices[row.selected][0]));
    group.add(row);
    return settings.connect(`changed::${key}`, sync);
}

function addNumber(group, settings, key, title, min, max) {
    const row = Adw.SpinRow.new_with_range(min, max, 1);
    row.title = title;
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
}

export default class AiUsagePrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        window.add(page);

        const display = new Adw.PreferencesGroup({title: 'Top Bar'});
        page.add(display);
        const metric = addChoice(display, settings, 'panel-metric', 'Quota shown', [
            ['session', 'Session'],
            ['weekly', 'Weekly'],
            ['highest', 'Highest usage'],
        ]);
        const position = addChoice(display, settings, 'panel-position', 'Position', [
            ['left', 'Left'],
            ['center', 'Middle'],
            ['right', 'Right'],
        ]);
        addNumber(display, settings, 'panel-index', 'Position within the area', 0, 20);
        addNumber(display, settings, 'percent-min', 'Show percentage starting at', 0, 100);
        addNumber(display, settings, 'refresh-minutes', 'Refresh interval in minutes', 1, 60);

        const providers = new Adw.PreferencesGroup({title: 'Providers'});
        page.add(providers);
        for (const {id, name} of PROVIDERS) {
            const row = new Adw.SwitchRow({title: name});
            settings.bind(`show-${id}`, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            providers.add(row);
        }

        const about = new Adw.PreferencesGroup({title: this.metadata.name});
        page.add(about);
        about.add(new Gtk.Image({
            gicon: Gio.FileIcon.new(this.dir.get_child('icons').get_child('logo.svg')),
            pixel_size: 64,
        }));

        window.connect('destroy', () => {
            settings.disconnect(metric);
            settings.disconnect(position);
        });
    }
}
