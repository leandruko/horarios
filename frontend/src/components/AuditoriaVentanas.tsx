'use client';

import React, { useState, useMemo } from 'react';
import toast from 'react-hot-toast';
import {
  GenerarHorarioResponse,
  HorarioItemDetallado,
  Profesor,
  formatearMinutos,
} from '../types/horario';

interface AuditoriaVentanasProps {
  data: GenerarHorarioResponse | null;
  profesores?: Profesor[];
  apiBaseUrl?: string;
  onIrAGrilla?: (profesorId?: number) => void;
  onImprimirDocente?: (profesorId: number) => void;
  onRecargar?: () => void | Promise<void>;
}

const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

const BLOQUES_DIURNOS = [
  'Bloque 1 (08:00 - 08:45)',
  'Bloque 2 (08:45 - 09:30)',
  'Bloque 3 (09:50 - 10:35)',
  'Bloque 4 (10:35 - 11:20)',
  'Bloque 5 (11:40 - 12:25)',
  'Bloque 6 (12:25 - 13:10)',
  'Bloque 7 (13:55 - 14:40)',
  'Bloque 8 (14:40 - 15:25)',
  'Bloque 9 (15:25 - 16:10)',
  'Bloque 10 Tarde (16:10 - 16:55)',
];

export const BLOQUE_CONSEJO_PROFESORES = 'Consejo de Profesores (16:30 - 18:30)';
export const BLOQUE_CONSEJO_PARVULARIA = 'Consejo Técnico Parvularia (15:55 - 17:00)';

const BLOQUES_EPJA = [
  'Bloque 11 EPJA (17:00 - 18:30)',
  'Bloque 12 EPJA (18:40 - 20:10)',
  'Bloque 13 EPJA (20:20 - 21:50)',
];

const BLOQUES_ORDENADOS = [...BLOQUES_DIURNOS, BLOQUE_CONSEJO_PARVULARIA, BLOQUE_CONSEJO_PROFESORES, ...BLOQUES_EPJA];

export interface DetalleDiaVentana {
  dia: string;
  totalBloquesClase: number;
  primerBloqueIdx: number;
  ultimoBloqueIdx: number;
  primerBloqueNombre: string;
  ultimoBloqueNombre: string;
  ventanas: {
    idx: number;
    bloque: string;
    esEsperaEpja: boolean;
  }[];
  actividades: HorarioItemDetallado[];
}

export interface AnalisisDocenteVentana {
  profesorId: number;
  nombre: string;
  tipo: string;
  horasContrato: number;
  jornadaLaboral: string;
  beneficioEpjaActivo: boolean;
  ingresoTardioRespetado: boolean;
  primerIngresoDiaMasTemprano: string;
  diasTrabajados: number;
  diasLibresCompletos: number;
  totalVentanasBloques: number;
  totalMinutosVentanas: number;
  tieneEsperaEpja: boolean;
  maxVentanasUnSoloDia: number;
  diaConPeorVentana: string;
  scoreConfort: number; // 0 - 100
  nivelConfort: 'optimo' | 'moderado' | 'critico';
  detallesPorDia: DetalleDiaVentana[];
  sugerencias: string[];
}

