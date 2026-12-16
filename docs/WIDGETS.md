# iPhone-Widgets (Issue #204)

Native WidgetKit-Extension in `targets/widget` (SwiftUI, iOS 16.4+), erzeugt von `@bacons/apple-targets` bei `expo prebuild`.

| Widget | Größen | Link |
| --- | --- | --- |
| Letztes Projekt | klein, mittel, Lock Screen (rechteckig, inline) | `?open=project` |
| Aufnehmen / Idee | klein, mittel (Aufnehmen + Idee), Lock Screen (rund) | `?open=record`, `?open=idea` |
| Packs | klein, mittel, Lock Screen (rechteckig) | `?open=packs` |

- Links: `samplevxnative://?open=<ziel>` (`src/lib/deepLink.ts`; `record` = Library → Aufnahmen, `idea` = Erstellen-Panel).
- Daten: App Group `group.com.samplevx.app` (UserDefaults, Schlüssel `widget.*`), geschrieben von `src/lib/widgetSync.ts` (nur iOS), Inhalt aus `src/lib/widgetData.ts`.
- Vor dem ersten Build: `ios.appleTeamId` in `app.json` setzen, die App Group `group.com.samplevx.app` im Apple Developer Portal anlegen (EAS legt sie mit den Entitlements an).

**Nicht auf einem Gerät getestet** (kein Mac in der Sandbox): `expo prebuild` erzeugt das Target, Swift wurde nicht kompiliert. `ios-compile.yml` (Pfadfilter um `targets/**` erweitern, Workflow-Dateien kann der Bot nicht ändern) prüft das.
