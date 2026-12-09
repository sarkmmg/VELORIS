# VELORIS OS v2.0 — Luxury Infotainment & Smart Telemetry for Tesla

**VELORIS** (Velox + Polaris) არის `TeslaMedia`-ს სრული, გასუფთავებული და განახლებული მემკვიდრე.

## ძირითადი შესაძლებლობები
- **მრავალ-ეკრანიანი ადაპტაცია:** Model 3/Y & Refresh S/X (Landscape), Model S/X `<2021` (Portrait 17"), MCU2/3 Fullscreen (`Park P`), Mobile Companion (`/mobile.html`).
- **3-დონიანი MCU ამომცნობი:** Settings Override -> WebGL GPU -> მოდელი/წელი Fallback.
- **MCU1 Legacy Lite (`/lite.html`):** Nvidia Tegra-სთვის შექმნილი ულტრა-მსუბუქი ES5 YT Music Audio ფლეიერი.
- **ჭკვიანი შეცდომების დაფა:** 1-სლოტიანი ავტომატურად ცვლადი (Auto-Rotate) დაფა + დაჭერით Auto-Resize & Scrollable დიალოგური ფანჯარა.
- **პირობითი TPMS ვიზუალიზაცია:** ჩნდება მხოლოდ შეცდომის დროს (სეთინგებში მითითებულ მინიმალურ წნევაზე ჩამოსვლისას).
- **Tesla-ს სტილის Google Maps:** Mapbox სრულად ამოღებულია; ბატარეა `< 20%`-ზე ავტომატურად სთავაზობს უახლოეს დამტენს.
- **ერთიანი მობილური აპი (`/mobile.html`):** QR გენერატორი ამოღებულია — მხოლოდ სკანერი + კოდის შეყვანა + პულტი + MapLink/YouTube გაგზავნა + **Google-ის ორმხრივი ავტო-სინქრონიზაცია**.
- **სრული მედია ეკოსისტემა:** YouTube, YT Music, Live TV/IPTV, Cloud ბიბლიოთეკა, ფლეილისტები, ხმოვანი ასისტენტი, PIN დაცვა და ადმინ-პანელი (`/admin.html`).

## გაშვება
```bash
npm install
cp .env.example .env
npm test
npm start
```
- მანქანის ეკრანი: `http://localhost:3000`
- მობილური აპი / APK WebView: `http://localhost:3000/mobile.html`
- MCU1 Legacy YT Music: `http://localhost:3000/lite.html`
- ადმინ-პანელი: `http://localhost:3000/admin.html` (Default PIN: `1234`)