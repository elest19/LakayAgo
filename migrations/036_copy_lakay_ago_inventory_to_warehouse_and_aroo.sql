BEGIN;

-- Copy each Lakay Ago production_inventory item to the Warehouse and Aroo locations.
-- Existing (name, location) combinations are left unchanged.
INSERT INTO public.production_inventory (
  name,
  unit,
  stock,
  is_archived,
  location,
  recipe_unit,
  conversion_factor,
  ingredient_category
)
SELECT
  lakay.name,
  lakay.unit,
  0 AS stock, -- STOCK CHANGE: replace 0 with lakay.stock to copy the Lakay Ago quantity.
  lakay.is_archived,
  target.location,
  lakay.recipe_unit,
  lakay.conversion_factor,
  lakay.ingredient_category
FROM public.production_inventory AS lakay
CROSS JOIN (
  VALUES ('Warehouse'::text), ('Aroo'::text)
) AS target(location)
WHERE lakay.location = 'Lakay Ago'
ON CONFLICT (name, location) DO NOTHING;

COMMIT;

-- Verification: item count and total stock per location.
-- SELECT location, count(*) AS item_count, coalesce(sum(stock), 0) AS total_stock
-- FROM public.production_inventory
-- GROUP BY location
-- ORDER BY location;

-- Verification: Lakay Ago items missing from Warehouse or Aroo.
-- SELECT lakay.name,
--        lakay.location AS source_location,
--        target.location AS missing_location
-- FROM public.production_inventory AS lakay
-- CROSS JOIN (VALUES ('Warehouse'::text), ('Aroo'::text)) AS target(location)
-- WHERE lakay.location = 'Lakay Ago'
--   AND NOT EXISTS (
--     SELECT 1
--     FROM public.production_inventory AS copy
--     WHERE copy.name = lakay.name
--       AND copy.location = target.location
--   )
-- ORDER BY lakay.name, missing_location;
