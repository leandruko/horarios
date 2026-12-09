export interface PerfilHorario {
  id: number;
  nombre: string;
  descripcion?: string | null;
  fecha_creacion: string;
  es_activo: boolean;
  total_bloques: number;
  total_ventanas: number;
  score_confort: number;
  score_normativa: number;
}

