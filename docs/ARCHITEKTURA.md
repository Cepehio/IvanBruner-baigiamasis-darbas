# RehaBook architektūra ir realizacija

## Komponentų atsakomybės

React komponentai valdo formų būseną ir vaizdą. `src/services/api.js` prideda sesijos JWT ir vienodai apdoroja HTTP klaidas. Express maršrutai tikrina laukus, autentifikavimo tarpinė funkcija tikrina JWT bei dabartinę paskyrą, kontroleriai įgyvendina dalykines taisykles. Prisma susieja kontrolerių užklausas su PostgreSQL lentele. Bendra `shared/booking.js` logika taikoma abiejose pusėse.

```mermaid
flowchart TD
  React["React puslapiai"] --> API["Express API"]
  React --> Shared["Bendros rezervacijos taisyklės"]
  API --> Shared
  API --> Prisma["Prisma užklausos"]
  Prisma --> DB[(PostgreSQL)]
  API --> Mail["Vietiniai laiškai arba SMTP"]
  Cron["Priminimų planuoklis (node-cron)"] --> Prisma
  Cron --> Mail
```

Vieši katalogai ir dienos laikų lentelės užklausa pasiekiami be prisijungimo, pastaroji su galiojančiu paciento token, kai taikoma pasirenkama autentifikacija `optionalAuthenticate`, papildomai pažymi laikus, persidengiančius su jo paties vizitais, bet kitų pacientų duomenų neatskleidžia. Vizito įrašymas reikalauja paciento arba administratoriaus teisės. Kūrimo režime sąsają aptarnauja Vite, o `/api` užklausas persiunčia į API, surinktą sąsają (`dist`) gali aptarnauti pats API serveris tuo pačiu adresu, tada statiniai failai teikiami per `express.static`, ne-`/api` keliai grąžina `index.html`, o `helmet` antraštės, įskaitant CSP, galioja ir sąsajai. Vite tarpinė prieiga padeda vietiniam paleidimui, publikuojant sistemą reikia atskirai sukonfigūruoti API maršrutizavimą ir TLS.

## Panaudos atvejai

| Aktorius | Pagrindiniai panaudos atvejai | Kontrolė |
| --- | --- | --- |
| Lankytojas | Peržiūrėti katalogus, pasirinkti laiką, sukurti paciento paskyrą | Viešas katalogas negrąžina prisijungimo laukų |
| Pacientas | Prisijungti, rezervuoti, atšaukti, peržiūrėti istoriją, atsisiųsti PDF | Tik savo duomenys |
| Specialistas | Peržiūrėti savo kalendorių, pildyti vizito aprašą, keisti slaptažodį | Vizitas priskirtas prisijungusiam specialistui |
| Administratorius | Valdyti specialistų, pacientų ir paslaugų katalogus, peržiūrėti vizitus ir suvestines | Administratoriaus rolė |

Pagrindinis panaudos atvejis „Rezervuoti vizitą“ prasideda pasirinkus paslaugą. Pacientas pasirenka konkretų specialistą arba variantą „bet kuris laisvas specialistas“, antruoju atveju sistema rodo laikus, kuriais laisvas bent vienas priimantis specialistas, o konkretų specialistą priskiria rezervacijos metu. Sistema patikrina specialistą ir pasiūlo laisvus laikus. Prieš galutinį pateikimą pacientas turi prisijungti. Sėkmės sąlyga – išsaugotas DB įrašas. Alternatyvos yra klaidinga įvestis (400), nebegaliojanti sesija (401), netinkama rolė (403), užimtumo konfliktas (409) arba ryšio klaida.

## Registracijos veikla

```mermaid
flowchart TD
  A["Pasirinkti paslaugą ir specialistą"] --> B["Patikrinti laisvą laiką"]
  B --> C{"Pacientas prisijungęs?"}
  C -->|Ne| D["Išsaugoti pasirinkimus ir prisijungti"]
  D --> B
  C -->|Taip| E["Pateikti rezervaciją"]
  E --> F{"Intervalas laisvas?"}
  F -->|Ne| B
  F -->|Taip| G["Įrašyti vizitą ir rodyti jo numerį"]
```

## Darbo krūvio paskirstymas (automatinis priskyrimas)

