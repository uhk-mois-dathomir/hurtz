import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExpandDemoFleet1796169601000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // Frozen deployment data; keep future seed changes independent of this migration.
    // TypeORM manages the transaction, including collision failures and the seed lock.
    await queryRunner.query(`
-- Stejny advisory lock jako seedDemoFleet.
SELECT pg_advisory_xact_lock(145843, 20261010);

DO $hurtz$
DECLARE
    r record;
    b record;
    new_id uuid;
    new_vin varchar(17);
    new_plate varchar(20);
    branch_count integer;
    created_count integer := 0;
    image_count integer := 0;
    batch_name constant text := 'demo-fleet-expansion-20261202-v2';
    previous_batch constant text := 'demo-fleet-expansion-20261202';
    previous_completed boolean;
    event_batch text;
    uuid_prefix constant text := 'c1b88374-398a-4d98-afe2-';
    branch_prefix constant text := 'be1378c2-82cc-413b-9430-';
    thumb_prefix constant text := 'https://thumb.wikimedia.org/wikipedia/commons/thumb/';
BEGIN
    IF EXISTS (SELECT 1 FROM database_seeds WHERE name = batch_name) THEN
        RAISE NOTICE 'HURTZ: rozsireni demo flotily uz bylo provedeno.';
        RETURN;
    END IF;

    SELECT EXISTS (SELECT 1 FROM database_seeds WHERE name = previous_batch)
    INTO previous_completed;

    SELECT count(*) INTO branch_count FROM branches
    WHERE id IN ((branch_prefix || '000000000001')::uuid,
                 (branch_prefix || '000000000002')::uuid);

    -- A completed base seed is evidence that these branch UUIDs belong to our demo fleet.
    -- Before the first seed, leave even partially populated databases untouched.
    IF NOT EXISTS (SELECT 1 FROM database_seeds WHERE name = 'demo-fleet') THEN
        RETURN;
    ELSIF branch_count <> 2 THEN
        RAISE EXCEPTION 'HURTZ: chybi jedna nebo obe ocekavane demo pobocky.';
    END IF;

    FOR r IN
        SELECT slot, wmi, make, model, category, transmission, fuel, seats,
               daily_rate, odometer, branch_slot, photo_path, author, license_code, second_path
        FROM (VALUES
            -- slot, WMI, make, model, category, transmission, fuel, seats,
            -- daily rate, odometer, branch slot, photo path, author, license code, second photo path

            -- Renault Clio V: stribrny hatchback, TCe 1.0, manualni konfigurace, 5 mist.
            -- https://commons.wikimedia.org/wiki/File:2019_Renault_Clio_Iconic_TCE_1.0_Front.jpg
            -- https://www.lookers.co.uk/used-car/renault/clio/1-0-tce-100-iconic-5dr/id/755889
            (35, 'VF1', 'Renault', 'Clio 1.0 TCe', 'ECONOMY', 'MANUAL', 'PETROL', 5,
             830, 52600, 1, 'f/f0/2019_Renault_Clio_Iconic_TCE_1.0_Front.jpg',
             'Vauxford', 'BY-SA 4.0', NULL::text),

            -- Nissan Leaf ZE1 2.Zero: cerny, elektricky, 40 kWh, 5 mist.
            -- https://commons.wikimedia.org/wiki/File:2018_Nissan_Leaf_2.Zero_Front.jpg
            -- https://commons.wikimedia.org/wiki/File:2018_Nissan_Leaf_2.Zero_Rear.jpg
            -- https://www.nissan-cdn.net/content/dam/Nissan/gb/brochures/Vehicles/Nissan_LEAF-2018_UK.pdf
            -- Oba snimky: Vauxford, Leamington Spa, 13.3.2018, 08:18:44 a 08:19:26.
            -- Vizualne souhlasi cerna karoserie, kola, chromovane kliky a misto.
            (36, 'SJN', 'Nissan', 'Leaf 40 kWh', 'COMPACT', 'AUTOMATIC', 'ELECTRIC', 5,
             1160, 63200, 1, '9/91/2018_Nissan_Leaf_2.Zero_Front.jpg',
             'Vauxford', 'BY-SA 4.0', 'd/da/2018_Nissan_Leaf_2.Zero_Rear.jpg'),

            -- Dacia Duster I facelift: tmave seda, 1.5 dCi 4x2, manual, 5 mist.
            -- https://commons.wikimedia.org/wiki/File:2017_Dacia_Duster_Ambiance_DCi_4X2_1.5_Front.jpg
            -- https://www.lacentrale.fr/fiche-technique-voiture-dacia-duster-(2)%2B1.5%2Bdci%2B110%2Bfap%2Bambiance%2B4x2%2Beuro6-2017.html?modelCom=duster&version-id=17670482
            (37, 'UU1', 'Dacia', 'Duster 1.5 dCi', 'SUV', 'MANUAL', 'DIESEL', 5,
             1450, 89400, 1, 'd/dd/2017_Dacia_Duster_Ambiance_DCi_4X2_1.5_Front.jpg',
             'Vauxford', 'BY-SA 4.0', NULL),

            -- Mazda MX-5 ND: modry roadster, 2.0 Skyactiv-G, 6st. manual, 2 mista.
            -- https://commons.wikimedia.org/wiki/File:Mazda_MX-5_2.0_Skyactiv_G-160_(2019)_(53334142004).jpg
            -- https://www.sauto.cz/katalog-modelu/118-mazda/1179-mx-5/4395-mx-5-iv-nd/23233-20-skyactiv-g
            -- PREMIUM je nejblizsi dostupna kategorie (SPORT v aplikaci neexistuje).
            (38, 'JMZ', 'Mazda', 'MX-5 2.0 Skyactiv-G', 'PREMIUM', 'MANUAL', 'PETROL', 2,
             2560, 47300, 1, 'c/c3/Mazda_MX-5_2.0_Skyactiv_G-160_%282019%29_%2853334142004%29.jpg',
             'Charles', 'BY 2.0', NULL),

            -- Fiat 500: bila, Rockstar 1.2 benzin, manualni konfigurace, 4 mista.
            -- https://commons.wikimedia.org/wiki/File:2019_FIAT_500_Rockstar_-_1242cc_1.2_(69PS)_Petrol_-_White_-_06-2024,_Front.jpg
            -- https://www.largus.fr/fiche-technique/Fiat/500/I/2019/Berline%2B3%2BPortes/12%2B8v%2B69ch%2BS%26S%2BRockstar-2107758.html
            (39, 'ZFA', 'Fiat', '500 1.2 Rockstar', 'ECONOMY', 'MANUAL', 'PETROL', 4,
             830, 41900, 2, '1/17/2019_FIAT_500_Rockstar_-_1242cc_1.2_%2869PS%29_Petrol_-_White_-_06-2024%2C_Front.jpg',
             'Harvey Bold', 'BY 4.0', NULL),

            -- Honda Jazz IV: bila, 1.5 i-MMD e:HEV, automaticky pohon, 5 mist.
            -- https://commons.wikimedia.org/wiki/File:2020_Honda_Jazz_SE_i-MMD_CVT_1.5_Front.jpg
            -- https://hondanews.eu/cz/cs/cars/media/pressreleases/302579/honda-jazz-a-crosstar-2020
            (40, 'JHM', 'Honda', 'Jazz 1.5 e:HEV', 'ECONOMY', 'AUTOMATIC', 'HYBRID', 5,
             900, 38600, 2, 'c/c1/2020_Honda_Jazz_SE_i-MMD_CVT_1.5_Front.jpg',
             'Vauxford', 'BY-SA 4.0', NULL),

            -- Suzuki Swift SZ-L: cerveny, tridverovy hatchback, 1.2 benzin, manual, 4 mista.
            -- https://commons.wikimedia.org/wiki/File:2017_Suzuki_Swift_SZ-L_1.2_Front.jpg
            -- https://trackssuzuki.co.uk/wp-content/uploads/2022/09/Swift-SZ-L-2016-2017.pdf
            -- https://www.usedcarsni.com/2017-Suzuki-Swift-1-2-SZ-L-Hatchback-3dr-Petrol-Manual-Euro-6-94-ps-415925764
            (41, 'TSM', 'Suzuki', 'Swift 1.2 SZ-L', 'ECONOMY', 'MANUAL', 'PETROL', 4,
             690, 72400, 2, 'e/e5/2017_Suzuki_Swift_SZ-L_1.2_Front.jpg',
             'Vauxford', 'BY-SA 4.0', NULL),

            -- Tesla Model 3 Highland: Ultra Red, elektricky, 5 mist.
            -- https://commons.wikimedia.org/wiki/File:2024_Tesla_Model_3.jpg
            -- https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/tesla/model-3/1generation-facelift/329535/
            -- Konkretni kapacitu baterie ani verzi RWD/AWD netvrdime (z fotografie neurcitelne).
            (42, '5YJ', 'Tesla', 'Model 3', 'PREMIUM', 'AUTOMATIC', 'ELECTRIC', 5,
             2560, 21300, 2, '5/5f/2024_Tesla_Model_3.jpg',
             'Lcaa9', 'BY-SA 4.0', NULL),

            -- Citroen Berlingo III: tmave sedy nakladni furgon, 1.6 BlueHDi, 3 mista.
            -- https://commons.wikimedia.org/wiki/File:2019_Citroen_Berlingo_1000_Enterprise_BlueHDi_1.6_Front.jpg
            -- https://roydonservicestation.co.uk/product/2019-19-citroen-berlingo-1-6-bluehdi-1000-enterprise-m-panel-van-5dr-diesel-manual-swb-euro-6-s-s-100-ps-33k/
            (43, 'VF7', 'Citroën', 'Berlingo 1.6 BlueHDi Van', 'VAN', 'MANUAL', 'DIESEL', 3,
             1990, 87500, 1, '7/7f/2019_Citroen_Berlingo_1000_Enterprise_BlueHDi_1.6_Front.jpg',
             'Vauxford', 'BY-SA 4.0', NULL),

            -- Mercedes-Benz Sprinter III: stribrny vysoky nakladni furgon, 2.1 CDI, 3 mista.
            -- https://commons.wikimedia.org/wiki/File:2018_Mercedes-Benz_Sprinter_314_CDi_2.1_Front.jpg
            -- https://www.gumtree.com/p/vans/mercedes-benz-sprinter-2.1-314-cdi-fwd-l2-h2-euro-6-5dr-panel-van-diesel-manual/1803840248
            (44, 'WDB', 'Mercedes-Benz', 'Sprinter 314 CDI Van', 'VAN', 'MANUAL', 'DIESEL', 3,
             2200, 118400, 1, 'b/b1/2018_Mercedes-Benz_Sprinter_314_CDi_2.1_Front.jpg',
             'Vauxford', 'BY-SA 4.0', NULL),

            -- Volkswagen Transporter T6.1: bily nakladni furgon T28 Highline, 2.0 TDI, 3 mista.
            -- https://commons.wikimedia.org/wiki/File:2020_Volkswagen_Transporter_6.1_Highline_T28_TDi_2.0_Front.jpg
            -- https://www.tawmotorcentre.co.uk/used/vans/used-volkswagen-transporter-barnstaple-devon-8243577
            -- https://www.sandjcars.co.uk/used-volkswagen-transporter-ely-cambridgeshire-8195471
            (45, 'WV1', 'Volkswagen', 'Transporter T6.1 2.0 TDI Van', 'VAN', 'MANUAL', 'DIESEL', 3,
             2130, 76800, 2, '0/0e/2020_Volkswagen_Transporter_6.1_Highline_T28_TDi_2.0_Front.jpg',
             'Vauxford', 'BY-SA 4.0', NULL),

            -- Ford Transit Custom: modry furgon, 2.0 diesel, automat, konfigurace se 3 misty.
            -- https://commons.wikimedia.org/wiki/File:Ford_Transit_Custom_2.0_TDCi_(2020)_(52097236339).jpg
            -- https://www.localcars4sale.co.uk/listings/2020-20-ford-transit-custom-2.0-310-ecoblue-sport-panel-van-5dr-diesel-auto-l1-h1-euro-6-%28s-s%29-%28185-ps%29/213134/
            (46, 'WF0', 'Ford', 'Transit Custom 2.0 EcoBlue Van', 'VAN', 'AUTOMATIC', 'DIESEL', 3,
             2200, 92400, 2, 'd/d5/Ford_Transit_Custom_2.0_TDCi_%282020%29_%2852097236339%29.jpg',
             'Charles', 'BY 2.0', NULL)
        ) AS d(slot, wmi, make, model, category, transmission, fuel, seats,
               daily_rate, odometer, branch_slot, photo_path, author, license_code, second_path)
        ORDER BY slot
    LOOP
        -- Pokud puvodni davka probehla, neobnovovat ani auta mezitim smazana administratorem.
        IF previous_completed AND r.slot <= 42 THEN
            CONTINUE;
        END IF;
        event_batch := CASE WHEN r.slot <= 42 THEN previous_batch ELSE batch_name END;
        new_id := (uuid_prefix || lpad(r.slot::text, 12, '0'))::uuid;
        new_vin := r.wmi || '26HRTZ' || lpad(r.slot::text, 8, '0');
        new_plate := '1H0 ' || lpad((r.slot + 100)::text, 4, '0');

        -- Nezamaskovat kolizi VIN/SPZ s jinym vozidlem.
        IF EXISTS (SELECT 1 FROM vehicles v WHERE v.id <> new_id
                   AND (v.vin = new_vin OR v."registrationPlate" = new_plate)) THEN
            RAISE EXCEPTION 'HURTZ: kolize VIN/SPZ u demo slotu %', r.slot;
        END IF;

        IF EXISTS (SELECT 1 FROM vehicles v WHERE v.id = new_id) THEN
            -- Pri spusteni po aktualizovanem seedu zachovat vsechny existujici zaznamy.
            -- Stejne UUID bez seed udalosti povazovat za kolizi, nikoli za nase auto.
            IF NOT EXISTS (SELECT 1 FROM vehicle_events e WHERE e."vehicleId" = new_id
                           AND e."eventType" = 'VEHICLE_CREATED'
                           AND e.metadata->>'source' = 'demo-fleet-seed') THEN
                RAISE EXCEPTION 'HURTZ: kolize UUID u demo slotu %', r.slot;
            END IF;
            CONTINUE;
        END IF;

        SELECT id, name, latitude, longitude, "isActive" INTO STRICT b FROM branches
        WHERE id = (branch_prefix || lpad(r.branch_slot::text, 12, '0'))::uuid
        FOR SHARE;
        IF NOT b."isActive" THEN
            RAISE EXCEPTION 'HURTZ: demo pobocka % je neaktivni.', b.name;
        END IF;

        INSERT INTO vehicles (id, make, model, "registrationPlate", vin, category,
                              transmission, "fuelType", seats, "dailyRate", currency,
                              status, "isActive", "odometerKm", "branchId", "branchName",
                              latitude, longitude)
        VALUES (new_id, r.make, r.model, new_plate, new_vin, r.category,
                r.transmission, r.fuel, r.seats, r.daily_rate, 'CZK',
                'AVAILABLE', true, r.odometer, b.id, b.name, b.latitude, b.longitude);

        -- Jen pro prave vlozene vozidlo. Pozice 0 = hlavni fotografie.
        INSERT INTO vehicle_images ("vehicleId", url, position, description)
        SELECT new_id,
               thumb_prefix || p.path || '/1280px-' || split_part(p.path, '/', 3),
               p.position,
               r.make || ' ' || r.model || ' – photo by ' || r.author || ' (CC ' ||
               r.license_code || ', https://creativecommons.org/licenses/' ||
               CASE r.license_code WHEN 'BY-SA 4.0' THEN 'by-sa/4.0/'
                                   WHEN 'BY 4.0' THEN 'by/4.0/'
                                   WHEN 'BY 2.0' THEN 'by/2.0/' END || '), Wikimedia Commons'
        FROM (VALUES (0, r.photo_path), (1, r.second_path)) AS p(position, path)
        WHERE p.path IS NOT NULL;

        image_count := image_count + CASE WHEN r.second_path IS NULL THEN 1 ELSE 2 END;

        -- Stejna historie jako u puvodniho seedu; navic oznaceni teto davky.
        INSERT INTO vehicle_events ("vehicleId", "eventType", "actorUserId", status,
                                    "odometerKm", "branchName", latitude, longitude, metadata)
        VALUES (new_id, 'VEHICLE_CREATED', NULL, 'AVAILABLE', r.odometer, b.name,
                b.latitude, b.longitude,
                jsonb_build_object('source', 'demo-fleet-seed', 'batch', event_batch));
        created_count := created_count + 1;
    END LOOP;

    INSERT INTO database_seeds (name) VALUES (previous_batch) ON CONFLICT (name) DO NOTHING;
    INSERT INTO database_seeds (name) VALUES (batch_name);
    RAISE NOTICE 'HURTZ: pridano % vozidel, % fotografii.', created_count, image_count;
END;
$hurtz$;
`);
  }

  async down(): Promise<void> {
    // Retain deployed fleet data: vehicles may already have bookings, operational history
    // and administrator changes. Rolling back application code must not delete them.
  }
}
