# Launch audit: Packs, Stripe, onboarding, App Store (issue #212)

Read-only audit of the repo on 2026-12-17. Nothing here was run against real Stripe, Supabase or App Store Connect.
Status: **BLOCKER** = cannot ship / will be rejected without it, **TODO** = should be done before launch, **OK** = checked in code.

## Packs and Stripe (web)

| Status | Item |
|---|---|
| OK | Entitlements are written only by the server (service role) after a verified webhook (HMAC, 5 min tolerance); price comes from the database; files only via signed URLs for owned packs (`api/packs.ts`, `docs/PACKS.md`). |
| OK | Checkout needs a signed-in user with a confirmed e-mail; without Stripe env vars the server answers 503, never a fake success. |
| BLOCKER | Run `supabase/packs.sql` in Supabase and set `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` in Vercel (see `docs/PACKS.md`). Test with card 4242 4242 4242 4242 in test mode first. |
| BLOCKER | The DRKNSS Vol. 1 pack is not in the database yet (cover, preview, files, rows in `packs` / `pack_items`, then `status = 'published'`). The shop is empty until then. |
| BLOCKER | Support contact is a placeholder: `SUPPORT` in `src/ui/PacksPanel.tsx` says "Kontaktadresse folgt". Needs Charly's real address (also required by Stripe and by Apple). |
| BLOCKER | Licence text in the pack row is a draft ("Text von Charly/Stanix prüfen"). Needs the final wording. |
| TODO | Stripe: business details, payout account, "Customer emails" on for receipts, webhook endpoint `https://loopvx-native.vercel.app/api/packs` with the four events. Check VAT / Austrian tax settings (Stripe Tax or manual). |
| TODO | Legal pages for sellers in the EU: Impressum, AGB, Widerrufsbelehrung (digital goods: the 14-day right of withdrawal expires only with the buyer's express consent at checkout; Stripe Checkout needs a consent text). Not in the repo yet. |
| TODO | Refund path is Stripe dashboard only; the webhook then removes the entitlement (OK), but there is no in-app refund request. Support address covers it. |

## Onboarding

| Status | Item |
|---|---|
| TODO | There is no first-run onboarding (no welcome, no explanation of Drive connect, Starter-Kit, Create button). New users land in an empty project. The Starter-Kit card in the empty Library is the only guide. |
| TODO | `public/starter/*` are PLATZHALTER synth sounds (`docs/STARTER-KIT.md`): replace with the real Carl Haze samples before launch. |
| OK | Sign-in asks only for identity scopes; Drive is a separate step (`connectDrive`). |

## App Store (iOS)

| Status | Item |
|---|---|
| BLOCKER | **Privacy policy URL and Terms** do not exist anywhere in the repo or on the site. App Store Connect requires a privacy policy URL; the app also collects e-mail, microphone, camera (calls), push tokens, Drive access. Fill the "App Privacy" questionnaire to match. Google OAuth verification needs the same page (`docs/GOOGLE-VERIFICATION.md`). |
| BLOCKER | **Account deletion** (guideline 5.1.1(v)): an app with account creation must let users delete the account in the app. There is only sign-out. Needs a server function that deletes the Supabase user and their rows/storage (profile, messages, shared samples, push subscriptions, plugin keys). |
| BLOCKER | **Digital goods on iOS** (guideline 3.1.1): the iPhone app shows pack prices but has no buy button and no IAP. That is allowed only if it does not steer users to the web purchase; check that the iOS text in `PacksPanel` does not mention buying elsewhere. Either build StoreKit IAP (`docs/PACKS.md`, "iOS") or hide the prices and the shop on iOS for the first release. |
| BLOCKER | App Store Connect entry must be created by hand (bundle id `com.samplevx.app`), then `asc_app_id` for the release workflow. Needs screenshots, description, age rating, review contact and a **review account** (grant a pack with the manual entitlement SQL in `docs/PACKS.md`). |
| TODO | Native paths have never run on a device: recording, calls (react-native-webrtc), MIDI module, widgets (Swift never compiled), NativeTabs inset. A TestFlight round on a real iPhone is needed before submitting. |
| TODO | Community has user-generated content (chats, shared samples, profile pictures): Apple 1.2 asks for reporting, blocking users and a way to remove content. There is none yet. |
| TODO | `NSCameraUsageDescription` comes from the WebRTC config plugin; confirm it ends up in the built Info.plist. Usage texts are German only. |
| OK | `ITSAppUsesNonExemptEncryption: false`, microphone and Bluetooth usage strings, bundle id, EAS profiles and release workflows exist. |

## Suggested order

1. Charly: support address, licence text, privacy/terms/Impressum texts (needs his legal input).
2. Supabase SQL + Vercel env + Stripe test purchase on web.
3. Account deletion + report/block in Community (code work).
4. Decide iOS shop: hide prices on iOS for v1, or build IAP.
5. TestFlight on a real iPhone, then submit.


## Update (privacy, deletion, onboarding)

| Status | Item |
|---|---|
| DONE (draft) | `public/privacy.html`, `public/terms.html` (`/privacy`, `/terms`), linked in Einstellungen → Datenschutz & Konto. **Placeholders `[BETREIBER]` / `[KONTAKT-E-MAIL]` and the legal review are still open**; use these URLs in App Store Connect and the Google OAuth screen. |
| DONE | Account deletion: `POST api/packs {action:'delete-account', confirm:'LÖSCHEN'}` (service role; deletes the caller's files in `community`/`avatars`, then the auth user, rows cascade). Button "Konto löschen" in Einstellungen. Drive files and device data stay (said in the dialog). Orders cascade too: check Austrian bookkeeping retention with the tax advisor. |
| DONE | First-run onboarding (3 cards, kv `onboarded`), repeatable from Einstellungen. |
| TODO | Needs `SUPABASE_SERVICE_ROLE_KEY` on Vercel (same as packs). Never run against real Supabase: mocks only. Not clicked through in a browser or on a device. |
