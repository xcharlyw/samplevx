/**
 * Privacy and terms text (issue #216). HONEST PLACEHOLDER: describes what the app does today, invents no company, address,
 * prices or legal claims. Everything marked TODO must be filled in by the owner (and ideally reviewed by a lawyer) before launch.
 */
export interface LegalSection {
  title: string;
  body: string[];
}
export interface LegalDoc {
  title: string;
  intro: string;
  sections: LegalSection[];
}

const OWNER_TODO = 'TODO (Betreiber): Name, Anschrift und E-Mail des Verantwortlichen eintragen. Noch nicht angegeben.';

export const PRIVACY: LegalDoc = {
  title: 'Datenschutzerklärung',
  intro: 'Entwurf, noch nicht rechtlich geprüft. Diese Seite beschreibt, welche Daten SAMPLEVX heute verarbeitet.',
  sections: [
    { title: 'Verantwortlicher', body: [OWNER_TODO] },
    {
      title: 'Konto und Anmeldung',
      body: [
        'Die Anmeldung läuft über Supabase (E-Mail/Passwort oder Google). Gespeichert werden E-Mail-Adresse und Anmelde-Kennung. Die Google-Anmeldung fragt nur Identität (openid, E-Mail, Profil).',
      ],
    },
    {
      title: 'Google Drive',
      body: [
        'Nur wenn du „Google Drive verbinden“ wählst, bekommt die App Zugriff auf den Bereich drive.file: sie sieht nur Dateien, die sie selbst anlegt oder die du ihr gibst (Ordner SAMPLEVX/LOOPVX). Das Google-Token bleibt auf deinem Gerät.',
      ],
    },
    {
      title: 'Projekte, Samples und Geräte-Speicher',
      body: [
        'Projekte und Samples liegen auf deinem Gerät und, wenn Drive verbunden ist, in deinem eigenen Google Drive. Einstellungen und ein ElevenLabs-Schlüssel (falls du einen einträgst) bleiben nur auf dem Gerät.',
      ],
    },
    {
      title: 'Community',
      body: [
        'Wenn du Community nutzt, speichert SAMPLEVX Profil (Handle, Anzeigename, optional Bild, Genre, Bio), Freundschaften, Chat-Nachrichten und von dir geteilte Samples auf Supabase. Sichtbarkeit richtet sich nach deiner Auswahl.',
      ],
    },
    {
      title: 'Externe Dienste',
      body: [
        'Je nach Funktion werden Inhalte an Dienste weitergegeben, die du auslöst: ElevenLabs (AI Vocals, Stimmen, Stems), Google Gemini (Arranger, Songtexte, Analyse), Splice (Suche), Web-Push-Dienste von Apple/Google/Browser. TODO (Betreiber): Auftragsverarbeitung, Speicherorte und Rechtsgrundlagen prüfen und ergänzen.',
      ],
    },
    {
      title: 'Konto löschen',
      body: [
        'In Einstellungen → Konto kannst du dein Konto löschen. Dabei werden dein Konto und deine Daten auf dem Server gelöscht. Dateien in deinem Google Drive und Daten auf deinem Gerät löscht die App nicht; das machst du selbst in Drive bzw. durch Entfernen der App.',
      ],
    },
    {
      title: 'Deine Rechte und Kontakt',
      body: ['TODO (Betreiber): Auskunft, Berichtigung, Löschung, Beschwerde bei der Aufsichtsbehörde und Kontaktadresse ergänzen.'],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: 'Nutzungsbedingungen',
  intro: 'Entwurf, noch nicht rechtlich geprüft. Platzhalter ohne verbindliche Zusagen.',
  sections: [
    { title: 'Anbieter', body: [OWNER_TODO] },
    {
      title: 'Leistung',
      body: ['SAMPLEVX ist eine Musikproduktions-App. Der Funktionsumfang kann sich ändern. TODO (Betreiber): Verfügbarkeit und Haftung festlegen.'],
    },
    {
      title: 'Deine Inhalte',
      body: [
        'Du bleibst Inhaber deiner Projekte und Samples. Lade und teile nur Inhalte, für die du die Rechte hast. Fremde Stimmen nur mit Erlaubnis der Person klonen. TODO (Betreiber): Lizenz für geteilte Inhalte formulieren.',
      ],
    },
    {
      title: 'Preise und Zahlung',
      body: ['TODO (Betreiber): Derzeit sind hier keine Preise oder Zahlungsbedingungen festgelegt.'],
    },
    {
      title: 'Konto beenden',
      body: ['Du kannst dein Konto jederzeit in den Einstellungen löschen. TODO (Betreiber): Sperrung bei Missbrauch und Kündigung regeln.'],
    },
    { title: 'Recht und Gerichtsstand', body: ['TODO (Betreiber): anwendbares Recht und Gerichtsstand eintragen.'] },
  ],
};
