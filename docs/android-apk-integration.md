# TeslaMedia — Android აპი (APK): ინტეგრაცია, ინსტრუქცია და პრომპტი

წაიკითხე ჯერ `docs/data-storage.md` (სად ინახება მონაცემები) და `docs/android-ai-studio-prompt.md` (BLE/გასაღების ნაწილი).

## რა გზას ვირჩევთ (ეტაპობრივად)
1. **ეტაპი A — WebView გარსი (ყველაზე სწრაფი).** აპი ხსნის `https://teslamedia.onrender.com`-ს მთელ ეკრანზე. PWA-ს ყველა ფუნქცია
   (მეგობრები, ჩატი, შეხვედრა, პულტი) მუშაობს უცვლელად, ახალი ვერსია Render-ზე ავტომატურად გამოჩნდება აპში.
2. **ეტაპი B — ნატიური დამატებები:** ფონური მდებარეობა, push შეტყობინებები, მეგობრის ბმულებით გახსნა (`deep link`).
3. **ეტაპი C — BLE გასაღები/ტელემეტრია** (იხ. `android-ai-studio-prompt.md`, რეალური შეზღუდვებით).

## როგორ ავაწყოთ APK (ინსტრუქცია)
1. AI Studio-ში ჩააკოპირე ქვემოთ მოცემული პრომპტი → მიიღებ Android Studio პროექტს (ან ZIP-ს).
2. Android Studio → Open → Build → Build Bundle(s)/APK(s) → Build APK(s). ტესტისთვის `app-debug.apk` საკმარისია,
   ტელეფონზე დააინსტალირებ ("უცნობი წყაროებიდან დაყენება" უნდა ჩაირთოს).
3. გავრცელებისთვის (Play Store): Build → Generate Signed Bundle → AAB, საკუთარი keystore-ით (შეინახე უსაფრთხოდ, დაკარგვის შემთხვევაში განახლებას ვეღარ გამოუშვებ).
4. Google-ით შესვლა WebView-ში: Google OAuth ბლოკავს ჩაშენებულ WebView-ებს. გამოსავალი: Credential Manager / `Sign in with Google`
   Android-ის ნატიური კომპონენტით, რომელიც იღებს access token-ს და გადასცემს გვერდს (`localStorage`-ში
   `teslamedia_google_auth_v1`), ან Custom Tabs + deep link დაბრუნება. Authorized origin-ის გარდა Google Cloud-ში საჭიროა
   **Android OAuth client** (პაკეტის სახელი + SHA-1 ხელმოწერა).

## API, რომელსაც აპი იყენებს
- ბაზა: `https://teslamedia.onrender.com/api/...`, Header: `Authorization: Bearer <Google access token>`.
- `POST /api/me/hello` — კონფიგურაცია და თანხმობა. `/api/me/friends/*`, `/api/me/dm/*`, `/api/me/meet/*`, `/api/me/listen/*` — სოციალური.
- Firebase-ს აპი პირდაპირ **არ** უკავშირდება (წესები დახურულია, სერვერი წერს service account-ით).

## პრომპტი AI Studio-სთვის (ეტაპი A + B)
```
Build an Android app (Kotlin, Jetpack Compose, Material 3, minSdk 26, targetSdk 35) named "TeslaMedia" with a dark theme.

1. Main screen: a full-screen WebView loading https://teslamedia.onrender.com. Enable JavaScript, DOM storage, geolocation (with runtime permission prompt), microphone (for voice search, WebChromeClient.onPermissionRequest), media playback without user gesture, and keep the screen awake while media plays. Handle back button as WebView history back, handle file chooser, open external links (not teslamedia.onrender.com) in Custom Tabs. Show a branded splash and an offline screen with a "Retry" button.
2. Google sign-in: implement native "Sign in with Google" via Credential Manager (Google Identity Services) requesting scopes openid, email, profile, https://www.googleapis.com/auth/youtube.readonly. After sign-in, inject the access token into the page by evaluating JavaScript that stores JSON {accessToken, expiresAt, user:{name,email,picture}} in localStorage key "teslamedia_google_auth_v1", then reload the page. Refresh the token when it is near expiry. Never log tokens.
3. Deep links: handle https://teslamedia.onrender.com/* (App Links) and the custom scheme teslamedia:// so that meeting invitations and friend codes open inside the app.
4. Foreground location (optional, off by default, user toggle with clear consent text): while the app is open, forward location to the page through the normal geolocation API only. No background tracking in this version.
5. Push notifications via Firebase Cloud Messaging: register a token and show notifications; leave a clearly marked TODO for sending the token to the server endpoint (not implemented yet).
6. Settings screen: server URL (default above), clear cache, sign out, app version.

Do NOT connect to Firebase Realtime Database directly and do NOT embed any service-account or API secrets. Provide a README with build steps, the Google Cloud Android OAuth client setup (package name + SHA-1), and a release signing guide. Output the full project structure and every file.
```

## რაც ჯერ არ გვაქვს (სერვერის მხარეს ეტაპი B-სთვის)
- FCM ტოკენის მიღება (`/api/me/push-token`) და push-ის გაგზავნა.
- Android App Links ფაილი `/.well-known/assetlinks.json` სერვერზე (SHA-256 ხელმოწერით).
