-- Specialisto licencijos numeris tampa neprivalomas: administratorius gali uzregistruoti
-- specialista be licencijos ir irasyti ja veliau. Unikalumo indeksas islieka, todel du
-- specialistai negali tureti to paties numerio, o tusciu (NULL) reiksmiu gali buti kelios.
-- Esami duomenys nekeiciami.
ALTER TABLE "Specialist" ALTER COLUMN "license" DROP NOT NULL;
