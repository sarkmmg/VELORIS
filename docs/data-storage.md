# TeslaMedia — სად ინახება მონაცემები (Firebase-ის ბოლო მდგომარეობა)

## მთავარი წესი
ბრაუზერი **არასოდეს** წერს Firebase-ში პირდაპირ. ყველაფერი გადის სერვერზე (`https://teslamedia.onrender.com/api/...`),
სერვერი Firebase Realtime Database-ში წერს service-account-ით. Realtime Database-ის წესები: `.read:false, .write:false`
(სერვერს ეს წესები არ ეხება). მობილური აპიც იგივე API-ს უნდა იყენებდეს, Firebase-ს პირდაპირ არ უნდა უკავშირდებოდეს.

## კონფიგურაცია (Render → Environment)
- `FIREBASE_DB_URL` — `https://t-you-8ea41-default-rtdb.europe-west1.firebasedatabase.app`
- `FIREBASE_SERVICE_ACCOUNT` — service-account JSON (მხოლოდ Render-ში, არასდროს Git-ში/ჩატში)
- `ADMIN_EMAIL` (ნაგულისხმევი sarkmmg@gmail.com), `YOUTUBE_API_KEY` (არასავალდებულო)
- ცვლადების გარეშე სერვერი მეხსიერებაში მუშაობს და გადატვირთვისას მონაცემები იკარგება.

## ავტორიზაცია
Google OAuth Client ID `92092012239-hb25gdiqpfbkmifckm5qvmpgo12ms05m.apps.googleusercontent.com`
(Authorized JavaScript origin: `https://teslamedia.onrender.com`). მობილური აპი იგივე Google access token-ს უგზავნის სერვერს:
`Authorization: Bearer <token>`. uid = ელფოსტის sha256-ის პირველი 24 hex სიმბოლო.

## Firebase-ში რა ინახება (სერვერის მიერ)
| გზა | შინაარსი |
|---|---|
| `users/{uid}` | პროფილი, მანქანა, თანხმობა მდებარეობაზე, ბოლო პოზიცია/სიჩქარე, ban/ქულები |
| `lb/{metric}/{uid}` | ლიდერბორდი (0-100, 0-200, 100-200) |
| `friends/{uid}/{friendUid}`, `codes/{code}` | მეგობრები და მეგობრობის კოდები |
| `inbox/{uid}`, `unread/{uid}/{from}` | შეტყობინებები (DM, ადმინის შეტყობინებები, ზარი) |
| `chat` | საერთო ჩატი (ნაგულისხმევად გამორთულია) |
| `listen/{host}` | ერთად მოსმენა (ტრეკი, პოზიცია, სტუმრები) |
| `meet/{id}`, `meetBy/{uid}` | შეხვედრა (მდებარეობები, დათქმული ადგილი) |
| `feedback`, `feedbackBy/{uid}`, `faq` | საჩივრები/შეთავაზებები/კითხვები და FAQ |
| `violations`, `appeals`, `mutes`, `blocks`, `broadcasts`, `audit`, `config` | ადმინის მხარე |
| `vehicles/{VIN}/telemetry` | მანქანის ტელემეტრია Android BLE აპიდან (იგივე ფორმატი, რასაც `GET /api/tesla/data` აბრუნებს) |
| `vehicleOwner/{VIN}` , `userVehicle/{uid}` | ვინ არის მანქანის მფლობელი (პირველი ჩამწერი) და ბოლო მანქანა მომხმარებლის |
| pair მონაცემები (`/api/pair/*`) | ტელეფონი ↔ მანქანის დაწყვილება, ბრძანებები, სინქრონი |

## ბრაუზერში (localStorage) რა რჩება
პარამეტრები (`teslamedia_settings_v2`), Google სესია (`teslamedia_google_auth_v1`), დაწყვილების კოდი, მოსმენის ისტორია,
რიგი, ბოლო მიმართულებები. ეს მონაცემები სხვა მოწყობილობაზე არ გადადის.

## მობილური აპისთვის
- ყველა მოთხოვნა: `https://teslamedia.onrender.com/api/...` + Bearer Google token.
- `GET /api/me/hello` გვიბრუნებს კონფიგურაციას (`config.social` და სხვ.).
- Teslemetry-ს ტოკენი სერვერზე გადის (`/api/tesla/data`), აპში არ ინახება.

## ტელემეტრიის API (Android BLE აპისთვის)
- **ჩაწერა:** `POST /api/me/vehicle/telemetry`, Header `Authorization: Bearer <Google access token>`, JSON:
  `{ "vin":"<17 სიმბოლო>", "battery":78, "rangeKm":380, "odometerKm":12450, "charging":{"state":"Charging","powerKw":11,"minutesToFull":42,"limit":90}, "insideTemp":21, "outsideTemp":5, "locked":true, "sentry":false, "tires":{"fl":2.9,"fr":2.9,"rl":2.8,"rr":2.9}, "software":"2025.2.6", "updatedAt":1733400000000 }`
  პასუხი: `{ok:true, vin, updatedAt}`. მანქანის მფლობელი ხდება პირველი, ვინც ჩაწერს; სხვა ანგარიში 403-ს მიიღებს. ლიმიტი 30 მოთხოვნა / 10 წმ.
- **წაკითხვა:** `GET /api/tesla/data[?vin=...]` იგივე Bearer-ით (x-tesla-token-ის გარეშე). პასუხი: ზემოთ მოცემული ველები პირდაპირ ობიექტში + `ok`, `vin`, `data` (იგივე ობიექტი).
- მანქანის მიმდევრობაში TeslaMedia-ს მთავარი გვერდი ამ წყაროს ავტომატურად იყენებს, თუ Google-ით ხარ შესული და Teslemetry/Firebase-ის ხელით მისამართი არ არის მითითებული.

## ტელემეტრია QR/კოდით დაწყვილებით (Google-ის გარეშე) — რეკომენდებული Android BLE აპისთვის
1. აპი სკანერით კითხულობს მანქანის QR-ს: `https://teslamedia.onrender.com/?pair=TM-1234&k=<24 hex>`.
2. `POST /api/pair/join` JSON `{ "code":"TM-1234", "key":"<k>", "deviceId":"<ტელეფონის უნიკალური id>" }` → `{ ok, token }`.
3. ყოველ ახალ ტელემეტრიაზე (≤ 1 / 20 წმ): `POST /api/pair/vehicle`, Header `X-Pair-Token: <token>`, `X-Pair-Code: TM-1234`, JSON იგივე ფორმატით (`vin` აუცილებელია).
4. მანქანის ბრაუზერი მონაცემს დაუყოვნებლივ იღებს (poll). თუ ოთახს Mail აქვს (მანქანა Google-ით შესული), ტელემეტრია სერვერის მიერ ბაზაშიც ინახება: `vehicles/<VIN>/telemetry`.
5. 401 = ოთახი აღარ არსებობს (სერვერის გადატვირთვა/6 საათი უმოქმედობა) → აპმა თავიდან უნდა დაასკანეროს QR.
აპში Firebase-ის არანაირი მისამართი, გასაღები ან Secret არ ინახება.
