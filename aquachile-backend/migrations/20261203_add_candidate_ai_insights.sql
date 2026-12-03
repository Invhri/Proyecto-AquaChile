BEGIN;

ALTER TABLE Candidato
  ADD COLUMN IF NOT EXISTS etiquetas_ia JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS preguntas_ia JSONB DEFAULT '[]'::jsonb;

COMMIT;
