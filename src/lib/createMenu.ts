// The round "Erstellen" menu (CreatePanel): exactly these five buttons, in this order (Charly, 2026-12-17: "Max 5").
// Neues Projekt / Audio-Spur / MIDI-Spur are not in it; those actions stay in the menus and the track list.
export const CREATE_MENU = ['Projekte', 'Import', 'Vocals', 'Songtext', 'Rec'] as const;
export type CreateShort = (typeof CREATE_MENU)[number];
