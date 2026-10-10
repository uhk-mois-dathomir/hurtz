# Backend: fotografie, sjednané podmínky a automatické příplatky

Všechny REST cesty mají prefix `/api`. Administrátorské cesty vyžadují přihlášeného uživatele s rolí `ADMIN` a existující ochranu Origin pro zápisy.

## Galerie vozidla

- `GET /api/vehicles/:id/images`: veřejná galerie dostupného vozidla.
- `GET /api/fleet/:id/images`: administrátorská galerie, také pro neaktivní auta.
- `PUT /api/fleet/:id/images`: administrátor nahradí kompletní galerii v jedné transakci.

```json
{
  "images": [
    { "url": "https://example.com/auto-zepredu.jpg", "description": "Pohled zepředu" },
    { "url": "https://example.com/interier.jpg", "description": "Interiér" }
  ]
}
```

Odpověď je pole objektů `{ id, url, description, position }`. Pořadí určuje vstupní pole; první obrázek má `position: 0` a slouží jako titulní. Maximum je 20 obrázků, prázdné pole galerii vymaže. Při nahrazení vznikají nová ID. URL musí být absolutní HTTP/HTTPS adresy bez přihlašovacích údajů, nejvýše 2048 znaků. Popis je neprázdný a nejvýše 240 znaků. Backend obrázky nestahuje ani neukládá soubory. Frontend načítá galerii samostatně; hlavní seznam aut tím nemění svůj formát.

## Nastavení sazeb auta

`POST /api/fleet` a `PATCH /api/fleet/:id` přijímají:

```json
{
  "includedKmPerDay": 300,
  "extraKmRate": 5.25,
  "lateReturnHourlyRate": 200
}
```

`includedKmPerDay` je celé číslo 0–1 000 000 nebo `null` pro neomezený nájezd. Sazby jsou nezáporné částky s nejvýše dvěma desetinnými místy, ve stejné měně jako auto. Nulová sazba daný příplatek vypíná. Výchozí hodnoty jsou `null`, `0`, `0`. Změny platí pro nové nabídky a rezervace.

## Sjednaná pravidla rezervace

Cenová nabídka i detail rezervace obsahují `includedKmSnapshot`, `extraKmRateSnapshot` a `lateReturnHourlyRateSnapshot`. Celkový limit kilometrů = denní limit × počet účtovaných dnů `rentalDays`. Kilometry se sdílejí přes celý pronájem; nepřepočítávají se podle skutečné délky ani počtu hodin. `null` znamená neomezené kilometry.

Pravidla jsou součástí `quoteFingerprint`. Po změně pravidel musí zákazník přijmout novou nabídku. Databáze chrání základní cenu, denní sazbu, měnu, počet dnů, kopii auta, sjednané pobočky/názvy a sazby příplatků před změnou. Samostatná existující ochrana nadále chrání sjednanou kauci. Úpravy vyúčtování se provádějí přes příplatky a jejich auditované stornování. Nová ochrana nemění současný mechanismus úprav plánovaného termínu v databázi.

## Automatické příplatky při vrácení

Při `PATCH /api/reservations/admin/:id/return` se zároveň s vrácením auta vytvoří:

- `MILEAGE`: max(0, vrácený tachometr − předaný tachometr − sjednaný limit) × sazba/km.
- `LATE_RETURN`: každá započatá hodina po `endAt` × hodinová sazba, bez toleranční doby.

Příklady: 50 km navíc za 5.25 = 262.50; zpoždění 1 hodina a 1 sekunda za 200/h = 400. Přesné vrácení v termínu je bez časového příplatku. Základní `totalPrice` zůstává stejná, celkový účet tvoří základní cena a aktivní příplatky. Příplatky se zobrazují stávajícími endpointy pro charges a platební výpis.

Příplatek obsahuje `source: RETURN_MILEAGE` nebo `RETURN_LATE`; ruční příplatky mají `source: null`. Souběžné vrácení nevytvoří duplicity. Platí stávající možnost administrátorského storna příplatku. Překročení maximálního účtu 99 999 999.99 skončí validační chybou a vrátí zpět celou transakci včetně stavu a tachometru auta. Nevytvářejte ručně stejné příplatky za nájezd či zpoždění, pokud jsou pro rezervaci zapnuté automatické sazby.

## Historické ověření řidiče

`GET /api/reservations/admin/:id/driver-verification` vrací `{ snapshot }`. Při předání se uloží ID zákazníka, číslo řidičského průkazu, jeho platnost a kategorie, čas a administrátor původního ověření a čas zachycení při předání. Změna profilu ani další vrácení auta tento záznam nepřepíše. Záznam se neposílá v běžných odpovědích rezervací ani MCP; číst ho může jen administrátor.

Před předáním a u starých pronájmů, které už byly předané před migrací, je `snapshot: null`. Historie se nedoplňuje z aktuálních údajů, které nemusejí odpovídat tehdejšímu stavu.

## Migrace

Přibyly tři migrace: `AddAgreedTermsAndDriverHistory`, `AddAutomaticReturnCharges`, `AddVehicleImages`. Stávajícím rezervacím ponechávají neomezené kilometry a nulové automatické sazby. Z kořene projektu se aplikují příkazem `pnpm db:migrate`.
