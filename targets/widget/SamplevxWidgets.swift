import SwiftUI
import WidgetKit

// SAMPLEVX widgets: Last Project, Quick Record / Idea, Packs.
// The app writes the data into the App Group (`src/lib/widgetData.ts`); the widgets only read it
// and open the app through `samplevxnative://?open=<target>` (`src/lib/deepLink.ts`).

private let appGroup = "group.com.samplevx.app"
private let lime = Color(red: 0.776, green: 1.0, blue: 0.239)
private let widgetBackground = Color(red: 0.051, green: 0.051, blue: 0.059)

struct SnapshotEntry: TimelineEntry {
  let date: Date
  let project: String?
  let detail: String?
  let packs: Int
}

struct SnapshotProvider: TimelineProvider {
  func placeholder(in context: Context) -> SnapshotEntry {
    SnapshotEntry(date: Date(), project: "Mein Track", detail: "155 BPM · F Moll", packs: 0)
  }

  func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
    completion(read())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
    completion(Timeline(entries: [read()], policy: .never)) // the app reloads it when the project changes
  }

  private func read() -> SnapshotEntry {
    let d = UserDefaults(suiteName: appGroup)
    let name = d?.string(forKey: "widget.project.name")
    let bpm = d?.integer(forKey: "widget.project.bpm") ?? 0
    let key = d?.string(forKey: "widget.project.key") ?? ""
    var parts: [String] = []
    if bpm > 0 { parts.append("\(bpm) BPM") }
    if !key.isEmpty { parts.append(key) }
    return SnapshotEntry(
      date: Date(),
      project: (name?.isEmpty ?? true) ? nil : name,
      detail: parts.isEmpty ? nil : parts.joined(separator: " · "),
      packs: d?.integer(forKey: "widget.packs.count") ?? 0
    )
  }
}

private func link(_ target: String) -> URL { URL(string: "samplevxnative://?open=\(target)")! }

private extension View {
  func widgetBg() -> some View {
    if #available(iOS 17.0, *) {
      return AnyView(self.containerBackground(widgetBackground, for: .widget))
    }
    return AnyView(self.padding().background(widgetBackground))
  }
}

// MARK: Last Project

struct LastProjectView: View {
  @Environment(\.widgetFamily) var family
  let entry: SnapshotEntry

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2) {
        Text("SAMPLEVX").font(.caption2).opacity(0.7)
        Text(entry.project ?? "Kein Projekt").font(.headline).lineLimit(1)
        if let d = entry.detail { Text(d).font(.caption) }
      }
      .widgetURL(link("project"))
      .widgetBg()
    case .accessoryInline:
      Text("♪ \(entry.project ?? "SAMPLEVX")").widgetURL(link("project"))
    default:
      VStack(alignment: .leading, spacing: 6) {
        Text("LETZTES PROJEKT").font(.caption2.bold()).foregroundColor(lime)
        Spacer()
        Text(entry.project ?? "Noch kein Projekt").font(.title3.bold()).foregroundColor(.white).lineLimit(2)
        if let d = entry.detail { Text(d).font(.footnote).foregroundColor(.gray) }
        Text("Weiter produzieren ›").font(.caption).foregroundColor(lime)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .widgetURL(link("project"))
      .widgetBg()
    }
  }
}

struct LastProjectWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SamplevxLastProject", provider: SnapshotProvider()) { entry in
      LastProjectView(entry: entry)
    }
    .configurationDisplayName("Letztes Projekt")
    .description("Öffnet dein zuletzt bearbeitetes Projekt.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
  }
}

// MARK: Quick Record / Idea

struct QuickRecordView: View {
  @Environment(\.widgetFamily) var family
  let entry: SnapshotEntry

  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "mic.fill").font(.title2)
      }
      .widgetURL(link("record"))
      .widgetBg()
    case .systemMedium:
      HStack(spacing: 10) {
        Link(destination: link("record")) { tile("mic.fill", "Aufnehmen") }
        Link(destination: link("idea")) { tile("lightbulb.fill", "Idee") }
      }
      .widgetBg()
    default:
      Link(destination: link("record")) { tile("mic.fill", "Aufnehmen") }
        .widgetBg()
    }
  }

  private func tile(_ symbol: String, _ title: String) -> some View {
    VStack(spacing: 8) {
      Image(systemName: symbol).font(.system(size: 30)).foregroundColor(widgetBackground)
      Text(title).font(.headline).foregroundColor(widgetBackground)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(lime)
    .clipShape(RoundedRectangle(cornerRadius: 16))
  }
}

struct QuickRecordWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SamplevxQuickRecord", provider: SnapshotProvider()) { entry in
      QuickRecordView(entry: entry)
    }
    .configurationDisplayName("Aufnehmen / Idee")
    .description("Springt direkt zur Aufnahme oder zu einer neuen Idee.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular])
  }
}

// MARK: Packs

struct PacksView: View {
  @Environment(\.widgetFamily) var family
  let entry: SnapshotEntry

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading) {
        Text("SAMPLEVX Packs").font(.headline)
        Text(entry.packs > 0 ? "\(entry.packs) Packs in deiner Library" : "Packs entdecken").font(.caption)
      }
      .widgetURL(link("packs"))
      .widgetBg()
    default:
      VStack(alignment: .leading, spacing: 6) {
        Text("PACKS").font(.caption2.bold()).foregroundColor(lime)
        Spacer()
        Image(systemName: "shippingbox.fill").font(.title).foregroundColor(.white)
        Text(entry.packs > 0 ? "\(entry.packs) Packs" : "Packs entdecken").font(.headline).foregroundColor(.white)
        Text("Sound-Packs & Starter-Kit ›").font(.caption).foregroundColor(lime)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .widgetURL(link("packs"))
      .widgetBg()
    }
  }
}

struct PacksWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SamplevxPacks", provider: SnapshotProvider()) { entry in
      PacksView(entry: entry)
    }
    .configurationDisplayName("Packs")
    .description("Öffnet den Pack-Shop und deine Packs.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
  }
}

@main
struct SamplevxWidgetBundle: WidgetBundle {
  var body: some Widget {
    LastProjectWidget()
    QuickRecordWidget()
    PacksWidget()
  }
}
