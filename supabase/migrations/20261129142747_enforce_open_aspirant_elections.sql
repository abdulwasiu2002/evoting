-- Keep aspirant application inserts restricted to elections accepting nominations.
-- This backs up the dashboard and registration form filters at the database layer.
CREATE OR REPLACE FUNCTION public.enforce_aspirant_registration_window()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    IF COALESCE(TRIM(NEW.cgpa), '') !~ '^[0-5]([.][0-9]{1,2})?$' THEN
        RAISE EXCEPTION 'CGPA must be a number between 0 and 5.';
    END IF;
    IF TRIM(NEW.cgpa)::NUMERIC > 5.00 THEN
        RAISE EXCEPTION 'CGPA must be a number between 0 and 5.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM public.elections e
         WHERE e.id = NEW.election_id
           AND e.status IN ('scheduled', 'live')
           AND COALESCE(e.aspirant_registration_open, FALSE) = TRUE
    ) THEN
        RAISE EXCEPTION 'Aspirant registration is closed or unavailable for this election.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM public.positions p
         WHERE p.election_id = NEW.election_id
           AND LOWER(TRIM(p.name)) = LOWER(TRIM(NEW.position))
           AND (
               LOWER(COALESCE(NULLIF(TRIM(p.eligible_level), ''), 'all')) = 'all'
               OR LOWER(TRIM(p.eligible_level)) = LOWER(TRIM(NEW.level))
           )
    ) THEN
        RAISE EXCEPTION 'Selected position is not eligible for this student level.';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_aspirant_registration_window() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS aspirants_require_open_registration ON public.aspirants;
CREATE TRIGGER aspirants_require_open_registration
    BEFORE INSERT ON public.aspirants
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_aspirant_registration_window();