export const AuditoriaVentanas: React.FC<AuditoriaVentanasProps> = ({
  data,
  profesores: profesoresProp,
  apiBaseUrl = '/api-backend',
  onIrAGrilla,
  onImprimirDocente,
  onRecargar,
}) => {
  const [profesoresLocales, setProfesoresLocales] = useState<Profesor[]>([]);
  const [filtroTexto, setFiltroTexto] = useState<string>('');
  const [filtroNivel, setFiltroNivel] = useState<'todos' | 'critico' | 'moderado' | 'optimo' | 'epja'>('todos');
  const [profesorExpandido, setProfesorExpandido] = useState<number | null>(null);
  const [compactandoId, setCompactandoId] = useState<number | null>(null);
  const [compactandoTodos, setCompactandoTodos] = useState<boolean>(false);

  const handleCompactarProfesor = async (profesorId: number, nombre: string) => {
    const toastId = toast.loading(`Ajustando y compactando horario de ${nombre}...`);
    try {
      setCompactandoId(profesorId);
      const res = await fetch(`${apiBaseUrl}/profesores/${profesorId}/compactar-ventanas`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.detail || 'Error al compactar ventanas');
      }
      if (json.ventanas_cerradas > 0) {
        toast.success(json.message || `¡Ventanas cerradas exitosamente!`, { id: toastId, duration: 4500 });
        if (onRecargar) await onRecargar();
      } else {
        toast(json.message || `No se detectaron ventanas modificables.`, { id: toastId });
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con el servidor', { id: toastId });
    } finally {
      setCompactandoId(null);
    }
  };

  const handleCompactarTodos = async () => {
    if (resumenGlobal.totalVentanas === 0) {
      toast.success('¡Excelente! La planta docente ya se encuentra en su distribución más óptima con 0 ventanas.');
      return;
    }
    const toastId = toast.loading('Compactando ventanas de todos los docentes...');
    try {
      setCompactandoTodos(true);
      const res = await fetch(`${apiBaseUrl}/profesores/compactar-ventanas-todos`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.detail || 'Error al compactar ventanas');
      }
      if (json.total_ventanas_cerradas > 0) {
        toast.success(json.message, { id: toastId, duration: 5000 });
        if (onRecargar) await onRecargar();
      } else {
        toast(json.message || 'La planta docente ya se encuentra en su distribución más compacta.', { id: toastId });
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con el servidor', { id: toastId });
    } finally {
      setCompactandoTodos(false);
    }
  };

  // Cargar profesores si no vienen en props
  React.useEffect(() => {
    if (profesoresProp && profesoresProp.length > 0) {
      setProfesoresLocales(profesoresProp);
      return;
    }
    fetch(`${apiBaseUrl}/profesores`)
      .then((r) => (r.ok ? r.json() : []))
      .then((profs) => {
        if (Array.isArray(profs)) setProfesoresLocales(profs);
      })
      .catch(() => {});
  }, [apiBaseUrl, profesoresProp]);

  const profesores = profesoresProp && profesoresProp.length > 0 ? profesoresProp : profesoresLocales;

  // Análisis algorítmico de ventanas para cada profesor
  const analisis = useMemo<AnalisisDocenteVentana[]>(() => {
    if (!data?.horarios || data.horarios.length === 0 || profesores.length === 0) {
      return [];
    }

    const mapaHorariosPorProf = new Map<number, HorarioItemDetallado[]>();
    profesores.forEach((p) => mapaHorariosPorProf.set(p.id, []));

    data.horarios.forEach((item) => {
      if (item.profesor_regular_id && mapaHorariosPorProf.has(item.profesor_regular_id)) {
        mapaHorariosPorProf.get(item.profesor_regular_id)!.push(item);
      }
      if (item.profesor_pie_id && mapaHorariosPorProf.has(item.profesor_pie_id)) {
        mapaHorariosPorProf.get(item.profesor_pie_id)!.push(item);
      }
    });

    const resultados: AnalisisDocenteVentana[] = [];

    profesores.forEach((prof) => {
      const itemsDocente = mapaHorariosPorProf.get(prof.id) || [];
      const detallesDias: DetalleDiaVentana[] = [];

      let totalVentanas = 0;
      let tieneEpja = false;
      let maxVentanasDia = 0;
      let peorDia = 'Ninguno';
      let minIdxGlobal = 999;

      DIAS_SEMANA.forEach((dia) => {
        const actsDia = itemsDocente.filter((h) => h.dia === dia);
        if (actsDia.length === 0) {
          detallesDias.push({
            dia,
            totalBloquesClase: 0,
            primerBloqueIdx: -1,
            ultimoBloqueIdx: -1,
            primerBloqueNombre: '—',
            ultimoBloqueNombre: '—',
            ventanas: [],
            actividades: [],
          });
          return;
        }

        // 1. Actividades diurnas en BLOQUES_DIURNOS (índices 0 a 9)
        const diurnosOcupados = actsDia
          .map((a) => BLOQUES_DIURNOS.findIndex((b) => b === a.bloque || b.startsWith(a.bloque.split('(')[0].trim())))
          .filter((idx) => idx >= 0);

        const tieneConsejoGeneral = actsDia.some((a) => a.bloque === BLOQUE_CONSEJO_PROFESORES);
        const tieneConsejoParvularia = actsDia.some((a) => a.bloque === BLOQUE_CONSEJO_PARVULARIA);
        const tieneEpjaHoy = actsDia.some((a) => a.bloque.includes('EPJA'));

        if (diurnosOcupados.length === 0 && !tieneConsejoGeneral && !tieneConsejoParvularia && !tieneEpjaHoy) {
          return;
        }

        const minIdx = diurnosOcupados.length > 0 ? Math.min(...diurnosOcupados) : 0;
        const maxIdx = diurnosOcupados.length > 0 ? Math.max(...diurnosOcupados) : 0;
        if (diurnosOcupados.length > 0 && minIdx < minIdxGlobal) {
          minIdxGlobal = minIdx;
        }

        const ventanasDia: { idx: number; bloque: string; esEsperaEpja: boolean }[] = [];

        // A. Huecos internos entre bloques diurnos de clases
        if (diurnosOcupados.length > 0) {
          for (let i = minIdx; i < maxIdx; i++) {
            if (!diurnosOcupados.includes(i)) {
              ventanasDia.push({
                idx: i,
                bloque: BLOQUES_DIURNOS[i] || `Bloque ${i + 1}`,
                esEsperaEpja: false,
              });
            }
          }

          // B. Martes: Espera antes del Consejo de Profesores (16:30 hrs)
          // El Bloque 9 termina a las 16:10. Los 20 minutos (16:10 a 16:30) son el receso previo al Consejo.
          // Si el docente termina en Bloque 7 o antes, tiene ventanas de espera antes del Consejo.
          if (dia === 'Martes' && tieneConsejoGeneral) {
            if (maxIdx < 8) {
              for (let i = maxIdx + 1; i <= 8; i++) {
                ventanasDia.push({
                  idx: i,
                  bloque: BLOQUES_DIURNOS[i] || `Bloque ${i + 1}`,
                  esEsperaEpja: false,
                });
              }
            }
          }
        }

        // C. EPJA: Solo si el docente efectivamente tiene clases EPJA en su horario hoy
        if (tieneEpjaHoy && diurnosOcupados.length > 0) {
          tieneEpja = true;
          const ultDiurno = Math.max(...diurnosOcupados);
          for (let i = ultDiurno + 1; i < 10; i++) {
            ventanasDia.push({
              idx: i,
              bloque: BLOQUES_DIURNOS[i],
              esEsperaEpja: true,
            });
          }
        }

        if (ventanasDia.length > maxVentanasDia) {
          maxVentanasDia = ventanasDia.length;
          peorDia = dia;
        }

        totalVentanas += ventanasDia.length;

        detallesDias.push({
          dia,
          totalBloquesClase: actsDia.length,
          primerBloqueIdx: minIdx,
          ultimoBloqueIdx: maxIdx,
          primerBloqueNombre: diurnosOcupados.length > 0 ? (BLOQUES_DIURNOS[minIdx]?.split('(')[0].trim() || '') : (tieneConsejoGeneral ? 'Consejo' : ''),
          ultimoBloqueNombre: diurnosOcupados.length > 0 ? (BLOQUES_DIURNOS[maxIdx]?.split('(')[0].trim() || '') : (tieneConsejoGeneral ? 'Consejo' : ''),
          ventanas: ventanasDia,
          actividades: actsDia,
        });
      });

      const diasTrabajados = detallesDias.filter((d) => d.totalBloquesClase > 0).length;
      const diasLibres = 5 - diasTrabajados;

      // EPJA solo aplica si el docente efectivamente tiene clases EPJA asignadas en su horario
      const tieneClasesEpjaReal = itemsDocente.some((h) => h.bloque.includes('EPJA'));
      const esDocenteEpja = tieneClasesEpjaReal;
      const beneficioActivo = esDocenteEpja && prof.beneficio_epja_ingreso_tardio === true;
      const ingresoTardioRespetado = esDocenteEpja && minIdxGlobal >= 2;
      const primerIngresoStr = minIdxGlobal < 999 ? (BLOQUES_DIURNOS[minIdxGlobal]?.split('(')[0].trim() || '—') : '—';

      // Cálculo de Puntuación de Confort Docente (100 puntos base)
      let score = 100;
      score -= totalVentanas * 6; // cada bloque de ventana resta 6 pts
      if (tieneClasesEpjaReal && !ingresoTardioRespetado) score -= 25; // espera tardía a EPJA sin beneficio de entrada tardía resta 25 pts
      else if (esDocenteEpja && ingresoTardioRespetado) score -= 5;
      if (maxVentanasDia >= 3) score -= 12; // tener 3+ ventanas en un solo día penaliza
      if (score < 10) score = 10;

      let nivel: 'optimo' | 'moderado' | 'critico' = 'optimo';
      if (score < 65 || totalVentanas >= 4 || (tieneClasesEpjaReal && !ingresoTardioRespetado)) {
        nivel = 'critico';
      } else if (score < 85 || totalVentanas >= 2) {
        nivel = 'moderado';
      }

      // Generar sugerencias pedagógicas
      const sugerencias: string[] = [];
      if (esDocenteEpja) {
        if (ingresoTardioRespetado) {
          sugerencias.push(
            `Entrada tardía aplicada: Inicia en ${primerIngresoStr}. No tiene clases a primera hora (08:00 AM).`
          );
        } else if (tieneClasesEpjaReal && minIdxGlobal < 2) {
          sugerencias.push(
            'Alerta EPJA: El docente tiene clases a primera hora (08:00 AM) y también turno vespertino/EPJA. Se recomienda activar el Beneficio de Entrada Tardía para empalmar sus electivos en la tarde.'
          );
        }
      }

      if (totalVentanas === 0) {
        sugerencias.push('Horario perfectamente compacto sin horas muertas.');
      } else {
        if (maxVentanasDia >= 2) {
          sugerencias.push(
            `El día ${peorDia} tiene ${maxVentanasDia} ventanas libres. Es recomendable compactar esas clases o mover horas no lectivas (Ley 20.903) a esos bloques.`
          );
        }
        if (diasLibres >= 1) {
          sugerencias.push(`Jornada concentrada: Asiste solo en ${diasTrabajados} días y disfruta de ${diasLibres} día(s) libre(s) completo(s) en la semana sin tener que desplazarse.`);
        }
      }

      const diasResiduales = detallesDias.filter((d) => d.totalBloquesClase > 0 && d.totalBloquesClase <= 2);
      if (diasResiduales.length > 0) {
        const nombresDias = diasResiduales.map((d) => `${d.dia} (${d.totalBloquesClase} blq)`).join(', ');
        sugerencias.push(`Días con carga reducida: ${nombresDias}.`);
      }

      resultados.push({
        profesorId: prof.id,
        nombre: prof.nombre,
        tipo: prof.tipo,
        horasContrato: prof.horas_contrato,
        jornadaLaboral: prof.jornada_laboral || 'COMPLETA',
        beneficioEpjaActivo: beneficioActivo,
        ingresoTardioRespetado,
        primerIngresoDiaMasTemprano: primerIngresoStr,
        diasTrabajados,
        diasLibresCompletos: diasLibres,
        totalVentanasBloques: totalVentanas,
        totalMinutosVentanas: totalVentanas * 45,
        tieneEsperaEpja: tieneEpja,
        maxVentanasUnSoloDia: maxVentanasDia,
        diaConPeorVentana: peorDia,
        scoreConfort: score,
        nivelConfort: nivel,
        detallesPorDia: detallesDias,
        sugerencias,
      });
    });

    // Ordenar de mayor a menor problema (los que tienen más ventanas y menor score primero)
    return resultados.sort((a, b) => {
      if (a.nivelConfort === 'critico' && b.nivelConfort !== 'critico') return -1;
      if (b.nivelConfort === 'critico' && a.nivelConfort !== 'critico') return 1;
      return b.totalVentanasBloques - a.totalVentanasBloques || a.scoreConfort - b.scoreConfort;
    });
  }, [data, profesores]);

  // Métricas globales
  const resumenGlobal = useMemo(() => {
    if (analisis.length === 0) {
      return {
        totalProfesores: 0,
        optimos: 0,
        moderados: 0,
        criticos: 0,
        conEpja: 0,
        totalVentanas: 0,
        promedioVentanas: 0,
        scorePromedio: 0,
      };
    }

    const total = analisis.length;
    const optimos = analisis.filter((a) => a.nivelConfort === 'optimo').length;
    const moderados = analisis.filter((a) => a.nivelConfort === 'moderado').length;
    const criticos = analisis.filter((a) => a.nivelConfort === 'critico').length;
    const conEpja = analisis.filter((a) => a.tieneEsperaEpja).length;
    const totalVent = analisis.reduce((acc, a) => acc + a.totalVentanasBloques, 0);
    const scoreProm = Math.round(analisis.reduce((acc, a) => acc + a.scoreConfort, 0) / total);

    return {
      totalProfesores: total,
      optimos,
      moderados,
      criticos,
      conEpja,
      totalVentanas: totalVent,
      promedioVentanas: (totalVent / total).toFixed(1),
      scorePromedio: scoreProm,
    };
  }, [analisis]);

  // Lista filtrada
  const profesoresFiltrados = useMemo(() => {
    return analisis.filter((p) => {
      const matchTexto =
        !filtroTexto.trim() ||
        p.nombre.toLowerCase().includes(filtroTexto.toLowerCase()) ||
        p.tipo.toLowerCase().includes(filtroTexto.toLowerCase());

      if (!matchTexto) return false;

      if (filtroNivel === 'todos') return true;
      if (filtroNivel === 'critico') return p.nivelConfort === 'critico';
      if (filtroNivel === 'moderado') return p.nivelConfort === 'moderado';
      if (filtroNivel === 'optimo') return p.nivelConfort === 'optimo';
      if (filtroNivel === 'epja') return p.tieneEsperaEpja;

      return true;
    });
  }, [analisis, filtroTexto, filtroNivel]);

  // Imprimir reporte de confort para UTP
  const handleImprimirReporteConfort = () => {
    const win = window.open('', '_blank', 'width=1100,height=850');
    if (!win) {
      toast.error('Permite las ventanas emergentes para abrir el informe de confort docente.');
      return;
    }

    const fechaHoy = new Date().toLocaleDateString('es-CL', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const filasHtml = analisis
      .map(
        (a, i) => `
      <tr style="border-bottom: 1px solid #cbd5e1; background: ${i % 2 === 0 ? '#ffffff' : '#f8fafc'};">
        <td style="padding: 6px 8px; font-weight: 700;">${a.nombre}</td>
        <td style="padding: 6px 8px; text-align: center;">${a.tipo}</td>
        <td style="padding: 6px 8px; text-align: center;">${a.horasContrato}h</td>
        <td style="padding: 6px 8px; text-align: center;">${a.diasTrabajados} días</td>
        <td style="padding: 6px 8px; text-align: center; font-weight: 800; color: ${
          a.totalVentanasBloques > 3 ? '#b91c1c' : a.totalVentanasBloques > 0 ? '#d97706' : '#15803d'
        };">
          ${a.totalVentanasBloques} blq (${formatearMinutos(a.totalMinutosVentanas)})
        </td>
        <td style="padding: 6px 8px; text-align: center;">
          ${a.maxVentanasUnSoloDia > 0 ? `${a.maxVentanasUnSoloDia} blq (${a.diaConPeorVentana})` : '—'}
        </td>
        <td style="padding: 6px 8px; text-align: center;">
          ${a.tieneEsperaEpja ? '<span style="color:#b91c1c; font-weight:bold;">Sí (Tarde a Noche)</span>' : 'No'}
        </td>
        <td style="padding: 6px 8px; text-align: center; font-weight: 800; color: ${
          a.scoreConfort >= 85 ? '#15803d' : a.scoreConfort >= 65 ? '#d97706' : '#b91c1c'
        };">
          ${a.scoreConfort}%
        </td>
      </tr>
    `
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Informe UTP — Confort Docente y Ventanas Semanales</title>
  <style>
    @page { size: landscape; margin: 10mm; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 15px; font-size: 11px; }
    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th { background: #1e293b; color: white; padding: 7px; text-align: left; font-size: 10.5px; text-transform: uppercase; }
    .resumen { display: flex; gap: 15px; margin-bottom: 12px; }
    .card { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; flex: 1; text-align: center; }
    .card-val { font-size: 16px; font-weight: 800; color: #1e293b; }
    .card-lbl { font-size: 10px; color: #475569; font-weight: 600; text-transform: uppercase; }
    .firmas { margin-top: 30px; display: flex; justify-content: space-around; }
    .linea-firma { width: 220px; border-top: 1px solid #334155; text-align: center; padding-top: 5px; font-size: 10px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="header">
    <div style="display: flex; align-items: center; gap: 12px;">
      <img src="/Logo.png" alt="Logo" style="height: 48px; width: 48px; object-fit: contain;" onerror="this.src='/logo.jpg'; this.onerror=null;" />
      <div>
        <h1 style="margin: 0; font-size: 16px; font-weight: 800;">COLEGIO A-LAFKEN • AUDITORÍA DE CONFORT DOCENTE Y VENTANAS</h1>
        <div style="color: #475569; font-size: 11px;">Informe Oficial para Jefatura Técnica Pedagógica (UTP) y Dirección • Emisión: ${fechaHoy}</div>
      </div>
    </div>
    <div style="text-align: right; font-weight: bold; font-size: 11px;">
      Score General: <span style="font-size: 15px; color: #4f46e5;">${resumenGlobal.scorePromedio}%</span>
    </div>
  </div>

  <div class="resumen">
    <div class="card">
      <div class="card-val">${resumenGlobal.totalProfesores}</div>
      <div class="card-lbl">Total Docentes</div>
    </div>
    <div class="card" style="background: #ecfdf5; border-color: #a7f3d0;">
      <div class="card-val" style="color: #065f46;">${resumenGlobal.optimos}</div>
      <div class="card-lbl">Confort Óptimo (0-1 Ventana)</div>
    </div>
    <div class="card" style="background: #fffbeb; border-color: #fde68a;">
      <div class="card-val" style="color: #92400e;">${resumenGlobal.moderados}</div>
      <div class="card-lbl">Confort Moderado (2-3 Ventanas)</div>
    </div>
    <div class="card" style="background: #fef2f2; border-color: #fecaca;">
      <div class="card-val" style="color: #991b1b;">${resumenGlobal.criticos}</div>
      <div class="card-lbl">Alerta / Críticos (4+ o EPJA)</div>
    </div>
    <div class="card">
      <div class="card-val">${resumenGlobal.totalVentanas} blq</div>
      <div class="card-lbl">Total Ventanas Colegio</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Profesor(a)</th>
        <th style="text-align: center;">Tipo</th>
        <th style="text-align: center;">Contrato</th>
        <th style="text-align: center;">Días</th>
        <th style="text-align: center;">Ventanas Totales</th>
        <th style="text-align: center;">Peor Día</th>
        <th style="text-align: center;">Espera EPJA</th>
        <th style="text-align: center;">Score</th>
      </tr>
    </thead>
    <tbody>
      ${filasHtml}
    </tbody>
  </table>

  <div class="firmas">
    <div class="linea-firma">Jefe de UTP</div>
    <div class="linea-firma">Inspectoría General</div>
    <div class="linea-firma">Dirección</div>
  </div>

  <script>
    window.onload = function() { setTimeout(function() { window.print(); }, 250); };
  </script>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  return (
    <div className="w-full max-w-[98%] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Encabezado Principal */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm">AUD</div>
            <div>
              <h2 className="text-lg font-black text-slate-900 tracking-tight">
                Auditoría de Confort Docente & Análisis de Ventanas
              </h2>
              <p className="text-xs text-slate-500">
                Detecta horas muertas, huecos no pagados y brechas largas de espera (especialmente entre tarde y noche EPJA) para proteger el bienestar del profesorado.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleCompactarTodos}
            disabled={compactandoTodos}
            className={`flex items-center justify-center px-4 py-2.5 rounded-lg text-sm font-semibold shadow-sm transition-all cursor-pointer disabled:opacity-40 text-white ${
              resumenGlobal.totalVentanas === 0 ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
            title="Reubica automáticamente horas no lectivas hacia las ventanas de todos los docentes"
          >
            <span>
              {compactandoTodos
                ? 'Ajustando...'
                : resumenGlobal.totalVentanas === 0
                ? 'Planta 100% Compacta (0 Ventanas)'
                : 'Auto-Ajustar Ventanas de Todos'}
            </span>
          </button>
          <button
            onClick={handleImprimirReporteConfort}
            disabled={analisis.length === 0}
            className="flex items-center justify-center px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-semibold shadow-sm transition-all cursor-pointer disabled:opacity-40"
          >
            <span>Imprimir Informe Oficial UTP</span>
          </button>
        </div>
      </div>

      {/* Tarjetas de Resumen Global */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 block">Total Docentes</span>
          <span className="text-xl font-bold text-slate-900">{resumenGlobal.totalProfesores}</span>
          <span className="text-[11px] text-slate-500 block mt-0.5">Analizados</span>
        </div>

        <div className="bg-emerald-50 p-3.5 rounded-xl border border-emerald-200 shadow-2xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-800 block">Óptimos</span>
          <span className="text-xl font-bold text-emerald-950">{resumenGlobal.optimos}</span>
          <span className="text-[11px] text-emerald-700 block mt-0.5">0 a 1 ventana semanal</span>
        </div>

        <div className="bg-amber-50 p-3.5 rounded-xl border border-amber-200 shadow-2xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-amber-800 block">Moderados</span>
          <span className="text-xl font-bold text-amber-950">{resumenGlobal.moderados}</span>
          <span className="text-[11px] text-amber-700 block mt-0.5">2 a 3 ventanas</span>
        </div>

        <div className="bg-rose-50 p-3.5 rounded-xl border border-rose-200 shadow-2xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-rose-800 block">Alerta Crítica</span>
          <span className="text-xl font-bold text-rose-950">{resumenGlobal.criticos}</span>
          <span className="text-[11px] text-rose-700 block mt-0.5">4+ ventanas o EPJA</span>
        </div>

        <div className="bg-purple-50 p-3.5 rounded-xl border border-purple-200 shadow-2xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-purple-800 block">Espera EPJA</span>
          <span className="text-xl font-bold text-purple-950">{resumenGlobal.conEpja}</span>
          <span className="text-[11px] text-purple-700 block mt-0.5">Esperan hasta la noche</span>
        </div>

        <div className="bg-indigo-50 p-3.5 rounded-xl border border-indigo-200 shadow-2xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-800 block">Salud General</span>
          <span className="text-xl font-bold text-indigo-950">{resumenGlobal.scorePromedio}%</span>
          <span className="text-[11px] text-indigo-700 block mt-0.5">Índice del Colegio</span>
        </div>
      </div>

      {/* Filtros y Buscador */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[260px]">
          <input
            type="text"
            value={filtroTexto}
            onChange={(e) => setFiltroTexto(e.target.value)}
            placeholder="Buscar profesor por nombre..."
            className="w-full sm:w-80 text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setFiltroNivel('todos')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              filtroNivel === 'todos' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Todos ({analisis.length})
          </button>
          <button
            onClick={() => setFiltroNivel('critico')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              filtroNivel === 'critico' ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            Críticos ({resumenGlobal.criticos})
          </button>
          <button
            onClick={() => setFiltroNivel('epja')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              filtroNivel === 'epja' ? 'bg-purple-600 text-white' : 'bg-purple-50 text-purple-700 border border-purple-200'
            }`}
          >
            Brecha EPJA ({resumenGlobal.conEpja})
          </button>
          <button
            onClick={() => setFiltroNivel('moderado')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              filtroNivel === 'moderado' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-700 border border-amber-200'
            }`}
          >
            Moderados ({resumenGlobal.moderados})
          </button>
          <button
            onClick={() => setFiltroNivel('optimo')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              filtroNivel === 'optimo' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}
          >
            Óptimos ({resumenGlobal.optimos})
          </button>
        </div>
      </div>

      {/* Lista de Profesores Analizados */}
      {profesoresFiltrados.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
          <p className="text-sm font-semibold">No se encontraron profesores con los filtros seleccionados.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {profesoresFiltrados.map((item) => {
            const estaExpandido = profesorExpandido === item.profesorId;
            return (
              <div
                key={item.profesorId}
                className={`bg-white rounded-2xl border transition-all overflow-hidden ${
                  item.nivelConfort === 'critico'
                    ? 'border-rose-300 ring-1 ring-rose-200/50'
                    : item.nivelConfort === 'moderado'
                    ? 'border-amber-300'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Fila Principal del Profesor */}
                <div
                  onClick={() => setProfesorExpandido(estaExpandido ? null : item.profesorId)}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer select-none hover:bg-slate-50/70"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${
                        item.nivelConfort === 'critico'
                          ? 'bg-rose-100 text-rose-800'
                          : item.nivelConfort === 'moderado'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {item.scoreConfort}%
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sm text-slate-900">{item.nombre}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            item.tipo === 'PIE'
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {item.tipo}
                        </span>
                        {item.tieneEsperaEpja && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              item.ingresoTardioRespetado
                                ? 'bg-purple-100 text-purple-900 border border-purple-300'
                                : 'bg-rose-600 text-white animate-pulse'
                            }`}
                          >
                            {item.ingresoTardioRespetado ? 'Turno EPJA (Entrada Tardía Respetada)' : 'Alerta: Madruga y Espera EPJA'}
                          </span>
                        )}
                        {item.beneficioEpjaActivo && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                            Beneficio Entrada Tardía
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap gap-x-3">
                        <span>Contrato: <strong>{item.horasContrato}h</strong></span>
                        <span>Ingreso más temprano: <strong>{item.primerIngresoDiaMasTemprano}</strong></span>
                        <span>Asiste: <strong>{item.diasTrabajados} días/sem</strong></span>
                        {item.diasLibresCompletos > 0 && (
                          <span className="text-emerald-700 font-medium">
                            {item.diasLibresCompletos} día(s) libre(s)
                          </span>
                        )}
                        <span>Jornada: <strong>{item.jornadaLaboral}</strong></span>
                      </div>
                    </div>
                  </div>

                  {/* Resumen de Ventanas y Acciones */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-xs font-black">
                        {item.totalVentanasBloques === 0 ? (
                          <span className="text-emerald-700 bg-emerald-100 px-2 py-0.8 rounded-lg">
                            0 Ventanas (Continuo)
                          </span>
                        ) : (
                          <span
                            className={`px-2 py-0.8 rounded-lg ${
                              item.totalVentanasBloques >= 4
                                ? 'bg-rose-100 text-rose-800 font-extrabold'
                                : 'bg-amber-100 text-amber-800 font-bold'
                            }`}
                          >
                            {item.totalVentanasBloques} bloques de ventana ({formatearMinutos(item.totalMinutosVentanas)})
                          </span>
                        )}
                      </div>
                      {item.maxVentanasUnSoloDia > 0 && (
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Peor día: {item.diaConPeorVentana} ({item.maxVentanasUnSoloDia} blq)
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {item.totalVentanasBloques > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCompactarProfesor(item.profesorId, item.nombre);
                          }}
                          disabled={compactandoId === item.profesorId}
                          title="Cerrar ventanas de este docente reubicando horas no lectivas"
                          className="px-2.5 py-1 text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg border border-indigo-200 font-bold cursor-pointer transition-all flex items-center gap-1 disabled:opacity-50"
                        >
                          <span>{compactandoId === item.profesorId ? '...' : 'Cerrar Ventanas'}</span>
                        </button>
                      )}
                      {onImprimirDocente && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onImprimirDocente(item.profesorId);
                          }}
                          title="Imprimir Ficha Oficial de este Profesor"
                          className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                        >
                          Imprimir
                        </button>
                      )}
                      {onIrAGrilla && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onIrAGrilla(item.profesorId);
                          }}
                          title="Ver en Grilla de Horarios"
                          className="px-2.5 py-1 text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg border border-indigo-200 font-semibold cursor-pointer"
                        >
                          Ver Grilla
                        </button>
                      )}
                      <span className="text-slate-400 text-xs font-bold pl-1">
                        {estaExpandido ? '▲' : '▼'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Detalle Desplegable del Profesor */}
                {estaExpandido && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50/60 space-y-3">
                    {/* Sugerencias de Confort */}
                    <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                        Diagnóstico & Recomendaciones UTP:
                      </span>
                      {item.sugerencias.map((sug, sIdx) => (
                        <p key={sIdx} className="text-xs text-slate-700 leading-relaxed">
                          {sug}
                        </p>
                      ))}
                    </div>

                    {/* Acción de Compactación Individual si presenta ventanas */}
                    {item.totalVentanasBloques > 0 && (
                      <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs text-indigo-950">
                          <span className="font-extrabold block">Reorganizar Horas para Eliminar Huecos:</span>
                          <span>Reubica horas no lectivas (Ley 20.903 o Trabajo Pedagógico) para cerrar los {item.totalVentanasBloques} bloques de ventana sin alterar las clases de los cursos.</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCompactarProfesor(item.profesorId, item.nombre)}
                          disabled={compactandoId === item.profesorId}
                          className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-xs transition-all cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {compactandoId === item.profesorId ? 'Ajustando...' : 'Compactar Horario Docente'}
                        </button>
                      </div>
                    )}

                    {/* Desglose Día por Día */}
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                      {item.detallesPorDia.map((diaInfo) => {
                        const esDiaLibre = diaInfo.totalBloquesClase === 0;
                        const tieneVentana = diaInfo.ventanas.length > 0;

                        return (
                          <div
                            key={diaInfo.dia}
                            className={`p-2.5 rounded-xl border text-xs ${
                              esDiaLibre
                                ? 'bg-slate-100/70 border-slate-200 text-slate-400'
                                : tieneVentana
                                ? 'bg-amber-50/60 border-amber-300 text-slate-800'
                                : 'bg-white border-slate-200 text-slate-800'
                            }`}
                          >
                            <div className="flex items-center justify-between font-bold border-b border-slate-200/80 pb-1 mb-1.5">
                              <span>{diaInfo.dia}</span>
                              {esDiaLibre ? (
                                <span className="text-[10px] text-slate-400 font-normal">Libre</span>
                              ) : (
                                <span className="text-[10px] text-slate-600">{diaInfo.totalBloquesClase} blq</span>
                              )}
                            </div>

                            {esDiaLibre ? (
                              <p className="text-[10px] italic text-slate-400 py-1 text-center">Sin asistencia</p>
                            ) : (
                              <div className="space-y-1 text-[11px]">
                                <div className="text-[10px] text-slate-500">
                                  {diaInfo.primerBloqueNombre} → {diaInfo.ultimoBloqueNombre}
                                </div>

                                {tieneVentana ? (
                                  <div className="mt-1.5 space-y-1">
                                    <span className="text-[10px] font-extrabold text-amber-800 block">
                                      {diaInfo.ventanas.length} Ventana(s):
                                    </span>
                                    {diaInfo.ventanas.map((v, vIdx) => (
                                      <div
                                        key={vIdx}
                                        className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                          v.esEsperaEpja
                                            ? 'bg-purple-100 text-purple-900 border border-purple-300 font-bold'
                                            : 'bg-amber-100 text-amber-900 border border-amber-200'
                                        }`}
                                      >
                                        {v.bloque.split('(')[0].trim()}{' '}
                                        <span className="opacity-75">
                                          ({v.bloque.includes('(') ? v.bloque.split('(')[1].replace(')', '') : '45m'})
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded mt-1 text-center">
                                    Bloques continuos
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AuditoriaVentanas;
