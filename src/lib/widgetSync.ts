// iOS: write the widget snapshot into the App Group and reload the widgets. Other native platforms: nothing.
import { Platform } from 'react-native';
import { ExtensionStorage } from '@bacons/apple-targets';
import { sameSnapshot, widgetValues, WIDGET_APP_GROUP, type WidgetSnapshot } from './widgetData';

let storage: ExtensionStorage | null = null;
let last: WidgetSnapshot | null = null;

export function syncWidgets(s: WidgetSnapshot): void {
  if (Platform.OS !== 'ios' || sameSnapshot(last, s)) return;
  try {
    storage ??= new ExtensionStorage(WIDGET_APP_GROUP);
    for (const [k, v] of Object.entries(widgetValues(s))) storage.set(k, v);
    ExtensionStorage.reloadWidget();
    last = s;
  } catch (e) {
    console.warn('Widgets nicht aktualisiert', e); // no App Group in this build: the widgets keep their last data
  }
}
