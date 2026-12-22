# Al Barakah — member mobile app

The member-facing app for Al Barakah MCSL, on iOS and Android from one
codebase. Two jobs:

1. **An existing member** links the phone to their membership once — NIC
   and AB Number, then a code sent to the mobile on their record — chooses
   a PIN, and from then on the stored session and that PIN get them in.
   They see their membership, their accounts and those of any minor in
   their care, and capture or correct their own details, which staff
   verify before the record changes.
2. **A new applicant** applies to become a member from their phone: the same
   form the officer captures, the documents photographed on the spot, saved
   as they go and submitted into the same workflow.

The web application (`salmanmuddhoo/membership`) stays the system of record.
This app is a client of it, through a member-facing surface on its `/api/v1`
— see [`docs/member-api.md`](docs/member-api.md) for the contract, and for what the
web application has to add before the app can run against it.

## Run it

```bash
npm install
npm start          # Expo dev server; press a for Android, i for iOS, w for web
```

Without an `EXPO_PUBLIC_API_URL` the app runs against a built-in **mock
backend** that implements the whole contract in memory. Nothing to set up:

| Path                 | Enter                                   | Code     |
| -------------------- | --------------------------------------- | -------- |
| I'm already a member | NIC `P1503881234567`, AB Number `AB0001` | `123456` |
| Become a member      | any mobile, e.g. `5999 0000`             | `123456` |

In the mock, a submitted application is approved 30 seconds later, as if
by an officer. Pull down on Home after that: the applicant's session
becomes the new member's, and their accounts appear with no second
sign-in (see "When the application is approved" in
[`docs/member-api.md`](docs/member-api.md)).

To point at a real backend, copy `.env.example` to `.env` and set
`EXPO_PUBLIC_API_URL` (the web application's origin, `https://` — a live
build refuses anything else) and `EXPO_PUBLIC_API_MODE=live`.

Two apps are built from this code: **Al Barakah Test**, against the test
site on Vercel, and **Al Barakah**, the members' app, against production on
Azure (`APP_VARIANT`; unset is the test app). Setting them up and building
each: [`docs/environments.md`](docs/environments.md).

Security measures and what is still open: [`docs/security.md`](docs/security.md).
Getting on to Google Play: [`docs/play-store.md`](docs/play-store.md), with
the privacy policy to publish in [`docs/privacy-policy.md`](docs/privacy-policy.md).
Push notifications (a deposit posted, a new partner…) need one Firebase
project, shared with the backend: [`docs/push-notifications.md`](docs/push-notifications.md).

```bash
npm run typecheck  # tsc
npm run lint       # eslint (expo config)
npm test           # unit tests: phone rule, validation, the mock end to end
```

Scan the QR code with **Expo Go** on a phone to try it without a build. To
put it on an Android phone as its own app — GitHub can build the APK for
you, no computer setup needed — see
[`docs/install-android.md`](docs/install-android.md). The app has no custom
native code, so no Xcode or Android Studio project is checked in.

## Why this stack

- **Expo + React Native + TypeScript.** One codebase for both platforms, the
  same language and conventions as the web application, and the people who
  maintain that can maintain this. Native controls, native performance for
  a forms-and-lists app; no web view.
- **Expo Router.** File-based routes (`app/`), deep links for free (an
  application reference in an SMS can open straight to it later).
- **React Query** for server state, so every screen has the same loading,
  error and pull-to-refresh behaviour and a mutation invalidates exactly
  what it changed.
- **SecureStore** for the session token and the PIN record (keychain /
  keystore), never AsyncStorage. AsyncStorage holds only what was typed
  into a form since the last save. Uninstalling the app clears both, so a
  reinstalled app links again and sets a new PIN.
- **No UI library.** A dozen plain React Native controls in `src/ui`. Less
  to look wrong when the platforms change.

The alternatives — Flutter, or Kotlin and Swift separately — would each be
a second language and a second team for a small app whose only hard part
is agreeing the API. They are not worse; they are more.

## How it is put together

```text
app/                       routes (Expo Router)
├── (auth)/                welcome · link (NIC + AB Number) · sign-up (mobile) · verify
├── (member)/              tabs: home · accounts · applications · my details
├── (apply)/               choose type · [id]/form · documents · review · status
├── account/[id]           an account's transactions
└── details-edit           a member capturing their own details
src/
├── api/                   the contract (types.ts), the envelope-aware client,
│   │                      typed calls (member.ts), and the mock backend
│   └── mock/              reference.ts mirrors the web app's seed migrations
├── auth/                  session context + SecureStore
├── forms/                 the form engine: PartyForm renders a party from the
│                          membership type's field configuration; validate.ts
│                          mirrors capture.ts's mandatory-field rule
├── hooks/                 React Query hooks; the brokered upload
├── lib/                   phone.ts (port of the web app's E.164 rule), format
├── store/                 local draft copy
└── ui/                    theme + controls
tests/                     node tests, run with tsx
```