Kai užklausoje nėra `specialistId`, `createVisit()` toje pačioje Serializable transakcijoje kviečia `assignLeastLoadedSpecialist()`: perskaito visus priimančius, tai yra `available` ir nepašalintus, specialistus ir jų neatšauktus tos savaitės vizitus, o `pickLeastLoadedSpecialist()` (`shared/booking.js`) atrenka kandidatus, laisvus visai paslaugos trukmei, ir išrenka vieną pagal tris kriterijus iš eilės, mažiausias tos dienos krūvis minutėmis, mažiausias tos savaitės (pirmadienis–sekmadienis) krūvis minutėmis, mažesnis identifikatorius. Krūvis matuojamas minutėmis, o ne vizitų skaičiumi, kad 30 min. masažas ir 90 min. reabilitacija būtų vertinami pagal faktinį darbo laiką. Algoritmas yra funkcija be DB priklausomybių, todėl testuojamas `tests/booking.test.js`, o visas kelias per API – `server/tests/auto-assign.test.js`. Laisvų laikų užklausa be specialisto `GET /visits/availability?serviceId&date` grąžina laikų sąjungą per visus kandidatus (`availableSlotsAny()`).

```mermaid
flowchart TD
  A["POST /visits be specialistId"] --> B["Priimantys specialistai ir jų savaitės vizitai"]
  B --> C["Atmesti užimtus pasirinktu laiku"]
  C --> D{"Liko kandidatų?"}
  D -->|Ne| E["409: laisvų specialistų nėra"]
  D -->|Taip| F["Mažiausias dienos krūvis min."]
  F --> G["Lygu? Mažiausias savaitės krūvis"]
  G --> H["Lygu? Mažesnis ID"]
  H --> I["Įrašyti vizitą su priskirtu specialistu"]
```

## Priminimai prieš vizitą

`server/src/lib/reminders.js` registruoja `node-cron` užduotį `REMINDER_CRON`, numatyta kasdien 09:00 `Europe/Vilnius`. `sendDueReminders(date)` suranda rytojaus `laukiamas`/`patvirtintas` vizitus su `reminderSentAt IS NULL`, parengia laišką per `mailer.js` ir sąlyginiu `updateMany` pažymi siuntimo laiką, todėl operacija idempotentiška net ir paleidus du procesus. Planuoklis startuoja tik `src/index.js` (ne testuose), rankiniam paleidimui skirta komanda `npm run reminders`.

Sąsaja rodo visą dienos laikų lentelę, užimti laikai, kai specialistas užimtas bent dalį paslaugos trukmės, pritemdyti ir nepasirenkami visiems, o prisijungusio paciento laikai, persidengiantys su jo paties vizitais, pažymėti brūkšniuotu rėmeliu. Tarp laiko patikros ir rezervacijos pateikimo kitas pacientas vis tiek gali pasirinkti tą patį intervalą, todėl sąsajoje parodytas laisvas laikas nėra rezervacijos garantija. Pakartotinė patikra vykdoma serverio transakcijoje. Forma, gavusi 409, atnaujina laikų lentelę ir užimtas laikas tampa pritemdytas.

## Rezervacijos seka

```mermaid
sequenceDiagram
  participant P as Pacientas
  participant U as React forma
  participant A as API
  participant D as PostgreSQL
  P->>U: Patvirtina santrauką
  U->>A: POST vizitas su JWT
  A->>D: Pradeda Serializable transakciją
  A->>D: Perskaito paslaugą ir dalyvių vizitus
  Note over A,D: Be specialistId – priskiriamas mažiausiai apkrautas laisvas specialistas
  alt Intervalas užimtas
    A-->>U: 409 ir priežastis
    U-->>P: Prašo rinktis kitą laiką
  else Intervalas laisvas
    A->>D: Įrašo vizitą ir patvirtina transakciją
    A-->>U: 201 ir vizito duomenys
    U-->>P: Rodo rezervacijos numerį
  end
```

Laiško parengimas pradedamas po transakcijos. SMTP atsakas nėra privaloma vizito išsaugojimo sąlyga. `serializable()` kartoja visą operaciją ne daugiau kaip tris bandymus, jei Prisma grąžina P2034. Kitos klaidos nepaslepiamos kaip konkurencijos konfliktai.

## Duomenų modelis

