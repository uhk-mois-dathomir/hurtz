import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FixDemoFleetPhotos1796169600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // TypeORM owns the transaction; keep gallery matching and writes under the same lock.
    await queryRunner.query(`
LOCK TABLE vehicle_images IN SHARE ROW EXCLUSIVE MODE;

-- ============================================================
-- HURTZ - Fix inconsistent demo vehicle images
-- Original migration: 1793617503000-AddDemoFleetPhotos
-- ============================================================

CREATE TEMP TABLE demo_image_fixes
ON COMMIT DROP AS

WITH original_pairs (vehicle_no, first_path, second_path) AS (
    VALUES

    -- Skoda Octavia
    (3,
     '9/9b/Skoda_Octavia_IV_liftback.jpg',
     '2/2e/Skoda_Octavia_IV_1X7A6024.jpg'),

    -- Skoda Superb
    (4,
     '4/40/%C5%A0koda_Superb_III_02.12.17_JM.jpg',
     'b/b2/%C5%A0koda_Superb_III_IAA_2019_JM_0792.jpg'),

    -- Skoda Kamiq
    (5,
     'e/e6/Skoda_Kamiq_%282019%29_Monte_Carlo_1X7A6165.jpg',
     'c/c4/%C5%A0koda_Kamiq_Facelift_IMG_8638.jpg'),

    -- Skoda Karoq
    (6,
     '0/0d/2018_Skoda_Karoq_SE_L_TDi_S-A_1.6_Front.jpg',
     'b/b5/Skoda_Karoq_IMG_0613.jpg'),

    -- Volkswagen Polo
    (8,
     '7/7d/Volkswagen_Polo_VI_%282021%29_IMG_5322.jpg',
     '1/13/Volkswagen_Polo_VI_Flash_Red_%281%29.jpg'),

    -- Volkswagen Golf
    (9,
     'a/ae/Volkswagen_Golf_VIII_1X7A0353.jpg',
     'd/de/Volkswagen_Golf_VIII_1X7A0164.jpg'),

    -- Volkswagen Passat
    (10,
     '8/88/Volkswagen_Passat_%28B8%29_%E2%80%93_front_view_%282017%29.jpg',
     '2/2e/VOLKSWAGEN_PASSAT_VARIANT_%28B8%29_China.jpg'),

    -- Volkswagen T-Roc
    (11,
     '6/62/2018_Volkswagen_T-Roc_Front_%282%29.jpg',
     'e/ef/2018_Volkswagen_T-Roc_SE_TSi_EVO_1.5_Front.jpg'),

    -- Toyota Corolla
    (13,
     '2/24/Toyota_Corolla_Hybrid_CRI_11_2021_1902.jpg',
     '8/8b/Rear_Toyota_Corolla_Hybrid_CRI_09_2021_0780.jpg'),

    -- Toyota RAV4
    (14,
     '6/60/RAV4_Hybrid_CRI_01_2022_3454.jpg',
     'd/d1/Toyota_RAV4_Hybrid_CRI_04_2021_8338.jpg'),

    -- Hyundai i30
    (15,
     '3/30/2024_Hyundai_i30_%28PD%29_DSC_8545.jpg',
     '7/7f/Hyundai_i30_PD_Iron_Gray_%281%29.jpg'),

    -- Skoda Octavia Combi
    (19,
     'd/d0/Skoda_Octavia_IV_Combi_IMG_3538.jpg',
     '6/6e/Skoda_Octavia_Combi_Selection_%28IV%2C_Facelift%29_%E2%80%93_h_13072025.jpg'),

    -- Volkswagen ID.3
    (21,
     '2/22/2020_Volkswagen_ID.3_1st_Front.jpg',
     '4/45/Volkswagen_ID.3_IMG_3484.jpg'),

    -- Volkswagen ID.4
    (22,
     '0/02/2020_Volkswagen_ID.4_Pro_%28Netherlands%29_front_view.jpg',
     '0/04/Volkswagen_ID.4_IMG_2085.jpg'),

    -- Volkswagen Tiguan
    (23,
     '7/72/Volkswagen_Tiguan_III_IMG_8388.jpg',
     'f/fd/Volkswagen_Tiguan_III_IMG_0410.jpg'),

    -- Toyota Aygo X
    (24,
     'a/a2/Toyota_Aygo_X_1X7A0063.jpg',
     'c/c9/Toyota_Aygo_X_Hybrid_IMG_5984.jpg'),

    -- Toyota C-HR
    (25,
     'a/a8/Toyota_C-HR_Hybrid_%28AX20%29_DSC_7239.jpg',
     '3/37/2024_Toyota_C-HR_2.0_HEV_Premiere_Edition_in_Sulfur_Bi-tone_color_%28Front%29.jpg'),

    -- Hyundai Tucson
    (26,
     '5/53/Hyundai_Tucson_%28NX4%2C_SWB%29_PHEV_1X7A1858.jpg',
     '3/37/Hyundai_Tucson_%28NX4%2C_SWB%29_IMG_9135.jpg'),

    -- Hyundai Kona
    (27,
     '8/8f/Hyundai_Kona_SX2_1.6_Premium_HEV_Atlas_White_03.jpg',
     'a/ad/Hyundai_Kona_SX2_1.6_Premium_HEV_Atlas_White.jpg'),

    -- Kia Sportage
    (28,
     'c/c5/Kia_Sportage_%28NQ5%3B_2021%29.jpg',
     'e/e8/Kia_Sportage_%28NQ5%29_Washington_DC_Metro_Area%2C_USA.jpg'),

    -- BMW 320d
    (30,
     '5/57/BMW_G20_%282022%29_IMG_7316.jpg',
     '6/6e/BMW_G20_%282022%29_1X7A6120.jpg'),

    -- Mercedes-Benz C 200
    (31,
     'b/be/Mercedes-Benz_W206_IMG_6380.jpg',
     '2/24/Mercedes-Benz_W206_IMG_5796.jpg'),

    -- Ford Tourneo Custom
    (32,
     '0/02/Ford_Tourneo_Custom_%282023%29_Autofr%C3%BChling_Ulm_IMG_9354.jpg',
     '3/34/Ford_Tourneo_Custom_%282023%29_IMG_9658.jpg'),

    -- Peugeot 308
    (33,
     '9/9b/2022_-_Peugeot_308_III_%28C%29_-_196.jpg',
     '1/1e/2022_-_Peugeot_308_III_%28C%29_-_142.jpg')
),

expected_images AS (
    SELECT
        vehicle_no,

        (
            'c1b88374-398a-4d98-afe2-' ||
            LPAD(vehicle_no::text, 12, '0')
        )::uuid AS vehicle_id,

        'https://upload.wikimedia.org/wikipedia/commons/thumb/'
        || first_path
        || '/1280px-'
        || SPLIT_PART(first_path, '/', 3) AS first_url,

        'https://upload.wikimedia.org/wikipedia/commons/thumb/'
        || second_path
        || '/1280px-'
        || SPLIT_PART(second_path, '/', 3) AS second_url

    FROM original_pairs
)

SELECT
    expected.vehicle_no,
    expected.vehicle_id,
    first_image.id AS first_image_id,
    second_image.id AS second_image_id,
    second_image.url AS second_url,
    second_image.description AS second_description

FROM expected_images expected

JOIN vehicle_images first_image
    ON first_image."vehicleId" = expected.vehicle_id
    AND first_image.position = 0
    AND first_image.url = expected.first_url

JOIN vehicle_images second_image
    ON second_image."vehicleId" = expected.vehicle_id
    AND second_image.position = 1
    AND second_image.url = expected.second_url

-- Protect manually modified galleries.
WHERE (
    SELECT COUNT(*)
    FROM vehicle_images existing
    WHERE existing."vehicleId" = expected.vehicle_id
) = 2;


-- ============================================================
-- 1. Remove inconsistent secondary images
-- ============================================================

DELETE FROM vehicle_images image
USING demo_image_fixes fix
WHERE image.id = fix.second_image_id;


-- ============================================================
-- 2. Volkswagen Polo and BMW
--    Prefer the original second image as the primary image.
--    Preserve the original author and licence information.
-- ============================================================

UPDATE vehicle_images image
SET
    url = fix.second_url,
    description = fix.second_description
FROM demo_image_fixes fix
WHERE image.id = fix.first_image_id
  AND fix.vehicle_no IN (8, 30);


-- ============================================================
-- 3. Toyota Corolla
--    Replace the unavailable original images with a verified
--    Toyota Corolla Hybrid sedan photograph.
-- ============================================================

UPDATE vehicle_images image
SET
    url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7b/2019_Toyota_Corolla_Hybrid_Saloon.jpg/1280px-2019_Toyota_Corolla_Hybrid_Saloon.jpg',

    description = 'Toyota Corolla - photo by Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/), Wikimedia Commons'

FROM demo_image_fixes fix
WHERE image.id = fix.first_image_id
  AND fix.vehicle_no = 13;


-- ============================================================
-- 4. Hyundai Kona
--    Replace hybrid images with the electric version.
-- ============================================================

UPDATE vehicle_images image
SET
    url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/79/Hyundai_Kona_Electric_%28SX2%29_1X7A0862.jpg/1280px-Hyundai_Kona_Electric_%28SX2%29_1X7A0862.jpg',

    description = 'Hyundai Kona Electric - photo by Alexander-93 (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/), Wikimedia Commons'

FROM demo_image_fixes fix
WHERE image.id = fix.first_image_id
  AND fix.vehicle_no = 27;

DROP TABLE demo_image_fixes;
`);
  }

  async down(): Promise<void> {
    // Data correction is intentionally retained: restoring removed photos could overwrite
    // galleries edited since deployment and would reintroduce incorrect images.
  }
}