### The form is configuration, not code

Which fields an application has, which are mandatory, which subjects exist
(applicant, nominee, guardian, beneficiary, employment) and how many
nominees — all of it comes from the membership type configuration the web
application already serves (`GET /api/v1/config/reference`, exposed to
members as `GET /api/v1/member/reference`). `PartyForm` renders whatever it
is given. Adding a field to the Corporate form in Configuration adds it on
the phone with no release.

The same engine serves both jobs: the sign-up wizard walks one party per
step; "My details" shows every party on one screen, pre-filled.

### Saved as you go

Every step saves the draft to the server on Next. Whatever was typed since
the last successful save is also kept on the device and wins over the
server copy on return, so a dropped connection mid-form loses nothing
(the web app's S-302, on a phone). Nothing else is cached.

### Validation happens twice, on purpose

The phone checks a field as the person leaves it (a number it cannot place,
an email without an @, a mandatory field left blank) so the answer is
immediate. The server checks everything again at submit and returns
`validation_failed` with `details` keyed `subject.ordinal.fieldKey`; the
app folds those onto the same fields. Client validation is a courtesy;
server validation is the rule.

### Phone numbers

`src/lib/phone.ts` is a line-for-line port of the web application's
`toInternational`: Mauritian numbers become `+230…`, anything ambiguous is
refused rather than guessed. The unit tests pin the behaviour to the same
cases. If that rule changes in the web application, change it here too.

## Decisions to confirm with the business

These are the assumptions the app is built on. Each is a one-line change
if the decision goes the other way.

1. **Identification, verification and authentication are three things.**
   NIC + AB Number identify one active member; a code to the mobile on that
   member's record verifies the person; the session that results, held in
   the device keychain, authenticates every later request. NIC + AB Number
   on their own open nothing, and the internal `memberId` never reaches the
   phone. A new applicant needs no AB Number: their mobile is verified and
   the NIC goes on the application. See `docs/member-api.md`, "Identity".
2. **A member's own capture is a change request, not an edit.** Staff
   verify before the record changes; the audit trail shows who changed
   what. The app shows "pending" meanwhile.
3. **The signed form stays a branch step.** The app files the KYC
   documents; the applicant signs the printed form at the branch when they
   pay the fees. The signature modal in the web app exists for officers
   with a tablet, not for the applicant's own phone.
4. **One open application per person.** Starting a second while one is in
   progress is refused with the reference of the first.
5. **A Minor application is made by the guardian**, who signs in with
   their own number and enters the minor's details; the guardian block
   could be pre-filled from their record once the member API exposes it.

## Screens, in order

Welcome → Link my membership (NIC + AB Number) → Code → Choose a PIN →
**Home** (total balance, the Society's promotion cards, its partners) ·
**Accounts** (a balance per account, own and minors' apart, hide / show) →
account → transactions · **Cards** (the membership card: name, Member No.,
plain bold lettering; the partner outlets where it earns a discount, by category) · **Transact** (deposit by bank transfer or Juice, withdrawal, transfer, on the member's accounts or a minor's in their care, each validated by the Society's officers, and **My requests** showing where each stands) · **My
details** (the member's own details and, for a minor, the guardian's;
employment and nominees stay a branch matter) → Complete my details (only
what is missing; what is on record changes at a branch) → sent for
verification. A NIC + AB Number the Society does not recognise stops at
the sign-in screen with the office number to call. Opening the app again asks for the PIN, never the code; five
wrong PINs sign the phone out. A member has no Applications tab — that is
for an applicant.

Become a member (mobile) → Code → Choose a PIN → Apply → choose membership type (fees, documents listed) → one step per
party → Documents (camera / photo / PDF, uploaded through the brokered
session) → Review (every gap named, Edit links) → Submitted (reference,
what happens next, history).

## Screenshots

Taken from the web build of the same code, driven through both flows by
Chromium (the smoke test in the PR description).

| Welcome | Link my membership | Home | My details |
| --- | --- | --- | --- |
| ![Welcome](docs/screenshots/01-welcome.png) | ![Link](docs/screenshots/02-link-member.png) | ![Home](docs/screenshots/04-home-member.png) | ![My details](docs/screenshots/07-my-details.png) |

| Form validation | Documents | Review | Submitted |
| --- | --- | --- | --- |
| ![Validation](docs/screenshots/12-form-validation.png) | ![Documents](docs/screenshots/15-documents.png) | ![Review](docs/screenshots/17-review.png) | ![Submitted](docs/screenshots/18-submitted.png) |
