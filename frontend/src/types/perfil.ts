export type EstadoVersionHorario = 'BORRADOR' | 'EN_REVISION' | 'OFICIAL' | 'AUTO_RESPALDO' | 'ARCHIVADA';

export interface PerfilHorario {
  id: number;
  codigo_version?: string | null;
  nombre: string;
  descripcion?: string | null;
  estado?: EstadoVersionHorario | string | null;
  notas_cambio?: string | null;
  es_automatico?: boolean;
  origen_version?: string | null;
  fecha_creacion: string;
  es_activo: boolean;
  total_bloques: number;
  total_ventanas: number;
  score_confort: number;
  score_normativa: number;
}