```mermaid
erDiagram
  Patient ||--o{ Visit : turi
  Specialist ||--o{ Visit : aptarnauja
  Service ||--o{ Visit : pasirenkama
  Patient {
    int id PK
    string email UK
    string passwordHash
    int tokenVersion
    datetime deletedAt
  }
  Specialist {
    int id PK
    string email UK
    string license UK
    boolean available
    int tokenVersion
  }
  Service {
    int id PK
    string name UK
    int price
    int duration
    boolean active
  }
  Visit {
    int id PK
    int patientId FK
    int specialistId FK
    int serviceId FK
    string date
    string time
    int duration
    int price
    string status
    datetime reminderSentAt
  }
```

Tai sutrumpintas loginis modelis, visas fizinis modelis yra `server/prisma/schema.prisma` ir SQL migracijose. Specialisto `license` neprivalomas ir gali būti `NULL`, tačiau įrašyti numeriai unikalūs. Vienas pacientas, specialistas ar paslauga gali turėti daug vizitų, kiekvienas vizitas turi tik po vieną šių ryšių. Kaina laikoma sveikais eurais. Vizito kainos ir trukmės kopijos užfiksuoja rezervavimo metu galiojusias reikšmes, todėl administratoriui pakeitus paslaugos kainą ar trukmę esami vizitai nesikeičia. Paslauga, turinti vizitų, nešalinama, nes išorinis raktas turi `ON DELETE RESTRICT`, vietoje to išjungiamas jos aktyvumas `active` ir ji dingsta iš viešo katalogo bei naujų rezervacijų. 
`date` ir `time` saugomi tekstu (`YYYY-MM-DD`, `HH:mm`), o palyginimams laikas paverčiamas minutėmis. Serveris tikrina realias datas, darbo laiką ir laiko zoną. 

Dalinis unikalus indeksas apriboja specialisto, datos ir pradžios kombinaciją neatšauktiems vizitams. Jis vienas neapsaugo nuo dalinio intervalų persidengimo. Visą intervalą tikrina `createVisit` Serializable transakcijoje. Yra papildomi specialisto ir datos, paciento ir datos, būsenos ir datos indeksai. Atkūrimo raktų maišos turi unikalumo apribojimus, o būsenai, kainai ir trukmei taikomi SQL CHECK apribojimai.

## Svarbiausi moduliai

| Modulis arba funkcija | Įvestis | Veiksmas ir rezultatas |
| --- | --- | --- |
| `bookingError()` | Data, laikas, trukmė, dabartinis momentas | Grąžina klaidos tekstą arba null |
| `availableSlots()` | Data, trukmė, vizitai | Grąžina pradžios laikų masyvą pagal darbo valandas |
| `availableSlotsAny()` | Data, trukmė, vizitai pagal specialistą | Laikų sąjunga, kai tinka bet kuris specialistas |
| `pickLeastLoadedSpecialist()` | Kandidatai su dienos ir savaitės vizitais, laikas, trukmė | Laisvas mažiausiai apkrautas specialistas arba null |
| `sendDueReminders()` | Data (numatyta rytoj) | Išsiunčia priminimus ir pažymi `reminderSentAt`; grąžina suvestinę |
| `services.controller` | Administratoriaus sesija, paslaugos laukai | Kuria, redaguoja, išjungia ir šalina paslaugas; viešam sąrašui atrenka tik aktyvias |
| `overlaps()` | Pradžia, trukmė, esamas vizitas | Tikrina pusiau atvirus intervalus; gretimi vizitai leidžiami |
| `createVisit()` | Validuotas JSON, sesijos tapatybė | Išsaugo serverio patikrintą vizitą arba grąžina klaidą |
| `authenticate()` | Authorization antraštė | Tikrina parašą, rolę, paskyrą ir tokenVersion |
| `resetPassword()` | Raktas, paskyros tipas, naujas slaptažodis | Atomiškai sunaudoja raktą ir panaikina ankstesnes sesijas |
| `BookingPage` | Specialistai, pradinis pasirinkimas | Valdo formos žingsnius, klaidas ir tikros rezervacijos patvirtinimą; parinktis „bet kuris laisvas specialistas“ siunčia užklausą be `specialistId` |
| `Navbar` | Dabartinis puslapis, slinkties būsena | Staliniame vaizde – nuorodų eilutė, siaurame – išskleidžiamas meniu |
| `buildVisitPdf()` | Vizitas, specialisto vardas, šrifto baitai | Sukuria jsPDF dokumentą su puslapiavimu |


